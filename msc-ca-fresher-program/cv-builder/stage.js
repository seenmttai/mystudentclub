/**
 * MSC CA Fresher Program: the CV Builder's fresher mode on /cv-builder/?stage=fresher.
 *
 * The page stays the CV Builder (form, preview, Word and PDF export, versions). This file adds, for the fresher mode only:
 * - "Choose your CV" first: rank five strengths; the ranking sets the section order (a situation of CV Templates) and
 *   suggests a design for the student's domain. Skippable, and changeable later from the Order row;
 * - the panel on top of the form: domain (from the Role Fit Quiz, ?domain= or picked here), order, design; "Start from
 *   the example" (the design's fictional, newly qualified CA) or blank; bullet ideas for a work area; the plain version;
 *   "Save a copy" under a name; job simulation lines into "Projects and Job Simulations"; the checks;
 * - the design picker: the 52 designs of CV Templates by number, and every Builder layout;
 * - ?design=N opens on design N, &example=1 also fills in its example person (CV Templates links here).
 * Pure logic: scripts/fresher-cv-builder.js. Content: cv-builder.json beside this file (generated, never typed here).
 * cv-script.js calls window.MSCFresherStage.* behind optional chaining, only in fresher mode.
 */
(function () {
    'use strict';

    const logic = window.MSCFresherCvBuilder;
    const progress = window.MSCArticleshipProgress;
    if (!logic) return;

    const DATA_URL = '/msc-ca-fresher-program/cv-builder/cv-builder.json';
    const COURSE_DAY2 = '/learning-management-system/course?course=msc-ca-freshers-program&session=3';
    const COURSE_DAY1 = '/learning-management-system/course?course=msc-ca-freshers-program&session=2';
    // Job Simulations' "Add to my CV" queue on this device: [{ domain, title, line, month, at }]. Read on open, then cleared.
    const CV_IMPORT_KEY = 'msc-fresher:cv-import';
    const COLLAPSE_KEY = 'msc.fresher.cv-builder.panel';
    const params = new URLSearchParams(window.location.search);

    const state = {
        host: null,
        data: null,
        panelOpen: null,
        ranking: [],
        rankYes: false,
        firstAttempt: null,
        scrolledFirst: false,
        bulletArea: null,
        bulletSize: null,
        bulletTarget: 0,
        showAllChecks: false,
        refreshTimer: null,
        ready: null
    };

    // ---------- small DOM helpers ----------
    function h(tag, attrs, children) {
        const el = document.createElement(tag);
        Object.entries(attrs || {}).forEach(([key, value]) => {
            if (value === null || value === undefined || value === false) return;
            if (key === 'class') el.className = value;
            else if (key === 'text') el.textContent = value;
            else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
            else el.setAttribute(key, value === true ? '' : value);
        });
        [].concat(children || []).forEach(child => {
            if (child === null || child === undefined || child === false) return;
            el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
        });
        return el;
    }

    const C = path => {
        let node = state.data ? state.data.copy : {};
        for (const key of path.split('.')) node = node && node[key];
        return typeof node === 'string' ? node : '';
    };
    const T = (path, values) => logic.fill(C(path), values);

    function isActive() {
        return Boolean(state.host && state.host.mode === 'fresher' && state.host.access === 'allow' && state.data);
    }

    function cv() { return state.host ? state.host.getCv() : {}; }

    function isLive(title, day) {
        try { return progress && progress.isRowLive ? progress.isRowLive(title, day) !== false : true; } catch (_) { return true; }
    }

    // ---------- data ----------

    /** Fetches cv-builder.json once. The Builder waits for it before it opens (the designs are its template list). */
    function load() {
        if (!state.ready) {
            state.ready = fetch(DATA_URL, { cache: 'no-cache' })
                .then(res => (res.ok ? res.json() : Promise.reject(new Error('CV Builder data ' + res.status))))
                .then(raw => {
                    const data = logic.normaliseData(raw);
                    if (!data.designs.length) throw new Error('CV Builder data is empty');
                    state.data = data;
                    return data;
                })
                .catch(error => { state.ready = null; throw error; });
        }
        return state.ready;
    }

    function myDomain() {
        const data = cv();
        if (data.fresherDomain && logic.domainOf(state.data, data.fresherDomain)) return data.fresherDomain;
        return null;
    }

    /** The domain the Builder opens on: ?domain=, else the student's domain from the Role Fit Quiz. */
    function startingDomain() {
        const fromUrl = String(params.get('domain') || '').trim().toLowerCase();
        if (fromUrl && state.data && logic.domainOf(state.data, fromUrl)) return fromUrl;
        try {
            const saved = progress && progress.getMyDomain ? progress.getMyDomain() : null;
            if (saved && state.data && logic.domainOf(state.data, saved)) return saved;
        } catch (_) { /* no settings on this device */ }
        return null;
    }

    function currentDesign() {
        return state.host ? logic.designForFile(state.data, state.host.templateFile()) : null;
    }

    // ---------- hooks called by cv-script.js ----------

    /**
     * The template ids the fresher mode adds to the Builder: the 52 designs. (No "Plain ATS" layout: the Builder's
     * plain-ats.html was made for articleship applicants and has no Work Experience; the plain version is the
     * Plain PDF and Plain Word in the Download menu.)
     */
    function templates() {
        if (!state.data) return [];
        // The toolbar shows the number only (a long name overflows it); the panel's Design row and the picker give the name.
        return state.data.designs.map(d => ({ file: d.file, name: `No. ${d.number}`, renderFile: d.renderFile }));
    }

    function resolveRenderFile(file) {
        return state.data ? logic.resolveRenderFile(state.data, file) : null;
    }

    /** A new student's first CV: the blank one for their domain, on my design pick for that domain. */
    function blankCv(current, tableSettings) {
        if (!state.data) return null;
        const seed = Object.assign({}, current || {});
        const domain = startingDomain();
        if (domain) seed.fresherDomain = domain;
        const out = logic.createBlank(state.data, seed, { tableSettings, domain });
        const design = logic.suggestDesign(state.data, domain, null);
        if (design) out.templateFile = design.file;
        out.fresherDesignAuto = true;
        return out;
    }

    /** Thumbnails: while the CV is an untouched starter (or empty), each design shows its own example person. */
    function previewSource(templateFile) {
        if (!isActive()) return null;
        const data = cv();
        if (logic.untouched(data) === null && logic.hasText(data.personal && data.personal.name)) return null;
        const design = logic.designForFile(state.data, templateFile)
            || logic.suggestDesign(state.data, myDomain(), data.fresherSituation);
        const example = logic.createExample(state.data, design, data);
        if (!example) return null;
        example.templateFile = templateFile;
        return example;
    }

    function theme(templateFile, payload) {
        if (!isActive() || !payload) return;
        // Every layout prints the firm's one-line intro under the role in this mode (cv-common.js ensureIntroLine).
        payload.introLine = true;
        const design = logic.designForFile(state.data, templateFile);
        if (!design) return;
        const set = logic.themeFor(cv(), design);
        payload.themeFont = set.font;
        payload.themeAccent = set.accent;
    }

    function layoutName(templateFile) {
        const design = state.data ? logic.designForFile(state.data, templateFile) : null;
        return design ? `Design ${design.number} · ${design.name}` : null;
    }

    function fileName(ext, plainVersion) {
        return state.data ? logic.fileName(state.data, cv(), ext, plainVersion) : null;
    }

    function plainHtml() {
        return state.data ? logic.plainHtml(state.data, cv()) : null;
    }

    // ---------- applying things to the CV ----------

    function commit(next, message, templateFile) {
        const keep = keepPlace();
        const titled = logic.withProjectsTitle(state.data, next);
        state.host.setCv(titled, { templateFile });
        if (message) state.host.toast(message);
        render();
        keep();
    }

    /** Redrawing the form moves the focus to its last rich-text box; keep the student where they tapped. */
    function keepPlace() {
        const saved = [];
        for (let el = panel && panel.parentElement; el; el = el.parentElement) saved.push([el, el.scrollTop]);
        if (document.scrollingElement) saved.push([document.scrollingElement, document.scrollingElement.scrollTop]);
        const focused = document.activeElement;
        const restore = () => {
            saved.forEach(([el, top]) => { if (el.scrollTop !== top) el.scrollTop = top; });
            const now = document.activeElement;
            if (now && now !== focused && now.closest && now.closest('.ql-editor')) now.blur();
        };
        return () => {
            restore();
            [60, 200, 450].forEach(ms => setTimeout(restore, ms));
        };
    }

    function hasOwnWriting() {
        const data = cv();
        return logic.untouched(data) === null && logic.hasText([data.personal, data.education, data.experience, data.summary]);
    }

    function confirmReplace(what) {
        if (!hasOwnWriting()) return true;
        return window.confirm(T('toasts.replace', { what }));
    }

    function useDesign(design, quiet) {
        if (!design) return;
        const data = cv();
        if (data.fresherDesign !== design.number || data.fresherDesignAuto) {
            const next = Object.assign({}, data, { fresherDesign: design.number });
            delete next.fresherDesignAuto;
            if (design.form && logic.untouched(data) !== 'example') {
                // The consulting form keeps its own rows: its order, and its headings on this CV.
                next.sectionOrder = design.example.sectionOrder.concat((data.sectionOrder || []).filter(id => !design.example.sectionOrder.includes(id)));
                next.sectionTitles = Object.assign({}, data.sectionTitles || {}, design.example.sectionTitles || {});
            }
            if (state.host.isLocked(design.file)) { state.host.choose(design.file, `No. ${design.number} ${design.name}`); return; }
            commit(next, quiet ? null : T('toasts.design', { number: design.number }), design.file);
            return;
        }
        if (state.host.templateFile() === design.file) { render(); return; }
        if (state.host.isLocked(design.file)) { state.host.choose(design.file, `No. ${design.number} ${design.name}`); return; }
        state.host.useTemplate(design.file);
        if (!quiet) state.host.toast(T('toasts.design', { number: design.number }));
        render();
    }

    function setDomain(id) {
        if (!logic.domainOf(state.data, id)) return;
        const data = cv();
        let next = Object.assign({}, data, { fresherDomain: id });
        const kind = logic.untouched(data);
        if (kind === 'blank') next = logic.createBlank(state.data, next, { domain: id });
        let file = null;
        if (data.fresherDesignAuto || !currentDesign()) {
            const design = logic.suggestDesign(state.data, id, data.fresherSituation);
            if (design) { file = design.file; next.fresherDesign = design.number; next.fresherDesignAuto = true; }
        }
        state.bulletArea = null;
        state.bulletSize = null;
        state.panelOpen = null;
        commit(next, T('toasts.domain', { domain: logic.domainName(state.data, id) }), file && !state.host.isLocked(file) ? file : undefined);
    }

    function startExample() {
        const design = currentDesign() || logic.suggestDesign(state.data, myDomain(), cv().fresherSituation);
        if (!design) return;
        if (!confirmReplace(C('starters.exampleWord'))) return;
        const next = logic.createExample(state.data, design, cv(), {});
        commit(next, C('toasts.example'), state.host.isLocked(design.file) ? undefined : design.file);
    }

    function startBlank() {
        if (!confirmReplace(C('starters.blankWord'))) return;
        commit(logic.createBlank(state.data, cv(), { domain: myDomain() }), C('toasts.blank'));
    }

    // ---------- Choose your CV ----------

    function chooseOpen() {
        const data = cv();
        if (state.panelOpen === 'choose') return true;
        return !data.fresherSituation && !data.fresherChooseDone;
    }

    function tapStrength(id) {
        const at = state.ranking.indexOf(id);
        if (at !== -1) state.ranking = state.ranking.slice(0, at);
        else state.ranking = state.ranking.concat(id);
        const all = state.data.strengths.map(s => s.id);
        if (state.ranking.length === all.length - 1) state.ranking.push(all.find(s => !state.ranking.includes(s)));
        if (state.ranking[0] !== 'marks') state.rankYes = false;
        render();
    }

    function applyRanking() {
        if (state.firstAttempt === null) return;
        const situation = logic.situationFor(state.data, state.ranking, state.rankYes, state.firstAttempt);
        if (!situation) return;
        const data = cv();
        let next = logic.applyOrder(state.data, data, situation, state.ranking);
        next.fresherRankYes = Boolean(state.rankYes);
        next.fresherFirstAttempt = state.firstAttempt;
        next.fresherChooseDone = true;
        // A blank nobody has written in yet is rebuilt from the answers (group rows, a training block).
        if (logic.untouched(data) === 'blank') next = logic.createBlank(state.data, next, { domain: myDomain() });
        let file;
        // My pick moves with a new ranking until the student chooses a design in the picker themselves.
        if (data.fresherDesignAuto || !currentDesign()) {
            const design = logic.suggestDesign(state.data, myDomain(), situation);
            if (design) {
                // An example nobody has written in follows the new pick: the design's own person.
                if (logic.untouched(data) === 'example' && data.fresherDesign !== design.number) {
                    next = Object.assign(logic.createExample(state.data, design, next, {}), { fresherChooseDone: true });
                }
                next.fresherDesign = design.number;
                next.fresherDesignAuto = true;
                if (!state.host.isLocked(design.file)) file = design.file;
            }
        }
        state.panelOpen = null;
        commit(next, C('toasts.order'), file);
    }

    function skipChoose() {
        const next = Object.assign({}, cv(), { fresherChooseDone: true });
        state.panelOpen = null;
        commit(next);
    }

    function renderChoose() {
        const data = state.data;
        const box = h('div', { class: 'fsb-choose', 'data-screen': 'choose' });
        box.appendChild(h('h3', { class: 'fsb-h3 fsb-choose-title' }, [C('choose.title')]));
        box.appendChild(h('p', { class: 'fsb-quote', text: C('choose.quote') }));
        box.appendChild(h('p', { class: 'fsb-note', text: C('choose.lead') }));
        box.appendChild(h('div', { class: 'fsb-strengths', role: 'list' }, data.strengths.map(s => {
            const n = state.ranking.indexOf(s.id) + 1;
            return h('button', {
                type: 'button', role: 'listitem', class: 'fsb-strength' + (n ? ' is-on' : ''), 'data-strength': s.id,
                'aria-pressed': String(Boolean(n)), onclick: () => tapStrength(s.id)
            }, [
                h('span', { class: 'fsb-rank', text: n ? String(n) : '' }),
                h('span', { class: 'fsb-strength-text' }, [h('b', { text: s.label }), h('span', { text: s.line })])
            ]);
        })));
        if (state.ranking[0] === 'marks') {
            box.appendChild(h('div', { class: 'fsb-q' }, [
                h('span', { text: C('choose.rankQ') }),
                h('button', { type: 'button', class: 'fsb-chip' + (state.rankYes ? ' is-on' : ''), 'aria-pressed': String(state.rankYes), 'data-answer': 'yes',
                    onclick: () => { state.rankYes = true; render(); } }, C('choose.yes')),
                h('button', { type: 'button', class: 'fsb-chip' + (!state.rankYes ? ' is-on' : ''), 'aria-pressed': String(!state.rankYes), 'data-answer': 'no',
                    onclick: () => { state.rankYes = false; render(); } }, C('choose.no'))
            ]));
        }
        // Attempts are asked, never guessed from the ranking.
        box.appendChild(h('div', { class: 'fsb-q', 'data-question': 'attempts' }, [
            h('span', { text: C('choose.attemptQ') }),
            h('button', { type: 'button', class: 'fsb-chip' + (state.firstAttempt === true ? ' is-on' : ''), 'aria-pressed': String(state.firstAttempt === true), 'data-attempt': 'yes',
                onclick: () => { state.firstAttempt = true; render(); } }, C('choose.yes')),
            h('button', { type: 'button', class: 'fsb-chip' + (state.firstAttempt === false ? ' is-on' : ''), 'aria-pressed': String(state.firstAttempt === false), 'data-attempt': 'no',
                onclick: () => { state.firstAttempt = false; render(); } }, C('choose.no'))
        ]));
        const complete = state.ranking.length === data.strengths.length && state.firstAttempt !== null;
        const situationId = complete ? logic.situationFor(data, state.ranking, state.rankYes, state.firstAttempt) : null;
        if (situationId) {
            const design = logic.suggestDesign(data, myDomain(), situationId);
            const order = logic.orderFromRanking(data, state.ranking, situationId, cv().sectionOrder)
                .filter(id => id !== 'summary').slice(0, 4).map(id => sectionName(id));
            box.appendChild(h('div', { class: 'fsb-result', 'data-situation': situationId }, [
                h('p', { text: T('choose.orderLine', { order: order.join(' · ') }) }),
                design ? h('p', { class: 'fsb-note', text: T('choose.pickLine', { number: design.number, name: design.name }) }) : null
            ]));
        }
        box.appendChild(h('div', { class: 'fsb-actions' }, [
            h('button', { type: 'button', class: 'fsb-btn', 'data-action': 'use-order', disabled: complete ? null : true, onclick: applyRanking }, C('choose.use')),
            state.ranking.length ? h('button', { type: 'button', class: 'fsb-textbtn', 'data-action': 'reset', onclick: () => { state.ranking = []; state.rankYes = false; state.firstAttempt = null; render(); } }, C('choose.reset')) : null,
            h('button', { type: 'button', class: 'fsb-textbtn', 'data-action': 'skip', onclick: () => (cv().fresherSituation ? (state.panelOpen = null, render()) : skipChoose()) }, C('choose.skip'))
        ]));
        box.appendChild(h('div', { class: 'fsb-sticky' }, [h('span', { class: 'fsb-sticky-label', text: C('choose.stickyLabel') + ':' }), ' ', C('choose.sticky')]));
        return box;
    }

    /** A section's printed name for the order line (Projects and Job Simulations for projects, as on the form). */
    function sectionName(id) {
        if (id === 'projects') return state.data.simulation.sectionTitle;
        return (state.data.sectionTitles || {})[id] || id;
    }

    /** "Articleship brand first": the Order row says what the student ranked, not a situation they may not be in. */
    function orderLabel(data) {
        const first = Array.isArray(data.fresherRanking) && data.fresherRanking[0];
        const s = first && state.data.strengths.find(x => x.id === first);
        if (s) return T('rows.orderFirst', { label: s.label });
        const situation = logic.situationOf(state.data, data.fresherSituation);
        return situation ? situation.name : C('rows.choose');
    }

    // ---------- the panel ----------

    let panel = null;

    function ensurePanel() {
        if (panel && document.body.contains(panel)) return panel;
        const content = document.querySelector('.editor-content');
        if (!content) return null;
        panel = h('section', { class: 'fsb', id: 'fresher-stage', 'aria-label': C('title') });
        content.insertBefore(panel, content.firstChild);
        return panel;
    }

    function isCollapsed() {
        try { return window.localStorage.getItem(COLLAPSE_KEY) === 'closed'; } catch (_) { return false; }
    }

    function setCollapsed(closed) {
        try { window.localStorage.setItem(COLLAPSE_KEY, closed ? 'closed' : 'open'); } catch (_) { /* per-viewer convenience only */ }
        render();
    }

    function row(key, label, value, extra, onClick, expanded) {
        return h('button', {
            type: 'button', class: 'fsb-row', 'data-row': key, 'aria-expanded': expanded === undefined ? null : String(expanded), onclick: onClick
        }, [
            h('span', { class: 'fsb-row-k', text: label }),
            h('span', { class: 'fsb-row-v' }, [value, extra || null]),
            h('span', { class: 'fsb-row-go', text: C('rows.change') })
        ]);
    }

    function tagEl(design) {
        return h('span', { class: 'fsb-tag' + (design.tag === 'ATS-safe' ? ' is-ats' : ''), text: design.tag });
    }

    function renderDomainPick() {
        const current = myDomain();
        const select = h('select', { class: 'fsb-select', id: 'fsb-domain', 'aria-label': C('domainPick'), onchange: event => setDomain(event.target.value) },
            [h('option', { value: '', text: C('rows.choose'), disabled: true, selected: current ? null : true })].concat(state.data.domains.map(d =>
                h('option', { value: d.id, text: d.name, selected: d.id === current ? true : null }))));
        return h('label', { class: 'fsb-field' }, [h('span', { class: 'fsb-field-k', text: C('domainPick') }), select]);
    }

    function renderStarters(kind, design) {
        const exampleName = design && design.example ? logic.plain(design.example.personal.name) : '';
        const sub = exampleName ? `${exampleName}, ${logic.domainName(state.data, design.domain)}` : '';
        if (kind || !hasOwnWriting()) {
            return h('div', { class: 'fsb-start' }, [
                h('button', { type: 'button', class: 'fsb-btn' + (kind === 'example' ? ' is-secondary' : ''), 'data-action': 'example', onclick: startExample }, [
                    C('starters.example'), sub ? h('span', { class: 'fsb-btn-sub', text: sub }) : null
                ]),
                h('button', { type: 'button', class: 'fsb-btn is-secondary', 'data-action': 'blank', onclick: startBlank }, C('starters.blank'))
            ]);
        }
        return h('p', { class: 'fsb-note fsb-restart' }, [C('starters.again') + ' ',
            h('button', { type: 'button', class: 'fsb-textbtn', 'data-action': 'example', onclick: startExample }, C('starters.exampleWord')),
            ' · ',
            h('button', { type: 'button', class: 'fsb-textbtn', 'data-action': 'blank', onclick: startBlank }, C('starters.blankWord'))]);
    }

    // Bullet ideas: a work area (the domain's own first), a firm size, five lines; a tap adds one to a block.
    function renderBullets(data) {
        const open = state.panelOpen === 'bullets';
        const areas = logic.areasFor(state.data, myDomain());
        const wrap = h('div', { class: 'fsb-block', 'data-block': 'bullets' }, [
            row('bullets', C('bullets.title'), (areas.find(a => a.id === state.bulletArea) || areas[0] || {}).title || '', null,
                () => { state.panelOpen = open ? null : 'bullets'; render(); }, open)
        ]);
        if (!open || !areas.length) return wrap;
        const area = areas.find(a => a.id === state.bulletArea) || areas[0];
        state.bulletArea = area.id;
        const sizes = logic.sizesFor(state.data, area);
        if (!sizes.some(s => s.id === state.bulletSize)) state.bulletSize = logic.guessSize(data, area) || (sizes[0] && sizes[0].id);
        const targets = logic.experienceTargets(data);
        // An industrial-training area starts its own block unless the student picks one.
        // Unless the student picks a block, a line goes to a general sub-heading ("Across clients") or a new block:
        // never under one client's sub-heading, where it would describe the wrong company.
        if (state.bulletAreaSeen !== area.id || state.bulletTarget >= targets.length || state.bulletTarget < -1) {
            state.bulletTarget = logic.defaultTarget(data, area);
        }
        state.bulletAreaSeen = area.id;
        const body = h('div', { class: 'fsb-bullets' }, [
            h('label', { class: 'fsb-field' }, [h('span', { class: 'fsb-field-k', text: C('bullets.area') }),
                h('select', { class: 'fsb-select', 'data-field': 'area', onchange: event => { state.bulletArea = event.target.value; state.bulletSize = null; render(); } },
                    areas.map(a => h('option', { value: a.id, text: a.title, selected: a.id === area.id ? true : null })))]),
            h('div', { class: 'fsb-chips', role: 'group', 'aria-label': C('bullets.area') }, sizes.map(s => h('button', {
                type: 'button', class: 'fsb-chip' + (s.id === state.bulletSize ? ' is-on' : ''), 'aria-pressed': String(s.id === state.bulletSize),
                'data-size': s.id, onclick: () => { state.bulletSize = s.id; render(); }
            }, s.label.charAt(0).toUpperCase() + s.label.slice(1)))),
            h('label', { class: 'fsb-field' }, [h('span', { class: 'fsb-field-k', text: T('bullets.to', { where: '' }).replace(/:\s*$/, '') }),
                h('select', { class: 'fsb-select', 'data-field': 'target', onchange: event => { state.bulletTarget = Number(event.target.value); } },
                    targets.map(t => h('option', { value: String(t.index), text: t.label, selected: t.index === state.bulletTarget ? true : null }))
                        .concat(h('option', { value: '-1', text: C('bullets.newBlock'), selected: state.bulletTarget === -1 ? true : null })))]),
            h('ul', { class: 'fsb-lines' }, logic.bulletsFor(area, state.bulletSize).map(b => h('li', { 'data-line': b.id }, [
                h('span', { class: 'fsb-line-text', text: b.template }),
                h('button', { type: 'button', class: 'fsb-add', 'aria-label': `${C('bullets.add')}: ${b.text}`, onclick: () => addLine(b, area) }, C('bullets.add'))
            ]))),
            h('p', { class: 'fsb-note', text: C('bullets.note') })
        ]);
        wrap.appendChild(body);
        return wrap;
    }

    function addLine(bullet, area) {
        const data = cv();
        const targets = logic.experienceTargets(data);
        const index = state.bulletTarget === -1 || !targets.length ? -1 : (targets[state.bulletTarget] || targets[0]).index;
        const result = logic.addBullet(data, bullet.template, index, area);
        if (index === -1) state.bulletTarget = result.index;
        commit(result.cv, C('bullets.added'));
        const details = document.querySelector('details[data-section="experience"]');
        if (details) details.open = true;
        // Where it went: the block lights up in the form (the toast stays short).
        setTimeout(() => {
            const card = document.querySelectorAll('#exp-container > .list-item')[result.index];
            if (!card) return;
            card.classList.remove('fsb-flash');
            void card.offsetWidth;
            card.classList.add('fsb-flash');
            setTimeout(() => card.classList.remove('fsb-flash'), 2600);
        }, 350);
    }

    function renderPlain() {
        return h('div', { class: 'fsb-block fsb-plain', 'data-block': 'plain' }, [
            h('h3', { class: 'fsb-h3', text: C('plain.title') }),
            h('p', { class: 'fsb-note', text: C('plain.line') }),
            h('div', { class: 'fsb-two' }, [
                h('button', { type: 'button', class: 'fsb-btn is-secondary', 'data-action': 'copy-plain', onclick: copyPlain }, C('plain.copy')),
                h('button', { type: 'button', class: 'fsb-btn is-secondary', 'data-action': 'txt-plain', onclick: downloadTxt }, C('plain.txt'))
            ])
        ]);
    }

    function copyPlain() {
        const text = logic.plainText(state.data, cv());
        const done = () => state.host.toast(C('plain.copied'));
        const fallback = () => {
            const area = h('textarea', { class: 'fsb-offscreen', 'aria-hidden': 'true', readonly: true });
            area.value = text;
            document.body.appendChild(area);
            area.select();
            try { document.execCommand('copy'); done(); } catch (_) { /* nothing more to try */ }
            area.remove();
        };
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
            else fallback();
        } catch (_) { fallback(); }
    }

    function downloadTxt() {
        const text = logic.plainText(state.data, cv());
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const name = logic.fileName(state.data, cv(), 'txt', true);
        if (typeof window.triggerBlobDownload === 'function') { window.triggerBlobDownload(blob, name); return; }
        const url = URL.createObjectURL(blob);
        const link = h('a', { href: url, download: name, style: 'display:none' });
        document.body.appendChild(link);
        link.click();
        setTimeout(() => { link.remove(); URL.revokeObjectURL(url); }, 1000);
    }

    function saveCopy() {
        const domain = logic.domainName(state.data, myDomain()) || 'My';
        const name = window.prompt(C('copyOf.prompt'), T('copyOf.default', { domain }));
        const clean = logic.clean(name || '');
        if (!clean) return;
        if (state.host.saveCopy(clean.slice(0, 80))) state.host.toast(T('copyOf.saved', { name: clean.slice(0, 80) }));
    }

    function renderSims(data) {
        const fresh = newQueued();
        const box = h('div', { class: 'fsb-block', 'data-block': 'sims' });
        if (fresh.length) {
            box.appendChild(h('button', { type: 'button', class: 'fsb-btn is-secondary is-block', 'data-action': 'add-sims', onclick: () => importLines(fresh) },
                T(fresh.length === 1 ? 'sims.add' : 'sims.addMany', { n: fresh.length })));
        } else if (!logic.simulationProjects(data).length && isLive('Job Simulations', 1)) {
            box.appendChild(h('p', { class: 'fsb-note' }, [C('sims.earn') + ' ', h('a', { class: 'fsb-link', href: COURSE_DAY1, text: C('sims.earnLink') }), '.']));
        }
        return box.childNodes.length ? box : null;
    }

    function renderChecks(data) {
        const flags = logic.checkCv(state.data, data, { domain: myDomain(), overflow: state.host.overflow && state.host.overflow(), design: currentDesign() });
        const wrap = h('div', { class: 'fsb-checks' });
        if (!flags.length) {
            wrap.appendChild(h('p', { class: 'fsb-ok' }, isLive('CV Checklist', 2)
                ? [C('checks.ok') + ' ', h('a', { href: COURSE_DAY2, class: 'fsb-link', text: C('checks.okLink') }), '.']
                : [C('checks.ok').replace(/\s*Next:\s*$/, '')]));
            return wrap;
        }
        const shown = state.showAllChecks ? flags : flags.slice(0, 3);
        wrap.appendChild(h('h3', { class: 'fsb-h3' }, [C('checks.title') + ' ', h('span', { class: 'fsb-count-pill', text: String(flags.length) })]));
        wrap.appendChild(h('ul', { class: 'fsb-flags' }, shown.map(flag => h('li', { 'data-flag': flag.id, text: flag.text }))));
        if (flags.length > shown.length) {
            wrap.appendChild(h('button', { type: 'button', class: 'fsb-textbtn', onclick: () => { state.showAllChecks = true; render(); } },
                T('checks.showAll', { n: flags.length })));
        }
        return wrap;
    }

    function render() {
        if (!isActive()) return;
        const el = ensurePanel();
        if (!el) return;
        document.body.classList.add('fsb-on');
        const data = cv();
        const domainId = myDomain();
        const design = currentDesign();
        const situation = logic.situationOf(state.data, data.fresherSituation);
        const kind = logic.untouched(data);
        const collapsed = isCollapsed();
        const templateName = (document.getElementById('current-template-name') || {}).textContent || '';
        const designText = design ? `No. ${design.number} · ${design.name}` : (templateName || C('rows.choose'));

        const head = h('div', { class: 'fsb-head' }, [
            h('a', { class: 'fsb-back', href: COURSE_DAY2, text: C('back') }),
            h('div', { class: 'fsb-head-row' }, [
                h('h2', { class: 'fsb-title' }, [C('title').replace(/\s*CV$/, ' '), h('span', { class: 'fsb-mark', text: 'CV' })]),
                h('button', {
                    type: 'button', class: 'fsb-fold', 'aria-expanded': String(!collapsed), 'aria-controls': 'fsb-body',
                    'aria-label': collapsed ? C('fold.show') : C('fold.hide'), onclick: () => setCollapsed(!collapsed)
                })
            ])
        ]);
        relabelSections(data);
        if (collapsed) {
            el.classList.add('is-folded');
            const flags = logic.checkCv(state.data, data, { domain: domainId, design });
            el.replaceChildren(head, h('p', { class: 'fsb-note fsb-folded-line', text:
                [logic.domainName(state.data, domainId), designText, flags.length ? `${flags.length} to fix` : ''].filter(Boolean).join(' · ') }));
            return;
        }
        el.classList.remove('is-folded');
        const choosing = chooseOpen();
        if (!choosing) state.restored = false;
        // The first screen is the thing to do: the completion bar and the empty versions list wait until it is done.
        document.body.classList.toggle('fsb-first', choosing);
        el.classList.toggle('is-choosing', choosing);
        if (choosing) {
            // The saved ranking and answers come back once per opening; "Start again" then really starts again.
            if (!state.restored) {
                state.restored = true;
                if (Array.isArray(data.fresherRanking)) { state.ranking = data.fresherRanking.slice(); state.rankYes = Boolean(data.fresherRankYes); }
                if (typeof data.fresherFirstAttempt === 'boolean') state.firstAttempt = data.fresherFirstAttempt;
            }
            el.replaceChildren(head, h('div', { id: 'fsb-body' }, [domainId ? null : renderDomainPick(), renderChoose()]));
            if (!state.scrolledFirst) {
                state.scrolledFirst = true;
                // On a phone the Builder's buttons fill the top half: bring the five cards and the button into view.
                setTimeout(() => { try { el.scrollIntoView({ block: 'start' }); } catch (_) { /* old browsers */ } }, 60);
            }
            return;
        }
        const body = h('div', { id: 'fsb-body' }, [
            h('div', { class: 'fsb-rows' }, [
                row('domain', C('rows.domain'), logic.domainName(state.data, domainId) || C('rows.choose'), null,
                    () => { state.panelOpen = state.panelOpen === 'domain' ? null : 'domain'; render(); }, state.panelOpen === 'domain' || !domainId),
                state.panelOpen === 'domain' || !domainId ? renderDomainPick() : null,
                row('order', C('rows.order'), orderLabel(data), null,
                    () => { state.panelOpen = 'choose'; state.ranking = Array.isArray(data.fresherRanking) ? data.fresherRanking.slice() : []; render(); }),
                row('design', C('rows.design'), designText, design ? tagEl(design) : null, () => { state.host.openTemplates(); })
            ]),
            renderStarters(kind, design || logic.suggestDesign(state.data, domainId, data.fresherSituation)),
            renderBullets(data),
            renderSims(data),
            renderPlain(),
            h('button', { type: 'button', class: 'fsb-btn is-secondary is-block', 'data-action': 'save-copy', onclick: saveCopy }, C('copyOf.button')),
            renderChecks(data)
        ]);
        el.replaceChildren(head, body);
    }

    /** The form's section names say the fresher titles (Projects and Job Simulations, Positions of Responsibility). */
    function relabelSections(data) {
        const set = (section, text) => {
            const span = document.querySelector(`details[data-section="${section}"] > summary > span`);
            if (span && text && span.textContent !== text) span.textContent = text;
        };
        set('projects', state.data.simulation.sectionTitle);
        set('leadership', (state.data.sectionTitles || {}).leadership);
        set('experience', (state.data.sectionTitles || {}).experience);
        const title = document.getElementById('inp-title-projects');
        if (title) title.placeholder = `Default: ${logic.projectsTitle(state.data, data)}`;
    }

    // ---------- job simulation lines ----------

    function localQueue() {
        try {
            const list = JSON.parse(window.localStorage.getItem(CV_IMPORT_KEY) || '[]');
            return Array.isArray(list) ? list.filter(item => item && typeof item.line === 'string') : [];
        } catch (_) { return []; }
    }

    function accountQueue() {
        try {
            const saved = progress && progress.open ? progress.open('job-simulations', { defaults: {} }).get() : null;
            return (saved && Array.isArray(saved.cvQueue)) ? saved.cvQueue.filter(item => item && typeof item.line === 'string') : [];
        } catch (_) { return []; }
    }

    /** Lines sent from Job Simulations that are not on this CV and were never added to it before. */
    function newQueued() {
        const data = cv();
        const done = new Set((data.fresherImported || []).map(line => logic.clean(line).toLowerCase()));
        const seen = new Set();
        return accountQueue().concat(localQueue()).filter(item => {
            const key = logic.clean(item.line).toLowerCase();
            if (!key || done.has(key) || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    function importLines(items) {
        if (!items.length) return;
        const result = logic.importSimulationLines(state.data, cv(), items);
        const next = result.cv;
        next.fresherImported = Array.from(new Set([...(next.fresherImported || []), ...items.map(item => logic.clean(item.line))]));
        commit(next, C('sims.added'));
        try { window.localStorage.removeItem(CV_IMPORT_KEY); } catch (_) { /* nothing queued either */ }
        const details = document.querySelector('details[data-section="projects"]');
        if (details) details.open = true;
    }

    // ---------- the design picker ----------

    const picker = { tab: 'designs', filter: 'domain' };

    function renderTemplateCards(grid, currentTemplate) {
        if (!isActive()) return false;
        const sidebar = document.getElementById('template-sidebar');
        let tabs = document.getElementById('fsb-tabs');
        if (!tabs && sidebar) { tabs = h('div', { id: 'fsb-tabs', class: 'fsb-tabs', role: 'tablist' }); sidebar.insertBefore(tabs, grid); }
        let filters = document.getElementById('fsb-filters');
        if (!filters && sidebar) { filters = h('div', { id: 'fsb-filters', class: 'fsb-filters' }); sidebar.insertBefore(filters, grid); }
        const header = sidebar && sidebar.querySelector('.template-sidebar-header h3');
        if (header) header.textContent = C('picker.title');
        // The "All" tab offers only the Builder layouts that print every part of a fresher CV (checked in Chrome).
        const okLayouts = Array.isArray(state.data.layoutsOk) && state.data.layoutsOk.length ? state.data.layoutsOk : null;
        const layouts = state.host.gallery().filter(layout => !okLayouts || okLayouts.includes(layout.file));
        const designs = state.data.designs;
        const domainId = myDomain();
        const domain = logic.domainOf(state.data, domainId);
        const chips = [{ id: 'all', label: T('picker.allDesigns', { n: designs.length }) }];
        if (domain) chips.unshift({ id: 'domain', label: T('picker.forDomain', { short: domain.short }) });
        const situation = logic.situationOf(state.data, cv().fresherSituation);
        if (situation) chips.push({ id: 'order', label: C('picker.forOrder') });
        chips.push({ id: 'ats', label: C('picker.ats') });
        if (!chips.some(c => c.id === picker.filter)) picker.filter = chips[0].id;
        if (tabs) {
            tabs.replaceChildren(
                h('button', { type: 'button', role: 'tab', class: 'fsb-tab' + (picker.tab === 'designs' ? ' is-on' : ''), 'aria-selected': String(picker.tab === 'designs'),
                    onclick: () => { picker.tab = 'designs'; state.host.renderCards(); } }, T('picker.designs', { n: designs.length })),
                h('button', { type: 'button', role: 'tab', class: 'fsb-tab' + (picker.tab === 'all' ? ' is-on' : ''), 'aria-selected': String(picker.tab === 'all'),
                    onclick: () => { picker.tab = 'all'; state.host.renderCards(); } }, T('picker.all', { n: layouts.length }))
            );
        }
        if (filters) {
            filters.hidden = picker.tab !== 'designs';
            filters.replaceChildren(
                h('div', { class: 'fsb-chips', role: 'group' }, chips.map(chip => h('button', {
                    type: 'button', class: 'fsb-chip' + (picker.filter === chip.id ? ' is-on' : ''), 'aria-pressed': String(picker.filter === chip.id),
                    'data-filter': chip.id, onclick: () => { picker.filter = chip.id; state.host.renderCards(); }
                }, chip.label))),
                h('p', { class: 'fsb-legend' }, [h('span', { class: 'fsb-tag is-ats', text: 'ATS-safe' }), ' ' + C('picker.legendAts') + ' ',
                    h('span', { class: 'fsb-tag', text: 'Print' }), ' ' + C('picker.legendPrint')])
            );
        }
        const pick = logic.suggestDesign(state.data, domainId, cv().fresherSituation);
        const forOrder = situation ? [situation.pick].concat(situation.also || []).map(n => logic.designByNumber(state.data, n)).filter(Boolean) : [];
        const shown = picker.filter === 'domain' ? logic.designsForDomain(state.data, domainId)
            : picker.filter === 'order' ? forOrder
            : picker.filter === 'ats' ? designs.filter(d => d.tag === 'ATS-safe') : designs;
        const items = picker.tab === 'all'
            ? layouts.map(layout => ({ file: layout.file, renderFile: layout.renderFile || layout.file, title: layout.name, design: null }))
            : shown.map(d => ({ file: d.file, renderFile: d.renderFile, title: d.name, design: d }));
        grid.classList.toggle('fsb-grid', picker.tab === 'designs');
        grid.replaceChildren(...items.map(item => {
            const locked = state.host.isLocked(item.file);
            const design = item.design;
            const card = h('div', {
                class: 'template-card fsb-card' + (item.file === currentTemplate ? ' active' : '') + (locked ? ' locked' : ''),
                role: 'button', tabindex: '0', 'data-file': item.file, 'data-number': design ? String(design.number) : null,
                'aria-label': design ? `Design ${design.number}, ${design.name}, ${design.tag}` : item.title
            }, [
                h('div', { class: 'template-card-preview' }, [
                    h('iframe', { 'data-src': item.renderFile, 'data-template': item.file, title: item.title, tabindex: '-1' }),
                    h('div', { class: 'template-loading fsb-loading', text: 'Loading…' }),
                    locked ? h('div', { class: 'template-lock-scrim' }) : null,
                    locked ? h('div', { class: 'template-premium-badge', text: 'PREMIUM' }) : null
                ]),
                h('div', { class: 'template-card-name fsb-card-name' }, [
                    design ? h('span', { class: 'fsb-no', text: `No. ${design.number}` }) : null,
                    h('span', { class: 'fsb-card-title', text: item.title }),
                    design ? tagEl(design) : null,
                    pick && design && pick.number === design.number ? h('span', { class: 'fsb-badge', text: C('picker.yourPick') }) : null
                ]),
                // What the Builder draws, not a promise of 2.2's look or another student's case.
                design ? h('p', { class: 'fsb-card-line', text: design.line || '' }) : null
            ]);
            const choose = () => {
                if (design && !locked) { useDesign(design); state.host.closeTemplates(); return; }
                state.host.choose(item.file, design ? `No. ${design.number} ${design.name}` : item.title);
                render();
            };
            card.addEventListener('click', choose);
            card.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); } });
            return card;
        }));
        return true;
    }

    // The Download menu also offers the plain version as PDF and Word (same facts, one column).
    function addDownloadItems() {
        const menu = document.getElementById('download-menu-popover');
        if (!menu || menu.querySelector('[data-plain]')) return;
        [['plain-pdf', C('plain.pdf')], ['plain-docx', C('plain.docx')]].forEach(([format, label]) => {
            menu.appendChild(h('button', { type: 'button', class: 'dropdown-item', 'data-plain': format,
                onclick: () => { if (typeof window.downloadCvFile === 'function') window.downloadCvFile(format); } }, label));
        });
    }

    // ---------- start-up ----------

    /**
     * On a phone the Builder pins the completion bar and the versions list above the form. In fresher mode they move
     * into the form's own scroll, above the panel, so they scroll away while the student works.
     */
    function moveProgressOnPhone() {
        try {
            if (!window.matchMedia || !window.matchMedia('(max-width: 768px)').matches) return;
            const content = document.querySelector('.editor-content');
            if (!content) return;
            const box = document.createElement('div');
            box.className = 'fsb-progress-box';
            ['.progress-head', '.progress-track', '#history-strip'].forEach(sel => {
                const el = document.querySelector(sel);
                if (el && !content.contains(el)) box.appendChild(el);
            });
            if (box.childNodes.length) content.insertBefore(box, content.firstChild);
        } catch (_) { /* the Builder's own layout stays */ }
    }

    function scheduleRender() {
        if (state.refreshTimer) clearTimeout(state.refreshTimer);
        state.refreshTimer = setTimeout(() => { state.refreshTimer = null; render(); }, 250);
    }

    /** Puts a design on once the Builder knows whether the student may use it (premium layouts need an enrolment). */
    async function openOnDesign(design, startFile) {
        const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
        for (let waited = 0; state.host.isLocked(design.file) && waited < 15000; waited += 250) {
            if (state.host.templateFile() !== startFile) return false;
            await sleep(250);
        }
        if (state.host.isLocked(design.file) || state.host.templateFile() !== startFile) return false;
        if (state.host.templateFile() !== design.file) state.host.useTemplate(design.file);
        render();
        return true;
    }

    function useAccountClient() {
        if (typeof window.getSupabaseClient !== 'function' && !window.supabaseClient) {
            window.getSupabaseClient = () => window.mscSupabase || null;
        }
        const pullAll = () => {
            if (!progress || !progress.open) return;
            try {
                progress.settings().pull().then(() => {
                    const data = cv();
                    const domain = startingDomain();
                    if (!data.fresherDomain && domain) setDomain(domain);
                    else scheduleRender();
                }, () => {});
            } catch (_) { /* local only */ }
            try { progress.open('job-simulations', { defaults: {} }).pull().then(scheduleRender, () => {}); } catch (_) { /* local only */ }
        };
        if (window.mscSupabase) pullAll();
        window.addEventListener('msc-supabase-ready', pullAll, { once: true });
    }

    async function init(host) {
        if (!host || host.mode !== 'fresher' || host.access !== 'allow') return;
        state.host = host;
        await load();
        logic.setTrainingBlock(state.data.trainingBlock);
        moveProgressOnPhone();
        document.body.classList.add('fsb-on');
        addDownloadItems();

        // The domain: kept on the CV once set; else ?domain= or the Role Fit Quiz's.
        const data = cv();
        const domain = startingDomain();
        if (!data.fresherDomain && domain) {
            const next = Object.assign({}, data, { fresherDomain: domain });
            state.host.setCv(logic.untouched(data) === 'blank' ? logic.createBlank(state.data, next, { domain }) : next);
        }

        // A link from CV Templates: ?design=N opens on that design; &example=1 also fills in its example person.
        const linked = logic.designByNumber(state.data, params.get('design'));
        let design = linked;
        if (linked && !cv().fresherDomain) {
            // Opened from a design with no domain set yet: the CV takes the design's domain.
            const base = Object.assign({}, cv(), { fresherDomain: linked.domain });
            state.host.setCv(logic.untouched(cv()) === 'blank' ? logic.createBlank(state.data, base, { domain: linked.domain }) : base);
        }
        if (!design && cv().fresherDesignAuto) design = logic.suggestDesign(state.data, myDomain(), cv().fresherSituation);
        if (linked && cv().fresherChooseDone !== true && !cv().fresherSituation) {
            // Arriving with a design already picked: the strength screen stays one tap away on the Order row.
            const next = Object.assign({}, cv(), { fresherChooseDone: true });
            state.host.setCv(next);
        }
        render();
        useAccountClient();
        if (design) {
            openOnDesign(design, state.host.templateFile()).then(opened => {
                if (!linked) return;
                const next = Object.assign({}, cv(), { fresherDesign: linked.number });
                delete next.fresherDesignAuto;
                if (opened && params.get('example') === '1') {
                    if (!hasOwnWriting() || logic.untouched(cv())) commit(logic.createExample(state.data, linked, next, {}), C('toasts.example'), linked.file);
                    else startExample();
                } else {
                    state.host.setCv(next);
                    render();
                }
            });
        }
        if (progress && progress.onSettingsChange) {
            progress.onSettingsChange(() => {
                const saved = startingDomain();
                if (!cv().fresherDomain && saved) setDomain(saved);
                else scheduleRender();
            });
        }
        // Lines from Job Simulations arrive by themselves (the student tapped "Add to my CV" there); deleted ones stay deleted.
        const queued = newQueued();
        if (queued.length) importLines(queued);
    }

    window.MSCFresherStage = Object.freeze({
        load,
        isActive,
        init: host => { init(host).catch(error => { if (window.console) window.console.error(error); }); },
        templates,
        resolveRenderFile,
        blankCv,
        previewSource,
        theme,
        layoutName,
        fileName,
        plainHtml,
        // The completion bar runs before the panel starts, so it needs only the data.
        progress: data => (state.data ? logic.progress(data, state.data) : null),
        renderTemplateCards,
        onChange: () => { if (isActive()) scheduleRender(); },
        // For tests and debugging only.
        _state: state
    });
})();
