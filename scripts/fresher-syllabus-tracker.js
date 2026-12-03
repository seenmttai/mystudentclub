/**
 * MSC CA Fresher Program: Interview Syllabus Tracker (/msc-ca-fresher-program/interview-syllabus-tracker/).
 * Tracks Core Compulsory + all 18 CA fresher domains across Not Started / Revising / Interview-Ready,
 * syncs target & backup domain with MSCArticleshipProgress, calculates daily revision pace to interview date,
 * and exports CSV / Excel / printable summary.
 *
 * Browser: window.MSCFresherSyllabusTracker.start(). Node (tests): require('./scripts/fresher-syllabus-tracker.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherSyllabusTracker = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const TOOL = 'syllabus-tracker';
    const DATA_URL = '/msc-ca-fresher-program/interview-syllabus-tracker/syllabus.json';
    const XLSX_URL = '/msc-ca-fresher-program/interview-syllabus-tracker/interview-syllabus-tracker.xlsx';
    const PDF_URL = '/msc-ca-fresher-program/interview-syllabus-tracker/interview-syllabus-tracker.pdf';
    const FALLBACK_KEY = 'msc.fresher.syllabus-tracker.fallback';

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    // ---------------- Pure Logic ----------------

    function defaultState(myDomain, backupDomain) {
        return {
            targetDomain: myDomain || 'sa',
            backupDomain: backupDomain && backupDomain !== (myDomain || 'sa') ? backupDomain : '',
            interviewDate: '',
            statuses: {},       // { [topicId]: 'not-started' | 'revising' | 'ready' }
            dayChecks: {},      // { [checkId]: true }
        };
    }

    function getStatus(state, topicId) {
        const s = state && state.statuses ? state.statuses[topicId] : null;
        return s === 'revising' || s === 'ready' ? s : 'not-started';
    }

    function sectionStats(topics, state) {
        const total = topics.length;
        let ready = 0, revising = 0;
        for (let i = 0; i < topics.length; i++) {
            const st = getStatus(state, topics[i].id);
            if (st === 'ready') ready++;
            else if (st === 'revising') revising++;
        }
        const pct = total ? Math.round((ready / total) * 100) : 0;
        return { total, ready, revising, notStarted: total - ready - revising, pct };
    }

    function planTopics(data, state) {
        const core = [];
        (data.core_sections || []).forEach(sec => {
            sec.topics.forEach(t => core.push(t));
        });
        const domMap = {};
        (data.domains || []).forEach(d => { domMap[d.id] = d; });
        const target = domMap[state.targetDomain] ? domMap[state.targetDomain].topics : [];
        const backup = state.backupDomain && state.backupDomain !== state.targetDomain && domMap[state.backupDomain]
            ? domMap[state.backupDomain].topics : [];
        return {
            core,
            target,
            backup,
            all: core.concat(target, backup),
            targetObj: domMap[state.targetDomain] || null,
            backupObj: (state.backupDomain && state.backupDomain !== state.targetDomain) ? (domMap[state.backupDomain] || null) : null,
        };
    }

    function computeCountdown(interviewDateStr, remainingCount, todayOverride) {
        if (!interviewDateStr) return null;
        const parts = String(interviewDateStr).split('-').map(Number);
        if (parts.length !== 3 || parts.some(isNaN)) return null;
        const target = new Date(parts[0], parts[1] - 1, parts[2]);
        const now = todayOverride ? new Date(todayOverride) : new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const diffDays = Math.ceil((target.getTime() - today.getTime()) / 86400000);
        if (remainingCount <= 0) {
            return { daysLeft: Math.max(0, diffDays), perDay: 0, urgent: false, done: true, label: 'Every topic in your plan is Interview-Ready!' };
        }
        if (diffDays <= 0) {
            return { daysLeft: 0, perDay: remainingCount, urgent: true, done: false, label: 'Interview day is here — switch to the Night-Before Sprint tab!' };
        }
        const perDay = Math.ceil(remainingCount / diffDays);
        const urgent = perDay > 8;
        const advice = perDay <= 4
            ? 'Steady pace. Revise aloud and practise 2 mock answers daily.'
            : perDay <= 8
                ? 'Focused pace. Clear High-priority topics first, then Medium.'
                : 'Tight window — finish High-priority and Night-Before topics first!';
        return {
            daysLeft: diffDays,
            perDay,
            urgent,
            done: false,
            label: `${perDay} topic${perDay === 1 ? '' : 's'}/day to finish ${remainingCount} remaining topics in ${diffDays} day${diffDays === 1 ? '' : 's'}`,
            advice,
        };
    }

    function buildCsv(data, state) {
        const plan = planTopics(data, state);
        const rows = [['Section / Domain', 'Topic', 'What Interviewers Ask', 'Priority', 'Day 6 Booklet', 'Night-Before', 'Status']];
        const labelOf = st => st === 'ready' ? 'Interview-Ready' : (st === 'revising' ? 'Revising' : 'Not Started');
        const pushRows = (groupName, topics) => {
            topics.forEach(t => {
                rows.push([
                    groupName, t.title, t.ask,
                    t.priority === 'high' ? 'High' : 'Medium',
                    t.booklet, t.night_before ? 'Yes' : '',
                    labelOf(getStatus(state, t.id)),
                ]);
            });
        };
        (data.core_sections || []).forEach(sec => pushRows('Core: ' + sec.title, sec.topics));
        if (plan.targetObj) pushRows('Target Domain: ' + plan.targetObj.name, plan.targetObj.topics);
        if (plan.backupObj) pushRows('Backup Domain: ' + plan.backupObj.name, plan.backupObj.topics);
        const cell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        return rows.map(r => r.map(cell).join(',')).join('\r\n');
    }

    // ---------------- Storage Adapter (MSCArticleshipProgress + localStorage fallback) ----------------

    function createAdapter() {
        const prog = root.MSCArticleshipProgress || null;
        if (prog && typeof prog.open === 'function') {
            let myD = null, bkD = null;
            try { myD = prog.getMyDomain(); bkD = prog.getBackupDomain(); } catch (_) {}
            const store = prog.open(TOOL, { defaults: defaultState(myD, bkD) });
            // If user hasn't picked a custom targetDomain yet, honour shared My Domain
            const cur = store.get();
            if (myD && (!cur.targetDomain || (cur.targetDomain === 'sa' && Object.keys(cur.statuses || {}).length === 0))) {
                cur.targetDomain = myD;
                if (bkD && bkD !== myD) cur.backupDomain = bkD;
                store.set(cur);
            }
            return {
                get: () => store.get(),
                update: fn => store.update(fn),
                subscribe: fn => store.subscribe(fn),
                syncSharedDomain: (target, backup) => {
                    try { prog.setMyDomain(target, { backup: backup || null }); return true; } catch (_) { return false; }
                },
                hasSharedSync: true,
            };
        }
        // Offline / preview fallback
        const load = () => {
            try {
                const raw = root.localStorage && root.localStorage.getItem(FALLBACK_KEY);
                return Object.assign(defaultState('sa', ''), raw ? JSON.parse(raw) : {});
            } catch (_) { return defaultState('sa', ''); }
        };
        let mem = load();
        return {
            get: () => JSON.parse(JSON.stringify(mem)),
            update: fn => {
                const copy = JSON.parse(JSON.stringify(mem));
                const next = fn(copy) || copy;
                mem = next;
                try { if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(mem)); } catch (_) {}
                return mem;
            },
            subscribe: () => () => {},
            syncSharedDomain: () => false,
            hasSharedSync: false,
        };
    }

    // ---------------- Rendering ----------------

    function ringSvg(pct, label, sub) {
        const r = 22;
        const c = 2 * Math.PI * r;
        const offset = c - (c * Math.min(100, Math.max(0, pct)) / 100);
        const doneCls = pct >= 100 ? ' is-done' : '';
        return (
            '<div class="syl-ring-card">' +
            '<svg class="syl-ring-svg" viewBox="0 0 54 54" aria-hidden="true">' +
            '<circle class="syl-ring-bg" cx="27" cy="27" r="' + r + '"></circle>' +
            '<circle class="syl-ring-fg' + doneCls + '" cx="27" cy="27" r="' + r + '" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + offset.toFixed(1) + '"></circle>' +
            '<text class="syl-ring-pct" x="27" y="27">' + pct + '%</text>' +
            '</svg>' +
            '<div class="syl-ring-meta"><b>' + esc(label) + '</b><span>' + esc(sub) + '</span></div>' +
            '</div>'
        );
    }

    function topicCardHtml(t, st) {
        const stCls = st === 'ready' ? 'st-ready' : (st === 'revising' ? 'st-revising' : 'st-none');
        const prioCls = t.priority === 'high' ? 'is-high' : 'is-medium';
        const prioLbl = t.priority === 'high' ? 'High' : 'Medium';
        const btn = (val, lbl) =>
            '<button type="button" class="syl-st-btn' + (st === val ? ' is-active' : '') +
            '" data-topic="' + esc(t.id) + '" data-state="' + val + '" aria-pressed="' + (st === val ? 'true' : 'false') + '">' + lbl + '</button>';

        return (
            '<article class="syl-item ' + stCls + '" data-tid="' + esc(t.id) + '">' +
            '<div class="syl-item-body">' +
            '<div class="syl-item-top">' +
            '<span class="syl-prio ' + prioCls + '">' + prioLbl + '</span>' +
            (t.night_before ? '<span class="syl-nb-badge">★ Night-Before</span>' : '') +
            '<span class="syl-booklet">' + esc(t.booklet) + '</span>' +
            '</div>' +
            '<h3 class="syl-item-title">' + esc(t.title) + '</h3>' +
            '<p class="syl-item-ask">' + esc(t.ask) + '</p>' +
            '</div>' +
            '<div class="syl-status-seg" role="group" aria-label="Status for ' + esc(t.title) + '">' +
            btn('not-started', 'Not Started') +
            btn('revising', 'Revising') +
            btn('ready', 'Ready') +
            '</div>' +
            '</article>'
        );
    }

    function start() {
        const mount = root.document && root.document.getElementById('syl-app');
        if (!mount) return;
        const gate = root.MSCArticleshipGate;
        const gateReady = gate && typeof gate.protect === 'function'
            ? gate.protect()
            : (root.document.documentElement.classList.remove('ap-gated'), Promise.resolve({ state: 'allow' }));

        const adapter = createAdapter();
        let data = null;
        let ui = { tab: 'my-plan', statusFilter: 'all', prioFilter: 'all', query: '' };
        let toastTimer = null;

        function showToast(msg) {
            const old = root.document.querySelector('.syl-toast');
            if (old) old.remove();
            const el = root.document.createElement('div');
            el.className = 'syl-toast';
            el.setAttribute('role', 'status');
            el.textContent = msg;
            root.document.body.appendChild(el);
            if (toastTimer) clearTimeout(toastTimer);
            toastTimer = setTimeout(() => el.remove(), 2600);
        }

        function filterTopics(topics, state) {
            const q = ui.query.trim().toLowerCase();
            return topics.filter(t => {
                if (ui.tab === 'night-before' && !t.night_before) return false;
                if (ui.prioFilter === 'high' && t.priority !== 'high') return false;
                if (ui.statusFilter !== 'all' && getStatus(state, t.id) !== ui.statusFilter) return false;
                if (q) {
                    const hay = (t.title + ' ' + t.ask + ' ' + t.booklet).toLowerCase();
                    if (!hay.includes(q)) return false;
                }
                return true;
            });
        }

        function render() {
            if (!data) return;
            const state = adapter.get();
            const plan = planTopics(data, state);
            const stAll = sectionStats(plan.all, state);
            const stCore = sectionStats(plan.core, state);
            const stTarget = sectionStats(plan.target, state);
            const stBackup = plan.backup.length ? sectionStats(plan.backup, state) : null;
            const remaining = stAll.total - stAll.ready;
            const cd = computeCountdown(state.interviewDate, remaining);

            const domainOpts = (selected, includeNone) => {
                const out = includeNone ? ['<option value="">None (focus on 1 domain)</option>'] : [];
                (data.domains || []).forEach(d => {
                    out.push('<option value="' + esc(d.id) + '"' + (d.id === selected ? ' selected' : '') + '>' + esc(d.name) + ' (' + d.topics.length + ')</option>');
                });
                return out.join('');
            };

            const paceHtml = cd
                ? '<div class="syl-pace-box' + (cd.urgent ? ' is-urgent' : '') + (cd.done ? ' is-done' : '') + '">' +
                  '<div class="syl-pace-num">' + esc(cd.label) + '</div>' +
                  (cd.advice ? '<p style="margin:4px 0 0;color:#475569;">' + esc(cd.advice) + '</p>' : '') +
                  '</div>'
                : '<div class="syl-pace-box"><span style="color:#64748b;">Pick your target interview date to see how many topics/day keep you on schedule.</span></div>';

            // Build rings
            const rings = [
                ringSvg(stAll.pct, 'My Plan Overall', stAll.ready + '/' + stAll.total + ' ready'),
                ringSvg(stCore.pct, 'Core Compulsory', stCore.ready + '/' + stCore.total + ' ready'),
                ringSvg(stTarget.pct, plan.targetObj ? plan.targetObj.short : 'Target Domain', stTarget.ready + '/' + stTarget.total + ' ready'),
                stBackup
                    ? ringSvg(stBackup.pct, 'Backup: ' + plan.backupObj.short, stBackup.ready + '/' + stBackup.total + ' ready')
                    : ringSvg(
                        Math.round((Object.values(state.dayChecks || {}).filter(Boolean).length / (data.interview_day_checklist || []).length) * 100) || 0,
                        'Interview Day',
                        Object.values(state.dayChecks || {}).filter(Boolean).length + '/' + (data.interview_day_checklist || []).length + ' checked'
                    ),
            ].join('');

            // Build sections based on active tab
            let bodyHtml = '';
            if (ui.tab === 'interview-day') {
                const items = (data.interview_day_checklist || []).map(c => {
                    const checked = Boolean(state.dayChecks && state.dayChecks[c.id]);
                    return '<label class="syl-day-item' + (checked ? ' is-done' : '') + '">' +
                        '<input type="checkbox" data-daycheck="' + esc(c.id) + '"' + (checked ? ' checked' : '') + '>' +
                        '<span>' + esc(c.text) + '</span></label>';
                }).join('');
                bodyHtml = '<section class="syl-section"><div class="syl-sec-head"><h2>Interview-Day 10-Point Readiness</h2>' +
                    '<span class="syl-sec-badge">' + Object.values(state.dayChecks || {}).filter(Boolean).length + ' / ' + (data.interview_day_checklist || []).length + ' done</span></div>' +
                    '<p class="syl-sec-sub">Run through these ten checks the night before and morning of every interview.</p>' +
                    '<div class="syl-day-list">' + items + '</div></section>';
            } else {
                const sectionsToShow = [];
                if (ui.tab === 'my-plan' || ui.tab === 'night-before') {
                    (data.core_sections || []).forEach(sec => {
                        sectionsToShow.push({ title: 'Core: ' + sec.title, sub: sec.subtitle, topics: sec.topics });
                    });
                    if (plan.targetObj) {
                        sectionsToShow.push({ title: 'Target Domain: ' + plan.targetObj.name, sub: 'Primary booklet: ' + plan.targetObj.primary_booklet, topics: plan.targetObj.topics });
                    }
                    if (plan.backupObj) {
                        sectionsToShow.push({ title: 'Backup Domain: ' + plan.backupObj.name, sub: 'Primary booklet: ' + plan.backupObj.primary_booklet, topics: plan.backupObj.topics });
                    }
                } else if (ui.tab === 'all-domains') {
                    (data.domains || []).forEach(d => {
                        sectionsToShow.push({ title: d.name + ' (' + d.group + ')', sub: 'Primary booklet: ' + d.primary_booklet, topics: d.topics });
                    });
                }

                let shownCount = 0;
                const blocks = sectionsToShow.map(sec => {
                    const filtered = filterTopics(sec.topics, state);
                    if (!filtered.length) return '';
                    shownCount += filtered.length;
                    const secSt = sectionStats(sec.topics, state);
                    return '<section class="syl-section">' +
                        '<div class="syl-sec-head"><h2>' + esc(sec.title) + '</h2>' +
                        '<span class="syl-sec-badge">' + secSt.ready + '/' + secSt.total + ' Ready · ' + secSt.revising + ' Revising</span></div>' +
                        (sec.sub ? '<p class="syl-sec-sub">' + esc(sec.sub) + '</p>' : '') +
                        '<div class="syl-list">' + filtered.map(t => topicCardHtml(t, getStatus(state, t.id))).join('') + '</div>' +
                        '</section>';
                }).join('');

                bodyHtml = shownCount
                    ? blocks
                    : '<div class="syl-empty">No topics match those filters. Clear search or switch status filter to see your full list.</div>';
            }

            const tabBtn = (id, label) =>
                '<button type="button" class="syl-tab' + (ui.tab === id ? ' is-active' : '') + '" data-tab="' + id + '">' + esc(label) + '</button>';
            const stChip = (val, label) =>
                '<button type="button" class="syl-chip' + (ui.statusFilter === val ? ' is-on' : '') + '" data-stfilter="' + val + '">' + esc(label) + '</button>';

            mount.innerHTML =
                '<div class="syl-hero">' +
                '<p class="syl-day">Day 6 · Interviews</p>' +
                '<h1 class="ap-title">Interview Syllabus <span class="ap-mark">Tracker</span></h1>' +
                '<p class="ap-lede">' + esc(data.subtitle) + '</p>' +
                '<div class="syl-hero-actions">' +
                '<button type="button" class="syl-btn-sm is-teal" id="syl-export-csv">Export Progress (CSV)</button>' +
                '<a class="syl-btn-sm" href="' + XLSX_URL + '" download="interview-syllabus-tracker.xlsx">Download Excel Sheet (.xlsx)</a>' +
                '<a class="syl-btn-sm" href="' + PDF_URL + '" download="msc-interview-syllabus-tracker.pdf">Download Printable PDF (24p)</a>' +
                '<button type="button" class="syl-btn-sm" id="syl-print">Print Summary</button>' +
                '</div>' +
                '</div>' +

                '<div class="syl-callout">' +
                '<div class="syl-callout-copy"><strong>' + esc(data.ca_resource_title) + '</strong>' +
                '<p>' + esc(data.ca_resource_body) + '</p></div>' +
                '<a class="syl-callout-cta" href="' + esc(data.ca_resource_url) + '" target="_blank" rel="noopener">Open Company Questions →</a>' +
                '</div>' +

                '<div class="syl-setup">' +
                '<div class="syl-panel">' +
                '<div class="syl-panel-h"><span>Your Target Domains</span>' +
                (adapter.hasSharedSync ? '<span class="syl-sync-tag">Synced with MSC Domain</span>' : '') + '</div>' +
                '<div class="syl-field-grid">' +
                '<div class="syl-field"><label for="syl-target">Target Domain</label><select class="syl-select" id="syl-target">' + domainOpts(state.targetDomain, false) + '</select></div>' +
                '<div class="syl-field"><label for="syl-backup">Backup Domain (optional)</label><select class="syl-select" id="syl-backup">' + domainOpts(state.backupDomain, true) + '</select></div>' +
                '</div>' +
                '</div>' +

                '<div class="syl-panel">' +
                '<div class="syl-panel-h"><span>Interview Countdown Calculator</span></div>' +
                '<div class="syl-field"><label for="syl-date">Target Interview Date</label>' +
                '<input type="date" class="syl-input" id="syl-date" value="' + esc(state.interviewDate || '') + '"></div>' +
                '<div class="syl-presets">' +
                '<button type="button" class="syl-preset" data-add-days="7">In 7 days</button>' +
                '<button type="button" class="syl-preset" data-add-days="14">In 14 days</button>' +
                '<button type="button" class="syl-preset" data-add-days="30">In 30 days</button>' +
                '</div>' +
                paceHtml +
                '</div>' +
                '</div>' +

                '<div class="syl-rings">' + rings + '</div>' +

                '<div class="syl-tabs" role="tablist">' +
                tabBtn('my-plan', 'My Plan (' + stAll.total + ')') +
                tabBtn('night-before', '★ Night-Before Sprint') +
                tabBtn('all-domains', 'All 18 Domains (' + data.stats.domain_topics + ')') +
                tabBtn('interview-day', 'Interview-Day Checklist') +
                '</div>' +

                (ui.tab !== 'interview-day'
                    ? '<div class="syl-filters">' +
                      '<input type="search" class="syl-input" id="syl-search" placeholder="Search topics, Ind AS, sections, or booklet..." value="' + esc(ui.query) + '">' +
                      '<div class="syl-chip-row">' +
                      stChip('all', 'All') +
                      stChip('not-started', 'Not Started') +
                      stChip('revising', 'Revising') +
                      stChip('ready', 'Ready') +
                      '<button type="button" class="syl-chip' + (ui.prioFilter === 'high' ? ' is-on' : '') + '" id="syl-prio-toggle">High Priority Only</button>' +
                      '</div></div>'
                    : '') +

                bodyHtml;
        }

        // Event delegation
        mount.addEventListener('click', e => {
            const stBtn = e.target.closest('.syl-st-btn');
            if (stBtn) {
                const tid = stBtn.getAttribute('data-topic');
                const val = stBtn.getAttribute('data-state');
                adapter.update(s => {
                    s.statuses = s.statuses || {};
                    s.statuses[tid] = val;
                    return s;
                });
                render();
                return;
            }
            const tab = e.target.closest('.syl-tab');
            if (tab) {
                ui.tab = tab.getAttribute('data-tab');
                render();
                return;
            }
            const sf = e.target.closest('[data-stfilter]');
            if (sf) {
                ui.statusFilter = sf.getAttribute('data-stfilter');
                render();
                return;
            }
            if (e.target.id === 'syl-prio-toggle') {
                ui.prioFilter = ui.prioFilter === 'high' ? 'all' : 'high';
                render();
                return;
            }
            const preset = e.target.closest('[data-add-days]');
            if (preset) {
                const days = Number(preset.getAttribute('data-add-days'));
                const d = new Date();
                d.setDate(d.getDate() + days);
                const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
                adapter.update(s => { s.interviewDate = iso; return s; });
                render();
                return;
            }
            if (e.target.id === 'syl-export-csv') {
                const csv = buildCsv(data, adapter.get());
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = root.document.createElement('a');
                a.href = url;
                a.download = 'msc-interview-syllabus-progress.csv';
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                showToast('Downloaded your progress CSV');
                return;
            }
            if (e.target.id === 'syl-print') {
                root.print();
                return;
            }
        });

        mount.addEventListener('change', e => {
            if (e.target.id === 'syl-target') {
                const val = e.target.value;
                adapter.update(s => {
                    s.targetDomain = val;
                    if (s.backupDomain === val) s.backupDomain = '';
                    return s;
                });
                const cur = adapter.get();
                adapter.syncSharedDomain(cur.targetDomain, cur.backupDomain);
                showToast('Target domain updated');
                render();
                return;
            }
            if (e.target.id === 'syl-backup') {
                const val = e.target.value;
                adapter.update(s => {
                    s.backupDomain = val === s.targetDomain ? '' : val;
                    return s;
                });
                const cur = adapter.get();
                adapter.syncSharedDomain(cur.targetDomain, cur.backupDomain);
                render();
                return;
            }
            if (e.target.id === 'syl-date') {
                adapter.update(s => { s.interviewDate = e.target.value; return s; });
                render();
                return;
            }
            const dc = e.target.closest('[data-daycheck]');
            if (dc) {
                const id = dc.getAttribute('data-daycheck');
                adapter.update(s => {
                    s.dayChecks = s.dayChecks || {};
                    s.dayChecks[id] = dc.checked;
                    return s;
                });
                render();
            }
        });

        mount.addEventListener('input', e => {
            if (e.target.id === 'syl-search') {
                const pos = e.target.selectionStart;
                ui.query = e.target.value;
                render();
                const input = root.document.getElementById('syl-search');
                if (input) { input.focus(); try { input.setSelectionRange(pos, pos); } catch (_) {} }
            }
        });

        adapter.subscribe(() => render());

        Promise.all([
            fetch(DATA_URL).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
            gateReady,
        ])
            .then(([json]) => { data = json; render(); })
            .catch(() => {
                mount.innerHTML = '<div class="ap-card">Could not load the syllabus right now. Refresh the page and try again.</div>';
            });
    }

    return {
        TOOL,
        defaultState,
        getStatus,
        sectionStats,
        planTopics,
        computeCountdown,
        buildCsv,
        start,
    };
});
