/**
 * MSC CA Fresher Program: Cold Mail Generator.
 *
 * One good mail, now, on a phone: who (role and company, or a pasted post), the student's saved CV, and one line the
 * student writes ("why this team") give a subject, a mail of 110 words or fewer built on the two CV lines closest to
 * the role, and two follow-ups dated four and then six working days on. Nothing is sent from here: the student opens
 * the mail in Gmail (or their mail app), or copies it, and presses Send.
 *
 * Every sentence of a mail is one of three things: a fixed sentence from the page data (the Application Mails and
 * Follow-up Mails skeletons) with the student's own inputs in it, the student's own line, or a line of the student's
 * CV word for word (turned into "I tested ..."). Nothing else is written: no experience, number or skill is added.
 *
 * Data:   /msc-ca-fresher-program/cold-mail-generator/cold-mail-generator.json (generated; words, skeletons, the 18
 *         domains with their keywords, cities).
 * CV:     the CV Builder's fresher draft (progress store "cv-builder", field cv) and its named copies (device key
 *         msc.cv-builder.history.fresher); or CV text the student pastes.
 * Saved:  progress store "cold-mail-generator" (account tool "fresher-cold-mail-generator"):
 *           { mails: [ { id, at, sentOn, mode, company, role, jobId, name, to, city, domain, subject, body,
 *                        followups: [ { on, body } ], line, tracked } ],
 *             lines: [ { line, company, role, at } ], prefs: { mode, result, exam, join, cv } }
 *         The Job Hunt Tracker reads `mails` (tracked: true) once it is in the course.
 * Automail row: automailRow() gives the columns of `automailHeaders`; shown only when the data says automailReady.
 *
 * Browser: window.MSCFresherColdMail. Node (tests): require('./scripts/fresher-cold-mail-generator.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherColdMail = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/cold-mail-generator/cold-mail-generator.json';
    const TOOL = 'cold-mail-generator';
    const CV_TOOL = 'cv-builder';
    const CV_HISTORY_KEY = 'msc.cv-builder.history.fresher';
    const CV_BUILDER_URL = '/msc-ca-fresher-program/cv-builder/';
    const COURSE_DAY3 = '/learning-management-system/course?course=msc-ca-freshers-program&session=4';
    const MAX_SAVED = 80;
    const MAX_LINES = 60;

    // ---------------------------------------------------------------- text helpers

    const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", rsquo: "'", lsquo: "'", ndash: '–', mdash: '—', rdquo: '"', ldquo: '"', hellip: '...' };

    /** Text of a CV field: tags out, entities decoded, straight quotes, single spaces. */
    function plain(value) {
        return String(value == null ? '' : value)
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/<\/(p|li|div)>/gi, ' ')
            .replace(/<[^>]*>/g, '')
            .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => {
                if (e[0] === '#') {
                    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
                    return Number.isFinite(code) ? String.fromCharCode(code) : m;
                }
                return Object.prototype.hasOwnProperty.call(ENTITIES, e.toLowerCase()) ? ENTITIES[e.toLowerCase()] : m;
            })
            .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function fill(template, values) {
        return String(template || '').replace(/\{(\w+)\}/g, (m, k) => (values && values[k] != null ? String(values[k]) : ''));
    }

    /** Words as a reader counts them: anything between spaces that has a letter or a digit. */
    function countWords(text) {
        return String(text || '').split(/\s+/).filter(w => /[A-Za-z0-9₹]/.test(w)).length;
    }

    /** The words counted for the 110 limit: the whole mail except the contact line under the name. */
    function mailWords(body) {
        const lines = String(body || '').split('\n');
        const at = lines.findIndex(l => l.trim() === 'Regards,');
        const kept = at >= 0 ? lines.slice(0, Math.min(lines.length, at + 2)) : lines;
        return countWords(kept.join('\n'));
    }

    function endStop(text) {
        const t = String(text || '').trim();
        if (!t) return t;
        return /[.!?]$/.test(t) ? t : t + '.';
    }

    function capFirst(text) {
        const t = String(text || '').trim();
        return t ? t[0].toUpperCase() + t.slice(1) : t;
    }

    const STOP = new Set(('a an and are as at be by for from has have in into is it its of on or our the their this to was were ' +
        'will with your you we us i my me who what when where which per via all any each other than then them they ' +
        'role roles job jobs team teams company work working candidate candidates required requirement requirements ' +
        'experience years year good strong ability skills knowledge should must can may also etc ca chartered accountant ' +
        'accountants fresher freshers qualified looking hiring opening openings apply position location').split(' '));

    /** A crude stem, enough to make "reconciled", "reconciliation" and "reconciliations" meet. */
    function stem(word) {
        let w = word.toLowerCase();
        if (w.length > 5) w = w.replace(/(ations|ation|ings|ing|ments|ment|ers|er|ies|ied|ed|es|s)$/, '');
        return w.slice(0, 7);
    }

    function stems(text) {
        const out = new Set();
        (String(text || '').toLowerCase().match(/[a-z][a-z0-9&-]{2,}/g) || []).forEach(w => {
            if (!STOP.has(w)) out.add(stem(w));
        });
        return out;
    }

    function norm(text) {
        return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    }

    // ---------------------------------------------------------------- data

    /** Compiles the data once: regexes for keywords and stock lines, the city list, titles. */
    function prepare(data) {
        if (data && data._prepared) return data;
        const d = Object.assign({}, data);
        d.domains = (data.domains || []).map(dom => Object.assign({}, dom, {
            keywords: (dom.keywords || []).map(k => Object.assign({}, k, {
                rx: k.m.map(([src, flags]) => { try { return new RegExp(src, (flags || '').replace(/[^imsu]/g, '')); } catch (_) { return null; } }).filter(Boolean)
            })),
            titleRx: (dom.titles || []).map(t => new RegExp('\\b' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '\\b', 'i')),
            phraseRx: (dom.phrases || []).map(t => new RegExp('(^|[^A-Za-z])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '(?![A-Za-z])', /^[A-Z0-9&]+$/.test(t) ? '' : 'i'))
        }));
        d.byId = {};
        d.domains.forEach(dom => { d.byId[dom.id] = dom; });
        d.stockRx = (data.stockPatterns || []).map(p => new RegExp(p, 'i'));
        d.pastVerbs = new Set((data.pastVerbs || []).map(v => v.toLowerCase()));
        d.cityList = [];
        (data.cities || []).forEach(c => {
            d.cityList.push({ name: c.name, word: c.name });
            (c.also || []).forEach(a => d.cityList.push({ name: a, word: a }));
        });
        Object.keys(data.cityAliases || {}).forEach(a => d.cityList.push({ name: data.cityAliases[a], word: a, alias: true }));
        d._prepared = true;
        return d;
    }

    // ---------------------------------------------------------------- the CV

    /** CV lines a mail may use: work bullets and simulation bullets, with where each came from. */
    function cvLines(cv) {
        const out = [];
        let block = -1;
        let blockArt = true;
        ((cv && cv.experience) || []).forEach((e, i) => {
            if (!e) return;
            if (!e.titleMergedWithPrevious && !e.mergedWithPrevious) {
                block += 1;
                const t = [e.role, e.company, e.intro].map(plain).join(' ');
                // a block counts as the articleship unless its title says it is another job
                blockArt = /\barticle(?:d|ship)?\b/i.test(t) ? !/\bafter\s+(?:my\s+)?articleship\b/i.test(t) : !plain(e.role);
            } else if (block < 0) block = 0;
            (e.bullets || []).forEach((b, j) => {
                const text = plain(b).replace(/\s*[.;]\s*$/, '');
                if (!text || /\[[^\]]*\]/.test(text) || countWords(text) < 4) return;
                out.push({ id: `e${i}-${j}`, text, block: `e${block}`, kind: 'work', context: plain(e.category), art: blockArt });
            });
        });
        ((cv && cv.projects) || []).forEach((p, i) => {
            if (!p) return;
            const sim = /simulation/i.test([p.title, p.description].map(plain).join(' '));
            (p.bullets || []).forEach((b, j) => {
                const text = plain(b).replace(/\s*[.;]\s*$/, '');
                if (!text || /\[[^\]]*\]/.test(text) || countWords(text) < 4) return;
                out.push({ id: `p${i}-${j}`, text, block: `p${i}`, kind: sim ? 'sim' : 'project', context: plain(p.title) });
            });
        });
        return out;
    }

    /** All the CV's words, for the "is this from your CV" checks. */
    function cvText(cv) {
        if (!cv) return '';
        const parts = [];
        const walk = v => {
            if (v == null) return;
            if (typeof v === 'string') parts.push(plain(v));
            else if (Array.isArray(v)) v.forEach(walk);
            else if (typeof v === 'object') Object.keys(v).forEach(k => { if (!/^(theme|template|table|section|fresher|_)/i.test(k)) walk(v[k]); });
        };
        walk(cv);
        return parts.filter(Boolean).join('\n');
    }

    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    /** "Nov 2026", "November 2026", "Nov'26", "11/2026" → { full: 'November 2026', short: 'Nov 2026' }. */
    function examOf(text) {
        const t = String(text || '');
        let m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*['’,-]?\s*(\d{4}|\d{2})\b/i);
        let month = -1;
        let year = '';
        if (m) {
            month = MONTHS.findIndex(x => x.toLowerCase().startsWith(m[1].toLowerCase().slice(0, 3)));
            year = m[2].length === 2 ? '20' + m[2] : m[2];
        } else if ((m = t.match(/\b(\d{1,2})\s*[/-]\s*(20\d{2})\b/))) {
            month = Number(m[1]) - 1;
            year = m[2];
        }
        if (month < 0 || month > 11 || !year) return null;
        return { full: `${MONTHS[month]} ${year}`, short: `${MONTHS[month].slice(0, 3)} ${year}` };
    }

    /** What the CV says about CA Final: the result and the exam, when it says so. */
    function statusFromCv(cv) {
        const finals = ((cv && cv.education) || []).filter(e => /\bCA\s*Final\b/i.test(plain(e && e.degree)));
        const edu = finals.find(e => /attempt|awaited|appeared/i.test([e.marks, e.remarks, e.degree].map(plain).join(' '))) || finals[0];
        const tagline = plain(cv && cv.personal && cv.personal.tagline);
        const summary = plain(cv && cv.summary);
        const all = [edu ? [edu.degree, edu.year, edu.marks, edu.remarks].map(plain).join(' ') : '', tagline, summary].join(' ');
        const out = { result: '', exam: '' };
        const exam = examOf(edu ? plain(edu.year) : '') || examOf((all.match(/CA Final[^.|]{0,30}/i) || [''])[0]);
        if (exam) out.exam = exam.full;
        if (/\b(result\s+(is\s+)?awaited|awaiting\s+(the\s+)?result|appeared|result\s+due)\b/i.test(all)) out.result = 'awaited';
        else if (edu || /\b(cleared|qualified|passed)\s+CA\s+Final\b|\bCA\s+Final[^.]{0,20}\b(cleared|qualified|passed)\b/i.test(all)) {
            const firstText = edu ? [edu.marks, edu.remarks].map(plain).join(' ') : all;
            out.result = /\bfirst\s+attempt\b|\b1st\s+attempt\b/i.test(firstText) ? 'cleared_first' : 'cleared';
        }
        return out;
    }

    /** Lower-case words except the ones written in capitals (GST, FP&A, SAP, IT). */
    function phrase(text) {
        return String(text || '').split(/\s+/).map(w => (/[A-Z][^\s]*[A-Z0-9]|&/.test(w) ? w : w.toLowerCase())).join(' ').trim();
    }

    /** The articleship block: where and in what area, from the CV's own words. */
    function articleshipFromCv(cv) {
        const list = ((cv && cv.experience) || []).filter(e => e && !e.titleMergedWithPrevious && !e.mergedWithPrevious);
        const text = e => [e.role, e.company, e.intro].map(plain).join(' ');
        const art = list.find(e => /^\s*article(?:d|ship)?\s+(?:assistant|trainee|clerk)\b|^\s*articled\b|^\s*articleship\b/i.test(plain(e.role)))
            || list.find(e => /\barticleship\b/i.test(text(e)) && !/\bafter\s+(my\s+)?articleship\b/i.test(text(e)));
        if (!art) return null;
        const role = plain(art.role);
        const [firmRaw, cityRaw] = plain(art.company).split(/\s*\|\s*/);
        let firm = (firmRaw || '').replace(/\([^)]*\)/g, ' ').replace(/^M\/s\.?\s*/i, '').replace(/,\s*chartered accountants\s*$/i, '').replace(/\s+/g, ' ').trim();
        if (!firm || /\[|\]/.test(firm)) {
            // no name on the CV: the CV's own description, only when it names the kind of firm ("Big 4 network firm")
            const intro = plain(art.intro).split(/[:;,]/)[0].trim();
            firm = intro && /\bfirm$/i.test(intro) && countWords(intro) <= 5 && !/\[/.test(intro)
                ? ((/^[aeiou]/i.test(intro) ? 'an ' : 'a ') + (/^[A-Z]{2,}|^Big\b/.test(intro) ? intro : intro[0].toLowerCase() + intro.slice(1))) : '';
        }
        const m = role.match(/(?:,|\s[–—-])\s*([^,–—-]+)$/);
        const area = m && /[a-z]{2}/.test(m[1]) ? phrase(m[1]) : '';
        return { firm, city: (cityRaw || '').replace(/\[.*?\]/g, '').trim(), area };
    }

    const BULLET_GLYPH = /^[-•*·●▪◦–—‣➢►▸➤✓✔○■□‣●▪◦]+\s*(.+)$/;
    // numbered points and what Word's bullets become when copied from a PDF ("o", "§", "Ø", "ü"...)
    const MARKERS = [/^\(?\d{1,2}[.)]\s+(.+)$/, /^\(?(?:i{1,3}|iv|vi{0,3}|ix|x)[.)]\s+(.+)$/i, /^\(?[a-z][.)]\s+(.+)$/, /^[o§Øüv»>→⇒♦❖]\s+([A-Z].+)$/];
    const BULLET = { exec: r => r.match(BULLET_GLYPH) || MARKERS.reduce((m, rx) => m || r.match(rx), null), test: r => Boolean(BULLET.exec(r)) };
    const HEADING = /^(?:(?:work|professional|relevant)\s+)?(?:experience|articleship(?:\s+(?:experience|training))?|employment(?:\s+history)?|internships?|industrial\s+training|work\s+history|projects?(?:\s+and\s+job\s+simulations)?|job\s+simulations?|education(?:al)?(?:\s+(?:qualifications?|background))?|academic(?:\s+(?:qualifications?|record|details))?|qualifications?|skills?|key\s+skills|technical\s+skills|achievements?|awards?|certifications?|courses|summary|profile|professional\s+summary|career\s+objective|objective|extra[-\s]?curricular(?:\s+activities)?|positions?\s+of\s+responsibility|interests|hobbies|languages|personal\s+(?:details|information)|declaration)\s*:?$/i;

    const DATE_RANGE = /\(?\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*['’]?\d{2,4}|\d{1,2}\/\d{2,4}|(?:19|20)\d{2})\s*(?:–|—|-|to)\s*(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*['’]?\d{2,4}|\d{1,2}\/\d{2,4}|(?:19|20)\d{2}|present|now|date|till\s+date)\s*\)?/i;
    const ROLE_START = /^(?:articled\s+(?:assistant|trainee|clerk)|articled\b|article\s+(?:assistant|trainee|clerk)|articleship\b|industrial\s+trainee|intern\b|trainee\b)/i;
    const ROLE_WORDS = /\b(?:articled|article\s+assistant|articleship|trainee|intern|executive|associate|analyst|assistant|accountant|manager|consultant|auditor|officer)\b/i;
    const FIRM_WORDS = /&|\b(?:co\.?|company|associates|llp|ltd|limited|pvt|private|chartered\s+accountants|partners|advisors|advisory|consultants|services|bank|industries|group)\b/i;

    /** "Articled Assistant, Thakkar Nair & Co., Pune (Mar 2022 – Feb 2025)", "Firm | Role | dates", "Firm — Pune" → parts. */
    function roleLine(r0) {
        const dated = DATE_RANGE.test(r0);
        let r = r0.replace(DATE_RANGE, ' ').replace(/\([^)]*\)/g, ' ').replace(/\s+(?:from|since)\b.*$/i, '').replace(/\s+/g, ' ').trim();
        // "Articleship: Firm, City" / "Articleship at Firm" carry no role of their own
        let label = '';
        const lm = r.match(/^articleship\s*(?::|-|–|\bat\b|\bwith\b)\s*/i);
        if (lm) { label = 'Articleship'; r = r.slice(lm[0].length); }
        // "Articled Trainee at Firm, City" / "Articled Assistant with Firm, City"
        let lead = '';
        const am = r.match(/^(.+?)\s+(?:at|with)\s+(.+)$/);
        if (am && ROLE_WORDS.test(am[1]) && !FIRM_WORDS.test(am[1])) { lead = am[1]; r = am[2]; }
        const parts = r.split(/\s*\|\s*|\s+[—–]\s+|\s+-\s+|,\s+/).map(x => x.replace(/^M\/s\.?\s*/i, '').replace(/^[,;:\s]+|[,;:\s]+$/g, '').trim()).filter(Boolean);
        let role = lead;
        let firm = '';
        let city = '';
        const rest = [];
        const AREA = /\b(?:audit|assurance|tax|taxation|gst|advisory|finance|accounts|accounting|risk|valuation|treasury|consulting|reporting|controllership|diligence|transaction|forensic|compliance|banking|credit|research)\b/i;
        parts.forEach(x => {
            // "Articled Assistant, Statutory Audit": the area stays with the role, as the CV Builder writes it
            if (role && !firm && !city && AREA.test(x) && !FIRM_WORDS.test(x) && role.indexOf(',') < 0) { role = role + ', ' + x; return; }
            if (!role && ROLE_WORDS.test(x) && !FIRM_WORDS.test(x)) role = x;
            else if (!firm && FIRM_WORDS.test(x)) firm = x;
            else rest.push(x);
        });
        rest.forEach(x => { if (/^(?:chartered accountants?|ca firm)$/i.test(x)) return; if (!city && countWords(x) <= 3 && /^[A-Z]/.test(x)) city = x; else if (!firm && /^[A-Z]/.test(x)) firm = x; });
        if (!role && label && (firm || city)) role = label;
        return { role, firm, city, dated };
    }

    /** A pasted CV (the CV Builder's plain version, or text copied from any PDF or Word file) → the shape the generator reads. */
    function cvFromText(text) {
        const rows = String(text || '').replace(/\r/g, '').split('\n').map(r => r.replace(/\s+/g, ' ').trim());
        const cv = { personal: {}, education: [], experience: [], projects: [], summary: '' };
        const first = rows.find(Boolean) || '';
        if (first && countWords(first) <= 5 && !/[@|\d]/.test(first) && !HEADING.test(first)) {
            cv.personal.name = first === first.toUpperCase() ? first.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()) : first;
        }
        const contact = rows.find(r => /@|\+?\d{5,}|linkedin\.com/i.test(r)) || '';
        contact.split(/\s*[|,•·]\s*/).forEach(part => {
            if (/@/.test(part) && !cv.personal.email) cv.personal.email = part.trim();
            else if (/linkedin\.com/i.test(part)) cv.personal.linkedin = part.trim();
            else if (/\d{5,}|X{4,}/.test(part.replace(/\s/g, '')) && !cv.personal.phone) cv.personal.phone = part.trim();
        });
        const pastVerb = r => { const w = (r.match(/^[A-Za-z]+/) || [''])[0]; if (/^(articled|qualified|certified|chartered)$/i.test(w)) return false; return /[a-z]ed$/i.test(w) || /^(ran|led|built|wrote|made|drew|set|found|took|did|held|met|kept|sent|won|gave|chose|began|cut|put|saw|spoke|taught|brought|oversaw|drove|got)$/i.test(w); };
        let section = '';
        let current = null;
        rows.forEach(r => {
            if (!r) return;
            const shortLine = countWords(r) <= 6 && !/[.;]$/.test(r);
            if (shortLine && (HEADING.test(r) || (r === r.toUpperCase() && /[A-Z]{3}/.test(r) && !BULLET.test(r)))) {
                section = /PROJECT|SIMULATION/i.test(r) ? 'projects'
                    : /EXPERIENCE|ARTICLESHIP|EMPLOYMENT|INTERNSHIP|TRAINING|WORK/i.test(r) ? 'experience'
                        : /EDUCATION|ACADEMIC|QUALIFICATION/i.test(r) ? 'education' : 'other';
                current = null;
                return;
            }
            const bm = BULLET.exec(r);
            let bullet = bm ? bm[1].trim() : null;
            // a plain line under an experience heading that says what was done is a work line too; a title line
            // ("Articled Assistant, ...", a line with dates, "Firm | Role") is never a work line
            const titleLike = ROLE_START.test(r) || DATE_RANGE.test(r) || (!bm && /\s\|\s/.test(r));
            if (bullet && titleLike && !bm) bullet = null;
            if (!bullet && !titleLike && (section === 'experience' || section === 'projects') && countWords(r) >= 6 && pastVerb(r)) bullet = r;
            if (section === 'education') { cv.education.push({ degree: bullet || r, year: '', marks: '', remarks: '' }); return; }
            if (section === 'experience' || section === 'projects') {
                if (bullet) {
                    if (!current) { current = section === 'projects' ? { title: '', bullets: [] } : { role: '', company: '', bullets: [] }; cv[section].push(current); }
                    current.bullets.push(bullet);
                } else if (section === 'experience') {
                    const info = roleLine(r);
                    if (!current || current.bullets.length) { current = { role: '', company: '', bullets: [] }; cv.experience.push(current); }
                    if (info.role && !current.role) current.role = info.role;
                    if (info.firm && !current.company) current.company = info.firm + (info.city ? ' | ' + info.city : '');
                    else if (info.city && current.company && !/\|/.test(current.company)) current.company += ' | ' + info.city;
                    if (!info.role && !info.firm && !current.role) current.role = r;
                } else {
                    current = { title: r, bullets: [] };
                    cv.projects.push(current);
                }
            }
            if (!section && /CA\s*Final/i.test(r) && !cv.personal.tagline) cv.personal.tagline = r;
        });
        cv.education.forEach(e => {
            const ex = examOf(e.degree);
            if (ex) e.year = ex.short;
            if (/first attempt/i.test(e.degree)) e.remarks = 'First attempt';
            if (/awaited/i.test(e.degree)) e.remarks = 'Result awaited';
            if (/CA\s*Final/i.test(e.degree)) e.degree = 'CA Final ' + e.degree.replace(/CA\s*Final/i, '').trim();
        });
        return cv;
    }

    // ---------------------------------------------------------------- the post

    const LABELS = 'Job Title|Title|Position|Role|Profile|Designation|Opening|Company Name|Company|Organi[sz]ation|Firm Name|Firm|Employer|Client|Location|Job Location|Salary|CTC|Experience|Exp|Min Exp|Qualification|Job Description|Job Type|Company Type|Shift|Eligibility|Responsibilities|Key Responsibilities|Requirements|Apply|Email|Mail|Contact|Industry|Department|Team';
    const NOT_COMPANY = /^(?:dear|hi|hello|greetings|we|our|they|their|the|this|it|job|role|position|opening|hiring|urgent|urgently|qualified|chartered|accountants?|ca|cas|fresher|freshers|candidates?|connections?|everyone|all|team|location|india|big 4|big four|one|leading|reputed|top|mnc|exciting|interested|join|about|company|client|firm|congratulations|note|apply|immediate|looking|kindly|please)\b/i;

    /** The post as plain lines: no markdown, hashtags or emoji; labels LinkedIn glued to the previous word split off. */
    function cleanPost(text) {
        return String(text || '')
            .replace(/hashtag#/gi, '').replace(/#(?=\w)/g, '')
            .replace(/[*_`~]+/g, '')
            .replace(/[\u{1F000}-\u{1FAFF}☀-➿️‍⭐✅❌]/gu, ' ')
            .replace(new RegExp('(\\S)(?=(?:' + LABELS + ')\\s*[:\\-–])', 'g'), (m, c) => c + '\n')
            // " | " separates fields; a label after a sentence end ("... Mumbai. Firm: X") starts its own line
            .replace(/[ \t]+\|[ \t]+/g, '\n')
            .replace(new RegExp('([.!?;])[ \\t]+(?=(?:' + LABELS + '|Ref|Reference|Req ID|Job Code)[ \\t]*:)', 'g'), '$1\n')
            .replace(/[ \t]+/g, ' ')
            .split('\n').map(l => l.trim()).join('\n');
    }

    function labelled(t, labels) {
        const m = t.match(new RegExp('(?:^|\\n)\\s*(?:' + labels + ')\\s*[:\\-–]\\s*([^\\n]{2,90})', 'i'));
        if (!m) return '';
        return m[1].split(new RegExp('\\s*(?:\\||\\b(?:' + LABELS + ')\\s*[:\\-–])', 'i'))[0]
            .split(/(?<!\b(?:Co|Ltd|Pvt|Inc|Bros|Corp|Dr|Mr|Ms|St|No))\.\s+(?=[A-Z])/)[0].trim()
            .replace(/(\b(?:Co|Ltd|Pvt|Inc|Bros|Corp)\.)[.,;:\-–]*$|[.,;:\-–]+$/, (m0, keep) => keep || '').trim();
    }

    /** Is this a company name, not a city, a pronoun or a scrap of a sentence? */
    function companyOk(data, c) {
        if (!c || c.length < 2 || c.length > 60) return false;
        if (NOT_COMPANY.test(c)) return false;
        if (/[.!?]\s+\S/.test(c.replace(/\b(?:[A-Z]\.){1,3}|\b(?:Co|Ltd|Pvt|Inc|Dr|Mr|St)\./g, ''))) return false; // two sentences
        if (/\b(?:is|are|was|has|have|will|please|kindly|hiring|looking|seeking)\b/i.test(c)) return false;
        if (/\b(?:Branch|Office|Location|Team|Department|Line|Practice|Program|Programme|Role|Opportunity|Opportunities|Analyst|Associate|Manager|Executive|Accountants?)$/.test(c)) return false;
        if (data.cityList.some(x => x.word.toLowerCase() === c.toLowerCase())) return false;
        if (!/^[A-Z0-9]/.test(c)) return false;
        return true;
    }

    /** A company name read as the post wrote it, with a trailing city or legal tail taken off. */
    function trimCompany(data, c) {
        let out = String(c || '').replace(/\s+/g, ' ').replace(/^(?:Dear Connections|Hello Connections|Hi All|Hello All)[,!]?\s*/i, '').trim();
        out = out.replace(/(?<!\b(?:Co|Ltd|Pvt|Inc|Bros|Corp))\.$/, '').replace(/,\s*(?:a\s+)?Chartered Accountants?(?:\s+firm)?$/i, '').replace(/\s+\([A-Z][A-Za-z&]{1,8}\)$/, '').replace(/[,;:\-–]+$/, '').trim();
        for (const city of data.cityList) {
            const rx = new RegExp('\\s+(?:in\\s+)?' + city.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
            if (rx.test(out) && out.replace(rx, '').trim().length >= 2) { out = out.replace(rx, '').trim(); break; }
        }
        return out;
    }

    /** Picks what it can out of a pasted vacancy post or JD. Leaves a box empty rather than guess. */
    function parsePost(dataIn, text) {
        const data = prepare(dataIn);
        const t = cleanPost(text);
        const out = { role: '', company: '', to: '', city: '', jobId: '', subject: '', domain: '', site: '' };
        if (!t.trim()) return out;
        // a first line "Company | Role | Place": the part with a post in it is the role, the part before it the company
        const firstRaw = (String(text || '').split('\n').find(l => l.trim()) || '').trim();
        const pipe = firstRaw.split(/\s+\|\s+/).map(x => x.trim()).filter(Boolean);
        let pipeRole = '';
        let pipeCompany = '';
        if (pipe.length >= 2) {
            const i = pipe.findIndex(x => /(associate|analyst|executive|manager|consultant|officer|accountant|auditor|trainee|specialist|controller|assistant|fresher)/i.test(x));
            if (i > 0) { pipeRole = pipe[i]; pipeCompany = pipe[i - 1]; }
        }
        const mails = t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
        if (mails.length) out.to = mails[0].replace(/\.$/, '');
        const job = t.match(/\b(?:job|req(?:uisition)?|requisition|reference|ref|vacancy|position)\s*(?:id|code|no\.?|number|#)\s*[:#.-]?\s*([A-Z0-9][A-Z0-9_/-]{2,19})\b/i)
            || t.match(/\b(?:ref|reference|req)\s*[:#.]\s*([A-Z0-9][A-Z0-9_/-]{2,19})\b/i);
        if (job) out.jobId = job[1];
        const subj = t.match(/subject(?:\s+line)?\s*(?:as|is|:|-|–|should\s+be|must\s+be)?\s*[:\-–]?\s*["“']([^"”'\n]{5,140})["”']/i)
            || t.match(/subject(?:\s+line)?\s*(?:as|:|-|–|should\s+be|must\s+be)\s*[:\-–]?\s*([^\n]{5,140})/i);
        if (subj) out.subject = subj[1].trim().replace(/[.,;]+$/, '');
        const cityLabel = labelled(t, 'Location|Job Location|Location of posting|Based in');
        for (const c of data.cityList) {
            const rx = new RegExp('\\b' + c.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
            if (cityLabel && rx.test(cityLabel)) { out.city = c.alias ? c.name : c.word; break; }
        }
        if (!out.city) for (const c of data.cityList) {
            if (new RegExp('\\b' + c.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(t)) { out.city = c.alias ? c.name : c.word; break; }
        }

        // role: a label first, then the words around "hiring / seeking / as a", then a known entry title
        const roleWord = /(associate|analyst|executive|manager|consultant|officer|accountant|auditor|trainee|specialist|controller|senior|assistant|fresher|lead|partner|staff|article|qualified\s+ca\b)/i;
        const cleanRole = r => String(r || '').replace(/\((?:ca\s*)?(?:fresher|freshers|qualified|ca)\)/ig, '').split(/\.\s|[!?]/)[0]
            .replace(/\s+/g, ' ').replace(/\s+(?:and|or|with|to|who|the)$/i, '').replace(/[,;:.\-–]+$/, '').trim();
        const profile = labelled(t, 'Profile|Department|Team|Domain');
        let role = labelled(t, 'Job Title|Title|Position|Role|Designation|Opening for|Opening|Profile');
        if (role && (!roleWord.test(role) || countWords(role) > 9)) role = '';
        if (!role && pipeRole) role = pipeRole;
        if (!role) {
            // a short first line that names a post ("Record to Report Ops New Associate", "Chartered Accountant - Core Litigation Team")
            const first = (t.split('\n').map(l => l.trim()).find(l => /[A-Za-z]/.test(l)) || '').replace(/[!:|]+$/, '').trim();
            if (first && countWords(first) <= 9 && roleWord.test(first) && !/hiring|opportunit|congratulation|join|alert|career|we('|’)?re|about|kickstart|looking/i.test(first)) role = first;
        }
        if (!role) {
            const m = t.match(/\b(?:hiring(?:\s+for)?|seeking|looking\s+for|opening\s+for|vacancy\s+for|applications?\s+(?:for|from)|position\s+of|role\s+of|join\s+(?:us\s+)?as|as\s+an?)\s+(?:an?\s+|the\s+)?((?:[A-Z][\w&.'/()-]*|of|and|in|&|-|–)(?:\s+(?:[A-Z][\w&.'/()-]*|of|and|&|-|–)){0,7})/);
            if (m && roleWord.test(m[1])) role = m[1].split(/\s+(?:in|at|for|to|with|from|who)\b/)[0];
        }
        if (!role) {
            let best = null;
            data.domains.forEach(dom => dom.titleRx.forEach((rx, i) => {
                const m = t.match(rx);
                if (m && (!best || m.index < best.index || (m.index === best.index && m[0].length > best.text.length))) best = { text: m[0], index: m.index };
            }));
            if (best) role = best.text;
        }
        out.role = cleanRole(role).replace(/^(?:(?:Role|Job|Position)\s*(?:Overview|Title|Summary)?\s*[:\-–]\s*)/i, '').replace(/^(?:an?|the)\s+/i, '');
        if (/^(?:CA\s*)?Freshers?$|^Qualified CAs?$/i.test(out.role)) out.role = 'CA Fresher';

        // company: a label, "X is hiring", "Join X", "at X", "Greetings from X"; never a city or a sentence scrap
        const NAME = "((?:[A-Z][\\w&.'’-]*\\.?)(?:[ \\t]+(?:[A-Z0-9][\\w&.'’-]*\\.?|&|and|of|\\(India\\))){0,5})(?:[ \\t]+\\([A-Z][A-Za-z&]{1,8}\\))?";
        const LEAD = "(?:^|\\n|[.!:–-][ \\t]+|\\d,[ \\t]+)[ \\t]*(?:Dear[ \\t]+Connections[,!]?[ \\t]*)?";
        const APPOS = "(?:,\\s+(?:a|an|the|one|with|founded|established|based|headquartered|part)\\b[^\\n]{2,110}?,)?";
        const PLACE = "(?:,?\\s+(?:Chartered\\s+Accountants?,?\\s+)?(?:in|at)\\s+[A-Z][\\w-]+(?:\\s+[A-Z][\\w-]+)?,?)?";
        const VERB = "\\s+(?:is|are)\\s+(?:currently\\s+|urgently\\s+|actively\\s+|now\\s+)?(?:[Hh]iring|HIRING|[Ll]ooking|[Ss]eeking|[Ii]nviting|[Rr]ecruiting|[Ee]xpanding|excited|growing|a|an|one)\\b";
        const pick = rx => (t.match(rx) || [])[1];
        const tries = [
            labelled(t, 'Company Name|Company|Organi[sz]ation|Firm Name|Firm|Employer|Client'),
            pipeCompany,
            pick(new RegExp('\\bWe[ \\t]+at[ \\t]+' + NAME + '[ \\t]+(?:are|is)\\b')),
            pick(new RegExp(LEAD + NAME + '[ \\t]+[-–][ \\t]+(?:[Hh]iring|HIRING|[Ww]e\\s+are\\s+hiring)\\b')),
            pick(new RegExp(LEAD + NAME + PLACE + APPOS + ',?' + VERB)),
            pick(new RegExp(LEAD + NAME + ',?\\s+(?:Chartered\\s+Accountants?,?\\s+)?(?:invites|has\\s+openings?|has\\s+an\\s+opening|announces|stands\\s+for)\\b')),
            pick(new RegExp('\\bGreetings\\s+from\\s+' + NAME)),
            pick(new RegExp('\\bJoin\\s+(?:the\\s+(?:dynamic\\s+)?(?:team|Finance\\s+team)\\s+at\\s+)?' + NAME + '(?:\\s+(?:remotely\\s+|today\\s+)?(?:as|in|at|for)\\b|[ \\t]*[!.,])')),
            labelled(t, 'About Our Company|About the Company|About Us'),
            pick(new RegExp('(?:Company\\s+(?:Description|Overview|Profile)|About\\s+Us)\\s*[:\\-–]?\\s*\\n\\s*' + NAME + '\\s+(?:is|are|was)\\b')),
            pick(new RegExp('\\b(?:career|journey)\\s+with\\s+' + NAME + '(?=[ \\t]+and\\b|[ \\t]*[,.!])')),
            pick(new RegExp('(?:^|\\n)\\s*About\\s+(?:us\\s*[:\\-–]\\s*)?' + NAME + '(?=\\s*(?:\\n|in\\s+India|[:\\-–]))')),
            pick(new RegExp('\\bat[ \\t]+' + NAME + "(?=[ \\t]*(?:[,.!\\n(]|$)|[ \\t]+(?:in|where|for|to|and|which|is)\\b)"))
        ];
        for (const raw of tries) {
            const c = trimCompany(data, raw);
            if (companyOk(data, c)) { out.company = c; break; }
        }
        if (out.to) {
            const host = out.to.split('@')[1].toLowerCase();
            if (!/^(gmail|yahoo|outlook|hotmail|rediffmail|icloud|live|proton|zoho)\./.test(host)) out.site = host;
        }
        // the role, or the team the post names, weighs most ("Profile – Internal Audit & SOX")
        out.domain = detectDomain(data, [out.role || profile, t].join('\n'));
        if (!out.role && out.domain) {
            // no post named: the team the post names, in its own words ("CA Fresher, Statutory Audit")
            const dom = data.byId[out.domain];
            const i = dom.phraseRx.findIndex(rx => rx.test(t));
            if (i >= 0) {
                const m = t.match(dom.phraseRx[i]);
                out.role = fill(data.screen.role_from_domain, { phrase: m[0].replace(/^[^A-Za-z]/, '').trim() });
            }
        }
        return out;
    }

    /**
     * The domain a role or post is for: a domain's own phrase ("Fund Accounting", "Due Diligence") counts five, an entry
     * title two plus its words, a keyword one. The role line weighs double. '' when nothing is clear.
     */
    function detectDomain(dataIn, text) {
        const data = prepare(dataIn);
        const t = String(text || '');
        if (!t.trim()) return '';
        const head = t.split('\n')[0];
        let best = '';
        let bestScore = 0;
        let second = 0;
        data.domains.forEach(dom => {
            let s = 0;
            dom.phraseRx.forEach((rx, i) => { const w = /\s/.test(dom.phrases[i]) ? 5 : 3; if (rx.test(t)) s += w; if (rx.test(head)) s += w; });
            dom.titleRx.forEach((rx, i) => { if (rx.test(t)) s += 2 + dom.titles[i].split(/\s+/).length; });
            dom.keywords.forEach(k => { if (k.rx.some(rx => rx.test(t))) s += 1; });
            if (s > bestScore) { second = bestScore; bestScore = s; best = dom.id; } else if (s > second) second = s;
        });
        // only a clear lead counts: otherwise the student's own domain is used
        return bestScore >= 5 && bestScore >= second * 1.25 + 1 ? best : '';
    }

    // ---------------------------------------------------------------- picking the two lines

    /**
     * Scores each CV line against the role: keywords of the role's domain that the post also names count most, then
     * the domain's other keywords, then plain words shared with the role and post, then a number (proof).
     */
    function scoreLines(dataIn, lines, target) {
        const data = prepare(dataIn);
        const dom = data.byId[target.domain] || null;
        const targetText = [target.role, target.post].join('\n');
        const targetStems = stems(targetText);
        const postKw = new Map();
        if (dom) dom.keywords.forEach(k => {
            for (const rx of k.rx) { const m = targetText.match(rx); if (m) { postKw.set(k.id, m[0].trim()); break; } }
        });
        return lines.map((line, order) => {
            let score = 0;
            const hits = [];
            if (dom) dom.keywords.forEach(k => {
                let lineText = '';
                for (const rx of k.rx) { const m = line.text.match(rx); if (m) { lineText = m[0].trim(); break; } }
                if (lineText) {
                    score += postKw.has(k.id) ? 4 : 1.5;
                    hits.push({ id: k.id, t: k.t, r: k.r, a: k.a, inPost: postKw.has(k.id), postText: postKw.get(k.id) || '', lineText });
                }
            });
            let shared = 0;
            stems(line.text).forEach(s => { if (targetStems.has(s)) shared += 1; });
            score += Math.min(shared, 6);
            if (/\d/.test(line.text)) score += 0.5;
            if (verbFirst(data, line.text)) score += 1; // a line that says what was done reads as a sentence
            if (countWords(line.text) > 40) score -= 1;
            if (line.kind === 'sim') score *= 0.8;
            return Object.assign({}, line, { score: Math.round(score * 100) / 100, hits, order });
        });
    }

    /** Does the line open with what was done ("Tested", "Prepared", "Ran")? */
    function verbFirst(dataIn, text) {
        const data = prepare(dataIn);
        const first = (String(text || '').match(/^[A-Za-z]+/) || [''])[0];
        return Boolean(first) && (/[a-z]ed$/i.test(first) || data.pastVerbs.has(first.toLowerCase())) &&
            !/^(Based|Need|Seed|Speed|Shed|Red|Articled|Qualified|Certified|Chartered|Detailed|Advanced|Limited|Listed|Related|Integrated|Unaudited)$/i.test(first);
    }

    /**
     * The CV line as a sentence of the mail: "I tested ..." when it opens with a past-tense verb. A line that does not
     * stands as written after one plain lead-in ("During my articleship: Statutory audit of 6 listed companies.").
     */
    function lineSentence(dataIn, line, second, bare, plainBefore) {
        const data = prepare(dataIn);
        const m = data.mail;
        const text = line.text.replace(/\s*[.;:]\s*$/, '');
        const first = (text.match(/^[A-Za-z]+/) || [''])[0];
        const verb = verbFirst(data, text);
        const rest = verb ? first.toLowerCase() + text.slice(first.length) : '';
        if (!verb && bare) return endStop(text);
        if (line.kind === 'sim') return verb ? endStop(fill(m.line_sim, { rest })) : endStop(fill(plainBefore ? m.line_plain_also : m.line_plain_sim, { line: text }));
        if (!verb) {
            if (plainBefore) return endStop(fill(m.line_plain_also, { line: text }));
            const lead = line.kind === 'project' ? m.line_plain_project : line.art === false ? m.line_plain_job : m.line_plain_art;
            return endStop(fill(lead, { line: text }));
        }
        return endStop(second ? fill(m.line_also, { rest }) : 'I ' + rest);
    }

    /** The line up to its own first ";" (then ":"), when that part still says something (8 words or more). */
    function cutLine(line) {
        for (const sep of [';', ':']) {
            const at = line.text.indexOf(sep);
            if (at > 0) {
                const head = line.text.slice(0, at).trim();
                if (countWords(head) >= 8) return Object.assign({}, line, { text: head, cut: true });
            }
        }
        return null;
    }

    // ---------------------------------------------------------------- dates

    function parseIso(iso) {
        const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!m) return null;
        const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
        return Number.isNaN(d.getTime()) ? null : d;
    }

    function toIso(d) {
        return d.toISOString().slice(0, 10);
    }

    /** Monday to Friday only (house rule 5: working days). A weekend start counts from the next Monday. */
    function addWorkingDays(iso, n) {
        const d = parseIso(iso);
        if (!d) throw new Error('Bad date: ' + iso);
        let left = n;
        while (left > 0) {
            d.setUTCDate(d.getUTCDate() + 1);
            const day = d.getUTCDay();
            if (day !== 0 && day !== 6) left -= 1;
        }
        return toIso(d);
    }

    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    function dayMonth(iso) {
        const d = parseIso(iso);
        return d ? `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` : '';
    }

    function shortDate(iso) {
        const d = parseIso(iso);
        return d ? `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}` : '';
    }

    function todayIso(now) {
        const d = now ? new Date(now) : new Date();
        // India time: a mail written at 1 am IST is that day's mail.
        const ist = new Date(d.getTime() + 330 * 60000);
        return ist.toISOString().slice(0, 10);
    }

    // ---------------------------------------------------------------- the personal line

    /**
     * The one line the student writes. Refused when empty, too short or long, stock, copied from the CV, or the same
     * line already used for another company. Returns '' when fine, else the error key and values.
     */
    function checkLine(dataIn, line, ctx) {
        const data = prepare(dataIn);
        const c = ctx || {};
        const t = plain(line);
        if (!t) return { key: 'line_empty' };
        const n = countWords(t);
        if (n < 6) return { key: 'line_short' };
        if (n > 40) return { key: 'line_long' };
        if (data.stockRx.some(rx => rx.test(t))) return { key: 'line_stock' };
        const nt = norm(t);
        const sameTarget = h => norm(h.company) === norm(c.company) && norm(h.role) === norm(c.role);
        const used = (c.history || []).find(h => norm(h.line) === nt && !sameTarget(h));
        if (used) return { key: 'line_repeat', values: { company: used.company || used.role || 'another company' } };
        if (c.cvLines && c.cvLines.some(l => norm(l.text) === nt.replace(/^i /, '') || norm(l.text) === nt)) return { key: 'line_from_cv' };
        // one word making up half the line is no line ("asdf asdf asdf ...")
        const toks = t.toLowerCase().split(/\s+/).filter(Boolean);
        const most = Math.max.apply(null, Object.values(toks.reduce((a, w) => { a[w] = (a[w] || 0) + 1; return a; }, {})));
        if (most > toks.length / 2) return { key: 'line_stock' };
        // the line must hold a detail only this team has: its name or city as typed above, a number, or a name or
        // acronym after the first word ("Pune", "SOX", "ESOP", "Ind AS")
        const words = t.split(/\s+/);
        const named = w => w.length >= 3 && new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(t);
        const fromCompany = String(c.company || '').split(/\s+/).some(w => w.length >= 4 && !/^(?:india|private|limited|group|company)$/i.test(w) && named(w));
        const fromCity = String(c.city || '').trim() && named(String(c.city).trim());
        const capital = words.slice(1).some(w => /^[A-Z][A-Za-z0-9&'’-]+/.test(w) && !/^I(?:'m|’m)?$/.test(w));
        if (!fromCompany && !fromCity && !/\d/.test(t) && !capital) return { key: 'line_stock' };
        return null;
    }

    // ---------------------------------------------------------------- the result and the joining date

    function examIndex(exam) {
        const e = examOf(exam);
        if (!e) return null;
        const [month, year] = e.full.split(' ');
        return Number(year) * 12 + MONTHS.indexOf(month);
    }

    /**
     * The result line must be true on the day the mail is written: an exam month is needed (never guessed), "cleared"
     * only for a sitting whose result ICAI has declared (data.status.declared), "awaited" only for
     * one it has not. If the data has not been updated, a sitting opens itself `open_after_days` after its month starts.
     */
    function checkStatus(dataIn, input, today) {
        const data = prepare(dataIn);
        const S = data.status;
        const exam = String((input && input.exam) || '').trim();
        if (!exam) return { key: 'exam' };
        const e = examOf(exam);
        if (!e) return { key: 'exam_bad' };
        const result = input && input.result;
        if (!result) return { key: 'result' };
        const at = examIndex(e.full);
        const latest = Math.max.apply(null, (S.declared || []).map(examIndex).filter(n => n != null));
        const t = parseIso(today || todayIso());
        // a month not reached yet was not written; from the first listed sitting on, only real sitting months count
        if (t && at > t.getUTCFullYear() * 12 + t.getUTCMonth()) return { key: 'exam_future', values: { exam: e.full } };
        const since = examIndex(S.sittings_since);
        const listed = (S.sittings || []).map(examIndex).filter(n => n != null);
        const lastListed = listed.length ? Math.max.apply(null, listed) : null;
        // the list is checked only up to its last sitting: a later month, once reached, is taken as the student says
        if (since != null && at >= since && lastListed != null && at <= lastListed && !listed.includes(at)) return { key: 'exam_not_sitting', values: { exam: e.full } };
        const monthStart = new Date(Date.UTC(Math.floor(at / 12), at % 12, 1));
        const aged = t && (t - monthStart) / 86400000 > (S.open_after_days || 100);
        const declared = at <= latest || aged;
        if (result !== 'awaited' && !declared) return { key: 'exam_not_declared', values: { exam: e.full } };
        if (result === 'awaited' && declared) return { key: 'exam_declared', values: { exam: e.full } };
        return null;
    }

    /**
     * The joining date in the student's words, in one of three forms: "I can join immediately." (an "immediately" word,
     * alone or with "joining"/"available"), "I can join after my result." (a value starting after/within/in/once/post/
     * before/by/any time, or "immediately" followed by more words), "I can join from 2 February." (a day or a month).
     * Anything else, or a value with "not", is refused (bad: true): the student writes a date.
     */
    function joinBits(dataIn, join) {
        const data = prepare(dataIn);
        const M = data.mail;
        const j = plain(join).replace(/[.!]+$/, '');
        if (!j) return { line: '', subject: '' };
        const low = j.toLowerCase();
        if (/\bnot\b|n't\b/.test(low)) return { line: '', subject: '', bad: true };
        const nowWord = '(?:immediate|immediately|now|asap|right away|at once)';
        if (new RegExp('^(?:available\\s+)?' + nowWord + '(?:\\s+(?:joining|joiner|available))?$').test(low)) return { line: M.join_now, subject: M.subject_join_now };
        const phraseForm = new RegExp('^(?:' + nowWord + '\\s+\\S|after\\b|within\\b|in\\s+\\d|once\\b|post\\b|before\\b|by\\b|any\\s*time\\b)').test(low);
        if (phraseForm) {
            const words = j[0].toLowerCase() + j.slice(1);
            return { line: fill(M.join_phrase, { join: words }), subject: fill(M.subject_join_phrase, { join: words }) };
        }
        const dated = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/i.test(j) || /\b\d{1,2}[\/.-]\d{1,2}(?:[\/.-]\d{2,4})?\b/.test(j);
        if (dated) return { line: fill(M.join_from, { join: j }), subject: fill(M.subject_join_from, { join: j }) };
        return { line: '', subject: '', bad: true };
    }

    /** A term as it sits mid-sentence: names and capital words kept, an ordinary first word lower-cased. */
    function midSentence(dataIn, term) {
        const data = prepare(dataIn);
        const t = String(term || '').split(/\s*[,/]\s*/)[0].trim();
        if ((data.properTerms || []).some(p => t.toLowerCase().startsWith(p.toLowerCase()))) return t;
        return /^[A-Z][a-z]+(\s|-|$)/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
    }

    // ---------------------------------------------------------------- building the mail

    function joinParts(parts) {
        return parts.filter(p => p && String(p).trim()).join(' | ');
    }

    /** All three mails for one input. Pure: the same input always gives the same mails. */
    function buildMail(dataIn, raw) {
        const data = prepare(dataIn);
        const M = data.mail;
        const F = data.followups;
        const S = data.status;
        const input = Object.assign({ mode: 'posted', role: '', company: '', name: '', to: '', city: '', jobId: '', post: '', result: '', exam: '', join: '', line: '', pick: null, today: todayIso() }, raw || {});
        const cv = input.cv || {};
        const role = plain(input.role);
        const company = plain(input.company);
        const name = plain(input.name);
        const city = plain(input.city);
        const jobId = plain(input.jobId);
        const join = plain(input.join);
        const posted = input.mode !== 'cold';
        const domain = input.domain || detectDomain(data, [role, input.post].join('\n')) || cv.fresherDomain || input.fallbackDomain || '';
        const dom = data.byId[domain] || null;
        const art = articleshipFromCv(cv);
        const targetDomain = input.domain || detectDomain(data, [role, input.post].join('\n'));
        const area = targetDomain && data.byId[targetDomain] ? phrase(data.byId[targetDomain].name) : (art && art.area) || (dom ? phrase(dom.name) : '');
        // the exam is never guessed: without one the mail carries a bracket, and the page refuses to write
        const exam = examOf(input.exam) || { full: '[month and year]', short: '[month and year]' };
        const statusKey = input.result === 'awaited' && input.groups === 'one' ? 'awaited_one' : (input.result || 'cleared');
        const status = fill(S[statusKey] || S.cleared, { exam: exam.full });
        const statusShort = fill(/^awaited/.test(statusKey) ? S.subject_awaited : S.subject_cleared, { examShort: exam.short });
        const jb = joinBits(data, join);

        // the lines
        const all = cvLines(cv);
        const scored = scoreLines(data, all, { domain, role, post: input.post });
        const ranked = scored.slice().sort((a, b) => b.score - a.score || a.order - b.order);
        let chosen;
        if (Array.isArray(input.pick) && input.pick.length) {
            chosen = input.pick.map(id => scored.find(l => l.id === id)).filter(Boolean).slice(0, 2);
        } else {
            chosen = [];
            if (ranked.length) {
                chosen.push(ranked[0]);
                const other = ranked.slice(1).find(l => l.block !== ranked[0].block && l.score >= ranked[0].score * 0.85);
                const next = other || ranked[1];
                if (next) chosen.push(next);
            }
        }

        const greeting = name ? fill(M.greeting_named, { name }) : M.greeting_inbox;
        const personal = endStop(capFirst(plain(input.line)));
        let p1;
        if (posted) {
            const where = company && city ? fill(M.posted_where_company_city, { company, city }) : company ? fill(M.posted_where_company, { company }) : city ? fill(M.posted_where_city, { city }) : '';
            p1 = [fill(M.posted_open, { role: role || 'CA fresher', where, jobRef: jobId ? fill(M.posted_job_ref, { jobId }) : '' }), personal].join(' ');
        } else if (name) {
            p1 = [personal, M.named_ask].join(' ');
        } else {
            p1 = [fill(M.inbox_open, { company: company || 'your company', area: area || 'your team', cityPart: city ? fill(M.inbox_city, { city }) : '' }), personal].join(' ');
        }
        let p2 = status;
        if (art && (art.firm || art.area)) {
            const cityPart = art.city ? fill(M.art_city, { city: art.city }) : '';
            p2 += ' ' + (!art.firm ? fill(M.art_area_only, { area: art.area, cityPart })
                : art.area ? fill(M.art_full, { area: art.area, firm: art.firm, cityPart }) : fill(M.art_no_area, { firm: art.firm, cityPart }))
                .replace(/\.\.$/, '.'); // "& Co." at the end of the sentence keeps one full stop
        }
        const closeFull = posted ? (join ? fill(M.close_posted_join, { joinLine: jb.line }) : M.close_posted)
            : name ? M.close_named : (join ? fill(M.close_inbox_join, { joinLine: jb.line }) : M.close_inbox);
        const closeShort = posted ? (join ? fill(M.close_posted_join_short, { joinLine: jb.line }) : M.close_posted_short)
            : name ? M.close_named : (join ? fill(M.close_inbox_join_short, { joinLine: jb.line }) : M.close_posted_short);
        const p = cv.personal || {};
        const contact = [p.phone, p.linkedin || p.email].map(plain).filter(v => v && v !== '+91').join(' | ');
        const signature = [M.signoff, plain(p.name) || '[Your name]', contact].filter(Boolean).join('\n');

        const compose = (lines, close) => {
            const p3 = lines.map((l, i) => lineSentence(data, l, i > 0, false, i > 0 && !verbFirst(data, lines[0].text))).join(' ');
            return [greeting, p1, p2, p3, close, signature].filter(Boolean).join('\n\n');
        };
        const fits = b => mailWords(b) <= data.maxWords;
        let body = compose(chosen, closeFull);
        let trimmed = false;
        if (!fits(body)) {
            // In order: the two lines with the short close; the best pair of the top six that fits; the two lines with
            // the longer cut at its own first ";" (a prefix of the student's words); the best single line.
            const pool = ranked.slice(0, 6);
            const tries = [];
            if (chosen.length === 2) tries.push([chosen, closeShort]);
            if (!input.pick) {
                for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) tries.push([[pool[i], pool[j]], closeShort]);
            }
            if (chosen.length === 2) {
                const longer = countWords(chosen[0].text) >= countWords(chosen[1].text) ? 0 : 1;
                const cut = cutLine(chosen[longer]);
                if (cut) { const pair = chosen.slice(); pair[longer] = cut; tries.push([pair, closeShort]); }
                const cutBoth = chosen.map(l => cutLine(l) || l);
                tries.push([cutBoth, closeShort]);
            }
            (input.pick ? chosen : pool).forEach(l => { tries.push([[l], closeFull]); tries.push([[l], closeShort]); });
            const hit = tries.find(([ls, c]) => fits(compose(ls, c)));
            if (hit) { chosen = hit[0]; body = compose(hit[0], hit[1]); trimmed = true; }
        }

        const subject = input.subject ? plain(input.subject)
            : posted ? joinParts([role || 'CA fresher', jobId ? 'Job ID ' + jobId : '', statusShort, city])
                : joinParts([statusShort, dom ? dom.name : area ? capFirst(area) : '', jb.subject]);

        // follow-ups: the next lines of the CV give each its one new line
        const sentOn = input.today;
        const f1On = addWorkingDays(sentOn, data.followUpDays[0]);
        const f2On = addWorkingDays(f1On, data.followUpDays[1]);
        const spare = ranked.filter(l => !chosen.some(c => c.id === l.id) && l.score > 0);
        // second follow-up: the next spare line that answers a keyword the post names, else any keyword of the domain
        // the lead-in names a keyword only when it is the post's own word, or one of the domain's top eight work words
        // (never a tool such as Excel, never a side duty such as TDS in a reporting role)
        const rest2 = spare.slice(1);
        const topHit = l => l.hits.find(h => h.r <= 8 && !/^(Tools|Compliance)$/.test(h.a || ''));
        const f2Line = rest2.find(l => l.hits.some(h => h.inPost)) || rest2.find(topHit) || rest2[0] || null;
        // "Your post asks for X:" only when the line itself says X (word stems); "On X:" names the line's own words
        const saysIt = (l, words) => { const ls = stems(l.text); const ws = [...stems(words)]; return ws.length > 0 && ws.every(w => ls.has(w)); };
        const postHit = f2Line ? f2Line.hits.find(h => h.inPost && !/^(Tools)$/.test(h.a || '') && saysIt(f2Line, h.postText)) : null;
        const domHit = f2Line && !postHit ? topHit(f2Line) : null;
        let domTerm = '';
        if (domHit) {
            const named = midSentence(data, domHit.t);
            const own = String(domHit.lineText || '');
            domTerm = saysIt(f2Line, named) ? named : (own && !/(?:ed|ing)$/i.test(own) ? midSentence(data, own) : '');
        }
        const f1New = spare[0] ? fill(F.f1_new_work, { line: lineSentence(data, spare[0], false, true) }) : F.f1_new_blank;
        let f2New = F.f2_new_blank;
        if (f2Line) {
            const line = lineSentence(data, f2Line, false, true);
            f2New = postHit ? fill(F.f2_new_post, { term: midSentence(data, postHit.postText || postHit.t), line })
                : domTerm ? fill(F.f2_new_work, { term: domTerm, line })
                    : fill(F.f2_new_more, { line });
        }
        const sent = dayMonth(sentOn);
        const f1Open = posted ? fill(F.f1_posted, { role: role || 'the CA fresher role', jobRef: jobId ? fill(F.f1_job_ref, { jobId }) : '', sent })
            : fill(F.f1_cold, { sent, area: area || 'your team' });
        const f1 = [greeting, f1Open, f1New, join ? fill(F.f1_close_join, { joinLine: jb.line }) : F.f1_close, signature].join('\n\n');
        const f2Open = posted ? fill(F.f2_open_posted, { role: role || 'the CA fresher role', jobRef2: jobId ? fill(F.f2_job_ref, { jobId }) : '' })
            : fill(F.f2_open_cold, { area: area || 'your team' });
        const f2 = [greeting, f2Open, f2New, F.f2_close, signature].join('\n\n');

        return {
            subject, body, words: mailWords(body), over: mailWords(body) > data.maxWords, trimmed,
            domain, chosen: chosen.map(l => l.id), used: chosen.map(l => ({ id: l.id, text: l.text, kind: l.kind, cut: Boolean(l.cut) })), candidates: ranked,
            followups: [{ on: f1On, body: f1 }, { on: f2On, body: f2 }],
            sentOn, brackets: /\[[^\]]+\]/.test([body, f1, f2].join('\n'))
        };
    }

    // ---------------------------------------------------------------- hand-offs

    function gmailUrl(to, subject, body) {
        const q = [['view', 'cm'], ['fs', '1'], ['to', to || ''], ['su', subject || ''], ['body', body || '']];
        return 'https://mail.google.com/mail/?' + q.map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
    }

    function mailtoUrl(to, subject, body) {
        return 'mailto:' + encodeURIComponent(to || '').replace(/%40/g, '@') + '?subject=' + encodeURIComponent(subject || '') +
            '&body=' + encodeURIComponent(String(body || '').replace(/\r?\n/g, '\r\n'));
    }

    function validMail(value) {
        return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(String(value || '').trim());
    }

    /** A saved mail sent on another day: both follow-up dates and the "on 25 November" line move with it. */
    function redate(dataIn, entry, sentOn) {
        const data = prepare(dataIn);
        if (!parseIso(sentOn)) return entry;
        const f1On = addWorkingDays(sentOn, data.followUpDays[0]);
        const f2On = addWorkingDays(f1On, data.followUpDays[1]);
        const from = 'on ' + dayMonth(entry.sentOn);
        const to = 'on ' + dayMonth(sentOn);
        const ons = [f1On, f2On];
        return Object.assign({}, entry, {
            sentOn, sentEdited: true,
            followups: entry.followups.map((f, i) => ({ on: ons[i], body: String(f.body).split(from).join(to) }))
        });
    }

    /** One Automail row, in the order of data.automailHeaders. */
    function automailRow(dataIn, entry) {
        const data = prepare(dataIn);
        const dom = data.byId[entry.domain];
        const map = {
            'Company': entry.company, 'Email ID': entry.to, 'Name': entry.name, 'Role': entry.role, 'Job ID': entry.jobId,
            'City': entry.city, 'Domain': dom ? dom.name : '', 'Subject': entry.subject, 'Mail': entry.body,
            'First follow-up on': entry.followups[0].on, 'First follow-up': inThread(data, entry.followups[0].body),
            'Second follow-up on': entry.followups[1].on, 'Second follow-up': inThread(data, entry.followups[1].body),
            'Why this team': entry.line, 'Written on': entry.sentOn
        };
        return data.automailHeaders.map(h => (map[h] == null ? '' : String(map[h])));
    }

    /** Automail sends follow-ups as text replies in the thread, so "attached again" becomes "with my first mail, below". */
    function inThread(dataIn, body) {
        const data = prepare(dataIn);
        return String(body || '').split('My CV is attached again.').join(data.followups.cv_in_thread);
    }

    /** Tab-separated, each cell quoted (Google Sheets keeps the line breaks inside a quoted cell). */
    function rowTsv(cells) {
        return cells.map(c => (/[\t\n"]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join('\t');
    }

    function rowHtml(cells) {
        return '<table><tr>' + cells.map(c => '<td>' + esc(c).replace(/\n/g, '<br>') + '</td>').join('') + '</tr></table>';
    }

    // ---------------------------------------------------------------- the saved CVs

    function readJson(storage, key) {
        try { const raw = storage && storage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (_) { return null; }
    }

    /** The student's CVs: the Builder's latest draft first, then its named copies (newest first). */
    function loadCvs(opts) {
        const o = opts || {};
        const out = [];
        let draft = o.draftStore ? (o.draftStore.get() || {}).cv : null;
        if (!draft) {
            // the store not open yet on a slow phone: the device copy the CV Builder keeps under the same key
            const env = readJson(o.storage, 'msc.fresher.' + CV_TOOL);
            draft = env && env.data && env.data.cv ? env.data.cv : null;
        }
        const hasText = cv => cv && cvLines(cv).length > 0;
        if (hasText(draft)) out.push({ id: 'current', title: '', cv: draft });
        const env = readJson(o.storage, CV_HISTORY_KEY);
        const items = (env && env.data && Array.isArray(env.data.items)) ? env.data.items : [];
        items.slice().sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))).forEach(item => {
            if (item && item.source === 'copy' && hasText(item.data)) out.push({ id: 'h' + item.id, title: plain(item.title) || 'CV', cv: item.data });
        });
        return out;
    }

    // ---------------------------------------------------------------- the page

    function iconDot() { return '<span class="cm-dot" aria-hidden="true"></span>'; }

    function render(model) {
        const t = model.data.screen;
        const n = model.state.mails.length;
        return `<div class="ap-hero cm-hero">
  <a class="cm-back" href="${COURSE_DAY3}">‹ ${esc(t.back)}</a>
  <h1 class="ap-title">${esc(t.h1_before)} <span class="ap-mark">${esc(t.h1_mark)}</span></h1>
  <p class="ap-lede">${esc(t.lede)}</p>
</div>
<div class="cm-tabs" role="tablist">
  <button type="button" role="tab" class="cm-tab is-on" data-view="write" aria-selected="true">${esc(t.tab_write)}</button>
  <button type="button" role="tab" class="cm-tab" data-view="saved" aria-selected="false">${esc(t.tab_saved)}${n ? ' (' + n + ')' : ''}</button>
</div>
<div id="cm-write">${renderForm(model)}<div id="cm-out"></div></div>
<div id="cm-saved" hidden></div>`;
    }

    function field(id, label, value, ph, attrs) {
        return `<label class="cm-label" for="${id}">${esc(label)}</label><input class="cm-input" id="${id}" name="${id}" value="${esc(value)}" placeholder="${esc(ph)}" ${attrs || ''}>`;
    }

    function renderForm(model) {
        const t = model.data.screen;
        const f = model.form;
        const cvs = model.cvs;
        const cvBlock = cvs.length ? `<label class="cm-label" for="cm-cv">${esc(t.cv_pick)}</label>
<select class="cm-input" id="cm-cv">${cvs.map(c => `<option value="${esc(c.id)}"${c.id === f.cv ? ' selected' : ''}>${esc(c.id === 'current' ? t.cv_current : c.id === 'pasted' ? t.cv_pasted : fill(t.cv_copy, { title: c.title }))}</option>`).join('')}</select>`
            : `<p class="cm-note">${esc(t.cv_none)}</p><p><a class="ap-btn is-secondary cm-small" href="${CV_BUILDER_URL}">${esc(t.cv_builder)}</a></p>`;
        const chip = (val, label) => `<button type="button" class="cm-chip${f.result === val ? ' is-on' : ''}" data-result="${val}" aria-pressed="${f.result === val}">${esc(label)}</button>`;
        const seg = (val, label) => `<button type="button" class="cm-seg${f.mode === val ? ' is-on' : ''}" data-mode="${val}" aria-pressed="${f.mode === val}">${esc(label)}</button>`;
        return `<form id="cm-form" class="cm-form" novalidate autocomplete="off">
<section class="ap-card cm-card">
  <h2 class="cm-h2">${iconDot()}${esc(t.step_who)}</h2>
  <div class="cm-segs">${seg('posted', t.opening_posted)}${seg('cold', t.opening_cold)}</div>
  <details class="cm-paste"${f.post ? ' open' : ''}><summary>${esc(t.paste_open)}</summary>
    <label class="cm-label" for="cm-post">${esc(t.paste_label)}</label>
    <textarea class="cm-input cm-post" id="cm-post" rows="5" placeholder="${esc(t.paste_hint)}">${esc(f.post)}</textarea>
    <p class="cm-found" id="cm-found" aria-live="polite"></p>
  </details>
  <div class="cm-grid">
    <div class="cm-f">${field('cm-role', t.role, f.role, t.role_ph)}</div>
    <div class="cm-f">${field('cm-company', t.company, f.company, t.company_ph)}</div>
    <div class="cm-f">${field('cm-name', t.name, f.name, t.name_ph)}</div>
    <div class="cm-f">${field('cm-to', t.to, f.to, t.to_ph, 'type="email" inputmode="email" autocapitalize="off"')}</div>
    <div class="cm-f">${field('cm-city', t.city, f.city, t.city_ph)}</div>
    <div class="cm-f cm-only-posted">${field('cm-jobid', t.job_id, f.jobId, t.job_id_ph)}</div>
  </div>
</section>
<section class="ap-card cm-card">
  <h2 class="cm-h2">${iconDot()}${esc(t.step_cv)}</h2>
  ${cvBlock}
  <details class="cm-paste"${f.cvText && !cvs.length ? ' open' : ''}${f.cvText ? ' open' : ''}><summary>${esc(t.cv_paste_option)}</summary>
    <label class="cm-label" for="cm-cvtext">${esc(t.cv_paste_label)}</label>
    <textarea class="cm-input" id="cm-cvtext" rows="5" placeholder="${esc(t.cv_paste_hint)}">${esc(f.cvText)}</textarea>
  </details>
  <p class="cm-label">${esc(t.result)}</p>
  <div class="cm-chips">${chip('cleared_first', t.result_cleared_first)}${chip('cleared', t.result_cleared)}${chip('awaited', t.result_awaited)}</div>
  <div class="cm-chips cm-groups" id="cm-groups"${f.result === 'awaited' ? '' : ' hidden'}>${['both', 'one'].map(g => `<button type="button" class="cm-chip cm-chip-sm${(f.groups || 'both') === g ? ' is-on' : ''}" data-groups="${g}" aria-pressed="${(f.groups || 'both') === g}">${esc(g === 'both' ? t.result_both : t.result_one)}</button>`).join('')}</div>
  <div class="cm-grid">
    <div class="cm-f">${field('cm-exam', t.exam, f.exam, t.exam_ph)}</div>
    <div class="cm-f">${field('cm-join', t.join, f.join, t.join_ph)}</div>
  </div>
</section>
<section class="ap-card cm-card">
  <h2 class="cm-h2">${iconDot()}${esc(t.step_line)}</h2>
  <label class="cm-label" for="cm-line">${esc(t.line_label)}</label>
  <textarea class="cm-input cm-line" id="cm-line" rows="3" placeholder="${esc(t.line_ph)}">${esc(f.line)}</textarea>
  <p class="cm-hint">${esc(t.line_hint)}</p>
</section>
<p class="cm-error" id="cm-error" role="alert" hidden></p>
<button type="submit" class="ap-btn is-block cm-go">${esc(t.write)}</button>
</form>`;
    }

    function renderOut(model) {
        const t = model.data.screen;
        const r = model.result;
        if (!r) return '';
        const f = model.form;
        const words = r.words;
        const over = words > model.data.maxWords;
        const already = model.state.mails.find(m => f.to && m.to && m.to.toLowerCase() === f.to.toLowerCase() && m.id !== model.savedId);
        const chosen = r.used;
        const saveLabel = model.trackerLive ? (model.savedId ? t.tracked : t.track) : (model.savedId ? t.saved : t.save);
        const pointer = (row, title, day, text) => (model.isLive(title, day) ? `<p class="cm-pointer">${esc(text)}</p>` : '');
        return `<section class="ap-card cm-card cm-result" id="cm-result" tabindex="-1">
  <h2 class="cm-h2">${esc(t.out_h)}</h2>
  ${already ? `<p class="cm-warn">${esc(fill(t.again_warn, { date: dayMonth(already.sentOn) }))}</p>` : ''}
  <label class="cm-label" for="cm-subject">${esc(t.subject)}</label>
  <textarea class="cm-input cm-subject cm-auto" id="cm-subject" rows="2">${esc(model.subject)}</textarea>
  <label class="cm-label" for="cm-body">${esc(t.mail)}</label>
  <textarea class="cm-input cm-body cm-auto" id="cm-body" rows="16">${esc(model.body)}</textarea>
  <p class="cm-count${over ? ' is-over' : ''}" id="cm-count">${esc(fill(over ? t.words_over : t.words, { n: words }))}</p>
  ${/\[[^\]]+\]/.test(model.body) ? `<p class="cm-warn">${esc(t.fill_brackets)}</p>` : ''}
  <div class="cm-actions">
    <a class="ap-btn cm-gmail" id="cm-gmail" href="${esc(gmailUrl(f.to, model.subject, model.body))}" target="_blank" rel="noopener">${esc(t.gmail)}</a>
    <a class="ap-btn is-secondary" id="cm-mailto" href="${esc(mailtoUrl(f.to, model.subject, model.body))}">${esc(t.mailapp)}</a>
    <button type="button" class="ap-btn is-secondary" data-copy="main">${esc(t.copy)}</button>
  </div>
  <p class="cm-note">${esc(t.attach)}</p>
  <div class="cm-actions">
    <button type="button" class="ap-btn is-secondary${model.savedId ? ' is-done' : ''}" id="cm-save" aria-pressed="${Boolean(model.savedId)}">${esc(saveLabel)}</button>
    ${model.data.automailReady && model.isLive('Automail', 3) ? `<button type="button" class="ap-btn is-secondary" id="cm-automail">${esc(t.automail)}</button>` : ''}
  </div>
  <p class="cm-toast" id="cm-toast" aria-live="polite"></p>
  <div class="cm-lines">
    <p class="cm-label">${esc(t.lines_h)} <button type="button" class="cm-link" id="cm-change">${esc(t.lines_change)}</button></p>
    <ul class="cm-chosen">${chosen.map(c => `<li>${esc(c.text)}</li>`).join('')}</ul>
    ${chosen.some(c => !verbFirst(model.data, c.text)) ? `<p class="cm-hint cm-notverb">${esc(t.lines_not_verb)}</p>` : ''}
    <div class="cm-pick" id="cm-pick" hidden>
      <p class="cm-hint">${esc(t.lines_pick)}</p>
      ${r.candidates.slice(0, 8).map(c => `<label class="cm-opt"><input type="checkbox" value="${esc(c.id)}"${r.chosen.includes(c.id) ? ' checked' : ''}> <span>${esc(c.text)}</span></label>`).join('')}
      <button type="button" class="ap-btn is-secondary cm-small" id="cm-use">${esc(t.lines_done)}</button>
    </div>
  </div>
</section>
<section class="ap-card cm-card cm-fus">
  <h2 class="cm-h2">${esc(t.fu_h)}</h2>
  <p class="cm-hint">${esc(t.fu_how)}</p>
  ${model.followups.map((fu, i) => `<div class="cm-fu">
    <p class="cm-fu-h">${esc(fill(i ? t.fu2 : t.fu1, { date: shortDate(fu.on) }))}</p>
    ${/\[[^\]]+\]/.test(fu.body) ? `<p class="cm-warn">${esc(t.fill_brackets_fu)}</p>` : ''}
    <textarea class="cm-input cm-fu-body cm-auto" data-fu="${i}" rows="9">${esc(fu.body)}</textarea>
    <button type="button" class="ap-btn is-secondary cm-small" data-copy="fu${i}">${esc(t.copy)}</button>
  </div>`).join('')}
</section>
${pointer('3.7', 'HR Mail IDs by Domain and City', 3, t.pointer_ids)}${pointer('3.5', 'Application Mails', 3, t.pointer_mails)}${pointer('3.6', 'Follow-up Mails', 3, t.pointer_followups)}
<p class="cm-hoja">${esc(t.hoja)}</p>`;
    }

    function renderSaved(model) {
        const t = model.data.screen;
        const list = model.state.mails.slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
        if (!list.length) return `<p class="ap-card cm-none">${esc(t.saved_empty)}</p>`;
        const today = model.today;
        return list.map(m => {
            const next = m.followups.find(fu => fu.on >= today);
            const label = next ? fill(t.saved_next, { date: shortDate(next.on) }) : t.saved_done;
            return `<details class="ap-card cm-saved-item" data-id="${esc(m.id)}">
  <summary><span class="cm-saved-co">${esc(m.company || m.role || m.to)}</span><span class="cm-saved-meta">${esc(m.role && m.company ? m.role + ' · ' : '')}${esc(fill(m.sentEdited ? t.saved_sent_edited : t.saved_sent, { date: shortDate(m.sentOn) }))} · <strong>${esc(label)}</strong></span></summary>
  <label class="cm-label" for="cm-sent-${esc(m.id)}">${esc(t.saved_sent_on)}</label>
  <input class="cm-input cm-date" type="date" id="cm-sent-${esc(m.id)}" data-sent="${esc(m.id)}" value="${esc(m.sentOn)}">
  <p class="cm-label">${esc(t.subject)}</p><p class="cm-saved-sub">${esc(m.subject)}</p>
  <pre class="cm-pre">${esc(m.body)}</pre>
  <div class="cm-actions"><button type="button" class="ap-btn is-secondary cm-small" data-scopy="${esc(m.id)}:main">${esc(t.copy)}</button>
  <a class="ap-btn is-secondary cm-small" href="${esc(gmailUrl(m.to, m.subject, m.body))}" target="_blank" rel="noopener">${esc(t.gmail)}</a></div>
  ${m.followups.map((fu, i) => `<p class="cm-fu-h">${esc(fill(i ? t.fu2 : t.fu1, { date: shortDate(fu.on) }))}</p><pre class="cm-pre">${esc(fu.body)}</pre>
  <button type="button" class="ap-btn is-secondary cm-small" data-scopy="${esc(m.id)}:fu${i}">${esc(t.copy)}</button>`).join('')}
  <p class="cm-redated cm-hint" aria-live="polite"></p>
  <p><button type="button" class="cm-link" data-remove="${esc(m.id)}">${esc(t.saved_remove)}</button></p>
</details>`;
        }).join('');
    }

    async function copyText(text, html) {
        const nav = root.navigator;
        try {
            if (html && nav && nav.clipboard && typeof nav.clipboard.write === 'function' && root.ClipboardItem) {
                await nav.clipboard.write([new root.ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
                return true;
            }
            if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') { await nav.clipboard.writeText(text); return true; }
        } catch (_) { /* fall through */ }
        try {
            const doc = root.document;
            const ta = doc.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            doc.body.appendChild(ta);
            ta.select();
            const ok = doc.execCommand && doc.execCommand('copy');
            doc.body.removeChild(ta);
            return Boolean(ok);
        } catch (_) { return false; }
    }

    function readQuery(search) {
        const out = {};
        try {
            const q = new URLSearchParams(search || '');
            ['role', 'company', 'to', 'city', 'name'].forEach(k => { if (q.get(k)) out[k] = q.get(k).slice(0, 120); });
            if (q.get('jobId')) out.jobId = q.get('jobId').slice(0, 40);
            if (q.get('mode') === 'cold') out.mode = 'cold';
        } catch (_) { /* old browser */ }
        return out;
    }

    /** Mounts the page. opts: { store, draftStore, storage, progress, now, search }. */
    function mount(container, dataIn, opts) {
        const o = opts || {};
        const data = prepare(dataIn);
        const P = o.progress === undefined ? root.MSCArticleshipProgress : o.progress;
        const store = o.store || null;
        const stored = (store && store.get()) || {};
        const prefs = stored.prefs || {};
        const state = { mails: Array.isArray(stored.mails) ? stored.mails.slice() : [], lines: Array.isArray(stored.lines) ? stored.lines.slice() : [] };
        const cvs = loadCvs({ draftStore: o.draftStore, storage: o.storage === undefined ? (root.localStorage || null) : o.storage });
        // a CV pasted on an earlier visit is kept, so a student without a CV Builder draft pastes it once
        if (prefs.cvText && cvLines(cvFromText(prefs.cvText)).length) cvs.push({ id: 'pasted', title: '', cv: cvFromText(prefs.cvText) });
        const firstCv = cvs.find(c => c.id === prefs.cv) || cvs[0] || null;
        const fromCv = statusFromCv(firstCv ? firstCv.cv : null);
        const today0 = todayIso(o.now);
        // a sitting whose result is not out is "awaited", whatever the CV's own wording
        if (fromCv.exam && /^cleared/.test(fromCv.result) && checkStatus(data, fromCv, today0)) fromCv.result = 'awaited';
        const q = readQuery(o.search === undefined ? (root.location && root.location.search) : o.search);
        const model = {
            data, cvs, state, result: null, subject: '', body: '', followups: [], savedId: null,
            today: todayIso(o.now), isLive: (title, day) => (P && typeof P.isRowLive === 'function' ? P.isRowLive(title, day) : true),
            form: Object.assign({
                mode: prefs.mode === 'cold' ? 'cold' : 'posted', post: '', role: '', company: '', name: '', to: '', city: '', jobId: '',
                cv: firstCv ? firstCv.id : '', cvText: '', result: fromCv.result || prefs.result || '', exam: fromCv.exam || prefs.exam || '',
                join: prefs.join || '', line: '', pick: null, subject: '', groups: prefs.groups === 'one' ? 'one' : 'both'
            }, q)
        };
        model.trackerLive = model.isLive('Job Hunt Tracker', 0);
        model.savedCvText = prefs.cvText || '';
        container.innerHTML = render(model);
        const $ = sel => container.querySelector(sel);

        function persist() {
            if (!store) return;
            store.update(d => Object.assign(d || {}, {
                mails: state.mails.slice(-MAX_SAVED), lines: state.lines.slice(-MAX_LINES),
                prefs: { mode: model.form.mode, result: model.form.result, exam: model.form.exam, join: model.form.join, cv: model.form.cv,
                    groups: model.form.groups, cvText: String(model.savedCvText || '').slice(0, 20000) }
            }));
        }

        function showMode() {
            container.querySelectorAll('.cm-only-posted').forEach(el => { el.hidden = model.form.mode === 'cold'; });
            container.querySelectorAll('[data-mode]').forEach(b => {
                const on = b.getAttribute('data-mode') === model.form.mode;
                b.classList.toggle('is-on', on);
                b.setAttribute('aria-pressed', String(on));
            });
        }
        showMode();

        function readForm() {
            const v = id => { const el = $('#' + id); return el ? el.value.trim() : ''; };
            Object.assign(model.form, {
                post: v('cm-post'), role: v('cm-role'), company: v('cm-company'), name: v('cm-name'), to: v('cm-to'), city: v('cm-city'),
                jobId: v('cm-jobid'), cv: v('cm-cv') || model.form.cv, cvText: v('cm-cvtext'), exam: v('cm-exam'), join: v('cm-join'), line: v('cm-line')
            });
        }

        function currentCv() {
            if (model.form.cvText) return cvFromText(model.form.cvText);
            const c = cvs.find(x => x.id === model.form.cv);
            return c ? c.cv : null;
        }

        function error(key, values) {
            const el = $('#cm-error');
            if (!key) { el.hidden = true; el.textContent = ''; return; }
            el.textContent = fill(data.errors[key] || key, values);
            el.hidden = false;
            el.scrollIntoView && el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }

        /** Validates and builds. Returns the error key or null. */
        function write(keepPick) {
            readForm();
            const f = model.form;
            if (f.mode === 'posted' ? !(f.role || f.company) : !f.company) return f.mode === 'posted' ? 'role_or_company' : 'company';
            if (f.to && !validMail(f.to)) return 'to_bad';
            const cv = currentCv();
            if (!cv) return 'cv';
            const lines = cvLines(cv);
            if (!lines.length) return f.cvText || f.cv === 'pasted' ? 'cv_thin_paste' : 'cv_thin';
            const st = checkStatus(data, f, model.today);
            if (st) return st;
            if (f.join && joinBits(data, f.join).bad) return 'join_bad';
            const bad = checkLine(data, f.line, { history: state.lines, company: f.company, role: f.role, city: f.city, cvLines: lines });
            if (bad) return bad;
            const settingsDomain = P && typeof P.getMyDomain === 'function' ? (() => { try { return P.getMyDomain(); } catch (_) { return null; } })() : null;
            if (f.cvText) {
                model.savedCvText = f.cvText;
                const at = cvs.findIndex(c => c.id === 'pasted');
                const entry = { id: 'pasted', title: '', cv };
                if (at >= 0) cvs[at] = entry; else cvs.push(entry);
            }
            const r = buildMail(data, Object.assign({}, f, { cv, today: model.today, pick: keepPick ? f.pick : null, fallbackDomain: settingsDomain || '' }));
            model.result = r;
            model.subject = r.subject;
            model.body = r.body;
            model.followups = r.followups.map(x => Object.assign({}, x));
            model.savedId = null;
            const key = norm(f.line);
            state.lines = state.lines.filter(h => !(norm(h.line) === key && norm(h.company) === norm(f.company) && norm(h.role) === norm(f.role)));
            state.lines.push({ line: f.line, company: f.company, role: f.role, at: new Date(o.now || Date.now()).toISOString() });
            persist();
            return null;
        }

        function autosize(el) {
            if (!el || !el.style) return;
            el.style.height = 'auto';
            if (el.scrollHeight) el.style.height = (el.scrollHeight + 2) + 'px';
        }
        function drawOut(focus) {
            $('#cm-out').innerHTML = renderOut(model);
            container.querySelectorAll('.cm-auto').forEach(autosize);
            if (focus) { const r = $('#cm-result'); if (r) { r.focus({ preventScroll: true }); r.scrollIntoView && r.scrollIntoView({ block: 'start', behavior: 'smooth' }); } }
        }

        function refreshLinks() {
            const f = model.form;
            const g = $('#cm-gmail');
            if (g) g.setAttribute('href', gmailUrl(f.to, model.subject, model.body));
            const m = $('#cm-mailto');
            if (m) m.setAttribute('href', mailtoUrl(f.to, model.subject, model.body));
            const c = $('#cm-count');
            if (c) {
                const n = mailWords(model.body);
                const over = n > data.maxWords;
                c.textContent = fill(over ? data.screen.words_over : data.screen.words, { n });
                c.classList.toggle('is-over', over);
            }
        }

        function toast(text) {
            const el = $('#cm-toast');
            if (el) { el.textContent = text; clearTimeout(toast.t); toast.t = setTimeout(() => { el.textContent = ''; }, 4000); }
        }

        function entry() {
            const f = model.form;
            return {
                id: model.savedId || ('m' + Date.now().toString(36)), at: new Date(o.now || Date.now()).toISOString(), sentOn: model.result.sentOn,
                mode: f.mode, company: f.company, role: f.role, jobId: f.jobId, name: f.name, to: f.to, city: f.city, domain: model.result.domain,
                subject: model.subject, body: model.body, followups: model.followups.map(x => ({ on: x.on, body: x.body })), line: f.line, tracked: true
            };
        }

        function saveEntry() {
            const e = entry();
            model.savedId = e.id;
            state.mails = state.mails.filter(m => m.id !== e.id).concat([e]);
            persist();
            const tab = container.querySelector('[data-view="saved"]');
            if (tab) tab.textContent = data.screen.tab_saved + ' (' + state.mails.length + ')';
            return e;
        }

        // --- events
        let parseTimer = null;
        container.addEventListener('input', e => {
            const id = e.target && e.target.id;
            if (e.target && e.target.classList && e.target.classList.contains('cm-auto')) autosize(e.target);
            if (id === 'cm-post') {
                clearTimeout(parseTimer);
                parseTimer = setTimeout(() => {
                    const found = parsePost(data, e.target.value);
                    const got = [];
                    [['role', 'cm-role', data.screen.role], ['company', 'cm-company', data.screen.company], ['to', 'cm-to', data.screen.to], ['city', 'cm-city', data.screen.city], ['jobId', 'cm-jobid', data.screen.job_id]].forEach(([k, el, label]) => {
                        const input = $('#' + el);
                        if (found[k] && input && !input.value.trim()) { input.value = found[k]; got.push(label); }
                    });
                    model.form.subject = found.subject || '';
                    if (found.role || found.to) { model.form.mode = 'posted'; showMode(); }
                    const msg = $('#cm-found');
                    const companyEmpty = !$('#cm-company').value.trim();
                    const parts = [];
                    if (e.target.value.trim()) parts.push(got.length ? fill(data.screen.paste_found, { what: got.join(', ') }) : data.screen.paste_none);
                    if (e.target.value.trim() && companyEmpty && found.site) parts.push(fill(data.screen.paste_site, { site: found.site }));
                    if (msg) msg.textContent = parts.join(' ');
                }, 250);
            } else if (id === 'cm-body') {
                model.body = e.target.value;
                refreshLinks();
            } else if (id === 'cm-subject') {
                if (/[\r\n]/.test(e.target.value)) e.target.value = e.target.value.replace(/[\r\n]+/g, ' ');
                model.subject = e.target.value;
                refreshLinks();
            } else if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-fu')) {
                model.followups[Number(e.target.getAttribute('data-fu'))].body = e.target.value;
            }
        });
        container.addEventListener('change', e => {
            if (e.target && e.target.hasAttribute && e.target.hasAttribute('data-sent')) {
                const id = e.target.getAttribute('data-sent');
                const at = state.mails.findIndex(m => m.id === id);
                if (at >= 0 && parseIso(e.target.value)) {
                    state.mails[at] = redate(data, state.mails[at], e.target.value);
                    persist();
                    $('#cm-saved').innerHTML = renderSaved(model);
                    const d = container.querySelector(`details[data-id="${id}"]`);
                    if (d) { d.open = true; const n = d.querySelector('.cm-redated'); if (n) n.textContent = data.screen.saved_redated; }
                }
                return;
            }
            if (e.target && e.target.id === 'cm-cvtext') {
                // a pasted CV that states the exam fills the empty boxes, as a saved CV does on opening
                const st = statusFromCv(cvFromText(e.target.value));
                if (st.exam && /^cleared/.test(st.result) && checkStatus(data, st, model.today)) st.result = 'awaited';
                const exam = $('#cm-exam');
                if (st.exam && exam && !exam.value.trim()) { exam.value = st.exam; model.form.exam = st.exam; }
                if (st.result && !model.form.result) {
                    model.form.result = st.result;
                    container.querySelectorAll('[data-result]').forEach(b => { const on = b.getAttribute('data-result') === st.result; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
                    const g = $('#cm-groups');
                    if (g) g.hidden = st.result !== 'awaited';
                }
                return;
            }
            if (e.target && e.target.id === 'cm-cv') {
                model.form.cv = e.target.value;
                const c = cvs.find(x => x.id === e.target.value);
                const st = statusFromCv(c && c.cv);
                if (st.result) { model.form.result = st.result; container.querySelectorAll('[data-result]').forEach(b => { const on = b.getAttribute('data-result') === st.result; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); }); }
                if (st.exam && $('#cm-exam')) $('#cm-exam').value = st.exam;
            }
        });
        container.addEventListener('submit', e => {
            e.preventDefault();
            const bad = write(false);
            if (bad) { error(typeof bad === 'string' ? bad : bad.key, bad.values); return; }
            error(null);
            drawOut(true);
        });
        container.addEventListener('click', async e => {
            const b = e.target.closest ? e.target.closest('button, a') : null;
            if (!b) return;
            if (b.hasAttribute('data-mode')) { model.form.mode = b.getAttribute('data-mode'); showMode(); return; }
            if (b.hasAttribute('data-result')) {
                model.form.result = b.getAttribute('data-result');
                container.querySelectorAll('[data-result]').forEach(x => { const on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-pressed', String(on)); });
                const g = $('#cm-groups');
                if (g) g.hidden = model.form.result !== 'awaited';
                error(null);
                return;
            }
            if (b.hasAttribute('data-groups')) {
                model.form.groups = b.getAttribute('data-groups');
                container.querySelectorAll('[data-groups]').forEach(x => { const on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-pressed', String(on)); });
                return;
            }
            if (b.hasAttribute('data-view')) {
                const v = b.getAttribute('data-view');
                container.querySelectorAll('[data-view]').forEach(x => { const on = x === b; x.classList.toggle('is-on', on); x.setAttribute('aria-selected', String(on)); });
                $('#cm-write').hidden = v !== 'write';
                $('#cm-saved').hidden = v !== 'saved';
                if (v === 'saved') $('#cm-saved').innerHTML = renderSaved(model);
                return;
            }
            if (b.hasAttribute('data-copy')) {
                const which = b.getAttribute('data-copy');
                const text = which === 'main' ? `${model.subject}\n\n${model.body}` : model.followups[Number(which.slice(2))].body;
                if (await copyText(text)) { const old = b.textContent; b.textContent = data.screen.copied; setTimeout(() => { b.textContent = old; }, 1600); }
                return;
            }
            if (b.hasAttribute('data-scopy')) {
                const [id, which] = b.getAttribute('data-scopy').split(':');
                const m = state.mails.find(x => x.id === id);
                if (!m) return;
                const text = which === 'main' ? `${m.subject}\n\n${m.body}` : m.followups[Number(which.slice(2))].body;
                if (await copyText(text)) { const old = b.textContent; b.textContent = data.screen.copied; setTimeout(() => { b.textContent = old; }, 1600); }
                return;
            }
            if (b.hasAttribute('data-remove')) {
                state.mails = state.mails.filter(m => m.id !== b.getAttribute('data-remove'));
                if (model.savedId && !state.mails.some(m => m.id === model.savedId)) model.savedId = null;
                persist();
                $('#cm-saved').innerHTML = renderSaved(model);
                const tab = container.querySelector('[data-view="saved"]');
                if (tab) tab.textContent = data.screen.tab_saved + (state.mails.length ? ' (' + state.mails.length + ')' : '');
                return;
            }
            if (b.id === 'cm-save') {
                if (!model.result) return;
                saveEntry();
                b.textContent = model.trackerLive ? data.screen.tracked : data.screen.saved;
                b.classList.add('is-done');
                b.setAttribute('aria-pressed', 'true');
                return;
            }
            if (b.id === 'cm-automail') {
                if (!model.result) return;
                const e2 = saveEntry();
                const cells = automailRow(data, e2);
                if (await copyText(rowTsv(cells), rowHtml(cells))) toast(data.screen.automail_done);
                return;
            }
            if (b.id === 'cm-change') { const p = $('#cm-pick'); if (p) p.hidden = !p.hidden; return; }
            if (b.id === 'cm-use') {
                const picked = Array.from(container.querySelectorAll('#cm-pick input:checked')).map(x => x.value).slice(0, 2);
                if (!picked.length) return;
                model.form.pick = picked;
                const bad = write(true);
                if (bad) { error(typeof bad === 'string' ? bad : bad.key, bad.values); return; }
                drawOut(false);
                return;
            }
            if (b.id === 'cm-gmail' || b.id === 'cm-mailto') {
                if (model.result && !model.savedId) saveEntry();
            }
        });
        container.addEventListener('change', e => {
            if (e.target && e.target.matches && e.target.matches('#cm-pick input')) {
                const boxes = Array.from(container.querySelectorAll('#cm-pick input:checked'));
                if (boxes.length > 2) e.target.checked = false;
            }
        });
        return { model, write, drawOut };
    }

    async function start(options) {
        const o = options || {};
        const doc = root.document;
        const container = doc.getElementById(o.containerId || 'cm-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        let data;
        try {
            const res = await root.fetch(o.dataUrl || DATA_URL, { cache: 'no-cache' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            data = await res.json();
        } catch (error) {
            container.innerHTML = '<div class="ap-card cm-none"><p>The page did not load. Check your connection and try again.</p><button type="button" class="ap-btn" onclick="location.reload()">Try again</button></div>';
            return null;
        }
        await allowed;
        const P = root.MSCArticleshipProgress;
        const store = P && typeof P.open === 'function' ? P.open(TOOL, { defaults: { mails: [], lines: [], prefs: {} } }) : null;
        const draftStore = P && typeof P.open === 'function' ? P.open(CV_TOOL, { defaults: { cv: null } }) : null;
        // the account copies first (a CV made on a laptop opens here on the phone); never wait long
        await Promise.race([Promise.all([store && store.ready, draftStore && draftStore.ready]), new Promise(r => setTimeout(r, 4000))]);
        return mount(container, data, { store, draftStore, progress: P });
    }

    return Object.freeze({
        DATA_URL, TOOL, CV_TOOL, CV_HISTORY_KEY, plain, countWords, mailWords, stems, prepare, cvLines, cvText, examOf, statusFromCv,
        articleshipFromCv, cvFromText, parsePost, detectDomain, scoreLines, lineSentence, verbFirst, addWorkingDays, dayMonth, shortDate,
        todayIso, checkLine, checkStatus, joinBits, midSentence, redate, inThread, buildMail, gmailUrl, mailtoUrl, validMail, automailRow, rowTsv, rowHtml, loadCvs, render, renderOut,
        renderSaved, mount, start
    });
});
