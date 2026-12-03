/**
 * MSC CA Fresher Program: AI Prompt Pack (/msc-ca-fresher-program/ai-prompt-pack/).
 * 56 fill-in-the-bracket prompts and automation recipes across 11 categories with live variable filling,
 * global profile autofill, 1-click Copy with toast, Good vs Bad Prompt toggle, setup steps,
 * and "Never Paste This" privacy & employer AI-policy banner.
 *
 * Browser: window.MSCFresherAIPromptPack.start(). Node tests: require('./scripts/fresher-ai-prompt-pack.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherAIPromptPack = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/ai-prompt-pack/prompts.json';
    const PDF_URL = '/msc-ca-fresher-program/ai-prompt-pack/ai-prompt-pack.pdf';
    const TOOL_ID = 'ai-prompt-pack';
    const FALLBACK_KEY = 'msc.fresher.ai-prompt-pack.v1';

    const VAR_RE = /\[([^\[\]\n]{2,180})\]/g;

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    // ---------------- Pure Helpers ----------------

    /** Map shared quick-profile fields to matching prompt bracket names. */
    function resolveVariableValue(varName, cardValues, profile) {
        const local = cardValues && cardValues[varName];
        if (local && String(local).trim()) return String(local).trim();
        if (!profile) return '';
        const low = varName.toLowerCase();
        if ((low === 'target domain' || low === 'domain') && profile.domain) return profile.domain.trim();
        if ((low === 'city' || low === 'preferred cities') && profile.city) return profile.city.trim();
        if ((low === 'company name') && profile.company) return profile.company.trim();
        if ((low === 'attempt' || low.startsWith('attempt')) && profile.attempt) return profile.attempt.trim();
        return '';
    }

    /** Plain-text prompt with filled variables substituted cleanly for clipboard copy. */
    function fillPrompt(promptText, cardValues, profile) {
        return String(promptText || '').replace(VAR_RE, (full, name) => {
            if (/^(VERIFY|CHECK BARE ACT)/i.test(name)) return full;
            const val = resolveVariableValue(name.trim(), cardValues, profile);
            return val ? val : full;
        });
    }

    /** Count how many fill-in brackets remain unfilled in a prompt. */
    function countUnfilled(promptObj, cardValues, profile) {
        const vars = (promptObj && promptObj.variables) || [];
        let left = 0;
        for (const v of vars) {
            if (!resolveVariableValue(v, cardValues, profile)) left += 1;
        }
        return left;
    }

    /** Highlighted HTML preview of a prompt (filled = blue badge, unfilled = amber badge). */
    function renderPromptHtml(promptText, cardValues, profile) {
        const parts = [];
        let last = 0;
        const text = String(promptText || '');
        VAR_RE.lastIndex = 0;
        let m;
        while ((m = VAR_RE.exec(text))) {
            parts.push(esc(text.slice(last, m.index)));
            const name = m[1].trim();
            if (/^(VERIFY|CHECK BARE ACT)/i.test(name)) {
                parts.push(esc(m[0]));
            } else {
                const val = resolveVariableValue(name, cardValues, profile);
                if (val) parts.push('<span class="aip-slot-filled">' + esc(val) + '</span>');
                else parts.push('<span class="aip-slot-empty">' + esc(m[0]) + '</span>');
            }
            last = VAR_RE.lastIndex;
        }
        parts.push(esc(text.slice(last)));
        return parts.join('');
    }

    function filterPrompts(prompts, opts) {
        const o = opts || {};
        const cat = o.category || 'all';
        const q = String(o.query || '').trim().toLowerCase();
        const savedSet = new Set(o.savedIds || []);
        return (prompts || []).filter(p => {
            if (cat === 'saved') {
                if (!savedSet.has(p.id)) return false;
            } else if (cat !== 'all' && p.category !== cat) {
                return false;
            }
            if (q) {
                const hay = [p.id, p.title, p.when, p.prompt, p.padamTip, p.badge || '', (p.setupSteps || []).join(' '), (p.tags || []).join(' ')].join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    // ---------------- Persistence ----------------

    function openStore() {
        const defaults = {
            savedIds: [],
            profile: { domain: '', city: '', company: '', attempt: '' },
            values: {},
            safetyCollapsed: false
        };
        const P = root.MSCArticleshipProgress;
        if (P && typeof P.open === 'function') {
            try { return P.open(TOOL_ID, { defaults }); } catch (_) {}
        }
        return {
            get() {
                try {
                    const raw = root.localStorage && root.localStorage.getItem(FALLBACK_KEY);
                    return raw ? Object.assign(JSON.parse(JSON.stringify(defaults)), JSON.parse(raw)) : JSON.parse(JSON.stringify(defaults));
                } catch (_) { return JSON.parse(JSON.stringify(defaults)); }
            },
            update(fn) {
                const cur = this.get();
                const next = typeof fn === 'function' ? (fn(cur) || cur) : Object.assign(cur, fn);
                try { if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(next)); } catch (_) {}
                return next;
            }
        };
    }

    // ---------------- Browser Controller ----------------

    let state = null;
    let toastTimer = null;

    function showToast(msg) {
        const old = root.document.getElementById('aip-toast');
        if (old) old.remove();
        if (toastTimer) clearTimeout(toastTimer);
        const el = root.document.createElement('div');
        el.id = 'aip-toast';
        el.className = 'aip-toast';
        el.setAttribute('role', 'status');
        el.textContent = msg;
        root.document.body.appendChild(el);
        toastTimer = setTimeout(() => { if (el.parentNode) el.remove(); }, 3000);
    }

    function persist() {
        if (!state || !state.store) return;
        state.store.update({
            savedIds: Array.from(state.savedIds),
            profile: state.profile,
            values: state.values,
            safetyCollapsed: state.safetyCollapsed
        });
    }

    function renderCard(p, catMap) {
        const cardVals = state.values[p.id] || {};
        const unfilled = countUnfilled(p, cardVals, state.profile);
        const isSaved = state.savedIds.has(p.id);
        const showGvb = state.showAllGvb || state.openGvb.has(p.id);
        const vars = p.variables || [];
        const varsOpen = state.openVars.has(p.id);

        const gvbHtml = showGvb ? '<div class="aip-gvb-box">' +
            '<div class="aip-bad"><b>✗ Weak prompt (skip this)</b>' + esc(p.badPrompt) + '</div>' +
            '<div class="aip-good"><b>✓ Why this MSC prompt works</b>' + esc(p.whyBetter) + '</div>' +
            '</div>' : '';

        const varsGrid = vars.length ? '<div class="aip-vars">' +
            '<div class="aip-vars-head">' +
            '<span>Fill brackets (' + (vars.length - unfilled) + '/' + vars.length + ' filled)</span>' +
            '<div>' +
            (vars.length > 2 ? '<button type="button" class="aip-vars-reset" data-toggle-vars="' + esc(p.id) + '">' + (varsOpen ? 'Hide inputs' : 'Fill ' + vars.length + ' fields') + '</button> · ' : '') +
            '<button type="button" class="aip-vars-reset" data-reset-card="' + esc(p.id) + '">Clear</button>' +
            '</div></div>' +
            ((vars.length <= 2 || varsOpen) ? '<div class="aip-vars-grid">' + vars.map(v => {
                const curVal = resolveVariableValue(v, cardVals, state.profile);
                return '<div class="aip-var-field"><label>' + esc(v) + '</label>' +
                    '<input type="text" data-pid="' + esc(p.id) + '" data-var="' + esc(v) + '" placeholder="Type ' + esc(v) + '…" value="' + esc(curVal) + '"></div>';
            }).join('') + '</div>' : '') +
            '</div>' : '';

        const setupHtml = (p.setupSteps && p.setupSteps.length) ? '<details class="aip-setup">' +
            '<summary>Quick setup steps (' + p.setupSteps.length + ' steps)</summary>' +
            '<ol>' + p.setupSteps.map(s => '<li>' + esc(s) + '</li>').join('') + '</ol></details>' : '';

        return '<article class="ap-card aip-card" data-card-id="' + esc(p.id) + '">' +
            '<div class="aip-card-head">' +
            '<div><div class="aip-card-meta"><span class="aip-id">' + esc(p.id) + '</span>' +
            (p.badge ? '<span class="aip-badge">' + esc(p.badge) + '</span>' : '') +
            '<span class="aip-cat-tag">' + esc((catMap[p.category] && catMap[p.category].short) || p.category) + '</span></div>' +
            '<h2 class="aip-title">' + esc(p.title) + '</h2>' +
            '<p class="aip-when">' + esc(p.when) + '</p></div>' +
            '<button type="button" class="aip-star' + (isSaved ? ' is-saved' : '') + '" data-star="' + esc(p.id) + '" aria-label="' + (isSaved ? 'Remove bookmark' : 'Bookmark prompt') + '" title="' + (isSaved ? 'Saved' : 'Save prompt') + '">' + (isSaved ? '★' : '☆') + '</button>' +
            '</div>' +
            gvbHtml +
            varsGrid +
            '<div class="aip-prompt-box" data-preview="' + esc(p.id) + '">' + renderPromptHtml(p.prompt, cardVals, state.profile) + '</div>' +
            setupHtml +
            '<div class="aip-tip"><b>Check before using:</b> ' + esc(p.padamTip) + '</div>' +
            '<div class="aip-card-actions">' +
            '<button type="button" class="aip-copy-btn" data-copy="' + esc(p.id) + '">Copy prompt</button>' +
            '<button type="button" class="aip-btn-ghost" data-toggle-gvb="' + esc(p.id) + '">' + (showGvb ? 'Hide Weak vs Good' : 'Good vs Bad Prompt') + '</button>' +
            (unfilled > 0 ? '<span class="aip-unfilled-note" data-unfilled="' + esc(p.id) + '">' + unfilled + ' bracket' + (unfilled === 1 ? '' : 's') + ' left</span>' : '<span class="aip-unfilled-note" style="color:var(--ap-success)" data-unfilled="' + esc(p.id) + '">Ready to paste ✓</span>') +
            '</div></article>';
    }

    function draw() {
        const app = root.document.getElementById('aip-app');
        if (!app || !state) return;
        const data = state.data;
        const catMap = {};
        const counts = { all: data.prompts.length, saved: state.savedIds.size };
        data.categories.forEach(c => { catMap[c.id] = c; counts[c.id] = 0; });
        data.prompts.forEach(p => { if (counts[p.category] != null) counts[p.category] += 1; });

        const filtered = filterPrompts(data.prompts, {
            category: state.category,
            query: state.query,
            savedIds: Array.from(state.savedIds)
        });

        const safetyBanner = '<section class="ap-card aip-safety" aria-label="Privacy and AI policy rules">' +
            '<div class="aip-safety-head">' +
            '<h2 class="aip-safety-title">Never Paste This into Public AI Tools</h2>' +
            '<button type="button" class="aip-safety-toggle" data-action="toggle-safety">' + (state.safetyCollapsed ? 'Show rules' : 'Hide') + '</button>' +
            '</div>' +
            (state.safetyCollapsed ? '' : '<ul class="aip-safety-list">' + (data.neverPaste || []).map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>') +
            '</section>';

        const totalCount = data.prompts.length;
        const activeCat = catMap[state.category];
        const catBanner = activeCat && activeCat.desc
            ? '<div class="aip-cat-banner"><b>' + esc(activeCat.name) + ':</b> ' + esc(activeCat.desc) + '</div>'
            : '';

        const profileStrip = '<details class="ap-card aip-profile">' +
            '<summary>Quick-fill your profile once (auto-fills [Target Domain], [City], [Company Name], [Attempt] across all ' + totalCount + ' prompts &amp; recipes)</summary>' +
            '<div class="aip-profile-grid">' +
            '<label>Target Domain<input type="text" data-profile="domain" placeholder="e.g. Statutory Audit / FP&A" value="' + esc(state.profile.domain) + '"></label>' +
            '<label>Preferred City<input type="text" data-profile="city" placeholder="e.g. Mumbai / Bengaluru" value="' + esc(state.profile.city) + '"></label>' +
            '<label>Company Name<input type="text" data-profile="company" placeholder="e.g. EY India / HDFC Bank" value="' + esc(state.profile.company) + '"></label>' +
            '<label>Attempt &amp; Batch<input type="text" data-profile="attempt" placeholder="e.g. Nov 2026, 1st attempt" value="' + esc(state.profile.attempt) + '"></label>' +
            '</div></details>';

        const catButtons = '<button type="button" class="aip-cat' + (state.category === 'all' ? ' is-on' : '') + '" data-cat="all">All <span class="aip-cnt">' + counts.all + '</span></button>' +
            data.categories.map(c => '<button type="button" class="aip-cat' + (state.category === c.id ? ' is-on' : '') + '" data-cat="' + esc(c.id) + '">' + esc(c.short) + ' <span class="aip-cnt">' + counts[c.id] + '</span></button>').join('') +
            '<button type="button" class="aip-cat' + (state.category === 'saved' ? ' is-on' : '') + '" data-cat="saved">★ Saved <span class="aip-cnt">' + counts.saved + '</span></button>';

        const controls = '<div class="aip-controls">' +
            '<div class="aip-search-row">' +
            '<input id="aip-search" class="aip-search" type="search" placeholder="Search ' + totalCount + ' prompts &amp; recipes (e.g. Apps Script, VBA, NotebookLM, GSTR-2B, cold email, SAP)…" value="' + esc(state.query) + '" aria-label="Search prompts">' +
            '<button type="button" class="aip-gvb-global' + (state.showAllGvb ? ' is-on' : '') + '" data-action="toggle-all-gvb">' + (state.showAllGvb ? 'Showing Good vs Bad ✓' : 'Show All Good vs Bad') + '</button>' +
            '</div>' +
            '<div class="aip-cats" role="tablist" aria-label="Prompt categories">' + catButtons + '</div></div>';

        const listHtml = filtered.length
            ? catBanner + '<div class="aip-list">' + filtered.map(p => renderCard(p, catMap)).join('') + '</div>'
            : '<div class="ap-card aip-empty"><p>No prompts match your filter. Try clearing the search box or switching back to All.</p>' +
              '<button type="button" class="aip-btn-ghost" data-action="reset-filter">Show all ' + totalCount + ' prompts</button></div>';

        app.innerHTML =
            '<section class="ap-hero aip-hero">' +
            '<div><p class="aip-day">Day 9 · AI at Work &amp; Job Hunt</p>' +
            '<h1 class="ap-title">AI <span class="ap-mark">Prompt Pack</span></h1>' +
            '<p class="aip-lede">' + totalCount + ' battle-tested, fill-in-the-bracket prompts &amp; automation recipes built for Indian CA freshers — fill your details inline and copy in one tap.</p></div>' +
            '<div class="aip-hero-actions">' +
            '<a class="ap-btn" href="' + PDF_URL + '" download="msc-ai-prompt-pack.pdf">Download PDF Pack</a>' +
            '</div></section>' +
            safetyBanner +
            profileStrip +
            controls +
            listHtml;
    }

    function updateSingleCardPreview(pid) {
        const p = state.data.prompts.find(x => x.id === pid);
        if (!p) return;
        const cardVals = state.values[pid] || {};
        const prev = root.document.querySelector('[data-preview="' + pid + '"]');
        if (prev) prev.innerHTML = renderPromptHtml(p.prompt, cardVals, state.profile);
        const unfEl = root.document.querySelector('[data-unfilled="' + pid + '"]');
        if (unfEl) {
            const left = countUnfilled(p, cardVals, state.profile);
            unfEl.textContent = left > 0 ? (left + ' bracket' + (left === 1 ? '' : 's') + ' left') : 'Ready to paste ✓';
            unfEl.style.color = left > 0 ? '#b45309' : 'var(--ap-success)';
        }
    }

    function onInput(ev) {
        if (!state) return;
        const t = ev.target;
        if (!t) return;

        if (t.id === 'aip-search') {
            state.query = t.value;
            draw();
            const again = root.document.getElementById('aip-search');
            if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
            return;
        }
        if (t.hasAttribute && t.hasAttribute('data-profile')) {
            const k = t.getAttribute('data-profile');
            state.profile[k] = t.value;
            persist();
            // Live update all visible prompt previews without re-rendering focused input!
            state.data.prompts.forEach(p => updateSingleCardPreview(p.id));
            return;
        }
        if (t.hasAttribute && t.hasAttribute('data-pid')) {
            const pid = t.getAttribute('data-pid');
            const vname = t.getAttribute('data-var');
            state.values[pid] = state.values[pid] || {};
            state.values[pid][vname] = t.value;
            persist();
            updateSingleCardPreview(pid);
        }
    }

    function copyText(text) {
        if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
            return root.navigator.clipboard.writeText(text);
        }
        return new Promise((resolve, reject) => {
            try {
                const ta = root.document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                root.document.body.appendChild(ta);
                ta.select();
                root.document.execCommand('copy');
                ta.remove();
                resolve();
            } catch (e) { reject(e); }
        });
    }

    function onClick(ev) {
        if (!state) return;
        const el = ev.target.closest ? ev.target.closest('[data-cat],[data-star],[data-copy],[data-toggle-gvb],[data-toggle-vars],[data-reset-card],[data-action]') : null;
        if (!el) return;

        if (el.hasAttribute('data-cat')) {
            state.category = el.getAttribute('data-cat');
            draw();
            return;
        }
        if (el.hasAttribute('data-star')) {
            const pid = el.getAttribute('data-star');
            if (state.savedIds.has(pid)) state.savedIds.delete(pid);
            else state.savedIds.add(pid);
            persist();
            draw();
            return;
        }
        if (el.hasAttribute('data-toggle-gvb')) {
            const pid = el.getAttribute('data-toggle-gvb');
            if (state.openGvb.has(pid)) state.openGvb.delete(pid);
            else state.openGvb.add(pid);
            draw();
            return;
        }
        if (el.hasAttribute('data-toggle-vars')) {
            const pid = el.getAttribute('data-toggle-vars');
            if (state.openVars.has(pid)) state.openVars.delete(pid);
            else state.openVars.add(pid);
            draw();
            return;
        }
        if (el.hasAttribute('data-reset-card')) {
            const pid = el.getAttribute('data-reset-card');
            delete state.values[pid];
            persist();
            draw();
            return;
        }
        if (el.hasAttribute('data-copy')) {
            const pid = el.getAttribute('data-copy');
            const p = state.data.prompts.find(x => x.id === pid);
            if (!p) return;
            const filled = fillPrompt(p.prompt, state.values[pid], state.profile);
            const left = countUnfilled(p, state.values[pid], state.profile);
            copyText(filled).then(() => {
                el.classList.add('is-copied');
                el.textContent = 'Copied ✓';
                setTimeout(() => { el.classList.remove('is-copied'); el.textContent = 'Copy prompt'; }, 1800);
                showToast(left > 0
                    ? 'Copied ' + pid + ' — remember to replace ' + left + ' remaining [bracket]' + (left === 1 ? '' : 's') + ' before sending!'
                    : 'Copied ' + pid + ' ready to paste!');
            }).catch(() => showToast('Copy blocked — select and copy the text box directly.'));
            return;
        }

        const action = el.getAttribute('data-action');
        if (action === 'toggle-safety') {
            state.safetyCollapsed = !state.safetyCollapsed;
            persist();
            draw();
        } else if (action === 'toggle-all-gvb') {
            state.showAllGvb = !state.showAllGvb;
            draw();
        } else if (action === 'reset-filter') {
            state.category = 'all';
            state.query = '';
            draw();
        }
    }

    async function start() {
        const app = root.document.getElementById('aip-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        let data = { categories: [], prompts: [], neverPaste: [] };
        try {
            const res = await root.fetch(DATA_URL, { cache: 'no-cache' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            data = await res.json();
        } catch (_) {
            if (app) app.innerHTML = '<p class="aip-none">Could not load the prompt pack. Refresh and try again.</p>';
            return;
        }
        await allowed;
        const store = openStore();
        const saved = store.get();
        let myDom = '';
        try {
            if (root.MSCArticleshipProgress && root.MSCArticleshipProgress.getMyDomain) {
                const slug = root.MSCArticleshipProgress.getMyDomain();
                if (slug && root.MSCArticleshipProgress.domainLabel) myDom = root.MSCArticleshipProgress.domainLabel(slug);
            }
        } catch (_) {}

        const profile = Object.assign({ domain: myDom || '', city: '', company: '', attempt: '' }, saved.profile || {});
        state = {
            data,
            store,
            category: 'all',
            query: '',
            showAllGvb: false,
            openGvb: new Set(),
            openVars: new Set(['P01']),
            savedIds: new Set(saved.savedIds || []),
            profile,
            values: saved.values || {},
            safetyCollapsed: Boolean(saved.safetyCollapsed)
        };

        root.document.addEventListener('input', onInput);
        root.document.addEventListener('click', onClick);
        draw();
    }

    return {
        DATA_URL, PDF_URL, TOOL_ID,
        resolveVariableValue, fillPrompt, countUnfilled, renderPromptHtml, filterPrompts, start
    };
});
