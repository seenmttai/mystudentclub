/**
 * MSC CA Fresher Program: the CV Builder's fresher mode, pure logic (no DOM). The page part is
 * msc-ca-fresher-program/cv-builder/stage.js; the content is msc-ca-fresher-program/cv-builder/cv-builder.json
 * (generated: the 52 designs of CV Templates with their example people, the strength screen, the bullet ideas, every
 * word on screen).
 *
 * What lives here:
 * - designs by number and template id ("fresher-07"), the layout each one draws with, its font and colour;
 * - the "Choose your CV" ranking → a situation of CV Templates → its section order and my design pick for a domain;
 * - the blank CV and each design's example (a fictional, newly qualified CA), and whether a CV is still untouched;
 * - bullet ideas by work area and firm size, added only on the student's tap;
 * - job simulation lines (from Job Simulations) into "Projects and Job Simulations", at most two, the domain's own;
 * - the plain (ATS) version as text and as one-column HTML, from the same facts;
 * - the checks shown under "Fix before you send", and the file name.
 *
 * Browser: window.MSCFresherCvBuilder. Node (tests): require('./scripts/fresher-cv-builder.js').
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.MSCFresherCvBuilder = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    const BASE_ORDER = ['summary', 'education', 'experience', 'projects', 'skills', 'certifications', 'achievements', 'leadership', 'interests'];
    const CONTENT_KEYS = ['personal', 'summary', 'education', 'experience', 'projects', 'skills', 'certifications', 'achievements',
        'leadership', 'interests', 'customSections'];
    const FILE_PREFIX = 'fresher-';
    const PLAIN_TEXT_LAYOUT = 'plain-ats.html';

    function clone(value) {
        return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    }

    function fill(template, values) {
        return String(template || '').replace(/\{(\w+)\}/g, (match, key) => (values && values[key] !== undefined ? String(values[key]) : match));
    }

    // ---------- text helpers ----------

    const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', rupee: '₹' };

    function decodeEntities(text) {
        return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
            if (code[0] === '#') {
                const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
                return Number.isFinite(n) ? String.fromCodePoint(n) : match;
            }
            const named = ENTITIES[code.toLowerCase()];
            return named === undefined ? match : named;
        });
    }

    /** Rich text from the Builder's editors → lines of plain text (paragraphs and list items each become a line). */
    function textLines(value) {
        if (value === null || value === undefined) return [];
        const text = decodeEntities(String(value)
            .replace(/<\s*br\s*\/?>/gi, '\n')
            .replace(/<\/\s*(p|div|li|h[1-6]|tr)\s*>/gi, '\n')
            .replace(/<\s*li[^>]*>/gi, '\n')
            .replace(/<[^>]*>/g, ''));
        return text.split('\n').map(clean).filter(Boolean);
    }

    /** One line: no tabs, no runs of spaces, no stray bullet characters, straight text a text box keeps as it is. */
    function clean(text) {
        return String(text || '')
            .replace(/[ \t -​ 　]/g, ' ')
            .replace(/^[\s•·▪●◦\-–—*]+(?=\S)/, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function plain(value) {
        return textLines(value).join(' ');
    }

    function hasText(value) {
        if (typeof value === 'string') return Boolean(plain(value));
        if (Array.isArray(value)) return value.some(hasText);
        if (value && typeof value === 'object') {
            return Object.entries(value).some(([key, item]) => !/MergedWithPrevious$|^mergedWithPrevious$|^id$/.test(key) && hasText(item));
        }
        return false;
    }

    function escapeHtml(text) {
        return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    // ---------- data ----------

    /** cv-builder.json → lookups. Unknown or broken input gives empty lists, never a throw. */
    function normaliseData(raw) {
        const data = raw && typeof raw === 'object' ? raw : {};
        const designs = (Array.isArray(data.designs) ? data.designs : [])
            .filter(d => d && Number.isInteger(d.number) && typeof d.renderFile === 'string' && /^[a-z0-9-]+\.html$/.test(d.renderFile))
            .map(d => Object.assign({}, d, { file: designFile(d.number) }))
            .sort((a, b) => a.number - b.number);
        const domains = (Array.isArray(data.domains) ? data.domains : []).filter(d => d && d.id && d.name);
        const situations = (Array.isArray(data.situations) ? data.situations : []).filter(s => s && s.id);
        return {
            designs,
            domains,
            situations,
            strengths: Array.isArray(data.strengths) ? data.strengths : [],
            rankRule: data.rankRule || { first: {}, rank: 'RK', marksLast: 'MA' },
            blank: data.blank || {},
            groupRows: Array.isArray(data.groupRows) ? data.groupRows : [],
            trainingBlock: data.trainingBlock || null,
            sectionTitles: data.sectionTitles || {},
            simulation: Object.assign({ sectionTitle: 'Projects and Job Simulations', word: 'simulation', max: 2, verbs: [], banned: [] }, data.simulation || {}),
            bullets: data.bullets || { sizes: {}, areas: [], domainOrder: {} },
            copy: data.copy || {},
            link: data.link || ''
        };
    }

    function designFile(number) {
        return FILE_PREFIX + String(number).padStart(2, '0');
    }

    function isDesignFile(file) {
        return typeof file === 'string' && /^fresher-\d{2}$/.test(file);
    }

    function designByNumber(data, value) {
        const n = Number(String(value === undefined || value === null ? '' : value).trim());
        return Number.isInteger(n) ? (data.designs.find(d => d.number === n) || null) : null;
    }

    function designForFile(data, file) {
        return isDesignFile(file) ? (data.designs.find(d => d.file === file) || null) : null;
    }

    /** The layout a template id draws with: a design's nearest Builder layout, or the file itself. */
    function resolveRenderFile(data, file) {
        const design = designForFile(data, file);
        return design ? design.renderFile : null;
    }

    function domainOf(data, id) {
        return data.domains.find(d => d.id === id) || null;
    }

    function domainName(data, id) {
        const d = domainOf(data, id);
        return d ? d.name : '';
    }

    function situationOf(data, id) {
        return data.situations.find(s => s.id === id) || null;
    }

    // ---------- Choose your CV ----------

    /**
     * The situation of CV Templates behind my design pick. ranking: strength ids, strongest first. rankOrDistinction:
     * number 1 is marks and the student holds an all-India rank or a distinction. firstAttempt: the student's own answer
     * to "every level cleared in the first attempt?" (true, false, or not answered). Attempts are asked, never guessed
     * from where marks sit in the ranking: marks last means "my weakest of five", not "several attempts".
     */
    function situationFor(data, ranking, rankOrDistinction, firstAttempt) {
        const list = Array.isArray(ranking) ? ranking.filter(Boolean) : [];
        if (!list.length) return null;
        const rule = data.rankRule || {};
        const first = list[0];
        if (firstAttempt === false && first !== 'projects' && rule.notFirstAttempt) return rule.notFirstAttempt;
        if (first === 'marks' && rankOrDistinction && rule.rank) return rule.rank;
        // Work owned first at a Big 4 or network firm (brand right behind it): the Big 4 designs, not the small-firm ones.
        if (first === 'work' && list[1] === 'brand' && rule.workThenBrand) return rule.workThenBrand;
        return (rule.first || {})[first] || null;
    }

    /**
     * The section order from the whole ranking: summary, then the section each strength lives in, strongest first
     * (marks: Education; brand, work owned and industrial training: Work Experience; projects: Projects and Job
     * Simulations), then the rest in the order CV Templates gives that situation, then the CV's own extra sections.
     */
    function orderFromRanking(data, ranking, situationId, current) {
        const sections = (data.rankRule && data.rankRule.sections) || {};
        const head = ['summary'];
        (Array.isArray(ranking) ? ranking : []).forEach(id => {
            const section = sections[id];
            if (section && !head.includes(section)) head.push(section);
        });
        orderFor(data, situationId, current).forEach(id => { if (!head.includes(id)) head.push(id); });
        return head;
    }

    /** The section order a CV should have: from its ranking when it has one, else its situation's. */
    function orderOf(data, cv, current) {
        if (cv && Array.isArray(cv.fresherRanking) && cv.fresherRanking.length) {
            return orderFromRanking(data, cv.fresherRanking, cv.fresherSituation, current);
        }
        return orderFor(data, cv && cv.fresherSituation, current);
    }

    /** The section order for a situation, with the CV's own extra sections kept after it. */
    function orderFor(data, situationId, current) {
        const situation = situationOf(data, situationId);
        const base = situation && Array.isArray(situation.order) ? situation.order.slice() : BASE_ORDER.slice();
        BASE_ORDER.forEach(id => { if (!base.includes(id)) base.push(id); });
        (Array.isArray(current) ? current : []).forEach(id => { if (!base.includes(id)) base.push(id); });
        return base;
    }

    /**
     * My pick of design for a domain and a situation: the domain's design made for that situation (the situation's own
     * pick first), else the domain's first design, else the situation's pick. Never the consulting form.
     */
    function suggestDesign(data, domainId, situationId) {
        const situation = situationOf(data, situationId);
        // The consulting form is for the firms that send it; a student picks it, it is never my default.
        const inDomain = data.designs.filter(d => d.domain === domainId && !d.form);
        const listed = situation ? [situation.pick].concat(situation.also || []) : [];
        const fits = inDomain.filter(d => situationId && (d.strengths || []).includes(situationId));
        const ranked = fits.slice().sort((a, b) => rankIn(listed, a.number) - rankIn(listed, b.number) || a.number - b.number);
        if (ranked.length) return ranked[0];
        const listedInDomain = inDomain.filter(d => listed.includes(d.number));
        if (listedInDomain.length) return listedInDomain[0];
        if (inDomain.length) return inDomain[0];
        return situation ? designByNumber(data, situation.pick) : (data.designs[0] || null);
    }

    function rankIn(list, n) {
        const i = list.indexOf(n);
        return i === -1 ? list.length : i;
    }

    function designsForDomain(data, domainId) {
        return data.designs.filter(d => d.domain === domainId);
    }

    // ---------- starters ----------

    function hash(text) {
        let h = 5381;
        for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
        return h.toString(36);
    }

    /** The CV's visible text, in order: the Builder may add empty fields or reshape a list without changing it. */
    function signature(cv) {
        return hash(allText(cv).join('\n'));
    }

    /** 'blank' | 'example' while a starter is exactly as it was put on; null once the student has written anything. */
    function untouched(cv) {
        const s = cv && cv.fresherStarter;
        if (!s || !s.sig) return null;
        return signature(cv) === s.sig ? s.kind : null;
    }

    function stamp(cv, kind, number) {
        cv.fresherStarter = { kind, number: number || null, sig: signature(cv) };
        return cv;
    }

    function keepMeta(next, current, extra) {
        const meta = {};
        Object.keys(current || {}).forEach(key => { if (/^fresher/.test(key) && key !== 'fresherStarter') meta[key] = current[key]; });
        return Object.assign(next, meta, extra || {});
    }

    function baseTitles(data) {
        return Object.assign({}, data.sectionTitles || {});
    }

    /** The blank CV for a domain: every gap a [bracket], in the student's order. */
    function createBlank(data, current, options) {
        const opts = options || {};
        const domain = domainName(data, opts.domain || (current && current.fresherDomain)) || '[Domain]';
        const blank = clone(data.blank) || {};
        blank.personal = Object.assign({ name: '', tagline: '', contact: '', phone: '', email: '', linkedin: '', location: '', socialLinks: [] }, blank.personal || {});
        blank.personal.tagline = fill(blank.personal.tagline, { domain });
        const cv = keepMeta(Object.assign({
            summary: '', education: [], experience: [], projects: [], certifications: [], achievements: [], leadership: [], interests: [],
            skills: '', customSections: []
        }, blank), current);
        // The student's answers shape the skeleton: No to "first attempt" gives each group its own row (house rule 1);
        // industrial training in the top three adds its own block, above the articleship when it outranks brand and
        // work owned, below it otherwise.
        if (current && current.fresherFirstAttempt === false && data.groupRows.length) {
            const rows = data.groupRows;
            const out = [];
            (cv.education || []).forEach(row => {
                if (row.degree === 'CA Final') out.push(...clone(rows.filter(r => /^CA Final/.test(r.degree))));
                else if (row.degree === 'CA Intermediate') out.push(...clone(rows.filter(r => /^CA Intermediate/.test(r.degree))));
                else out.push(row);
            });
            cv.education = out;
        }
        const ranking = (current && Array.isArray(current.fresherRanking)) ? current.fresherRanking : [];
        const at = ranking.indexOf('training');
        if (data.trainingBlock && at !== -1 && at <= 2) {
            const block = clone(data.trainingBlock);
            const above = ['brand', 'work'].every(id => ranking.indexOf(id) === -1 || at < ranking.indexOf(id));
            cv.experience = above ? [block].concat(cv.experience || []) : (cv.experience || []).concat(block);
        }
        cv.sectionTitles = baseTitles(data);
        cv.sectionLabels = {};
        cv.sectionGroups = {};
        cv.themeAccent = (current && current.themeAccent) || '';
        cv.themeFont = (current && current.themeFont) || '';
        cv.sectionOrder = orderOf(data, current, []);
        cv.templateFile = (current && current.templateFile) || '';
        if (opts.tableSettings) cv.tableSettings = clone(opts.tableSettings);
        else if (current && current.tableSettings) cv.tableSettings = clone(current.tableSettings);
        return stamp(cv, 'blank');
    }

    /**
     * A design's example person: a fictional, newly qualified CA of that design's domain. In the student's order once
     * they chose one (the consulting form always keeps its own rows).
     */
    function createExample(data, design, current, options) {
        if (!design || !design.example) return null;
        const opts = options || {};
        const cv = keepMeta(clone(design.example), current);
        if (current && current.tableSettings) cv.tableSettings = clone(current.tableSettings);
        if (opts.tableSettings) cv.tableSettings = clone(opts.tableSettings);
        if (!design.form && current && (current.fresherSituation || (current.fresherRanking || []).length)) cv.sectionOrder = orderOf(data, current, cv.sectionOrder);
        cv.themeAccent = (current && current.themeAccent) || '';
        cv.themeFont = (current && current.themeFont) || '';
        cv.templateFile = design.file;
        cv.fresherDesign = design.number;
        return stamp(cv, 'example', design.number);
    }

    /**
     * An order on the CV: the sections move, nothing else changes (an untouched starter stays untouched). With a
     * ranking, the order follows it (orderFromRanking); without one, the situation's own order.
     */
    function applyOrder(data, cv, situationId, ranking) {
        const wasUntouched = untouched(cv);
        const next = clone(cv);
        next.fresherSituation = situationId;
        if (Array.isArray(ranking)) next.fresherRanking = ranking.slice();
        const design = designByNumber(data, next.fresherDesign);
        if (!(design && design.form && wasUntouched === 'example')) next.sectionOrder = orderOf(data, next, next.sectionOrder);
        if (wasUntouched) stamp(next, wasUntouched, next.fresherStarter && next.fresherStarter.number);
        return next;
    }

    /** A design's own font and colour unless the student picked theirs. */
    function themeFor(cv, design) {
        const ownFont = String((cv && cv.themeFont) || '').trim();
        const ownAccent = String((cv && cv.themeAccent) || '').trim();
        return {
            font: ownFont || ((design && design.font) || ''),
            accent: /^#?[0-9a-f]{6}$/i.test(ownAccent) ? (ownAccent[0] === '#' ? ownAccent : '#' + ownAccent).toUpperCase() : ((design && design.accent) || '')
        };
    }

    // ---------- bullet ideas ----------

    /** Work areas for a domain: the domain's own order first, then the rest. */
    function areasFor(data, domainId) {
        const all = (data.bullets && data.bullets.areas) || [];
        const first = ((data.bullets && data.bullets.domainOrder) || {})[domainId] || [];
        const head = first.map(id => all.find(a => a.id === id)).filter(Boolean);
        return head.concat(all.filter(a => !first.includes(a.id)));
    }

    function sizesFor(data, area) {
        const sizes = Array.from(new Set(((area && area.bullets) || []).map(b => b.size)));
        const labels = (data.bullets && data.bullets.sizes) || {};
        return sizes.map(id => ({ id, label: labels[id] || id }));
    }

    function bulletsFor(area, size) {
        return ((area && area.bullets) || []).filter(b => !size || b.size === size);
    }

    /** Default firm size from the CV's own words: a Big 4 or network line, a company, else mid-size. */
    function guessSize(cv, area) {
        const sizes = new Set(((area && area.bullets) || []).map(b => b.size));
        const text = JSON.stringify((cv && cv.experience) || []).toLowerCase();
        if (sizes.has('big') && /big 4|big four|network firm|network member/.test(text)) return 'big';
        if (sizes.has('small') && /small firm|small-town|\b[2-4] partners\b/.test(text)) return 'small';
        if (sizes.has('mid')) return 'mid';
        return Array.from(sizes)[0] || null;
    }

    /** Experience blocks a line can go into: [{ index, label }]. */
    /** Blocks a line can go into, each named by its own words first: "Across clients · Articled Assistant". */
    function experienceTargets(cv) {
        const list = (cv && cv.experience) || [];
        let parent = '';
        return list.map((item, index) => {
            const own = plain(item.role) || plain(item.company);
            if (!item.titleMergedWithPrevious && !item.mergedWithPrevious) parent = own;
            const label = item.titleMergedWithPrevious
                ? [plain(item.category), parent].filter(Boolean).join(' · ')
                : [plain(item.category), own].filter(Boolean).join(' · ');
            return { index, label: label || `Block ${index + 1}` };
        });
    }

    const GENERAL_BLOCK = /^(across (clients|areas|the year)|other work|general|key contributions|misc(ellaneous)?)\b/i;
    const TRAINING_BLOCK = /industrial|trainee/i;

    /**
     * Where a bullet idea goes unless the student picks: a general sub-heading ("Across clients") of the right kind of
     * work, never a client's own sub-heading (a line about another client would then describe the wrong company).
     * -1 = a new block for the work area.
     */
    function defaultTarget(cv, area) {
        const list = (cv && cv.experience) || [];
        if (area && area.employer === 'company') {
            const i = list.findIndex(e => !e.titleMergedWithPrevious && TRAINING_BLOCK.test([e.role, e.company, e.category].map(plain).join(' ')));
            return i;
        }
        const i = list.findIndex(e => GENERAL_BLOCK.test(plain(e.category)) && !TRAINING_BLOCK.test([e.role, e.company].map(plain).join(' ')));
        return i;
    }

    // addBullet keeps its three-argument shape for the page; the training block comes from the data the stage set.
    let trainingTemplate = null;
    function setTrainingBlock(block) { trainingTemplate = block ? clone(block) : null; }
    function data_trainingBlock() {
        return trainingTemplate || { role: 'Industrial Trainee, [Team]', company: '[Company] | [City]', dates: '[Month Year] – [Month Year]',
            intro: '', category: '', bullets: [], mergedWithPrevious: false, titleMergedWithPrevious: false };
    }

    /** True when most of the CV's own bullets end with a full stop. */
    function bulletsEndWithStop(cv) {
        const all = [];
        ((cv && cv.experience) || []).forEach(e => (e.bullets || []).forEach(b => { const t = plain(b); if (t && !/\[/.test(t)) all.push(t); }));
        if (!all.length) return false;
        return all.filter(t => /[.]$/.test(t)).length * 2 > all.length;
    }

    /**
     * Adds one line (the template, [figures] in brackets) to an experience block, in the CV's own bullet style (a full
     * stop at the end only if the CV's bullets have one). index -1: a new block for the work area: for articleship
     * work, a sub-heading under the first articleship role; for industrial training, a block of its own at the end.
     */
    function addBullet(cv, line, index, area) {
        const next = clone(cv) || {};
        next.experience = Array.isArray(next.experience) ? next.experience : [];
        let textLine = clean(line).replace(/[.;]+$/, '');
        if (bulletsEndWithStop(next)) textLine += '.';
        const text = escapeHtml(textLine);
        let at = Number.isInteger(index) && next.experience[index] ? index : -1;
        if (at === -1) {
            // Industrial training is its own employer: its own role, company and dates in [brackets] (so the checks ask
            // for them), never a sub-heading of the CA firm.
            const block = area && area.employer === 'company' && data_trainingBlock(cv)
                ? Object.assign(clone(data_trainingBlock(cv)), { bullets: [] })
                : {
                    role: '', company: '', dates: '', intro: '', category: (area && area.title) || '', bullets: [],
                    mergedWithPrevious: false, titleMergedWithPrevious: false
                };
            const firstRole = next.experience.findIndex(e => !e.titleMergedWithPrevious && !e.mergedWithPrevious && !TRAINING_BLOCK.test([e.role, e.company].map(plain).join(' ')));
            if (area && area.employer !== 'company' && firstRole !== -1) {
                // Right after the first articleship role's own sub-headings, reusing its title.
                let end = firstRole + 1;
                while (end < next.experience.length && (next.experience[end].titleMergedWithPrevious || next.experience[end].mergedWithPrevious)) end += 1;
                // A sub-heading of that role: no firm line of its own (layouts would print it over every sub-heading).
                block.titleMergedWithPrevious = true;
                next.experience.splice(end, 0, block);
                at = end;
            } else {
                next.experience.push(block);
                at = next.experience.length - 1;
            }
        }
        const target = next.experience[at];
        target.bullets = (Array.isArray(target.bullets) ? target.bullets : []).filter(b => plain(b));
        target.bullets.push(text);
        return { cv: next, index: at };
    }

    // ---------- job simulations ----------

    function isSimulationProject(item) {
        return Boolean(item) && typeof item === 'object' && /simulation/i.test(plain(item.title));
    }

    function simulationProjects(cv) {
        return ((cv && cv.projects) || []).filter(isSimulationProject);
    }

    /** "Projects and Job Simulations" while a job simulation is on the CV; plain "Projects" otherwise. */
    function projectsTitle(data, cv) {
        return simulationProjects(cv).length ? data.simulation.sectionTitle : ((data.sectionTitles || {}).projects || 'Projects');
    }

    /** The printed title follows the content unless the student typed their own. */
    function withProjectsTitle(data, cv) {
        const titles = Object.assign({}, cv.sectionTitles || {});
        const own = titles.projects;
        const autos = [data.simulation.sectionTitle, (data.sectionTitles || {}).projects || 'Projects', ''];
        if (own && !autos.includes(own)) return cv;
        const want = projectsTitle(data, cv);
        if (own === want) return cv;
        const next = Object.assign({}, cv, { sectionTitles: Object.assign(titles, { projects: want }) });
        return next;
    }

    /**
     * Lines sent from Job Simulations: [{ domain, title, line, month }]. Each becomes a project whose title and first
     * line say "simulation". A line already on the CV is skipped; at most `max` simulations stay (newest first).
     */
    function importSimulationLines(data, cv, items) {
        const next = clone(cv) || {};
        next.projects = Array.isArray(next.projects) ? next.projects : [];
        const onCv = new Set(next.projects.map(p => ((p && p.bullets) || []).map(plain).join(' ').toLowerCase()));
        let added = 0;
        (Array.isArray(items) ? items : []).forEach(item => {
            if (!item || typeof item.line !== 'string' || !clean(item.line)) return;
            let line = clean(item.line);
            if (!/simulation/i.test(line)) line = line.replace(/[.;]?$/, ' (simulation).');
            if (onCv.has(line.toLowerCase())) return;
            let title = clean(item.title) || 'Job Simulation';
            if (!/simulation/i.test(title)) title += ', job simulation';
            next.projects.push({ title, description: clean(['MSC CA Fresher Program', clean(item.month)].filter(Boolean).join(' | ')), bullets: [escapeHtml(line)], fresherSimulation: clean(item.domain) || '' });
            onCv.add(line.toLowerCase());
            added += 1;
        });
        return { cv: withProjectsTitle(data, next), added };
    }

    // ---------- plain version ----------

    function sectionTitle(data, cv, id) {
        const own = cv.sectionTitles && cv.sectionTitles[id];
        if (own && clean(own)) return clean(own);
        if (id === 'projects') return projectsTitle(data, cv);
        const custom = (cv.customSections || []).find(s => s && s.id === id);
        if (custom) return clean(custom.title);
        return (data.sectionTitles || {})[id] || id;
    }

    /** Section id → plain blocks: { title, lines: [{ kind: 'line'|'bullet'|'sub', text }] }. Empty sections drop out. */
    function plainSections(data, cv) {
        const order = Array.isArray(cv.sectionOrder) && cv.sectionOrder.length ? cv.sectionOrder.slice() : BASE_ORDER.slice();
        (cv.customSections || []).forEach(s => { if (s && s.id && !order.includes(s.id)) order.push(s.id); });
        const blocks = [];
        order.forEach(id => {
            const lines = sectionLines(cv, id);
            if (lines.length) blocks.push({ id, title: sectionTitle(data, cv, id), lines });
        });
        return blocks;
    }

    const L = (kind, text) => ({ kind, text: clean(text) });

    function sectionLines(cv, id) {
        const out = [];
        const bullets = list => (list || []).forEach(item => textLines(item).forEach(t => out.push(L('bullet', t))));
        switch (id) {
            case 'summary':
                textLines(cv.summary).forEach(t => out.push(L('line', t)));
                break;
            case 'education':
                (cv.education || []).forEach(e => {
                    if (!hasText(e)) return;
                    const head = [plain(e.degree), plain(e.institute || e.institution), plain(e.year)].filter(Boolean).join(', ');
                    const marks = plain(e.marks);
                    const remarks = plain(e.remarks);
                    let text = head;
                    if (marks) text += `${text ? ': ' : ''}${marks}`;
                    if (remarks) text += `${text ? '. ' : ''}${remarks}`;
                    out.push(L('line', text));
                });
                break;
            case 'experience':
                (cv.experience || []).forEach(e => {
                    if (!hasText(e)) return;
                    if (!e.titleMergedWithPrevious) {
                        if (plain(e.role)) out.push(L('sub', plain(e.role)));
                        const where = [plain(e.company).replace(/\s*\|\s*/g, ', '), plain(e.dates)].filter(Boolean).join(', ');
                        if (where) out.push(L('line', where));
                        textLines(e.intro).forEach(t => out.push(L('line', t)));
                    }
                    textLines(e.category).forEach(t => out.push(L('line', t)));
                    bullets(e.bullets);
                });
                break;
            case 'projects':
                (cv.projects || []).forEach(p => {
                    if (!hasText(p)) return;
                    const head = [plain(p.title), plain(p.description).replace(/\s*\|\s*/g, ', ')].filter(Boolean).join(', ');
                    if (head) out.push(L('sub', head));
                    bullets(p.bullets);
                });
                break;
            case 'skills':
                textLines(cv.skills).forEach(t => out.push(L('line', t)));
                break;
            case 'certifications':
                (cv.certifications || []).forEach(c => {
                    const text = typeof c === 'string' ? plain(c) : [plain(c && c.name), plain(c && c.issuer)].filter(Boolean).join(', ');
                    if (text) out.push(L('bullet', text));
                });
                break;
            case 'achievements':
            case 'leadership':
            case 'interests':
                bullets(cv[id]);
                break;
            default: {
                const custom = (cv.customSections || []).find(s => s && s.id === id);
                if (custom) bullets(custom.items);
            }
        }
        return out.filter(item => item.text);
    }

    function contactLine(cv) {
        const p = cv.personal || {};
        const parts = [p.phone, p.email, p.linkedin, p.location].map(plain).filter(v => v && v !== '+91');
        (p.socialLinks || []).forEach(link => { const url = plain(link && link.url); if (url) parts.push(url); });
        return parts.join(' | ');
    }

    /** The plain version a careers portal or a Naukri text box takes: one column, headings in capitals, "- " bullets. */
    function plainText(data, cv) {
        const p = (cv && cv.personal) || {};
        const out = [];
        const name = plain(p.name);
        if (name) out.push(name.toUpperCase());
        if (plain(p.tagline)) out.push(plain(p.tagline));
        const contact = contactLine(cv || {});
        if (contact) out.push(contact);
        plainSections(data, cv || {}).forEach(block => {
            out.push('');
            out.push(block.title.toUpperCase());
            block.lines.forEach(line => out.push(line.kind === 'bullet' ? `- ${line.text}` : line.text));
        });
        return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
    }

    /** The same facts as one-column HTML (no tables, no columns, Arial) for the plain PDF and Word files. */
    function plainHtml(data, cv) {
        const p = (cv && cv.personal) || {};
        const parts = [];
        const name = plain(p.name);
        if (name) parts.push(`<h1>${escapeHtml(name)}</h1>`);
        if (plain(p.tagline)) parts.push(`<p class="tag">${escapeHtml(plain(p.tagline))}</p>`);
        const contact = contactLine(cv || {});
        if (contact) parts.push(`<p class="contact">${escapeHtml(contact)}</p>`);
        plainSections(data, cv || {}).forEach(block => {
            parts.push(`<h2>${escapeHtml(block.title)}</h2>`);
            let open = false;
            block.lines.forEach(line => {
                if (line.kind === 'bullet') {
                    if (!open) { parts.push('<ul>'); open = true; }
                    parts.push(`<li>${escapeHtml(line.text)}</li>`);
                    return;
                }
                if (open) { parts.push('</ul>'); open = false; }
                parts.push(line.kind === 'sub' ? `<p class="sub"><b>${escapeHtml(line.text)}</b></p>` : `<p>${escapeHtml(line.text)}</p>`);
            });
            if (open) parts.push('</ul>');
        });
        const title = escapeHtml(name || 'CV');
        return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>' + title + '</title><style>'
            + '@page{size:A4;margin:11mm 13mm 10mm}'
            + 'body{font-family:Arial,Helvetica,sans-serif;font-size:10pt;line-height:1.22;color:#000;margin:0}'
            + 'h1{font-size:15pt;margin:0 0 1pt}h2{font-size:10.5pt;text-transform:uppercase;letter-spacing:.3pt;margin:6pt 0 2pt;'
            + 'padding-bottom:1pt;border-bottom:1px solid #000}p{margin:0 0 1pt}p.sub{margin-top:3pt}ul{margin:0 0 2pt;padding-left:13pt}'
            + 'li{margin:0}</style></head><body>' + parts.join('') + '</body></html>';
    }

    // ---------- checks ----------

    function allText(cv) {
        const lines = [];
        const walk = value => {
            if (typeof value === 'string') { textLines(value).forEach(t => lines.push(t)); return; }
            if (Array.isArray(value)) { value.forEach(walk); return; }
            if (value && typeof value === 'object') Object.entries(value).forEach(([key, item]) => { if (!/^fresher|^id$|^themeA|^themeF|^templateFile$/.test(key)) walk(item); });
        };
        CONTENT_KEYS.forEach(key => walk(cv && cv[key]));
        return lines;
    }

    function bracketLines(cv) {
        return allText(cv).filter(line => /\[[^\]]{1,80}\]/.test(line));
    }

    /** How many [brackets] are left: each one, not each line that holds one. */
    function bracketCount(cv) {
        return allText(cv).reduce((n, line) => n + (line.match(/\[[^\]]{1,80}\]/g) || []).length, 0);
    }

    function exampleNames(data) {
        const names = new Map();
        data.designs.forEach(d => {
            const p = d.example && d.example.personal;
            if (p && p.name) names.set(plain(p.name).toLowerCase(), plain(p.name));
        });
        return names;
    }

    /**
     * The flags under "Fix before you send": [{ id, text }]. ctx: { domain, overflow }. The full 24 checks are the CV
     * Checklist's; these are the ones the Builder can see and fix in place.
     */
    function checkCv(data, cv, ctx) {
        const c = (data.copy && data.copy.checks) || {};
        const context = ctx || {};
        const flags = [];
        const add = (id, text) => flags.push({ id, text });
        if (!cv) return flags;
        const p = cv.personal || {};
        const known = exampleNames(data).get(plain(p.name).toLowerCase());
        if (known) add('example-name', fill(c.exampleName, { name: known }));
        else if (/X{6,}/i.test(plain(p.phone)) || /\.xxxxx\b|-xxxxx\b/i.test(plain(p.linkedin))) add('example-contact', c.examplePhone);
        const brackets = bracketCount(cv);
        if (brackets) add('brackets', fill(brackets === 1 && c.bracketsOne ? c.bracketsOne : c.brackets, { n: brackets }));
        if (context.overflow) add('overflow', c.overflow);

        const sims = simulationProjects(cv);
        if (sims.length > (data.simulation.max || 2)) add('sim-max', c.simMax);
        const domain = context.domain || cv.fresherDomain || '';
        if (domain && sims.some(s => s.fresherSimulation && s.fresherSimulation !== domain)) {
            add('sim-domain', fill(c.simDomain, { domain: domainName(data, domain) || domain }));
        }
        const banned = (data.simulation.banned || []).map(v => v.toLowerCase());
        for (const s of sims) {
            const first = ((s.bullets || []).map(plain).filter(Boolean))[0] || '';
            if (!/simulation/i.test(first)) { add('sim-word', c.simWord); break; }
        }
        outer: for (const s of sims) {
            for (const b of (s.bullets || []).map(plain)) {
                const verb = (b.match(/^[A-Za-z]+/) || [''])[0].toLowerCase();
                if (verb && banned.includes(verb)) { add('sim-verb', fill(c.simVerb, { verb: verb[0].toUpperCase() + verb.slice(1) })); break outer; }
                const inside = banned.find(v => new RegExp(`\\b${v}\\b`, 'i').test(b));
                if (inside) { add('sim-verb', fill(c.simVerb, { verb: inside[0].toUpperCase() + inside.slice(1) })); break outer; }
            }
        }
        if ((cv.experience || []).some(e => /simulation/i.test([e.role, e.company, e.category].map(plain).join(' ')))) add('sim-in-work', c.simInWork);

        const design = context.design !== undefined ? context.design : designByNumber(data, cv.fresherDesign);
        if (design && design.form && design.example) {
            const allowed = new Set((design.example.customSections || []).map(s => s.id));
            const extra = (cv.customSections || []).find(s => s && !allowed.has(s.id) && hasText(s.items));
            if (extra) add('form-section', fill(c.formSection, { title: clean(extra.title) || 'Untitled' }));
            if (plain(cv.summary)) add('form-summary', c.formSummary);
        }
        return flags;
    }

    // ---------- completion ----------

    /**
     * The Builder's completion bar, where a [placeholder] does not count as filled: a part counts only when none of its
     * lines or rows has a [bracket] left. While the CV is still an example person's, it stays under 100%.
     */
    function progress(cv, data) {
        const clear = line => !/\[[^\]]{1,80}\]/.test(line);
        const own = value => { const lines = textLines(value); return lines.length > 0 && lines.every(clear); };
        const p = (cv && cv.personal) || {};
        let filled = 0;
        if (own(p.name)) filled += 1;
        if ([p.email, p.linkedin].some(own) || /\d{6,}/.test(String(p.phone || '').replace(/\D/g, ''))) filled += 1;
        if (own(cv && cv.summary)) filled += 1;
        if (own(cv && cv.skills)) filled += 1;
        // A section counts once it has a row with text and no row with a [placeholder] left.
        const rows = list => {
            const lines = (list || []).map(item => allText({ education: [item] }));
            return lines.some(l => l.length > 0) && lines.every(l => l.every(clear));
        };
        if (rows(cv && cv.education)) filled += 1.5;
        if (rows(cv && cv.experience)) filled += 1.5;
        let pct = Math.min((filled / 7) * 100, 100);
        if (data && exampleNames(data).has(plain(p.name).toLowerCase())) pct = Math.min(pct, 90);
        return pct;
    }

    // ---------- file name ----------

    /** Firstname_Lastname_CV_SA.pdf (the CV Checklist's rule); the plain files end _ATS. */
    function fileName(data, cv, ext, plainVersion) {
        const name = plain(cv && cv.personal && cv.personal.name).replace(/\[[^\]]*\]/g, '').trim();
        const words = name.split(/\s+/).map(w => w.replace(/[^A-Za-z0-9.'-]/g, '').replace(/^[.'-]+|[.'-]+$/g, '')).filter(Boolean);
        const base = words.length ? words.join('_') : 'My';
        const d = domainOf(data, cv && cv.fresherDomain);
        const parts = [base, 'CV'];
        if (d && d.short) parts.push(String(d.short).replace(/[^A-Za-z0-9&]/g, '').replace(/&/g, 'and'));
        if (plainVersion) parts.push('ATS');
        return parts.join('_') + '.' + (ext || 'pdf');
    }

    return Object.freeze({
        orderFromRanking, orderOf, defaultTarget, bulletsEndWithStop, setTrainingBlock,
        BASE_ORDER, PLAIN_TEXT_LAYOUT,
        clean, plain, textLines, fill, hasText,
        normaliseData, designFile, isDesignFile, designByNumber, designForFile, resolveRenderFile, domainOf, domainName, situationOf,
        situationFor, orderFor, suggestDesign, designsForDomain,
        signature, untouched, createBlank, createExample, applyOrder, themeFor,
        areasFor, sizesFor, bulletsFor, guessSize, experienceTargets, addBullet,
        isSimulationProject, simulationProjects, projectsTitle, withProjectsTitle, importSimulationLines,
        plainSections, plainText, plainHtml, bracketLines, bracketCount, checkCv, fileName, progress
    });
});
