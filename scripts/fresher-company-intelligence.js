/**
 * MSC CA Fresher Program: Company Interview Intelligence (/msc-ca-fresher-program/company-interview-intelligence/).
 * Searchable intelligence cards for 100 major CA fresher recruiters across all 10 employer tiers:
 * campus vs off-campus CTC bands, round timeline, filters observed, top 5 interview focus areas,
 * Padam's insider tip, side-by-side 2-company comparison, shortlist bookmarking, and My Interview Debrief drawer.
 *
 * Browser: window.MSCFresherCompanyIntel.start(). Node (tests): require('./scripts/fresher-company-intelligence.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherCompanyIntel = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const TOOL = 'company-intel';
    const DATA_URL = '/msc-ca-fresher-program/company-interview-intelligence/companies-intel.json';
    const FALLBACK_KEY = 'msc.fresher.company-intel.fallback';

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    // ---------------- Pure Logic ----------------

    function defaultState() {
        return {
            bookmarks: [],      // [companyKey]
            compare: [],        // up to 2 companyKeys
            debriefs: [],       // [{ id, companyKey, companyName, domain, channel, date, rounds, difficulty, outcome, questions, takeaway }]
        };
    }

    function filterCompanies(companies, filters, bookmarks) {
        const q = String(filters.query || '').trim().toLowerCase();
        const bmSet = new Set(bookmarks || []);
        return (companies || []).filter(c => {
            if (filters.onlyBookmarked && !bmSet.has(c.key)) return false;
            if (filters.tier && filters.tier !== 'all' && c.tier !== filters.tier) return false;
            if (filters.domain && filters.domain !== 'all') {
                if (!c.domains.some(d => d.id === filters.domain)) return false;
            }
            if (filters.hasGd && !c.has_gd) return false;
            if (filters.hasTest && !c.has_test) return false;
            if (filters.campusOnly && !c.campus_recruiter) return false;
            if (q) {
                const hay = [
                    c.name, c.tier_label,
                    c.domains.map(d => d.name).join(' '),
                    c.cities.join(' '),
                    c.focus_questions.join(' '),
                    c.padam_tip,
                ].join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    function toggleCompareList(current, key) {
        const arr = Array.isArray(current) ? current.slice() : [];
        const idx = arr.indexOf(key);
        if (idx >= 0) {
            arr.splice(idx, 1);
            return arr;
        }
        if (arr.length >= 2) arr.shift();
        arr.push(key);
        return arr;
    }

    function buildDebriefCsv(debriefs) {
        const rows = [['Date', 'Company', 'Domain', 'Channel', 'Rounds Faced', 'Difficulty', 'Status', 'Questions Asked', 'Key Takeaway']];
        (debriefs || []).forEach(d => {
            rows.push([d.date, d.companyName, d.domain, d.channel, d.rounds, d.difficulty, d.outcome, d.questions, d.takeaway]);
        });
        const cell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        return rows.map(r => r.map(cell).join(',')).join('\r\n');
    }

    // ---------------- Storage Adapter ----------------

    function createAdapter() {
        const prog = root.MSCArticleshipProgress || null;
        if (prog && typeof prog.open === 'function') {
            let myDomain = null;
            try { myDomain = prog.getMyDomain(); } catch (_) {}
            const store = prog.open(TOOL, { defaults: defaultState() });
            return {
                get: () => store.get(),
                update: fn => store.update(fn),
                subscribe: fn => store.subscribe(fn),
                myDomain,
            };
        }
        const load = () => {
            try {
                const raw = root.localStorage && root.localStorage.getItem(FALLBACK_KEY);
                return Object.assign(defaultState(), raw ? JSON.parse(raw) : {});
            } catch (_) { return defaultState(); }
        };
        let mem = load();
        return {
            get: () => JSON.parse(JSON.stringify(mem)),
            update: fn => {
                const copy = JSON.parse(JSON.stringify(mem));
                mem = fn(copy) || copy;
                try { if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(mem)); } catch (_) {}
                return mem;
            },
            subscribe: () => () => {},
            myDomain: null,
        };
    }

    // ---------------- Renderers ----------------

    function payCellHtml(label, cell) {
        if (!cell) {
            return '<div class="ci-pay-box"><span>' + esc(label) + '</span><b>Varies by role</b><small>Check latest hiring post</small></div>';
        }
        const sub = cell.basis + (cell.fixed_pct ? ' · ~' + cell.fixed_pct + '% fixed' : '');
        return '<div class="ci-pay-box"><span>' + esc(label) + '</span><b>' + esc(cell.text) + '</b><small>' + esc(sub) + '</small></div>';
    }

    function companyCardHtml(c, state) {
        const isBm = (state.bookmarks || []).includes(c.key);
        const isCmp = (state.compare || []).includes(c.key);
        const myDebriefs = (state.debriefs || []).filter(d => d.companyKey === c.key);

        const domPills = c.domains.map(d => '<span class="ci-pill">' + esc(d.name) + '</span>').join('');
        const flags = [
            c.campus_recruiter ? '<span class="ci-pill is-campus">ICAI Campus</span>' : '',
            c.has_test ? '<span class="ci-pill is-flag">Has Test</span>' : '',
            c.has_gd ? '<span class="ci-pill is-flag">Has GD</span>' : '',
        ].filter(Boolean).join('');

        const roundsHtml = c.rounds.map((r, i) =>
            '<li><span class="ci-step-n">' + (i + 1) + '</span><span>' + esc(r) + '</span></li>'
        ).join('');

        const qHtml = c.focus_questions.map(q => '<li>' + esc(q) + '</li>').join('');

        return (
            '<article class="ci-card" data-key="' + esc(c.key) + '">' +
            '<div class="ci-card-head">' +
            '<div>' +
            '<span class="ci-tier">' + esc(c.tier_label) + '</span>' +
            '<h2 class="ci-card-title">' + esc(c.name) + '</h2>' +
            '<p class="ci-cities">' + esc(c.cities.join(' · ')) + '</p>' +
            '</div>' +
            '<div class="ci-card-tools">' +
            '<button type="button" class="ci-icon-btn' + (isCmp ? ' is-on' : '') + '" data-compare="' + esc(c.key) + '" aria-pressed="' + (isCmp ? 'true' : 'false') + '">' + (isCmp ? 'Comparing' : 'Compare') + '</button>' +
            '<button type="button" class="ci-icon-btn' + (isBm ? ' is-on' : '') + '" data-bookmark="' + esc(c.key) + '" aria-pressed="' + (isBm ? 'true' : 'false') + '">' + (isBm ? '★ Saved' : '☆ Save') + '</button>' +
            '</div>' +
            '</div>' +

            '<div class="ci-pills">' + domPills + flags + '</div>' +

            '<div class="ci-pay-grid">' +
            payCellHtml('ICAI Campus CTC', c.ctc_campus) +
            payCellHtml('Off-Campus CTC', c.ctc_offcampus) +
            '</div>' +

            '<div>' +
            '<p class="ci-sec-label">Typical Round Structure</p>' +
            '<ol class="ci-timeline">' + roundsHtml + '</ol>' +
            '</div>' +

            '<details class="ci-details">' +
            '<summary>Who Interviews, Response Cycle &amp; Shortlist Filters</summary>' +
            '<div class="ci-details-body"><dl class="ci-kv">' +
            '<dt>Who Interviews</dt><dd>' + esc(c.who_interviews) + '</dd>' +
            '<dt>Typical Response Cycle</dt><dd>' + esc(c.response_cycle) + '</dd>' +
            '<dt>Attempts Observed</dt><dd>' + esc(c.filters.attempts) + '</dd>' +
            '<dt>Articleship Profile</dt><dd>' + esc(c.filters.articleship) + '</dd>' +
            '<dt>Industrial Training</dt><dd>' + esc(c.filters.industrial_training) + '</dd>' +
            '</dl></div></details>' +

            '<details class="ci-details" open>' +
            '<summary>Top 5 Interview Focus Areas &amp; Sample Questions</summary>' +
            '<div class="ci-details-body"><ol class="ci-qlist">' + qHtml + '</ol></div>' +
            '</details>' +

            '<div class="ci-tip"><b>Padam\'s Tip:</b> ' + esc(c.padam_tip) + '</div>' +

            (myDebriefs.length
                ? '<div style="font-size:12.5px;font-weight:600;color:#0a7373;">You logged ' + myDebriefs.length + ' personal debrief' + (myDebriefs.length > 1 ? 's' : '') + ' for this company.</div>'
                : '') +

            '<div class="ci-card-foot">' +
            '<a class="ci-btn is-navy" href="' + esc(c.ca_resource_url) + '" target="_blank" rel="noopener">Company Questions on MSC →</a>' +
            '<button type="button" class="ci-btn" data-log-company="' + esc(c.key) + '">Log Debrief</button>' +
            '</div>' +
            '</article>'
        );
    }

    function compareViewHtml(companies, compareKeys) {
        const byKey = {};
        companies.forEach(c => { byKey[c.key] = c; });
        const pair = (compareKeys || []).map(k => byKey[k]).filter(Boolean);
        if (pair.length < 2) {
            return '<div class="ci-empty">Pick any 2 companies using the <b>Compare</b> button on company cards to see a side-by-side breakdown.</div>';
        }
        const [a, b] = pair;
        const rows = [
            ['Employer Tier', a.tier_label, b.tier_label],
            ['Primary Domains', a.domains.map(d => d.name).join(', '), b.domains.map(d => d.name).join(', ')],
            ['Cities', a.cities.join(' · '), b.cities.join(' · ')],
            ['ICAI Campus CTC Band', a.ctc_campus ? a.ctc_campus.text + ' (' + a.ctc_campus.basis + ')' : 'Varies', b.ctc_campus ? b.ctc_campus.text + ' (' + b.ctc_campus.basis + ')' : 'Varies'],
            ['Off-Campus CTC Band', a.ctc_offcampus ? a.ctc_offcampus.text + ' (' + a.ctc_offcampus.basis + ')' : 'Varies', b.ctc_offcampus ? b.ctc_offcampus.text + ' (' + b.ctc_offcampus.basis + ')' : 'Varies'],
            ['Online Test / GD', (a.has_test ? 'Has Test' : 'No Test') + ' · ' + (a.has_gd ? 'Has GD' : 'No GD'), (b.has_test ? 'Has Test' : 'No Test') + ' · ' + (b.has_gd ? 'Has GD' : 'No GD')],
            ['Round Structure', a.rounds.map((r, i) => (i + 1) + '. ' + r).join(' → '), b.rounds.map((r, i) => (i + 1) + '. ' + r).join(' → ')],
            ['Who Interviews', a.who_interviews, b.who_interviews],
            ['Response Cycle', a.response_cycle, b.response_cycle],
            ['Attempts & Shortlist Filters', a.filters.attempts + ' ' + a.filters.articleship, b.filters.attempts + ' ' + b.filters.articleship],
            ['Padam\'s Insider Tip', a.padam_tip, b.padam_tip],
        ];
        return (
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;">' +
            '<h2 class="ap-h2" style="margin:0;">Side-by-Side Comparison</h2>' +
            '<button type="button" class="ci-btn" id="ci-clear-compare">Clear Comparison</button>' +
            '</div>' +
            '<div class="ci-cmp-grid">' +
            rows.map(([label, va, vb]) =>
                '<div class="ci-cmp-row"><h3>' + esc(label) + '</h3>' +
                '<div class="ci-cmp-cols">' +
                '<div class="ci-cmp-col"><span class="ci-cmp-co">' + esc(a.name) + '</span>' + esc(va) + '</div>' +
                '<div class="ci-cmp-col"><span class="ci-cmp-co">' + esc(b.name) + '</span>' + esc(vb) + '</div>' +
                '</div></div>'
            ).join('') +
            '</div>'
        );
    }

    function debriefsViewHtml(debriefs) {
        if (!debriefs || !debriefs.length) {
            return '<div class="ci-empty">No interview debriefs logged yet. Tap <b>+ Log My Interview Debrief</b> after every screening call or round so your next interview gets sharper.</div>';
        }
        return (
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;">' +
            '<h2 class="ap-h2" style="margin:0;">My Logged Interview Debriefs (' + debriefs.length + ')</h2>' +
            '<button type="button" class="ci-btn is-teal" id="ci-export-debriefs">Export Debriefs (CSV)</button>' +
            '</div>' +
            '<div class="ci-grid">' +
            debriefs.slice().reverse().map(d =>
                '<article class="ci-debrief-card">' +
                '<div class="ci-debrief-head"><strong style="font-size:16px;color:#06152F;">' + esc(d.companyName) + '</strong>' +
                '<span class="ci-pill">' + esc(d.date || 'Undated') + ' · ' + esc(d.channel) + '</span></div>' +
                '<div class="ci-pills" style="margin-bottom:8px;">' +
                '<span class="ci-pill">' + esc(d.domain) + '</span>' +
                '<span class="ci-pill is-flag">' + esc(d.difficulty) + '</span>' +
                '<span class="ci-pill is-campus">' + esc(d.outcome) + '</span>' +
                '</div>' +
                (d.rounds ? '<p style="margin:4px 0;font-size:13.5px;"><b>Rounds:</b> ' + esc(d.rounds) + '</p>' : '') +
                '<p style="margin:6px 0;font-size:13.5px;white-space:pre-line;"><b>Questions asked:</b>\n' + esc(d.questions) + '</p>' +
                (d.takeaway ? '<div class="ci-tip" style="margin-top:8px;"><b>My takeaway:</b> ' + esc(d.takeaway) + '</div>' : '') +
                '<div style="margin-top:10px;text-align:right;"><button type="button" class="ci-icon-btn" data-del-debrief="' + esc(d.id) + '">Delete</button></div>' +
                '</article>'
            ).join('') +
            '</div>'
        );
    }

    function start() {
        const mount = root.document && root.document.getElementById('ci-app');
        if (!mount) return;
        const gate = root.MSCArticleshipGate;
        const gateReady = gate && typeof gate.protect === 'function'
            ? gate.protect()
            : (root.document.documentElement.classList.remove('ap-gated'), Promise.resolve({ state: 'allow' }));

        const adapter = createAdapter();
        let data = null;
        let ui = {
            tab: 'browse',       // 'browse' | 'compare' | 'debriefs'
            query: '',
            tier: 'all',
            domain: 'all',
            hasGd: false,
            hasTest: false,
            campusOnly: false,
            onlyBookmarked: false,
            drawerOpen: false,
            drawerCompanyKey: '',
        };
        let toastTimer = null;

        function showToast(msg) {
            const old = root.document.querySelector('.ci-toast');
            if (old) old.remove();
            const el = root.document.createElement('div');
            el.className = 'ci-toast';
            el.setAttribute('role', 'status');
            el.textContent = msg;
            root.document.body.appendChild(el);
            if (toastTimer) clearTimeout(toastTimer);
            toastTimer = setTimeout(() => el.remove(), 2500);
        }

        function renderDrawer() {
            const existing = root.document.getElementById('ci-drawer-root');
            if (existing) existing.remove();
            if (!ui.drawerOpen || !data) return;

            const today = new Date().toISOString().slice(0, 10);
            const coOpts = ['<option value="">Other / Custom Company</option>']
                .concat(data.companies.map(c =>
                    '<option value="' + esc(c.key) + '"' + (c.key === ui.drawerCompanyKey ? ' selected' : '') + '>' + esc(c.name) + '</option>'
                )).join('');
            const domOpts = data.domains.map(d => '<option value="' + esc(d.name) + '">' + esc(d.name) + '</option>').join('');

            const wrap = root.document.createElement('div');
            wrap.id = 'ci-drawer-root';
            wrap.className = 'ci-drawer-bg';
            wrap.innerHTML =
                '<div class="ci-drawer" role="dialog" aria-modal="true" aria-label="Log Interview Debrief">' +
                '<div class="ci-drawer-head"><h2>Log My Interview Debrief</h2>' +
                '<button type="button" class="ci-icon-btn" id="ci-close-drawer">Close ✕</button></div>' +
                '<form id="ci-debrief-form" style="display:grid;gap:10px;">' +
                '<div class="ci-field"><label for="df-co">Company</label><select class="ci-select" id="df-co">' + coOpts + '</select></div>' +
                '<div class="ci-field"><label for="df-custom">Or type company name (if not listed)</label><input class="ci-input" id="df-custom" placeholder="e.g. Kotak Investment Banking"></div>' +
                '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
                '<div class="ci-field"><label for="df-dom">Domain</label><select class="ci-select" id="df-dom">' + domOpts + '</select></div>' +
                '<div class="ci-field"><label for="df-chan">Channel</label><select class="ci-select" id="df-chan"><option>ICAI Campus</option><option>Off-Campus / Referral</option><option>Job Portal / Cold Mail</option></select></div>' +
                '</div>' +
                '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
                '<div class="ci-field"><label for="df-date">Interview Date</label><input type="date" class="ci-input" id="df-date" value="' + today + '"></div>' +
                '<div class="ci-field"><label for="df-diff">Difficulty</label><select class="ci-select" id="df-diff"><option>Moderate</option><option>Easy / Conversational</option><option>Tough / Deep Technical</option></select></div>' +
                '</div>' +
                '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
                '<div class="ci-field"><label for="df-rounds">Rounds Faced</label><input class="ci-input" id="df-rounds" placeholder="e.g. Test + Tech R1 + Partner"></div>' +
                '<div class="ci-field"><label for="df-out">Outcome</label><select class="ci-select" id="df-out"><option>Awaiting Result</option><option>Shortlisted Next Round</option><option>Offer Received</option><option>Rejected — Lesson Logged</option></select></div>' +
                '</div>' +
                '<div class="ci-field"><label for="df-qs">Questions Asked (jot down immediately while fresh!)</label>' +
                '<textarea class="ci-textarea" id="df-qs" required placeholder="1. Ind AS 116 lease entry...\n2. Walk through articleship client..."></textarea></div>' +
                '<div class="ci-field"><label for="df-tip">What I will do sharper next time</label>' +
                '<textarea class="ci-textarea" id="df-tip" style="min-height:60px;" placeholder="Keep TMAY under 75 seconds; revise Rule 42 formula..."></textarea></div>' +
                '<button type="submit" class="ci-btn is-teal" style="width:100%;">Save Interview Debrief</button>' +
                '</form>' +
                '</div>';
            root.document.body.appendChild(wrap);

            wrap.addEventListener('click', ev => {
                if (ev.target === wrap || ev.target.id === 'ci-close-drawer') {
                    ui.drawerOpen = false;
                    renderDrawer();
                }
            });
            wrap.querySelector('#ci-debrief-form').addEventListener('submit', ev => {
                ev.preventDefault();
                const selKey = wrap.querySelector('#df-co').value;
                const custom = wrap.querySelector('#df-custom').value.trim();
                const matched = data.companies.find(c => c.key === selKey);
                const companyName = custom || (matched ? matched.name : 'Unnamed Company');
                const entry = {
                    id: 'db-' + Date.now(),
                    companyKey: matched && !custom ? matched.key : '',
                    companyName,
                    domain: wrap.querySelector('#df-dom').value,
                    channel: wrap.querySelector('#df-chan').value,
                    date: wrap.querySelector('#df-date').value,
                    difficulty: wrap.querySelector('#df-diff').value,
                    rounds: wrap.querySelector('#df-rounds').value.trim(),
                    outcome: wrap.querySelector('#df-out').value,
                    questions: wrap.querySelector('#df-qs').value.trim(),
                    takeaway: wrap.querySelector('#df-tip').value.trim(),
                };
                adapter.update(s => {
                    s.debriefs = s.debriefs || [];
                    s.debriefs.push(entry);
                    return s;
                });
                ui.drawerOpen = false;
                ui.tab = 'debriefs';
                renderDrawer();
                render();
                showToast('Interview debrief saved!');
            });
        }

        function render() {
            if (!data) return;
            const state = adapter.get();
            const totalCount = Array.isArray(data.companies) ? data.companies.length : (data.count || 0);
            const filtered = filterCompanies(data.companies, ui, state.bookmarks);
            const cmpCount = (state.compare || []).length;
            const byKey = {};
            data.companies.forEach(c => { byKey[c.key] = c; });

            const tierOpts = ['<option value="all">All 10 Employer Tiers (' + totalCount + ')</option>']
                .concat(data.tiers.map(t => '<option value="' + esc(t.id) + '"' + (ui.tier === t.id ? ' selected' : '') + '>' + esc(t.label) + '</option>')).join('');
            const domOpts = ['<option value="all">All 18 CA Fresher Domains</option>']
                .concat(data.domains.map(d => '<option value="' + esc(d.id) + '"' + (ui.domain === d.id ? ' selected' : '') + '>' + esc(d.name) + '</option>')).join('');

            const compareStrip = cmpCount > 0 && ui.tab === 'browse'
                ? '<div class="ci-compare-bar"><span>Comparing: <b>' +
                  state.compare.map(k => esc(byKey[k] ? byKey[k].name : k)).join(' vs ') +
                  (cmpCount === 1 ? '</b> — pick 1 more company' : '</b>') + '</span>' +
                  '<div style="display:flex;gap:6px;">' +
                  (cmpCount === 2 ? '<button type="button" class="ci-btn is-teal" id="ci-open-compare">View Side-by-Side →</button>' : '') +
                  '<button type="button" class="ci-btn" id="ci-clear-compare">Clear</button>' +
                  '</div></div>'
                : '';

            let mainContent = '';
            if (ui.tab === 'compare') {
                mainContent = compareViewHtml(data.companies, state.compare);
            } else if (ui.tab === 'debriefs') {
                mainContent = debriefsViewHtml(state.debriefs);
            } else {
                mainContent =
                    '<div class="ci-filters">' +
                    '<div class="ci-filter-selects">' +
                    '<input type="search" class="ci-input" id="ci-search" placeholder="Search company, city, domain, or topic (e.g. Ind AS 116, DSCR)..." value="' + esc(ui.query) + '">' +
                    '<select class="ci-select" id="ci-tier" aria-label="Filter by employer tier">' + tierOpts + '</select>' +
                    '<select class="ci-select" id="ci-domain" aria-label="Filter by domain">' + domOpts + '</select>' +
                    '</div>' +
                    '<div class="ci-toggles">' +
                    (adapter.myDomain ? '<button type="button" class="ci-chip' + (ui.domain === adapter.myDomain ? ' is-on' : '') + '" id="ci-my-domain">My Domain Shortcut</button>' : '') +
                    '<button type="button" class="ci-chip' + (ui.campusOnly ? ' is-on' : '') + '" data-toggle="campusOnly">ICAI Campus</button>' +
                    '<button type="button" class="ci-chip' + (ui.hasTest ? ' is-on' : '') + '" data-toggle="hasTest">Has Online Test</button>' +
                    '<button type="button" class="ci-chip' + (ui.hasGd ? ' is-on' : '') + '" data-toggle="hasGd">Has GD</button>' +
                    '<button type="button" class="ci-chip' + (ui.onlyBookmarked ? ' is-on' : '') + '" data-toggle="onlyBookmarked">★ Saved (' + (state.bookmarks || []).length + ')</button>' +
                    '<button type="button" class="ci-chip" id="ci-reset-filters">Reset</button>' +
                    '</div></div>' +
                    compareStrip +
                    '<div class="ci-count-bar"><span>Showing <b>' + filtered.length + '</b> of ' + totalCount + ' major CA fresher recruiters</span>' +
                    '<span>CTC figures follow 25th–75th percentile bands, campus &amp; off-campus separate</span></div>' +
                    (filtered.length
                        ? '<div class="ci-grid">' + filtered.map(c => companyCardHtml(c, state)).join('') + '</div>'
                        : '<div class="ci-empty">No companies match those filters. Tap <b>Reset</b> to view all ' + totalCount + ' recruiters.</div>');
            }

            mount.innerHTML =
                '<div class="ci-hero">' +
                '<p class="ci-day">Day 6 · Interviews</p>' +
                '<h1 class="ap-title">Company Interview <span class="ap-mark">Intelligence</span></h1>' +
                '<p class="ap-lede">' + esc(data.subtitle) + '</p>' +
                '<div class="ci-hero-bar">' +
                '<button type="button" class="ci-btn is-teal" id="ci-open-debrief">+ Log My Interview Debrief</button>' +
                '</div></div>' +

                '<div class="ci-callout">' +
                '<div><strong>' + esc(data.ca_resource_title) + '</strong><p>' + esc(data.ca_resource_body) + '</p></div>' +
                '<a class="ci-callout-cta" href="' + esc(data.ca_resource_url) + '" target="_blank" rel="noopener">Open CA Resource Questions →</a>' +
                '</div>' +

                '<div class="ci-tabs" role="tablist">' +
                '<button type="button" class="ci-tab' + (ui.tab === 'browse' ? ' is-active' : '') + '" data-tab="browse">Recruiter Cards (' + totalCount + ')</button>' +
                '<button type="button" class="ci-tab' + (ui.tab === 'compare' ? ' is-active' : '') + '" data-tab="compare">Compare 2 Companies (' + cmpCount + '/2)</button>' +
                '<button type="button" class="ci-tab' + (ui.tab === 'debriefs' ? ' is-active' : '') + '" data-tab="debriefs">My Debriefs (' + (state.debriefs || []).length + ')</button>' +
                '</div>' +

                mainContent;
        }

        mount.addEventListener('click', e => {
            const tab = e.target.closest('.ci-tab');
            if (tab) { ui.tab = tab.getAttribute('data-tab'); render(); return; }

            const tog = e.target.closest('[data-toggle]');
            if (tog) {
                const k = tog.getAttribute('data-toggle');
                ui[k] = !ui[k];
                render();
                return;
            }
            if (e.target.id === 'ci-my-domain' && adapter.myDomain) {
                ui.domain = ui.domain === adapter.myDomain ? 'all' : adapter.myDomain;
                render();
                return;
            }
            if (e.target.id === 'ci-reset-filters') {
                ui.query = ''; ui.tier = 'all'; ui.domain = 'all';
                ui.hasGd = false; ui.hasTest = false; ui.campusOnly = false; ui.onlyBookmarked = false;
                render();
                return;
            }
            const bm = e.target.closest('[data-bookmark]');
            if (bm) {
                const key = bm.getAttribute('data-bookmark');
                adapter.update(s => {
                    s.bookmarks = s.bookmarks || [];
                    const i = s.bookmarks.indexOf(key);
                    if (i >= 0) s.bookmarks.splice(i, 1); else s.bookmarks.push(key);
                    return s;
                });
                render();
                return;
            }
            const cmp = e.target.closest('[data-compare]');
            if (cmp) {
                const key = cmp.getAttribute('data-compare');
                adapter.update(s => {
                    s.compare = toggleCompareList(s.compare, key);
                    return s;
                });
                const n = (adapter.get().compare || []).length;
                showToast(n === 2 ? '2 companies selected — tap View Side-by-Side!' : (n === 1 ? 'Pick 1 more company to compare' : 'Removed from comparison'));
                render();
                return;
            }
            if (e.target.id === 'ci-open-compare') { ui.tab = 'compare'; render(); return; }
            if (e.target.id === 'ci-clear-compare') {
                adapter.update(s => { s.compare = []; return s; });
                render();
                return;
            }
            if (e.target.id === 'ci-open-debrief') {
                ui.drawerCompanyKey = '';
                ui.drawerOpen = true;
                renderDrawer();
                return;
            }
            const logBtn = e.target.closest('[data-log-company]');
            if (logBtn) {
                ui.drawerCompanyKey = logBtn.getAttribute('data-log-company');
                ui.drawerOpen = true;
                renderDrawer();
                return;
            }
            const delBtn = e.target.closest('[data-del-debrief]');
            if (delBtn) {
                const id = delBtn.getAttribute('data-del-debrief');
                adapter.update(s => {
                    s.debriefs = (s.debriefs || []).filter(d => d.id !== id);
                    return s;
                });
                render();
                showToast('Debrief removed');
                return;
            }
            if (e.target.id === 'ci-export-debriefs') {
                const csv = buildDebriefCsv(adapter.get().debriefs);
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = root.document.createElement('a');
                a.href = url;
                a.download = 'msc-my-interview-debriefs.csv';
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                showToast('Exported your debriefs CSV');
            }
        });

        mount.addEventListener('change', e => {
            if (e.target.id === 'ci-tier') { ui.tier = e.target.value; render(); }
            if (e.target.id === 'ci-domain') { ui.domain = e.target.value; render(); }
        });

        mount.addEventListener('input', e => {
            if (e.target.id === 'ci-search') {
                const pos = e.target.selectionStart;
                ui.query = e.target.value;
                render();
                const el = root.document.getElementById('ci-search');
                if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) {} }
            }
        });

        adapter.subscribe(() => render());

        Promise.all([
            fetch(DATA_URL).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
            gateReady,
        ])
            .then(([json]) => { data = json; render(); })
            .catch(() => {
                mount.innerHTML = '<div class="ap-card">Could not load recruiter intelligence right now. Refresh the page and try again.</div>';
            });
    }

    return {
        TOOL,
        defaultState,
        filterCompanies,
        toggleCompareList,
        buildDebriefCsv,
        start,
    };
});
