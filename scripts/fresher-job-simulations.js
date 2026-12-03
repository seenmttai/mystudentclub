/**
 * MSC CA Fresher Program: Job Simulations (/msc-ca-fresher-program/job-simulations/), the site side.
 *
 * The page runs the Work Simulation engine (/articleship-program/work-simulation/js/) with its own catalogue, world,
 * storage keys and tool id. This file, loaded before the engine's scripts, sets:
 * - window.MSCWSEdition: the edition the engine's UI and store read (names, course, store keys, tool id, the 18
 *   programme domains, and the completion record: issueRecord, recordUrl, profileName);
 * - window.MSCProgress over the shared progress engine (window.MSCArticleshipProgress in fresher mode, so the account
 *   row is tool "fresher-job-simulations" and the device copy msc.fresher.job-simulations). The saved data also
 *   carries what other tools read: `earned` (one line per domain, the highest level passed) and `cvQueue`, the lines
 *   the student sent with "Add to my CV", as the CV Builder's fresher mode reads them: { domain, title, line, month, at }
 *   (plus full, level and verify).
 *
 * Load order on the page: supabase.js, supabase-init.js, fresher-programme.js, articleship-gate.js,
 * articleship-progress.js, this file, then the engine (ws-engine, ws-docs, ws-store, ws-ui).
 * Browser: window.MSCFresherJobSimulations, window.MSCWSEdition, window.MSCProgress. Node (tests): require(...).
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else {
        root.MSCFresherJobSimulations = api;
        if (!root.MSCWSEdition) root.MSCWSEdition = api.edition();
        if (!root.MSCProgress && root.MSCArticleshipProgress) root.MSCProgress = api.create();
    }
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const TOOL = 'job-simulations';
    const COURSE = 'msc-ca-freshers-program';
    const CATALOGUE_URL = 'data/catalogue.json';
    const SITE = 'https://www.mystudentclub.com';
    const VERIFY_PATH = '/msc-ca-fresher-program/job-simulations/verify/';
    const KEYS = Object.freeze({ state: 'msc-fresher:job-simulations', domain: 'msc-fresher:my-domain', queue: 'msc-fresher:cv-import' });
    const DERIVED = Object.freeze(['earned', 'cvQueue']);
    const RECORD_ID = /^[a-f0-9]{12}$/;

    const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
    const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

    /** The programme's domain ids, in its order (scripts/fresher-programme.js, generated from the LMS rows). */
    function domainIds(programme) {
        const p = programme || root.MSCFresherProgramme || {};
        return Array.isArray(p.domains) ? p.domains.map(d => d && d.slug).filter(Boolean) : [];
    }

    function client() {
        const c = root.supabaseClient;
        return c && typeof c.rpc === 'function' ? c : null;
    }

    function isLocal(loc) {
        const host = loc && loc.hostname ? loc.hostname : '';
        return host === 'localhost' || host === '127.0.0.1' || /\.pages\.dev$/.test(host);
    }

    /** The public link of a completion record: on www, or on this host while testing locally. */
    function recordUrl(id, loc) {
        const l = loc || root.location;
        const base = l && isLocal(l) && l.origin ? l.origin : SITE;
        return base + VERIFY_PATH + '?r=' + encodeURIComponent(String(id || ''));
    }

    /** The page's own state: the saved data without the keys this file adds for other tools. */
    function stateOf(data) {
        if (!isObject(data)) return null;
        const out = {};
        Object.keys(data).forEach(key => { if (!DERIVED.includes(key)) out[key] = clone(data[key]); });
        return Object.keys(out).length ? out : null;
    }

    const QUEUE_KEYS = ['domain', 'title', 'line', 'month', 'at', 'full', 'level', 'verify'];
    function queueItem(item) {
        const out = {};
        QUEUE_KEYS.forEach(k => { if (item[k] !== undefined && item[k] !== null && item[k] !== '') out[k] = k === 'at' ? Number(item[k]) || 0 : String(item[k]); });
        if (!out.at) out.at = 0;
        return out;
    }

    /** One entry per domain, the newest kept, oldest first. */
    function mergeQueue(...lists) {
        const byDomain = new Map();
        lists.forEach(list => (Array.isArray(list) ? list : []).forEach(item => {
            if (!isObject(item) || typeof item.line !== 'string' || !item.line.trim() || typeof item.domain !== 'string' || !item.domain) return;
            const next = queueItem(item);
            const held = byDomain.get(next.domain);
            if (!held || next.at >= held.at) byDomain.set(next.domain, next);
        }));
        return [...byDomain.values()].sort((a, b) => a.at - b.at);
    }

    /** The CV Builder's item for a domain's line: its title, its clause, its month (null when nothing is passed). */
    function cvItem(engine, catalogue, state, domainId, at) {
        if (!engine || !isObject(catalogue)) return null;
        const d = engine.domainById(catalogue, domainId);
        const pick = (engine.cvPicks(catalogue, state, domainId, false) || [])[0];
        const meta = pick ? engine.levelMeta(catalogue, pick) : null;
        const best = pick && state && state.levels && state.levels[pick] ? state.levels[pick].best : null;
        if (!d || !meta || !best || !best.passed || !best.clause) return null;
        const rec = state.records && state.records[pick];
        const item = {
            domain: domainId, title: d.cvName + ', Level ' + meta.number,
            line: engine.capFirst(String(best.clause).replace(/[\s.]+$/, '')) + '.', month: best.month || '',
            at: Number(at) || 0, full: engine.levelLine(catalogue, meta, best), level: pick
        };
        if (rec && RECORD_ID.test(rec.id)) item.verify = recordUrl(rec.id);
        return item;
    }

    /** One line per domain with a passed, published level, as "My CV lines" shows it. */
    function earnedLines(engine, catalogue, state) {
        if (!engine || typeof engine.domainLine !== 'function' || !isObject(catalogue) || !Array.isArray(catalogue.domains)) return null;
        const out = [];
        catalogue.domains.forEach(domain => {
            let line = null;
            try { line = engine.domainLine(catalogue, state, domain.id, false); } catch (_) { line = null; }
            if (typeof line === 'string' && line) out.push({ domain: domain.id, line });
        });
        return out;
    }

    /** The lines the student added (state.cv[domain].addedLine) that are still the domain's line, as queue items. */
    function addedItems(engine, catalogue, state) {
        const cv = isObject(state) && isObject(state.cv) ? state.cv : {};
        const out = [];
        Object.keys(cv).forEach(domain => {
            const c = cv[domain];
            if (!isObject(c) || typeof c.addedLine !== 'string') return;
            const item = cvItem(engine, catalogue, state, domain, c.addedAt);
            if (item && item.full === c.addedLine) out.push(item);
        });
        return out;
    }

    /**
     * The edition the engine's UI reads (window.MSCWSEdition). options: programme (fresher-programme data), client
     * (() => supabase client), progress (() => MSCArticleshipProgress), location.
     */
    function edition(options) {
        const opts = options || {};
        const getClient = opts.client || client;
        const getProgress = opts.progress || (() => root.MSCArticleshipProgress || null);
        return {
            id: 'fresher', name: 'Job Simulations', programme: 'MSC CA Fresher Program', course: COURSE,
            store: { tool: TOOL, keys: Object.assign({}, KEYS), domainIds: domainIds(opts.programme), source: TOOL },
            recordUrl: id => recordUrl(id, opts.location),
            /** Promise<{ id, on }>: the account's progress is sent first, so the server reads the pass. */
            issueRecord(levelId, name) {
                const c = getClient();
                if (!c) return Promise.reject(new Error('no client'));
                const P = getProgress();
                let sent = Promise.resolve();
                try {
                    if (root.MSCProgress && typeof root.MSCProgress.flush === 'function') sent = Promise.resolve(root.MSCProgress.flush());
                    else if (P && typeof P.open === 'function') sent = Promise.resolve(P.open(TOOL, { defaults: {} }).flush());
                } catch (_) { sent = Promise.resolve(); }
                const ask = () => Promise.resolve(c.rpc('fresher_simulation_record_issue', { p_level: levelId, p_name: name }));
                return sent.catch(() => null).then(ask).then(res => {
                    if (res && res.error) throw res.error;
                    const row = Array.isArray(res && res.data) ? res.data[0] : res && res.data;
                    if (!row || !RECORD_ID.test(String(row.id || ''))) throw new Error('no record');
                    return { id: String(row.id), on: String(row.passed_on || '') };
                });
            },
            /** The account's name, to fill the record's name box once (the student can change it). */
            profileName() {
                const c = getClient();
                if (!c || !c.auth || typeof c.auth.getSession !== 'function') return Promise.resolve(null);
                return Promise.resolve(c.auth.getSession()).then(res => {
                    const meta = res && res.data && res.data.session && res.data.session.user ? res.data.session.user.user_metadata || {} : {};
                    const n = meta.full_name || meta.name || '';
                    return typeof n === 'string' && n.trim() ? n.trim() : null;
                }, () => null);
            }
        };
    }

    /**
     * window.MSCProgress for the page. options (browser's when absent): progress (MSCArticleshipProgress), engine
     * (() => MSCWSEngine), catalogue (() => Promise<catalogue>), isHidden (() => boolean).
     */
    function create(options) {
        const opts = options || {};
        const progress = () => opts.progress || root.MSCArticleshipProgress || null;
        const engine = () => (typeof opts.engine === 'function' ? opts.engine() : root.MSCWSEngine) || null;
        const isHidden = opts.isHidden || (() => {
            try { return Boolean(root.document && root.document.visibilityState === 'hidden'); } catch (_) { return false; }
        });
        let catalogue = null, catalogueValue = null;
        function getCatalogue() {
            if (!catalogue) {
                const read = opts.catalogue || (() => root.fetch(CATALOGUE_URL, { credentials: 'same-origin' }).then(res => (res.ok ? res.json() : null)));
                catalogue = Promise.resolve().then(read).catch(() => null)
                    .then(value => { if (!value) catalogue = null; else catalogueValue = value; return value; });
            }
            return catalogue;
        }

        /** Two devices changed it: the engine's merge (better pass kept), queues joined. */
        function mergeData(local, remote) {
            const E = engine();
            const state = E && typeof E.mergeStates === 'function' ? E.mergeStates(stateOf(local) || {}, stateOf(remote) || {})
                : ((Number(local && local.updatedAt) || 0) >= (Number(remote && remote.updatedAt) || 0) ? stateOf(local) : stateOf(remote)) || {};
            const earned = mergeEarned(remote && remote.earned, local && local.earned);
            return Object.assign(state, { earned, cvQueue: mergeQueue(remote && remote.cvQueue, local && local.cvQueue, addedItems(E, catalogueValue, state)) });
        }
        function mergeEarned(...lists) {
            const by = new Map();
            lists.forEach(list => (Array.isArray(list) ? list : []).forEach(x => { if (isObject(x) && typeof x.line === 'string' && x.domain) by.set(x.domain, { domain: x.domain, line: x.line }); }));
            return [...by.values()];
        }

        let opened = null;
        function store() {
            const P = progress();
            if (!P || typeof P.open !== 'function') throw new Error('MSCArticleshipProgress is not on this page');
            if (!opened) opened = P.open(TOOL, { defaults: {}, merge: mergeData });
            return opened;
        }

        function load(tool) {
            if (tool !== TOOL) return Promise.resolve(null);
            const s = store();
            getCatalogue();
            return Promise.resolve(s.ready).catch(() => null).then(() => stateOf(s.get()));
        }

        function save(tool, state) {
            if (tool !== TOOL || !isObject(state)) return Promise.resolve(false);
            const s = store();
            return getCatalogue().then(cat => {
                const E = engine();
                const lines = earnedLines(E, cat, state);
                s.update(current => Object.assign(clone(state), {
                    earned: lines || (Array.isArray(current.earned) ? current.earned : []),
                    cvQueue: mergeQueue(current.cvQueue, addedItems(E, cat, state))
                }));
                if (isHidden()) s.flush();
                return true;
            });
        }

        function flush() {
            try { return Promise.resolve(store().flush()); } catch (_) { return Promise.resolve(false); }
        }

        function getDomain() {
            const P = progress();
            if (!P) return null;
            const settings = P.settings();
            return Promise.resolve(settings.ready).catch(() => null).then(() => P.getMyDomain(settings));
        }

        function setDomain(id) {
            const P = progress();
            if (!P) return null;
            if (id) return P.setMyDomain(id);
            P.settings().update(data => Object.assign(data, { myDomain: null }));
            return null;
        }

        /** entry: what the page's store sends ({ domain, line, title, month, full, level, verify, at }). */
        function addCvLine(entry) {
            if (!isObject(entry) || typeof entry.line !== 'string' || !entry.line || typeof entry.domain !== 'string') return false;
            const item = Object.assign({}, entry, { at: Number(entry.at) || Date.now() });
            store().update(current => Object.assign(current, { cvQueue: mergeQueue(current.cvQueue, [item]) }));
            return true;
        }

        return Object.freeze({ TOOL, load, save, flush, getDomain, setDomain, addCvLine, _mergeData: mergeData });
    }

    return Object.freeze({ TOOL, COURSE, KEYS, CATALOGUE_URL, VERIFY_PATH, create, edition, stateOf, mergeQueue, cvItem,
        earnedLines, addedItems, recordUrl, domainIds, isLocal });
});
