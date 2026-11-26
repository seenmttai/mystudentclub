/**
 * MSC CA Fresher Program: the AI Note Writer's fresher mode on /linkedin-connection-message.html.
 *
 * A fresher student fills who the person is, the one true thing they share and one line about themselves. The page
 * builds a note from those words alone (compose), asks the note Worker for a better-worded one (fresher mode), and
 * shows the Worker's note only when it passes the same guard as the built one (checkNote): 200 characters at most,
 * no ask, and no shared tie, name or number the student did not give. Otherwise the built note is shown.
 *
 * Data: /msc-ca-fresher-program/ai-note-writer/note-writer.json (generated; never typed here).
 * Browser: window.MSCFresherNoteWriter. Node (tests): require('./scripts/fresher-note-writer.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherNoteWriter = api;
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/ai-note-writer/note-writer.json';
    const STORE_KEY = 'msc.fresher.ai-note-writer';
    // Courses that open fresher mode: the programme's slug and the LMS aliases that map to it (as the CV Reviewer's).
    const COURSES = ['msc-ca-freshers-program', 'msc-ca-fresher-program', 'msc-ca-freshers', 'ca-freshers-program',
        'ca-freshers', 'freshers'];
    const FIELDS = ['name', 'team', 'company', 'kind', 'thing', 'consent', 'status', 'monthYear', 'domain', 'line'];

    // ---------- text helpers ----------

    /** LinkedIn counts characters, not UTF-16 units. */
    function length(text) {
        return Array.from(String(text || '')).length;
    }

    /** One line, single spaces, straight quotes, no wrapping quotes or "Note:" label a model may add. */
    function normalise(text) {
        let s = String(text == null ? '' : text)
            .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
            .replace(/\s+/g, ' ').trim();
        s = s.replace(/^(connection )?note\s*:\s*/i, '');
        for (let i = 0; i < 2; i++) {
            const m = s.match(/^["'`](.*)["'`]$/);
            if (m) s = m[1].trim();
        }
        return s;
    }

    /** A field as the student typed it, tidied: one line, no trailing full stop or comma. */
    function field(value) {
        return normalise(value).replace(/[\s.,;:]+$/, '');
    }

    function escapeRe(s) {
        return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function hasPhrase(text, phrase) {
        return new RegExp('(^|[^a-z0-9])' + escapeRe(phrase.toLowerCase()) + '(?=$|[^a-z0-9])').test(String(text).toLowerCase());
    }

    function words(text) {
        return (String(text || '').toLowerCase().match(/[a-z0-9&]+(?:['.&-][a-z0-9&]+)*/g) || []);
    }

    function numbers(text) {
        return String(text || '').match(/\d+/g) || [];
    }

    function kindOf(data, id) {
        return data.kinds.find(k => k.id === id) || data.kinds[0];
    }

    function domainOf(data, id) {
        return data.domains.find(d => d.id === id) || null;
    }

    // ---------- input ----------

    /** The student's fields, tidied. */
    function clean(input) {
        const out = {};
        FIELDS.forEach(f => { out[f] = input && input[f] != null ? input[f] : ''; });
        ['name', 'team', 'company', 'thing', 'monthYear'].forEach(f => { out[f] = field(out[f]); });
        out.line = normalise(out.line);
        out.consent = out.consent === true || out.consent === 'true' || out.consent === 'on';
        out.status = out.status === 'cleared' ? 'cleared' : 'awaiting';
        out.kind = String(out.kind || 'work');
        out.domain = String(out.domain || '');
        return out;
    }

    /** The first ask word found in the text, or ''. */
    function findAsk(text, data) {
        if (/\?/.test(String(text || ''))) return '?';
        return data.askWords.find(w => hasPhrase(text, w)) || '';
    }

    /** Problems with what the student typed: [{ field, message }]. Empty = ready to write. */
    function checkInput(raw, data) {
        const input = clean(raw);
        const w = data.words.err;
        const errors = [];
        const kind = kindOf(data, input.kind);
        if (!input.name) errors.push({ field: 'name', message: w.name });
        if (kind.id === 'work' && !input.team && !input.company) errors.push({ field: 'team', message: w.who });
        if (kind.thing && !input.thing) errors.push({ field: 'thing', message: w.thing });
        if (kind.consent && !input.consent) errors.push({ field: 'consent', message: w.consent });
        if (input.status === 'cleared' && !/^[A-Za-z]{3,9}\.? \d{4}$/.test(input.monthYear)) {
            errors.push({ field: 'monthYear', message: w.monthYear });
        }
        Object.keys(data.max).forEach(f => {
            if (length(input[f]) > data.max[f]) errors.push({ field: f, message: w.field.replace('{max}', data.max[f]) });
        });
        ['name', 'team', 'company', 'thing', 'line'].forEach(f => {
            const ask = findAsk(input[f], data);
            if (ask && !errors.some(e => e.field === f)) errors.push({ field: f, message: ask === '?' ? w.askQuestion : w.ask.replace('{word}', ask) });
        });
        return errors;
    }

    // ---------- the built note ----------

    function greeting(name) {
        return (/^(mr|mrs|ms|dr)\.? /i.test(name) ? 'Hello ' : 'Hi ') + name + ', ';
    }

    /** "You judged ..." after "Hi X, " reads "you judged ...". A name or "I" keeps its capital. */
    function openerCase(text) {
        const first = (text.match(/^[A-Za-z']+/) || [''])[0];
        if (['You', 'Your', 'We', 'Our', 'The', 'My', 'In', 'At', 'On', 'Saw', 'Thank', 'Thanks'].indexOf(first) >= 0) {
            return text.charAt(0).toLowerCase() + text.slice(1);
        }
        return text;
    }

    function sentence(text) {
        const s = normalise(text);
        if (!s) return '';
        const capped = s.charAt(0).toUpperCase() + s.slice(1);
        return /[.!]$/.test(capped) ? capped : capped + '.';
    }

    /** The frames of a kind the student's fields can fill, fullest first. */
    function openers(kind, input) {
        return kind.frames.filter(frame => ['thing', 'team', 'company'].every(f => frame.indexOf('{' + f + '}') < 0 || input[f]))
            .map(frame => {
                // "Ishaan Paranjpe, my articleship manager, suggested ...": close the student's aside with its comma.
                const thingText = kind.id === 'mutual' && input.thing.indexOf(',') >= 0 ? input.thing + ',' : input.thing;
                const filled = frame.replace('{thing}', thingText).replace('{team}', input.team).replace('{company}', input.company);
                return kind.id === 'other' ? openerCase(filled.replace(/\.\.$/, '.').replace(/([.!])\.$/, '$1')) : filled;
            });
    }

    /**
     * The note from the student's words and 4.5's shape. It drops, in this order, the closer, the domain, the company
     * part of the opener and the student's line, until it fits the limit. { ok, note, dropped } or { ok: false, field }.
     */
    function compose(raw, data) {
        const input = clean(raw);
        const kind = kindOf(data, input.kind);
        const status = data.status.find(s => s.id === input.status) || data.status[1];
        const domain = domainOf(data, input.domain);
        const ops = openers(kind, input);
        if (!input.name || !ops.length) return { ok: false, field: !input.name ? 'name' : 'thing' };
        const statusText = status.sentence.replace('{monthYear}', input.monthYear);
        const line = sentence(input.line);
        const options = [];
        ops.forEach((opener, oi) => {
            [true, false].forEach(withLine => {
                [true, false].forEach(withDomain => {
                    [true, false].forEach(withCloser => {
                        if (withLine && !line) return;
                        if (withDomain && !domain) return;
                        const parts = [greeting(input.name) + opener,
                            statusText + (withDomain ? data.domainClause.replace('{domain}', domain.inSentence) : '') + '.'];
                        if (withLine) parts.push(line);
                        if (withCloser) parts.push(data.closer);
                        const cost = (withCloser ? 0 : 1) + (domain && !withDomain ? 2 : 0) + oi * 4 + (line && !withLine ? 16 : 0);
                        const dropped = [];
                        if (!withCloser) dropped.push('closer');
                        if (domain && !withDomain) dropped.push('domain');
                        if (oi) dropped.push('opener');
                        if (line && !withLine) dropped.push('line');
                        options.push({ note: parts.join(' '), cost, dropped });
                    });
                });
            });
        });
        options.sort((a, b) => a.cost - b.cost);
        const fit = options.find(o => length(o.note) <= data.limit);
        if (fit) return { ok: true, note: fit.note, dropped: fit.dropped };
        return { ok: false, field: kind.thing ? 'thing' : (length(input.team) > length(input.company) ? 'team' : 'company') };
    }

    // ---------- the guard ----------

    /** Every word the student gave, plus the chosen kind's own opener, the status sentence and the closer. */
    function allowedText(input, data) {
        const kind = kindOf(data, input.kind);
        const status = data.status.find(s => s.id === input.status) || data.status[1];
        const domain = domainOf(data, input.domain);
        return [input.name, input.team, input.company, input.thing, input.line, input.monthYear,
            domain ? domain.inSentence + ' ' + domain.name : '', kind.frames.join(' '), status.sentence, data.closer,
            data.domainClause].join(' ');
    }

    /**
     * { ok, problems: [code...] } for a note against what the student gave. Codes: empty, long, ask:<word>,
     * claim:<word>, self:<word>, name:<Word>, number:<n>, greeting, status, prefix, link.
     */
    function checkNote(note, raw, data) {
        const input = clean(raw);
        const text = normalise(note);
        const problems = [];
        if (!text) return { ok: false, problems: ['empty'] };
        if (length(text) > data.limit) problems.push('long');
        const ask = findAsk(text, data);
        if (ask) problems.push('ask:' + ask);
        const allowed = allowedText(input, data);
        data.claimWords.concat(data.selfClaimWords).forEach(w => {
            if (hasPhrase(text, w) && !hasPhrase(allowed, w)) {
                problems.push((data.claimWords.indexOf(w) >= 0 ? 'claim:' : 'self:') + w);
            }
        });
        // A capitalised word must be one the student gave (any letter run of it: "GSTR-9", "S/4HANA") or a plain one.
        const known = new Set(words(allowed).concat(allowed.toLowerCase().match(/[a-z&]+/g) || [],
            data.alwaysCaps.map(w => w.toLowerCase())));
        (text.match(/[A-Z][A-Za-z&]*(?:['.][A-Za-z]+)*/g) || []).forEach(token => {
            const bare = token.replace(/\.$/, '').toLowerCase();
            const parts = bare.split(/['.]/);
            if (!known.has(bare) && !known.has(parts[0])) problems.push('name:' + token);
        });
        const givenNumbers = new Set(numbers(allowed));
        numbers(text).forEach(n => { if (!givenNumbers.has(n)) problems.push('number:' + n); });
        if (input.name && !hasPhrase(text, input.name)) problems.push('greeting');
        if (input.status === 'cleared') {
            if (!/cleared CA Final/i.test(text) || (input.monthYear && !hasPhrase(text, input.monthYear))) problems.push('status');
            if (/awaiting/i.test(text)) problems.push('status');
        } else if (!/awaiting my CA Final result/i.test(text) || /\bcleared\b/i.test(text)) {
            problems.push('status');
        }
        if (/\bCA (?!Final)[A-Z][a-z]+/.test(text)) problems.push('prefix');
        if (/https?:|www\.|@|#|\p{Extended_Pictographic}/u.test(text)) problems.push('link');
        return { ok: problems.length === 0, problems: [...new Set(problems)] };
    }

    // ---------- the Worker ----------

    function request(raw, data, draft) {
        const input = clean(raw);
        const kind = kindOf(data, input.kind);
        const domain = domainOf(data, input.domain);
        return {
            mode: 'fresher',
            prompt: data.ai.prompt,
            limit: data.limit,
            target: data.aiTarget,
            person: { name: input.name, team: input.team, company: input.company },
            share: { kind: kind.id, label: kind.label, text: input.thing, opener: kind.frames[0] },
            me: {
                status: input.status,
                monthYear: input.status === 'cleared' ? input.monthYear : '',
                domain: domain ? domain.inSentence : '',
                line: input.line
            },
            draft
        };
    }

    /** The note to show: the Worker's when it is a fresher reply that passes the guard, else the built one. */
    function pickNote(reply, raw, data, built) {
        if (reply && reply.mode === 'fresher' && typeof reply.linkedin_note === 'string') {
            const note = normalise(reply.linkedin_note);
            if (checkNote(note, raw, data).ok) return { note, source: 'ai' };
        }
        return { note: built, source: 'rule' };
    }

    async function askWorker(raw, data, built, fetchImpl) {
        const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
        if (!doFetch || !data.ai || !data.ai.endpoint) return null;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), data.ai.timeoutMs || 20000) : null;
        try {
            const response = await doFetch(data.ai.endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(request(raw, data, built)),
                signal: controller ? controller.signal : undefined
            });
            if (!response.ok) return null;
            return await response.json();
        } catch (_) {
            return null;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /** compose → Worker → guard. { ok, note, source } or { ok: false, errors }. */
    async function write(raw, data, fetchImpl) {
        const errors = checkInput(raw, data);
        if (errors.length) return { ok: false, errors };
        const built = compose(raw, data);
        if (!built.ok) {
            const label = built.field === 'thing' ? (kindOf(data, clean(raw).kind).thing || {}).label : data.words[built.field].label;
            return { ok: false, errors: [{ field: built.field, message: data.words.err.tooLong.replace('{field}', label) }] };
        }
        const reply = await askWorker(raw, data, built.note, fetchImpl);
        return Object.assign({ ok: true }, pickNote(reply, raw, data, built.note));
    }

    // ---------- who gets fresher mode ----------

    /** ?mode=general keeps the old page; ?mode=fresher opens this; else a CA Fresher Program enrolment does. */
    async function isFresherUser(client, userId, search, courses) {
        const mode = new URLSearchParams(search || '').get('mode');
        if (mode === 'general') return false;
        if (mode === 'fresher') return true;
        if (!client || !userId) return false;
        try {
            const { data, error } = await client.from('enrollment').select('course').eq('uuid', userId);
            if (error) return false;
            const list = (courses || COURSES).map(c => c.toLowerCase());
            return (data || []).some(row => list.indexOf(String(row.course || '').trim().toLowerCase()) >= 0);
        } catch (_) {
            return false;
        }
    }

    // ---------- the page ----------

    function el(doc, tag, attrs, children) {
        const node = doc.createElement(tag);
        Object.keys(attrs || {}).forEach(k => {
            if (k === 'text') node.textContent = attrs[k];
            else if (k === 'className') node.className = attrs[k];
            else node.setAttribute(k, attrs[k]);
        });
        (children || []).forEach(c => { if (c) node.appendChild(c); });
        return node;
    }

    function readStore(storage) {
        try { return JSON.parse(storage.getItem(STORE_KEY) || 'null') || {}; } catch (_) { return {}; }
    }

    function writeStore(storage, value) {
        try { storage.setItem(STORE_KEY, JSON.stringify(value)); } catch (_) { /* storage blocked */ }
    }

    /** The pointers that name a course row are drawn only for rows in the course. */
    function rowLive(root, pointer) {
        const programme = root && root.MSCFresherProgramme;
        if (!programme || !Array.isArray(programme.rowsNotLive)) return true;
        return !programme.rowsNotLive.some(r => r.day === pointer.day && r.title === pointer.title);
    }

    /**
     * Draws fresher mode into opts.container and wires it. opts: { doc, container, data, storage, fetchImpl, root,
     * clipboard }. Returns { form, output, count, copy } for tests.
     */
    function mount(opts) {
        const doc = opts.doc;
        const data = opts.data;
        const w = data.words;
        const storage = opts.storage || { getItem: () => null, setItem() {} };
        const saved = readStore(storage);
        const root = opts.root || (typeof window !== 'undefined' ? window : null);
        const box = opts.container;
        box.innerHTML = '';
        box.classList.remove('hidden');
        box.classList.add('fnw');

        const input = (id, spec, type) => el(doc, 'input', { id: 'fnw-' + id, name: id, type: type || 'text', className: 'form-input', placeholder: spec.hint || '', autocomplete: 'off' });
        const group = (id, label, control, extra) => el(doc, 'div', { className: 'form-group', 'data-field': id }, [
            el(doc, 'label', { for: 'fnw-' + id, text: label }), control, extra || null,
            el(doc, 'p', { className: 'fnw-error hidden', id: 'fnw-err-' + id, role: 'alert' })]);

        const kindSelect = el(doc, 'select', { id: 'fnw-kind', name: 'kind', className: 'form-input' },
            data.kinds.map(k => el(doc, 'option', { value: k.id, text: k.label })));
        const statusSelect = el(doc, 'select', { id: 'fnw-status', name: 'status', className: 'form-input' },
            data.status.map(s => el(doc, 'option', { value: s.id, text: s.label })));
        const domainSelect = el(doc, 'select', { id: 'fnw-domain', name: 'domain', className: 'form-input' },
            [el(doc, 'option', { value: '', text: w.domain.skip })].concat(data.domains.map(d => el(doc, 'option', { value: d.id, text: d.name }))));
        const thing = input('thing', {});
        const thingLabel = el(doc, 'label', { for: 'fnw-thing' });
        const consent = el(doc, 'input', { id: 'fnw-consent', name: 'consent', type: 'checkbox' });
        const consentRow = el(doc, 'label', { className: 'fnw-consent', for: 'fnw-consent' }, [consent, el(doc, 'span')]);
        const thingGroup = el(doc, 'div', { className: 'form-group', 'data-field': 'thing' }, [thingLabel, thing, consentRow,
            el(doc, 'p', { className: 'fnw-error hidden', id: 'fnw-err-thing', role: 'alert' }),
            el(doc, 'p', { className: 'fnw-error hidden', id: 'fnw-err-consent', role: 'alert' })]);
        const monthGroup = group('monthYear', w.monthYear.label, input('monthYear', w.monthYear));
        const button = el(doc, 'button', { type: 'submit', id: 'fnw-write', className: 'btn btn-primary' }, [el(doc, 'span', { id: 'fnw-write-text', text: w.write })]);

        const form = el(doc, 'form', { id: 'fnw-form', novalidate: 'novalidate' }, [
            el(doc, 'div', { className: 'fnw-grid' }, [
                group('name', w.name.label, input('name', w.name)),
                group('team', w.team.label, input('team', w.team)),
                group('company', w.company.label, input('company', w.company)),
                group('kind', w.kind, kindSelect),
                thingGroup,
                group('status', w.status, statusSelect),
                monthGroup,
                group('domain', w.domain.label, domainSelect),
                group('line', w.line.label, input('line', w.line)),
                button
            ])
        ]);

        const output = el(doc, 'div', { id: 'fnw-output', className: 'output-area fnw-output', contenteditable: 'true', role: 'textbox', 'aria-label': w.outTitle, 'data-empty': w.empty });
        const count = el(doc, 'span', { id: 'fnw-count', className: 'fnw-count', text: '0 / ' + data.limit });
        const copy = el(doc, 'button', { type: 'button', id: 'fnw-copy', className: 'btn fnw-copy', disabled: 'disabled' }, [el(doc, 'span', { text: w.copy })]);
        const overLine = el(doc, 'p', { id: 'fnw-over', className: 'fnw-error hidden', role: 'alert', text: w.err.over });
        const thenLine = el(doc, 'p', { id: 'fnw-then', className: 'fnw-then hidden', text: rowLive(root, data.pointers[1]) ? w.then : '' });
        const outCard = el(doc, 'div', { className: 'glass-card fnw-card' }, [
            el(doc, 'div', { className: 'output-header' }, [el(doc, 'h3', { text: w.outTitle })]),
            output, overLine,
            el(doc, 'div', { className: 'output-footer' }, [count, copy]),
            thenLine
        ]);
        const firstLine = rowLive(root, data.pointers[0]) ? el(doc, 'p', { className: 'fnw-first', text: w.first }) : null;
        box.appendChild(el(doc, 'div', { className: 'generator-layout fnw-layout' }, [
            el(doc, 'div', { className: 'glass-card fnw-card' }, [firstLine, form]), outCard]));

        const controls = {};
        FIELDS.forEach(f => { controls[f] = form.querySelector('[name="' + f + '"]'); });

        function values() {
            const v = {};
            FIELDS.forEach(f => { v[f] = f === 'consent' ? controls[f].checked : controls[f].value; });
            return v;
        }

        function showKind() {
            const kind = kindOf(data, controls.kind.value);
            thingGroup.classList.toggle('hidden', !kind.thing);
            thingLabel.textContent = kind.thing ? kind.thing.label : '';
            thing.setAttribute('placeholder', kind.thing ? kind.thing.hint : '');
            consentRow.classList.toggle('hidden', !kind.consent);
            consentRow.querySelector('span').textContent = kind.consent || '';
            monthGroup.classList.toggle('hidden', controls.status.value !== 'cleared');
        }

        function setCount() {
            const n = length(normalise(output.textContent));
            count.textContent = n + ' / ' + data.limit;
            const over = n > data.limit;
            count.classList.toggle('fnw-over', over);
            overLine.classList.toggle('hidden', !over);
            if (over || !n) copy.setAttribute('disabled', 'disabled'); else copy.removeAttribute('disabled');
        }

        function clearErrors() {
            box.querySelectorAll('.fnw-error[id^="fnw-err-"]').forEach(p => { p.textContent = ''; p.classList.add('hidden'); });
        }

        FIELDS.forEach(f => {
            if (saved[f] == null) return;
            if (f === 'consent') return;           // asked again every time
            controls[f].value = saved[f];
        });
        if (!controls.kind.value) controls.kind.value = data.kinds[0].id;
        showKind();
        controls.kind.addEventListener('change', showKind);
        controls.status.addEventListener('change', showKind);
        output.addEventListener('input', setCount);

        let busy = false;
        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (busy) return;
            clearErrors();
            const v = values();
            const keep = Object.assign({}, v);
            delete keep.consent;
            writeStore(storage, keep);
            busy = true;
            button.setAttribute('disabled', 'disabled');
            button.querySelector('span').textContent = w.writing;
            const result = await write(v, data, opts.fetchImpl);
            busy = false;
            button.removeAttribute('disabled');
            if (!result.ok) {
                button.querySelector('span').textContent = w.write;
                result.errors.forEach(e => {
                    const p = box.querySelector('#fnw-err-' + e.field);
                    if (p) { p.textContent = e.message; p.classList.remove('hidden'); }
                });
                const first = result.errors[0] && controls[result.errors[0].field];
                if (first && first.focus) first.focus();
                return;
            }
            button.querySelector('span').textContent = w.again;
            output.textContent = result.note;
            output.setAttribute('data-source', result.source);
            thenLine.classList.toggle('hidden', !thenLine.textContent);
            setCount();
        });

        copy.addEventListener('click', () => {
            const text = normalise(output.textContent);
            if (!text || length(text) > data.limit) return;
            const clip = opts.clipboard || (root && root.navigator && root.navigator.clipboard);
            const done = () => {
                copy.querySelector('span').textContent = w.copied;
                setTimeout(() => { copy.querySelector('span').textContent = w.copy; }, 2000);
            };
            if (clip && clip.writeText) clip.writeText(text).then(done, () => {});
        });

        return { form, output, count, copy, controls, setCount };
    }

    /** The page hook: loads the data, retitles the page and replaces the general form with fresher mode. */
    async function start(opts) {
        const doc = opts.doc;
        const response = await (opts.fetchImpl || fetch)(opts.dataUrl || DATA_URL, { cache: 'no-cache' });
        if (!response.ok) throw new Error('note data ' + response.status);
        const data = await response.json();
        const w = data.words;
        // Draw first: if anything throws here the general form is still on the page.
        const container = doc.getElementById('fresher-note-writer');
        let view;
        try {
            view = mount(Object.assign({}, opts, { data, container }));
        } catch (error) {
            container.innerHTML = '';
            container.classList.add('hidden');
            throw error;
        }
        doc.title = w.docTitle;
        const title = doc.querySelector('.page-title');
        const subtitle = doc.querySelector('.page-subtitle');
        if (title) title.textContent = w.title;
        if (subtitle) subtitle.textContent = w.lead;
        const general = doc.querySelector('.generator-layout:not(.fnw-layout)');
        if (general) general.classList.add('hidden');
        const status = doc.getElementById('status-box');
        if (status) status.classList.add('hidden');
        return view;
    }

    return {
        DATA_URL, STORE_KEY, COURSES, length, normalise, clean, findAsk, checkInput, compose, checkNote, request, pickNote,
        askWorker, write, isFresherUser, mount, start
    };
}));
