/**
 * MSC CA Fresher Program: ICAI Campus Consent & JD Strategy Planner
 * (/msc-ca-fresher-program/campus-consent-planner/).
 *
 * Four phone-first modules:
 * 1. 4-Consent Optimiser (185+ real ICAI campus recruiters autocomplete, weighted scoring,
 *    same-day / date clash detection, 1-click balanced 4-consent portfolio recommendation).
 * 2. Campus JD Red-Flag Decoder (12-point audit -> Risk Verdict + copyable PPT questions).
 * 3. Form-Filling, Centre & PPT Checklist (22 checks + 20 active 66th centres quick-peek).
 * 4. Not Placed at Campus? 14-Day Recovery Sprint (bottleneck diagnostic + Day 1-14 checklist).
 *
 * Browser: window.MSCFresherCampusConsentPlanner.start().
 * Node tests: require('./scripts/fresher-campus-consent-planner.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherCampusConsentPlanner = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/campus-consent-planner/campus-data.json';
    const TOOL_ID = 'fresher-campus-consent';
    const FALLBACK_KEY = 'msc.fresher.campus-consent.v1';
    const MAX_CONSENTS = 4;

    const DAY_SLOTS = ['Day Premier', 'Day 1', 'Day 2', 'Day 3', 'Day 4'];
    const CONF_ODDS = { Safe: 20, Target: 14, Reach: 8 };

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

    // ---------------- Pure Scoring & Portfolio Logic ----------------

    /**
     * Weighted campus priority score (0 to 100):
     * Role Fit 35% + Fixed Pay 25% + Brand/Exit 20% + Conversion Odds 20%.
     */
    function scoreCompany(item) {
        const fit = clamp(Number(item.roleFit) || 3, 1, 5);
        const brand = clamp(Number(item.brandScore) || 3, 1, 5);
        const fixed = Math.max(0, Number(item.fixedCtc) || 0);
        const totalCtc = Math.max(fixed, Number(item.totalCtc) || fixed);
        const conf = CONF_ODDS[item.confidence] != null ? item.confidence : 'Target';

        const fitPts = Math.round((fit / 5) * 35 * 10) / 10;
        const payNorm = clamp((fixed - 6) / 16, 0, 1);
        const payPts = Math.round(payNorm * 25 * 10) / 10;
        const brandPts = Math.round((brand / 5) * 20 * 10) / 10;
        const oddsPts = CONF_ODDS[conf];

        const total = Math.round(fitPts + payPts + brandPts + oddsPts);
        const fixedPct = totalCtc > 0 ? Math.round((fixed / totalCtc) * 100) : 100;

        return { total, fitPts, payPts, brandPts, oddsPts, fixedPct };
    }

    /**
     * Detect same-day slot clashes or exact calendar date clashes among selected consents.
     */
    function detectClashes(selectedItems) {
        const list = (selectedItems || []).filter(Boolean);
        const groups = {};
        for (const item of list) {
            const d = String(item.date || '').trim();
            const key = d ? ('date:' + d) : ('slot:' + (item.daySlot || 'Day 1'));
            const label = d ? ('Date ' + d) : (item.daySlot || 'Day 1');
            if (!groups[key]) groups[key] = { key, label, items: [] };
            groups[key].items.push(item);
        }
        const clashGroups = [];
        const clashingIds = new Set();
        Object.keys(groups).forEach(k => {
            if (groups[k].items.length > 1) {
                clashGroups.push(groups[k]);
                groups[k].items.forEach(it => clashingIds.add(it.id));
            }
        });
        return { clashingIds, clashGroups };
    }

    /**
     * Recommend optimal up-to-4 consent portfolio balancing:
     * - Weighted score sum
     * - Clash-free interview days
     * - 1-2-1 Reach / Target / Safe risk balance
     * - Campus-primary off-campus accessibility tie-breaker
     */
    function recommendTop4(shortlists, companyLookup) {
        const list = (shortlists || []).map(it => {
            const sc = scoreCompany(it);
            const meta = companyLookup && companyLookup[String(it.name || '').toLowerCase()];
            const isCampusPrimary = meta && meta.offCampus === 'Campus-primary';
            return Object.assign({}, it, { _score: sc.total, _campusPrimary: Boolean(isCampusPrimary) });
        });
        if (list.length === 0) return { ids: [], summary: 'Add your shortlisted companies first.' };
        if (list.length <= MAX_CONSENTS) {
            return {
                ids: list.map(x => x.id),
                summary: 'All ' + list.length + ' shortlisted companies fit within your 4 consents.'
            };
        }

        // Cap combinatorial pool at top 16 if user adds a huge list
        const pool = list.length <= 16
            ? list
            : list.slice().sort((a, b) => b._score - a._score).slice(0, 16);

        const hasSafeInPool = pool.some(x => x.confidence === 'Safe');
        const hasTargetInPool = pool.some(x => x.confidence === 'Target');
        const hasNonReachInPool = pool.some(x => x.confidence !== 'Reach');

        let bestCombo = null;
        let bestObj = -1e9;

        const n = pool.length;
        for (let a = 0; a < n - 3; a++) {
            for (let b = a + 1; b < n - 2; b++) {
                for (let c = b + 1; c < n - 1; c++) {
                    for (let d = c + 1; d < n; d++) {
                        const combo = [pool[a], pool[b], pool[c], pool[d]];
                        let obj = combo[0]._score + combo[1]._score + combo[2]._score + combo[3]._score;

                        // Penalise same-day clashes heavily
                        const cl = detectClashes(combo);
                        let extraClashes = 0;
                        cl.clashGroups.forEach(g => { extraClashes += (g.items.length - 1); });
                        obj -= extraClashes * 28;

                        // Reward balanced Reach + Target + Safe anchor portfolio
                        const safeCnt = combo.filter(x => x.confidence === 'Safe').length;
                        const targetCnt = combo.filter(x => x.confidence === 'Target').length;
                        const reachCnt = combo.filter(x => x.confidence === 'Reach').length;

                        if (hasSafeInPool && safeCnt >= 1) obj += 14;
                        if (hasTargetInPool && targetCnt >= 1) obj += 8;
                        if (hasNonReachInPool && reachCnt === 4) obj -= 18;
                        if (reachCnt >= 1 && targetCnt >= 1 && safeCnt >= 1) obj += 6;

                        // Gentle tie-breaker for campus-primary recruiters
                        combo.forEach(x => { if (x._campusPrimary) obj += 3; });

                        if (obj > bestObj) {
                            bestObj = obj;
                            bestCombo = combo;
                        }
                    }
                }
            }
        }

        const picked = bestCombo || pool.slice(0, MAX_CONSENTS);
        const cl = detectClashes(picked);
        const mix = {
            Reach: picked.filter(x => x.confidence === 'Reach').length,
            Target: picked.filter(x => x.confidence === 'Target').length,
            Safe: picked.filter(x => x.confidence === 'Safe').length
        };
        const summary = 'Recommended mix: ' + mix.Reach + ' Reach · ' + mix.Target + ' Target · ' + mix.Safe + ' Safe' +
            (cl.clashGroups.length ? ' (' + cl.clashGroups.length + ' unavoidable date clash).' : ' · Zero date clashes.');
        return { ids: picked.map(x => x.id), summary };
    }

    /**
     * Evaluate JD red-flag severity and compile crisp verdict + PPT questions.
     */
    function evaluateJdFlags(allFlags, checkedIds) {
        const set = new Set(checkedIds || []);
        const matched = (allFlags || []).filter(f => set.has(f.id));
        const points = matched.reduce((acc, f) => acc + (Number(f.points) || 1), 0);
        const maxPoints = (allFlags || []).reduce((acc, f) => acc + (Number(f.points) || 1), 0) || 28;
        const pct = Math.min(100, Math.round((points / maxPoints) * 100));

        let level = 'clean';
        let label = 'Clean / Low-Friction JD';
        let advice = 'No major structural traps ticked. Still confirm exact fixed monthly pay, reporting manager, and posting city during the Pre-Placement Talk.';
        let barColor = '#16a34a';

        if (points >= 10) {
            level = 'red';
            label = 'Red-Zone JD — Think Twice Before Burning a Consent';
            advice = 'Multiple serious friction points stacked together (pay structure, bond, sales/RM tilt, or role ambiguity). Spend a consent here only if you lack stronger options AND get crystal-clear written answers in the PPT.';
            barColor = '#dc2626';
        } else if (points >= 6) {
            level = 'high';
            label = 'High-Friction JD — Clarify Hard Before Locking';
            advice = 'Several real trade-offs sit behind the headline CTC. Ask the exact PPT questions below and speak to one current CA employee on LinkedIn before spending a precious consent slot.';
            barColor = '#ea580c';
        } else if (points >= 3) {
            level = 'watch';
            label = 'Proceed with Clarification in PPT';
            advice = 'Manageable watch-items. Get direct clarity during the Pre-Placement Talk so there are zero surprises on offer day.';
            barColor = '#d97706';
        }

        return {
            points,
            maxPoints,
            pct,
            count: matched.length,
            level,
            label,
            advice,
            barColor,
            questions: matched.map(f => ({ id: f.id, title: f.title, question: f.pptQuestion }))
        };
    }

    function searchRecruiters(companies, query, limit) {
        const q = String(query || '').trim().toLowerCase();
        const cap = limit || 8;
        if (!q) return (companies || []).slice(0, cap);
        const starts = [];
        const contains = [];
        for (const c of (companies || [])) {
            const n = String(c.name || '').toLowerCase();
            if (n.startsWith(q)) starts.push(c);
            else if (n.includes(q) || String(c.type || '').toLowerCase().includes(q) || String(c.domain || '').toLowerCase().includes(q)) contains.push(c);
        }
        return starts.concat(contains).slice(0, cap);
    }

    // ---------------- Persistence ----------------

    function openStore() {
        const defaults = {
            tab: 'optimiser',
            rulesCollapsed: false,
            shortlists: [],
            jdCompany: '',
            jdFlags: [],
            checklistDone: [],
            centreFilter: 'Bigger',
            diagnostic: 'diag-shortlist',
            sprintDone: []
        };
        const P = root.MSCArticleshipProgress;
        if (P && typeof P.open === 'function') {
            try { return P.open(TOOL_ID, { defaults }); } catch (_) {}
        }
        return {
            get() {
                try {
                    const raw = root.localStorage && root.localStorage.getItem(FALLBACK_KEY);
                    return raw ? Object.assign(JSON.parse(JSON.stringify(defaults)), JSON.parse(raw)) : JSON.parse(JSON.stringify(defaults));
                } catch (_) { return JSON.parse(JSON.stringify(defaults)); }
            },
            update(fn) {
                const cur = this.get();
                const next = typeof fn === 'function' ? (fn(cur) || cur) : Object.assign(cur, fn);
                try { if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(next)); } catch (_) {}
                return next;
            }
        };
    }

    // ---------------- Browser Controller ----------------

    let state = null;
    let toastTimer = null;

    function uid() {
        return 'co-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    }

    function showToast(msg) {
        const old = root.document.getElementById('ccp-toast');
        if (old) old.remove();
        if (toastTimer) clearTimeout(toastTimer);
        const el = root.document.createElement('div');
        el.id = 'ccp-toast';
        el.className = 'ccp-toast';
        el.setAttribute('role', 'status');
        el.textContent = msg;
        root.document.body.appendChild(el);
        toastTimer = setTimeout(() => { if (el.parentNode) el.remove(); }, 3000);
    }

    function copyText(text) {
        if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
            return root.navigator.clipboard.writeText(text);
        }
        return new Promise((resolve, reject) => {
            try {
                const ta = root.document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                root.document.body.appendChild(ta);
                ta.select();
                root.document.execCommand('copy');
                ta.remove();
                resolve();
            } catch (e) { reject(e); }
        });
    }

    function persist() {
        if (!state || !state.store) return;
        state.store.update({
            tab: state.tab,
            rulesCollapsed: state.rulesCollapsed,
            shortlists: state.shortlists,
            jdCompany: state.jdCompany,
            jdFlags: Array.from(state.jdFlags),
            checklistDone: Array.from(state.checklistDone),
            centreFilter: state.centreFilter,
            diagnostic: state.diagnostic,
            sprintDone: Array.from(state.sprintDone)
        });
    }

    function blankDraft() {
        return {
            editId: null,
            name: '',
            daySlot: 'Day 1',
            date: '',
            fixedCtc: '',
            totalCtc: '',
            roleFit: 4,
            brandScore: 4,
            confidence: 'Target',
            round: 'Round 1',
            domain: ''
        };
    }

    function lookupMeta(name) {
        if (!state || !name) return null;
        return state.companyMap[String(name).trim().toLowerCase()] || null;
    }

    // ---------------- Renderers ----------------

    function renderOptimiserTab() {
        const data = state.data;
        const draft = state.draft;
        const matched = lookupMeta(draft.name);
        const acResults = state.acOpen ? searchRecruiters(data.companies, draft.name, 7) : [];

        const intelHtml = matched ? '<div class="ccp-intel-box">' +
            '<div class="ccp-intel-pills">' +
            '<span class="ccp-pill is-primary">' + esc(matched.offCampus) + '</span>' +
            '<span class="ccp-pill">' + esc(matched.type) + '</span>' +
            (matched.tests && matched.tests.length ? '<span class="ccp-pill is-warn">Tests: ' + esc(matched.tests.join(', ')) + '</span>' : '') +
            '</div>' +
            '<div><b>Typical track:</b> ' + esc(matched.domain) + '</div>' +
            (matched.shortlistHint ? '<div><b>Pattern:</b> ' + esc(matched.shortlistHint) + '</div>' : '') +
            (matched.jdWatch ? '<div style="margin-top:3px;color:#92400e"><b>Watchout:</b> ' + esc(matched.jdWatch) + '</div>' : '') +
            '</div>' : '';

        const acHtml = (state.acOpen && acResults.length)
            ? '<div class="ccp-ac-list" role="listbox">' + acResults.map(c =>
                '<button type="button" class="ccp-ac-item" data-pick-company="' + esc(c.name) + '">' +
                '<span class="ccp-ac-name">' + esc(c.name) + '</span>' +
                '<span class="ccp-ac-meta">~₹' + esc(c.totalCtc) + 'L CTC · ' + esc(c.defaultDay) + ' · ' + esc(c.domain) + '</span>' +
                '</button>'
            ).join('') + '</div>' : '';

        const formCard = '<section class="ap-card ccp-form-card">' +
            '<h2 class="ccp-card-h">' + (draft.editId ? 'Edit Shortlisted Company' : 'Add Shortlisted Company') + '</h2>' +
            '<p class="ccp-card-sub">Search ' + data.companies.length + ' past ICAI campus recruiters for instant pre-fill, or type any custom company.</p>' +
            '<form id="ccp-add-form" novalidate>' +
            '<div class="ccp-field ccp-ac-wrap">' +
            '<label for="ccp-f-name">Company Name</label>' +
            '<input id="ccp-f-name" type="text" autocomplete="off" data-draft="name" placeholder="Type e.g. ITC, EY India, ICICI Bank, Hindalco…" value="' + esc(draft.name) + '">' +
            acHtml +
            '</div>' +
            intelHtml +
            '<div class="ccp-row-2">' +
            '<div class="ccp-field"><label for="ccp-f-day">Interview Day Slot</label>' +
            '<select id="ccp-f-day" data-draft="daySlot">' + DAY_SLOTS.map(d => '<option value="' + esc(d) + '"' + (draft.daySlot === d ? ' selected' : '') + '>' + esc(d) + '</option>').join('') + '</select></div>' +
            '<div class="ccp-field"><label for="ccp-f-date">Exact Date (optional)</label>' +
            '<input id="ccp-f-date" type="date" data-draft="date" value="' + esc(draft.date) + '"></div>' +
            '</div>' +
            '<div class="ccp-row-2">' +
            '<div class="ccp-field"><label for="ccp-f-fixed">Fixed CTC (₹ Lakh)</label>' +
            '<input id="ccp-f-fixed" type="number" step="0.1" min="0" max="90" data-draft="fixedCtc" placeholder="e.g. 11.2" value="' + esc(draft.fixedCtc) + '"></div>' +
            '<div class="ccp-field"><label for="ccp-f-total">Total CTC (₹ Lakh)</label>' +
            '<input id="ccp-f-total" type="number" step="0.1" min="0" max="90" data-draft="totalCtc" placeholder="e.g. 13.0" value="' + esc(draft.totalCtc) + '"></div>' +
            '</div>' +
            '<div class="ccp-field"><label>Role &amp; Domain Fit (35% weight)<span>' + draft.roleFit + '/5</span></label>' +
            '<div class="ccp-seg ccp-seg-5">' + [1, 2, 3, 4, 5].map(n =>
                '<button type="button" class="ccp-seg-btn' + (Number(draft.roleFit) === n ? ' is-on' : '') + '" data-draft-btn="roleFit" data-val="' + n + '">' + n + '</button>'
            ).join('') + '</div></div>' +
            '<div class="ccp-field"><label>Brand &amp; Exit Value (20% weight)<span>' + draft.brandScore + '/5</span></label>' +
            '<div class="ccp-seg ccp-seg-5">' + [1, 2, 3, 4, 5].map(n =>
                '<button type="button" class="ccp-seg-btn' + (Number(draft.brandScore) === n ? ' is-on' : '') + '" data-draft-btn="brandScore" data-val="' + n + '">' + n + '</button>'
            ).join('') + '</div></div>' +
            '<div class="ccp-field"><label>Conversion Confidence (20% weight)</label>' +
            '<div class="ccp-seg">' + ['Reach', 'Target', 'Safe'].map(c =>
                '<button type="button" class="ccp-seg-btn' + (draft.confidence === c ? ' is-on' : '') + '" data-draft-btn="confidence" data-val="' + c + '">' + c + '</button>'
            ).join('') + '</div></div>' +
            '<div class="ccp-field"><label>Shortlisting Round</label>' +
            '<div class="ccp-seg" style="grid-template-columns:1fr 1fr">' + ['Round 1', 'Round 2'].map(r =>
                '<button type="button" class="ccp-seg-btn' + (draft.round === r ? ' is-on' : '') + '" data-draft-btn="round" data-val="' + r + '">' + r + '</button>'
            ).join('') + '</div></div>' +
            '<div class="ccp-form-actions">' +
            '<button type="submit" class="ccp-btn-primary" style="flex:1">' + (draft.editId ? 'Save Changes' : '+ Add to Shortlist') + '</button>' +
            (draft.editId ? '<button type="button" class="ccp-btn-ghost" data-action="cancel-edit">Cancel</button>' : '') +
            '</div></form></section>';

        // Score & rank shortlist
        const ranked = state.shortlists.map(it => Object.assign({}, it, { _sc: scoreCompany(it) }))
            .sort((a, b) => b._sc.total - a._sc.total || b.fixedCtc - a.fixedCtc);
        const consented = ranked.filter(x => x.consented);
        const clashes = detectClashes(consented);
        const rec = recommendTop4(state.shortlists, state.companyMap);

        const reachCnt = consented.filter(x => x.confidence === 'Reach').length;
        const targetCnt = consented.filter(x => x.confidence === 'Target').length;
        const safeCnt = consented.filter(x => x.confidence === 'Safe').length;
        const r1Cnt = consented.filter(x => x.round === 'Round 1').length;
        const avgFixed = consented.length
            ? (consented.reduce((s, x) => s + (Number(x.fixedCtc) || 0), 0) / consented.length).toFixed(1)
            : '—';

        const summaryHtml = '<div class="ccp-summary-grid">' +
            '<div class="ccp-stat' + (consented.length === MAX_CONSENTS ? ' is-good' : '') + '"><div class="ccp-stat-lbl">Consents Locked</div><div class="ccp-stat-val">' + consented.length + ' / ' + MAX_CONSENTS + '</div><div class="ccp-stat-sub">Round 1: ' + r1Cnt + ' · Round 2: ' + (consented.length - r1Cnt) + '</div></div>' +
            '<div class="ccp-stat' + (clashes.clashGroups.length ? ' is-danger' : (consented.length ? ' is-good' : '')) + '"><div class="ccp-stat-lbl">Date Clashes</div><div class="ccp-stat-val">' + (clashes.clashGroups.length ? clashes.clashGroups.length + ' Clash' + (clashes.clashGroups.length > 1 ? 'es' : '') : '0 ✓') + '</div><div class="ccp-stat-sub">' + (clashes.clashGroups.length ? 'Overlap flagged below' : 'Clean spread') + '</div></div>' +
            '<div class="ccp-stat"><div class="ccp-stat-lbl">Portfolio Mix</div><div class="ccp-stat-val">' + reachCnt + 'R · ' + targetCnt + 'T · ' + safeCnt + 'S</div><div class="ccp-stat-sub">Ideal: 1 Reach · 2 Target · 1 Safe</div></div>' +
            '<div class="ccp-stat"><div class="ccp-stat-lbl">Avg Fixed CTC</div><div class="ccp-stat-val">' + (avgFixed === '—' ? '—' : '₹' + avgFixed + 'L') + '</div><div class="ccp-stat-sub">Across selected consents</div></div>' +
            '</div>';

        const alerts = [];
        if (clashes.clashGroups.length) {
            const desc = clashes.clashGroups.map(g => g.label + ': ' + g.items.map(x => x.name).join(' vs ')).join(' | ');
            alerts.push('<div class="ccp-alert is-danger"><b>Interview Date Clash Detected (' + esc(desc) + ')</b>Two selected consents fall on the same day. Swap one slot to another day if possible; if you keep both intentionally, report at 9:15 AM sharp and inform coordinators at BOTH interview rooms immediately.</div>');
        }
        if (consented.length >= 3 && safeCnt === 0) {
            alerts.push('<div class="ccp-alert is-warn"><b>No Safe Anchor in Your Selected Consents</b>You currently have ' + reachCnt + ' Reach and ' + targetCnt + ' Target consents with zero Safe backup. Keep at least 1 strong Safe anchor (e.g. a later-day bulk hirer) to avoid walking out 0/4.</div>');
        }
        if (consented.length === MAX_CONSENTS && r1Cnt === MAX_CONSENTS) {
            alerts.push('<div class="ccp-alert is-warn"><b>All 4 Consents Used in Round 1</b>Zero slots will remain if a strong company shortlists you in Round 2 (23–25 Jan). Lock all 4 in Round 1 only if every single one is a clear high-fit choice.</div>');
        }
        if (consented.length === MAX_CONSENTS && !clashes.clashGroups.length && safeCnt >= 1) {
            alerts.push('<div class="ccp-alert is-good"><b>Strong, Balanced 4-Consent Portfolio Ready</b>Zero date clashes and at least one Safe anchor locked in. Download every company JD &amp; CTC PDF from the portal before clicking Submit.</div>');
        }

        const toolbar = '<div class="ccp-toolbar">' +
            '<div class="ccp-toolbar-group">' +
            '<button type="button" class="ccp-btn-primary ccp-btn-sm" data-action="select-top-4"' + (ranked.length ? '' : ' disabled') + '>★ Select Recommended Top 4</button>' +
            '<button type="button" class="ccp-btn-ghost ccp-btn-sm" data-action="copy-plan"' + (consented.length ? '' : ' disabled') + '>Copy Consent Plan</button>' +
            '<button type="button" class="ccp-btn-ghost ccp-btn-sm" data-action="clear-consents"' + (consented.length ? '' : ' disabled') + '>Clear Consents</button>' +
            '</div>' +
            '<div class="ccp-toolbar-group">' +
            '<button type="button" class="ccp-btn-ghost ccp-btn-sm" data-action="load-sample">Load 6-Company Sample</button>' +
            (ranked.length ? '<button type="button" class="ccp-btn-ghost ccp-btn-sm" data-action="clear-all">Reset List</button>' : '') +
            '</div></div>';

        const listHtml = ranked.length
            ? '<div class="ccp-list">' + ranked.map((it, idx) => {
                const sc = it._sc;
                const meta = lookupMeta(it.name);
                const isClash = it.consented && clashes.clashingIds.has(it.id);
                const slotFull = !it.consented && consented.length >= MAX_CONSENTS;
                const confClass = it.confidence === 'Reach' ? 'is-reach' : (it.confidence === 'Safe' ? 'is-safe' : 'is-target');
                const fixedWarn = sc.fixedPct < 75;
                const recBadge = rec.ids.includes(it.id) && ranked.length > MAX_CONSENTS ? '<span class="ccp-pill is-primary">Top-4 Pick</span>' : '';

                return '<article class="ap-card ccp-item' + (it.consented ? ' is-selected' : '') + (isClash ? ' is-clash' : '') + '">' +
                    '<div class="ccp-item-top">' +
                    '<div><div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">' +
                    '<span class="ccp-rank">#' + (idx + 1) + '</span>' +
                    '<h3 class="ccp-item-name">' + esc(it.name) + '</h3>' +
                    '</div>' +
                    '<div class="ccp-item-meta">' +
                    '<span class="ccp-pill ' + (isClash ? 'is-danger' : '') + '">' + esc(it.daySlot) + (it.date ? ' · ' + esc(it.date) : '') + (isClash ? ' · CLASH' : '') + '</span>' +
                    '<span class="ccp-pill ' + confClass + '">' + esc(it.confidence) + '</span>' +
                    '<span class="ccp-pill">' + esc(it.round || 'Round 1') + '</span>' +
                    '<span class="ccp-pill ' + (fixedWarn ? 'is-warn' : 'is-good') + '">₹' + esc(it.fixedCtc) + 'L Fixed / ₹' + esc(it.totalCtc) + 'L Total (' + sc.fixedPct + '%)</span>' +
                    (meta && meta.offCampus === 'Campus-primary' ? '<span class="ccp-pill is-primary">Campus-Primary</span>' : '') +
                    recBadge +
                    '</div></div>' +
                    '<div class="ccp-score-badge"><span class="ccp-score-num">' + sc.total + '</span><span class="ccp-score-lbl">/ 100</span></div>' +
                    '</div>' +
                    '<div class="ccp-bars">' +
                    '<div class="ccp-bar-row"><div class="ccp-bar-top"><span>Role Fit (35%)</span><b>' + sc.fitPts + '/35</b></div><div class="ccp-bar-track"><span style="width:' + Math.round((sc.fitPts / 35) * 100) + '%"></span></div></div>' +
                    '<div class="ccp-bar-row"><div class="ccp-bar-top"><span>Fixed Pay (25%)</span><b>' + sc.payPts + '/25</b></div><div class="ccp-bar-track"><span style="width:' + Math.round((sc.payPts / 25) * 100) + '%"></span></div></div>' +
                    '<div class="ccp-bar-row"><div class="ccp-bar-top"><span>Brand/Exit (20%)</span><b>' + sc.brandPts + '/20</b></div><div class="ccp-bar-track"><span style="width:' + Math.round((sc.brandPts / 20) * 100) + '%"></span></div></div>' +
                    '<div class="ccp-bar-row"><div class="ccp-bar-top"><span>Conv. Odds (20%)</span><b>' + sc.oddsPts + '/20</b></div><div class="ccp-bar-track"><span style="width:' + Math.round((sc.oddsPts / 20) * 100) + '%"></span></div></div>' +
                    '</div>' +
                    (fixedWarn ? '<div class="ccp-watch"><b>Low Fixed Share (' + sc.fixedPct + '%):</b> More than 25% of this CTC is variable/bonus/ESOP. Check exact monthly in-hand in the portal CTC table before locking.</div>' : '') +
                    (meta && meta.jdWatch ? '<div class="ccp-watch"><b>Campus Watchout:</b> ' + esc(meta.jdWatch) + '</div>' : '') +
                    '<div class="ccp-item-actions">' +
                    '<button type="button" class="ccp-consent-btn' + (it.consented ? ' is-on' : '') + '" data-toggle-consent="' + esc(it.id) + '"' + (slotFull ? ' disabled title="Unselect one of your 4 consents first"' : '') + '>' +
                    (it.consented ? '✓ Consent Selected' : (slotFull ? '4/4 Consents Full' : 'Select Consent')) + '</button>' +
                    '<button type="button" class="ccp-btn-ghost ccp-btn-sm" data-audit-jd="' + esc(it.name) + '">Audit JD</button>' +
                    '<div class="ccp-item-edit-grp">' +
                    '<button type="button" class="ccp-btn-ghost ccp-btn-sm" data-edit-co="' + esc(it.id) + '">Edit</button>' +
                    '<button type="button" class="ccp-btn-ghost ccp-btn-sm" data-del-co="' + esc(it.id) + '" aria-label="Remove ' + esc(it.name) + '">Remove</button>' +
                    '</div></div></article>';
            }).join('') + '</div>'
            : '<div class="ap-card ccp-empty">' +
              '<p style="margin:0 0 10px"><b>No shortlists added yet.</b> Add every company that shortlisted you on the ICAI portal to see weighted rankings, clash flags, and your optimal 4-consent mix.</p>' +
              '<button type="button" class="ccp-btn-primary ccp-btn-sm" data-action="load-sample">Load 6-Company Sample Scenario</button>' +
              '</div>';

        const floorsCard = '<details class="ap-card ccp-floors">' +
            '<summary>Quick Reference: 66th Bigger-Centre Day-Slot Pay Floors (₹ Lakh)</summary>' +
            '<div class="ccp-table-wrap"><table class="ccp-tbl"><thead><tr><th>Day Slot</th><th>Standard Floor</th><th>Bulk Floor (15+ hires)</th><th>Typical Recruiters</th></tr></thead><tbody>' +
            (data.dayFloors || []).map(f => '<tr><td><b>' + esc(f.slot) + '</b></td><td>₹' + esc(f.standardFloor) + 'L</td><td>₹' + esc(f.bulkFloor) + 'L</td><td>' + esc(f.typical) + '</td></tr>').join('') +
            '</tbody></table></div></details>';

        const rulesBanner = '<section class="ap-card ccp-rules" aria-label="ICAI consent and penalty rules">' +
            '<div class="ccp-rules-head">' +
            '<h2 class="ccp-rules-title">ICAI Consent-Lock &amp; Back-Out Rules (Read Before Clicking Submit)</h2>' +
            '<button type="button" class="ccp-rules-toggle" data-action="toggle-rules">' + (state.rulesCollapsed ? 'Show rules' : 'Hide') + '</button>' +
            '</div>' +
            (state.rulesCollapsed ? '' : '<ul class="ccp-rules-list">' + (data.icaiRules || []).map(r => '<li>' + esc(r) + '</li>').join('') + '</ul>') +
            '</section>';

        return rulesBanner +
            '<div class="ccp-opt-grid">' +
            '<div>' + formCard + '</div>' +
            '<div>' + summaryHtml + alerts.join('') + toolbar + listHtml + floorsCard + '</div>' +
            '</div>';
    }

    function renderJdTab() {
        const data = state.data;
        const evalRes = evaluateJdFlags(data.jdRedFlags, Array.from(state.jdFlags));

        const head = '<div class="ccp-jd-head">' +
            '<div class="ccp-field" style="flex:1;margin:0"><label for="ccp-jd-co">Company Being Audited (optional — used in your PPT script)</label>' +
            '<input id="ccp-jd-co" type="text" data-jd-company placeholder="e.g. Hindalco / ICICI Bank / Infosys" value="' + esc(state.jdCompany) + '"></div>' +
            '<button type="button" class="ccp-btn-ghost" data-action="reset-jd">Clear All Ticks</button>' +
            '</div>';

        const pptQuestionsHtml = evalRes.questions.length
            ? '<div class="ccp-ppt-box">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
              '<b data-ppt-heading>Questions to Ask in ' + esc(state.jdCompany ? state.jdCompany + ' ' : '') + 'Pre-Placement Talk (' + evalRes.questions.length + ')</b>' +
              '<button type="button" class="ccp-btn-primary ccp-btn-sm" data-action="copy-ppt-qs">Copy PPT Questions</button>' +
              '</div><ol>' + evalRes.questions.map(q => '<li>' + esc(q.question) + '</li>').join('') + '</ol></div>'
            : '<p style="margin:6px 0 0;font-size:13px;color:var(--ap-muted)">Tick any red flag below that appears in the portal JD or CTC breakdown to build your tailored PPT question list automatically.</p>';

        const verdictCard = '<section class="ap-card ccp-verdict is-' + evalRes.level + '">' +
            '<div class="ccp-verdict-top">' +
            '<h2 class="ccp-verdict-tag">' + esc(evalRes.label) + '</h2>' +
            '<span class="ccp-pill ' + (evalRes.level === 'red' || evalRes.level === 'high' ? 'is-danger' : (evalRes.level === 'watch' ? 'is-warn' : 'is-good')) + '">' + evalRes.count + ' / ' + data.jdRedFlags.length + ' flags · ' + evalRes.points + ' risk pts</span>' +
            '</div>' +
            '<div class="ccp-meter"><span style="width:' + Math.max(4, evalRes.pct) + '%;background:' + evalRes.barColor + '"></span></div>' +
            '<p style="margin:0;font-size:13.5px;color:var(--ap-ink)">' + esc(evalRes.advice) + '</p>' +
            pptQuestionsHtml +
            '</section>';

        const flagsHtml = '<div class="ccp-flag-grid">' + (data.jdRedFlags || []).map(f => {
            const on = state.jdFlags.has(f.id);
            return '<article class="ap-card ccp-flag-card' + (on ? ' is-on' : '') + '" data-toggle-flag="' + esc(f.id) + '" role="checkbox" aria-checked="' + on + '" tabindex="0">' +
                '<div class="ccp-flag-top">' +
                '<span class="ccp-flag-check" aria-hidden="true">' + (on ? '✓' : '') + '</span>' +
                '<div><div style="display:flex;gap:6px;align-items:center;margin-bottom:3px">' +
                '<span class="ccp-pill ' + (f.severity === 'high' ? 'is-danger' : 'is-warn') + '">' + (f.severity === 'high' ? 'High Risk' : 'Watch Item') + '</span>' +
                '</div><h3 class="ccp-flag-title">' + esc(f.title) + '</h3>' +
                '<p class="ccp-flag-why">' + esc(f.why) + '</p></div></div>' +
                (on ? '<div class="ccp-flag-q"><b>Ask at PPT:</b> ' + esc(f.pptQuestion) + '</div>' : '') +
                '</article>';
        }).join('') + '</div>';

        return head + verdictCard + flagsHtml;
    }

    function renderChecklistTab() {
        const data = state.data;
        const sections = data.checklistSections || [];
        let totalItems = 0;
        sections.forEach(s => { totalItems += s.items.length; });
        const doneCount = state.checklistDone.size;
        const pct = totalItems ? Math.round((doneCount / totalItems) * 100) : 0;

        const progressHtml = '<div class="ap-progress' + (pct === 100 ? ' is-complete' : '') + '">' +
            '<div class="ap-progress-text">' +
            '<span class="ap-progress-count">' + doneCount + ' of ' + totalItems + ' campus checks done</span>' +
            '<span class="ap-progress-pct">' + pct + '% · <button type="button" class="ccp-rules-toggle" data-action="reset-checklist">Reset</button></span>' +
            '</div><div class="ap-progress-bar"><span style="width:' + pct + '%"></span></div></div>';

        const secHtml = sections.map(s => {
            const secDone = s.items.filter(i => state.checklistDone.has(i.id)).length;
            return '<section class="ap-cl-section">' +
                '<h2 class="ap-cl-section-title"><span>' + esc(s.title) + '</span><span class="ap-cl-count">' + secDone + '/' + s.items.length + '</span></h2>' +
                '<p class="ccp-card-sub" style="margin:-4px 0 8px">' + esc(s.subtitle) + '</p>' +
                '<ul class="ap-cl-list">' + s.items.map(it => {
                    const checked = state.checklistDone.has(it.id);
                    return '<li class="ap-cl-item' + (checked ? ' is-done' : '') + '">' +
                        '<label class="ap-cl-check">' +
                        '<input type="checkbox" data-check-item="' + esc(it.id) + '"' + (checked ? ' checked' : '') + '>' +
                        '<span class="ap-cl-box" aria-hidden="true"></span>' +
                        '<span class="ap-cl-text">' + esc(it.text) + '</span>' +
                        '</label>' +
                        '<p class="ap-cl-why" style="margin-left:36px">' + esc(it.why) + '</p>' +
                        '</li>';
                }).join('') + '</ul></section>';
        }).join('');

        const filteredCentres = (data.centres || []).filter(c => c.tier === state.centreFilter);
        const centresCard = '<section class="ap-card ccp-centre-card">' +
            '<h2 class="ccp-card-h">Active 66th Campus Centres Quick-Peek</h2>' +
            '<p class="ccp-card-sub">Compare recruiter depth and dates before locking your 1 Bigger Centre and 1 Smaller Centre (last date to change Smaller Centre: 11 Feb 2027 via cajob@icai.in).</p>' +
            '<div class="ccp-centre-toggle">' +
            '<button type="button" class="ccp-btn-ghost ccp-btn-sm' + (state.centreFilter === 'Bigger' ? ' ccp-btn-primary' : '') + '" data-centre-tier="Bigger" style="' + (state.centreFilter === 'Bigger' ? 'background:var(--ap-accent);color:#fff;border-color:var(--ap-accent)' : '') + '">9 Bigger Centres (1–10 Feb)</button>' +
            '<button type="button" class="ccp-btn-ghost ccp-btn-sm' + (state.centreFilter === 'Smaller' ? ' ccp-btn-primary' : '') + '" data-centre-tier="Smaller" style="' + (state.centreFilter === 'Smaller' ? 'background:var(--ap-accent);color:#fff;border-color:var(--ap-accent)' : '') + '">11 Smaller Centres (23–27 Feb)</button>' +
            '</div>' +
            '<div class="ccp-table-wrap"><table class="ccp-tbl"><thead><tr><th>Centre</th><th>66th Dates</th><th>Companies (Last 6 Rounds)</th><th>Stated CTC Band</th><th>Frequent Recruiters</th></tr></thead><tbody>' +
            filteredCentres.map(c => '<tr><td><b>' + esc(c.city) + '</b></td><td style="white-space:nowrap">' + esc(c.dates) + '</td><td>' + esc(c.roundsLast6Companies) + '</td><td style="white-space:nowrap">' + esc(c.ctcBand) + '</td><td>' + esc(c.topRecruiters) + '</td></tr>').join('') +
            '</tbody></table></div></section>';

        return progressHtml + secHtml + centresCard;
    }

    function renderRecoveryTab() {
        const data = state.data;
        const diags = data.recoveryDiagnostics || [];
        const activeDiag = diags.find(d => d.id === state.diagnostic) || diags[0];
        const sprint = data.recoverySprint || [];
        const doneCount = state.sprintDone.size;
        const pct = sprint.length ? Math.round((doneCount / sprint.length) * 100) : 0;

        const progressHtml = '<div class="ap-progress' + (pct === 100 ? ' is-complete' : '') + '">' +
            '<div class="ap-progress-text">' +
            '<span class="ap-progress-count">' + doneCount + ' of ' + sprint.length + ' recovery sprint days done</span>' +
            '<span class="ap-progress-pct">' + pct + '% · <button type="button" class="ccp-rules-toggle" data-action="reset-sprint">Reset</button></span>' +
            '</div><div class="ap-progress-bar"><span style="width:' + pct + '%"></span></div></div>';

        const diagPicker = '<section class="ap-card" style="margin-bottom:14px">' +
            '<h2 class="ccp-card-h">Step 0: Diagnose Your Bottleneck First</h2>' +
            '<p class="ccp-card-sub">Tap what actually happened at campus so your 14-day sprint fixes the real leak.</p>' +
            '<div class="ccp-diag-grid">' + diags.map(d =>
                '<button type="button" class="ccp-diag-btn' + (d.id === activeDiag.id ? ' is-on' : '') + '" data-diag="' + esc(d.id) + '">' +
                '<strong>' + esc(d.label) + '</strong><span>' + esc(d.headline) + '</span></button>'
            ).join('') + '</div>' +
            '<div class="ccp-alert is-good" style="margin:0"><b>Focus for the Next 14 Days: ' + esc(activeDiag.headline) + '</b>' + esc(activeDiag.advice) + '</div>' +
            '</section>';

        const quotaStrip = '<div class="ccp-quota-strip">' +
            '<div class="ccp-quota"><b>10 / day</b><span>Targeted off-campus apps</span></div>' +
            '<div class="ccp-quota"><b>15 / day</b><span>Personalised LinkedIn notes</span></div>' +
            '<div class="ccp-quota"><b>5 / week</b><span>Warm peer / senior referrals</span></div>' +
            '<div class="ccp-quota"><b>4-Day Rule</b><span>Same-thread email follow-up</span></div>' +
            '</div>';

        const phases = ['Reset & Re-Position', 'Outreach & Referral Surge', 'Mocks & Closing Offer #1'];
        const phasesHtml = phases.map(ph => {
            const days = sprint.filter(s => s.phase === ph);
            const phDone = days.filter(s => state.sprintDone.has(s.day)).length;
            return '<h2 class="ccp-phase-h"><span>' + esc(ph) + '</span><span class="ap-cl-count">' + phDone + '/' + days.length + ' days</span></h2>' +
                '<div class="ccp-sprint-list">' + days.map(s => {
                    const done = state.sprintDone.has(s.day);
                    return '<article class="ap-card ccp-sprint-item' + (done ? ' is-done' : '') + '" data-toggle-day="' + s.day + '" role="checkbox" aria-checked="' + done + '" tabindex="0">' +
                        '<span class="ccp-day-badge">' + (done ? '✓ ' : '') + 'Day ' + s.day + '</span>' +
                        '<div><h3 class="ccp-sprint-title">' + esc(s.title) + '</h3>' +
                        '<p class="ccp-sprint-action">' + esc(s.action) + '</p></div></article>';
                }).join('') + '</div>';
        }).join('');

        return progressHtml + diagPicker + quotaStrip + phasesHtml;
    }

    function draw() {
        const app = root.document.getElementById('ccp-app');
        if (!app || !state) return;
        const data = state.data;

        const consentedCount = state.shortlists.filter(x => x.consented).length;
        const totalChecks = (data.checklistSections || []).reduce((s, sec) => s + sec.items.length, 0);

        const tabs = [
            { id: 'optimiser', label: '1. 4-Consent Optimiser', cnt: consentedCount + '/4' },
            { id: 'jd-decoder', label: '2. JD Red-Flag Decoder', cnt: state.jdFlags.size + ' flags' },
            { id: 'checklist', label: '3. Form, Centre & PPT Checklist', cnt: state.checklistDone.size + '/' + totalChecks },
            { id: 'recovery', label: '4. 14-Day Recovery Sprint', cnt: state.sprintDone.size + '/14' }
        ];

        const tabsHtml = '<nav class="ccp-tabs" role="tablist" aria-label="Campus planner sections">' +
            tabs.map(t => '<button type="button" role="tab" aria-selected="' + (state.tab === t.id) + '" class="ccp-tab' + (state.tab === t.id ? ' is-on' : '') + '" data-tab="' + t.id + '">' +
                esc(t.label) + ' <span class="ccp-tab-cnt">' + esc(t.cnt) + '</span></button>').join('') +
            '</nav>';

        let bodyHtml = '';
        if (state.tab === 'optimiser') bodyHtml = renderOptimiserTab();
        else if (state.tab === 'jd-decoder') bodyHtml = renderJdTab();
        else if (state.tab === 'checklist') bodyHtml = renderChecklistTab();
        else bodyHtml = renderRecoveryTab();

        app.innerHTML =
            '<section class="ap-hero ccp-hero">' +
            '<div><p class="ccp-day">Day 7 · ICAI Campus Placement</p>' +
            '<h1 class="ap-title">Campus <span class="ap-mark">Consent &amp; JD Planner</span></h1>' +
            '<p class="ap-lede">Rank shortlists with real recruiter pay data, catch same-day interview clashes, decode JD traps before PPTs, and bounce back fast if campus skips you.</p></div>' +
            '<span class="ccp-round-pill">' + esc(data.roundLabel) + '</span>' +
            '</section>' +
            tabsHtml +
            bodyHtml;
    }

    // ---------------- Event Handlers ----------------

    function onInput(ev) {
        if (!state) return;
        const t = ev.target;
        if (!t) return;

        if (t.hasAttribute('data-draft')) {
            const key = t.getAttribute('data-draft');
            state.draft[key] = t.value;
            if (key === 'name') {
                state.acOpen = Boolean(t.value.trim());
                draw();
                const inp = root.document.getElementById('ccp-f-name');
                if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
            }
            return;
        }
        if (t.hasAttribute('data-jd-company')) {
            state.jdCompany = t.value;
            persist();
            const h = root.document.querySelector('[data-ppt-heading]');
            if (h) {
                const cnt = state.jdFlags.size;
                h.textContent = 'Questions to Ask in ' + (state.jdCompany ? state.jdCompany + ' ' : '') + 'Pre-Placement Talk (' + cnt + ')';
            }
            return;
        }
    }

    function onChange(ev) {
        if (!state) return;
        const t = ev.target;
        if (!t) return;

        if (t.hasAttribute('data-draft')) {
            state.draft[t.getAttribute('data-draft')] = t.value;
            return;
        }
        if (t.hasAttribute('data-check-item')) {
            const id = t.getAttribute('data-check-item');
            if (t.checked) state.checklistDone.add(id);
            else state.checklistDone.delete(id);
            persist();
            draw();
        }
    }

    function onSubmit(ev) {
        if (!state) return;
        if (ev.target && ev.target.id === 'ccp-add-form') {
            ev.preventDefault();
            const d = state.draft;
            const name = String(d.name || '').trim();
            if (!name) {
                showToast('Enter a company name first.');
                const inp = root.document.getElementById('ccp-f-name');
                if (inp) inp.focus();
                return;
            }
            const fixed = parseFloat(d.fixedCtc);
            const total = parseFloat(d.totalCtc);
            const cleanFixed = isNaN(fixed) ? (isNaN(total) ? 10 : Math.round(total * 0.85 * 10) / 10) : fixed;
            const cleanTotal = isNaN(total) ? cleanFixed : Math.max(cleanFixed, total);

            if (d.editId) {
                state.shortlists = state.shortlists.map(it => it.id === d.editId ? Object.assign({}, it, {
                    name,
                    daySlot: d.daySlot || 'Day 1',
                    date: d.date || '',
                    fixedCtc: cleanFixed,
                    totalCtc: cleanTotal,
                    roleFit: Number(d.roleFit) || 3,
                    brandScore: Number(d.brandScore) || 3,
                    confidence: d.confidence || 'Target',
                    round: d.round || 'Round 1'
                }) : it);
                showToast('Updated ' + name + '.');
            } else {
                state.shortlists.push({
                    id: uid(),
                    name,
                    daySlot: d.daySlot || 'Day 1',
                    date: d.date || '',
                    fixedCtc: cleanFixed,
                    totalCtc: cleanTotal,
                    roleFit: Number(d.roleFit) || 3,
                    brandScore: Number(d.brandScore) || 3,
                    confidence: d.confidence || 'Target',
                    round: d.round || 'Round 1',
                    consented: false
                });
                showToast('Added ' + name + ' to your shortlist.');
            }
            state.draft = blankDraft();
            state.acOpen = false;
            persist();
            draw();
        }
    }

    function onClick(ev) {
        if (!state) return;
        const el = ev.target.closest ? ev.target.closest('[data-tab],[data-pick-company],[data-draft-btn],[data-toggle-consent],[data-edit-co],[data-del-co],[data-audit-jd],[data-toggle-flag],[data-centre-tier],[data-diag],[data-toggle-day],[data-action]') : null;

        if (!el) {
            if (state.acOpen && (!ev.target || !ev.target.closest('.ccp-ac-wrap'))) {
                state.acOpen = false;
                draw();
            }
            return;
        }

        if (el.hasAttribute('data-tab')) {
            state.tab = el.getAttribute('data-tab');
            state.acOpen = false;
            persist();
            draw();
            return;
        }
        if (el.hasAttribute('data-pick-company')) {
            const cname = el.getAttribute('data-pick-company');
            const m = lookupMeta(cname);
            state.draft.name = cname;
            if (m) {
                state.draft.totalCtc = m.totalCtc;
                state.draft.fixedCtc = m.fixedCtc;
                state.draft.daySlot = m.defaultDay;
                state.draft.brandScore = m.brandScore;
                state.draft.confidence = m.totalCtc >= 18 ? 'Reach' : (m.totalCtc <= 11.5 ? 'Safe' : 'Target');
            }
            state.acOpen = false;
            draw();
            return;
        }
        if (el.hasAttribute('data-draft-btn')) {
            const k = el.getAttribute('data-draft-btn');
            const v = el.getAttribute('data-val');
            state.draft[k] = (k === 'roleFit' || k === 'brandScore') ? Number(v) : v;
            draw();
            return;
        }
        if (el.hasAttribute('data-toggle-consent')) {
            const id = el.getAttribute('data-toggle-consent');
            const curCount = state.shortlists.filter(x => x.consented).length;
            state.shortlists = state.shortlists.map(it => {
                if (it.id !== id) return it;
                if (!it.consented && curCount >= MAX_CONSENTS) return it;
                return Object.assign({}, it, { consented: !it.consented });
            });
            persist();
            draw();
            return;
        }
        if (el.hasAttribute('data-edit-co')) {
            const id = el.getAttribute('data-edit-co');
            const found = state.shortlists.find(x => x.id === id);
            if (found) {
                state.draft = {
                    editId: found.id,
                    name: found.name,
                    daySlot: found.daySlot,
                    date: found.date || '',
                    fixedCtc: found.fixedCtc,
                    totalCtc: found.totalCtc,
                    roleFit: found.roleFit,
                    brandScore: found.brandScore,
                    confidence: found.confidence,
                    round: found.round || 'Round 1'
                };
                state.acOpen = false;
                draw();
                const inp = root.document.getElementById('ccp-f-name');
                if (inp) inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            return;
        }
        if (el.hasAttribute('data-del-co')) {
            const id = el.getAttribute('data-del-co');
            state.shortlists = state.shortlists.filter(x => x.id !== id);
            if (state.draft.editId === id) state.draft = blankDraft();
            persist();
            draw();
            return;
        }
        if (el.hasAttribute('data-audit-jd')) {
            state.jdCompany = el.getAttribute('data-audit-jd');
            state.tab = 'jd-decoder';
            persist();
            draw();
            return;
        }
        if (el.hasAttribute('data-toggle-flag')) {
            const fid = el.getAttribute('data-toggle-flag');
            if (state.jdFlags.has(fid)) state.jdFlags.delete(fid);
            else state.jdFlags.add(fid);
            persist();
            draw();
            return;
        }
        if (el.hasAttribute('data-centre-tier')) {
            state.centreFilter = el.getAttribute('data-centre-tier');
            persist();
            draw();
            return;
        }
        if (el.hasAttribute('data-diag')) {
            state.diagnostic = el.getAttribute('data-diag');
            persist();
            draw();
            return;
        }
        if (el.hasAttribute('data-toggle-day')) {
            const day = Number(el.getAttribute('data-toggle-day'));
            if (state.sprintDone.has(day)) state.sprintDone.delete(day);
            else state.sprintDone.add(day);
            persist();
            draw();
            return;
        }

        const action = el.getAttribute('data-action');
        if (action === 'toggle-rules') {
            state.rulesCollapsed = !state.rulesCollapsed;
            persist();
            draw();
        } else if (action === 'cancel-edit') {
            state.draft = blankDraft();
            draw();
        } else if (action === 'select-top-4') {
            const rec = recommendTop4(state.shortlists, state.companyMap);
            const recSet = new Set(rec.ids);
            state.shortlists = state.shortlists.map(it => Object.assign({}, it, { consented: recSet.has(it.id) }));
            persist();
            draw();
            showToast(rec.summary);
        } else if (action === 'clear-consents') {
            state.shortlists = state.shortlists.map(it => Object.assign({}, it, { consented: false }));
            persist();
            draw();
        } else if (action === 'clear-all') {
            state.shortlists = [];
            state.draft = blankDraft();
            persist();
            draw();
            showToast('Shortlist cleared.');
        } else if (action === 'load-sample') {
            state.shortlists = (state.data.sampleShortlists || []).map(s => Object.assign({ id: uid() }, s));
            const rec = recommendTop4(state.shortlists, state.companyMap);
            const recSet = new Set(rec.ids);
            state.shortlists = state.shortlists.map(it => Object.assign({}, it, { consented: recSet.has(it.id) }));
            persist();
            draw();
            showToast('Loaded 6 sample shortlists & auto-picked balanced Top 4!');
        } else if (action === 'copy-plan') {
            const picked = state.shortlists.filter(x => x.consented)
                .map(x => Object.assign({}, x, { _sc: scoreCompany(x) }))
                .sort((a, b) => b._sc.total - a._sc.total);
            const lines = ['My ICAI Campus 4-Consent Plan:'].concat(
                picked.map((x, i) => (i + 1) + '. ' + x.name + ' | ' + x.daySlot + (x.date ? ' (' + x.date + ')' : '') + ' | ₹' + x.fixedCtc + 'L Fixed / ₹' + x.totalCtc + 'L Total | ' + x.confidence + ' | Score ' + x._sc.total + '/100')
            );
            copyText(lines.join('\n')).then(() => showToast('Copied 4-Consent Plan to clipboard ✓')).catch(() => showToast('Could not copy automatically.'));
        } else if (action === 'reset-jd') {
            state.jdFlags.clear();
            state.jdCompany = '';
            persist();
            draw();
        } else if (action === 'copy-ppt-qs') {
            const evalRes = evaluateJdFlags(state.data.jdRedFlags, Array.from(state.jdFlags));
            const title = 'Pre-Placement Talk Questions' + (state.jdCompany ? ' — ' + state.jdCompany : '') + ':';
            const txt = [title].concat(evalRes.questions.map((q, i) => (i + 1) + '. ' + q.question)).join('\n');
            copyText(txt).then(() => showToast('Copied ' + evalRes.questions.length + ' PPT questions ✓')).catch(() => showToast('Could not copy automatically.'));
        } else if (action === 'reset-checklist') {
            state.checklistDone.clear();
            persist();
            draw();
        } else if (action === 'reset-sprint') {
            state.sprintDone.clear();
            persist();
            draw();
        }
    }

    function onKeyDown(ev) {
        if (!state) return;
        if ((ev.key === 'Enter' || ev.key === ' ') && ev.target && ev.target.closest) {
            const t = ev.target.closest('[data-toggle-flag],[data-toggle-day]');
            if (t) {
                ev.preventDefault();
                t.click();
            }
        }
    }

    async function start() {
        const app = root.document.getElementById('ccp-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        let data = null;
        try {
            const res = await root.fetch(DATA_URL, { cache: 'no-cache' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            data = await res.json();
        } catch (_) {
            if (app) app.innerHTML = '<p class="ccp-none">Could not load the Campus Consent Planner. Refresh and try again.</p>';
            return;
        }
        await allowed;
        const store = openStore();
        const saved = store.get();
        const companyMap = {};
        (data.companies || []).forEach(c => {
            companyMap[String(c.name || '').trim().toLowerCase()] = c;
        });

        state = {
            data,
            store,
            companyMap,
            tab: saved.tab || 'optimiser',
            rulesCollapsed: Boolean(saved.rulesCollapsed),
            shortlists: Array.isArray(saved.shortlists) ? saved.shortlists : [],
            draft: blankDraft(),
            acOpen: false,
            jdCompany: saved.jdCompany || '',
            jdFlags: new Set(saved.jdFlags || []),
            checklistDone: new Set(saved.checklistDone || []),
            centreFilter: saved.centreFilter || 'Bigger',
            diagnostic: saved.diagnostic || 'diag-shortlist',
            sprintDone: new Set(saved.sprintDone || [])
        };

        root.document.addEventListener('input', onInput);
        root.document.addEventListener('change', onChange);
        root.document.addEventListener('submit', onSubmit);
        root.document.addEventListener('click', onClick);
        root.document.addEventListener('keydown', onKeyDown);
        draw();
    }

    return {
        DATA_URL, TOOL_ID, MAX_CONSENTS,
        scoreCompany, detectClashes, recommendTop4, evaluateJdFlags, searchRecruiters, start
    };
});
