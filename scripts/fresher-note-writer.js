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

    const SMALL = ['and', 'of', 'the', 'for', 'at', 'in', 'on', 'to', '&', 'my', 'de', 'da'];
    const FIXED = { llp: 'LLP', ca: 'CA', icai: 'ICAI', gst: 'GST', pvt: 'Pvt', ltd: 'Ltd', co: 'Co', wirc: 'WIRC', aicitss: 'AICITSS', icitss: 'ICITSS' };

    function capWord(w, i) {
        const lower = w.toLowerCase();
        if (FIXED[lower.replace(/\.$/, '')]) return FIXED[lower.replace(/\.$/, '')] + (lower.endsWith('.') ? '.' : '');
        if (i && SMALL.indexOf(lower) >= 0) return lower;
        return w.replace(/(^|[-'.])([a-z])/g, (m, sep, ch) => sep + ch.toUpperCase());
    }

    /**
     * A name, company, firm, college or town as a phone keyboard leaves it: "Rohini kulkarni" → "Rohini Kulkarni",
     * "sahyadri foods" → "Sahyadri Foods", "JOSHI RANE & ASSOCIATES" → "Joshi Rane & Associates" (short all-capital
     * words such as LLP or ABC keep their capitals). Mixed case ("McKenzie", "KPMG", "iDreamCareer") is kept as typed.
     */
    function properCase(text) {
        const t = String(text || '');
        const letters = t.replace(/[^A-Za-z]/g, '');
        if (!letters) return t;
        const parts = t.split(' ');
        if (letters === letters.toUpperCase()) {
            if (parts.length === 1 && letters.length <= 4) return t;            // KPMG, EY, ICAI
            return parts.map((w, i) => {
                const lower = w.toLowerCase();
                if (FIXED[lower.replace(/\.$/, '')]) return capWord(lower, i);
                if (i && SMALL.indexOf(lower) >= 0) return lower;
                return w.replace(/[^A-Za-z]/g, '').length <= 3 ? w : capWord(lower, i);   // ABC, EY stay; JOSHI → Joshi
            }).join(' ');
        }
        if (/[A-Z]/.test(t.slice(1))) return t;                                  // a capital after the first letter: as typed
        return parts.map((w, i) => capWord(w, i)).join(' ');
    }

    /** "rohini" → "Rohini", "ms. kulkarni" → "Ms. Kulkarni", "ROHINI" → "Rohini". */
    function nameCase(name) {
        const lettersOnly = name.replace(/[^A-Za-z]/g, '');
        if (lettersOnly && lettersOnly === lettersOnly.toUpperCase() && lettersOnly.length > 3) name = name.toLowerCase();
        return properCase(name);
    }

    /** A lone "i" in a sentence the student types: "In articleship i built" → "In articleship I built". */
    function fixI(text) {
        return String(text || '').replace(/(^|[\s(])i(?=$|[\s,.;:!)]|'m|'ve|'d)/g, '$1I');
    }

    /** The common-thing field, tidied for its kind, so the opener's own words are never doubled. */
    function thingFor(kind, thing) {
        let t = thing;
        if (kind === 'firm' || kind === 'college' || kind === 'batch') t = t.replace(/^(the\s+)?same\s+/i, '');
        if (kind === 'firm' || kind === 'college') t = properCase(t.replace(/\s+too$/i, ''));
        if (kind === 'talk') t = t.replace(/^(your\s+(talk|session|speech)\s+(at|in|on)\s+|at\s+|in\s+)/i, '');
        if (kind === 'post') t = t.replace(/^(your\s+post\s+(on|about)\s+|on\s+|about\s+)/i, '');
        if (kind === 'vacancy') t = t.replace(/^the\s+/i, '').replace(/\s+(opening|role|position|vacancy)$/i, '');
        if (kind === 'mutual') {
            t = t.replace(/,?\s+suggested\s+i\s+(write|reach out|connect)(\s+to\s+you)?$/i, '');
            const comma = t.indexOf(',');
            const who = comma >= 0 ? t.slice(0, comma) : t;
            if (!/^(my|our)\b/i.test(who)) t = properCase(who) + (comma >= 0 ? t.slice(comma) : '');
        }
        if (kind === 'other') t = fixI(t);
        return t.trim();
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
        // A pasted headline: "Manager at Deloitte", "Assistant Manager @ KPMG" → their work, and their company if empty.
        const at = out.team.match(/^(.*?)\s+(?:at|@)\s+(.+)$/i);
        if (at) { out.team = at[1].trim(); if (!out.company) out.company = at[2].trim(); }
        out.team = out.team.replace(/^ca\s*[|,\-–]\s*/i, '');
        out.company = properCase(out.company);
        out.line = fixI(normalise(out.line));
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

    /** Every ask match in a text (for a reply: those not already in the built note are asks). */
    function findAsks(text, data) {
        const t = String(text || '');
        const out = [];
        if (/\?/.test(t)) out.push('?');
        data.askPatterns.forEach(source => { const m = t.match(new RegExp(source, 'i')); if (m) out.push(m[0].trim()); });
        return out;
    }

    function firstWord(text) {
        return ((String(text || '').trim().match(/^[A-Za-z']+/) || [''])[0]).toLowerCase();
    }

    function anyPattern(text, list) {
        return (list || []).some(source => new RegExp(source, 'i').test(String(text || '')));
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
        // Asks: in what the student writes (their name field, the common thing, their line). Their team and company are
        // titles and names ("Hiring Partner", "Job Kraft Staffing") and are checked only for a question mark.
        ['team', 'company'].forEach(f => { if (/\?/.test(input[f])) add(f, w.askQuestion); });
        ['name', 'thing', 'line'].forEach(f => {
            const ask = findAsk(input[f], data);
            if (ask) add(f, ask === '?' ? w.askQuestion : w.ask.replace('{word}', ask));
        });
        // A line, or "something else", that opens with a command or a want is an ask, whatever follows.
        const lineOpener = firstWord(input.line);
        if (lineOpener && data.askOpeners.indexOf(lineOpener) >= 0) add('line', w.ask.replace('{word}', lineOpener));
        if (kind.id === 'other') {
            const thingOpener = firstWord(input.thing);
            if (data.askOpeners.indexOf(thingOpener) >= 0 || /^(i\s+(want|wish|would|need|hope)|can|could|would|will|please)\b/i.test(input.thing)) add('thing', w.otherAsk);
            if (anyPattern(input.thing, data.praisePatterns)) add('thing', w.praise);
        }
        // "Same college" with no college named.
        if (['firm', 'college', 'batch'].indexOf(kind.id) >= 0 && /^(the\s+)?(college|firm|town|city|school|batch|class|branch|office|place|articleship firm)(\s+as\s+(you|yours))?$/i.test(input.thing)) add('thing', w.thing);
        // Contact details.
        ['name', 'team', 'thing', 'line'].forEach(f => { if (anyPattern(input[f], data.contactPatterns)) add(f, w.contact); });
        if (/(^|[^a-z])(you|your|yours)(?=$|[^a-z])/i.test(input.line)) add('line', w.lineYou);
        // Honest status in the line.
        if (/\b(i am|i'm|im)\s+(a\s+)?(ca|chartered accountant)\b|\bchartered accountant\b|\bqualified ca\b/i.test(input.line)) add('line', w.member);
        if (input.status === 'awaiting' && /\bcleared\s+(my\s+)?(ca\s+)?final\b|\bqualified\b/i.test(input.line)) add('line', w.awaitingLine);
        if (input.status === 'cleared' && /\bawaiting\b|\bresult\s+(is\s+)?(pending|awaited)\b/i.test(input.line)) add('line', w.clearedLine);
        // The line names the person, or their company.
        const bareName = input.name.replace(/^(mr|mrs|ms|dr)\.?\s+/i, '');
        if (bareName && length(bareName) > 2 && hasPhrase(input.line, bareName)) add('line', w.lineYou);
        if (input.company && length(input.company) > 2 && hasPhrase(input.line, input.company)) {
            const product = !/\s/.test(input.company) && new RegExp('\\b(worked on|work on|using|used|in|on|with)\\s+' + escapeRe(input.company) + '\\b', 'i').test(input.line);
            if (!product) add('line', w.lineCompany);
        }
        return errors;
    }

    // ---------- the built note ----------

    function greeting(name) {
        return (/^(mr|mrs|ms|dr)\.? /i.test(name) ? 'Hello ' : 'Hi ') + name + ', ';
    }

    const STARTERS = ['you', 'your', 'we', 'our', 'the', 'my', 'in', 'at', 'on', 'saw', 'thank', 'thanks'];

    /**
     * "Met you at ..." after "Hi X, " reads "met you at ...": an ordinary sentence starter is lower-cased. A name,
     * "I" and a word with a second capital (CA, ICAI, GST) keep theirs.
     */
    function openerCase(text, data) {
        const t = fixI(text);
        const first = (t.match(/^[A-Za-z']+/) || [''])[0];
        if (!first || first === 'I' || /[A-Z]/.test(first.slice(1))) return t;
        const starters = (data && data.starters) || STARTERS;
        if (starters.indexOf(first.toLowerCase()) >= 0) return t.charAt(0).toLowerCase() + t.slice(1);
        return t;
    }

    function sentence(text) {
        const s = normalise(text);
        if (!s) return '';
        const capped = s.charAt(0).toUpperCase() + s.slice(1);
        return /[.!]$/.test(capped) ? capped : capped + '.';
    }

    /** "Internal Audit" → "internal audit"; GST, FP&A, SAP keep their capitals. */
    function softCase(text) {
        return text.split(' ').map(t => (/^[A-Z][a-z]+(-[a-zA-Z]+)?$/.test(t) ? t.toLowerCase() : t)).join(' ');
    }

    /**
     * What "Their team or area" says, as the note can use it:
     *   "treasury" → area "treasury"
     *   "Senior Manager - Internal Audit", "Head of Treasury", "Partner, Assurance", "Internal Audit Manager" → the area
     *   "CFO", "Chief Financial Officer", "Financial Controller", "Team Lead", "Company Secretary" → a role
     */
    function areaCase(text) {
        const t = text.split(' ').map(w => (/^[A-Z]{5,}$/.test(w) ? w.toLowerCase() : w)).join(' ');
        return /^[A-Z][a-z]+( [a-z&]+)*$/.test(t) && !/^[A-Z]{2}/.test(t) ? t.toLowerCase() : softCase(t);
    }

    function workPhrase(team, data) {
        const text = field(team).replace(/^ca\s*[|,\-–]\s*/i, '').replace(/\s+\d+$/, '').replace(/^\d+\s+/, '').trim();
        if (!text || /^\d+$/.test(text)) return null;
        const tokensLower = text.toLowerCase().split(/\s+/);
        const last = tokensLower[tokensLower.length - 1];
        const rest = tokensLower.slice(0, -1).join(' ');
        // "Internal Auditor", "Campus Recruiter", "HR Business Partner": the whole text is the role.
        if (tokensLower.length > 1 && (data.roleLast || []).indexOf(last) >= 0 && (data.roleModifiers || []).indexOf(rest) >= 0) {
            return roleOf(text, data);
        }
        const lower = text.toLowerCase();
        const isTitle = t => data.titleWords.indexOf(t.toLowerCase().replace(/[^a-z]/g, '')) >= 0;
        const hasPhraseTitle = data.titlePhrases.some(p => hasPhrase(lower, p));
        const tokens = text.split(/[\s,()|/–-]+/).filter(Boolean);
        if (!hasPhraseTitle && !tokens.some(isTitle)) return { type: 'area', text: areaCase(text) };
        const notArea = a => !a || data.notArea.indexOf(a.toLowerCase().replace(/^the\s+/, '')) >= 0 ||
            data.notArea.indexOf(a.toLowerCase().split(' ').pop()) >= 0;
        const strip = part => part.split(/\s+/).filter(t => !isTitle(t) && !/^(&|and)$/i.test(t)).join(' ').trim();
        let area = '';
        const ofMatch = text.match(/\b(?:of|for)\s+(.+)$/i);
        const pieces = text.split(/\s+[-–|]\s+|,\s*|\s*\(\s*|\s*\)\s*/).filter(Boolean);
        if (ofMatch) area = ofMatch[1].trim();
        else if (pieces.length > 1) area = pieces.map(p => (p.split(/\s+/).some(isTitle) ? '' : p)).filter(Boolean).join(' and ');
        else if (!hasPhraseTitle) area = strip(text);     // "Internal Audit Manager", "GM Finance", "Sr Manager Tax"
        if (area && !notArea(area) && !data.titlePhrases.some(p => hasPhrase(area.toLowerCase(), p))) return { type: 'area', text: areaCase(area), role: roleOf(text, data).text };
        return roleOf(text, data);
    }

    /** The whole designation as a role with its article: "the CFO", "a co-founder" (of), "an HR business partner". */
    function roleOf(text, data) {
        const plain = text.replace(/\s+[-–|]\s+|\s*[|,]\s*/g, ' ').replace(/\s+/g, ' ').trim();   // keeps "co-founder"
        const role = /^chief\b/i.test(plain) ? plain : areaCase(softCase(plain)).replace(/^([a-z])/, m => m);
        const first = role.split(' ')[0];
        const bare = first.toLowerCase().replace(/[^a-z-]/g, '');
        let article;
        if (data.theTitles.indexOf(bare.replace(/-/g, '')) >= 0 && bare !== 'co-founder') article = 'the';
        else if (/^[A-Z]{2,}/.test(first)) article = /^[AEFHILMNORSX]/.test(first) ? 'an' : 'a';
        else article = /^[aeiou]/i.test(first) ? 'an' : 'a';
        const prep = (data.ofTitles || []).indexOf(bare) >= 0 || (data.ofTitles || []).indexOf(role.toLowerCase()) >= 0 ? 'of' : 'at';
        return { type: 'role', text: article + ' ' + role, prep };
    }

    /** The frames of a kind the student's fields can fill, fullest first. */
    function openers(kind, input, data) {
        const work = kind.id === 'work' ? workPhrase(input.team, data) : null;
        let frames = work && work.type === 'role' ? kind.roleFrames : kind.frames;
        if (work && work.type === 'role' && work.prep === 'of') frames = frames.map(f => f.replace(' at {company}', ' of {company}'));
        // A team with nothing usable in it ("115") is left out rather than printed.
        const values = { thing: input.thing, team: work && work.type === 'area' ? work.text : (kind.id === 'work' ? '' : input.team), company: input.company,
            role: work && work.type === 'role' ? work.text : '' };
        return frames.filter(frame => ['thing', 'team', 'company', 'role'].every(f => frame.indexOf('{' + f + '}') < 0 || values[f]))
            .map(frame => {
                // "Ishaan Paranjpe, my articleship manager, suggested ...": close the student's aside with its comma.
                const thingText = kind.id === 'mutual' && values.thing.indexOf(',') >= 0 ? values.thing + ',' : values.thing;
                const filled = frame.replace('{thing}', thingText).replace('{team}', values.team)
                    .replace('{company}', values.company).replace('{role}', values.role);
                return kind.id === 'other' ? openerCase(filled.replace(/\.\.$/, '.').replace(/([.!])\.$/, '$1'), data) : filled;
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
            // Either reading of their work: the area ("you work in internal audit", "you are a senior manager in internal
            // audit") or the role ("you are the CFO", "you work as a manager").
            const roleText = work ? (work.type === 'role' ? work.text : work.role || '') : '';
            const edge = t => '(?<![a-z0-9&])' + escapeRe(t) + '(?![a-z0-9&])';
            if (roleText) any.push('you (?:are|work as)\\b[^.!]*?' + edge(flat(roleText.replace(/^(a|an|the) /, ''), data)));
            if (work && work.type === 'area') any.push('you (?:work|are)\\b[^.!]*?' + edge(flat(work.text, data)));
            if (input.company) any.push(escapeRe(flat('you work at ' + input.company, data)), escapeRe(flat('you are now at ' + input.company, data)));
            return [{ re: '(?:' + any.join('|') + ')' }];
        }
        return (kind.keep || []).map(k => ({ text: k.replace('{thing}', kind.id === 'other' ? openerCase(input.thing, data) : input.thing) }));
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
        const fullAsks = findAsks(full, data).map(a => a.toLowerCase());
        const ask = findAsks(text, data).find(a => fullAsks.indexOf(a.toLowerCase()) < 0) ||
            data.askWords.find(w => hasPhrase(text, w) && !hasPhrase(full, w));
        if (ask) problems.push('ask:' + ask);
        const vocab = vocabulary(input, data);
        words(text).forEach(word => {
            if (/^\d+$/.test(word) || vocab.has(word)) return;
            const runs = word.match(/[a-z&]+/g) || [];
            if (!runs.length || !runs.every(r => vocab.has(r))) problems.push('word:' + word);
        });
        // Who does what: every "I ...", "I'm ...", "my ...", "we ..." must stand in the built note (or an opener of this kind).
        const allowedPairs = new Set(firstPersonPairs(full).concat(firstPersonPairs(openers(kind, input, data).join(' ')), kind.alsoPairs || []));
        // "Met you at the Pune conference" has an implied "I": "I met you at ..." is the same claim.
        if (kind.id === 'other' && firstWord(input.thing) && ['you', 'your', 'we', 'our', 'i', 'my'].indexOf(firstWord(input.thing)) < 0) allowedPairs.add('i ' + firstWord(input.thing));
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
            const lost = missing(note, raw, data).filter(x => missing(built, raw, data).indexOf(x) < 0);
            if (!lost.length && checkNote(note, raw, data, now).ok) return { note, source: 'ai' };
        }
        return { note: built, source: 'rule' };
    }

    /** getToken (optional): async () => the student's Supabase access token; the Worker needs it. */
    async function askWorker(raw, data, built, fetchImpl, now, getToken) {
        const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
        if (!doFetch || !data.ai || !data.ai.endpoint) return null;
        // One deadline covers the login lookup and the request, so a slow session refresh can't hold the note past it.
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        let timedOut = false;
        let onTimeout = null;
        const deadline = new Promise(resolve => { onTimeout = resolve; });
        const timer = setTimeout(() => {
            timedOut = true;
            if (controller) controller.abort();
            onTimeout('');
        }, data.ai.timeoutMs || 8000);
        try {
            let token = '';
            if (typeof getToken === 'function') {
                try { token = (await Promise.race([Promise.resolve().then(getToken), deadline])) || ''; } catch (_) { token = ''; }
            }
            if (timedOut) return null;
            const headers = { 'Content-Type': 'application/json' };
            if (token) headers.Authorization = 'Bearer ' + token;
            const response = await doFetch(data.ai.endpoint, {
                method: 'POST',
                headers,
                body: JSON.stringify(request(raw, data, built, now)),
                signal: controller ? controller.signal : undefined
            });
            if (!response.ok) return null;
            return await response.json();
        } catch (_) {
            return null;
        } finally {
            clearTimeout(timer);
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
     * clipboard, getToken }. Returns { form, output, count, copy } for tests.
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

        // A phone keyboard capitalises names, firms and towns word by word.
        const withCaps = (node, mode) => { node.setAttribute('autocapitalize', mode); return node; };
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
                group('name', w.name.label, withCaps(input('name', w.name), 'words')),
                group('team', w.team.label, input('team', w.team)),
                group('company', w.company.label, withCaps(input('company', w.company), 'words')),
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
            thing.setAttribute('autocapitalize', ['firm', 'college', 'mutual'].indexOf(kind.id) >= 0 ? 'words' : 'sentences');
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
        /**
         * On a phone the note card sits under the form: bring the note and its Copy row onto the screen when either end
         * is off it (a second write can leave the note in view and the Copy button below the fold).
         */
        function reveal() {
            const view = (root && root.innerHeight) || 0;
            if (!view || !output.getBoundingClientRect) return;
            const top = output.getBoundingClientRect().top;
            const footer = copy.parentNode && copy.parentNode.getBoundingClientRect ? copy.parentNode : output;
            const bottom = footer.getBoundingClientRect().bottom;
            if (top >= 0 && bottom <= view) return;
            const margin = 16;
            let dy = bottom > view ? bottom - view + margin : top - margin;
            if (top - dy < 0) dy = top - margin;                 // never push the top of the note off the screen
            if (root && typeof root.scrollBy === 'function') root.scrollBy(0, dy);
            else if (typeof output.scrollIntoView === 'function') output.scrollIntoView({ block: 'center' });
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
            const reply = await askWorker(v, data, ready.note, opts.fetchImpl, undefined, opts.getToken);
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
