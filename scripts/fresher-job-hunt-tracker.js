/**
 * MSC CA Fresher Program: Job Hunt Tracker (/msc-ca-fresher-program/job-hunt-tracker/).
 * 6-stage pipeline, top-500 company autocomplete, +4 / +6 working-day follow-up radar,
 * weekly routine scoreboard, 2-min interview debriefs, offer log, CSV export & blank xlsx download.
 *
 * Browser: window.MSCFresherJobHuntTracker.start(). Node tests: require('./scripts/fresher-job-hunt-tracker.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherJobHuntTracker = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/job-hunt-tracker/companies-autocomplete.json';
    const XLSX_URL = '/msc-ca-fresher-program/job-hunt-tracker/job-hunt-tracker.xlsx';
    const OFFER_COMPARER_URL = '/msc-ca-fresher-program/offer-comparer/';
    const TOOL_ID = 'job-hunt-tracker';
    const FALLBACK_KEY = 'msc.fresher.job-hunt-tracker.v1';

    const STAGES = [
        { id: 'target', label: 'Target', hint: 'Shortlisted company to apply to' },
        { id: 'applied', label: 'Applied', hint: 'Sent; follow up in 4 working days' },
        { id: 'in-touch', label: 'In touch', hint: 'Referral, HR screen, or reply' },
        { id: 'interview', label: 'Interview', hint: 'Tests, GD, or panel rounds' },
        { id: 'offer', label: 'Offer', hint: 'Verbal or written offer' },
        { id: 'closed', label: 'Joined / Closed', hint: 'Accepted, declined, or closed' }
    ];

    const DEFAULT_CHANNELS = [
        'Company Portal', 'Referral', 'Cold Mail', 'ICAI Campus',
        'LinkedIn', 'MSC Portal', 'Naukri / Job Board', 'Recruiter / Consultant'
    ];

    const DEFAULT_TARGETS = { applications: 20, linkedinNotes: 50, followUps: 15, mocks: 3 };

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    // ---------------- Pure Date & Working-Day Helpers ----------------

    function toIsoDate(d) {
        const dt = d instanceof Date ? d : new Date(d);
        if (Number.isNaN(dt.getTime())) return '';
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, '0');
        const day = String(dt.getDate()).padStart(2, '0');
        return y + '-' + m + '-' + day;
    }

    function parseIsoDate(str) {
        if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(String(str))) return null;
        const p = String(str).split('-').map(Number);
        return new Date(p[0], p[1] - 1, p[2]);
    }

    /** Add N working days (Mon–Fri, skipping Sat & Sun). */
    function addWorkingDays(isoDate, workingDays) {
        const base = parseIsoDate(isoDate) || new Date();
        const cur = new Date(base.getFullYear(), base.getMonth(), base.getDate());
        let left = Math.max(0, Number(workingDays) || 0);
        while (left > 0) {
            cur.setDate(cur.getDate() + 1);
            const dow = cur.getDay();
            if (dow !== 0 && dow !== 6) left -= 1;
        }
        return toIsoDate(cur);
    }

    function addCalendarDays(isoDate, days) {
        const base = parseIsoDate(isoDate) || new Date();
        const cur = new Date(base.getFullYear(), base.getMonth(), base.getDate());
        cur.setDate(cur.getDate() + (Number(days) || 0));
        return toIsoDate(cur);
    }

    /** Monday of the current week as YYYY-MM-DD. */
    function weekStartIso(refDate) {
        const d = refDate ? (parseIsoDate(refDate) || new Date(refDate)) : new Date();
        const cur = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        const diff = (cur.getDay() + 6) % 7; // Mon=0 .. Sun=6
        cur.setDate(cur.getDate() - diff);
        return toIsoDate(cur);
    }

    function formatShortDate(iso) {
        const d = parseIsoDate(iso);
        if (!d) return '';
        return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    }

    /** 'overdue' | 'due' | 'upcoming' | 'none' */
    function classifyDueStatus(app, todayIso) {
        if (!app || !app.followUpDate) return 'none';
        if (app.stage === 'closed' || app.stage === 'offer' || app.stage === 'target') return 'none';
        const today = todayIso || toIsoDate(new Date());
        if (app.followUpDate < today) return 'overdue';
        if (app.followUpDate === today) return 'due';
        return 'upcoming';
    }

    function daysDiff(isoA, isoB) {
        const a = parseIsoDate(isoA);
        const b = parseIsoDate(isoB);
        if (!a || !b) return 0;
        return Math.round((a.getTime() - b.getTime()) / 86400000);
    }

    function computeWeeklyScore(routine, targets) {
        const t = Object.assign({}, DEFAULT_TARGETS, targets || {});
        const r = routine || {};
        const keys = ['applications', 'linkedinNotes', 'followUps', 'mocks'];
        const ratios = keys.map(k => {
            const goal = Math.max(1, Number(t[k]) || 1);
            const done = Math.max(0, Number(r[k]) || 0);
            return Math.min(1, done / goal);
        });
        const avg = ratios.reduce((a, b) => a + b, 0) / ratios.length;
        return Math.round(avg * 100);
    }

    function filterApplications(apps, filters, todayIso) {
        const f = filters || {};
        const q = String(f.query || '').trim().toLowerCase();
        return (apps || []).filter(a => {
            if (f.stage && f.stage !== 'all' && a.stage !== f.stage) return false;
            if (f.dueOnly) {
                const st = classifyDueStatus(a, todayIso);
                if (st !== 'overdue' && st !== 'due') return false;
            }
            if (q) {
                const hay = [a.company, a.role, a.domainName, a.city, a.channel, a.contact, a.notes].join(' ').toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    function csvCell(val) {
        const s = String(val == null ? '' : val);
        if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
        return s;
    }

    function exportToCsv(apps, domainLabelFn) {
        const headers = [
            'Company', 'Domain', 'Role', 'City', 'Channel', 'Stage',
            'CTC (Lakh)', 'Applied Date', 'Next Follow-up', 'Follow-ups Done',
            'Contact', 'Notes'
        ];
        const stageMap = {};
        STAGES.forEach(s => { stageMap[s.id] = s.label; });
        const rows = [headers.map(csvCell).join(',')];
        (apps || []).forEach(a => {
            const dom = a.domainName || (domainLabelFn ? domainLabelFn(a.domain) : a.domain) || '';
            rows.push([
                a.company, dom, a.role, a.city, a.channel, stageMap[a.stage] || a.stage,
                a.ctc || '', a.appliedDate || '', a.followUpDate || '', a.followUpCount || 0,
                a.contact || '', a.notes || ''
            ].map(csvCell).join(','));
        });
        return '\uFEFF' + rows.join('\r\n');
    }

    function uid(prefix) {
        return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    }

    function createDefaultData() {
        const wk = weekStartIso();
        return {
            applications: [],
            debriefs: [],
            offers: [],
            routineTargets: Object.assign({}, DEFAULT_TARGETS),
            weeklyLog: { [wk]: { applications: 0, linkedinNotes: 0, followUps: 0, mocks: 0 } }
        };
    }

    function createSampleBundle(todayIso) {
        const today = todayIso || toIsoDate(new Date());
        return {
            applications: [
                {
                    id: uid('app'),
                    company: 'EY India (incl. S.R. Batliboi & Co LLP)',
                    domain: 'sa',
                    domainName: 'Statutory Audit',
                    role: 'Audit Associate',
                    city: 'Mumbai',
                    channel: 'Referral',
                    stage: 'applied',
                    ctc: '12.0',
                    appliedDate: addCalendarDays(today, -6),
                    followUpDate: addCalendarDays(today, -1),
                    followUpCount: 0,
                    contact: 'Senior Manager (Mumbai Audit)',
                    notes: 'Referred by articleship senior. Sample entry — edit or delete anytime.',
                    sample: true
                },
                {
                    id: uid('app'),
                    company: 'HDFC Bank',
                    domain: 'cr',
                    domainName: 'Banking, Credit and Treasury',
                    role: 'Credit Manager',
                    city: 'Bengaluru',
                    channel: 'ICAI Campus',
                    stage: 'interview',
                    ctc: '10.8',
                    appliedDate: addCalendarDays(today, -9),
                    followUpDate: today,
                    followUpCount: 1,
                    contact: 'Campus HR Coordinator',
                    notes: 'Cleared screening test. Technical round focuses on working capital assessment & CMA.',
                    sample: true
                },
                {
                    id: uid('app'),
                    company: 'Hindustan Unilever (HUL)',
                    domain: 'fpa',
                    domainName: 'FP&A and Business Finance',
                    role: 'Business Finance Analyst',
                    city: 'Mumbai',
                    channel: 'Company Portal',
                    stage: 'in-touch',
                    ctc: '14.5',
                    appliedDate: addCalendarDays(today, -4),
                    followUpDate: addWorkingDays(today, 3),
                    followUpCount: 0,
                    contact: 'Finance Talent Team',
                    notes: 'HR call done; case study link expected this week.',
                    sample: true
                }
            ],
            debriefs: [
                {
                    id: uid('deb'),
                    company: 'HDFC Bank',
                    domain: 'cr',
                    domainName: 'Banking, Credit and Treasury',
                    role: 'Credit Manager',
                    round: 'Technical Round 1',
                    date: addCalendarDays(today, -2),
                    interviewer: 'AVP, Wholesale Credit',
                    questions: '1. Walk through a working-capital renewal CMA.\n2. How does DSCR differ from ICR and when is DSCR < 1.2 a concern?\n3. Explain SMA-0, SMA-1, SMA-2 and NPA 90-day trigger.',
                    wentWell: 'Explained drawing power computation and inventory ageing cleanly from articleship bank audit.',
                    toFix: 'Tighten answer on Ind AS 109 ECL staging and working capital cycle impact.',
                    daysToResult: '3',
                    outcome: 'Cleared',
                    sample: true
                }
            ],
            offers: [
                {
                    id: uid('off'),
                    company: 'EY India (incl. S.R. Batliboi & Co LLP)',
                    domain: 'sa',
                    domainName: 'Statutory Audit',
                    role: 'Audit Associate',
                    city: 'Mumbai',
                    ctc: '12.0',
                    fixed: '10.0',
                    variable: '2.0',
                    joiningBonus: '0',
                    bondNotice: 'No bond · 60-day notice',
                    joiningDate: addCalendarDays(today, 30),
                    deadline: addCalendarDays(today, 7),
                    status: 'Reviewing',
                    notes: 'Sample offer — open in Offer Comparer to test Mumbai rent & in-hand math.',
                    sample: true
                }
            ]
        };
    }

    // ---------------- Storage wrapper (progress engine + silent fallback) ----------------

    function createLocalFallbackStore(defaults) {
        function read() {
            try {
                const raw = root.localStorage && root.localStorage.getItem(FALLBACK_KEY);
                if (!raw) return JSON.parse(JSON.stringify(defaults));
                return Object.assign(JSON.parse(JSON.stringify(defaults)), JSON.parse(raw));
            } catch (_) {
                return JSON.parse(JSON.stringify(defaults));
            }
        }
        function write(val) {
            try { if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(val)); } catch (_) {}
        }
        return {
            get: read,
            update(fn) {
                const cur = read();
                const next = typeof fn === 'function' ? (fn(cur) || cur) : Object.assign(cur, fn);
                write(next);
                return next;
            },
            subscribe() { return () => {}; }
        };
    }

    function openStore() {
        const defaults = createDefaultData();
        const P = root.MSCArticleshipProgress;
        if (P && typeof P.open === 'function') {
            try {
                return P.open(TOOL_ID, { defaults });
            } catch (_) { /* fall back below */ }
        }
        return createLocalFallbackStore(defaults);
    }

    // ---------------- Browser Controller ----------------

    let state = null;
    let toastTimer = null;

    function getData() {
        const d = state.store.get();
        const wk = state.activeWeek;
        if (!d.applications) d.applications = [];
        if (!d.debriefs) d.debriefs = [];
        if (!d.offers) d.offers = [];
        if (!d.routineTargets) d.routineTargets = Object.assign({}, DEFAULT_TARGETS);
        if (!d.weeklyLog) d.weeklyLog = {};
        if (!d.weeklyLog[wk]) d.weeklyLog[wk] = { applications: 0, linkedinNotes: 0, followUps: 0, mocks: 0 };
        return d;
    }

    function domainNameOf(id) {
        const found = (state.catalog.domains || []).find(d => d.id === id);
        return found ? found.name : (id || '');
    }

    function showToast(msg, undoFn) {
        const old = root.document.getElementById('jht-toast');
        if (old) old.remove();
        if (toastTimer) clearTimeout(toastTimer);
        const el = root.document.createElement('div');
        el.id = 'jht-toast';
        el.className = 'jht-toast';
        el.setAttribute('role', 'status');
        el.innerHTML = '<span>' + esc(msg) + '</span>' + (undoFn ? '<button type="button" id="jht-undo">Undo</button>' : '');
        root.document.body.appendChild(el);
        if (undoFn) {
            const btn = el.querySelector('#jht-undo');
            if (btn) btn.addEventListener('click', () => { el.remove(); undoFn(); });
        }
        toastTimer = setTimeout(() => { if (el.parentNode) el.remove(); }, undoFn ? 6000 : 3200);
    }

    function renderRoutine(data) {
        const wk = state.activeWeek;
        const log = data.weeklyLog[wk] || { applications: 0, linkedinNotes: 0, followUps: 0, mocks: 0 };
        const targets = data.routineTargets || DEFAULT_TARGETS;
        const pct = computeWeeklyScore(log, targets);
        const items = [
            { key: 'applications', label: 'Applications' },
            { key: 'linkedinNotes', label: 'LinkedIn notes' },
            { key: 'followUps', label: 'Follow-ups' },
            { key: 'mocks', label: 'Mock interviews' }
        ];
        const cards = items.map(it => {
            const val = Number(log[it.key]) || 0;
            const goal = Math.max(1, Number(targets[it.key]) || 1);
            const p = Math.min(100, Math.round((val / goal) * 100));
            return '<div class="jht-metric' + (val >= goal ? ' is-hit' : '') + '">' +
                '<div class="jht-metric-top"><span class="jht-metric-label">' + esc(it.label) + '</span>' +
                '<span class="jht-metric-val">' + val + ' / ' + goal + '</span></div>' +
                '<div class="jht-metric-bar"><span style="width:' + p + '%"></span></div>' +
                '<div class="jht-metric-ctrls">' +
                '<button type="button" class="jht-step" data-routine-step="-1" data-routine-key="' + it.key + '" aria-label="Decrease ' + esc(it.label) + '">−</button>' +
                '<button type="button" class="jht-step" data-routine-step="1" data-routine-key="' + it.key + '" aria-label="Increase ' + esc(it.label) + '">+</button>' +
                '</div></div>';
        }).join('');

        const targetsEditor = state.editingTargets ? '<div class="jht-targets-box">' +
            items.map(it => '<label>' + esc(it.label) + ' target<input type="number" min="1" max="500" data-target-input="' + it.key + '" value="' + (Number(targets[it.key]) || 1) + '"></label>').join('') +
            '</div>' : '';

        return '<section class="ap-card jht-routine">' +
            '<div class="jht-routine-head">' +
            '<div><h2 class="jht-routine-title">Weekly routine <small style="font-family:var(--ap-sans);font-size:12px;font-weight:600;color:var(--ap-muted)">(Week of ' + esc(formatShortDate(wk)) + ')</small></h2></div>' +
            '<div class="jht-routine-meta"><span class="jht-routine-pct">' + pct + '% of week target</span>' +
            '<button type="button" class="jht-btn-sm" data-action="toggle-targets">' + (state.editingTargets ? 'Done' : 'Edit targets') + '</button></div>' +
            '</div>' +
            '<div class="ap-progress-bar"><span style="width:' + pct + '%"></span></div>' +
            '<div class="jht-routine-grid">' + cards + '</div>' +
            targetsEditor +
            '</section>';
    }

    function renderRadar(apps) {
        const today = toIsoDate(new Date());
        const dueItems = apps
            .map(a => ({ app: a, status: classifyDueStatus(a, today) }))
            .filter(x => x.status === 'overdue' || x.status === 'due')
            .sort((a, b) => (a.app.followUpDate || '').localeCompare(b.app.followUpDate || ''));
        if (!dueItems.length) return '';
        const overdueCount = dueItems.filter(x => x.status === 'overdue').length;
        const rows = dueItems.map(({ app, status }) => {
            const diff = Math.abs(daysDiff(today, app.followUpDate));
            const label = status === 'overdue'
                ? 'Overdue by ' + diff + (diff === 1 ? ' day' : ' days') + ' (' + formatShortDate(app.followUpDate) + ')'
                : 'Due today (' + formatShortDate(app.followUpDate) + ')';
            const nextNote = (app.followUpCount || 0) >= 1 ? '2nd follow-up (+6d done after this)' : '1st follow-up (+6 working days next)';
            return '<li class="jht-radar-item">' +
                '<div class="jht-radar-info"><b>' + esc(app.company) + ' · ' + esc(app.role || 'Role') + '</b>' +
                '<span>' + esc(label) + ' · ' + esc(nextNote) + '</span></div>' +
                '<div class="jht-radar-btns">' +
                '<button type="button" class="jht-btn-sm is-success" data-action="followup-done" data-id="' + esc(app.id) + '">Sent ✓ (+6d)</button>' +
                '<button type="button" class="jht-btn-sm" data-action="snooze" data-id="' + esc(app.id) + '">+2d</button>' +
                '</div></li>';
        }).join('');
        return '<section class="ap-card jht-radar' + (overdueCount ? ' has-overdue' : '') + '">' +
            '<div class="jht-radar-head">' +
            '<h2 class="jht-radar-title">Follow-up radar: ' + dueItems.length + (dueItems.length === 1 ? ' lead needs a nudge' : ' leads need a nudge') + '</h2>' +
            '<span class="jht-badge ' + (overdueCount ? 'is-overdue' : 'is-due') + '">' + (overdueCount ? overdueCount + ' overdue' : 'Due today') + '</span>' +
            '</div><ul class="jht-radar-list">' + rows + '</ul></section>';
    }

    function renderAppCard(app) {
        const today = toIsoDate(new Date());
        const due = classifyDueStatus(app, today);
        let dueBadge = '';
        if (due === 'overdue') {
            const d = Math.abs(daysDiff(today, app.followUpDate));
            dueBadge = '<span class="jht-badge is-overdue">Overdue · ' + d + 'd</span>';
        } else if (due === 'due') {
            dueBadge = '<span class="jht-badge is-due">Follow up today</span>';
        } else if (due === 'upcoming' && app.followUpDate) {
            dueBadge = '<span class="jht-badge is-ok">Next nudge ' + esc(formatShortDate(app.followUpDate)) + '</span>';
        } else if (app.stage === 'offer') {
            dueBadge = '<span class="jht-badge is-offer">Offer in hand</span>';
        }

        const stageOptions = STAGES.map(s => '<option value="' + s.id + '"' + (s.id === app.stage ? ' selected' : '') + '>' + esc(s.label) + '</option>').join('');
        const metaParts = [
            app.domainName || domainNameOf(app.domain),
            app.city,
            app.channel,
            app.ctc ? '₹' + app.ctc + 'L' : '',
            app.appliedDate ? 'Applied ' + formatShortDate(app.appliedDate) : ''
        ].filter(Boolean);

        return '<article class="jht-card" data-stage="' + esc(app.stage) + '" data-id="' + esc(app.id) + '">' +
            '<div class="jht-card-top">' +
            '<div><h3 class="jht-company">' + esc(app.company) + '</h3>' +
            '<p class="jht-role">' + esc(app.role || 'CA Fresher Role') + '</p></div>' +
            '<div class="jht-badges">' + dueBadge + '</div>' +
            '</div>' +
            '<div class="jht-card-meta">' + metaParts.map(x => '<span>' + esc(x) + '</span>').join('') + '</div>' +
            (app.contact ? '<div class="jht-card-meta"><span>Contact: ' + esc(app.contact) + '</span></div>' : '') +
            (app.notes ? '<p class="jht-card-note">' + esc(app.notes) + '</p>' : '') +
            '<div class="jht-card-foot">' +
            '<select class="jht-stage-select" aria-label="Change stage for ' + esc(app.company) + '" data-stage-select="' + esc(app.id) + '">' + stageOptions + '</select>' +
            ((due === 'overdue' || due === 'due' || due === 'upcoming')
                ? '<button type="button" class="jht-btn-sm is-success" data-action="followup-done" data-id="' + esc(app.id) + '">Follow-up ✓</button>' : '') +
            '<button type="button" class="jht-btn-sm" data-action="open-debrief" data-id="' + esc(app.id) + '">Debrief</button>' +
            '<button type="button" class="jht-btn-sm" data-action="open-offer" data-id="' + esc(app.id) + '">Offer</button>' +
            '<button type="button" class="jht-btn-sm" data-action="edit-app" data-id="' + esc(app.id) + '">Edit</button>' +
            '<button type="button" class="jht-btn-sm is-danger" data-action="delete-app" data-id="' + esc(app.id) + '" aria-label="Delete ' + esc(app.company) + '">×</button>' +
            '</div></article>';
    }

    function renderPipelineTab(data) {
        const apps = data.applications || [];
        const today = toIsoDate(new Date());
        const counts = { all: apps.length };
        STAGES.forEach(s => { counts[s.id] = 0; });
        apps.forEach(a => { if (counts[a.stage] != null) counts[a.stage] += 1; });
        const dueCount = apps.filter(a => { const st = classifyDueStatus(a, today); return st === 'overdue' || st === 'due'; }).length;

        const pills = '<button type="button" class="jht-stage-pill' + (state.filters.stage === 'all' ? ' is-on' : '') + '" data-filter-stage="all">All <span class="jht-pill-cnt">' + counts.all + '</span></button>' +
            STAGES.map(s => '<button type="button" class="jht-stage-pill' + (state.filters.stage === s.id ? ' is-on' : '') + '" data-filter-stage="' + s.id + '">' + esc(s.label) + ' <span class="jht-pill-cnt">' + counts[s.id] + '</span></button>').join('');

        const toolbar = '<div class="jht-toolbar">' +
            '<div class="jht-search-row">' +
            '<input type="search" class="jht-search" id="jht-search" placeholder="Search company, role, domain, city…" value="' + esc(state.filters.query) + '" aria-label="Search applications">' +
            '<button type="button" class="jht-filter-toggle' + (state.filters.dueOnly ? ' is-on' : '') + '" data-action="toggle-due">Due / Overdue (' + dueCount + ')</button>' +
            '<div class="jht-view-toggle" role="group" aria-label="Layout">' +
            '<button type="button" class="' + (state.layout === 'list' ? 'is-on' : '') + '" data-layout="list">Cards</button>' +
            '<button type="button" class="' + (state.layout === 'board' ? 'is-on' : '') + '" data-layout="board">Board</button>' +
            '</div></div>' +
            '<div class="jht-stages">' + pills + '</div></div>';

        const filtered = filterApplications(apps, state.filters, today);
        let bodyHtml = '';
        if (!apps.length) {
            bodyHtml = '<div class="ap-card jht-empty">' +
                '<h2>Your board is clean and ready</h2>' +
                '<p>Add your first target company in three taps — pick from 500 hiring companies, choose the role and channel, and your +4 working-day follow-up date is set automatically.</p>' +
                '<div class="jht-empty-actions">' +
                '<button type="button" class="ap-btn" data-action="open-add">+ Add first application</button>' +
                '<button type="button" class="ap-btn is-secondary" data-action="load-samples">Load 3 sample entries</button>' +
                '</div></div>';
        } else if (!filtered.length) {
            bodyHtml = '<div class="ap-card jht-empty">' +
                '<h2>No matching applications</h2>' +
                '<p>Try clearing your search or switching back to All stages.</p>' +
                '<button type="button" class="jht-btn-sm is-primary" data-action="clear-filters">Reset filters</button></div>';
        } else if (state.layout === 'board' && state.filters.stage === 'all' && !state.filters.dueOnly) {
            bodyHtml = '<div class="jht-board">' + STAGES.map(s => {
                const colItems = filtered.filter(a => a.stage === s.id);
                return '<section class="jht-col"><div class="jht-col-head"><h3>' + esc(s.label) + '</h3><span class="jht-pill-cnt">' + colItems.length + '</span></div>' +
                    (colItems.length ? colItems.map(renderAppCard).join('') : '<p class="jht-col-empty">No leads here</p>') +
                    '</section>';
            }).join('') + '</div>';
        } else {
            bodyHtml = '<div class="jht-list">' + filtered.map(renderAppCard).join('') + '</div>';
        }

        const hasSamples = apps.some(a => a.sample) || (data.debriefs || []).some(x => x.sample) || (data.offers || []).some(x => x.sample);
        const sampleBanner = hasSamples ? '<div class="ap-sticky" style="margin-bottom:12px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px">' +
            '<span><strong>Sample entries loaded:</strong> try moving a stage or marking a follow-up done, then clear samples when you start tracking for real.</span>' +
            '<button type="button" class="jht-btn-sm" data-action="clear-samples">Clear sample entries</button></div>' : '';

        return renderRadar(apps) + sampleBanner + renderRoutine(data) + toolbar + bodyHtml;
    }

    function renderDebriefsTab(data) {
        const list = data.debriefs || [];
        const header = '<div class="jht-routine-head" style="margin-bottom:12px">' +
            '<div><h2 class="jht-routine-title">2-Minute Interview Debriefs</h2>' +
            '<p style="margin:2px 0 0;font-size:13px;color:var(--ap-muted)">Write down every question within 2 minutes of stepping out — memory fades fast, patterns win rounds.</p></div>' +
            '<button type="button" class="ap-btn" data-action="open-debrief">+ Log debrief</button></div>';

        if (!list.length) {
            return header + '<div class="ap-card jht-empty"><h2>No interview debriefs yet</h2>' +
                '<p>After any HR call, technical interview, or partner round, capture the questions and one thing to sharpen before the next one.</p>' +
                '<button type="button" class="ap-btn" data-action="open-debrief">+ Log your first debrief</button></div>';
        }
        return header + '<div class="jht-sub-grid">' + list.map(d => {
            const outCls = d.outcome === 'Cleared' ? 'is-offer' : (d.outcome === 'Rejected' ? 'is-overdue' : 'is-due');
            return '<article class="jht-card" data-stage="interview">' +
                '<div class="jht-card-top"><div><h3 class="jht-company">' + esc(d.company) + '</h3>' +
                '<p class="jht-role">' + esc(d.round || 'Interview') + (d.role ? ' · ' + esc(d.role) : '') + '</p></div>' +
                '<span class="jht-badge ' + outCls + '">' + esc(d.outcome || 'Waiting') + '</span></div>' +
                '<div class="jht-card-meta">' +
                (d.date ? '<span>' + esc(formatShortDate(d.date)) + '</span>' : '') +
                (d.domainName ? '<span>' + esc(d.domainName) + '</span>' : '') +
                (d.interviewer ? '<span>Panel: ' + esc(d.interviewer) + '</span>' : '') +
                (d.daysToResult ? '<span>Result in ' + esc(d.daysToResult) + ' days</span>' : '') +
                '</div>' +
                (d.questions ? '<div class="jht-card-note"><b>Questions asked:</b>\n' + esc(d.questions) + '</div>' : '') +
                (d.wentWell ? '<p class="jht-debrief-q"><b>Went well:</b> ' + esc(d.wentWell) + '</p>' : '') +
                (d.toFix ? '<p class="jht-debrief-q"><b>Fix before next round:</b> ' + esc(d.toFix) + '</p>' : '') +
                '<div class="jht-card-foot">' +
                '<button type="button" class="jht-btn-sm is-danger" data-action="delete-debrief" data-id="' + esc(d.id) + '">Delete</button>' +
                '</div></article>';
        }).join('') + '</div>';
    }

    function renderOffersTab(data) {
        const list = data.offers || [];
        const header = '<div class="jht-routine-head" style="margin-bottom:12px">' +
            '<div><h2 class="jht-routine-title">Offers Log</h2>' +
            '<p style="margin:2px 0 0;font-size:13px;color:var(--ap-muted)">Record every verbal or written offer cleanly. Compare them side by side in the Offer Comparer.</p></div>' +
            '<div class="jht-hero-actions">' +
            '<button type="button" class="ap-btn" data-action="open-offer">+ Log offer</button>' +
            (list.length ? '<a class="ap-btn is-secondary" href="' + OFFER_COMPARER_URL + '">Open in Offer Comparer →</a>' : '') +
            '</div></div>';

        if (!list.length) {
            return header + '<div class="ap-card jht-empty"><h2>No offers logged yet</h2>' +
                '<p>Once you get a verbal yes or an offer letter, log the CTC split, city, bond, and deadline here so you never compare from memory.</p>' +
                '<button type="button" class="ap-btn" data-action="open-offer">+ Log an offer</button></div>';
        }
        return header + '<div class="jht-sub-grid">' + list.map(o => {
            const ctc = Number(o.ctc) || 0;
            const fixed = Number(o.fixed) || 0;
            const fixedPct = ctc > 0 && fixed > 0 ? Math.round((fixed / ctc) * 100) + '%' : '—';
            return '<article class="jht-card" data-stage="offer">' +
                '<div class="jht-card-top"><div><h3 class="jht-company">' + esc(o.company) + '</h3>' +
                '<p class="jht-role">' + esc(o.role || 'CA Fresher') + (o.city ? ' · ' + esc(o.city) : '') + '</p></div>' +
                '<span class="jht-badge is-offer">' + esc(o.status || 'Reviewing') + '</span></div>' +
                '<div class="jht-offer-nums">' +
                '<div class="jht-offer-box"><span>Annual CTC</span><b>' + (ctc ? '₹' + ctc + 'L' : '—') + '</b></div>' +
                '<div class="jht-offer-box"><span>Fixed (' + fixedPct + ')</span><b>' + (fixed ? '₹' + fixed + 'L' : '—') + '</b></div>' +
                '<div class="jht-offer-box"><span>Variable</span><b>' + (Number(o.variable) ? '₹' + o.variable + 'L' : '₹0') + '</b></div>' +
                '<div class="jht-offer-box"><span>Joining bonus</span><b>' + (Number(o.joiningBonus) ? '₹' + o.joiningBonus + 'L' : '₹0') + '</b></div>' +
                '</div>' +
                '<div class="jht-card-meta">' +
                (o.domainName ? '<span>' + esc(o.domainName) + '</span>' : '') +
                (o.bondNotice ? '<span>' + esc(o.bondNotice) + '</span>' : '') +
                (o.joiningDate ? '<span>Joining ' + esc(formatShortDate(o.joiningDate)) + '</span>' : '') +
                (o.deadline ? '<span>Deadline ' + esc(formatShortDate(o.deadline)) + '</span>' : '') +
                '</div>' +
                (o.notes ? '<p class="jht-card-note">' + esc(o.notes) + '</p>' : '') +
                '<div class="jht-card-foot">' +
                '<a class="jht-btn-sm is-primary" href="' + OFFER_COMPARER_URL + '">Compare in Offer Comparer →</a>' +
                '<button type="button" class="jht-btn-sm is-danger" data-action="delete-offer" data-id="' + esc(o.id) + '">Delete</button>' +
                '</div></article>';
        }).join('') + '</div>';
    }

    function renderModal() {
        const m = state.modal;
        if (!m) return '';
        const domains = state.catalog.domains || [];
        const channels = state.catalog.channels || DEFAULT_CHANNELS;
        const today = toIsoDate(new Date());

        if (m.type === 'app') {
            const a = m.draft || {};
            const isEdit = Boolean(a.id);
            const selectedDom = domains.find(d => d.id === a.domain);
            const titleSuggestions = selectedDom ? (selectedDom.titles || []).slice(0, 4) : [];
            return '<div class="jht-modal-backdrop" data-modal-bg="1"><div class="jht-modal" role="dialog" aria-modal="true" aria-label="' + (isEdit ? 'Edit application' : 'Quick add application') + '">' +
                '<div class="jht-modal-head"><h2>' + (isEdit ? 'Edit application' : 'Quick add (3 taps)') + '</h2>' +
                '<button type="button" class="jht-close" data-action="close-modal" aria-label="Close">×</button></div>' +
                '<form class="jht-form" id="jht-app-form" autocomplete="off">' +
                '<div class="jht-field"><label for="jht-f-company">1. Company (pick from 500+ or type any name) *</label>' +
                '<input id="jht-f-company" name="company" required placeholder="Start typing EY, HDFC, Deloitte, HUL…" value="' + esc(a.company || '') + '">' +
                '<ul class="jht-ac-list ap-hidden" id="jht-ac-list" role="listbox"></ul></div>' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-f-domain">2. Domain</label>' +
                '<select id="jht-f-domain" name="domain"><option value="">Choose domain…</option>' +
                domains.map(d => '<option value="' + esc(d.id) + '"' + (d.id === a.domain ? ' selected' : '') + '>' + esc(d.name) + '</option>').join('') +
                '</select></div>' +
                '<div class="jht-field"><label for="jht-f-role">Role / Title</label>' +
                '<input id="jht-f-role" name="role" placeholder="e.g. Audit Associate, FP&A Analyst" value="' + esc(a.role || '') + '"></div>' +
                '</div>' +
                (titleSuggestions.length ? '<div class="jht-chips-row">' + titleSuggestions.map(t => '<button type="button" class="jht-chip-opt" data-fill-role="' + esc(t) + '">' + esc(t) + '</button>').join('') + '</div>' : '') +
                '<div class="jht-field"><label>3. How did you apply?</label>' +
                '<div class="jht-chips-row">' +
                channels.map(ch => '<button type="button" class="jht-chip-opt' + ((a.channel || 'Company Portal') === ch ? ' is-on' : '') + '" data-pick-channel="' + esc(ch) + '">' + esc(ch) + '</button>').join('') +
                '</div><input type="hidden" name="channel" id="jht-f-channel" value="' + esc(a.channel || 'Company Portal') + '"></div>' +
                '<details class="jht-more"' + (isEdit ? ' open' : '') + '><summary>More details (Stage, CTC, City, Follow-up date, Contact, Notes) <span>+</span></summary>' +
                '<div class="jht-more-body">' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-f-stage">Stage</label><select id="jht-f-stage" name="stage">' +
                STAGES.map(s => '<option value="' + s.id + '"' + ((a.stage || 'applied') === s.id ? ' selected' : '') + '>' + esc(s.label) + '</option>').join('') +
                '</select></div>' +
                '<div class="jht-field"><label for="jht-f-city">City</label><input id="jht-f-city" name="city" placeholder="Mumbai, Bengaluru…" value="' + esc(a.city || '') + '"></div>' +
                '</div>' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-f-ctc">Expected / Stated CTC (₹L)</label><input id="jht-f-ctc" name="ctc" type="number" step="0.1" min="0" placeholder="e.g. 12.0" value="' + esc(a.ctc || '') + '"></div>' +
                '<div class="jht-field"><label for="jht-f-applied">Applied Date</label><input id="jht-f-applied" name="appliedDate" type="date" value="' + esc(a.appliedDate || today) + '"></div>' +
                '</div>' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-f-followup">Next Follow-up (+4 working days default)</label><input id="jht-f-followup" name="followUpDate" type="date" value="' + esc(a.followUpDate || addWorkingDays(a.appliedDate || today, 4)) + '"></div>' +
                '<div class="jht-field"><label for="jht-f-contact">Contact Person / HR</label><input id="jht-f-contact" name="contact" placeholder="Name, role, or email" value="' + esc(a.contact || '') + '"></div>' +
                '</div>' +
                '<div class="jht-field"><label for="jht-f-notes">Notes</label><textarea id="jht-f-notes" name="notes" placeholder="Job ID, referral context, or next step…">' + esc(a.notes || '') + '</textarea></div>' +
                '</div></details>' +
                '<div class="jht-modal-foot">' +
                '<button type="submit" class="ap-btn">' + (isEdit ? 'Save changes' : 'Add to tracker') + '</button>' +
                '<button type="button" class="ap-btn is-secondary" data-action="close-modal">Cancel</button>' +
                '</div></form></div></div>';
        }

        if (m.type === 'debrief') {
            const d = m.draft || {};
            return '<div class="jht-modal-backdrop" data-modal-bg="1"><div class="jht-modal" role="dialog" aria-modal="true" aria-label="2-Minute Interview Debrief">' +
                '<div class="jht-modal-head"><h2>2-Minute Interview Debrief</h2>' +
                '<button type="button" class="jht-close" data-action="close-modal" aria-label="Close">×</button></div>' +
                '<form class="jht-form" id="jht-debrief-form">' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-d-company">Company *</label><input id="jht-d-company" name="company" required value="' + esc(d.company || '') + '"></div>' +
                '<div class="jht-field"><label for="jht-d-round">Round</label><input id="jht-d-round" name="round" placeholder="HR / Tech 1 / Partner / Case" value="' + esc(d.round || 'Technical Round 1') + '"></div>' +
                '</div>' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-d-domain">Domain</label><select id="jht-d-domain" name="domain"><option value="">Choose…</option>' +
                domains.map(dm => '<option value="' + esc(dm.id) + '"' + (dm.id === d.domain ? ' selected' : '') + '>' + esc(dm.name) + '</option>').join('') +
                '</select></div>' +
                '<div class="jht-field"><label for="jht-d-date">Interview Date</label><input id="jht-d-date" name="date" type="date" value="' + esc(d.date || today) + '"></div>' +
                '</div>' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-d-role">Role</label><input id="jht-d-role" name="role" value="' + esc(d.role || '') + '"></div>' +
                '<div class="jht-field"><label for="jht-d-panel">Who interviewed you?</label><input id="jht-d-panel" name="interviewer" placeholder="e.g. Manager + Partner" value="' + esc(d.interviewer || '') + '"></div>' +
                '</div>' +
                '<div class="jht-field"><label for="jht-d-qs">Questions asked (technical, CV &amp; HR) *</label><textarea id="jht-d-qs" name="questions" required placeholder="List the exact topics, Ind AS / tax sections, or case questions asked…">' + esc(d.questions || '') + '</textarea></div>' +
                '<div class="jht-field"><label for="jht-d-well">What went well</label><input id="jht-d-well" name="wentWell" placeholder="Answers where the panel nodded" value="' + esc(d.wentWell || '') + '"></div>' +
                '<div class="jht-field"><label for="jht-d-fix">What tripped you up / fix next time</label><input id="jht-d-fix" name="toFix" placeholder="One area to revise tonight" value="' + esc(d.toFix || '') + '"></div>' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-d-days">Days to result</label><input id="jht-d-days" name="daysToResult" type="number" min="0" placeholder="e.g. 4" value="' + esc(d.daysToResult || '') + '"></div>' +
                '<div class="jht-field"><label for="jht-d-out">Outcome</label><select id="jht-d-out" name="outcome">' +
                ['Waiting', 'Cleared', 'Rejected'].map(x => '<option value="' + x + '"' + ((d.outcome || 'Waiting') === x ? ' selected' : '') + '>' + x + '</option>').join('') +
                '</select></div></div>' +
                '<div class="jht-modal-foot"><button type="submit" class="ap-btn">Save debrief</button>' +
                '<button type="button" class="ap-btn is-secondary" data-action="close-modal">Cancel</button></div>' +
                '</form></div></div>';
        }

        if (m.type === 'offer') {
            const o = m.draft || {};
            return '<div class="jht-modal-backdrop" data-modal-bg="1"><div class="jht-modal" role="dialog" aria-modal="true" aria-label="Log Offer">' +
                '<div class="jht-modal-head"><h2>Log Offer Details</h2>' +
                '<button type="button" class="jht-close" data-action="close-modal" aria-label="Close">×</button></div>' +
                '<form class="jht-form" id="jht-offer-form">' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-o-company">Company *</label><input id="jht-o-company" name="company" required value="' + esc(o.company || '') + '"></div>' +
                '<div class="jht-field"><label for="jht-o-city">City</label><input id="jht-o-city" name="city" placeholder="Mumbai, Bengaluru…" value="' + esc(o.city || '') + '"></div>' +
                '</div>' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-o-domain">Domain</label><select id="jht-o-domain" name="domain"><option value="">Choose…</option>' +
                domains.map(dm => '<option value="' + esc(dm.id) + '"' + (dm.id === o.domain ? ' selected' : '') + '>' + esc(dm.name) + '</option>').join('') +
                '</select></div>' +
                '<div class="jht-field"><label for="jht-o-role">Role</label><input id="jht-o-role" name="role" value="' + esc(o.role || '') + '"></div>' +
                '</div>' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-o-ctc">Annual CTC (₹L) *</label><input id="jht-o-ctc" name="ctc" type="number" step="0.05" min="0" required placeholder="e.g. 12.5" value="' + esc(o.ctc || '') + '"></div>' +
                '<div class="jht-field"><label for="jht-o-fixed">Fixed Component (₹L)</label><input id="jht-o-fixed" name="fixed" type="number" step="0.05" min="0" placeholder="e.g. 10.5" value="' + esc(o.fixed || '') + '"></div>' +
                '</div>' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-o-var">Variable Pay (₹L)</label><input id="jht-o-var" name="variable" type="number" step="0.05" min="0" placeholder="e.g. 1.5" value="' + esc(o.variable || '') + '"></div>' +
                '<div class="jht-field"><label for="jht-o-jb">Joining Bonus (₹L)</label><input id="jht-o-jb" name="joiningBonus" type="number" step="0.05" min="0" placeholder="e.g. 0.5" value="' + esc(o.joiningBonus || '') + '"></div>' +
                '</div>' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-o-join">Joining Date</label><input id="jht-o-join" name="joiningDate" type="date" value="' + esc(o.joiningDate || '') + '"></div>' +
                '<div class="jht-field"><label for="jht-o-dead">Acceptance Deadline</label><input id="jht-o-dead" name="deadline" type="date" value="' + esc(o.deadline || '') + '"></div>' +
                '</div>' +
                '<div class="jht-grid-2">' +
                '<div class="jht-field"><label for="jht-o-bond">Bond / Notice Period</label><input id="jht-o-bond" name="bondNotice" placeholder="e.g. No bond · 60d notice" value="' + esc(o.bondNotice || '') + '"></div>' +
                '<div class="jht-field"><label for="jht-o-status">Status</label><select id="jht-o-status" name="status">' +
                ['Reviewing', 'Negotiating', 'Accepted', 'Declined'].map(x => '<option value="' + x + '"' + ((o.status || 'Reviewing') === x ? ' selected' : '') + '>' + x + '</option>').join('') +
                '</select></div></div>' +
                '<div class="jht-field"><label for="jht-o-notes">Notes</label><textarea id="jht-o-notes" name="notes" placeholder="PF structure, clawback terms, relocation allowance…">' + esc(o.notes || '') + '</textarea></div>' +
                '<div class="jht-modal-foot"><button type="submit" class="ap-btn">Save offer</button>' +
                '<button type="button" class="ap-btn is-secondary" data-action="close-modal">Cancel</button></div>' +
                '</form></div></div>';
        }
        return '';
    }

    function getPendingSavedCompanies(data) {
        try {
            const P = root.MSCArticleshipProgress;
            if (!P || typeof P.open !== 'function') return [];
            const savedMap = (P.open('companies', { defaults: { saved: {} } }).get() || {}).saved || {};
            const existing = new Set((data.applications || []).map(a => String(a.company || '').trim().toLowerCase()));
            return Object.keys(savedMap).map(k => {
                const it = savedMap[k] || {};
                return { key: k, name: String(it.name || '').trim(), domain: String(it.domain || '').trim() };
            }).filter(it => it.name && !existing.has(it.name.toLowerCase()));
        } catch (_) { return []; }
    }

    function draw() {
        const appEl = root.document.getElementById('jht-app');
        if (!appEl || !state) return;
        const data = getData();
        const appsCnt = (data.applications || []).length;
        const debCnt = (data.debriefs || []).length;
        const offCnt = (data.offers || []).length;
        const pendingSaved = getPendingSavedCompanies(data);
        const importBanner = pendingSaved.length ? (
            '<div class="ap-card" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;margin-bottom:14px;background:#eff6ff;border:1px solid #93c5fd;">' +
            '<div style="font-size:0.9rem;color:#1e3a8a;"><strong>' + pendingSaved.length + ' saved ' + (pendingSaved.length === 1 ? 'company' : 'companies') + '</strong> from Companies That Hire (' + esc(pendingSaved.slice(0, 3).map(x => x.name).join(', ')) + (pendingSaved.length > 3 ? ' +' + (pendingSaved.length - 3) + ' more' : '') + ').</div>' +
            '<button type="button" class="ap-btn" data-action="import-saved-companies">Import to Pipeline</button>' +
            '</div>'
        ) : '';

        const hero = '<section class="ap-hero jht-hero">' +
            '<div><p class="jht-day">Day 0 · Start Here</p>' +
            '<h1 class="ap-title">Job Hunt <span class="ap-mark">Tracker</span></h1>' +
            '<p class="ap-lede">One board from first application to joining letter. Follow up in +4 working days, then +6 — and never let a warm lead go cold.</p></div>' +
            '<div class="jht-hero-actions">' +
            '<button type="button" class="ap-btn" data-action="open-add">+ Add application</button>' +
            '<a class="ap-btn is-secondary" href="' + XLSX_URL + '" download="job-hunt-tracker.xlsx">Blank Excel (.xlsx)</a>' +
            '<button type="button" class="ap-btn is-secondary" data-action="export-csv">Export CSV</button>' +
            '<button type="button" class="ap-btn is-secondary" data-action="print">Print</button>' +
            '</div></section>';

        const tabs = '<nav class="jht-tabs" aria-label="Tracker sections">' +
            '<button type="button" class="jht-tab' + (state.tab === 'pipeline' ? ' is-active' : '') + '" data-tab="pipeline">Pipeline <span class="jht-pill-cnt">' + appsCnt + '</span></button>' +
            '<button type="button" class="jht-tab' + (state.tab === 'debriefs' ? ' is-active' : '') + '" data-tab="debriefs">Interview Debriefs <span class="jht-pill-cnt">' + debCnt + '</span></button>' +
            '<button type="button" class="jht-tab' + (state.tab === 'offers' ? ' is-active' : '') + '" data-tab="offers">Offers Log <span class="jht-pill-cnt">' + offCnt + '</span></button>' +
            '</nav>';

        let panel = '';
        if (state.tab === 'debriefs') panel = renderDebriefsTab(data);
        else if (state.tab === 'offers') panel = renderOffersTab(data);
        else panel = importBanner + renderPipelineTab(data);

        appEl.innerHTML = hero + tabs + panel + renderModal();
        bindDynamicInputs();
    }

    function bindDynamicInputs() {
        const search = root.document.getElementById('jht-search');
        if (search) {
            search.addEventListener('input', ev => {
                state.filters.query = ev.target.value;
                draw();
                const again = root.document.getElementById('jht-search');
                if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); }
            });
        }

        // Autocomplete inside quick-add modal
        const compInput = root.document.getElementById('jht-f-company');
        const acList = root.document.getElementById('jht-ac-list');
        if (compInput && acList) {
            const renderAc = () => {
                const q = compInput.value.trim().toLowerCase();
                const all = state.catalog.companies || [];
                const hits = q
                    ? all.filter(c => c.name.toLowerCase().includes(q)).slice(0, 10)
                    : all.slice(0, 8);
                if (!hits.length) { acList.classList.add('ap-hidden'); return; }
                acList.innerHTML = hits.map((c, idx) =>
                    '<li class="jht-ac-item" role="option" data-ac-idx="' + idx + '" data-ac-name="' + esc(c.name) + '" data-ac-city="' + esc((c.cities || [])[0] || '') + '" data-ac-domain="' + esc((c.domains || [])[0] || '') + '">' +
                    '<b>' + esc(c.name) + '</b><span>' + esc([c.type, (c.cities || []).slice(0, 2).join(', ')].filter(Boolean).join(' · ')) + '</span></li>'
                ).join('');
                acList.classList.remove('ap-hidden');
            };
            compInput.addEventListener('input', renderAc);
            compInput.addEventListener('focus', renderAc);
            acList.addEventListener('mousedown', ev => {
                const li = ev.target.closest('[data-ac-name]');
                if (!li) return;
                ev.preventDefault();
                compInput.value = li.getAttribute('data-ac-name');
                const cityEl = root.document.getElementById('jht-f-city');
                const domEl = root.document.getElementById('jht-f-domain');
                if (cityEl && !cityEl.value && li.getAttribute('data-ac-city')) cityEl.value = li.getAttribute('data-ac-city');
                if (domEl && !domEl.value && li.getAttribute('data-ac-domain')) domEl.value = li.getAttribute('data-ac-domain');
                acList.classList.add('ap-hidden');
            });
            compInput.addEventListener('blur', () => setTimeout(() => acList.classList.add('ap-hidden'), 150));
        }

        // Auto-recompute follow-up date when applied date changes in add modal
        const appliedEl = root.document.getElementById('jht-f-applied');
        const fuEl = root.document.getElementById('jht-f-followup');
        if (appliedEl && fuEl && state.modal && state.modal.type === 'app' && !(state.modal.draft && state.modal.draft.id)) {
            appliedEl.addEventListener('change', () => {
                if (appliedEl.value) fuEl.value = addWorkingDays(appliedEl.value, 4);
            });
        }

        // Update domain title suggestions in modal when domain changes
        const domSel = root.document.getElementById('jht-f-domain');
        if (domSel && state.modal && state.modal.type === 'app') {
            domSel.addEventListener('change', () => {
                const form = root.document.getElementById('jht-app-form');
                if (!form) return;
                const fd = new FormData(form);
                state.modal.draft = Object.assign({}, state.modal.draft || {}, {
                    company: fd.get('company'), domain: fd.get('domain'), role: fd.get('role'),
                    channel: fd.get('channel'), stage: fd.get('stage'), city: fd.get('city'),
                    ctc: fd.get('ctc'), appliedDate: fd.get('appliedDate'),
                    followUpDate: fd.get('followUpDate'), contact: fd.get('contact'), notes: fd.get('notes')
                });
                draw();
            });
        }

        // Forms
        const appForm = root.document.getElementById('jht-app-form');
        if (appForm) appForm.addEventListener('submit', onSubmitApp);
        const debForm = root.document.getElementById('jht-debrief-form');
        if (debForm) debForm.addEventListener('submit', onSubmitDebrief);
        const offForm = root.document.getElementById('jht-offer-form');
        if (offForm) offForm.addEventListener('submit', onSubmitOffer);
    }

    function onSubmitApp(ev) {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        const company = String(fd.get('company') || '').trim();
        if (!company) return;
        const domain = String(fd.get('domain') || '');
        const isEdit = Boolean(state.modal && state.modal.draft && state.modal.draft.id);
        const today = toIsoDate(new Date());
        const appliedDate = String(fd.get('appliedDate') || today);
        const stage = String(fd.get('stage') || 'applied');
        const followUpDate = String(fd.get('followUpDate') || (stage === 'target' ? '' : addWorkingDays(appliedDate, 4)));

        const record = {
            id: isEdit ? state.modal.draft.id : uid('app'),
            company,
            domain,
            domainName: domainNameOf(domain),
            role: String(fd.get('role') || '').trim(),
            channel: String(fd.get('channel') || 'Company Portal'),
            stage,
            city: String(fd.get('city') || '').trim(),
            ctc: String(fd.get('ctc') || '').trim(),
            appliedDate,
            followUpDate,
            followUpCount: isEdit ? (state.modal.draft.followUpCount || 0) : 0,
            contact: String(fd.get('contact') || '').trim(),
            notes: String(fd.get('notes') || '').trim(),
            updatedAt: Date.now()
        };

        state.store.update(d => {
            d.applications = d.applications || [];
            if (isEdit) {
                d.applications = d.applications.map(x => (x.id === record.id ? record : x));
            } else {
                d.applications.unshift(record);
                if (record.stage !== 'target') {
                    const wk = state.activeWeek;
                    d.weeklyLog = d.weeklyLog || {};
                    d.weeklyLog[wk] = d.weeklyLog[wk] || { applications: 0, linkedinNotes: 0, followUps: 0, mocks: 0 };
                    d.weeklyLog[wk].applications = (Number(d.weeklyLog[wk].applications) || 0) + 1;
                }
            }
            return d;
        });

        state.modal = null;
        draw();
        showToast(isEdit ? 'Updated ' + company : 'Added ' + company + ' — follow-up set for ' + formatShortDate(followUpDate));
    }

    function onSubmitDebrief(ev) {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        const company = String(fd.get('company') || '').trim();
        if (!company) return;
        const domain = String(fd.get('domain') || '');
        const rec = {
            id: uid('deb'),
            company,
            domain,
            domainName: domainNameOf(domain),
            role: String(fd.get('role') || '').trim(),
            round: String(fd.get('round') || 'Interview').trim(),
            date: String(fd.get('date') || toIsoDate(new Date())),
            interviewer: String(fd.get('interviewer') || '').trim(),
            questions: String(fd.get('questions') || '').trim(),
            wentWell: String(fd.get('wentWell') || '').trim(),
            toFix: String(fd.get('toFix') || '').trim(),
            daysToResult: String(fd.get('daysToResult') || '').trim(),
            outcome: String(fd.get('outcome') || 'Waiting')
        };
        state.store.update(d => {
            d.debriefs = d.debriefs || [];
            d.debriefs.unshift(rec);
            return d;
        });
        state.modal = null;
        state.tab = 'debriefs';
        draw();
        showToast('Debrief saved for ' + company);
    }

    function onSubmitOffer(ev) {
        ev.preventDefault();
        const fd = new FormData(ev.target);
        const company = String(fd.get('company') || '').trim();
        if (!company) return;
        const domain = String(fd.get('domain') || '');
        const rec = {
            id: uid('off'),
            company,
            domain,
            domainName: domainNameOf(domain),
            role: String(fd.get('role') || '').trim(),
            city: String(fd.get('city') || '').trim(),
            ctc: String(fd.get('ctc') || '').trim(),
            fixed: String(fd.get('fixed') || '').trim(),
            variable: String(fd.get('variable') || '0').trim(),
            joiningBonus: String(fd.get('joiningBonus') || '0').trim(),
            joiningDate: String(fd.get('joiningDate') || ''),
            deadline: String(fd.get('deadline') || ''),
            bondNotice: String(fd.get('bondNotice') || '').trim(),
            status: String(fd.get('status') || 'Reviewing'),
            notes: String(fd.get('notes') || '').trim()
        };
        state.store.update(d => {
            d.offers = d.offers || [];
            d.offers.unshift(rec);
            return d;
        });
        state.modal = null;
        state.tab = 'offers';
        draw();
        showToast('Offer logged for ' + company);
    }

    function onClick(ev) {
        if (!state) return;
        if (ev.target && ev.target.getAttribute && ev.target.getAttribute('data-modal-bg') === '1') {
            state.modal = null;
            draw();
            return;
        }
        const el = ev.target.closest ? ev.target.closest('[data-action],[data-tab],[data-filter-stage],[data-layout],[data-routine-step],[data-pick-channel],[data-fill-role]') : null;
        if (!el) return;

        if (el.hasAttribute('data-tab')) {
            state.tab = el.getAttribute('data-tab');
            draw();
            return;
        }
        if (el.hasAttribute('data-filter-stage')) {
            state.filters.stage = el.getAttribute('data-filter-stage');
            draw();
            return;
        }
        if (el.hasAttribute('data-layout')) {
            state.layout = el.getAttribute('data-layout');
            draw();
            return;
        }
        if (el.hasAttribute('data-pick-channel')) {
            const ch = el.getAttribute('data-pick-channel');
            const hidden = root.document.getElementById('jht-f-channel');
            if (hidden) hidden.value = ch;
            el.parentElement.querySelectorAll('[data-pick-channel]').forEach(b => b.classList.toggle('is-on', b === el));
            return;
        }
        if (el.hasAttribute('data-fill-role')) {
            const rEl = root.document.getElementById('jht-f-role');
            if (rEl) rEl.value = el.getAttribute('data-fill-role');
            return;
        }
        if (el.hasAttribute('data-routine-step')) {
            const key = el.getAttribute('data-routine-key');
            const delta = Number(el.getAttribute('data-routine-step')) || 0;
            const wk = state.activeWeek;
            state.store.update(d => {
                d.weeklyLog = d.weeklyLog || {};
                d.weeklyLog[wk] = d.weeklyLog[wk] || { applications: 0, linkedinNotes: 0, followUps: 0, mocks: 0 };
                d.weeklyLog[wk][key] = Math.max(0, (Number(d.weeklyLog[wk][key]) || 0) + delta);
                return d;
            });
            draw();
            return;
        }

        const action = el.getAttribute('data-action');
        const id = el.getAttribute('data-id');
        const data = getData();

        if (action === 'import-saved-companies') {
            const pending = getPendingSavedCompanies(data);
            if (pending.length) {
                const today = toIsoDate(new Date());
                state.store.update(d => {
                    d.applications = d.applications || [];
                    pending.forEach((c, idx) => {
                        d.applications.unshift({
                            id: 'imp-' + Date.now() + '-' + idx,
                            company: c.name,
                            role: 'CA Fresher',
                            domain: c.domain || '',
                            city: '',
                            channel: 'Company Portal',
                            stage: 'target',
                            appliedDate: today,
                            followUpDate: '',
                            followUpCount: 0,
                            ctc: '',
                            notes: 'Imported from Companies That Hire'
                        });
                    });
                    return d;
                });
                draw();
                showToast('Imported ' + pending.length + ' saved ' + (pending.length === 1 ? 'company' : 'companies') + ' into your Target list');
            }
        } else if (action === 'open-add') {
            let myDom = '';
            try { if (root.MSCArticleshipProgress && root.MSCArticleshipProgress.getMyDomain) myDom = root.MSCArticleshipProgress.getMyDomain() || ''; } catch (_) {}
            state.modal = { type: 'app', draft: { domain: myDom, stage: 'applied', channel: 'Company Portal' } };
            draw();
        } else if (action === 'edit-app') {
            const found = data.applications.find(a => a.id === id);
            if (found) { state.modal = { type: 'app', draft: Object.assign({}, found) }; draw(); }
        } else if (action === 'close-modal') {
            state.modal = null;
            draw();
        } else if (action === 'toggle-due') {
            state.filters.dueOnly = !state.filters.dueOnly;
            draw();
        } else if (action === 'clear-filters') {
            state.filters = { stage: 'all', query: '', dueOnly: false };
            draw();
        } else if (action === 'toggle-targets') {
            state.editingTargets = !state.editingTargets;
            draw();
        } else if (action === 'followup-done') {
            const today = toIsoDate(new Date());
            const nextDate = addWorkingDays(today, 6);
            let doneCount = 0;
            let compName = '';
            state.store.update(d => {
                d.applications = (d.applications || []).map(a => {
                    if (a.id !== id) return a;
                    compName = a.company;
                    doneCount = (Number(a.followUpCount) || 0) + 1;
                    return Object.assign({}, a, {
                        followUpCount: doneCount,
                        followUpDate: doneCount >= 2 ? '' : nextDate
                    });
                });
                const wk = state.activeWeek;
                d.weeklyLog = d.weeklyLog || {};
                d.weeklyLog[wk] = d.weeklyLog[wk] || { applications: 0, linkedinNotes: 0, followUps: 0, mocks: 0 };
                d.weeklyLog[wk].followUps = (Number(d.weeklyLog[wk].followUps) || 0) + 1;
                return d;
            });
            draw();
            showToast(doneCount >= 2
                ? '2nd follow-up logged for ' + compName + ' — move energy to fresh leads unless they reply'
                : 'Follow-up logged for ' + compName + ' · next nudge ' + formatShortDate(nextDate));
        } else if (action === 'snooze') {
            const nextDate = addWorkingDays(toIsoDate(new Date()), 2);
            state.store.update(d => {
                d.applications = (d.applications || []).map(a => (a.id === id ? Object.assign({}, a, { followUpDate: nextDate }) : a));
                return d;
            });
            draw();
            showToast('Snoozed to ' + formatShortDate(nextDate));
        } else if (action === 'delete-app') {
            const removed = data.applications.find(a => a.id === id);
            if (!removed) return;
            state.store.update(d => {
                d.applications = (d.applications || []).filter(a => a.id !== id);
                return d;
            });
            draw();
            showToast('Removed ' + removed.company, () => {
                state.store.update(d => { d.applications.unshift(removed); return d; });
                draw();
            });
        } else if (action === 'open-debrief') {
            const src = id ? data.applications.find(a => a.id === id) : null;
            state.modal = {
                type: 'debrief',
                draft: src ? { company: src.company, domain: src.domain, role: src.role } : {}
            };
            draw();
        } else if (action === 'delete-debrief') {
            state.store.update(d => { d.debriefs = (d.debriefs || []).filter(x => x.id !== id); return d; });
            draw();
            showToast('Debrief removed');
        } else if (action === 'open-offer') {
            const src = id ? data.applications.find(a => a.id === id) : null;
            state.modal = {
                type: 'offer',
                draft: src ? { company: src.company, domain: src.domain, role: src.role, city: src.city, ctc: src.ctc } : {}
            };
            draw();
        } else if (action === 'delete-offer') {
            state.store.update(d => { d.offers = (d.offers || []).filter(x => x.id !== id); return d; });
            draw();
            showToast('Offer removed');
        } else if (action === 'load-samples') {
            const bundle = createSampleBundle(toIsoDate(new Date()));
            state.store.update(d => {
                d.applications = bundle.applications.concat(d.applications || []);
                d.debriefs = bundle.debriefs.concat(d.debriefs || []);
                d.offers = bundle.offers.concat(d.offers || []);
                return d;
            });
            draw();
            showToast('Loaded 3 sample applications, 1 debrief & 1 offer');
        } else if (action === 'clear-samples') {
            state.store.update(d => {
                d.applications = (d.applications || []).filter(x => !x.sample);
                d.debriefs = (d.debriefs || []).filter(x => !x.sample);
                d.offers = (d.offers || []).filter(x => !x.sample);
                return d;
            });
            draw();
            showToast('Sample entries cleared');
        } else if (action === 'export-csv') {
            const csv = exportToCsv(data.applications || [], domainNameOf);
            const blob = new root.Blob([csv], { type: 'text/csv;charset=utf-8;' });
            const url = root.URL.createObjectURL(blob);
            const a = root.document.createElement('a');
            a.href = url;
            a.download = 'msc-job-hunt-tracker-' + toIsoDate(new Date()) + '.csv';
            root.document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => root.URL.revokeObjectURL(url), 1000);
            showToast('Exported CSV (' + (data.applications || []).length + ' rows)');
        } else if (action === 'print') {
            if (root.print) root.print();
        }
    }

    function onChange(ev) {
        if (!state) return;
        const t = ev.target;
        if (!t || !t.hasAttribute) return;

        if (t.hasAttribute('data-stage-select')) {
            const id = t.getAttribute('data-stage-select');
            const newStage = t.value;
            let moved = null;
            const today = toIsoDate(new Date());
            state.store.update(d => {
                d.applications = (d.applications || []).map(a => {
                    if (a.id !== id) return a;
                    const fu = (newStage === 'applied' && !a.followUpDate) ? addWorkingDays(today, 4) : a.followUpDate;
                    moved = Object.assign({}, a, { stage: newStage, followUpDate: fu });
                    return moved;
                });
                return d;
            });
            draw();
            if (moved && newStage === 'offer') {
                showToast('Congrats! Log offer details for ' + moved.company + ' to compare CTC.');
            } else if (moved && newStage === 'interview') {
                showToast(moved.company + ' moved to Interview — log a 2-min debrief right after your round.');
            }
            return;
        }

        if (t.hasAttribute('data-target-input')) {
            const key = t.getAttribute('data-target-input');
            const val = Math.max(1, Math.min(500, Number(t.value) || 1));
            state.store.update(d => {
                d.routineTargets = Object.assign({}, DEFAULT_TARGETS, d.routineTargets || {});
                d.routineTargets[key] = val;
                return d;
            });
            draw();
        }
    }

    function onKeyDown(ev) {
        if (ev.key === 'Escape' && state && state.modal) {
            state.modal = null;
            draw();
        }
    }

    async function start() {
        const appEl = root.document.getElementById('jht-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        let catalog = { stages: STAGES, channels: DEFAULT_CHANNELS, domains: [], companies: [] };
        try {
            const res = await root.fetch(DATA_URL, { cache: 'no-cache' });
            if (res.ok) catalog = await res.json();
        } catch (_) {
            // Fallback to fresher-programme domains if offline
            if (root.MSCFresherProgramme && Array.isArray(root.MSCFresherProgramme.domains)) {
                catalog.domains = root.MSCFresherProgramme.domains.map(d => ({ id: d.slug, name: d.label, titles: [] }));
            }
        }
        await allowed;
        const store = openStore();
        state = {
            catalog,
            store,
            tab: 'pipeline',
            layout: 'list',
            filters: { stage: 'all', query: '', dueOnly: false },
            activeWeek: weekStartIso(),
            editingTargets: false,
            modal: null
        };
        store.subscribe(() => draw());
        root.document.addEventListener('click', onClick);
        root.document.addEventListener('change', onChange);
        root.document.addEventListener('keydown', onKeyDown);
        draw();
    }

    return {
        DATA_URL, XLSX_URL, TOOL_ID, STAGES, DEFAULT_TARGETS,
        toIsoDate, parseIsoDate, addWorkingDays, addCalendarDays, weekStartIso,
        classifyDueStatus, computeWeeklyScore, filterApplications, exportToCsv,
        createDefaultData, createSampleBundle, start
    };
});
