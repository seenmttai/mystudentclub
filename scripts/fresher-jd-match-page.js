/**
 * MSC CA Fresher Program: the JD Match page. The logic is in scripts/fresher-jd-match.js; this file draws the page,
 * reads the student's CVs (the CV Builder's fresher CV and its saved copies), loads a vacancy from the portal
 * (read only), saves a tailored copy as a new saved version and keeps the last matches in the programme's progress
 * store (tool "jd-match", account row "fresher-jd-match").
 *
 * Every word on screen comes from jd-match.json (copy). Text from the JD, the CV or the AI is set as text, never HTML.
 * Browser: window.MSCFresherJdMatchPage. Node (tests): require('./scripts/fresher-jd-match-page.js').
 */
(function (root) {
    'use strict';

    const J = root.MSCFresherJdMatch || (typeof require === 'function' ? require('./fresher-jd-match.js') : null);
    const HISTORY = { table: 'articleship_tool_progress', tool: 'fresher-cv-history', key: 'msc.cv-builder.history.fresher' };
    const BUILDER_URL = '/cv-builder/?stage=fresher';
    const AI_TIMEOUT_MS = 45000;

    // ---------- Small DOM helpers (text only) ----------

    function el(doc, tag, attrs, children) {
        const node = doc.createElement(tag);
        Object.entries(attrs || {}).forEach(([k, v]) => {
            if (v === undefined || v === null || v === false) return;
            if (k === 'class') node.className = v;
            else if (k === 'text') node.textContent = v;
            else if (k === 'hidden') node.hidden = Boolean(v);
            else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
            else node.setAttribute(k, v === true ? '' : String(v));
        });
        (children || []).forEach(child => { if (child !== null && child !== undefined && child !== false) node.appendChild(typeof child === 'string' ? doc.createTextNode(child) : child); });
        return node;
    }

    function fill(text, map) {
        return String(text || '').replace(/\{(\w+)\}/g, (_, k) => (map && map[k] !== undefined ? String(map[k]) : ''));
    }

    /** A line in three parts with the middle one marked (what JD Match changed), as text nodes only. */
    function markedParts(doc, parts) {
        const p = el(doc, 'p', { class: 'jdm-line' });
        p.appendChild(doc.createTextNode(parts[0]));
        p.appendChild(el(doc, 'mark', { text: parts[1] }));
        p.appendChild(doc.createTextNode(parts[2]));
        return p;
    }

    /** A line with every given word marked (the JD's words added to the summary), as text nodes only. */
    function markedMany(doc, text, words) {
        const p = el(doc, 'p', { class: 'jdm-line' });
        const spots = [];
        (words || []).forEach(w => { const i = text.toLowerCase().indexOf(String(w).toLowerCase()); if (i >= 0) spots.push([i, i + w.length]); });
        spots.sort((a, b) => a[0] - b[0]);
        let at = 0;
        spots.forEach(([a, b]) => { if (a < at) return; p.appendChild(doc.createTextNode(text.slice(at, a))); p.appendChild(el(doc, 'mark', { text: text.slice(a, b) })); at = b; });
        p.appendChild(doc.createTextNode(text.slice(at)));
        return p;
    }

    /** A line with one part marked (the JD's word added), as text nodes only. */
    function marked(doc, text, part) {
        const p = el(doc, 'p', { class: 'jdm-line' });
        const i = part ? text.indexOf(part) : -1;
        if (i < 0) { p.textContent = text; return p; }
        p.appendChild(doc.createTextNode(text.slice(0, i)));
        p.appendChild(el(doc, 'mark', { text: part }));
        p.appendChild(doc.createTextNode(text.slice(i + part.length)));
        return p;
    }

    function sticky(doc, label, text) {
        return el(doc, 'p', { class: 'jdm-sticky' }, [el(doc, 'b', { text: label }), text]);
    }

    // ---------- Where the CVs are ----------

    function progress() { return root.MSCArticleshipProgress || null; }
    function client() { return root.mscSupabase || root.supabaseClient || null; }

    function historySlot() {
        const sync = root.MSCCvSync;
        if (!sync || typeof sync.createSlot !== 'function') return null;
        if (!historySlot.slot) {
            historySlot.slot = sync.createSlot({
                table: HISTORY.table, tool: HISTORY.tool, key: HISTORY.key, getClient: client,
                defaults: { items: [], deleted: [] }, maxBytes: sync.HISTORY_MAX_BYTES_ARTICLESHIP + 12000,
                merge: (local, remote) => sync.mergeHistory(local, remote, sync.HISTORY_MAX_BYTES_ARTICLESHIP)
            });
        }
        return historySlot.slot;
    }

    /** The student's CVs: the CV Builder's fresher CV first, then its saved copies, newest first. */
    function listCvs() {
        const out = [];
        const p = progress();
        try {
            const draft = p && p.open ? p.open('cv-builder', { defaults: { cv: null } }).get().cv : null;
            if (draft && typeof draft === 'object') out.push({ key: 'master', kind: 'master', cv: draft });
        } catch (_) { /* no store */ }
        const slot = historySlot();
        if (slot && root.MSCCvSync) {
            const items = root.MSCCvSync.normaliseHistory(slot.get(), root.MSCCvSync.HISTORY_MAX_BYTES_ARTICLESHIP).items;
            items.forEach(item => { if (item && item.data) out.push({ key: 'v' + item.id, kind: 'copy', id: item.id, title: item.title || 'Untitled CV', cv: item.data }); });
        }
        return out;
    }

    async function refreshCvs() {
        const p = progress();
        const jobs = [];
        try { if (p && p.open) jobs.push(p.open('cv-builder', { defaults: { cv: null } }).pull()); } catch (_) { /* local only */ }
        const slot = historySlot();
        if (slot && slot.pull) jobs.push(slot.pull());
        await Promise.allSettled(jobs);
    }

    /** Saves the tailored copy as a new saved version of the fresher CV. The CV itself is not read back or written. */
    function saveCopy(cv, title, toWrite) {
        const slot = historySlot();
        const sync = root.MSCCvSync;
        if (!sync) return { error: 'load' };
        if (!slot) return null;
        const snapshot = { id: Date.now(), at: new Date().toISOString(), source: 'jd-match', title: String(title || 'JD copy').slice(0, 80), data: cv };
        // Work the student did and the CV does not say: the CV Builder shows the list on the copy's bar.
        if (Array.isArray(toWrite) && toWrite.length) snapshot.toWrite = toWrite.slice(0, 12).map(t => String(t).slice(0, 60));
        slot.set(sync.withVersion(slot.get(), snapshot, sync.HISTORY_MAX_BYTES_ARTICLESHIP));
        if (typeof slot.flush === 'function') { try { slot.flush(); } catch (_) { /* later */ } }
        return snapshot;
    }

    // ---------- The programme's own state (last JD, recent matches) ----------

    function store() {
        const p = progress();
        try { return p && p.open ? p.open(J.STORE_TOOL, { defaults: { last: null, recent: [] } }) : null; } catch (_) { return null; }
    }

    function remember(entry) {
        const s = store();
        if (!s) return;
        s.update(state => {
            const recent = (Array.isArray(state.recent) ? state.recent : []).filter(r => r && r.jd !== entry.jd);
            recent.unshift(entry);
            return { last: entry, recent: recent.slice(0, J.RECENT_LIMIT) };
        });
    }

    function isLive(title, day) {
        const p = progress();
        return p && typeof p.isRowLive === 'function' ? p.isRowLive(title, day) : true;
    }

    // ---------- The vacancy picker (read only) ----------

    async function searchVacancies(q) {
        const c = client();
        if (!c || !q || q.trim().length < 2) return [];
        const term = q.trim().replace(/[%_,()]/g, ' ').replace(/\s+/g, '%');
        const { data, error } = await c.from('Fresher Jobs').select('id, Company, Location, Category, Description, Created_At')
            .not('hidden', 'is', true).ilike('Company', `%${term}%`).order('Created_At', { ascending: false }).limit(6);
        return error || !Array.isArray(data) ? [] : data;
    }

    async function vacancyById(id) {
        const c = client();
        if (!c || !/^[\w-]{1,40}$/.test(String(id || ''))) return null;
        const { data, error } = await c.from('Fresher Jobs').select('id, Company, Location, Category, Description').eq('id', id).not('hidden', 'is', true).maybeSingle();
        return error ? null : data;
    }

    // ---------- The AI read of the JD (never the CV) ----------

    async function bearer() {
        try {
            const c = client();
            const { data } = c ? await c.auth.getSession() : { data: null };
            return data && data.session ? data.session.access_token : null;
        } catch (_) { return null; }
    }

    async function readWithAi(jdRead, fetchImpl) {
        const token = await bearer();
        if (!token) return null;
        const f = fetchImpl || root.fetch;
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS) : null;
        try {
            const res = await f(J.WORKER_URL, {
                method: 'POST', signal: ctrl ? ctrl.signal : undefined,
                headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
                body: JSON.stringify({ lines: jdRead.lines, known: jdRead.words.map(w => w.jdText) })
            });
            if (!res.ok) return null;
            const body = await res.json();
            return body && body.ok ? J.cleanAi(body, jdRead) : null;
        } catch (_) {
            return null;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    // ---------- Drawing ----------

    function hero(doc, copy) {
        return el(doc, 'div', { class: 'ap-hero jdm-hero' }, [
            el(doc, 'a', { class: 'jdm-back', href: '/learning-management-system/course?course=msc-ca-freshers-program&session=3', text: copy.back }),
            el(doc, 'h1', { class: 'ap-title' }, ['JD ', el(doc, 'span', { class: 'ap-mark', text: 'Match' })]),
            el(doc, 'p', { class: 'ap-lede', text: copy.lede })
        ]);
    }

    function inputCard(doc, state) {
        const copy = state.data.copy;
        const jd = el(doc, 'textarea', { class: 'jdm-textarea', id: 'jdm-jd', rows: 8, placeholder: copy.jd_hint, maxlength: J.JD_MAX });
        jd.value = state.jdDraft !== undefined ? state.jdDraft : (state.jd || '');
        // An edited JD is a new JD: the company and role of a vacancy loaded earlier no longer name it.
        jd.addEventListener('input', () => { state.jdDraft = jd.value; state.company = ''; state.role = ''; state.copyName = null; });
        const search = el(doc, 'input', { class: 'jdm-input', id: 'jdm-vacancy', type: 'search', placeholder: copy.vacancy_hint, autocomplete: 'off' });
        const results = el(doc, 'ul', { class: 'jdm-results-list', hidden: true });
        const loaded = el(doc, 'p', { class: 'jdm-hint', hidden: true });
        let timer = null;
        search.addEventListener('input', () => {
            clearTimeout(timer);
            timer = setTimeout(async () => {
                const list = await searchVacancies(search.value).catch(() => []);
                results.textContent = '';
                if (!search.value.trim()) { results.hidden = true; return; }
                if (!list.length) { results.appendChild(el(doc, 'li', {}, [el(doc, 'p', { class: 'jdm-hint', text: copy.vacancy_none })])); results.hidden = false; return; }
                list.forEach(job => {
                    results.appendChild(el(doc, 'li', {}, [el(doc, 'button', { type: 'button', onclick: () => {
                        jd.value = J.plain(job.Description || '').slice(0, J.JD_MAX);
                        state.company = job.Company || '';
                        state.role = job.Category || '';
                        loaded.textContent = fill(copy.vacancy_loaded, { company: job.Company || '' });
                        loaded.hidden = false;
                        results.hidden = true;
                        search.value = '';
                    } }, [job.Company || '', el(doc, 'small', { text: [job.Category, job.Location].filter(Boolean).join(' · ') })])]));
                });
                results.hidden = false;
            }, 300);
        });

        const cvs = state.cvs;
        const select = el(doc, 'select', { class: 'jdm-select', id: 'jdm-cv' });
        cvs.forEach(item => select.appendChild(el(doc, 'option', { value: item.key, text: item.kind === 'master' ? copy.cv_master : fill(copy.cv_copy, { title: item.title }) })));
        select.appendChild(el(doc, 'option', { value: 'paste', text: copy.cv_paste }));
        select.value = state.cvKey === 'paste' || cvs.some(c => c.key === state.cvKey) ? state.cvKey : (cvs[0] ? cvs[0].key : 'paste');
        const paste = el(doc, 'textarea', { class: 'jdm-textarea is-short', id: 'jdm-paste', rows: 5, placeholder: copy.cv_paste_hint });
        paste.value = state.pastedDraft !== undefined ? state.pastedDraft : (state.pasted || '');
        paste.addEventListener('input', () => { state.pastedDraft = paste.value; });
        const none = el(doc, 'p', { class: 'jdm-hint' }, [copy.cv_none + ' ', el(doc, 'a', { href: BUILDER_URL, text: copy.builder_link })]);
        const looking = el(doc, 'p', { class: 'jdm-hint jdm-looking' }, [el(doc, 'span', { class: 'ap-spinner', 'aria-hidden': 'true' }), ' ' + copy.cv_looking]);
        const sync = () => {
            const list = state.cvs;
            paste.hidden = select.value !== 'paste';
            looking.hidden = !(state.cvsPending && !list.length);
            none.hidden = list.length > 0 || state.cvsPending || select.value !== 'paste';
        };
        select.addEventListener('change', () => { state.cvKey = select.value; sync(); });
        sync();
        // The CV list arrives from the account after the page is drawn: only the options change; nothing typed is lost.
        state.onCvs = () => {
            const keep = select.value;
            select.textContent = '';
            state.cvs.forEach(item => select.appendChild(el(doc, 'option', { value: item.key, text: item.kind === 'master' ? copy.cv_master : fill(copy.cv_copy, { title: item.title }) })));
            select.appendChild(el(doc, 'option', { value: 'paste', text: copy.cv_paste }));
            const hadNone = keep === 'paste' && !(state.pastedDraft || '').trim() && state.cvs.length;
            select.value = hadNone ? state.cvs[0].key : (keep === 'paste' || state.cvs.some(c => c.key === keep) ? keep : (state.cvs[0] ? state.cvs[0].key : 'paste'));
            state.cvKey = select.value;
            sync();
        };

        const msg = el(doc, 'p', { class: 'jdm-msg is-error', hidden: !state.inputMsg, role: 'alert', text: state.inputMsg || '' });
        if (state.inputMsg && state.inputMsgKind) msg.className = 'jdm-msg ' + state.inputMsgKind;
        state.inputMsg = null;
        state.inputMsgKind = null;
        const go = el(doc, 'button', { class: 'ap-btn jdm-go', type: 'button', text: copy.go });
        go.addEventListener('click', () => {
            msg.hidden = true;
            msg.className = 'jdm-msg is-error';
            if (jd.value.trim().length < J.JD_MIN) { msg.textContent = copy.jd_short; msg.hidden = false; return; }
            const key = select.value;
            const pick = state.cvs.find(c => c.key === key);
            if (key === 'paste' ? paste.value.trim().length < 40 : !pick) { msg.textContent = copy.cv_short; msg.hidden = false; return; }
            state.jd = jd.value;
            state.cvKey = key;
            state.pasted = key === 'paste' ? paste.value : '';
            state.jdDraft = jd.value;
            state.pastedDraft = paste.value;
            state.domain = null;
            state.copyName = null;
            state.run();
        });
        return el(doc, 'section', { class: 'jdm-card', id: 'jdm-input' }, [
            el(doc, 'label', { class: 'jdm-label', for: 'jdm-jd', text: copy.jd_label }), jd,
            el(doc, 'label', { class: 'jdm-label', for: 'jdm-vacancy', text: copy.vacancy_label }), search, results, loaded,
            el(doc, 'label', { class: 'jdm-label', for: 'jdm-cv', text: copy.cv_label }), select, looking, paste, none,
            go, msg
        ]);
    }

    function chip(doc, copy, w) {
        const tag = w.need === 'must' ? el(doc, 'span', { class: 'jdm-tag is-must', text: copy.must }) : w.need === 'nice' ? el(doc, 'span', { class: 'jdm-tag', text: copy.nice }) : null;
        let where = null;
        if (w.state === 'found') where = el(doc, 'span', { class: 'jdm-where', text: w.lines ? (w.lines === 1 ? copy.found_one : fill(copy.found_where, { k: w.lines })) : (w.inSkills ? copy.found_skills : '') });
        return el(doc, 'li', { class: 'jdm-chip is-' + w.state }, [w.jdText || w.term, tag, where && where.textContent ? where : null]);
    }

    function matchPanel(doc, state, r) {
        const copy = state.data.copy;
        const words = r.matched.words.concat(state.extra || []).map(w => Object.assign({ jdText: w.term }, w));
        const found = words.filter(w => w.state === 'found');
        const close = words.filter(w => w.state === 'close' || w.state === 'number');
        const missing = words.filter(w => w.state === 'missing').sort((a, b) => ({ must: 0, asked: 1, nice: 2 })[a.need] - ({ must: 0, asked: 1, nice: 2 })[b.need]);
        const panel = el(doc, 'div', { class: 'jdm-panel' });
        panel.appendChild(el(doc, 'h2', { class: 'jdm-h' }, [copy.found_h + ' ', el(doc, 'span', { class: 'jdm-count', text: String(found.length) })]));
        panel.appendChild(found.length ? el(doc, 'ul', { class: 'jdm-chips' }, found.map(w => chip(doc, copy, w))) : el(doc, 'p', { class: 'jdm-p jdm-muted', text: copy.none_found }));
        if (close.length) {
            panel.appendChild(el(doc, 'h2', { class: 'jdm-h' }, [copy.close_h + ' ', el(doc, 'span', { class: 'jdm-count', text: String(close.length) })]));
            panel.appendChild(el(doc, 'ul', { class: 'jdm-items' }, close.map(w => el(doc, 'li', { class: 'jdm-item' }, [
                el(doc, 'p', { class: 'jdm-line', text: w.state === 'number'
                    ? fill(copy.number_line, { jd: w.jdText, cv: w.cvNames })
                    : fill(copy.close_line, { jd: '\u201c' + w.jdText + '\u201d', cv: '\u201c' + w.evidence[0].cvText + '\u201d', cond: w.if_true }) })
            ]))));
        }
        if (missing.length) {
            panel.appendChild(el(doc, 'h2', { class: 'jdm-h' }, [copy.missing_h + ' ', el(doc, 'span', { class: 'jdm-count', text: String(missing.length) })]));
            panel.appendChild(el(doc, 'ul', { class: 'jdm-chips' }, missing.map(w => chip(doc, copy, w))));
        }
        panel.appendChild(sticky(doc, copy.match_sticky_label, copy.match_sticky));
        return panel;
    }

    /** The gaps of this run: the dictionary's and the words the AI read added (never offered for a CV line). */
    function allGaps(state, r) {
        const extra = (state.extra || []).filter(w => w.state === 'missing')
            .map(w => ({ id: 'x:' + w.term, term: w.term, word: w.term, need: w.need, prove: [], talk: [], tool: false, meaning: '', covered: true }));
        return r.gaps.concat(extra);
    }

    function domainName(state, r) {
        const d = r && r.jd && state.data.domains.find(x => x.id === r.jd.domain);
        return d ? d.name : '';
    }

    function tailorPanel(doc, state, r) {
        const copy = state.data.copy;
        const panel = el(doc, 'div', { class: 'jdm-panel' });
        const accepted = state.accepted;
        // Work the student has done and left out (marked on Gaps): lines to write in the copy, by hand.
        const done = state.data && r.gaps ? allGaps(state, r).filter(g => state.done.has(g.id)) : [];
        if (done.length) {
            panel.appendChild(el(doc, 'h2', { class: 'jdm-h', text: copy.write_h }));
            panel.appendChild(el(doc, 'p', { class: 'jdm-p', text: copy.write_intro }));
            panel.appendChild(el(doc, 'ul', { class: 'jdm-items' }, done.map(g => el(doc, 'li', { class: 'jdm-item jdm-row' }, [
                el(doc, 'p', { class: 'jdm-item-title', text: g.word }),
                el(doc, 'button', { type: 'button', class: 'jdm-textbtn', text: copy.write_remove, onclick: () => { state.done.delete(g.id); state.redraw(); } })
            ]))));
            const bullets = state.data.rows.bullets;
            if (bullets && isLive(bullets.title, bullets.day)) {
                panel.appendChild(el(doc, 'p', { class: 'jdm-hint' }, [el(doc, 'a', { href: J.rowHref(state.data, 'bullets'), text: fill(copy.write_bullets, { row: bullets.title, day: bullets.day }) })]));
            }
        }
        // Move up (pasted text has no blocks to order: the section is left out)
        if (!r.cv.pasted) {
            panel.appendChild(el(doc, 'h2', { class: 'jdm-h', text: copy.move_h }));
            if (r.plan.moves.length) {
                panel.appendChild(el(doc, 'p', { class: 'jdm-p', text: copy.move_intro }));
                panel.appendChild(el(doc, 'ul', { class: 'jdm-items' }, r.plan.moves.map(mv => el(doc, 'li', { class: 'jdm-item' }, [
                    el(doc, 'p', { class: 'jdm-if', text: fill(copy.move_line, { block: mv.label }) }),
                    el(doc, 'p', { class: 'jdm-line', text: mv.first }),
                    mv.words.length ? el(doc, 'p', { class: 'jdm-if', text: fill(copy.move_carries, { words: mv.words.join(', ') }) }) : null
                ]))));
            } else {
                panel.appendChild(el(doc, 'p', { class: 'jdm-p jdm-muted', text: copy.move_none }));
            }
        }
        // Say it the JD's way
        panel.appendChild(el(doc, 'h2', { class: 'jdm-h', text: copy.words_h }));
        if (r.plan.adds.length) {
            panel.appendChild(el(doc, 'p', { class: 'jdm-p', text: r.cv.pasted ? copy.words_intro_paste : copy.words_intro }));
            panel.appendChild(el(doc, 'ul', { class: 'jdm-items' }, r.plan.adds.map(add => {
                const on = Boolean(accepted.adds[add.id]);
                const btn = el(doc, 'button', { type: 'button', class: 'jdm-toggle', 'aria-pressed': on ? 'true' : 'false', text: on ? copy.words_added : copy.words_add, hidden: add.at < 0 });
                btn.addEventListener('click', () => {
                    accepted.adds[add.id] = !accepted.adds[add.id];
                    btn.setAttribute('aria-pressed', accepted.adds[add.id] ? 'true' : 'false');
                    btn.textContent = accepted.adds[add.id] ? copy.words_added : copy.words_add;
                });
                return el(doc, 'li', { class: 'jdm-item' }, [
                    el(doc, 'div', { class: 'jdm-item-head' }, [el(doc, 'p', { class: 'jdm-item-title', text: add.word }), add.need === 'must' ? el(doc, 'span', { class: 'jdm-tag is-must', text: copy.must }) : null]),
                    el(doc, 'p', { class: 'jdm-line is-old', text: add.line }),
                    add.parts ? markedParts(doc, add.parts) : null,
                    el(doc, 'p', { class: 'jdm-if', text: fill(copy.words_if, { cond: add.if_true }) }),
                    add.parts ? el(doc, 'p', { class: 'jdm-if', text: add.mode === 'after' || add.mode === 'inside' ? copy.words_own : copy.words_own_lead }) : null,
                    btn
                ]);
            })));
        } else {
            panel.appendChild(el(doc, 'p', { class: 'jdm-p jdm-muted', text: copy.words_none }));
        }
        // Summary
        if (!r.cv.pasted) {
            panel.appendChild(el(doc, 'h2', { class: 'jdm-h', text: copy.summary_h }));
            const s = r.plan.summary;
            if (s.state === 'new') {
                panel.appendChild(el(doc, 'p', { class: 'jdm-p', text: copy.summary_intro }));
                const box = el(doc, 'div', { class: 'jdm-item' }, [
                    el(doc, 'p', { class: 'jdm-line is-old', text: s.old }),
                    markedMany(doc, s.line, s.words)
                ]);
                // Off until the student taps it, like Add.
                const btn = el(doc, 'button', { type: 'button', class: 'jdm-toggle', 'aria-pressed': accepted.summary ? 'true' : 'false', text: accepted.summary ? copy.summary_using : copy.summary_use });
                btn.addEventListener('click', () => {
                    accepted.summary = !accepted.summary;
                    btn.setAttribute('aria-pressed', accepted.summary ? 'true' : 'false');
                    btn.textContent = accepted.summary ? copy.summary_using : copy.summary_use;
                });
                box.appendChild(btn);
                panel.appendChild(box);
            } else {
                panel.appendChild(el(doc, 'p', { class: 'jdm-p jdm-muted', text: s.state === 'none' ? copy.summary_none : copy.summary_same }));
            }
        }
        // The copy
        const box = el(doc, 'div', { class: 'jdm-copy' });
        box.appendChild(el(doc, 'h2', { class: 'jdm-h', text: copy.copy_h }));
        if (r.cv.pasted) {
            box.appendChild(el(doc, 'p', { class: 'jdm-p jdm-muted', text: copy.copy_paste_only }));
        } else {
            const name = el(doc, 'input', { class: 'jdm-input', id: 'jdm-copy-name', type: 'text', maxlength: 80 });
            name.value = state.copyName || J.copyName(state.company, state.role, copy, domainName(state, r));
            name.addEventListener('input', () => { state.copyName = name.value; });
            const msg = el(doc, 'p', { class: 'jdm-msg', hidden: true, role: 'status' });
            const save = el(doc, 'button', { class: 'ap-btn jdm-go', type: 'button', text: copy.copy_save });
            save.addEventListener('click', () => {
                const tailored = J.tailoredCopy(state.cvItem.cv, r.plan, { moves: true, adds: accepted.adds, summary: accepted.summary === true });
                const toWrite = allGaps(state, r).filter(g => state.done.has(g.id)).map(g => g.word);
                const saved = saveCopy(tailored, name.value.trim() || J.copyName(state.company, state.role, copy, domainName(state, r)), toWrite);
                msg.textContent = '';
                if (!saved || saved.error) { msg.className = 'jdm-msg is-error'; msg.textContent = saved && saved.error === 'load' ? copy.copy_failed : copy.copy_signin; msg.hidden = false; return; }
                msg.className = 'jdm-msg is-ok';
                msg.appendChild(doc.createTextNode(fill(copy.copy_saved, { title: saved.title }) + ' '));
                msg.appendChild(el(doc, 'a', { class: 'jdm-link', href: BUILDER_URL + '&copy=' + saved.id, text: copy.copy_open }));
                msg.hidden = false;
            });
            box.appendChild(el(doc, 'label', { class: 'jdm-label', for: 'jdm-copy-name', text: copy.copy_name }));
            box.appendChild(name);
            box.appendChild(save);
            box.appendChild(msg);
        }
        panel.appendChild(box);
        panel.appendChild(sticky(doc, copy.tailor_sticky_label, copy.tailor_sticky));
        return panel;
    }

    function pointerItem(doc, copy, label, p) {
        return el(doc, 'li', {}, [el(doc, 'b', { text: label }), String(p.text).replace(/[.\s]+$/, '') + ' ', el(doc, 'a', { href: p.href, text: fill(copy.in_row, { row: p.title, day: p.day }) })]);
    }

    function stepList(doc, copy, g) {
        const items = [];
        g.prove.forEach(p => items.push(pointerItem(doc, copy, copy.gap_prove, p)));
        g.talk.forEach(p => items.push(pointerItem(doc, copy, copy.gap_talk, p)));
        if (g.tool) items.unshift(el(doc, 'li', { text: copy.gap_tool }));
        else if (!g.prove.length) items.unshift(el(doc, 'li', { text: g.covered ? copy.gap_learn_wait : copy.gap_learn }));
        return el(doc, 'ul', { class: 'jdm-step' }, items);
    }

    function doneButton(doc, state, g) {
        const copy = state.data.copy;
        const on = state.done.has(g.id);
        const btn = el(doc, 'button', { type: 'button', class: 'jdm-toggle', 'aria-pressed': on ? 'true' : 'false', text: on ? copy.gap_done_on : copy.gap_done });
        btn.addEventListener('click', () => {
            if (state.done.has(g.id)) state.done.delete(g.id); else state.done.add(g.id);
            const now = state.done.has(g.id);
            btn.setAttribute('aria-pressed', now ? 'true' : 'false');
            btn.textContent = now ? copy.gap_done_on : copy.gap_done;
        });
        return btn;
    }

    function wordHead(doc, copy, g) {
        return el(doc, 'div', { class: 'jdm-item-head' }, [el(doc, 'p', { class: 'jdm-item-title', text: g.word }),
            g.need === 'must' ? el(doc, 'span', { class: 'jdm-tag is-must', text: copy.must }) : g.need === 'nice' ? el(doc, 'span', { class: 'jdm-tag', text: copy.nice }) : null]);
    }

    function gapsPanel(doc, state, r) {
        const copy = state.data.copy;
        const panel = el(doc, 'div', { class: 'jdm-panel' });
        const groups = J.groupGaps(allGaps(state, r), state.data);
        if (!groups.length) {
            panel.appendChild(el(doc, 'p', { class: 'jdm-p', text: copy.gaps_none }));
        } else {
            panel.appendChild(el(doc, 'p', { class: 'jdm-p', text: copy.gaps_intro }));
            const nodes = groups.map(grp => {
                if (grp.single) {
                    const g = grp.single;
                    return el(doc, 'li', { class: 'jdm-item' }, [
                        wordHead(doc, copy, g),
                        g.meaning ? el(doc, 'p', { class: 'jdm-if', text: g.meaning }) : null,
                        stepList(doc, copy, g),
                        doneButton(doc, state, g)
                    ]);
                }
                return el(doc, 'li', { class: 'jdm-item' }, [
                    el(doc, 'p', { class: 'jdm-item-title', text: grp.title }),
                    el(doc, 'ul', { class: 'jdm-step' }, [
                        pointerItem(doc, copy, grp.talk.length || grp.items[0].prove.length ? copy.gap_prove : copy.gap_talk, grp.pointer)
                    ].concat(grp.talk.map(p => pointerItem(doc, copy, copy.gap_talk, p)))),
                    el(doc, 'ul', { class: 'jdm-group' }, grp.items.map(g => el(doc, 'li', {}, [
                        wordHead(doc, copy, g),
                        g.meaning ? el(doc, 'p', { class: 'jdm-if', text: g.meaning }) : null,
                        doneButton(doc, state, g)
                    ])))
                ]);
            });
            panel.appendChild(el(doc, 'ul', { class: 'jdm-items' }, nodes.slice(0, 6)));
            if (nodes.length > 6) {
                panel.appendChild(el(doc, 'details', { class: 'jdm-more' }, [el(doc, 'summary', { text: fill(copy.more, { n: nodes.length - 6 }) }), el(doc, 'ul', { class: 'jdm-items' }, nodes.slice(6))]));
            }
        }
        panel.appendChild(sticky(doc, copy.gaps_sticky_label, copy.gaps_sticky));
        return panel;
    }

    function rupees(n) { return '\u20b9' + Number(n).toLocaleString('en-IN'); }

    /** What the pay figures mean for the student: never a monthly in-hand figure multiplied into a CTC. */
    function payLine(copy, pc) {
        if (pc.annual && pc.month) {
            const same = Math.abs(pc.month * 12 - pc.annual) <= pc.annual * 0.03 && !pc.inHand;
            return same ? fill(copy.pay_both, { annual: pc.annualWords, month: rupees(pc.month) })
                : fill(copy.pay_inhand, { annual: pc.annualWords, month: rupees(pc.month) });
        }
        if (pc.month && pc.inHand) return pc.monthHi ? fill(copy.pay_inhand_range, { lo: rupees(pc.month), hi: rupees(pc.monthHi) })
            : fill(copy.pay_inhand_only, { month: rupees(pc.month) });
        if (pc.monthHi && pc.annualLakhHi) return fill(copy.pay_month_range, { lo: rupees(pc.month), hi: rupees(pc.monthHi), lakh_lo: pc.annualLakh, lakh_hi: pc.annualLakhHi });
        if (pc.annualLakh) return fill(copy.pay_month, { month: rupees(pc.month), lakh: pc.annualLakh });
        return copy.pay_say;
    }

    function plainPanel(doc, state, r) {
        const copy = state.data.copy;
        const panel = el(doc, 'div', { class: 'jdm-panel' });
        panel.appendChild(el(doc, 'h2', { class: 'jdm-h', text: copy.screen_h }));
        if (r.screen.length) {
            const attempts = state.data.rows.attempts;
            panel.appendChild(el(doc, 'ul', { class: 'jdm-screen' }, r.screen.map(s => el(doc, 'li', {}, [el(doc, 'b', { text: s.label }), s.say || '',
                s.id === 'attempts' && attempts && isLive(attempts.title, attempts.day)
                    ? el(doc, 'span', { class: 'jdm-more-line' }, [' ', el(doc, 'a', { href: J.rowHref(state.data, 'attempts'), text: fill(copy.attempts_more, { row: attempts.title, day: attempts.day }) })]) : null]))));
        } else {
            panel.appendChild(el(doc, 'p', { class: 'jdm-p jdm-muted', text: copy.screen_none }));
        }
        if (r.payClauses && r.payClauses.length) {
            const ctc = state.data.rows.ctc;
            panel.appendChild(el(doc, 'h2', { class: 'jdm-h', text: copy.pay_h }));
            panel.appendChild(el(doc, 'ul', { class: 'jdm-screen' }, r.payClauses.map(pc => el(doc, 'li', {}, [
                el(doc, 'b', { text: pc.text }),
                payLine(copy, pc) + ' ',
                pc.fixedVariable ? copy.pay_fixed + ' ' : '',
                ctc && isLive(ctc.title, ctc.day) ? el(doc, 'a', { href: J.rowHref(state.data, 'ctc'), text: fill(copy.pay_ctc, { row: ctc.title, day: ctc.day }) }) : null
            ]))));
        }
        panel.appendChild(el(doc, 'h2', { class: 'jdm-h', text: copy.plain_intro }));
        if (state.aiPending) panel.appendChild(el(doc, 'p', { class: 'jdm-working' }, [el(doc, 'span', { class: 'ap-spinner', 'aria-hidden': 'true' }), copy.plain_working]));
        const loud = r.plain.filter(p => !p.quiet);
        const quiet = r.plain.filter(p => p.quiet);
        const item = p => el(doc, 'li', {}, [
            el(doc, 'p', { class: 'jdm-jd', text: p.line }),
            p.say ? el(doc, 'p', { class: 'jdm-say', text: p.say }) : null,
            p.words.filter(w => w.meaning).length ? el(doc, 'p', { class: 'jdm-say', text: p.words.filter(w => w.meaning).map(w => w.term + ': ' + w.meaning).join(' · ') }) : null,
            p.ask ? el(doc, 'p', { class: 'jdm-ask' }, [el(doc, 'b', { text: copy.plain_ask + ': ' }), p.ask]) : null
        ]);
        panel.appendChild(el(doc, 'ul', { class: 'jdm-plain' }, loud.map(item)));
        if (quiet.length) {
            panel.appendChild(el(doc, 'details', { class: 'jdm-more' }, [el(doc, 'summary', { text: fill(copy.plain_quiet, { n: quiet.length }) }), el(doc, 'ul', { class: 'jdm-plain' }, quiet.map(item))]));
        }
        panel.appendChild(sticky(doc, copy.plain_sticky_label, copy.plain_sticky));
        return panel;
    }

    function resultsCard(doc, state, r) {
        const copy = state.data.copy;
        const card = el(doc, 'section', { class: 'jdm-card', id: 'jdm-results' });
        const n = r.matched.n + (state.extra || []).length;
        const m = r.matched.found + (state.extra || []).filter(w => w.state === 'found').length;
        const score = el(doc, 'p', { class: 'jdm-score', text: fill(copy.score, { n, m }) });
        card.appendChild(score);
        const bar = el(doc, 'div', { class: 'jdm-bar', 'aria-hidden': 'true' }, [
            el(doc, 'span', { class: 'is-found', style: `width:${n ? (100 * m / n).toFixed(1) : 0}%` }),
            el(doc, 'span', { class: 'is-close', style: `width:${n ? (100 * r.matched.close / n).toFixed(1) : 0}%` })
        ]);
        card.appendChild(bar);
        if (r.matched.close) card.appendChild(el(doc, 'p', { class: 'jdm-score-sub', text: fill(copy.score_close, { c: r.matched.close }) }));
        const domains = state.data.domains;
        const pick = el(doc, 'select', { 'aria-label': copy.change_domain });
        domains.forEach(d => pick.appendChild(el(doc, 'option', { value: d.id, text: d.name })));
        pick.value = r.jd.domain || domains[0].id;
        pick.addEventListener('change', () => { state.domain = pick.value; state.run(true); });
        card.appendChild(el(doc, 'p', { class: 'jdm-domain' }, [copy.reads_as + ':', pick]));

        const tabs = el(doc, 'div', { class: 'jdm-tabs', role: 'tablist' });
        const body = el(doc, 'div', { id: 'jdm-panel', role: 'tabpanel' });
        const draw = name => {
            state.tab = name;
            [...tabs.children].forEach(t => t.setAttribute('aria-selected', t.dataset.tab === name ? 'true' : 'false'));
            body.textContent = '';
            const fn = { match: matchPanel, tailor: tailorPanel, gaps: gapsPanel, plain: plainPanel }[name];
            body.appendChild(fn(doc, state, r));
        };
        ['match', 'tailor', 'gaps', 'plain'].forEach(name => {
            tabs.appendChild(el(doc, 'button', { type: 'button', class: 'jdm-tab', role: 'tab', 'data-tab': name, text: copy.tabs[name], onclick: () => draw(name) }));
        });
        card.appendChild(tabs);
        card.appendChild(body);
        state.redraw = () => draw(state.tab || 'match');
        // The AI's answer lands: the score line and only a panel with nothing typed in it (Match, Plain words) redraw.
        state.onAi = () => {
            const n2 = r.matched.n + (state.extra || []).length;
            const m2 = r.matched.found + (state.extra || []).filter(w => w.state === 'found').length;
            score.textContent = fill(copy.score, { n: n2, m: m2 });
            if (state.tab === 'plain' || state.tab === 'match') { r.plain = state.result.plain; draw(state.tab); }
            else r.plain = state.result.plain;
        };
        draw(state.tab || 'match');
        return card;
    }

    function recentCard(doc, state) {
        const copy = state.data.copy;
        const s = store();
        const recent = s ? (s.get().recent || []) : [];
        if (!recent.length) return null;
        return el(doc, 'section', { class: 'jdm-card' }, [
            el(doc, 'h2', { class: 'jdm-h', text: copy.recent_h }),
            el(doc, 'ul', { class: 'jdm-recent' }, recent.map(item => el(doc, 'li', {}, [
                el(doc, 'span', { text: fill(copy.recent_line, { company: item.label || item.company || item.role || 'JD', m: item.m, n: item.n }) }),
                el(doc, 'button', { type: 'button', text: copy.recent_open, onclick: () => {
                    Object.assign(state, { jd: item.jd, jdDraft: item.jd, company: item.company, role: item.role, cvKey: item.cvKey, domain: item.domain || null, copyName: null });
                    // Pasted CV text is not kept: ask for it again instead of matching another CV.
                    if (item.cvKey === 'paste' || !state.cvs.some(c => c.key === item.cvKey)) {
                        Object.assign(state, { cvKey: 'paste', pasted: '', pastedDraft: '', result: null, inputMsg: copy.paste_again, inputMsgKind: 'is-ok' });
                        render(doc, state);
                        return;
                    }
                    state.run();
                } })
            ])))
        ]);
    }

    // ---------- The page ----------

    function render(doc, state) {
        // The sticky tab strip sits right under the top bar, whatever its height on this screen.
        const bar = doc.querySelector('.ap-topbar');
        if (bar && bar.offsetHeight) doc.documentElement.style.setProperty('--jdm-bar', bar.offsetHeight + 'px');
        const main = doc.getElementById('jdm-root');
        main.textContent = '';
        main.appendChild(hero(doc, state.data.copy));
        main.appendChild(inputCard(doc, state));
        if (state.result) main.appendChild(resultsCard(doc, state, state.result));
        else { const recent = recentCard(doc, state); if (recent) main.appendChild(recent); }
        main.appendChild(el(doc, 'p', { class: 'jdm-signoff', text: state.data.copy.signoff }));
    }

    async function start(options) {
        const o = options || {};
        const doc = o.document || root.document;
        const fetchImpl = o.fetch || root.fetch;
        const res = await fetchImpl(J.DATA_URL);
        const data = await res.json();
        const state = { data, jd: '', cvKey: 'master', pasted: '', company: '', role: '', domain: null, tab: 'match',
            accepted: { adds: {}, summary: false }, extra: [], done: new Set(), copyName: null, cvs: listCvs(), cvsPending: true };
        const s = store();
        const last = s ? s.get().last : null;
        if (last) Object.assign(state, { jd: last.jd || '', cvKey: last.cvKey || 'master', company: last.company || '', role: last.role || '' });
        const params = new URLSearchParams((o.location || root.location || {}).search || '');
        const job = params.get('job');
        if (job) {
            const v = await vacancyById(job).catch(() => null);
            if (v) Object.assign(state, { jd: J.plain(v.Description || '').slice(0, J.JD_MAX), company: v.Company || '', role: v.Category || '' });
        }

        state.run = keepTab => {
            state.cvItem = state.cvKey === 'paste' ? null : state.cvs.find(c => c.key === state.cvKey) || null;
            const input = state.cvKey === 'paste' ? { jd: state.jd, cvText: state.pasted } : { jd: state.jd, cv: state.cvItem && state.cvItem.cv };
            const domain = state.domain || null;
            const result = J.run(input, data, { domain, isLive });
            // Not a JD (a cover letter, a mail): say so under the box; no result, nothing remembered.
            if (result.notJd) {
                Object.assign(state, { result: null, inputMsg: data.copy.not_jd, inputMsgKind: 'is-error' });
                render(doc, state);
                return;
            }
            state.result = result;
            // A pasted JD names its role on its first line: the copy is named after it.
            const head = state.result.jd.lines[0] || '';
            if (!state.company && !state.role && head.length <= 60) state.role = head.replace(/[.:]+$/, '');
            state.accepted = { adds: {}, summary: false };
            if (!keepTab) { state.tab = 'match'; state.done = new Set(); }
            state.extra = [];
            state.aiPending = true;
            // A recent match is labelled by the company, else the role the JD names, else the domain it reads as.
            const dName = (data.domains.find(d => d.id === state.result.jd.domain) || {}).name || '';
            const label = state.company || J.copyName('', state.role, data.copy, dName).replace(/ CV$/, '');
            const entry = { at: new Date().toISOString(), jd: state.jd.slice(0, J.JD_MAX), cvKey: state.cvKey, label,
                company: state.company || '', role: state.role || '', domain, n: state.result.matched.n, m: state.result.matched.found };
            remember(entry);
            state.lastEntry = entry;
            render(doc, state);
            const target = doc.getElementById('jdm-results');
            if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            const jdRead = state.result.jd;
            const token = state.result;
            readWithAi(jdRead, fetchImpl).then(ai => {
                if (state.result !== token) return;
                state.aiPending = false;
                if (ai) {
                    state.result.plain = J.plainWords(jdRead, data, ai);
                    state.extra = J.matchExtra(ai.skills, state.result.cv);
                }
                if (typeof state.onAi === 'function') state.onAi();
                // The saved count takes the AI's words too, as the page shows them.
                if (ai && state.lastEntry) {
                    const extra = state.extra || [];
                    remember(Object.assign({}, state.lastEntry, { n: state.result.matched.n + extra.length, m: state.result.matched.found + extra.filter(w => w.state === 'found').length }));
                }
            });
        };
        render(doc, state);
        refreshCvs().then(() => {
            state.cvs = listCvs();
            state.cvsPending = false;
            if (typeof state.onCvs === 'function') state.onCvs();
        });
        if (job && state.jd && state.cvs.length) state.run();
        return state;
    }

    function boot() {
        const gate = root.MSCArticleshipGate;
        const go = () => start().catch(() => {
            const main = root.document.getElementById('jdm-root');
            if (main) main.textContent = 'Please reload the page.';
        });
        if (gate && typeof gate.protect === 'function') gate.protect({ programme: 'fresher', onAllow: go });
        else go();
    }

    const api = Object.freeze({ boot, start, listCvs, saveCopy, searchVacancies, vacancyById, readWithAi, render, marked, fill, payLine });
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherJdMatchPage = api;
})(typeof window !== 'undefined' ? window : globalThis);
