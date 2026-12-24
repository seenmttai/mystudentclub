/**
 * MSC CA Fresher Program: LinkedIn Profile Optimiser, /msc-ca-fresher-program/linkedin-profile-optimiser/.
 *
 * The student fills a few facts (or pulls them from the CV Builder's saved fresher CV), picks the domain, and gets:
 * three headlines, an About of five short paragraphs, the articleship and industrial-training entries rewritten from
 * the CV's own lines, and the domain's 15 skills (those already on the CV ticked). Under it, 12 profile checks whose
 * ticks save through the progress engine.
 *
 * Every output is built from the student's own text and the programme's data (the JSON beside the page): nothing is
 * invented. unsupported() lists any number or name in an output that is not in the student's text or the data; the
 * tests run it over every output, and the optional wording polish (off until its Worker route is live) is thrown away
 * when its text fails it. The checks work with no AI at all.
 *
 * Browser: window.MSCFresherLinkedin (start() is called by the page). Node (tests): require(this file).
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherLinkedin = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const TOOL = 'linkedin-profile-optimiser';
    const DATA_URL = '/msc-ca-fresher-program/linkedin-profile-optimiser/linkedin-profile-optimiser.json';
    const HEADLINE_MAX = 220;
    const ABOUT_MAX = 2000;
    const SHOWN_ON_PHONE = 50;
    // Status and domain must both end within this many characters of a headline.
    const HEAD_FRONT = 50;
    const MONTHS = { jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June', jul: 'July',
        aug: 'August', sep: 'September', sept: 'September', oct: 'October', nov: 'November', dec: 'December' };

    // ---------- text ----------
    const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", rsquo: '’', lsquo: '‘', ndash: '–', mdash: '—' };
    function plain(value) {
        if (value === undefined || value === null) return '';
        return String(value)
            .replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(p|li|div)>/gi, '\n')
            .replace(/<[^>]*>/g, '')
            .replace(/&(#?\w+);/g, (m, e) => (ENTITIES[e] !== undefined ? ENTITIES[e] : m))
            .replace(/[ \t ]+/g, ' ')
            .replace(/ *\n */g, '\n')
            .trim();
    }
    function oneLine(value) { return plain(value).replace(/\s*\n\s*/g, ' ').trim(); }

    /** A pasted block → work lines: one per line or bullet, markers and trailing full stops gone, first letter up. */
    function splitLines(value) {
        return plain(value)
            .split(/\n|\s[•▪●◦]\s|^[•▪●◦]\s/)
            .flatMap(splitSentences)
            .map(cleanLine)
            .filter(line => line.length >= 3);
    }
    /** A paragraph pasted from a phone: split at a full stop or semicolon that is followed by a done-verb ("… Ind AS. Prepared …"). */
    function splitSentences(piece) {
        const out = [];
        const text = String(piece || '');
        const re = /[.;]\s+(?=[A-Z][a-z]+\b)/g;
        let start = 0;
        let m;
        while ((m = re.exec(text))) {
            const next = text.slice(m.index + m[0].length);
            if (startsWithDoneVerb(next)) { out.push(text.slice(start, m.index)); start = m.index + m[0].length; }
        }
        out.push(text.slice(start));
        return out;
    }
    function cleanLine(line) {
        let s = String(line || '').replace(/^\s*(?:[•▪●◦*\-–—>]|\d{1,2}[.)])\s*/, '').replace(/\s+/g, ' ').trim();
        s = s.replace(/[.;,\s]+$/, '');
        if (/^[a-z]/.test(s)) s = s.charAt(0).toUpperCase() + s.slice(1);
        return s;
    }
    const WEAK = /^(?:responsible for|worked on|involved in|assisted (?:in|with)|helped(?: in| with)?|handled various|exposure to|part of|did|was part of|got exposure)\b/i;
    function isWeak(line) { return WEAK.test(String(line || '').trim()); }

    function lowerFirst(s) {
        // "Tested …" → "tested …"; "GST returns …", "SAP …" and "Ind AS …" keep their capitals.
        return /^[A-Z][a-z]/.test(s) && !/^(?:Ind|Schedule|Companies|Oracle|Tally|Excel|Power|Bloomberg)\b/.test(s)
            ? s.charAt(0).toLowerCase() + s.slice(1) : s;
    }
    const IRREGULAR = new Set(['led', 'built', 'ran', 'wrote', 'drew', 'made', 'took', 'set', 'sent', 'met', 'found', 'kept',
        'held', 'got', 'did', 'read', 'put', 'cut', 'brought', 'taught', 'won', 'began', 'chose', 'gave', 'saw', 'spoke',
        'drafted', 'shadowed']);
    // -ed words that head an audit noun ("Limited review", "Fixed asset verification"): adjectives, not things you did.
    const ED_ADJECTIVES = new Set(['limited', 'fixed', 'related', 'deferred', 'consolidated', 'detailed', 'accrued', 'estimated',
        'advanced', 'listed', 'unlisted', 'restated', 'qualified', 'automated', 'combined', 'unaudited', 'secured', 'unsecured',
        'diversified', 'integrated', 'certified', 'specified', 'registered', 'chartered']);
    const PASSIVE_PARTICIPLES = new Set(['selected', 'deputed', 'assigned', 'nominated', 'appointed', 'posted', 'promoted',
        'awarded', 'recognised', 'recognized', 'appreciated', 'entrusted', 'given', 'chosen', 'involved', 'engaged', 'exposed']);
    function startsWithDoneVerb(line) {
        const words = String(line || '').trim().split(/\s+/);
        const w = words[0] || '';
        const lw = w.toLowerCase().replace(/[^a-z]/g, '');
        if (!/^[A-Z]?[a-z]+$/.test(w) || ED_ADJECTIVES.has(lw) || PASSIVE_PARTICIPLES.has(lw)) return false;
        // "Audited financial statements of …" is a noun phrase; "Audited 9 companies" is something you did.
        if (/^(?:audited|reviewed)$/.test(lw) && /^(?:financial|accounts|statements|results)$/i.test(words[1] || '')) return false;
        return IRREGULAR.has(lw) || (/ed$/.test(lw) && lw.length >= 4);
    }
    /** A work line as a first-person sentence: "Tested 60 invoices" → "I tested 60 invoices." */
    function firstPerson(line) {
        const s = cleanLine(line);
        if (!s) return '';
        const body = startsWithDoneVerb(s) ? 'I ' + lowerFirst(s) : s;
        return /[.!?]$/.test(body) ? body : body + '.';
    }
    function sittingLong(sitting) {
        const m = /^([A-Za-z]{3,9})\.?\s+(\d{4})$/.exec(String(sitting || '').trim());
        if (!m) return String(sitting || '').trim();
        return (MONTHS[m[1].toLowerCase().slice(0, m[1].toLowerCase() === 'sept' ? 4 : 3)] || m[1]) + ' ' + m[2];
    }
    function fill(template, values) {
        return String(template || '').replace(/\{(\w+)\}/g, (m, k) => (values[k] === undefined || values[k] === null ? '' : String(values[k])))
            .replace(/\.\.(?=\s|$)/g, '.');
    }

    // ---------- keywords ----------
    const regexCache = new WeakMap();
    function patterns(item) {
        if (regexCache.has(item)) return regexCache.get(item);
        const list = (item.m || []).map(m => { try { return new RegExp(m.source, m.flags || ''); } catch (_) { return null; } }).filter(Boolean);
        regexCache.set(item, list);
        return list;
    }
    function mentions(item, text) { return patterns(item).some(re => re.test(text)); }
    /** Keyword items (skills or vocab) that the text shows, in rank order. */
    function shown(items, text) { return (items || []).filter(item => mentions(item, text)); }

    function domainOf(data, id) {
        const list = (data && data.domains) || [];
        return list.find(d => d.id === id) || list[0] || null;
    }

    // ---------- facts ----------
    function emptyFacts() {
        return { domain: '', status: '', sitting: '', rank: '', firstAttempt: false, firm: '', years: '', city: '', mail: '',
            role: '', dates: '', headline: '', about: '', entry: '', it: '', itCompany: '', you: '', bridge: '', bridgeList: '', work: '', source: 'form' };
    }
    /** Normalise a facts object (from the form, the store or a test): strings trimmed, an unknown status left empty. */
    function normaliseFacts(raw) {
        const f = Object.assign(emptyFacts(), raw || {});
        Object.keys(f).forEach(k => { if (typeof f[k] === 'string') f[k] = f[k].replace(/\r/g, ''); });
        ['domain', 'sitting', 'rank', 'firm', 'years', 'city', 'mail', 'role', 'dates', 'itCompany', 'you', 'bridge'].forEach(k => { f[k] = oneLine(f[k]); });
        f.you = f.you.slice(0, 160);
        // Status is never assumed: empty until the student (or a CV line that says so) gives it.
        if (!['cleared', 'awaited', 'member'].includes(f.status)) f.status = '';
        let sit = f.sitting;
        const sm = /^([A-Za-z]{3})[A-Za-z]*\.?[\s,\-–—']+?'?(\d{2}|\d{4})$/.exec(sit);
        const smRev = !sm && /^(\d{4})[\s,\-–—]+([A-Za-z]{3})[A-Za-z]*\.?$/.exec(sit);
        const smNum = !sm && !smRev && /^(0?[1-9]|1[0-2])[\/\-](\d{4})$/.exec(sit);
        const numMon = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        if (sm) f.sitting = sm[1].charAt(0).toUpperCase() + sm[1].slice(1, 3).toLowerCase() + ' ' + (sm[2].length === 2 ? '20' + sm[2] : sm[2]);
        else if (smRev) f.sitting = smRev[2].charAt(0).toUpperCase() + smRev[2].slice(1, 3).toLowerCase() + ' ' + smRev[1];
        else if (smNum) f.sitting = numMon[Number(smNum[1])] + ' ' + smNum[2];
        if (f.work !== 'same' && f.work !== 'other') f.work = '';
        f.rank = f.rank.replace(/^AIR\s*/i, '');
        if (!/^\d{1,3}$/.test(f.rank)) f.rank = '';
        f.firstAttempt = f.firstAttempt === true || f.firstAttempt === 'true' || f.firstAttempt === 'on';
        if (!/^\d{1,2}$/.test(f.years)) f.years = '';
        return f;
    }

    /** "May 2026" → a month number for comparing sittings; null when it does not read as a sitting. */
    function sittingKey(sitting) {
        const m = /^([A-Za-z]{3})\w*\.?\s+(\d{4})$/.exec(String(sitting || '').trim());
        if (!m) return null;
        const i = Object.keys(MONTHS).indexOf(m[1].toLowerCase());
        return i < 0 ? null : Number(m[2]) * 12 + Math.min(i, 11);
    }
    /**
     * Is this sitting's result out? Yes if ICAI has declared it (data.resultsDeclared) or it is older than every declared
     * sitting on the list. Any other sitting (the one this batch wrote, a future one, or one that does not read) is not.
     */
    function resultOut(data, sitting) {
        const k = sittingKey(sitting);
        const list = ((data && data.resultsDeclared) || []).map(r => sittingKey(r.sitting)).filter(x => x !== null);
        if (k === null || !list.length) return false;
        return list.includes(k) || k < Math.min.apply(null, list);
    }
    /**
     * The status the tool may print. "Cleared" or "Member" for a sitting whose result is not out becomes "result awaited"
     * (notOut true). An empty sitting with "Result awaited" takes the batch's sitting. Returns { status, sitting, notOut }.
     */
    function effectiveStatus(data, f) {
        let status = f.status;
        let sitting = f.sitting;
        let notOut = false;
        if (!status && sitting && !resultOut(data, sitting)) status = 'awaited';
        if ((status === 'cleared' || status === 'member') && sitting && !resultOut(data, sitting)) { status = 'awaited'; notOut = true; }
        if (status === 'awaited' && !sitting) sitting = (data && data.defaultSitting) || '';
        return { status, sitting, notOut };
    }

    /** Several "Mon YYYY – Mon YYYY" spans → one span from the earliest start to the latest end. */
    function spanOf(spans) {
        const key = (mon, y) => Number(y) * 12 + Math.max(0, Object.keys(MONTHS).indexOf(String(mon || '').toLowerCase().slice(0, 3)));
        let lo = null;
        let hi = null;
        spans.forEach(span => {
            const m = String(span).match(/([A-Za-z]{3,9})\.?\s*(\d{4})\s*[–—-]\s*(?:([A-Za-z]{3,9})\.?\s*(\d{4})|(Present|Now|Date))/i);
            if (!m) return;
            const a = { k: key(m[1], m[2]), t: m[1].slice(0, 3) + ' ' + m[2] };
            const b = m[5] ? { k: Infinity, t: m[5] } : { k: key(m[3], m[4]), t: m[3].slice(0, 3) + ' ' + m[4] };
            if (!lo || a.k < lo.k) lo = a;
            if (!hi || b.k > hi.k) hi = b;
        });
        return lo && hi ? lo.t + ' – ' + hi.t : spans[0];
    }
    function yearsFromDates(dates) {
        const m = String(dates || '').match(/([A-Za-z]{3,9})?\.?\s*(\d{4})\s*[–—-]\s*([A-Za-z]{3,9})?\.?\s*(\d{4})/);
        if (!m) return '';
        const mon = s => { const i = Object.keys(MONTHS).indexOf(String(s || '').toLowerCase().slice(0, 3)); return i < 0 ? 0 : Math.min(i, 11); };
        const months = (Number(m[4]) - Number(m[2])) * 12 + (mon(m[3]) - mon(m[1])) + 1;
        // Articleship runs two years or three (the old scheme); a span in between is read to the nearer of the two.
        if (months >= 18 && months <= 30) return '2';
        if (months > 30 && months <= 42) return '3';
        return '';
    }

    /**
     * Facts from the CV Builder's saved CV (cvData: personal, education, experience, projects …). Picks the articleship
     * block (several blocks of one firm are joined), the industrial-training block, the CA Final row and the mail.
     */
    function factsFromCv(cv, domainId) {
        const f = emptyFacts();
        if (!cv || typeof cv !== 'object') return null;
        const p = cv.personal || {};
        f.source = 'cv';
        f.domain = domainId || '';
        f.mail = oneLine(p.email);
        const nameParts = oneLine(p.name).split(/\s+/).filter(Boolean);
        if (nameParts.length >= 2) { f.firstName = nameParts[0]; f.lastName = nameParts[nameParts.length - 1]; }
        else if (nameParts.length === 1) { f.firstName = nameParts[0]; }
        const exp = Array.isArray(cv.experience) ? cv.experience : [];
        const label = e => [e.role, e.company, e.category, e.intro].map(oneLine).join(' ');
        const isIt = e => /industrial/i.test(label(e));
        // An articleship block names the article role; "GST Executive, after articleship" is a job, not the articleship.
        const ART_ROLE = /\barticl(?:e|ed)\s+(?:assistant|clerk|trainee)\b|\barticleship\s+(?:trainee|assistant)\b/i;
        const isArt = e => ART_ROLE.test(oneLine(e.role)) || (!oneLine(e.role) ? false : /^articleship\b/i.test(oneLine(e.role)));
        const companyOf = e => oneLine(e.company).split('|')[0].trim();
        // Blocks with no role of their own (one per client) belong to the block above them.
        const owner = [];
        exp.forEach((e, i) => { owner[i] = !oneLine(e.role) && i > 0 ? owner[i - 1] : i; });
        let artIdx = exp.map((e, i) => i).filter(i => isArt(exp[owner[i]]) && !isIt(exp[owner[i]]));
        if (!artIdx.length) {
            const firstJob = exp.findIndex(e => !isIt(e) && !/\b(?:after articleship|executive|associate|analyst|consultant|manager|officer)\b/i.test(oneLine(e.role)));
            artIdx = firstJob < 0 ? [] : exp.map((e, i) => i).filter(i => owner[i] === firstJob);
        }
        const artBlocks = artIdx.map(i => exp[i]);
        const firstFirm = artBlocks.length ? companyOf(artBlocks.find(b => companyOf(b)) || artBlocks[0]) : '';
        const itBlock = exp.find(isIt);
        if (artBlocks.length) {
            const a = artBlocks.find(b => oneLine(b.role)) || artBlocks[0];
            f.firm = firstFirm;
            f.role = oneLine(a.role).split(',')[0].trim();
            const spans = artBlocks.map(b => oneLine(b.dates)).filter(Boolean);
            f.dates = spans.length > 1 ? spanOf(spans) : (spans[0] || '');
            f.years = yearsFromDates(f.dates);
            const cityPart = oneLine(a.company).split('|')[1];
            f.city = cityPart ? cityPart.trim() : oneLine(p.location);
            f.entry = artBlocks.flatMap(b => (b.bullets || []).map(plain)).filter(Boolean).join('\n');
        } else {
            f.city = oneLine(p.location);
        }
        if (itBlock) {
            f.itCompany = companyOf(itBlock);
            f.it = (itBlock.bullets || []).map(plain).filter(Boolean).join('\n');
        }
        const edu = Array.isArray(cv.education) ? cv.education : [];
        // Every CA Final row is read. Group rows decide together: cleared only when Group I and Group II are both there and
        // both say so; any group that reads written-not-declared makes the status awaited; one group alone, a failed or
        // unclear group: the status stays empty and the student picks it.
        const finals = edu.filter(e => /\bCA Final\b|^Final\b/i.test(oneLine(e.degree)));
        const AWAITED = /await|pending|\bdue\b|appear|expected|result (?:in|on|by)\b|written|writing|declared in/i;
        const FAILED = /not (?:cleared|passed)|\bfail|\bnot qualified\b|\bunsuccessful\b/i;
        const groupOf = e => {
            const txt = oneLine(e.degree) + ' ' + oneLine(e.remarks) + ' ' + oneLine(e.marks);
            if (/\bboth\s+groups?\b/i.test(txt)) return 0;
            const g = /\b(?:group|grp|gr)[\s.\-–—:]*(I{1,2}|1|2|one|two|first|second)\b|\b(first|second|1st|2nd)\s+group\b|\bG([12])\b/i.exec(txt);
            if (g) {
                const tok = (g[1] || g[2] || g[3] || '').toLowerCase();
                return /^(?:i|1|one|first|1st)$/.test(tok) ? 1 : 2;
            }
            if (/\b(?:group|grp|gr\.)\b/i.test(txt)) return -1;
            return 0;
        };
        // Marks out of 300 are one group's, even on a row that does not say which group.
        const oneGroupMarks = e => /\/\s*300\b|out of 300\b/i.test(oneLine(e.marks) + ' ' + oneLine(e.remarks));
        const sittingOf = e => { const m = oneLine(e.year).match(/[A-Za-z]{3,9}\.?\s*\d{4}/); return m ? m[0].replace(/^([A-Za-z]{3})[A-Za-z]*\.?\s*/, '$1 ') : ''; };
        const rowSaid = e => [e.marks, e.remarks, e.year].map(oneLine).join(' ');
        // Marks below half the total are not a pass, whatever else the row says.
        const lowMarks = e => { const m = /(\d+(?:\.\d+)?)\s*\/\s*(\d{3})/.exec(oneLine(e.marks)); const pc = /(\d+(?:\.\d+)?)\s*%/.exec(oneLine(e.marks));
            return (m && Number(m[1]) / Number(m[2]) < 0.5) || (!m && pc && Number(pc[1]) < 50); };
        const rowCleared = e => !FAILED.test(rowSaid(e)) && !lowMarks(e) && (/\b(?:passed|cleared|qualified)\b/i.test(rowSaid(e)) ||
            /\d+\s*\/\s*\d{3}|\d+(?:\.\d+)?\s*%/.test(oneLine(e.marks)));
        if (finals.length) {
            const said = finals.map(rowSaid).join(' ');
            const groups = finals.map(groupOf);
            const awaitedRow = finals.find(e => AWAITED.test(rowSaid(e)));
            const later = rows => rows.map(sittingOf).filter(Boolean).sort((x, y) => (sittingKey(y) || 0) - (sittingKey(x) || 0))[0] || '';
            if (awaitedRow) {
                f.status = 'awaited';
                f.sitting = sittingOf(awaitedRow);
            } else if (groups.every(g => g === 0)) {
                // Whole-Final row(s): prefer cleared rows over failed attempts when multiple rows are listed.
                const clearedRows = finals.filter(e => rowCleared(e) && !oneGroupMarks(e));
                if (clearedRows.length) {
                    f.status = 'cleared';
                    f.sitting = later(clearedRows) || sittingOf(clearedRows[0]);
                } else {
                    f.sitting = later(finals) || sittingOf(finals[0]);
                }
            } else {
                const g1 = finals.find((e, i) => groups[i] === 1);
                const g2 = finals.find((e, i) => groups[i] === 2);
                if (g1 && g2 && rowCleared(g1) && rowCleared(g2)) { f.status = 'cleared'; f.sitting = later([g1, g2]); }
                else f.sitting = later(finals);
            }
            if (/first attempt/i.test(said) && f.status === 'cleared') f.firstAttempt = true;
            const air = said.match(/\bAIR\s*(\d{1,3})\b/i);
            if (air && f.status === 'cleared') f.rank = air[1];
        }
        f.headline = oneLine(p.tagline);
        f.about = plain(cv.summary);
        // Projects and certificates the CV lists: bullets and titles (never "title: description" dates/metadata).
        const stripTail = s => oneLine(s).replace(/\s*\|\s*[^|]+$/, '').trim();
        f.bridgeList = [].concat(
            (cv.projects || []).flatMap(x => (x && x.bullets || []).map(plain).map(stripTail)),
            (cv.projects || []).map(x => stripTail(plain(x && x.title))),
            (cv.certifications || []).map(x => stripTail(plain(x && (x.name || x))))
        ).filter(Boolean).join('\n');
        f.extra = [].concat(
            (cv.projects || []).flatMap(x => [x.title, x.description].concat(x.bullets || []).map(plain)),
            (cv.certifications || []).map(x => plain(x && (x.name || x))),
            (cv.achievements || []).map(plain),
            [plain(cv.skills)]
        ).filter(Boolean).join('\n');
        return f;
    }

    /** The student's own words about their work (no firm or company names): what a skill must be read from. */
    function workText(f) {
        return [f.headline, f.about, f.entry, f.it, f.you, f.bridge, f.bridgeList, f.extra || ''].filter(Boolean).join('\n');
    }
    /** Everything the student wrote, as one text: the only source facts may come from. */
    function sourceText(f) {
        return [f.headline, f.about, f.entry, f.it, f.itCompany, f.you, f.bridge, f.bridgeList, f.firm, f.role, f.dates, f.city, f.mail, f.sitting, f.rank ? 'AIR ' + f.rank : '',
            f.firstAttempt ? 'first attempt' : '', f.years ? f.years + ' years' : '', f.extra || ''].filter(Boolean).join('\n');
    }

    // ---------- scoring and proof ----------
    const COUNT_NOUNS = 'clients|companies|entities|audits|branches|plants|returns|notices|assessments|entries|vouchers|invoices|' +
        'ledgers|reconciliations|models|reports|deals|transactions|funds|accounts|units|locations|subsidiaries|leases|cases|filings|' +
        'appeals|controls|processes|proposals|mandates|cost centres|business units|areas|queries|observations|exceptions|gaps|' +
        'red flags|leads|GSTINs|employees|statements|schemes|portfolios|loans|borrowers|vendors|stores|counts|sites|outlets|' +
        'test scripts|defects|users|dashboards|SKUs|valuation models|company models|firms|individuals|assessees|banks|NBFCs|' +
        'trusts|societies|co-operatives|partnerships|LLPs|hospitals|schools|hotels|factories|warehouses|customers|suppliers|' +
        'debtors|creditors|items|samples|tax audits';
    const PROOF = new RegExp('\\b(\\d[\\d,]*\\+?)\\s+((?:[A-Za-z&\'’-]+\\s+){0,2}?)(' + COUNT_NOUNS + ')\\b', 'i');
    function proofIn(line) { return proofsIn(line)[0] || ''; }
    /** Every count in a line ("80 invoices for 11 companies" → both). */
    function proofsIn(line) {
        const out = [];
        const re = new RegExp(PROOF.source, 'gi');
        let m;
        while ((m = re.exec(String(line || '')))) { const p = proofOf(m); if (p) out.push(p); }
        return out;
    }
    // A number before a span of time ("3 years of", "2 months of") is not a count of anything.
    const TIME_WORD = /^(?:years?|months?|weeks?|days?|quarters?|hours?)$/i;
    /** The count exactly as the line says it: "7 private clients", "30 loan proposals"; '' for a span of time. */
    function proofOf(m) {
        const words = (m[2] || '').trim().split(/\s+/).filter(Boolean);
        if (words.some(w => TIME_WORD.test(w))) return '';
        return (m[1] + ' ' + (words.length ? words.join(' ') + ' ' : '') + m[3]).replace(/\s+/g, ' ');
    }
    // The counts a recruiter weighs most come first: whom you worked for, then what you produced, then the rest.
    // Within a tier the bigger number wins.
    const PROOF_TIERS = [
        ['clients', 'companies', 'entities', 'audits', 'funds', 'borrowers', 'subsidiaries', 'deals', 'mandates'],
        ['proposals', 'branches', 'plants', 'returns', 'models', 'reports', 'assessments', 'notices', 'appeals', 'filings',
            'business units', 'cost centres', 'processes', 'controls', 'GSTINs', 'portfolios', 'loans', 'schemes', 'leases']
    ];
    function proofTier(p) {
        const i = PROOF_TIERS.findIndex(tier => tier.some(n => new RegExp(n + '$', 'i').test(p)));
        return i < 0 ? PROOF_TIERS.length : i;
    }
    /** The one count for a headline: from the given lines, the most telling noun, then the bigger number. */
    function bestProof(lines) {
        const found = lines.flatMap(proofsIn).map(p => ({ p, tier: proofTier(p), n: Number(p.split(' ')[0].replace(/[^\d]/g, '')) || 0 }));
        found.sort((a, b) => a.tier - b.tier || b.n - a.n);
        return found.length ? found[0].p : '';
    }
    /** Does the line carry a count (a digit that is not a year or the number in a law's, standard's or form's name)? */
    function countDigits(line) {
        return (String(line).replace(/\b(?:19|20)\d\d\b/g, '').replace(/\bu\/s\s*\d+\w*/gi, '')
            .replace(/\b(?:AS|SA|CARO|GSTR|Section|section|Rule|rule|Form|form|Schedule)[\s-]*\d+[A-Z]*\b/g, '').match(/\d[\d,.]*/g) || []).length;
    }
    function score(line, dom) {
        // Counts and amounts, not years or the numbers in a law's or standard's name (CARO 2020, Ind AS 116, GSTR-9).
        const digits = countDigits(line);
        const words = dom ? shown(dom.vocab, line).length : 0;
        return digits * 3 + words * 2 + (startsWithDoneVerb(line) ? 1 : 0) - (isWeak(line) ? 4 : 0) + (proofIn(line) ? 2 : 0);
    }
    function ranked(lines, dom) {
        return lines.map((line, i) => ({ line, i, s: score(line, dom) }))
            .sort((a, b) => b.s - a.s || a.i - b.i).map(x => x.line);
    }

    // ---------- outputs ----------
    function statusOf(data, f) {
        return (data.status || []).find(s => s.id === f.status) || { line: '', about: '' };
    }
    /** The status part alone ("Cleared CA Final (May 2026)"): a rank and first attempt go after the domain, not here. */
    function statusLine(data, f) {
        return fill(statusOf(data, f).line, { sitting: f.sitting || data.defaultSitting });
    }
    /** "AIR 17, First attempt": only after a declared result, and only what the student gave. */
    function extrasPart(f) {
        if (f.status === 'awaited') return '';
        return [f.rank ? 'AIR ' + f.rank : '', f.firstAttempt ? 'First attempt' : ''].filter(Boolean).join(', ');
    }
    /** "Mehta Vyas & Associates, Chartered Accountants" → "Mehta Vyas & Associates": the short form people search. */
    function shortFirm(firm) {
        return oneLine(firm).replace(/,?\s*(?:Chartered Accountants|CAs)\.?$/i, '').trim();
    }
    function joinParts(parts) { return parts.filter(Boolean).join(' | '); }
    /** Drop optional parts (from the end, never the first two) until the headline fits. */
    function fit(parts, keep) {
        const p = parts.filter(Boolean);
        while (joinParts(p).length > HEADLINE_MAX && p.length > keep) p.splice(p.length - 1, 1);
        return joinParts(p);
    }
    // Skills that say nothing on their own in a headline.
    const PLAIN_TOOLS = /^MS (?:Excel|Office)$|^PowerPoint$|^Advanced Excel$/i;
    /** Up to three different skills, none repeating a word stem of one already picked ("GST reconciliation" after "Reconciliations"). */
    function distinctSkills(names, head) {
        const stems = t => t.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3).map(w => w.slice(0, 6));
        const used = new Set();
        const h = head.toLowerCase();
        return names.filter(n => !PLAIN_TOOLS.test(n) && !h.includes(n.toLowerCase()) && !n.toLowerCase().includes(h))
            .filter(n => { const st = stems(n); if (st.some(x => used.has(x))) return false; st.forEach(x => used.add(x)); return true; })
            .slice(0, 3);
    }

    /**
     * The count for the headline and the line it came from. When the articleship was in another domain and there is
     * industrial training with its company, the training's lines lead (itFirst).
     */
    /**
     * Is this line about the domain? It contains one of the domain's own words (data `stems`, e.g. audit for Statutory
     * Audit, gst for GST/GSTR, financial statement for Financial Reporting) at the start of a word, or the domain's own
     * skill. Only such a clause may give the count that sits beside the domain in a headline.
     */
    function domainLine(dom, line) {
        const low = ' ' + String(line || '').toLowerCase().replace(/[^a-z0-9&'\- ]/g, ' ');
        if ((dom.stems || []).some(st => low.includes(' ' + st.toLowerCase()))) return true;
        // The domain's own skill (its first) also counts; the rest of its top skills are shared with other domains (TDS …).
        return (dom.skills || []).slice(0, 1).some(x => mentions(x, line));
    }
    /** A line's clauses ("Filed GST returns for 60 clients; audited 9 companies"): each is judged on its own. */
    function clauses(line) {
        return String(line || '').split(/;\s*|,\s+then\s+|\s+then\s+|,\s+and\s+|\s+and\s+(?=[a-z]+ed\b)/).map(c => c.trim()).filter(Boolean);
    }
    /** Counts from the clauses of these lines that are about the domain. */
    function domainCounts(dom, lines) {
        return lines.flatMap(l => clauses(l).filter(c => domainLine(dom, c)));
    }
    /**
     * The headline's count and the line it came from. In-domain: the best count among lines about the domain (bracket
     * beside the domain), each clause judged on its own; when none has one, the best other count goes beside the
     * articleship firm instead (onFirm). With articleship in another domain and
     * training with its company named, the training's lines lead (itFirst).
     */
    function pickProof(f, dom) {
        const lines = splitLines(f.entry);
        const itLines = splitLines(f.it);
        const artIn = f.work === 'same';
        const itFirst = !artIn && itLines.length > 0 && !!f.itCompany;
        const pool = ranked(itFirst ? itLines : lines, dom);
        // Counts come from the work lines only, never from a pasted About or CV summary, whose sentences mix work.
        let proof = (artIn || itFirst) ? bestProof(domainCounts(dom, pool)) : '';
        let onFirm = false;
        if (!proof && !itFirst) { proof = bestProof(pool); onFirm = !!proof; }
        const line = pool.find(l => proofsIn(l).includes(proof)) || '';
        return { proof, line, itFirst, artIn, onFirm };
    }
    /** The first two parts: status then domain, or domain first when the status would push the domain past 50 characters. */
    function leadParts(S, D) { return (S + ' | ' + D).length <= HEAD_FRONT ? [S, D] : [D, S]; }

    /**
     * Three headlines: [{ text, label, pick, guess }]. Each ≤ 220 characters; the first is the pick. The status and the
     * whole domain name both sit in the first 50 characters (a long "result awaited" status goes second). When the
     * student's text shows no skill, the skills headline uses the domain's top skills and says so (guess: true).
     */
    function headlines(data, f, dom) {
        const O = data.out || {};
        const { proof, itFirst, artIn, onFirm } = pickProof(f, dom);
        let skillNames = distinctSkills(literalSkills(shown(dom.vocab, workText(f)).map(s => s.s), workText(f)), dom.head);
        const guess = !skillNames.length;
        if (guess) skillNames = distinctSkills(dom.skills.map(s => s.s), dom.head);
        const S = statusLine(data, f);
        const X = extrasPart(f);
        const firm = shortFirm(f.firm);
        // Work outside the target domain is never written as if it were in it.
        const onDomain = artIn || itFirst;
        const D = onDomain ? dom.head : 'Moving to ' + dom.head;
        const [P1, P2] = leadParts(S, D);
        // The count goes in brackets beside the domain when the domain is second; as its own part when the domain leads.
        const withProof = onDomain && proof && !onFirm;
        const head = D === P2 && withProof ? [P1, D + ' (' + proof + ')'] : [P1, P2].concat(withProof ? [proof] : []);
        const F = itFirst ? 'Industrial training at ' + f.itCompany
            : (firm ? 'Articleship at ' + firm + ((!onDomain || onFirm) && proof ? ' (' + proof + ')' : '') : '');
        const F0 = itFirst ? F : (firm ? 'Articleship at ' + firm : '');
        const C = f.city;
        const T = (dom.titles || [])[0] || '';
        return [
            { label: 'Search words first', text: fit(head.concat([X, F, C]), 2), pick: true },
            { label: guess ? (O.skills_guess || 'Skills first') : 'Skills first', text: fit([P1, P2, X, skillNames.join(', '), F0, C], 2), guess },
            { label: 'Role first', text: fit([P1, P2, X, F0, T ? 'Open to ' + T + ' roles' + (C ? ' in ' + C : '') : C], 2) }
        ].map(h => Object.assign({ pick: false, guess: false }, h));
    }

    /**
     * Skill names as the student's text says them. A skill is printed only when its words are in the text; a two-part
     * name ("PE / hedge funds", "TDS / TCS", "Assessments, appeals") is cut to the part the text shows, and left out when
     * the text shows neither part on its own.
     */
    function literalSkills(names, src) {
        const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const has = t => new RegExp('(?:^|[^A-Za-z])' + esc(t.trim().replace(/s$/i, '')) + 's?(?![A-Za-z])', 'i').test(src);
        const out = [];
        names.forEach(n => {
            const parts = n.split(/\s*\/\s*|,\s*/).filter(Boolean);
            if (parts.length < 2) { if (has(n)) out.push(n); return; }
            const seen = parts.filter(has);
            if (seen.length === parts.length) out.push(n.replace(/,\s*/g, '/'));
            else if (seen.length === 1) out.push(seen[0].trim());
        });
        return out;
    }
    /** "Working papers" → "working papers"; names and acronyms keep their capitals. */
    function skillWord(name) { return lowerFirst(name).replace(/,\s*/g, '/'); }
    function andList(items) {
        return items.length <= 1 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
    }
    /**
     * A work line as an About sentence, from its own words: "Tested 60 invoices" → "I tested 60 invoices."; "Forensic audit:
     * traced fund flows …" → "In forensic audit, I traced fund flows …"; a noun-led line with a count ("GST returns for 40
     * clients a month") → "I worked on GST returns for 40 clients a month."; anything else (or a weak line) → ''.
     */
    function workSentence(line) {
        const l = cleanLine(line);
        if (!l || isWeak(l)) return '';
        // "Independently handled …", "Also filed …": the adverb stays, the verb after it decides.
        const adv = /^([A-Z][a-z]+ly|Also)\s+(.+)$/.exec(l);
        if (adv) return startsWithDoneVerb(adv[2]) ? 'I ' + adv[1].toLowerCase() + ' ' + lowerFirst(adv[2]).replace(/[.]?$/, '.') : '';
        if (startsWithDoneVerb(l)) return firstPerson(l);
        const c = /^([^:;]{3,40}):\s+(.+)$/.exec(l);
        if (c && startsWithDoneVerb(c[2])) return 'In ' + lowerFirst(c[1]) + ', I ' + lowerFirst(c[2]).replace(/[.]?$/, '.');
        if (proofsIn(l).length && startsWithNoun(l)) {
            const the = /^(?:\S+\s+){0,2}\S+\s+of\b/i.test(l) && !/^the\b/i.test(l) ? 'the ' : '';
            return 'I worked on ' + the + lowerFirst(l).replace(/[.]?$/, '.');
        }
        return '';
    }
    /** A present-tense verb from the table at the start ("Lead the audit"), not a noun ("Audit of 3 companies"). */
    function presentTense(line) {
        const words = String(line || '').trim().split(/\s+/);
        const w = (words[0] || '').toLowerCase();
        return BASE_PAST.has(w) && !/^(?:of|for)$/i.test(words[1] || '') ? BASE_PAST.get(w) : '';
    }
    /** Does the line open with a noun phrase (the only lines the "I worked on …" frame may take)? */
    function startsWithNoun(line) {
        const l = String(line || '').trim();
        if (!/^[A-Za-z]/.test(l) || presentTense(l) || /^[A-Z][a-z]+ly\b|^Also\b/.test(l)) return false;
        if (/^(?:member|team|part|one|some|all|i|we|my|our|responsible|involved|worked|experience|exposure|knowledge|understanding|hands-on|familiar|proficient|good|strong|basic|working|was|were|is|am|being|having|assisted|helped)\b/i.test(l)) return false;
        return true;
    }
    /**
     * One line from a project or course: the typed one, else the CV's item that shows most of the domain's words.
     * "Built a DCF of …" → "Outside articleship, I built a DCF of …"; a course or certificate name → "I finished <name>."
     */
    function bridgeSentence(f, dom) {
        const typed = cleanLine(f.bridge).replace(/\s*\|\s*[^|]+$/, '').trim();
        const list = splitLines(f.bridgeList).map(l => cleanLine(l).replace(/\s*\|\s*[^|]+$/, '').trim()).filter(Boolean);
        const pick = typed || (list.map(l => ({ l, n: shown(dom.vocab, l).length, v: startsWithDoneVerb(l) ? 1 : 0 }))
            .sort((a, b) => (b.n - a.n) || (b.v - a.v))[0] || {}).l || '';
        if (!pick) return '';
        if (startsWithDoneVerb(pick)) return 'Outside articleship, ' + firstPerson(pick);
        if (/\b(?:course|certificate|certification|diploma|programme|program|cfa|frm|acca|cpa|nism)\b/i.test(pick)) {
            return 'I finished ' + pick.replace(/[.]?$/, '.');
        }
        if (/^[A-Z0-9]/.test(pick) && !/^(?:member|team|part)\b/i.test(pick)) return 'One project of mine: ' + pick.replace(/[.]?$/, '.');
        return '';
    }
    /** Is the mail usable as written? */
    function goodMail(mail) { return /^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(String(mail || '').trim()); }

    /**
     * The About: four or five short paragraphs. 1 status and articleship; 2 the line behind the headline's count and the
     * next strongest, as sentences; 3 industrial training or the next line (joined to 2 when either is short); the
     * student's own line, if given; the skills as a sentence; the ask and the mail. `thin` when no work sentence could
     * be made.
     */
    function about(data, f, dom) {
        const A = data.about || {};
        const s = statusOf(data, f);
        const extra = f.status === 'awaited' ? '' :
            (f.firstAttempt ? ', in the first attempt' : '') + (f.rank ? ', with AIR ' + f.rank : '');
        const paras = [];
        let p1 = fill(s.about, { sitting_long: sittingLong(f.sitting || data.defaultSitting), extra });
        if (f.firm) {
            const key = (f.years ? 'years_line' : 'no_years_line') + (f.work === 'same' ? '' : '_plain');
            p1 += ' ' + fill(A[key], { years: f.years, domain_about: dom.about, firm: shortFirm(f.firm) });
        }
        paras.push(p1);
        const { line: proofLine, itFirst } = pickProof(f, dom);
        const artLines = ranked(splitLines(f.entry), dom);
        // The line behind the headline's count always comes first, then the strongest others that make a sentence.
        const order = (!itFirst && proofLine ? [proofLine] : []).concat(artLines.filter(l => l !== proofLine));
        const art = order.map(workSentence).filter(Boolean);
        const p2 = art.slice(0, 2).join(' ');
        const it = ranked(splitLines(f.it), dom).map(workSentence).filter(Boolean);
        let p3 = '';
        if (it.length) {
            const line = it[0].replace(/^I /, '');
            p3 = f.itCompany ? fill(A.it_line, { company: f.itCompany, line }) : fill(A.it_line_plain, { line });
        } else if (art.length >= 3) {
            p3 = art[2];
        }
        let work = p2 && p3 && (p2.length < 90 || p3.length < 90) ? [p2 + ' ' + p3] : [p2, p3].filter(Boolean);
        const tail = [];
        if (f.you) tail.push(/[.!?]$/.test(f.you) ? f.you : f.you + '.');
        const bridge = bridgeSentence(f, dom);
        if (bridge) tail.push(bridge);
        // Skills as a sentence: none that another picked one already contains ("M&A" inside "M&A tax").
        const picked = [];
        literalSkills(shown(dom.vocab, workText(f)).map(x => x.s), workText(f)).filter(n => !PLAIN_TOOLS.test(n)).forEach(n => {
            const low = n.toLowerCase();
            if (picked.length >= 4 || picked.some(q => q.toLowerCase().includes(low) || low.includes(q.toLowerCase()))) return;
            picked.push(n);
        });
        if (picked.length >= 2) tail.push(fill(A.skills_line, { skills: andList(picked.map(skillWord)) }));
        // Short paragraphs: when the whole About would be under four, the two work sentences stand apart.
        if (1 + work.length + tail.length + 1 < 4 && work.length === 1 && art.length >= 2 && !p3) work = art.slice(0, 2);
        work.concat(tail).forEach(p => paras.push(p));
        const title = (dom.titles || [])[0] || '';
        const aboutWords = dom.about.toLowerCase().split(/[^a-z&]+/).filter(w => w.length > 2 && w !== 'and');
        const titleNamesDomain = title.toLowerCase().split(/[^a-z&]+/).some(w => w.length > 2 && aboutWords.includes(w));
        paras.push(fill(titleNamesDomain ? A.ask_line_short : A.ask_line, {
            title, domain_about: dom.about, city: f.city ? ' in ' + f.city : '', mail: goodMail(f.mail) ? f.mail : A.mail_blank
        }));
        let text = paras.join('\n\n');
        while (text.length > ABOUT_MAX && paras.length > 3) { paras.splice(paras.length - 2, 1); text = paras.join('\n\n'); }
        paras.thin = !art.length && !it.length;
        paras.bridgeless = f.work === 'other' && !it.length && !bridge;
        return paras;
    }

    // A weak opener turned into a done-verb only from this fixed table (gerund or noun → past tense). A verb not in the
    // table gets no rewrite, so the tool never writes "Leaded" or "Finded".
    const VERB_TABLE = [
        ['prepared', ['preparing', 'preparation', 'prepare']], ['filed', ['filing', 'file']], ['vouched', ['vouching', 'vouch']],
        ['verified', ['verifying', 'verification', 'verify']], ['reconciled', ['reconciling', 'reconciliation', 'reconciliations', 'reconcile']],
        ['reviewed', ['reviewing', 'review', 'reviews']], ['tested', ['testing', 'test']], ['drafted', ['drafting', 'draft']],
        ['computed', ['computing', 'computation', 'computations', 'compute']], ['analysed', ['analysing', 'analyzing', 'analysis', 'analyse']],
        ['finalised', ['finalising', 'finalizing', 'finalisation', 'finalization', 'finalise']], ['audited', ['auditing', 'audit', 'audits']],
        ['handled', ['handling']], ['checked', ['checking', 'check', 'checks']], ['led', ['leading']], ['dealt', ['dealing']],
        ['undertook', ['undertaking']], ['paid', ['paying']], ['found', ['finding']], ['kept', ['keeping']], ['held', ['holding']],
        ['drew', ['drawing']], ['gave', ['giving']], ['oversaw', ['overseeing']], ['documented', ['documenting', 'documentation']],
        ['calculated', ['calculating', 'calculation', 'calculations']], ['maintained', ['maintaining', 'maintenance']],
        ['conducted', ['conducting']], ['coordinated', ['coordinating', 'coordination']], ['scrutinised', ['scrutinising', 'scrutiny']]
    ];
    const VERB_PAST = new Map();
    VERB_TABLE.forEach(([past, forms]) => forms.forEach(form => VERB_PAST.set(form, past)));
    // Base forms a CV line sometimes starts with ("Lead the audit"): each with its past form, for the "Start with …" hint.
    const BASE_PAST = new Map([['prepare', 'Prepared'], ['file', 'Filed'], ['vouch', 'Vouched'], ['verify', 'Verified'],
        ['reconcile', 'Reconciled'], ['review', 'Reviewed'], ['test', 'Tested'], ['draft', 'Drafted'], ['compute', 'Computed'],
        ['analyse', 'Analysed'], ['analyze', 'Analysed'], ['finalise', 'Finalised'], ['audit', 'Audited'], ['check', 'Checked'],
        ['lead', 'Led'], ['manage', 'Managed'], ['handle', 'Handled'], ['conduct', 'Conducted'], ['coordinate', 'Coordinated'],
        ['maintain', 'Maintained'], ['calculate', 'Calculated'], ['document', 'Documented'], ['assist', 'Assisted'],
        ['support', 'Supported'], ['perform', 'Performed'], ['build', 'Built'], ['make', 'Made'], ['oversee', 'Oversaw']]);
    const WEAK_OPENER = /^(responsible for|worked on|involved in|handled various|exposure to|was part of|part of|got exposure to|assisted (?:in|with)|helped(?: in| with)?)\s+(.*)$/i;
    // Openers that say where you were, not what you did: never turned into a verb.
    const NO_REWRITE = /^(?:handled various|exposure to|was part of|part of|got exposure to|assisted (?:in|with)|helped(?: in| with)?)$/i;
    /**
     * "Responsible for vouching of expenses" → "Vouched expenses [how many, for whom]"; "Responsible for statutory audit of
     * 5 companies" → "Audited 5 companies (statutory audit)". The bracket only when the line has no number. '' when the
     * line cannot be rewritten from the table (the page then shows advice and Copy keeps the student's own line).
     */
    function rewriteWeak(line, fillText) {
        const m = WEAK_OPENER.exec(String(line || '').trim());
        if (!m || NO_REWRITE.test(m[1])) return '';
        const words = m[2].replace(/^(?:the|all)\s+/i, '').split(/\s+/).filter(Boolean);
        if (!words.length) return '';
        let verb = '';
        let tail = '';
        const first = words[0].toLowerCase();
        const ofAt = words.findIndex(w => /^of$/i.test(w));
        if (VERB_PAST.has(first) && /ing$/.test(first)) {
            verb = VERB_PAST.get(first);
            tail = words.slice(1).join(' ').replace(/^of\s+/i, '');
        } else if (ofAt > 0 && ofAt <= 2 && VERB_PAST.has(words[ofAt - 1].toLowerCase()) && !/ing$/.test(words[ofAt - 1].toLowerCase())) {
            // "statutory audit of X" → "Audited X (statutory audit)": the qualifier is kept, never dropped.
            verb = VERB_PAST.get(words[ofAt - 1].toLowerCase());
            tail = words.slice(ofAt + 1).join(' ') + (ofAt === 2 ? ' (' + words[0].toLowerCase() + ' ' + words[1].toLowerCase() + ')' : '');
        } else {
            return '';
        }
        tail = tail.trim();
        if (!tail) return '';
        const v = verb.charAt(0).toUpperCase() + verb.slice(1);
        return (v + ' ' + tail + (/\d/.test(line) ? '' : ' ' + fillText)).replace(/\s+/g, ' ').trim();
    }

    /** One LinkedIn Experience entry from a block of work lines. Weak lines carry a suggested rewrite from their own words. */
    function entry(data, dom, kind, f) {
        const E = data.entry || {};
        const O = data.out || {};
        let lines;
        let company;
        let title;
        if (kind === 'it') {
            lines = splitLines(f.it);
            if (!lines.length) return null;
            company = f.itCompany;
            title = E.it_title;
        } else {
            lines = splitLines(f.entry);
            if (!lines.length) return null;
            company = f.firm;
            // The CV's own title, so the card and the CV say the same thing.
            title = f.role && /artic/i.test(f.role) ? f.role : E.articleship_title;
        }
        const best = ranked(lines, dom).slice(0, 6);
        const text = best.join('\n');
        return {
            kind, title, company, type: E.type, dates: kind === 'it' ? '' : f.dates,
            // A weak line carries a rewrite (suggest, which Copy uses) or, when none is safe, advice only (Copy keeps the line).
            lines: best.map(line => {
                const weak = isWeak(line);
                const suggest = weak ? rewriteWeak(line, O.fill_count || '[how many, for whom]') : '';
                const past = !weak ? presentTense(line) : '';
                const advice = weak && !suggest ? (O.weak_generic || '')
                    : past ? fill(O.present_tense || 'Start with {past}, not {word}', { past, word: line.trim().split(/\s+/)[0] }) : '';
                return { text: line, weak: weak || !!past, suggest, advice };
            }),
            skills: shown(dom.vocab, text).map(x => x.s).slice(0, 3)
        };
    }
    function entries(data, f, dom) {
        return [entry(data, dom, 'articleship', f), entry(data, dom, 'it', f)].filter(Boolean);
    }

    /**
     * The domain's 15 skills: { s, on, own } (on = the student's text shows it; own = the domain's own skill, on when the
     * articleship was in this domain), and the three to put first.
     */
    function skills(f, dom) {
        const src = sourceText(f);
        const head = (dom.head + ' ' + dom.about).toLowerCase();
        const list = dom.skills.map(item => {
            const own = f.work === 'same' && head.includes(item.s.toLowerCase());
            return { s: item.s, on: own || mentions(item, src), own };
        });
        // Plain tools (MS Excel …) are pinned only when fewer than three other skills are green.
        const greens = list.filter(x => x.on);
        const strong = greens.filter(x => !PLAIN_TOOLS.test(x.s));
        const top = (strong.length >= 3 ? strong : greens).slice(0, 3).map(x => x.s);
        return { list, top };
    }

    /**
     * Everything for one set of facts. When the status is missing, or there is neither a firm nor a work line, only
     * `needs` is set and no outputs are drawn (a thin headline is never offered as finished).
     */
    function buildAll(data, rawFacts) {
        const f = normaliseFacts(rawFacts);
        const dom = domainOf(data, f.domain);
        const eff = effectiveStatus(data, f);
        f.status = eff.status;
        f.sitting = eff.sitting;
        const base = { facts: f, domain: dom, notOut: eff.notOut, headlines: [], about: [], entries: [], skills: skills(f, dom), needs: '' };
        if (!f.status) return Object.assign(base, { needs: 'status' });
        if ((f.status === 'cleared' || f.status === 'member') && !f.sitting) return Object.assign(base, { needs: 'sitting' });
        if (!f.firm && !splitLines(f.entry).length) return Object.assign(base, { needs: 'lines' });
        // Was the articleship in this domain? Asked, never assumed: no outputs until the student picks.
        if (!f.work) return Object.assign(base, { needs: 'work' });
        const ab = about(data, f, dom);
        return Object.assign(base, { headlines: headlines(data, f, dom), about: ab.slice(), entries: entries(data, f, dom),
            thin: !!ab.thin, bridgeless: !!ab.bridgeless,
            noCount: splitLines(f.entry).length > 0 && !splitLines(f.entry).concat(splitLines(f.it)).some(l => countDigits(l) > 0), noLines: !splitLines(f.entry).length, mailBad: !!f.mail && !goodMail(f.mail) });
    }

    // ---------- the fact guard ----------
    const STOP_CAPS = new Set(['I', 'A', 'An', 'The', 'In', 'At', 'On', 'My', 'Before', 'After', 'What', 'Write', 'Open', 'Search',
        'Skills', 'Role', 'Articleship', 'Moving', 'Cleared', 'CA', 'Final', 'Chartered', 'Accountant', 'ICAI', 'AIR', 'Industrial', 'Trainee',
        'Article', 'Assistant', 'Full-time', 'Title', 'Company', 'Dates', 'Description', 'LinkedIn', 'Nov', 'May', 'Jan', 'Sep',
        'November', 'January', 'September', 'June', 'July', 'December', 'Dec', 'Jun', 'Jul', 'Mar', 'March', 'Feb', 'February',
        'Apr', 'April', 'Aug', 'August', 'Oct', 'October', 'Member', 'Result', 'Before', 'Then', 'As', 'For', 'With', 'By', 'This',
        'That', 'Over', 'Across', 'From', 'Each', 'Every', 'Both', 'Also', 'Here', 'Now', 'Today', 'Currently', 'Most', 'Mail', 'Email', 'Outside', 'One']);
    /** Words and numbers an output may use without the student writing them: the data's own words for this domain. */
    function allowedWords(data, dom, src) {
        // Only the domain words the student's own text shows (their canonical names, e.g. "SAs" for "SA 315").
        const words = shown((dom.vocab || []).concat(dom.skills || []), src || '').map(v => v.s);
        const parts = [dom.head, dom.about, dom.name, dom.industry].concat(dom.titles || [], words, data.cities || [], [data.defaultSitting],
            // The tool's own sentence frames (status lines, About lines, entry labels).
            (data.status || []).flatMap(s => [s.line, s.about]), Object.values(data.about || {}),
            [(data.entry || {}).articleship_title, (data.entry || {}).it_title, (data.entry || {}).type]);
        return parts.join(' ');
    }
    function tokens(text) {
        const nums = (String(text).match(/\d[\d,]*(?:\.\d+)?/g) || []).map(n => n.replace(/,/g, ''));
        // A capital at the start of a sentence is grammar when the word is a done-verb; any other capitalised word is checked.
        const names = [];
        const re = /\b[A-Z][\w&'’.-]*[A-Za-z]|\b[A-Z]{2,}\b/g;
        let m;
        const t = String(text);
        while ((m = re.exec(t))) {
            const before = t.slice(0, m.index).replace(/[ \t("'‘“]+$/, '');
            const starts = !before || /[.!?•\n;]$/.test(before);
            // A sentence's first word is a name only if it does not read as a done-verb ("Tested", "Built").
            if (starts && !/^[A-Z]{2,}$/.test(m[0]) && startsWithDoneVerb(m[0])) continue;
            names.push(m[0]);
        }
        return { nums, names };
    }
    /**
     * What in `output` the student did not write: numbers not in their text, and capitalised names not in their text or
     * the data's words for this domain. Returns a list of the strings found; empty = clean.
     */
    function unsupported(output, f, data, dom) {
        const src = sourceText(normaliseFacts(f));
        const allowed = src + '\n' + allowedWords(data, dom, src);
        const srcNums = new Set(tokens(src).nums.concat(tokens(allowedWords(data, dom, src)).nums));
        const lowAllowed = allowed.toLowerCase();
        const out = tokens(output);
        const bad = [];
        out.nums.forEach(n => { if (!srcNums.has(n) && !bad.includes(n)) bad.push(n); });
        out.names.forEach(w => {
            const word = w.replace(/[.’']+$/, '');
            if (STOP_CAPS.has(word) || lowAllowed.includes(word.toLowerCase())) return;
            if (!bad.includes(word)) bad.push(word);
        });
        // Claims that only the student may make.
        const claims = [[/first attempt/i, /first attempt/i], [/\bAIR\b|\brank\b/i, /\bAIR\b|\brank\b/i],
            [/\b(?:led|managed|headed|supervised|oversaw)\b/i, /\b(?:led|lead|leading|managed|managing|headed|heading|supervised|supervising|oversaw|overseeing)\b/i]];
        claims.forEach(([inOut, inSrc]) => { if (inOut.test(output) && !inSrc.test(src)) bad.push(output.match(inOut)[0]); });
        // The status: "cleared" only for a declared result the student says they cleared; "Chartered Accountant" only for a member.
        const eff = effectiveStatus(data, normaliseFacts(f));
        if (/\bcleared CA Final\b/i.test(output) && !(eff.status === 'cleared' || eff.status === 'member')) bad.push('Cleared CA Final');
        if (/\bChartered Accountant\b/.test(output) && eff.status !== 'member') bad.push('Chartered Accountant');
        // "articleship in <domain>" only when the student said the articleship was in this domain.
        const nf = normaliseFacts(f);
        if (nf.work !== 'same' && new RegExp('articleship in ' + dom.about.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(output)) bad.push('articleship in ' + dom.about);
        return bad;
    }
    function outputText(result) {
        // A "keep only skills you have" headline is offered as a guess, so it is not held to the student's text.
        return [].concat(result.headlines.filter(h => !h.guess).map(h => h.text), result.about,
            result.entries.flatMap(e => [e.title, e.company, e.dates].concat(e.lines.map(l => l.text), e.lines.map(l => l.suggest || ''), e.skills)))
            .filter(Boolean).join('\n');
    }

    // ---------- the optional wording polish ----------
    /** What the page sends: the student's own text and the drafts built from it. */
    function polishRequest(result) {
        const art = result.entries.find(e => e.kind === 'articleship');
        return { facts: sourceText(result.facts), drafts: { headlines: result.headlines.map(h => h.text), about: result.about.slice(),
            entry: art ? art.lines.map(l => l.text) : [] } };
    }
    const numbersOf = list => (list.join(' ').match(/\d[\d,]*(?:\.\d+)?/g) || []).map(n => n.replace(/,/g, '')).sort();
    /**
     * Take from the reply only what passes the same guard as the tool's own output; keep the student's version of every
     * other part. Returns { result, kept } (kept = how many parts stayed as they were because the reply failed them).
     */
    function acceptPolish(data, result, reply) {
        const r = Object.assign({}, result);
        const f = result.facts;
        const dom = result.domain;
        const clean = text => unsupported(text, f, data, dom).length === 0;
        let kept = 0;
        const status = statusLine(data, f);
        // A job title in a headline says what you are. The polish may not coin one ("GST Executive" from a word here and
        // a word there): a part with a title word must be a part the tool itself wrote.
        const TITLE_WORD = /\b(?:Executive|Associate|Analyst|Consultant|Manager|Officer|Head|Lead|Senior|Intern|Trainee|Accountant)\b/;
        const ownParts = new Set(result.headlines.flatMap(h => h.text.split(' | ')));
        const titlesOk = t => t.split(' | ').every(part => !TITLE_WORD.test(part) || ownParts.has(part) || part === status);
        // The status and the domain stay the first two parts, in the tool's own order.
        const lead = result.headlines[0].text.split(' | ').slice(0, 2).map(p => p.replace(/\s*\(.*\)$/, ''));
        const leadOk = t => { const p = t.split(' | '); return p.length >= 2 && p[0].startsWith(lead[0]) && p[1].startsWith(lead[1]); };
        const hs = Array.isArray(reply && reply.headlines) ? reply.headlines : [];
        r.headlines = result.headlines.map((h, i) => {
            const t = typeof hs[i] === 'string' ? hs[i].trim() : '';
            if (t && t.length <= HEADLINE_MAX && clean(t) && titlesOk(t) && leadOk(t)) return Object.assign({}, h, { text: t });
            kept++;
            return h;
        });
        const ab = Array.isArray(reply && reply.about) ? reply.about.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()) : [];
        const lastSame = ab.length && ab[ab.length - 1] === result.about[result.about.length - 1];
        if (ab.length >= 3 && ab.length <= 6 && lastSame && ab.join('\n\n').length <= ABOUT_MAX && clean(ab.join('\n\n'))) r.about = ab;
        else kept++;
        const art = result.entries.find(e => e.kind === 'articleship');
        const en = Array.isArray(reply && reply.entry) ? reply.entry.filter(x => typeof x === 'string' && x.trim()).map(x => cleanLine(x)) : [];
        if (art && en.length && en.length <= 6 && clean(en.join('\n')) &&
            JSON.stringify(numbersOf(en)) === JSON.stringify(numbersOf(art.lines.map(l => l.text)))) {
            r.entries = result.entries.map(e => (e === art ? Object.assign({}, e, { lines: en.map(t => ({ text: t, weak: isWeak(t) })) }) : e));
        } else if (art) kept++;
        return { result: r, kept };
    }
    async function polish(data, result, fetchImpl, token) {
        const res = await fetchImpl(data.ai.url, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' },
            token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(polishRequest(result)) });
        if (!res || !res.ok) throw new Error('polish ' + (res ? res.status : 0));
        const reply = await res.json();
        if (!reply || reply.ok !== true) throw new Error('polish reply');
        return acceptPolish(data, result, reply);
    }

    // ---------- checks ----------
    function mergeTicks(localData, remoteData) {
        const local = (localData && localData.ticks) || {};
        const remote = (remoteData && remoteData.ticks) || {};
        const lAtAll = (localData && localData.at) || {};
        const rAtAll = (remoteData && remoteData.at) || {};
        const ids = new Set([].concat(Object.keys(local), Object.keys(remote), Object.keys(lAtAll), Object.keys(rAtAll)));
        const ticks = {};
        const at = {};
        ids.forEach(id => {
            const lAt = Number(lAtAll[id]) || 0;
            const rAt = Number(rAtAll[id]) || 0;
            const on = lAt || rAt ? (lAt >= rAt ? local[id] === true : remote[id] === true) : (local[id] === true || remote[id] === true);
            if (on) ticks[id] = true;
            if (lAt || rAt) at[id] = Math.max(lAt, rAt);
        });
        const lForm = (localData && localData.formAt) || 0;
        const rForm = (remoteData && remoteData.formAt) || 0;
        const form = lForm >= rForm ? (localData && localData.form) : (remoteData && remoteData.form);
        return Object.assign({}, remoteData, localData, { ticks, at, form: form || {}, formAt: Math.max(lForm, rForm) });
    }
    function setTick(state, id, on, now) {
        const s = Object.assign({ ticks: {}, at: {} }, state || {});
        s.ticks = Object.assign({}, s.ticks);
        s.at = Object.assign({}, s.at);
        if (on) s.ticks[id] = true; else delete s.ticks[id];
        s.at[id] = now || Date.now();
        return s;
    }
    function doneCount(state, checks) { return (checks || []).filter(c => state && state.ticks && state.ticks[c.id] === true).length; }
    /** A check's lines with this domain's words filled in. */
    function checkLines(check, dom, f, isLive) {
        const first = (f && f.firstName) || (dom.example && dom.example.first) || 'firstname';
        const last = (f && f.lastName) || (dom.example && dom.example.last) || 'lastname';
        const values = {
            titles: (dom.titles || []).join(', '), industry: dom.industry,
            example_slug: (first + '-' + last).toLowerCase().replace(/[^a-z-]/g, '')
        };
        // A line may name another row only once that row is in the course: { text, needs: { day, title }, else }.
        const live = typeof isLive === 'function' ? isLive : () => true;
        return (check.guide || []).map(line => (line && typeof line === 'object'
            ? (live(line.needs.title, line.needs.day) ? line.text : line.else) : line))
            .filter(Boolean).map(line => fill(line, values));
    }

    // ---------- DOM ----------
    function el(doc, tag, className, content) {
        const node = doc.createElement(tag);
        if (className) node.className = className;
        if (content !== undefined && content !== null) node.textContent = content;
        return node;
    }
    function copyText(value, doc) {
        const d = doc || root.document;
        const nav = d && d.defaultView ? d.defaultView.navigator : root.navigator;
        const fallback = () => {
            if (!d || !d.body) return false;
            const area = d.createElement('textarea');
            area.value = value;
            area.setAttribute('readonly', '');
            area.style.position = 'fixed';
            area.style.top = '-1000px';
            area.style.fontSize = '16px';
            d.body.appendChild(area);
            area.select();
            try { area.setSelectionRange(0, value.length); } catch (_) { /* not a text field */ }
            let ok = false;
            try { ok = d.execCommand('copy'); } catch (_) { ok = false; }
            d.body.removeChild(area);
            return ok;
        };
        if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
            return nav.clipboard.writeText(value).then(() => true, () => fallback());
        }
        return Promise.resolve(fallback());
    }
    function copyButton(doc, getText, O) {
        const b = el(doc, 'button', 'lo-copy', O.copy);
        b.type = 'button';
        b.addEventListener('click', () => {
            const value = getText();
            Promise.resolve(copyText(value, doc)).then(ok => {
                b.textContent = ok ? (/\[[^\]]+\]/.test(value) ? O.copied_fill : O.copied) : O.copy;
                b.classList.toggle('is-done', !!ok);
                setTimeout(() => { b.textContent = O.copy; b.classList.remove('is-done'); }, 3000);
            });
        });
        return b;
    }

    function field(doc, label, input, hint) {
        const wrap = el(doc, 'label', 'lo-field');
        wrap.appendChild(el(doc, 'span', 'lo-label', label));
        wrap.appendChild(input);
        if (hint) wrap.appendChild(el(doc, 'span', 'lo-hint', hint));
        return wrap;
    }
    function select(doc, name, options, value) {
        const s = doc.createElement('select');
        s.name = name;
        options.forEach(o => {
            const opt = doc.createElement('option');
            opt.value = o.value;
            opt.textContent = o.label;
            if (o.value === value) opt.selected = true;
            s.appendChild(opt);
        });
        return s;
    }
    function input(doc, name, value, type) {
        const i = doc.createElement(type === 'area' ? 'textarea' : 'input');
        i.name = name;
        if (type !== 'area') i.type = type || 'text';
        else i.rows = 4;
        if (type === 'checkbox') i.checked = !!value; else i.value = value || '';
        i.setAttribute('autocomplete', 'off');
        return i;
    }

    function readForm(form) {
        const get = n => { const x = form.elements[n]; return x ? (x.type === 'checkbox' ? x.checked : x.value) : ''; };
        return {
            domain: get('domain'), status: get('status'), sitting: get('sitting'), rank: get('rank'), firstAttempt: get('firstAttempt'),
            firm: get('firm'), work: get('work'), years: get('years'), city: get('city'), mail: get('mail'),
            headline: get('headline'), about: get('about'), entry: get('entry'), it: get('it'), itCompany: get('itCompany'), you: get('you'), bridge: get('bridge')
        };
    }

    function renderForm(doc, data, f, handlers) {
        const L = data.form;
        const H = data.hints || {};
        const form = el(doc, 'form', 'ap-card lo-form');
        form.noValidate = true;
        const row = el(doc, 'div', 'lo-row');
        row.appendChild(field(doc, L.domain, select(doc, 'domain', data.domains.map(d => ({ value: d.id, label: d.name })), f.domain)));
        form.appendChild(row);
        if (handlers.cv) {
            const b = el(doc, 'button', 'ap-btn is-secondary lo-cv', handlers.cvUsed ? L.from_cv_done : L.from_cv);
            b.type = 'button';
            b.addEventListener('click', handlers.cv);
            form.appendChild(b);
        }
        const grid = el(doc, 'div', 'lo-grid');
        // No status is assumed: the student picks it (or the CV says it).
        grid.appendChild(field(doc, L.status, select(doc, 'status', [{ value: '', label: L.pick_status }].concat(data.status.map(s => ({ value: s.id, label: s.label }))), f.status)));
        grid.appendChild(field(doc, L.sitting, input(doc, 'sitting', f.sitting), H.sitting));
        grid.appendChild(field(doc, L.firm, input(doc, 'firm', f.firm), H.firm));
        // Asked, never assumed: was the articleship in this domain?
        grid.appendChild(field(doc, L.work, select(doc, 'work', [{ value: '', label: L.pick_status }].concat(data.work.map(w => ({ value: w.id, label: w.label }))), f.work)));
        if (handlers.mailBad) grid.classList.add('lo-mail-bad');
        // The field the "needs" note asks for is marked, with the note as its hint.
        const NEED_FIELD = { status: 'status', sitting: 'sitting', work: 'work' };
        if (handlers.needs && NEED_FIELD[handlers.needs]) {
            const ctl = grid.querySelector('[name="' + NEED_FIELD[handlers.needs] + '"]');
            const wrap = ctl && ctl.closest('.lo-field');
            if (wrap) {
                wrap.classList.add('is-bad', 'lo-asked');
                let hint = wrap.querySelector('.lo-hint');
                if (!hint) { hint = el(doc, 'span', 'lo-hint'); wrap.appendChild(hint); }
                hint.textContent = { status: data.out.status_needed, sitting: data.out.sitting_needed, work: data.out.work_needed }[handlers.needs];
            }
        }
        grid.appendChild(field(doc, L.years, select(doc, 'years', [{ value: '', label: '–' }].concat(data.years.map(y => ({ value: y, label: y }))), f.years)));
        const cityOpts = [{ value: '', label: '–' }].concat(data.cities.map(c => ({ value: c, label: c })));
        if (f.city && !data.cities.includes(f.city)) cityOpts.push({ value: f.city, label: f.city });
        grid.appendChild(field(doc, L.city, select(doc, 'city', cityOpts, f.city)));
        grid.appendChild(field(doc, L.rank, input(doc, 'rank', f.rank, 'text'), H.rank));
        const mail = field(doc, L.mail, input(doc, 'mail', f.mail, 'email'), handlers.mailBad ? data.out.mail_bad : H.mail);
        if (handlers.mailBad) mail.classList.add('is-bad');
        grid.appendChild(mail);
        const tick = el(doc, 'label', 'lo-tick');
        tick.appendChild(input(doc, 'firstAttempt', f.firstAttempt, 'checkbox'));
        tick.appendChild(el(doc, 'span', '', L.first));
        grid.appendChild(tick);
        const bridge = field(doc, L.bridge, input(doc, 'bridge', f.bridge), H.bridge);
        bridge.classList.add('lo-wide');
        grid.appendChild(bridge);
        const you = field(doc, L.you, input(doc, 'you', f.you), H.you);
        you.classList.add('lo-wide');
        grid.appendChild(you);
        form.appendChild(grid);
        const paste = el(doc, 'details', 'lo-paste');
        if (f.entry || !handlers.cv) paste.open = true;
        paste.appendChild(el(doc, 'summary', '', L.paste));
        paste.appendChild(field(doc, L.entry, input(doc, 'entry', f.entry, 'area'), H.entry));
        paste.appendChild(field(doc, L.it_company, input(doc, 'itCompany', f.itCompany), H.it_company));
        paste.appendChild(field(doc, L.it, input(doc, 'it', f.it, 'area'), H.it));
        paste.appendChild(field(doc, L.headline, input(doc, 'headline', f.headline)));
        paste.appendChild(field(doc, L.about, input(doc, 'about', f.about, 'area')));
        form.appendChild(paste);
        const actions = el(doc, 'div', 'lo-actions');
        const go = el(doc, 'button', 'ap-btn lo-go', L.go);
        go.type = 'submit';
        actions.appendChild(go);
        const ex = el(doc, 'button', 'lo-link', L.example);
        ex.type = 'button';
        ex.addEventListener('click', handlers.example);
        actions.appendChild(ex);
        form.appendChild(actions);
        form.addEventListener('submit', event => { event.preventDefault(); handlers.submit(readForm(form)); });
        form.elements.domain.addEventListener('change', () => handlers.domain(form.elements.domain.value, readForm(form)));
        return form;
    }

    /** Where the phone's cut falls, moved back to the end of a whole word. */
    function frontCut(text) {
        if (text.length <= SHOWN_ON_PHONE) return text.length;
        const back = text.slice(0, SHOWN_ON_PHONE + 1).search(/\s\S*$/);
        return back > 0 ? back : SHOWN_ON_PHONE;
    }
    function section(doc, title, lede) {
        const s = el(doc, 'section', 'ap-card lo-out');
        s.appendChild(el(doc, 'h2', 'lo-h', title));
        if (lede) s.appendChild(el(doc, 'p', 'lo-lede', lede));
        return s;
    }

    function renderResult(doc, data, result, opts) {
        const O = data.out;
        const wrap = el(doc, 'div', 'lo-result');
        if (opts && opts.exampleNote) wrap.appendChild(el(doc, 'p', 'ap-sticky lo-example-note', O.example_note));
        // Not enough to write from: say what is missing and draw no outputs.
        if (result.needs) {
            const msg = { status: O.status_needed, sitting: O.sitting_needed, work: O.work_needed, lines: O.need_more }[result.needs] || O.need_more;
            wrap.appendChild(el(doc, 'p', 'ap-sticky lo-need lo-needs-' + result.needs, msg));
            return wrap;
        }
        if (result.notOut) wrap.appendChild(el(doc, 'p', 'ap-sticky lo-need lo-not-out', fill(O.not_out, { sitting: result.facts.sitting })));
        if (opts && opts.onPolish && data.ai && data.ai.enabled && splitLines(result.facts.entry).length) {
            const bar = el(doc, 'div', 'lo-polish');
            const b = el(doc, 'button', 'ap-btn is-secondary', O.polish);
            b.type = 'button';
            const note = el(doc, 'p', 'lo-polish-note');
            note.setAttribute('role', 'status');
            if (opts.polishNote) note.textContent = opts.polishNote;
            b.addEventListener('click', () => { b.disabled = true; b.textContent = O.polish_busy; opts.onPolish(); });
            bar.appendChild(b);
            bar.appendChild(note);
            wrap.appendChild(bar);
        }
        if (result.noLines) wrap.appendChild(el(doc, 'p', 'ap-sticky lo-need lo-no-lines', O.no_lines));
        if (result.mailBad) wrap.appendChild(el(doc, 'p', 'ap-sticky lo-need lo-mail-note', O.mail_bad));
        if (result.noCount) wrap.appendChild(el(doc, 'p', 'ap-sticky lo-need lo-no-count', O.no_proof));

        const h = section(doc, O.headlines, O.headlines_lede);
        result.headlines.forEach(item => {
            const box = el(doc, 'div', 'lo-box' + (item.pick ? ' is-pick' : ''));
            const head = el(doc, 'div', 'lo-box-head');
            head.appendChild(el(doc, 'span', 'lo-tag', item.pick ? O.pick : item.label));
            head.appendChild(el(doc, 'span', 'lo-count', fill(O.chars, { n: item.text.length })));
            box.appendChild(head);
            const p = el(doc, 'p', 'lo-text');
            const cut = frontCut(item.text);
            p.appendChild(el(doc, 'mark', 'lo-front', item.text.slice(0, cut)));
            p.appendChild(doc.createTextNode(item.text.slice(cut)));
            box.appendChild(p);
            if (item.text.length > HEADLINE_MAX) box.appendChild(el(doc, 'p', 'lo-warn', O.too_long));
            box.appendChild(copyButton(doc, () => item.text, O));
            h.appendChild(box);
        });
        wrap.appendChild(h);

        const a = section(doc, O.about, O.about_lede);
        if (result.bridgeless) {
            const note = el(doc, 'div', 'ap-sticky lo-need lo-bridge');
            const simLive = !!(opts && opts.isLive && opts.isLive('Job Simulations', 1));
            note.appendChild(el(doc, 'p', '', fill(simLive ? O.bridge_needed : O.bridge_needed_plain, { domain: result.domain.about })));
            const ptr = simLive && opts.linkFor ? pointerLink(doc, { day: 1, title: 'Job Simulations', label: O.bridge_pointer }, opts.isLive, opts.linkFor) : null;
            if (ptr) note.appendChild(ptr);
            a.appendChild(note);
        }
        if (result.thin) a.appendChild(el(doc, 'p', 'ap-sticky lo-need lo-thin', O.about_thin));
        const aBox = el(doc, 'div', 'lo-box');
        result.about.forEach(par => aBox.appendChild(el(doc, 'p', 'lo-para', par)));
        aBox.appendChild(copyButton(doc, () => result.about.join('\n\n'), O));
        a.appendChild(aBox);
        wrap.appendChild(a);

        if (result.entries.length) {
            const e = section(doc, O.entries, O.entries_lede);
            const F = data.entry.fields;
            result.entries.forEach(ent => {
                const box = el(doc, 'div', 'lo-box lo-entry');
                const dl = el(doc, 'dl', 'lo-dl');
                const add = (k, v) => { if (!v) return; dl.appendChild(el(doc, 'dt', '', k)); dl.appendChild(el(doc, 'dd', '', v)); };
                add(F[0], ent.title);
                add(F[1], ent.type);
                add(F[2], ent.company);
                if (ent.company) dl.appendChild(el(doc, 'dd', 'lo-dd-hint', data.entry.company_hint));
                add(F[3], ent.dates);
                box.appendChild(dl);
                box.appendChild(el(doc, 'p', 'lo-sub', F[4]));
                const ul = el(doc, 'ul', 'lo-lines');
                ent.lines.forEach(line => {
                    const li = el(doc, 'li', line.weak ? 'is-weak' : '', line.text);
                    if (line.weak) {
                        li.appendChild(el(doc, 'span', 'lo-warn', O.weak));
                        if (line.suggest) li.appendChild(el(doc, 'span', 'lo-try', O.try + line.suggest));
                        else if (line.advice) li.appendChild(el(doc, 'span', 'lo-try', line.advice));
                    }
                    ul.appendChild(li);
                });
                box.appendChild(ul);
                if (ent.skills.length) { box.appendChild(el(doc, 'p', 'lo-sub', F[5])); box.appendChild(el(doc, 'p', 'lo-skills-line', ent.skills.join(' · '))); }
                // The copy carries the suggested rewrite in place of a weak line, with its [bracket] to fill.
                box.appendChild(copyButton(doc, () => ent.lines.map(l => '• ' + (l.suggest || l.text)).join('\n'), O));
                e.appendChild(box);
            });
            wrap.appendChild(e);
        }

        const sk = section(doc, fill(O.skills, { domain: result.domain.name }), O.skills_lede);
        const ul = el(doc, 'ul', 'lo-skills');
        result.skills.list.forEach(item => {
            const li = el(doc, 'li', item.on ? 'is-on' : '');
            li.appendChild(el(doc, 'span', 'lo-skill', item.s));
            li.appendChild(el(doc, 'span', 'lo-skill-tag', result.skills.top.includes(item.s) ? O.pin : (item.on ? O.on_cv : O.add_if_true)));
            ul.appendChild(li);
        });
        sk.appendChild(ul);
        sk.appendChild(copyButton(doc, () => result.skills.list.map(x => x.s).join(', '), O));
        wrap.appendChild(sk);
        return wrap;
    }

    function pointerLink(doc, pointer, isLive, linkFor) {
        if (!pointer || !isLive(pointer.title, pointer.day)) return null;
        const a = el(doc, 'a', 'lo-pointer', pointer.label);
        a.href = linkFor(pointer.day, pointer.title);
        return a;
    }

    function renderChecks(doc, data, dom, state, handlers) {
        const O = data.out;
        const s = section(doc, O.checks, O.checks_lede);
        s.id = 'lo-checks';
        const open = el(doc, 'a', 'ap-btn is-secondary lo-open', O.open_profile);
        open.href = 'https://www.linkedin.com/in/me/';
        open.target = '_blank';
        open.rel = 'noopener noreferrer';
        s.appendChild(open);
        const count = el(doc, 'p', 'lo-done', fill(O.done_of, { n: doneCount(state, data.checks) }));
        count.setAttribute('role', 'status');
        count.setAttribute('aria-live', 'polite');
        s.appendChild(count);
        const ol = el(doc, 'ol', 'lo-checks');
        data.checks.forEach((c, i) => {
            const li = el(doc, 'li', 'lo-check' + (state.ticks[c.id] ? ' is-done' : ''));
            li.setAttribute('data-id', c.id);
            const lab = el(doc, 'label', 'lo-check-row');
            const box = doc.createElement('input');
            box.type = 'checkbox';
            box.checked = state.ticks[c.id] === true;
            box.addEventListener('change', () => {
                li.classList.toggle('is-done', box.checked);
                const next = handlers.tick(c.id, box.checked);
                const n = doneCount(next, data.checks);
                count.textContent = n === data.checks.length ? O.all_done : fill(O.done_of, { n });
            });
            lab.appendChild(box);
            const num = el(doc, 'span', 'lo-num', String(i + 1));
            num.setAttribute('aria-hidden', 'true');
            lab.appendChild(num);
            lab.appendChild(el(doc, 'span', 'lo-check-text', c.check));
            li.appendChild(lab);
            const more = el(doc, 'details', 'lo-more');
            more.appendChild(el(doc, 'summary', '', c.how));
            checkLines(c, dom, handlers.facts(), handlers.isLive).forEach(line => {
                const note = /^Note:\s*/.test(line);
                more.appendChild(el(doc, 'p', note ? 'lo-note' : 'lo-guide', line));
            });
            const ptr = pointerLink(doc, c.pointer, handlers.isLive, handlers.linkFor);
            if (ptr) more.appendChild(ptr);
            li.appendChild(more);
            ol.appendChild(li);
        });
        s.appendChild(ol);
        if (doneCount(state, data.checks) === data.checks.length) count.textContent = O.all_done;
        (data.notes || []).forEach(n => {
            const card = el(doc, 'div', 'ap-sticky lo-tip');
            card.appendChild(el(doc, 'strong', '', n.title));
            card.appendChild(el(doc, 'p', '', n.text));
            const ptr = pointerLink(doc, n.pointer, handlers.isLive, handlers.linkFor);
            if (ptr) card.appendChild(ptr);
            if (n.pointer && !ptr) return; // a note that only points somewhere not open yet is left out
            s.appendChild(card);
        });
        return s;
    }

    /** Draw the tool. options: { store, progress, cv (saved CV or null), domain, linkFor(day, title) }. */
    function mount(container, data, options) {
        const o = options || {};
        const doc = container.ownerDocument;
        const P = o.progress || null;
        const store = o.store || null;
        const isLive = (title, day) => (P && typeof P.isRowLive === 'function' ? P.isRowLive(title, day) : true);
        const linkFor = o.linkFor || ((day, title) => '/learning-management-system/course?' +
            new URLSearchParams({ course: 'msc-ca-freshers-program', session: String(Number(day) + 1), resource: title }).toString());
        let state = Object.assign({ ticks: {}, at: {}, form: {} }, (store && store.get()) || {});
        state.ticks = state.ticks || {};
        let facts = normaliseFacts(Object.assign({}, state.form || {}));
        if (!facts.domain || !data.domains.some(d => d.id === facts.domain)) facts.domain = (o.domain && data.domains.some(d => d.id === o.domain)) ? o.domain : data.domains[0].id;
        let cvUsed = false;
        let showing = null;
        const save = mutate => {
            state = mutate(Object.assign({}, state));
            if (store) store.update(d => Object.assign(d || {}, state));
            return state;
        };
        container.textContent = '';
        const formSlot = el(doc, 'div', 'lo-form-slot');
        const resultSlot = el(doc, 'div', 'lo-result-slot');
        const checkSlot = el(doc, 'div', 'lo-check-slot');
        container.appendChild(formSlot);
        container.appendChild(resultSlot);
        container.appendChild(checkSlot);

        const drawChecks = () => {
            checkSlot.textContent = '';
            checkSlot.appendChild(renderChecks(doc, data, domainOf(data, facts.domain), state, {
                tick: (id, on) => save(s => setTick(s, id, on)), isLive, linkFor, facts: () => facts
            }));
        };
        const drawResult = (f, example, polished, polishNote) => {
            const result = polished || buildAll(data, f);
            showing = result;
            resultSlot.textContent = '';
            const onPolish = example || polished ? null : () => {
                const fetchImpl = o.fetch || (root.fetch ? root.fetch.bind(root) : null);
                Promise.resolve(o.token ? o.token() : null)
                    .then(token => polish(data, result, fetchImpl, token))
                    .then(({ result: better, kept }) => drawResult(f, false, better, kept ? data.out.polish_kept : ''))
                    .catch(() => drawResult(f, false, null, data.out.polish_failed));
            };
            resultSlot.appendChild(renderResult(doc, data, result, { exampleNote: example, isLive, linkFor, onPolish: onPolish || (polishNote ? () => {} : null), polishNote }));
            return result;
        };
        const handlers = {
            cv: o.cv ? () => {
                const fromCv = factsFromCv(o.cv, facts.domain);
                if (!fromCv) return;
                facts = normaliseFacts(fromCv);
                cvUsed = true;
                const r = drawResult(facts);
                drawForm(r.needs);
                focusNeed(r.needs);
                save(s => Object.assign(s, { form: facts, formAt: Date.now() }));
            } : null,
            get cvUsed() { return cvUsed; },
            submit: raw => {
                facts = normaliseFacts(Object.assign({}, facts, raw));
                save(s => Object.assign(s, { form: facts, formAt: Date.now() }));
                const r = drawResult(facts);
                drawForm(r.needs);
                drawChecks();
                if (focusNeed(r.needs)) return;
                const first = resultSlot.querySelector('.lo-out');
                if (first && typeof first.scrollIntoView === 'function') first.scrollIntoView({ behavior: 'smooth', block: 'start' });
            },
            example: () => {
                const dom = domainOf(data, facts.domain);
                const ex = dom.example;
                drawResult({ domain: dom.id, status: ex.status, sitting: ex.sitting, firm: ex.firm, years: ex.years, city: ex.city,
                    mail: ex.mail, entry: ex.lines.join('\n'), firstAttempt: ex.firstAttempt, rank: ex.rank, work: ex.work,
                    it: (ex.it || []).join('\n'), itCompany: ex.itCompany || '', bridge: ex.bridge || '' }, true);
            },
            domain: (id, raw) => {
                // A new domain asks again whether the articleship was in it.
                facts = normaliseFacts(Object.assign({}, facts, raw, { domain: id, work: '' }));
                if (P && typeof P.setMyDomain === 'function') { try { P.setMyDomain(id); } catch (_) { /* a fresher id the engine does not know */ } }
                save(s => Object.assign(s, { form: facts, formAt: Date.now() }));
                drawChecks();
                const r = showing ? drawResult(facts) : null;
                drawForm(r ? r.needs : 'work');
                if (r) focusNeed(r.needs);
            }
        };
        function drawForm(needs) {
            formSlot.textContent = '';
            formSlot.appendChild(renderForm(doc, data, facts, { cv: handlers.cv, cvUsed, submit: handlers.submit, example: handlers.example,
                domain: handlers.domain, mailBad: !!facts.mail && !goodMail(facts.mail), needs }));
        }
        /** Bring the field a note asks for into view. True when there was one. */
        function focusNeed(needs) {
            const asked = formSlot.querySelector('.lo-asked');
            if (!needs || !asked) return false;
            if (typeof asked.scrollIntoView === 'function') asked.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return true;
        }
        drawForm();
        if (splitLines(facts.entry).length) drawResult(facts);
        drawChecks();
        return {
            facts: () => facts, state: () => state, result: () => showing,
            submit: raw => handlers.submit(raw), example: () => handlers.example(), useCv: () => handlers.cv && handlers.cv()
        };
    }

    function showError(container, data) {
        const doc = container.ownerDocument;
        container.textContent = '';
        const card = el(doc, 'div', 'ap-card lo-error');
        card.appendChild(el(doc, 'p', '', (data && data.load) || 'The optimiser didn’t load. Check your connection and try again.'));
        const b = el(doc, 'button', 'ap-btn', (data && data.retry) || 'Try again');
        b.type = 'button';
        b.addEventListener('click', () => { if (root.location) root.location.reload(); });
        card.appendChild(b);
        container.appendChild(card);
    }

    /** The heading block from the data: the Day line, the title with "LinkedIn" marked, the lede. */
    function renderHero(doc, data) {
        const day = doc.getElementById('lo-day');
        const title = doc.getElementById('lo-title');
        const lede = doc.getElementById('lo-lede');
        if (day) day.textContent = data.dayTag || '';
        if (lede) lede.textContent = (data.hero && data.hero.lede) || '';
        if (title && data.hero && data.hero.title) {
            title.textContent = '';
            const parts = data.hero.title.split('LinkedIn');
            parts.forEach((part, i) => {
                if (i) title.appendChild(el(doc, 'span', 'ap-mark', 'LinkedIn'));
                if (part) title.appendChild(doc.createTextNode(part));
            });
        }
    }

    async function start(options) {
        const o = options || {};
        const doc = root.document;
        const container = doc.getElementById(o.containerId || 'lo-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        let data;
        try {
            const res = await root.fetch(o.dataUrl || DATA_URL, { cache: 'no-cache' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            data = await res.json();
        } catch (_) {
            showError(container);
            return null;
        }
        renderHero(doc, data);
        const access = await allowed;
        if (access && access.state && access.state !== 'allow') return null;
        const P = root.MSCArticleshipProgress;
        const store = P && typeof P.open === 'function' ? P.open(TOOL, { defaults: { ticks: {}, at: {}, form: {} }, merge: mergeTicks }) : null;
        let cv = null;
        try {
            const cvStore = P && typeof P.open === 'function' ? P.open('cv-builder', { defaults: { cv: null } }) : null;
            const saved = cvStore ? cvStore.get() : null;
            cv = saved && saved.cv && Array.isArray(saved.cv.experience) && saved.cv.experience.length ? saved.cv : null;
        } catch (_) { cv = null; }
        let domain = null;
        try { domain = P && typeof P.getMyDomain === 'function' ? P.getMyDomain() : null; } catch (_) { domain = null; }
        const L = root.MSCArticleshipLms;
        const linkFor = L && typeof L.resourceLink === 'function'
            ? (day, title) => L.resourceLink(day, title, undefined, 'msc-ca-freshers-program') : undefined;
        const token = async () => {
            try {
                const c = root.supabaseClient;
                const got = c && c.auth ? await c.auth.getSession() : null;
                return (got && got.data && got.data.session && got.data.session.access_token) || null;
            } catch (_) { return null; }
        };
        return mount(container, data, { store, progress: P, cv, domain, linkFor, token });
    }

    return Object.freeze({
        TOOL, DATA_URL, HEADLINE_MAX, SHOWN_ON_PHONE, HEAD_FRONT, frontCut, rewriteWeak, workSentence, goodMail, resultOut, domainLine, pickProof, literalSkills, startsWithDoneVerb, plain, splitLines, cleanLine, isWeak, firstPerson, sittingLong, proofIn,
        normaliseFacts, factsFromCv, sourceText, bestProof, headlines, about, entries, skills, buildAll, unsupported, outputText,
        polishRequest, acceptPolish, polish, mergeTicks, setTick, doneCount, checkLines, renderHero, mount, start
    });
});
