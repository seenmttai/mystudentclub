/**
 * MSC CA Fresher Program: JD Match. Paste a JD, pick a CV: Match (the JD's search words found or missing on the CV),
 * Tailor (lines to move up, the JD's words to add where a line already shows the work, a summary line, a tailored copy
 * saved beside the CV), Gaps (what the JD asks that the CV has no work on, and what closes it), Plain words (the JD
 * line by line).
 *
 * The rules that keep it honest, all in this file and tested:
 * - A keyword is added to a CV line only when that line already shows the same work in other words (the
 *   named-differently map in jd-match.json), only for the line it was found in, and only when the student taps Add.
 * - A tailored copy is a new saved version; the CV itself is never written.
 * - The AI step (Worker route /jd-match) reads the JD only, never the CV, and its words are kept only when they are
 *   in the JD.
 *
 * Data: /msc-ca-fresher-program/jd-match/jd-match.json (generated; do not edit by hand).
 * Browser: window.MSCFresherJdMatch. Node (tests): require('./scripts/fresher-jd-match.js').
 */
(function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/jd-match/jd-match.json?v=20261126-j1';
    const WORKER_URL = 'https://cv-reviewer.bhansalimanan55.workers.dev/jd-match';
    const STORE_TOOL = 'jd-match';
    const RECENT_LIMIT = 8;
    const JD_MIN = 120;          // characters: shorter than this is not a JD
    const JD_MAX = 12000;        // characters read (a long JD is about 5,000)
    const ADD_LIMIT = 8;         // "Say it the JD's way" suggestions shown
    const GAP_KEEP = 6;          // gaps shown before "Show N more"
    const SUMMARY_MAX = 320;     // characters of the summary line before the student's tail is dropped

    // ---------- Text helpers ----------

    const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—', rupee: '₹' };

    function decode(text) {
        return String(text == null ? '' : text).replace(/&(#x?[0-9a-f]+|[a-z0-9]+);/gi, (all, name) => {
            if (name[0] === '#') {
                const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
                return Number.isFinite(code) ? String.fromCodePoint(code) : all;
            }
            return Object.prototype.hasOwnProperty.call(ENTITIES, name.toLowerCase()) ? ENTITIES[name.toLowerCase()] : all;
        });
    }

    function plain(html) {
        return decode(String(html == null ? '' : html).replace(/<\s*(?:br|\/p|\/li|\/div)\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''))
            .replace(/[ \t ]+/g, ' ').trim();
    }

    /** Tags out and entities decoded, spaces kept as they are (for joining pieces of one line). */
    function untag(html) {
        return decode(String(html == null ? '' : html).replace(/<[^>]*>/g, ''));
    }

    function escapeHtml(text) {
        return String(text == null ? '' : text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function clone(value) {
        return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    }

    function rx(source, flags) {
        try { return new RegExp(source, flags || ''); } catch (_) { return null; }
    }

    // ---------- The data, compiled once ----------

    function compile(data) {
        if (!data || data.__compiled) return data;
        const out = Object.assign({}, data);
        out.domains = data.domains.map(d => Object.assign({}, d, {
            keywords: d.keywords.map(k => Object.assign({}, k, { rx: k.match.map(m => rx(m.source, (m.flags || '') + 'g')).filter(Boolean) }))
        }));
        out.byId = {};
        out.domains.forEach(d => { out.byId[d.id] = d; });
        // How many domains list a word: a word in one domain says more about the JD's domain than one in ten.
        // A domain's role names, read in the JD's title and opening only (where a JD names the role).
        const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*');
        out.domains.forEach(d => {
            d.roleRx = (d.roles || []).map(t => (/^[A-Z0-9&]{2,5}$/.test(t) ? rx('(?:^|[^A-Za-z])' + esc(t) + '(?![A-Za-z])', '') : rx('\\b' + esc(t) + '\\b', 'i'))).filter(Boolean);
        });
        out.df = {};
        out.domains.forEach(d => d.keywords.forEach(k => { const t = k.term.toLowerCase(); out.df[t] = (out.df[t] || 0) + 1; }));
        out.closeRx = (data.close || []).map(c => Object.assign({}, c, { rx: rx(c.cv, 'gi') })).filter(c => c.rx);
        out.screenRx = (data.screen || []).filter(s => s.source).map(s => Object.assign({}, s, { rx: rx(s.source, s.flags || '') })).filter(s => s.rx);
        out.phraseRx = (data.phrases || []).map(p => Object.assign({}, p, { rx: rx(p.source, 'i') })).filter(p => p.rx);
        out.cueRx = {};
        Object.keys(data.cues || {}).forEach(key => { out.cueRx[key] = rx(data.cues[key], 'i'); });
        out.preferRx = rx(data.prefer || 'prefer', 'i');
        out.__compiled = true;
        return out;
    }

    // A negation counts only where it governs the requirement or the work, never "not limited to", "No. of", "no delay".
    // In a JD: "no (prior) SAP experience", "no experience of SAP", "without experience in SAP", "SAP is not required".
    const JD_NEG_BEFORE = [
        /\b(?:no|without)\s+(?:any\s+)?(?:prior\s+|previous\s+)?(?:[\w-]+\s+)?(?:experience|exposure|knowledge|background)\s+(?:of|in|on|with|to)\s+(?:[\w&/.-]+\s+){0,4}$/i,
        /\b(?:do|does|will)\s+not\s+(?:expect|require|need)\s+(?:any\s+)?(?:prior\s+|previous\s+)?(?:experience|exposure|knowledge)?\s*(?:of|in|on|with|to)?\s*(?:[\w&/.-]+\s+){0,4}$/i
    ];
    const JD_NEG_PAIR = { before: /\b(?:no|without)\s+(?:any\s+)?(?:prior\s+|previous\s+)?$/i, after: /^[\s/&-]*(?:[\w&/.-]+\s+){0,2}?(?:experience|exposure|knowledge|background)\b/i };
    const JD_NEG_AFTER = /^[\s\w/&().-]{0,30}?\b(?:is|are)?\s*(?:not\s+(?:required|needed|necessary|mandatory|a must|essential)|optional)\b/i;
    // In a CV: "did not / never (get|have|work on|handle) ... <word>", "no experience of <word>", "not exposed to <word>".
    // "without supervision", "no mismatch", "no delay", "never missed", "no adverse remarks", "nil" are results, not negations.
    const CV_NEG_BEFORE = [
        /\b(?:did\s+not|didn'?t|never|have\s+not|haven'?t|had\s+no)\s+(?:get|got|have|had|work(?:ed)?\s+on|handle[d]?|do|done|been\s+exposed\s+to|gain(?:ed)?)\b[^.;:\n]{0,50}$/i,
        /\b(?:no|little|limited)\s+(?:prior\s+)?(?:experience|exposure|knowledge)\s+(?:of|in|on|to|with)\s+[^.;:\n]{0,40}$/i,
        /\bnot\s+(?:been\s+)?exposed\s+to\s+[^.;:\n]{0,40}$/i,
        /\b(?:could\s+not|couldn'?t|yet\s+to)\s+(?:work|get|handle|do)\b[^.;:\n]{0,50}$/i,
        /\black(?:s|ed|ing)?\s+(?:any\s+)?(?:hands[\s-]on\s+)?(?:experience|exposure|knowledge)\s+(?:of|in|on|to|with)\s+[^.;:\n]{0,40}$/i
    ];

    /** Is the word at text[index, index+len) negated? mode 'jd' (asked for) or 'cv' (done). Only within its clause. */
    function negated(text, index, len, mode) {
        const before = text.slice(0, index).split(/[.;\n!?]|,\s*(?:but|however)\b/i).pop();
        const after = text.slice(index + len).split(/[.;\n!?]/)[0];
        if (mode === 'cv') return CV_NEG_BEFORE.some(r => r.test(before));
        if (JD_NEG_BEFORE.some(r => r.test(before))) return true;
        if (JD_NEG_PAIR.before.test(before) && JD_NEG_PAIR.after.test(after)) return true;
        return JD_NEG_AFTER.test(after);
    }

    /** First match of a keyword in a text that is not negated: { index, text } or null. mode: 'jd' (default) or 'cv'. */
    function findKeyword(word, text, mode) {
        let best = null;
        for (const r of word.rx || []) {
            r.lastIndex = 0;
            let m;
            while ((m = r.exec(text))) {
                if (!m[0]) { r.lastIndex++; continue; }
                if (!negated(text, m.index, m[0].length, mode || 'jd')) {
                    if (best === null || m.index < best.index) best = { index: m.index, text: m[0] };
                    break;
                }
            }
        }
        return best;
    }

    /**
     * The word exactly as the JD writes it: a list keeps its last item ("ITC, RCM" -> "RCM"), a bracket the match
     * opened is closed ("Matrices (RCMs" -> "Matrices (RCMs)"); never lengthened to the dictionary's label.
     */
    function sayAs(text, term) {
        let t = String(text || '').replace(/\s+/g, ' ').replace(/^[\s,;:.\-–]+|[\s,;:.\-–]+$/g, '');
        if (/[,;]/.test(t)) t = t.split(/[,;]/).pop().trim();
        // A match that reaches back over a duty: keep the thing, not "preparation of" or "testing of".
        t = t.replace(/^(?:(?:the\s+)?(?:preparation|prepare|preparing|testing|test|review|reviewing|drafting|draft|knowledge|understanding|experience|exposure|working knowledge|handling|maintenance)\s+(?:of|in|on|with)\s+)/i, '');
        const open = (t.match(/\(/g) || []).length - (t.match(/\)/g) || []).length;
        if (open > 0) t += ')'.repeat(open);
        else if (open < 0) t = t.replace(/\)+$/, '');
        if (!t || t.length > 48) return term;
        return t;
    }

    // ---------- The JD ----------

    /** The JD as lines: markdown and links out, bullets split, long paragraphs split into sentences. */
    function jdLines(jd) {
        const text = String(jd || '').slice(0, JD_MAX)
            .replace(/\r\n?/g, '\n')
            .replace(/\[([^\]]+)\]\((?:https?:)?[^)]*\)/g, '$1')
            .replace(/\*\*|__|`/g, '')
            .replace(/[•▪●◦·]\s+/g, '\n')
            .replace(/(^|\n)\s*(?:[-*–]|\d{1,2}[.)])\s+/g, '$1');
        const out = [];
        text.split('\n').forEach(raw => {
            const line = raw.replace(/\s+/g, ' ').trim();
            if (!line) return;
            if (line.length <= 240) { out.push(line); return; }
            line.split(/(?<=[.;])\s+(?=[A-Z])/).forEach(part => { if (part.trim()) out.push(part.trim()); });
        });
        return out;
    }

    function isHeading(line) {
        return line.length <= 60 && (/:\s*$/.test(line) || /^(?:requirements?|qualifications?|eligibility|responsibilities|role|what you|who you|skills|key skills|desired|preferred|must have|good to have|job description|about)\b/i.test(line)) && !/[.;]\s*\S/.test(line);
    }

    /** How strongly the JD asks for what is on a line: 'nice', 'must' or 'asked'. A heading carries to the lines under it. */
    function lineNeeds(lines, c) {
        let section = 'asked';
        return lines.map(line => {
            if (isHeading(line)) {
                if (c.preferRx && c.preferRx.test(line)) section = 'nice';
                else if (c.cueRx.must_heading && c.cueRx.must_heading.test(line)) section = 'must';
                else section = 'asked';
                return section;
            }
            if (c.preferRx && c.preferRx.test(line)) return 'nice';
            if (c.cueRx.must && c.cueRx.must.test(line)) return 'must';
            return section;
        });
    }

    /** Every search word the JD names, once each, in the order the JD names them; and the domain the JD reads as. */
    function readJd(jd, data, preferDomain) {
        const c = compile(data);
        const lines = jdLines(jd);
        const needs = lineNeeds(lines, c);
        // "Good knowledge of Excel; Power BI is a plus": the plus is for Power BI only.
        const needAt = (i, at) => {
            const line = lines[i];
            const start = Math.max(line.lastIndexOf(';', at), line.lastIndexOf('. ', at)) + 1;
            const ends = [line.indexOf(';', at), line.indexOf('. ', at)].filter(x => x >= 0);
            const clause = line.slice(start, ends.length ? Math.min(...ends) : line.length);
            if (c.preferRx && c.preferRx.test(clause)) return 'nice';
            if (needs[i] === 'nice' && c.preferRx && !c.preferRx.test(line)) return 'nice';
            if (needs[i] === 'nice') return c.cueRx.must && c.cueRx.must.test(clause) ? 'must' : (sectionOf(i) || 'asked');
            return needs[i];
        };
        const sectionOf = i => { for (let j = i; j >= 0; j--) { if (isHeading(lines[j])) return needs[j] === 'nice' ? 'nice' : needs[j]; } return null; };
        const perDomain = {};
        const hits = [];
        // The JD's opening (about its first 300 characters) names the role; the rest often lists everything.
        let seen = 0;
        const opening = lines.map(line => { const inOpening = seen < 300; seen += line.length; return inOpening; });
        c.domains.forEach(d => {
            perDomain[d.id] = 0;
            d.keywords.forEach(w => {
                for (let i = 0; i < lines.length; i++) {
                    const m = findKeyword(w, lines[i], 'jd') || familyHit(w, lines[i]);
                    if (m) {
                        hits.push({ domain: d.id, word: w, line: i, at: m.index, text: m.text });
                        // Specific words weigh more, the JD's title line most, a domain's own top words a little more.
                        perDomain[d.id] += (1 / (c.df[w.term.toLowerCase()] || 1)) * (i === 0 ? 3 : opening[i] ? 2 : 1) + (w.rank <= 3 ? 0.5 : 0);
                        break;
                    }
                }
            });
        });
        // The role the JD names in its title or opening decides close calls.
        const title = lines[0] || '';
        const open = lines.filter((_, i) => opening[i]).join(' ');
        const named = { title: new Set(), open: new Set() };
        c.domains.forEach(d => {
            if ((d.titles || []).some(t => title.toLowerCase().includes(String(t).toLowerCase()))) { perDomain[d.id] += 3; named.title.add(d.id); }
            if (d.roleRx.some(r => r.test(title))) { perDomain[d.id] += 3; named.title.add(d.id); }
            else if (d.roleRx.some(r => r.test(open))) { perDomain[d.id] += 2; named.open.add(d.id); }
        });
        // A domain the title names beats one it does not; then one the opening names; then the words alone.
        const pool = named.title.size ? [...named.title] : named.open.size ? [...named.open] : Object.keys(perDomain);
        let domain = pool.sort((a, b) => perDomain[b] - perDomain[a])[0] || null;
        if (domain && perDomain[domain] === 0) domain = null;
        if (preferDomain && c.byId[preferDomain]) domain = preferDomain;
        // One entry per term: the chosen domain's, else the first domain that has it (domain order is the master order).
        const byTerm = new Map();
        hits.slice().sort((a, b) => (a.domain === domain ? -1 : 0) - (b.domain === domain ? -1 : 0)).forEach(h => {
            const key = h.word.term.toLowerCase();
            if (!byTerm.has(key)) byTerm.set(key, h);
        });
        const words = [...byTerm.values()]
            .sort((a, b) => a.line - b.line || a.at - b.at)
            .map(h => ({ id: h.word.id, term: h.word.term, kind: h.word.kind, domain: h.domain, rank: h.word.rank,
                meaning: h.word.meaning, newLaw: h.word.new_law, excel: h.word.excel, proof: h.word.proof, summaryOk: h.word.summary_ok,
                word: h.word, jdText: sayAs(h.text, h.word.term), line: h.line, need: needAt(h.line, h.at),
                gloss: h.word.gloss, home: h.word.home,
                // "data & analytics tools": the JD's words are part of a longer phrase; a CV line gets the dictionary term.
                fragment: /(?:&|\band|\/)\s*$/i.test(lines[h.line].slice(Math.max(0, h.at - 6), h.at)) || /\b(?:tools?|skills?|software)$/i.test(h.text) }));
        return { lines, needs, words, domain, scores: perDomain };
    }

    // ---------- Screening lines and pay ----------

    const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, single: 1, first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3 };
    function num(value) {
        const v = String(value || '').toLowerCase();
        return /^\d+$/.test(v) ? Number(v) : (NUMW[v] || null);
    }

    function attemptsOf(line) {
        if (!/\battempts?\b/i.test(line)) return null;
        if (/(?:₹|\brs\.?|\binr|\blpa\b|lakhs?)/i.test(line) && /\b(?:1st|first|2nd|second)\s*attempt\s*[:\-–=]/i.test(line)) return null;
        const out = { first: false, max: null };
        if (/(?:first|1st|single|one)[\s-]+attempt/i.test(line)) out.first = true;
        const N = '(\\d|one|two|three|four|five|six)';
        const pats = [
            new RegExp('(?:max(?:imum)?(?:\\s+of)?|not more than|up\\s?to|within|no more than)\\s*' + N + '\\s*attempts?', 'i'),
            new RegExp(N + '\\s*(?:-|–|to|or)\\s*' + N + '\\s*attempts?', 'i'),
            new RegExp('(?:first|1st)\\s*(?:attempts?)?\\s*(?:,|/|or|&|and)\\s*(?:second|2nd)', 'i')
        ];
        const fails = new RegExp('(?:max(?:imum)?|up\\s?to|not more than)\\s*(?:of\\s*)?' + N + '\\s*(?:unsuccessful|failed?|failure)\\s*attempts?', 'i');
        let m = fails.exec(line);
        if (m && num(m[1])) out.max = num(m[1]) + 1;
        for (const p of pats) {
            if (out.max) break;
            m = p.exec(line);
            if (!m) continue;
            const ns = m.slice(1).map(num).filter(Boolean);
            out.max = ns.length ? Math.max(...ns) : 2;
        }
        const preferred = /prefer|advantage|\bplus\b|ideal|desirable/i.test(line);
        if (out.first && !out.max && !preferred) out.max = 1;
        if (out.first && out.max === null && preferred) out.firstPreferred = true;
        return out;
    }

    /** What the JD filters on, one item per kind, each with the line it came from. */
    function screening(lines, data) {
        const c = compile(data);
        const s = id => (data.screen || []).find(x => x.id === id) || {};
        const items = [];
        const seen = new Set();
        const push = (id, label, say, line) => { if (!seen.has(id)) { seen.add(id); items.push({ id, label, say, line }); } };
        lines.forEach(line => {
            const a = attemptsOf(line);
            if (a && a.firstPreferred) push('attempts', s('attempts_first_pref').label, s('attempts_first_pref').say, line);
            else if (a && (a.max || a.first)) {
                const label = a.max === 1 ? s('attempts_first').label : String(s('attempts_max').label || '').replace('{n}', a.max);
                push('attempts', label, s('attempts').say, line);
            }
            if (/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s'’\-,./]*(?:20)?2[3-7]\b[^.\n]{0,25}\b(?:batch|attempt|pass[\s-]?outs?|qualified|result|CA final)/i.test(line)
                || /\b(?:qualified|cleared|passed|batch)\s*(?:in|of|from)?\s*(?:the\s*)?(?:ca\s*(?:final\s*)?)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s'’\-,./]*(?:20)?2[3-7]\b/i.test(line)) {
                push('batch_named', s('batch_named').label, s('batch_named').say, line);
            }
            const e = c.cueRx.experience && c.cueRx.experience.exec(line);
            // "1-2 years" counts only when the line does not also take freshers ("freshers and 1-2 years can also apply").
            if (e && /experience|exp\b|yrs?|years/i.test(line) && !/fresher|newly qualified|can also apply|also welcome/i.test(line)) {
                const lo = Number(e[1] || e[3]); const hi = e[2] ? Number(e[2]) : null;
                const range = hi ? `${lo}–${hi}` : `${lo}+`;
                if (lo >= 1 && lo <= 15) push('experience_years', String(s('experience_years').label || '').replace('{range}', range), String(s('experience_years').say || '').replace('{range}', range), line);
            }
            c.screenRx.forEach(f => { if (f.rx.test(line)) push(f.id, f.label, f.say, line); });
            // Travel written as work: "travel to client sites required", "outstation audits of 10-15 days a month".
            if (/\btravel(?:l?ing)?\s+to\s+(?:client|branch|plant|site)|\boutstation\b|\bclient\s+(?:sites?|locations?)\b[^.;]{0,30}\b(?:required|involved|days?)\b|\b\d+\s*(?:-|–|to)\s*\d+\s*days\s+(?:a|per|in a)\s+month\b/i.test(line)) {
                const t = s('travel_or_relocation');
                push('travel_or_relocation', t.label, t.say, line);
            }
        });
        // Mid-size firms welcome wins over a big-firm reading of the same JD.
        if (seen.has('articleship_mid_small_ok')) return items.filter(i => i.id !== 'articleship_big4_or_top');
        return items;
    }

    function payLines(lines, data) {
        return payClauses(lines, data).map(p => p.text);
    }

    function lakh(n) {
        return (Math.round(n / 1000) / 100).toFixed(2);
    }

    // An amount with its unit: ₹/Rs/INR, Indian commas, k, lakh(s)/lac(s)/L, LPA, crore.
    const AMOUNT = /(?:₹|\bRs\.?|\bINR)?\s*(\d+(?:,\d{2,3})*(?:\.\d+)?)\s*(k\b|K\b|lakhs?\b|lacs?\b|L\b|LPA\b|lpa\b|crores?\b|cr\b)?/g;
    const MONTH_AFTER = /^\s*(?:\/-)?\s*(?:\(?\s*(?:gross|net|in[\s-]?hand|take[\s-]?home|approx\.?|approximately|around)\s*\)?\s*)*(?:per\s+month|a\s+month|\/\s*(?:month|mo)\b|monthly|p\.\s?m\.?(?![a-z])|pm\b(?!\s*(?:to|-)))/i;
    const MONTH_BEFORE = /(?:monthly|per\s+month|p\.m\.)\s*(?:salary|stipend|pay|ctc|remuneration|in[\s-]?hand|take[\s-]?home)?\s*(?:of|:|is|-|around|approx\.?)?\s*$/i;
    const YEAR_AFTER = /^\s*(?:\/-)?\s*(?:LPA|per\s+annum|p\.\s?a\.?|a\s+year|per\s+year|annually|annual|CTC)\b/i;
    const INHAND = /in[\s-]?hand|take[\s-]?home|\bnet\b/i;

    function amountValue(num, unit) {
        const v = Number(String(num).replace(/,/g, ''));
        const u = String(unit || '').toLowerCase();
        if (u === 'k') return Math.round(v * 1000);
        if (/^(?:lakhs?|lacs?|l|lpa)$/.test(u)) return Math.round(v * 100000);
        if (/^(?:crores?|cr)$/.test(u)) return v * 10000000;
        return v;
    }

    /** "₹8 lakh", "₹9.6 lakh", "₹7.2 lakh": an annual figure as a student reads it. */
    function lakhWords(rupees) {
        const l = Math.round(rupees / 1000) / 100;
        return '₹' + (Number.isInteger(l) ? String(l) : String(l)) + ' lakh';
    }

    /**
     * The pay part of each pay line, read the way JDs write it: annual (N LPA, N lakh(s) per annum, N lakh CTC, a 6 or 7
     * digit amount per annum) and monthly (the amount beside "per month" / "p.m." / "monthly", or after "Monthly salary
     * of"; k and lakh per month too), ranges kept, clock times ignored. Never multiplies a monthly figure when the JD gives
     * the year; a monthly figure marked in-hand, net or take-home is never called the CTC.
     */
    function payClauses(lines, data) {
        const c = compile(data);
        const out = [];
        lines.forEach(line => {
            if (!(c.cueRx.pay && c.cueRx.pay.test(line) && /\d/.test(line))) return;
            const parts = line.split(/;|\||\.\s+(?=[A-Z])|\s[–-]\s(?=[A-Z])/).map(x => x.trim()).filter(Boolean);
            const pay = parts.filter(x => c.cueRx.pay.test(x) && /\d/.test(x));
            const text = (pay.length ? pay.join('; ') : line).replace(/[.,;]+$/, '');
            const clean = text.replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b(?!\s*(?:salary|ctc))/gi, m => ' '.repeat(m.length));
            const found = [];
            let m;
            AMOUNT.lastIndex = 0;
            while ((m = AMOUNT.exec(clean))) {
                if (!m[1] || !/\d/.test(m[1])) { AMOUNT.lastIndex++; continue; }
                const hasCur = /₹|Rs|INR/i.test(m[0]);
                const unit = m[2] || '';
                const value = amountValue(m[1], unit);
                const after = clean.slice(m.index + m[0].length);
                const before = clean.slice(Math.max(0, m.index - 40), m.index);
                found.push({ at: m.index, end: m.index + m[0].length, value, unit: unit.toLowerCase(), hasCur, after, before,
                    plainBig: /,/.test(m[1]) || m[1].replace(/\D/g, '').length >= 4 });
            }
            // A range: "40000 to 50000", "45k-55k": the first end takes the second's unit and period.
            for (let i = 0; i + 1 < found.length; i++) {
                const a = found[i], b = found[i + 1];
                if (/^\s*(?:-|–|to)\s*$/.test(clean.slice(a.end, b.at)) || (!a.unit && /^\s*(?:-|–|to)\s*$/.test(clean.slice(a.at + String(a.value).length, b.at)))) {
                    if (!a.unit && b.unit) a.value = amountValue(String(a.value).replace(/\D/g, '') === String(a.value) ? a.value : a.value, b.unit) / (b.unit === 'k' && a.value >= 1000 ? 1000 : 1);
                    a.rangeWith = b; a.after = b.after; b.isHigh = true;
                }
            }
            let annual = null, month = null, monthHi = null;
            found.forEach(f => {
                if (f.isHigh) return;
                const hi = f.rangeWith ? f.rangeWith.value : null;
                const monthly = MONTH_AFTER.test(f.after) || MONTH_BEFORE.test(f.before);
                const yearly = /^lpa$/.test(f.unit) || YEAR_AFTER.test(f.after) || (/lakh|lac|^l$|crore|^cr$/.test(f.unit) && !monthly)
                    || (!monthly && f.value >= 100000 && (f.hasCur || f.plainBig) && /ctc|package|per annum|p\.a|annum|annual|salary|lpa/i.test(text));
                if (monthly && f.value >= 5000 && f.value <= 500000 && (f.hasCur || f.unit || f.plainBig)) {
                    if (month === null) { month = f.value; monthHi = hi && hi >= f.value && hi <= 500000 ? hi : null; }
                } else if (yearly && f.value >= 100000 && f.value <= 6000000) {
                    if (annual === null) annual = f.value;
                }
            });
            const inHand = month !== null && INHAND.test(clean);
            const entry = { text, annual, annualWords: annual ? lakhWords(annual) : null, month, monthHi, inHand,
                annualLakh: null, annualLakhHi: null, fixedVariable: /\bfixed\b/i.test(text) && /\bvariable\b/i.test(text) };
            // A year is computed only from a monthly figure that is not in-hand and when the JD gives no year.
            if (month !== null && annual === null && !inHand) {
                entry.annualLakh = lakh(month * 12);
                if (monthHi) entry.annualLakhHi = lakh(monthHi * 12);
            }
            out.push(entry);
        });
        return out;
    }

    // ---------- The CV ----------

    /** The CV as units: every bullet (with its block), the summary, the skills and the rest. */
    function readCv(cv) {
        const units = [];
        const blocks = [];
        if (!cv || typeof cv !== 'object') return { units, blocks, all: '' };
        (cv.experience || []).forEach((block, b) => {
            const label = plain(block.category) || plain(block.role) || plain(block.company) || `Block ${b + 1}`;
            blocks.push({ key: `e${b}`, label, kind: 'experience', index: b });
            (block.bullets || []).forEach((raw, i) => units.push({ kind: 'bullet', block: `e${b}`, index: i, raw: String(raw || ''), text: plain(raw) }));
        });
        (cv.projects || []).forEach((proj, b) => {
            const label = plain(proj.title) || `Project ${b + 1}`;
            blocks.push({ key: `p${b}`, label, kind: 'projects', index: b });
            (proj.bullets || []).forEach((raw, i) => units.push({ kind: 'bullet', block: `p${b}`, index: i, raw: String(raw || ''), text: plain(raw) }));
            if (plain(proj.description)) units.push({ kind: 'other', text: plain(proj.title) + ' ' + plain(proj.description) });
        });
        if (cv.summary) units.push({ kind: 'summary', text: plain(cv.summary) });
        if (cv.skills) units.push({ kind: 'skills', text: plain(cv.skills) });
        const p = cv.personal || {};
        ['tagline', 'highlight1', 'highlight2', 'highlight3'].forEach(k => { if (p[k]) units.push({ kind: 'other', text: plain(p[k]) }); });
        ['certifications', 'achievements', 'leadership', 'interests'].forEach(k => {
            (Array.isArray(cv[k]) ? cv[k] : []).forEach(item => {
                const t = typeof item === 'string' ? item : [item && item.title, item && item.name, item && item.description, item && item.issuer].filter(Boolean).join(' ');
                if (plain(t)) units.push({ kind: 'other', text: plain(t) });
            });
        });
        (cv.customSections || []).forEach(sec => {
            (sec && Array.isArray(sec.items) ? sec.items : []).forEach(item => { const t = plain(typeof item === 'string' ? item : JSON.stringify(item)); if (t) units.push({ kind: 'other', text: t }); });
        });
        (cv.experience || []).forEach(block => { const t = plain([block.role, block.intro, block.category].filter(Boolean).join(' · ')); if (t) units.push({ kind: 'other', text: t }); });
        return { units, blocks, all: units.map(u => u.text).join('\n') };
    }

    /** CV text pasted by the student: every line is a unit; lines that start like bullets are bullets of one block. */
    function readPastedCv(text) {
        const units = [];
        const blocks = [{ key: 'x0', label: 'Your CV', kind: 'pasted', index: 0 }];
        String(text || '').replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
            const line = raw.replace(/^\s*(?:[-*•▪●◦]|\d{1,2}[.)])\s+/, '').replace(/\s+/g, ' ').trim();
            if (line.length < 3) return;
            units.push({ kind: line.length > 40 ? 'bullet' : 'other', block: 'x0', index: i, raw: line, text: line, pasted: true });
        });
        return { units, blocks, all: units.map(u => u.text).join('\n'), pasted: true };
    }

    // ---------- Match ----------

    /** A numbered word named inside a list ("Ind AS 115/116", "GSTR-1, 3B and 9"): { index, text } or null. */
    function familyHit(word, text) {
        const fam = familyOf(word.term);
        if (!fam || !familyNumbers(text, fam.family).includes(fam.number)) return null;
        const head = new RegExp('\\b' + (fam.family === 'Ind AS' ? 'Ind[\\s-]?AS' : fam.family), fam.family === 'AS' ? '' : 'i').exec(text);
        return { index: head ? head.index : 0, text: fam.family === 'GSTR' ? 'GSTR-' + fam.number : fam.family + ' ' + fam.number };
    }

    // Families whose JD word carries a number the CV must carry too.
    const FAMILIES = [['SA', /\bSA[\s-]?(\d{3})\b/i], ['Ind AS', /\bInd[\s-]?AS[\s-]?(\d{1,3})\b/i], ['GSTR', /\bGSTR[\s-]?(\d{1,2}[A-C]?)\b/i],
        ['Form', /\bForm[\s-]?(\d{1,3}[A-Z]{0,3})\b/i], ['AS', /\bAS[\s-]?(\d{1,2})\b/], ['IFRS', /\bIFRS[\s-]?(\d{1,2})\b/i]];

    function familyOf(text) {
        for (const [family, r] of FAMILIES) {
            const m = r.exec(String(text || ''));
            if (m) return { family, number: m[1].toUpperCase() };
        }
        return null;
    }

    /** Every number a text gives a family: "SA 315 and 320" -> 315, 320; "GSTR-1 and 3B" -> 1, 3B. */
    function familyNumbers(text, family) {
        const head = family === 'Ind AS' ? 'Ind[\\s-]?AS' : family;
        const r = new RegExp('\\b' + head + '[\\s-]*((?:\\d{1,3}[A-Za-z]{0,3}(?:\\s*(?:,|and|&|/|or)\\s*(?=\\d))?)+)', family === 'AS' ? 'g' : 'gi');
        const out = [];
        let m;
        while ((m = r.exec(String(text || '')))) m[1].split(/\s*(?:,|and|&|\/|or)\s*/).forEach(n => { if (n) out.push(n.toUpperCase()); });
        return out;
    }

    /**
     * For each JD word: 'found' (the CV names it: where), 'close' (a CV line shows the work in other words: which line,
     * which words, and the condition), or 'missing'.
     */
    function match(jdRead, cvRead, data) {
        const c = compile(data);
        const bullets = cvRead.units.filter(u => u.kind === 'bullet');
        const results = jdRead.words.map(w => {
            const where = cvRead.units.filter(u => findKeyword(w.word, u.text, 'cv') || familyHit(w.word, u.text));
            // A numbered family (SA 230, Ind AS 116, GSTR-1, Form 3CD): found only with the same number on the CV.
            const fam = familyOf(w.jdText);
            if (where.length && fam) {
                const nums = new Set();
                where.forEach(u => familyNumbers(u.text, fam.family).forEach(n => nums.add(n)));
                if (!nums.has(fam.number)) {
                    const list = [...nums];
                    if (!list.length) return Object.assign({}, w, { state: 'missing' });
                    return Object.assign({}, w, { state: 'number', cvNames: fam.family + ' ' + (list.length === 1 ? list[0] : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]) });
                }
            }
            if (where.length) {
                return Object.assign({}, w, { state: 'found', lines: where.filter(u => u.kind === 'bullet').length,
                    inSkills: where.some(u => u.kind === 'skills'), inSummary: where.some(u => u.kind === 'summary'), units: where });
            }
            const evidence = [];
            c.closeRx.filter(e => e.term === w.term).forEach(e => {
                bullets.forEach(u => {
                    e.rx.lastIndex = 0;
                    const m = e.rx.exec(u.text);
                    if (m && !negated(u.text, m.index, m[0].length, 'cv')) evidence.push({ unit: u, cvText: m[0], entry: e });
                });
            });
            if (evidence.length) return Object.assign({}, w, { state: 'close', evidence, if_true: evidence[0].entry.if_true });
            return Object.assign({}, w, { state: 'missing' });
        });
        return {
            words: results,
            n: results.length,
            found: results.filter(r => r.state === 'found').length,
            close: results.filter(r => r.state === 'close' || r.state === 'number').length,
            missing: results.filter(r => r.state === 'missing').length
        };
    }

    // ---------- Tailor ----------

    const WEIGHT = { must: 2, asked: 1, nice: 1 };

    function unitScore(unit, found) {
        return found.reduce((sum, w) => sum + (w.units && w.units.includes(unit) ? (WEIGHT[w.need] || 1) : 0), 0);
    }

    /** The bullet order per block with this JD's lines first (stable: equal scores keep the student's order). */
    function moves(cvRead, matched) {
        const found = matched.words.filter(w => w.state === 'found');
        const out = [];
        cvRead.blocks.forEach(block => {
            const units = cvRead.units.filter(u => u.kind === 'bullet' && u.block === block.key).sort((a, b) => a.index - b.index);
            if (units.length < 2) return;
            const scored = units.map((u, pos) => ({ u, pos, score: unitScore(u, found) }));
            const order = scored.slice().sort((a, b) => b.score - a.score || a.pos - b.pos);
            if (order.every((s, i) => s.pos === i)) return;
            const top = order[0];
            const words = found.filter(w => w.units.includes(top.u)).map(w => w.jdText);
            out.push({ block: block.key, label: block.label, kind: block.kind, order: order.map(s => s.u.index), first: top.u.text, words });
        });
        return out;
    }

    const STOP = /^(?:for|of|on|with|and|or|in|to|at|by|from|a|an|the|using|under|against|across|around|every|each|per|into|over|through|via|as|before|after|during|within|between|which|that|who|where)$/i;

    // A word that names an activity can lead the line: "Control testing: tested 140 controls a quarter".
    const ACTIVITY = /(?:testing|analysis|analytics|reconciliations?|review|computations?|filing|modell?ing|monitoring|appraisal)$/i;

    /**
     * Where and how the JD's word goes into a raw bullet (HTML as the Builder stores it).
     * Returns { at, del, text, mode } (replace `del` characters at `at` with `text`) or null.
     * - "before": the JD's word ends with the line's word ("34 notices" -> "34 GST notices").
     * - "lead": the line opens with the work the JD's word names ("Control testing: tested 140 controls...").
     * - "inside": a bracket already follows the phrase ("reports (3CD; turnover ...)"): never two brackets in a row.
     * - "after": in brackets after the whole noun phrase, whole tokens kept ("30 P&L lines (variance analysis), a").
     * Never inside a tag, an entity (&amp;) or a token such as P&L, R&D, M&A or FP&A.
     */
    function insertion(raw, entry, word) {
        const r = new RegExp(entry.cv, 'gi');
        const text = String(raw);
        // Map each visible character to its raw index (tags skipped, an entity counted as one character).
        const vis = [];
        const map = [];
        for (let i = 0; i < text.length;) {
            if (text[i] === '<') { const j = text.indexOf('>', i); i = j < 0 ? text.length : j + 1; continue; }
            if (text[i] === '&') { const m = /^&(#x?[0-9a-f]+|[a-z0-9]+);/i.exec(text.slice(i)); if (m) { vis.push(decode(m[0])); map.push(i); i += m[0].length; continue; } }
            vis.push(text[i]); map.push(i); i++;
        }
        const plainText = vis.join('');
        let m;
        while ((m = r.exec(plainText)) && negated(plainText, m.index, m[0].length, 'cv')) { /* the next one */ }
        if (!m) return null;
        const rawAt = k => (k >= map.length ? text.length : map[k]);
        const found = m[0];
        const w = String(word).trim();
        const TOKEN = /[\w&/+\-À-ɏ]/;
        // The JD's word ends with the line's noun: its first part goes in front of that noun
        // ("replies to 34 notices" + "GST notices" -> "replies to 34 GST notices").
        const wLast = /(\S+)$/.exec(w)[1].toLowerCase();
        const fLast = /([A-Za-z][\w-]*)\W*$/.exec(found);
        if (fLast && w.includes(' ') && fLast[1].toLowerCase() === wLast) {
            const head = w.slice(0, w.length - wLast.length);
            const nounAt = m.index + found.lastIndexOf(fLast[1]);
            if (!plainText.slice(Math.max(0, nounAt - head.length), nounAt).toLowerCase().includes(head.trim().toLowerCase())) {
                return { at: rawAt(nounAt), del: 0, text: escapeHtml(head), mode: 'before' };
            }
        }
        // The line opens with the activity: the JD's word leads it (only for plain text at the start of the line).
        const lead = /^\s*/.exec(plainText)[0].length;
        // An activity leads the line when the work sits in the line's first clause (no colon or semicolon before it):
        // "Data analytics: tested 120 journal entries...". Its first word is lower-cased only when it is an ordinary verb;
        // Power Query, Excel, Python, Tally, Ind AS or a name keep their capitals.
        const firstWord = (/^[A-Za-z][\w-]*/.exec(plainText.slice(lead)) || [''])[0];
        const plainVerb = /^[A-Z][a-z]+ed$/.test(firstWord) || /^(?:Ran|Built|Led|Found|Made|Wrote|Did|Took|Set|Kept|Drew|Sent|Met|Held|Gave|Got|Saw|Read|Ran|Won|Cut|Put|Paid|Sold|Bought|Taught|Brought|Thought|Spent|Lent|Left|Undertook|Oversaw)$/.test(firstWord);
        if (ACTIVITY.test(w) && text[map[lead]] !== '<' && /[A-Za-z]/.test(plainText[lead]) && !/[:;]/.test(plainText.slice(lead, m.index))) {
            const first = plainText[lead];
            const lower = plainVerb ? first.toLowerCase() : first;
            return { at: rawAt(lead), del: 1, text: escapeHtml(w.charAt(0).toUpperCase() + w.slice(1)) + ': ' + lower, mode: 'lead' };
        }
        let end = m.index + found.length;
        while (end < plainText.length && TOKEN.test(plainText[end])) end++;
        // Carry on over the rest of the noun phrase: whole tokens (P&L, R&D) until a preposition, a link word or punctuation.
        for (;;) {
            const rest = /^ ([A-Za-z0-9][\w&/+\-À-ɏ]*)/.exec(plainText.slice(end));
            if (!rest || STOP.test(rest[1]) || /^\d/.test(rest[1])) break;
            end += rest[0].length;
        }
        // A bracket already follows: the word goes inside it, first.
        const br = /^\s*\(/.exec(plainText.slice(end));
        if (br) return { at: rawAt(end + br[0].length), del: 0, text: escapeHtml(w) + '; ', mode: 'inside' };
        return { at: rawAt(end), del: 0, text: ' (' + escapeHtml(w) + ')', mode: 'after' };
    }

    /** The line with the change made (raw HTML), and its three visible parts for showing what changed. */
    function applyInsertion(raw, ins) {
        const text = String(raw);
        const next = text.slice(0, ins.at) + ins.text + text.slice(ins.at + (ins.del || 0));
        const squash = t => t.replace(/\s+/g, ' ');
        const pre = squash(untag(text.slice(0, ins.at)));
        // In "lead" the text ends with the line's own first letter (lower-cased): it belongs to the line, not the mark.
        const added = decode(ins.text);
        const mid = squash(ins.mode === 'lead' ? added.slice(0, -1) : added);
        const post = squash((ins.mode === 'lead' ? added.slice(-1) : '') + untag(text.slice(ins.at + (ins.del || 0))));
        const shown = ins.mode === 'after' ? mid.trim() : ins.mode === 'lead' ? mid.replace(/:\s*$/, ':').trim() : mid.replace(/;\s*$/, ';').trim();
        return { raw: next, preview: (pre + mid + post).replace(/\s+/g, ' ').trim(), parts: [pre.trimStart(), mid, post.trimEnd()], shown };
    }

    /** Back-compatible: the raw index where the word goes, or -1. */
    function insertAt(raw, entry, word) {
        const ins = insertion(raw, entry, word || 'x');
        return ins ? ins.at : -1;
    }

    /** "Say it the JD's way": one suggestion per close word, each on one line that shows the work; at most one per line. */
    function additions(matched) {
        const out = [];
        const usedUnits = new Set();
        const order = { must: 0, asked: 1, nice: 2 };
        matched.words.filter(w => w.state === 'close').sort((a, b) => order[a.need] - order[b.need] || a.line - b.line).forEach(w => {
            const pick = w.evidence.find(e => !usedUnits.has(e.unit) && !e.unit.pasted && insertion(e.unit.raw, e.entry, w.jdText))
                || w.evidence.find(e => !usedUnits.has(e.unit) && e.unit.pasted);
            if (!pick || out.length >= ADD_LIMIT) return;
            usedUnits.add(pick.unit);
            const word = w.fragment ? w.term : w.jdText;
            const ins = pick.unit.pasted ? null : insertion(pick.unit.raw, pick.entry, word);
            const done = ins ? applyInsertion(pick.unit.raw, ins) : null;
            out.push({ id: w.id, term: w.term, word, need: w.need, cvText: pick.cvText, if_true: pick.entry.if_true,
                block: pick.unit.block, index: pick.unit.index, line: pick.unit.text,
                preview: done ? done.preview : null, parts: done ? done.parts : null, shown: done ? done.shown : word,
                at: ins ? ins.at : -1, del: ins ? ins.del : 0, insert: ins ? ins.text : null, mode: ins ? ins.mode : null });
        });
        return out;
    }

    function opener(cv) {
        const tag = plain(cv && cv.personal && cv.personal.tagline);
        const m = /(Cleared CA Final \([^)]*\)|CA Final,? [A-Z][a-z]+ \d{4} \(result awaited\))/.exec(tag);
        if (m) return m[1];
        const row = (cv && cv.education || []).find(e => /CA Final/i.test(plain(e.degree)));
        if (row && /\b\d{4}\b/.test(plain(row.year)) && !/await/i.test(plain(row.remarks) + plain(row.marks))) return `Cleared CA Final (${plain(row.year)})`;
        return '[Cleared CA Final (Month Year)]';
    }

    /**
     * The summary's first line for this JD: the student's own opening clause, then the JD's words the bullets already
     * prove (never a word the CV does not have), then the student's own detail. Returns null when there is no summary
     * or nothing to add.
     */
    function summaryLine(cv, matched) {
        const text = plain(cv && cv.summary);
        if (!text) return { state: 'none' };
        const sentences = text.split(/(?<=\.)\s+(?=[A-Z₹\d])/);
        const first = sentences[0] || '';
        const rest = sentences.slice(1).join(' ');
        // Only the words a recruiter reads as the work (standards, processes, forms, reports high in the domain's list),
        // as the JD writes them, and only ones a work line already proves.
        const proven = matched.words.filter(w => w.state === 'found' && w.summaryOk && w.lines > 0)
            .sort((a, b) => (WEIGHT[b.need] || 1) - (WEIGHT[a.need] || 1) || a.line - b.line);
        const add = [];
        proven.forEach(w => {
            const say = w.jdText;
            if (add.length < 3 && !findKeyword(w.word, rest) && !findKeyword(w.word, first) && !add.some(a => a.toLowerCase() === say.toLowerCase())) add.push(say);
        });
        if (add.length < 2) return { state: 'same' };
        const list = add.length === 1 ? add[0] : add.slice(0, -1).join(', ') + ' and ' + add[add.length - 1];
        const colon = first.indexOf(':');
        let line;
        if (colon > 0) {
            const before = first.slice(0, colon).trim();
            const after = first.slice(colon + 1).trim().replace(/\.$/, '');
            // The student's own counts first, then the JD's words.
            line = /^\d/.test(after) ? `${before}: ${after}, including ${list}.` : `${before}: ${list}; ${after}.`;
            if (line.length > SUMMARY_MAX) line = `${before}: ${list}.`;
        } else if (/^(?:Cleared CA Final|CA Final)/.test(first)) {
            line = `${first.replace(/\.$/, '')}, with work in ${list}.`;
        } else {
            line = `${opener(cv)}: ${list}. ${first}`;
        }
        return { state: 'new', line, old: first, words: add, rest, summary: rest ? `${line} ${rest}` : line };
    }

    /** The tailored copy: the student's CV with the accepted changes. The CV passed in is never changed. */
    function tailoredCopy(cv, plan, accepted) {
        const out = clone(cv);
        const ok = accepted || {};
        (plan.moves || []).forEach(mv => {
            if (ok.moves === false) return;
            const m = /^([ep])(\d+)$/.exec(mv.block);
            if (!m) return;
            const list = m[1] === 'e' ? out.experience : out.projects;
            const block = list && list[Number(m[2])];
            if (!block || !Array.isArray(block.bullets)) return;
            const before = block.bullets.slice();
            if (mv.order.length !== before.length) return;
            block.bullets = mv.order.map(i => before[i]);
        });
        (plan.adds || []).forEach(add => {
            if (!(ok.adds && ok.adds[add.id]) || add.at < 0) return;
            const m = /^([ep])(\d+)$/.exec(add.block);
            if (!m) return;
            const list = m[1] === 'e' ? out.experience : out.projects;
            const block = list && list[Number(m[2])];
            const raw = block && block.bullets && cv && (m[1] === 'e' ? cv.experience : cv.projects)[Number(m[2])].bullets[add.index];
            if (!block || typeof raw !== 'string') return;
            const at = block.bullets.indexOf(raw);
            if (at < 0) return;
            if (typeof add.insert !== 'string') return;
            block.bullets[at] = raw.slice(0, add.at) + add.insert + raw.slice(add.at + (add.del || 0));
        });
        // The summary changes only when the student tapped "Use this summary".
        if (plan.summary && plan.summary.state === 'new' && ok.summary === true) {
            out.summary = '<p>' + escapeHtml(plan.summary.summary) + '</p>';
        }
        return out;
    }

    // ---------- Gaps ----------

    function rowHref(data, key) {
        const row = data.rows && data.rows[key];
        if (!row) return null;
        return `${data.course_url}&session=${row.day + 1}&resource=${encodeURIComponent(row.title).replace(/%20/g, '+')}`;
    }

    const HINT = /^(?:say|name|also|write|put|list)\b/i;

    /**
     * The booklet for a word: new law -> Amendments for Interviews; else the word's home domain's booklet when it names
     * the word, unless the JD's own booklet names it at least as often; else the booklet that names it most (5+ times).
     */
    function pickBooklet(w, books, domainId, c, row) {
        const hits = key => ((books || []).find(b => b.key === key) || { hits: 0 }).hits;
        const live = key => key && row(key);
        if (w.newLaw && hits('amendments') && live('amendments')) return 'amendments';
        const homeKey = c.byId[w.home] && c.byId[w.home].booklet;
        const jdKey = c.byId[domainId] && c.byId[domainId].booklet;
        // The JD domain's own booklet when the word is high in that domain's list (rank 10 or better) and the booklet
        // names it; else when it names it at least as often as the home domain's booklet.
        const own = c.byId[domainId] && c.byId[domainId].keywords.find(k => k.term === w.term);
        if (jdKey && own && own.rank <= 10 && hits(jdKey) >= 2 && live(jdKey)) return jdKey;
        if (jdKey && hits(jdKey) >= 2 && hits(jdKey) >= hits(homeKey) && live(jdKey)) return jdKey;
        if (homeKey && hits(homeKey) >= 2 && live(homeKey)) return homeKey;
        const best = (books || []).filter(b => b.hits >= 5 && b.key !== 'amendments' && live(b.key))[0];
        return best ? best.key : null;
    }

    /**
     * What the JD asks that the CV has no work on: missing words, most needed first, each with what proves it (a Job
     * Simulations level that does that work, a project of the word's own domain, a certification) and the booklet that
     * covers it. Only rows in the course are named (`isLive(title, day)`); with nothing, the card says so. No "nearest"
     * pointer: a level is named only when it does the work.
     */
    function gaps(matched, domainId, data, isLive) {
        const c = compile(data);
        const live = typeof isLive === 'function' ? isLive : () => true;
        const copy = data.copy;
        const row = key => (data.rows && data.rows[key] && live(data.rows[key].title, data.rows[key].day)) ? data.rows[key] : null;
        const fill = (text, map) => String(text).replace(/\{(\w+)\}/g, (_, k) => (map[k] === undefined ? '' : map[k]));
        const order = { must: 0, asked: 1, nice: 2 };
        const at = (key, extra) => Object.assign({ title: data.rows[key].title, day: data.rows[key].day, href: rowHref(data, key) }, extra);
        return matched.words.filter(w => w.state === 'missing')
            .sort((a, b) => order[a.need] - order[b.need] || a.rank - b.rank)
            .map(w => {
                const pr = w.proof || { levels: [], projects: [], certs: [], books: [] };
                const tool = w.kind === 'tool';
                const prove = [];
                const talk = [];
                // The level of the JD's domain first, then of the word's home domain, then any that does the work.
                const lvIdx = pr.levels.slice().sort((a, b) => rankLevel(a) - rankLevel(b))[0];
                function rankLevel(i) { const l = data.levels[i]; return l.domain === domainId ? 0 : l.domain === w.home ? 1 : 2; }
                if (!tool && row('simulations') && pr.levels.length) {
                    const lv = data.levels[lvIdx];
                    const d = c.byId[lv.domain];
                    prove.push(at('simulations', { key: `level:${lv.domain}-${lv.level}`, text: fill(copy.gap_level, { domain: d.name, level: lv.level, title: lv.title }) }));
                }
                if (!tool && row('proof') && pr.projects.length) {
                    const pj = data.projects[pr.projects[0]];
                    prove.push(at('proof', { key: `project:${pj.title}`, text: fill(copy.gap_project, { title: pj.title, time: pj.time }) }));
                }
                if (row('proof') && pr.certs.length && prove.length < 2) {
                    const x = data.certs[pr.certs[0]];
                    prove.push(at('proof', { key: `cert:${x.name}`, text: fill(copy.gap_cert, { name: x.name, provider: x.provider, verdict: x.verdict }) }));
                }
                if (tool && w.excel && row('excel')) prove.unshift(at('excel', { key: 'excel', text: copy.gap_excel }));
                const book = tool ? null : pickBooklet(w, pr.books, domainId, c, row);
                if (book) talk.push(at(book, { key: book, text: book === 'amendments' ? copy.gap_amend : fill(copy.gap_booklet, { term: w.term }) }));
                const m = String(w.meaning || '').trim();
                const meaning = !m || [w.jdText, w.term].some(t => t.toLowerCase() === m.toLowerCase()) ? ''
                    : /^also:\s*/i.test(m) ? (w.jdText.toLowerCase() === w.term.toLowerCase() && m.replace(/^also:\s*/i, '').toLowerCase() !== w.jdText.toLowerCase()
                        ? fill(copy.meaning_also, { m: m.replace(/^also:\s*/i, '') }) : '')
                    : HINT.test(m) ? (familyOf(w.jdText) && /^name\b/i.test(m) ? '' : fill(copy.meaning_cv, { m })) : m;
                // "No simulation covers this" only when no level does this work, not when the level's row is not live yet.
                return { id: w.id, term: w.term, word: w.jdText, need: w.need, kind: w.kind, meaning, tool,
                    covered: pr.levels.length > 0 || pr.projects.length > 0, prove: prove.slice(0, 2), talk: talk.slice(0, 1) };
            });
    }

    /**
     * Gap cards, grouped so one pointer is never repeated: words proved by the same level share one card ("These 3
     * are covered by one level"); words with no level but the same booklet share one card; the rest stand alone.
     */
    function groupGaps(items, data) {
        const copy = data.copy;
        const groups = [];
        const byKey = new Map();
        items.forEach(g => {
            const key = g.prove[0] ? g.prove[0].key : g.talk[0] ? g.talk[0].key : null;
            if (!key) { groups.push({ items: [g] }); return; }
            if (!byKey.has(key)) { const grp = { key, items: [] }; byKey.set(key, grp); groups.push(grp); }
            byKey.get(key).items.push(g);
        });
        return groups.map(grp => {
            if (grp.items.length < 2) return { single: grp.items[0] };
            const first = grp.items[0];
            const byLevel = Boolean(first.prove[0]);
            const terms = grp.items.map(g => g.term);
            const list = terms.length === 2 ? terms.join(' and ') : terms.slice(0, -1).join(', ') + ' and ' + terms[terms.length - 1];
            const pointer = byLevel ? first.prove[0] : Object.assign({}, first.talk[0], first.talk[0].key === 'amendments' ? {} : { text: String(copy.gap_booklet_many).replace('{terms}', list) });
            const kind = byLevel ? String(first.prove[0].key).split(':')[0] : 'book';
            const titleKey = kind === 'level' ? 'gaps_group_level' : kind === 'excel' ? 'gaps_group_test' : kind === 'cert' ? 'gaps_group_cert' : kind === 'project' ? 'gaps_group_project' : 'gaps_group_book';
            // Members whose booklet differs from the first word's keep their own "Know it for the interview" line.
            const otherTalk = byLevel && first.talk[0] ? grp.items.filter(g => g.talk[0] && g.talk[0].key !== first.talk[0].key).map(g => g.talk[0])
                .filter((t, i, arr) => arr.findIndex(x => x.key === t.key) === i) : (byLevel ? grp.items.filter(g => g.talk[0]).map(g => g.talk[0]).filter((t, i, arr) => arr.findIndex(x => x.key === t.key) === i) : []);
            return {
                group: true,
                title: String(copy[titleKey]).replace('{n}', grp.items.length),
                items: grp.items,
                pointer,
                // The booklet line names every word of the group the same booklet covers.
                talk: byLevel && first.talk[0] ? (() => {
                    const same = grp.items.filter(g => g.talk[0] && g.talk[0].key === first.talk[0].key).map(g => g.term);
                    if (same.length < 2 || first.talk[0].key === 'amendments') return first.talk;
                    const words = same.length === 2 ? same.join(' and ') : same.slice(0, -1).join(', ') + ' and ' + same[same.length - 1];
                    return [Object.assign({}, first.talk[0], { text: String(copy.gap_booklet_many).replace('{terms}', words) })];
                })().concat(first.talk[0] ? otherTalk : []) : otherTalk
            };
        });
    }

    // ---------- Plain words ----------

    /** The JD line by line: the words in it with their meaning, common phrases in plain words, what they may ask. */
    function plainWords(jdRead, data, ai) {
        const c = compile(data);
        const byLine = {};
        jdRead.words.forEach(w => { (byLine[w.line] = byLine[w.line] || []).push(w); });
        const aiLines = {};
        (ai && Array.isArray(ai.lines) ? ai.lines : []).forEach(l => { if (Number.isInteger(l.n)) aiLines[l.n] = l; });
        return jdRead.lines.map((line, i) => {
            // Only a real meaning (2.10's CV-writing hints and aliases are not shown here).
            const words = (byLine[i] || []).map(w => ({ term: w.jdText,
                meaning: w.gloss && w.gloss.toLowerCase() !== w.jdText.toLowerCase() && w.gloss.toLowerCase() !== w.term.toLowerCase() ? w.gloss : '' }));
            const phrases = c.phraseRx.filter(p => p.rx.test(line)).map(p => ({ plain: p.plain, ask: p.ask }));
            const boiler = Boolean(c.cueRx.boiler && c.cueRx.boiler.test(line)) && !words.length;
            const a = aiLines[i + 1];
            // The AI may judge a line already plain to a CA: then only its question shows.
            const say = a ? (a.plain || null) : (phrases[0] && phrases[0].plain) || null;
            // A line that only names work gets a question from its first search word that is work, not a tool.
            const work = (byLine[i] || []).find(w => w.kind !== 'tool');
            const ask = (a && a.ask) || (phrases.find(p => p.ask) || {}).ask
                || (!a && work && data.copy.gap_ask_default ? String(data.copy.gap_ask_default).replace('{word}', /^[A-Z][a-z]/.test(work.term) ? work.term.charAt(0).toLowerCase() + work.term.slice(1) : work.term) : null);
            const quiet = !say && !ask && !words.some(w => w.meaning) || boiler || isHeading(line);
            return { n: i + 1, line, words, say, ask, quiet: Boolean(quiet) };
        });
    }

    // ---------- The whole run ----------

    function run(input, data, opts) {
        const o = opts || {};
        const jdRead = readJd(input.jd, data, o.domain);
        const cvRead = input.cvText !== undefined ? readPastedCv(input.cvText) : readCv(input.cv);
        const matched = match(jdRead, cvRead, data);
        // A text with no search word and no domain is not a JD (a cover letter, a mail): nothing to show.
        if (!jdRead.words.length && !jdRead.domain) return { notJd: true, jd: jdRead };
        const plan = { moves: cvRead.pasted ? [] : moves(cvRead, matched), adds: additions(matched),
            summary: cvRead.pasted ? { state: 'pasted' } : summaryLine(input.cv, matched) };
        return {
            jd: jdRead, cv: cvRead, matched, plan,
            gaps: gaps(matched, jdRead.domain, data, o.isLive),
            screen: screening(jdRead.lines, data),
            pay: payLines(jdRead.lines, data),
            payClauses: payClauses(jdRead.lines, data),
            plain: plainWords(jdRead, data, o.ai)
        };
    }

    // No section, rule or form number from the model (the law was renumbered); no markup.
    const SECTION_NO = /\b(?:section|sec\.|s\.|u\/s|rule|clause|form)\s*\d|\b\d{1,3}[A-Z]{0,3}\(\d+[a-z]?\)|\b\d{2,3}\([a-z]+\)/i;
    function okText(value, max) {
        return typeof value === 'string' && value.trim() && !/[<>]/.test(value) && !SECTION_NO.test(value) && !/^none$/i.test(value.trim()) ? value.trim().slice(0, max) : null;
    }

    /** A "plain" line that mostly repeats the JD line's own words explains nothing: only its question is kept. */
    function restates(plain, line) {
        if (!plain) return false;
        const words = x => new Set(String(x || '').toLowerCase().match(/[a-z]{4,}/g) || []);
        const a = words(plain), b = words(line);
        if (!a.size) return false;
        let same = 0;
        a.forEach(x => { if (b.has(x)) same++; });
        return same / a.size >= 0.6;
    }

    /** Keeps only AI output that is about this JD: line numbers in range, skill words that are in the JD's text. */
    function cleanAi(ai, jdRead) {
        if (!ai || typeof ai !== 'object') return null;
        const n = jdRead.lines.length;
        const text = jdRead.lines.join('\n').toLowerCase();
        const lines = (Array.isArray(ai.lines) ? ai.lines : []).filter(l => l && Number.isInteger(l.n) && l.n >= 1 && l.n <= n)
            .map(l => ({ n: l.n, plain: restates(okText(l.plain, 240), jdRead.lines[l.n - 1]) ? null : okText(l.plain, 240), ask: okText(l.ask, 200) }));
        const known = jdRead.words.map(w => w.jdText.toLowerCase());
        const overlaps = term => known.some(k => k.length >= 2 && (term.includes(k) || k.includes(term)));
        const skills = (Array.isArray(ai.skills) ? ai.skills : []).filter(s => s && typeof s.term === 'string' && s.term.length >= 2 && s.term.length <= 40
            && text.includes(s.term.toLowerCase()) && !overlaps(s.term.toLowerCase()) && !/,/.test(s.term)
            && !/\b(?:tools?|software|formats?|skills?|systems?)$/i.test(s.term.trim())
            && !/\b(?:background|articleship|experience|qualified|qualification|fresher|pass-?outs?|degree|years?)\b/i.test(s.term)).slice(0, 12)
            .map(s => ({ term: s.term, need: s.need === 'nice' ? 'nice' : 'must' }));
        return { lines, skills };
    }

    /** AI-read skills the dictionary does not know: found on the CV by their plain text, else missing (never 'close'). */
    function matchExtra(skills, cvRead) {
        const all = cvRead.all.toLowerCase();
        return (skills || []).map(s => ({ term: s.term, need: s.need, state: all.includes(s.term.toLowerCase()) ? 'found' : 'missing', extra: true }));
    }

    const ROLE_WORD = /\b(?:associate|analyst|executive|consultant|accountant|auditor|trainee|officer|specialist|controller|manager|senior|assistant|lead|head|partner|article|intern)\b/i;

    /** A name for the copy: no "Hiring:" opener, no trailing bracket, no cut word, no open bracket, no dangling "for". */
    function shortTitle(value, max) {
        const limit = max || 40;
        let t = String(value || '').replace(/\s+/g, ' ').trim();
        t = t.replace(/#\w+/g, ' ').replace(/\s+/g, ' ').trim();
        t = t.replace(/^(?:(?:urgent(?:ly)?\s*)?(?:requirement\s+(?:of|for)|required|hiring|we(?:'re| are) hiring|now hiring|looking\s+for(?:\s+an?)?|wanted|opening|openings|vacancy|job title|position|role)\s*(?:for|:|-|–)?\s*)+/i, '').trim();
        t = t.replace(/\s*\/\s*$/, '');
        t = t.replace(/[!]+$/, '').trim();
        t = t.replace(/\s*[([][^)\]]*[)\]]?\s*$/, '').trim();
        t = t.replace(/\s+[-–|]\s+/g, ', ');
        if (t.length > limit) {
            const parts = t.split(', ');
            let keep = parts[0];
            for (const part of parts.slice(1)) { if ((keep + ', ' + part).length <= limit) keep += ', ' + part; else break; }
            t = keep;
        }
        if (t.length > limit) t = t.slice(0, limit).replace(/\s+\S*$/, '');
        t = t.replace(/[(\[][^)\]]*$/, '').replace(/[\s,;:.\-–]+$/, '');
        for (let i = 0; i < 3; i++) t = t.replace(/\s+(?:for|at|in|and|of|with|to|the|a|an|&)$/i, '').replace(/[\s,;:.\-–]+$/, '');
        return t;
    }

    /** The copy's name: the company, else the role from the JD's title when it names one, else the JD's domain. */
    function copyName(company, role, copy, domainName) {
        const c = shortTitle(company);
        let r = shortTitle(role);
        // "CA", "Qualified CA", "CA Fresher", "CA Fresher Hiring 2026" or "Chartered Accountants" name the reader, not a role.
        const bare = r.replace(/\b(?:qualified|newly|fresh(?:er)?s?|CAs?|chartered\s+accountants?|hiring|\d{4}|for|a|an|the|of|in|at|and|&)\b/gi, '').replace(/[\s,().-]+/g, '');
        if (r && (!ROLE_WORD.test(r) || !bare || /^CA\b/i.test(r) && !/\b(?:associate|analyst|executive|consultant|accountant|auditor|trainee|officer|assistant|manager)\b/i.test(r.replace(/chartered accountants?/i, ''))))
            r = domainName || '';
        if (!r && domainName) r = domainName;
        if (c) return String(copy.copy_name_default).replace('{company}', c);
        if (r) return String(copy.copy_name_role).replace('{role}', r);
        return 'JD copy';
    }

    const api = {
        DATA_URL, WORKER_URL, STORE_TOOL, RECENT_LIMIT, JD_MIN, JD_MAX,
        decode, plain, escapeHtml, compile, findKeyword, jdLines, lineNeeds, readJd, attemptsOf, screening, payLines,
        readCv, readPastedCv, match, moves, insertAt, insertion, applyInsertion, sayAs, additions, opener, summaryLine, tailoredCopy,
        rowHref, gaps, groupGaps, plainWords, run, cleanAi, matchExtra, copyName, shortTitle, negated, payClauses, familyOf, familyNumbers, pickBooklet,
        familyHit, lakhWords
    };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherJdMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
