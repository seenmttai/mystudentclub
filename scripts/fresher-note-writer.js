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
    const SETTINGS_KEY = 'msc.fresher.settings';          // the programme's shared settings: data.myDomain
    const KEEP = ['status', 'monthYear', 'domain', 'line']; // the student's own half; the person changes every time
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

    /** A saved domain as an id: the id itself, a profile value ("Indirect Tax (GST)") or its slug. */
    function resolveDomain(data, value) {
        const v = String(value || '').trim();
        if (!v) return '';
        if (domainOf(data, v)) return v;
        return (data.domainAliases || {})[v.toLowerCase()] || '';
    }

    // ---------- input ----------

    /** "rohini" → "Rohini", "ms. kulkarni" → "Ms. Kulkarni". A name with any capital is kept as typed. */
    function nameCase(name) {
        const lettersOnly = name.replace(/[^A-Za-z]/g, '');
        if (lettersOnly && lettersOnly === lettersOnly.toUpperCase() && lettersOnly.length > 3) name = name.toLowerCase();
        if (/[A-Z]/.test(name)) return name;
        return name.replace(/(^|[\s.'-])([a-z])/g, (m, sep, ch) => sep + ch.toUpperCase());
    }

    /** A firm, college or town typed all in lower case: "joshi rane & associates" → "Joshi Rane & Associates". */
    function placeCase(text) {
        if (/[A-Z]/.test(text)) return text;
        return text.split(' ').map((w, i) => (i && /^(and|of|the|for|at|in|&)$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
    }

    /** The common-thing field, tidied for its kind: no "same" twice, no "opening opening". */
    function thingFor(kind, thing) {
        let t = thing;
        if (kind === 'firm' || kind === 'college') t = placeCase(t);
        if (kind === 'batch') t = t.replace(/^(the\s+)?same\s+/i, '');
        if (kind === 'vacancy') t = t.replace(/\s+(opening|role|position|vacancy)$/i, '');
        return t;
    }

    /** "may 2026" → "May 2026"; '' when it is not a month and a year from firstYear to this year. */
    function monthYear(text, data, now) {
        const m = String(text || '').trim().match(/^([A-Za-z]+)\.?,? (\d{4})$/);
        if (!m) return '';
        const month = data.months.find(x => x.toLowerCase() === m[1].toLowerCase());
        const year = Number(m[2]);
        const today = now instanceof Date ? now : new Date();
        if (!month || year < data.firstYear) return '';
        const index = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(month.slice(0, 3).toLowerCase());
        if (year > today.getFullYear() || (year === today.getFullYear() && index > today.getMonth())) return '';
        return month + ' ' + year;
    }

    /** The student's fields, tidied. */
    function clean(input, data, now) {
        const out = {};
        FIELDS.forEach(f => { out[f] = input && input[f] != null ? input[f] : ''; });
        ['name', 'team', 'company', 'thing', 'monthYear'].forEach(f => { out[f] = field(out[f]); });
        out.name = nameCase(out.name);
        out.line = normalise(out.line);
        out.consent = out.consent === true || out.consent === 'true' || out.consent === 'on';
        out.status = out.status === 'cleared' ? 'cleared' : 'awaiting';
        out.kind = String(out.kind || 'work');
        out.domain = String(out.domain || '');
        out.thing = thingFor(out.kind, out.thing);
        if (data && out.status === 'cleared') out.monthYear = monthYear(out.monthYear, data, now) || out.monthYear;
        if (out.status !== 'cleared') out.monthYear = '';
        return out;
    }

    /** The first ask phrase in what the student typed, or '' ("job work challans" and "board minutes" are fine). */
    function findAsk(text, data) {
        const t = String(text || '');
        if (/\?/.test(t)) return '?';
        for (const source of data.askPatterns) {
            const m = t.match(new RegExp(source, 'i'));
            if (m) return m[0].trim();
        }
        return '';
    }

    /** Problems with what the student typed: [{ field, message }]. Empty = ready to write. */
    function checkInput(raw, data, now) {
        const input = clean(raw, data, now);
        const w = data.words.err;
        const errors = [];
        const add = (f, message) => { if (!errors.some(e => e.field === f)) errors.push({ field: f, message }); };
        const kind = kindOf(data, input.kind);
        if (!input.name) add('name', w.name);
        if (kind.id === 'work') {
            if (!input.team && !input.company) add('team', w.who);
            else if (!input.team && !input.domain && !input.line) add('team', w.thin);
        }
        if (kind.thing && !input.thing) add('thing', w.thing);
        if (kind.consent && !input.consent) add('consent', w.consent);
        if (input.status === 'cleared' && !monthYear(input.monthYear, data, now)) add('monthYear', w.monthYear);
        Object.keys(data.max).forEach(f => {
            if (length(input[f]) > data.max[f]) add(f, w.field.replace('{max}', data.max[f]));
        });
        ['name', 'team', 'company', 'thing', 'line'].forEach(f => {
            const ask = findAsk(input[f], data);
            if (ask) add(f, ask === '?' ? w.askQuestion : w.ask.replace('{word}', ask));
        });
        if (/(^|[^a-z])(you|your|yours)(?=$|[^a-z])/i.test(input.line)) add('line', w.lineYou);
        // The line is the student's: it may not carry the person's name or company (an aside to the writer, a claim on them).
        [input.name.replace(/^(mr|mrs|ms|dr)\.?\s+/i, ''), input.company].forEach(v => {
            if (v && length(v) > 2 && hasPhrase(input.line, v)) add('line', w.lineYou);
        });
        if (kind.id === 'other' && /^(i\s+(want|wish|would|need|hope)|can|could|would|will|please)\b/i.test(input.thing)) add('thing', w.otherAsk);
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

    /** "Internal Audit" → "internal audit"; GST, FP&A, SAP keep their capitals. */
    function softCase(text) {
        return text.split(' ').map(t => (/^[A-Z][a-z]+$/.test(t) ? t.toLowerCase() : t)).join(' ');
    }

    /**
     * What "Their team or area" says, as the note can use it:
     *   "treasury" → area "treasury"
     *   "Senior Manager - Internal Audit", "Head of Treasury", "Partner, Assurance", "Internal Audit Manager" → the area
     *   "CFO", "Chief Financial Officer", "Financial Controller", "Team Lead", "Company Secretary" → a role
     */
    function workPhrase(team, data) {
        const text = field(team);
        if (!text) return null;
        const lower = text.toLowerCase();
        const isTitle = t => data.titleWords.indexOf(t.toLowerCase().replace(/[^a-z]/g, '')) >= 0;
        const hasPhraseTitle = data.titlePhrases.some(p => hasPhrase(lower, p));
        const tokens = text.split(/[\s,()|/–-]+/).filter(Boolean);
        if (!hasPhraseTitle && !tokens.some(isTitle)) return { type: 'area', text };
        const notArea = a => !a || data.notArea.indexOf(a.toLowerCase().replace(/^the\s+/, '')) >= 0 ||
            data.notArea.indexOf(a.toLowerCase().split(' ').pop()) >= 0;
        const strip = part => part.split(/\s+/).filter(t => !isTitle(t)).join(' ').trim();
        let area = '';
        const ofMatch = text.match(/\b(?:of|for)\s+(.+)$/i);
        const pieces = text.split(/\s+[-–|]\s+|,\s*|\s*\(\s*|\s*\)\s*/).filter(Boolean);
        if (ofMatch) area = ofMatch[1].trim();
        else if (pieces.length > 1) area = pieces.map(p => (p.split(/\s+/).some(isTitle) ? '' : p)).filter(Boolean).join(' and ');
        else if (!hasPhraseTitle) area = strip(text);     // "Internal Audit Manager", "GM Finance", "Sr Manager Tax"
        if (area && !notArea(area) && !data.titlePhrases.some(p => hasPhrase(area.toLowerCase(), p))) return { type: 'area', text: softCase(area) };
        const role = /^chief\b/i.test(text) ? text.replace(/\s*[-–|,]\s*/g, ' ').replace(/\s+/g, ' ').trim()
            : softCase(text.replace(/\s*[-–|,]\s*/g, ' ').replace(/\s+/g, ' ').trim());
        const first = role.split(' ')[0];
        const bare = first.toLowerCase().replace(/[^a-z]/g, '');
        let article;
        if (data.theTitles.indexOf(bare) >= 0) article = 'the';
        else if (/^[A-Z]{2,}/.test(first)) article = /^[AEFHILMNORSX]/.test(first) ? 'an' : 'a';
        else article = /^[aeiou]/i.test(first) ? 'an' : 'a';
        return { type: 'role', text: article + ' ' + role };
    }

    /** The frames of a kind the student's fields can fill, fullest first. */
    function openers(kind, input, data) {
        const work = kind.id === 'work' ? workPhrase(input.team, data) : null;
        const frames = work && work.type === 'role' ? kind.roleFrames : kind.frames;
        const values = { thing: input.thing, team: work && work.type === 'area' ? work.text : input.team, company: input.company,
            role: work && work.type === 'role' ? work.text : '' };
        return frames.filter(frame => ['thing', 'team', 'company', 'role'].every(f => frame.indexOf('{' + f + '}') < 0 || values[f]))
            .map(frame => {
                // "Ishaan Paranjpe, my articleship manager, suggested ...": close the student's aside with its comma.
                const thingText = kind.id === 'mutual' && values.thing.indexOf(',') >= 0 ? values.thing + ',' : values.thing;
                const filled = frame.replace('{thing}', thingText).replace('{team}', values.team)
                    .replace('{company}', values.company).replace('{role}', values.role);
                return kind.id === 'other' ? openerCase(filled.replace(/\.\.$/, '.').replace(/([.!])\.$/, '$1')) : filled;
            });
    }

    /**
     * The note from the student's words, in the shape of Connection Notes. It drops, in this order, the closer, the
     * domain, the company part of the opener and the student's line, until it fits the limit.
     * { ok, note, dropped } or { ok: false, field }.
     */
    function compose(raw, data, now) {
        const input = clean(raw, data, now);
        const kind = kindOf(data, input.kind);
        const status = data.status.find(s => s.id === input.status) || data.status[1];
        const domain = domainOf(data, input.domain);
        const ops = openers(kind, input, data);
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

    /** What the student typed, joined. */
    function typed(input) {
        return [input.name, input.team, input.company, input.thing, input.line].join(' ');
    }

    /** The note with every piece in, at any length: what a reply's order and ties are checked against. */
    function fullest(input, data) {
        const kind = kindOf(data, input.kind);
        const status = data.status.find(x => x.id === input.status) || data.status[1];
        const domain = domainOf(data, input.domain);
        const ops = openers(kind, input, data);
        return [greeting(input.name) + (ops[0] || ''),
            status.sentence.replace('{monthYear}', input.monthYear) + (domain ? data.domainClause.replace('{domain}', domain.inSentence) : '') + '.',
            sentence(input.line), data.closer].join(' ');
    }

    /** Short and long forms of a title, both ways ("CFO" / "Chief Financial Officer"). */
    function titleSwaps(text, data) {
        let out = String(text || '').toLowerCase();
        Object.keys(data.titleForms || {}).forEach(short => {
            out = out.replace(new RegExp('\\b' + escapeRe(data.titleForms[short]) + '\\b', 'g'), short);
        });
        return out;
    }

    /** Every word a note may use: the student's, the chosen kind's openers, status, domain, closer, months, a few others. */
    function vocabulary(input, data) {
        const kind = kindOf(data, input.kind);
        const domain = domainOf(data, input.domain);
        const work = kind.id === 'work' ? workPhrase(input.team, data) : null;
        let forms = '';
        const teamLower = String(input.team || '').toLowerCase();
        Object.keys(data.titleForms || {}).forEach(short => {
            if (hasPhrase(teamLower, short) || hasPhrase(teamLower, data.titleForms[short])) forms += ' ' + short + ' ' + data.titleForms[short];
        });
        const text = [typed(input), input.monthYear, work ? work.text : '', domain ? domain.inSentence : '', forms,
            kind.frames.join(' '), (kind.roleFrames || []).join(' '), data.status.map(x => x.sentence).join(' '),
            data.domainClause, data.closer, data.months.join(' '), data.functionWords.join(' ')].join(' ').toLowerCase();
        return new Set(words(text).concat(text.match(/[a-z&]+/g) || []));
    }

    /** "I see", "I'm from", "my articleship": who-does-what pairs ("I am" read as "I'm"). */
    function firstPersonPairs(text) {
        const t = words(String(text || '').replace(/\bI am\b/gi, "I'm"));
        const pairs = [];
        t.forEach((w, i) => { if (['i', "i'm", 'my', 'we', "we're"].indexOf(w) >= 0 && t[i + 1]) pairs.push(w + ' ' + t[i + 1]); });
        return pairs;
    }

    /** For comparing phrases: lower case, no commas or full stops, single spaces, titles in short form. */
    function flat(text, data) {
        return titleSwaps(String(text || '').replace(/[,.!]/g, ' '), data).replace(/\s+/g, ' ').trim();
    }

    /** The phrases a reply must keep so the one true common thing survives (filled with the student's words). */
    function keepPhrases(input, data) {
        const kind = kindOf(data, input.kind);
        if (kind.id === 'work') {
            // Either half the built note may use: their team or role, or (when that does not fit) their company.
            const work = workPhrase(input.team, data);
            const any = [];
            if (work && work.type === 'role') any.push('you are (?:a |an |the )?' + escapeRe(flat(work.text.replace(/^(a|an|the) /, ''), data)));
            else if (work) any.push(escapeRe(flat('you work in ' + work.text, data)));
            if (input.company) any.push(escapeRe(flat('you work at ' + input.company, data)), escapeRe(flat('you are now at ' + input.company, data)));
            return [{ re: '(?:' + any.join('|') + ')' }];
        }
        return (kind.keep || []).map(k => ({ text: k.replace('{thing}', kind.id === 'other' ? openerCase(input.thing) : input.thing) }));
    }

    function count(haystack, needle) {
        if (!needle) return 0;
        return (String(haystack).toLowerCase().match(new RegExp('(^|[^a-z0-9])' + escapeRe(needle.toLowerCase()) + '(?=$|[^a-z0-9])', 'g')) || []).length;
    }

    /**
     * { ok, problems: [code...] } for a note against what the student gave. Codes: empty, long, ask:<text>,
     * word:<word> (a word the student did not give), pair:<who-does-what not in the built note>, keep (the common thing
     * lost), repeat:<name> (their company or firm used more often than the built note uses it), number:<n>, greeting,
     * status, prefix, link.
     */
    function checkNote(note, raw, data, now) {
        const input = clean(raw, data, now);
        const text = normalise(note);
        const problems = [];
        if (!text) return { ok: false, problems: ['empty'] };
        if (length(text) > data.limit) problems.push('long');
        const given = typed(input);
        const kind = kindOf(data, input.kind);
        const full = fullest(input, data);
        const ask = findAsk(text, data) || data.askWords.find(w => hasPhrase(text, w) && !hasPhrase(full, w));
        if (ask) problems.push('ask:' + ask);
        const vocab = vocabulary(input, data);
        words(text).forEach(word => {
            if (/^\d+$/.test(word) || vocab.has(word)) return;
            const runs = word.match(/[a-z&]+/g) || [];
            if (!runs.length || !runs.every(r => vocab.has(r))) problems.push('word:' + word);
        });
        // Who does what: every "I ...", "I'm ...", "my ...", "we ..." must stand in the built note (or an opener of this kind).
        const allowedPairs = new Set(firstPersonPairs(full).concat(firstPersonPairs(openers(kind, input, data).join(' ')), kind.alsoPairs || []));
        firstPersonPairs(text).forEach(p => { if (!allowedPairs.has(p)) problems.push('pair:' + p); });
        // The common thing survives.
        const flatText = flat(text, data);
        keepPhrases(input, data).forEach(k => {
            const hit = k.re ? new RegExp(k.re).test(flatText) : flatText.indexOf(flat(k.text, data)) >= 0;
            if (!hit) problems.push('keep');
        });
        // Their company or the shared firm cannot be moved into a claim.
        [input.company, input.thing].forEach(v => {
            if (v && length(v) > 2 && count(text, v) > count(full, v)) problems.push('repeat:' + v);
        });
        const givenNumbers = new Set(numbers(given + ' ' + input.monthYear));
        numbers(text).forEach(n => { if (!givenNumbers.has(n)) problems.push('number:' + n); });
        if (input.name && !hasPhrase(text, input.name)) problems.push('greeting');
        if (input.status === 'cleared') {
            if (!hasPhrase(text, 'cleared CA Final in ' + input.monthYear) || /awaiting/i.test(text)) problems.push('status');
        } else if (!/awaiting my CA Final result/i.test(text) || (/\bcleared\b/i.test(text) && !/\bcleared\b/i.test(given))) {
            problems.push('status');
        }
        (text.match(/\bCA (?!Final)[A-Z][a-z]+/g) || []).forEach(p => { if (given.indexOf(p) < 0) problems.push('prefix'); });
        if (/https?:|www\.|@|#|\p{Extended_Pictographic}/u.test(text)) problems.push('link');
        return { ok: problems.length === 0, problems: [...new Set(problems)] };
    }

    // ---------- the Worker ----------

    function request(raw, data, draft, now) {
        const input = clean(raw, data, now);
        const kind = kindOf(data, input.kind);
        const domain = domainOf(data, input.domain);
        return {
            mode: 'fresher',
            limit: data.limit,
            target: data.aiTarget,
            person: { name: input.name, team: input.team, company: input.company },
            share: { kind: kind.id, label: kind.label, text: input.thing, opener: openers(kind, input, data)[0] || '' },
            me: {
                status: input.status,
                monthYear: input.monthYear,
                domain: domain ? domain.inSentence : '',
                line: input.line
            },
            draft
        };
    }

    /** The note to show: the Worker's when it is a fresher reply that passes the guard, else the built one. */
    function pickNote(reply, raw, data, built, now) {
        if (reply && reply.mode === 'fresher' && typeof reply.linkedin_note === 'string') {
            const note = normalise(reply.linkedin_note);
            if (checkNote(note, raw, data, now).ok) return { note, source: 'ai' };
        }
        return { note: built, source: 'rule' };
    }

    async function askWorker(raw, data, built, fetchImpl, now) {
        const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
        if (!doFetch || !data.ai || !data.ai.endpoint) return null;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), data.ai.timeoutMs || 8000) : null;
        try {
            const response = await doFetch(data.ai.endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(request(raw, data, built, now)),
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

    /** What the student gave that a note leaves out: 'line', 'domain' (for the quiet line under the count). */
    function missing(note, raw, data) {
        const input = clean(raw, data);
        const out = [];
        const flatNote = flat(note, data);
        const line = flat(sentence(input.line), data);
        if (line && flatNote.indexOf(line) < 0) out.push('line');
        const domain = domainOf(data, input.domain);
        if (domain && flatNote.indexOf(flat(domain.inSentence, data)) < 0) out.push('domain');
        return out;
    }

    /** Checks and builds: { ok, note } at once, or { ok: false, errors }. No network. */
    function prepare(raw, data, now) {
        const errors = checkInput(raw, data, now);
        if (errors.length) return { ok: false, errors };
        const built = compose(raw, data, now);
        if (!built.ok) {
            const label = built.field === 'thing' ? (kindOf(data, clean(raw).kind).thing || {}).label : data.words[built.field].label;
            return { ok: false, errors: [{ field: built.field, message: data.words.err.tooLong.replace('{field}', label) }] };
        }
        return { ok: true, note: built.note, dropped: built.dropped };
    }

    /** prepare → Worker → guard. { ok, note, source } or { ok: false, errors }. */
    async function write(raw, data, fetchImpl, now) {
        const ready = prepare(raw, data, now);
        if (!ready.ok) return ready;
        const reply = await askWorker(raw, data, ready.note, fetchImpl, now);
        return Object.assign({ ok: true }, pickNote(reply, raw, data, ready.note, now));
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
        const droppedLine = el(doc, 'p', { id: 'fnw-dropped', className: 'fnw-dropped hidden', role: 'status' });
        const outCard = el(doc, 'div', { className: 'glass-card fnw-card' }, [
            el(doc, 'div', { className: 'output-header' }, [el(doc, 'h3', { text: w.outTitle })]),
            output, overLine,
            el(doc, 'div', { className: 'output-footer' }, [count, copy]),
            droppedLine,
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

        KEEP.forEach(f => { if (saved[f] != null && f !== 'domain') controls[f].value = saved[f]; });
        // Domain: "my domain" from the programme settings, else the one picked here last time, else none.
        let mine = '';
        try { mine = (JSON.parse(storage.getItem(SETTINGS_KEY) || '{}').data || {}).myDomain || ''; } catch (_) { /* not set */ }
        controls.domain.value = resolveDomain(data, mine) || resolveDomain(data, saved.domain) || '';
        if (!controls.kind.value) controls.kind.value = data.kinds[0].id;
        showKind();
        controls.kind.addEventListener('change', showKind);
        controls.status.addEventListener('change', showKind);
        output.addEventListener('input', setCount);

        // Each write gets a number; a Worker reply for an older write, or after the student edits the note, is dropped.
        let current = 0;
        function showDropped(dropped) {
            const line = (dropped || []).indexOf('line') >= 0;
            const domain = (dropped || []).indexOf('domain') >= 0;
            const text = line && domain ? w.err.dropBoth : line ? w.err.dropLine : domain ? w.err.dropDomain : '';
            droppedLine.textContent = text;
            droppedLine.classList.toggle('hidden', !text);
        }
        /** On a phone the note card sits under the form: bring the note into view when it is off the screen. */
        function reveal() {
            if (typeof outCard.scrollIntoView !== 'function' || !outCard.getBoundingClientRect) return;
            const view = (root && root.innerHeight) || 0;
            const box = output.getBoundingClientRect();
            if (view && (box.top < 0 || box.bottom > view)) output.scrollIntoView({ block: 'center' });   // instant: a smooth scroll is cut short when the reply swaps in
        }
        function showNote(note, source) {
            output.textContent = note;
            output.setAttribute('data-source', source);
            thenLine.classList.toggle('hidden', !note || !thenLine.textContent);
            setCount();
        }
        form.addEventListener('submit', async event => {
            event.preventDefault();
            const mine = ++current;
            clearErrors();
            showNote('', 'none');                    // never leave the last person's note under new inputs
            showDropped([]);
            output.removeAttribute('data-source');
            const v = values();
            const keep = {};
            KEEP.forEach(f => { keep[f] = v[f]; });
            writeStore(storage, keep);
            const ready = prepare(v, data);
            if (!ready.ok) {
                button.querySelector('span').textContent = w.write;
                ready.errors.forEach(e => {
                    const p = box.querySelector('#fnw-err-' + e.field);
                    if (p) { p.textContent = e.message; p.classList.remove('hidden'); }
                });
                const first = ready.errors[0] && controls[ready.errors[0].field];
                if (first && first.focus) first.focus();
                return;
            }
            // The built note is shown at once; a better-worded one replaces it if it passes the guard in time.
            showNote(ready.note, 'rule');
            showDropped(ready.dropped);
            button.querySelector('span').textContent = w.again;
            // after the layout settles (cleared error lines above the button move the page)
            if (root && typeof root.requestAnimationFrame === 'function') root.requestAnimationFrame(() => reveal()); else reveal();
            const reply = await askWorker(v, data, ready.note, opts.fetchImpl);
            if (mine !== current || normalise(output.textContent) !== ready.note) return;
            const picked = pickNote(reply, v, data, ready.note);
            if (picked.source === 'ai') { showNote(picked.note, 'ai'); showDropped(missing(picked.note, v, data)); }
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
        DATA_URL, STORE_KEY, SETTINGS_KEY, COURSES, length, normalise, clean, monthYear, nameCase, workPhrase, resolveDomain,
        fullest, firstPersonPairs, missing,
        findAsk, checkInput, compose, checkNote, request, pickNote, askWorker, prepare, write, isFresherUser, mount, start
    };
}));
