/**
 * MSC CA Fresher Program: 5.8 Mock GD Rounds
 * Tool id: 'mock-gd'
 * Self-run & Peer-Group Mock GD Room: 40 curated topics across 4 categories with
 * hidden 3-minute prep sheets, multi-stage Live GD Timer (2m prep -> 10m discussion
 * with 2-min-left visual pulse & soft chime -> 3m conclusion) with custom durations,
 * 6-parameter Assessor Scorecard with saved history, and 45-min Peer Run-Sheet.
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherMockGD = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/mock-gd-rounds/topics.json';
    const REL_DATA_URL = './topics.json';
    const TOOL_ID = 'mock-gd';
    const FALLBACK_KEY = 'msc.fresher.mock-gd.fallback';

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    function fmtTime(sec) {
        const s = Math.max(0, Math.floor(sec));
        return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }

    function fmtDate(ts) {
        try {
            return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        } catch (_) {
            return '';
        }
    }

    function createStore() {
        const defaults = { debriefs: [], practisedIds: [] };
        try {
            if (root.MSCArticleshipProgress && typeof root.MSCArticleshipProgress.open === 'function') {
                return root.MSCArticleshipProgress.open(TOOL_ID, { defaults });
            }
        } catch (_) { /* fallback */ }
        const mem = { data: JSON.parse(JSON.stringify(defaults)) };
        try {
            const raw = root.localStorage && root.localStorage.getItem(FALLBACK_KEY);
            if (raw) mem.data = Object.assign(JSON.parse(JSON.stringify(defaults)), JSON.parse(raw));
        } catch (_) { /* ignore */ }
        return {
            get: () => JSON.parse(JSON.stringify(mem.data)),
            update(fn) {
                const next = fn(JSON.parse(JSON.stringify(mem.data))) || mem.data;
                mem.data = next;
                try { if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(mem.data)); } catch (_) { /* ignore */ }
                return next;
            }
        };
    }

    let state = {
        data: null,
        store: null,
        tab: 'room',          // 'room' | 'topics' | 'runsheet'
        topicId: 'gd-01',
        prepRevealed: false,
        scratchNotes: '',
        // Filter state on Topics tab
        catFilter: 'all',
        searchQuery: '',
        onlyUnpractised: false,
        // Multi-stage GD timer: 0 = Prep, 1 = Discussion, 2 = Conclusion
        durationsMin: [2, 10, 3],
        stageIdx: 0,
        remainingSec: 120,
        running: false,
        soundOn: true,
        chimeTriggered: false,
        showCustomDur: false,
        timerHandle: null,
        // Scorecard draft
        candidateName: '',
        ratings: { content: 0, listening: 0, entry: 0, structure: 0, delivery: 0, summary: 0 },
        strengthNote: '',
        fixNote: '',
        copiedMsg: '',
        inviteCopied: false
    };

    const STAGE_NAMES = ['Silent Prep', 'Live Discussion', 'Conclusion'];

    function playChime(kind) {
        if (!state.soundOn) return;
        try {
            const Ctx = root.AudioContext || root.webkitAudioContext;
            if (!Ctx) return;
            const ctx = new Ctx();
            const notes = kind === 'warn' ? [587, 784] : kind === 'finish' ? [523, 659, 784] : [660];
            notes.forEach((freq, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.value = freq;
                gain.gain.value = 0.08;
                osc.connect(gain);
                gain.connect(ctx.destination);
                const t0 = ctx.currentTime + i * 0.16;
                osc.start(t0);
                osc.stop(t0 + 0.15);
            });
            setTimeout(() => { try { ctx.close(); } catch (_) { /* ignore */ } }, 900);
        } catch (_) { /* ignore */ }
    }

    function stopTimer() {
        if (state.timerHandle) {
            clearInterval(state.timerHandle);
            state.timerHandle = null;
        }
        state.running = false;
    }

    function updateClockDom() {
        const el = root.document.getElementById('gd-clock-val');
        if (el) el.textContent = fmtTime(state.remainingSec);
    }

    function startTimer() {
        stopTimer();
        state.running = true;
        state.timerHandle = setInterval(() => {
            if (!state.running) return;
            state.remainingSec = Math.max(0, state.remainingSec - 1);
            updateClockDom();

            // Trigger gentle 2-minute-left visual + chime cue during Discussion (stage 1)
            if (state.stageIdx === 1 && state.durationsMin[1] > 2 && state.remainingSec === 120 && !state.chimeTriggered) {
                state.chimeTriggered = true;
                playChime('warn');
                render();
            }

            if (state.remainingSec <= 0) {
                if (state.stageIdx < 2) {
                    state.stageIdx += 1;
                    state.remainingSec = Math.max(1, state.durationsMin[state.stageIdx]) * 60;
                    state.chimeTriggered = false;
                    playChime('next');
                    render();
                } else {
                    stopTimer();
                    playChime('finish');
                    render();
                }
            }
        }, 1000);
    }

    function setStage(idx) {
        stopTimer();
        state.stageIdx = idx;
        state.remainingSec = Math.max(1, state.durationsMin[idx]) * 60;
        state.chimeTriggered = false;
    }

    function selectTopic(id, hidePrep) {
        state.topicId = id;
        state.prepRevealed = !hidePrep;
        state.scratchNotes = '';
        state.copiedMsg = '';
        setStage(0);
    }

    function drawBlindTopic(catFilter) {
        const saved = state.store ? state.store.get() : { practisedIds: [] };
        const done = new Set(saved.practisedIds || []);
        let pool = state.data.topics.filter(t => (!catFilter || catFilter === 'all') ? true : t.category === catFilter);
        const fresh = pool.filter(t => !done.has(t.id) && t.id !== state.topicId);
        const pickFrom = fresh.length ? fresh : pool.filter(t => t.id !== state.topicId);
        const chosen = pickFrom.length ? pickFrom[Math.floor(Math.random() * pickFrom.length)] : pool[0];
        if (chosen) {
            selectTopic(chosen.id, true);
            state.tab = 'room';
            render();
        }
    }

    function activeTopic() {
        return state.data.topics.find(t => t.id === state.topicId) || state.data.topics[0];
    }

    function catName(catId) {
        const c = state.data.categories.find(x => x.id === catId);
        return c ? c.name : catId;
    }

    function copyText(text, onOk) {
        try {
            if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
                root.navigator.clipboard.writeText(text).then(onOk).catch(onOk);
                return;
            }
        } catch (_) { /* fallback below */ }
        onOk();
    }

    function renderRoomTab() {
        const topic = activeTopic();
        const saved = state.store ? state.store.get() : { practisedIds: [] };
        const isPractised = (saved.practisedIds || []).includes(topic.id);
        const isTwoMinAlert = state.stageIdx === 1 && state.durationsMin[1] > 2 && state.remainingSec <= 120 && state.remainingSec > 0;

        const stepperHtml = STAGE_NAMES.map((name, i) => {
            const cls = ['gd-step'];
            if (i === state.stageIdx) cls.push('is-active');
            else if (i < state.stageIdx) cls.push('is-done');
            return '<button type="button" class="' + cls.join(' ') + '" data-set-stage="' + i + '">' +
                '<b>' + (i + 1) + '. ' + esc(name) + '</b><span>' + state.durationsMin[i] + ' min</span></button>';
        }).join('');

        const customDurHtml = state.showCustomDur
            ? '<div class="gd-dur-box"><div class="gd-presets">' +
              '<button type="button" class="gd-preset-btn" data-preset-dur="2,10,3">Standard Campus (2/10/3)</button>' +
              '<button type="button" class="gd-preset-btn" data-preset-dur="2,8,2">Short Round (2/8/2)</button>' +
              '<button type="button" class="gd-preset-btn" data-preset-dur="5,15,3">Case GD (5/15/3)</button>' +
              '<button type="button" class="gd-preset-btn" data-preset-dur="1,3,1">Solo Pitch (1/3/1)</button>' +
              '</div><div class="gd-dur-inputs">' +
              STAGE_NAMES.map((n, i) => '<div class="gd-dur-cell"><label for="gd-dur-' + i + '">' + esc(n) + ' (min)</label>' +
                  '<input id="gd-dur-' + i + '" type="number" min="1" max="30" value="' + state.durationsMin[i] + '" data-dur-idx="' + i + '"></div>').join('') +
              '</div></div>'
            : '';

        const timerCard = '<section class="gd-timer-card ' + (isTwoMinAlert ? 'is-chime' : '') + '">' +
            '<div class="gd-stepper">' + stepperHtml + '</div>' +
            '<div class="gd-clock-row"><div>' +
            '<div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#FDE68A;font-weight:700;margin-bottom:4px">Phase ' + (state.stageIdx + 1) + ' · ' + esc(STAGE_NAMES[state.stageIdx]) + '</div>' +
            '<div id="gd-clock-val" class="gd-clock">' + fmtTime(state.remainingSec) + '</div></div>' +
            '<div style="text-align:right"><span style="font-size:12px;color:#CBD5E1">Total round: ' + (state.durationsMin[0] + state.durationsMin[1] + state.durationsMin[2]) + ' min</span></div></div>' +
            (isTwoMinAlert ? '<div class="gd-chime-banner">2 minutes left in discussion — start bridging toward a balanced conclusion!</div>' : '') +
            '<div class="gd-timer-controls">' +
            '<button type="button" class="gd-btn is-primary" data-toggle-timer>' + (state.running ? '⏸ Pause Timer' : '▶ Start ' + STAGE_NAMES[state.stageIdx]) + '</button>' +
            (state.stageIdx < 2 ? '<button type="button" class="gd-btn is-ghost is-sm" data-next-stage>Next Phase →</button>' : '') +
            '<button type="button" class="gd-btn is-ghost is-sm" data-reset-timer>Reset</button>' +
            '<button type="button" class="gd-btn is-ghost is-sm" data-toggle-sound>' + (state.soundOn ? 'Chime: On' : 'Chime: Off') + '</button>' +
            '<button type="button" class="gd-btn is-ghost is-sm" data-toggle-dur>' + (state.showCustomDur ? 'Hide Durations' : 'Customise Times') + '</button>' +
            '</div>' + customDurHtml + '</section>';

        // Topic Card + Scratchpad + Hidden Prep Sheet
        const prepHtml = state.prepRevealed
            ? '<div class="gd-prep-sheet">' +
              '<div style="display:flex;justify-content:space-between;align-items:center">' +
              '<span class="gd-sheet-h" style="margin:0">3-Minute Prep Sheet</span>' +
              '<button type="button" class="gd-btn is-ghost is-sm" data-toggle-prep>Hide Prep Sheet</button></div>' +
              '<div><h4 class="gd-sheet-h">Key Data Points (with period)</h4><ul class="gd-data-list">' +
              topic.dataPoints.map(d => '<li>' + esc(d) + '</li>').join('') + '</ul></div>' +
              '<div class="gd-fa-grid">' +
              '<div class="gd-fa-box is-for"><strong style="color:var(--gd-ok);font-size:13px">' + (topic.kind === 'Case GD' ? 'ACTION OPTIONS / STRENGTHS' : 'FOR ANGLES') + '</strong><ul>' +
              topic.forAngles.map(a => '<li>' + esc(a) + '</li>').join('') + '</ul></div>' +
              '<div class="gd-fa-box is-against"><strong style="color:var(--gd-no);font-size:13px">' + (topic.kind === 'Case GD' ? 'RISKS / TRAPS TO WATCH' : 'AGAINST ANGLES') + '</strong><ul>' +
              topic.againstAngles.map(a => '<li>' + esc(a) + '</li>').join('') + '</ul></div></div>' +
              '<div class="gd-quote-box"><strong style="display:block;color:var(--ap-navy);margin-bottom:3px">Smart Opening Line</strong>“' + esc(topic.openingLine) + '”</div>' +
              '<div class="gd-quote-box" style="background:#EFF6FF"><strong style="display:block;color:var(--ap-navy);margin-bottom:3px">Strong 30-Second Summary Template</strong>“' + esc(topic.summaryTemplate) + '”</div>' +
              '</div>'
            : '<div class="gd-prep-locked">' +
              '<strong style="display:block;color:var(--ap-navy);margin-bottom:4px">3-Minute Prep Sheet Hidden (Blind Practice Mode)</strong>' +
              '<p style="margin:0 0 12px;font-size:13px;color:var(--gd-accent-ink)">Jot 3 points on your own during the 2-minute silent prep, then reveal data points, For/Against angles, opening line, and summary template.</p>' +
              '<button type="button" class="gd-btn is-sm" data-toggle-prep>Reveal Prep Sheet</button></div>';

        const topicCard = '<section class="ap-card">' +
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px">' +
            '<div style="display:flex;flex-wrap:wrap;gap:6px"><span class="gd-pill">' + esc(catName(topic.category)) + '</span>' +
            '<span class="gd-pill ' + (topic.kind === 'Case GD' ? 'is-case' : '') + '">' + esc(topic.kind) + '</span>' +
            (isPractised ? '<span class="gd-pill is-done">✓ Practised</span>' : '') + '</div>' +
            '<button type="button" class="gd-btn is-primary is-sm" data-draw-blind="all">🎲 Draw Blind Topic</button></div>' +
            '<h2 class="gd-topic-title">' + esc(topic.title) + '</h2>' +
            '<p class="gd-context">' + esc(topic.context) + '</p>' +
            '<label for="gd-scratch" style="font-size:12px;font-weight:700;color:var(--ap-navy);text-transform:uppercase;letter-spacing:0.04em">Your 2-Min Silent Prep Scratchpad</label>' +
            '<textarea id="gd-scratch" class="gd-scratch" placeholder="Jot 1 crisp opening angle, 1 number, and 2 points before speaking…">' + esc(state.scratchNotes) + '</textarea>' +
            prepHtml + '</section>';

        // 6-Parameter Assessor Scorecard
        const vals = Object.values(state.ratings);
        const totalScore = vals.reduce((s, x) => s + x, 0);
        const allRated = vals.every(v => v > 0);
        const scoreBand = !allRated ? 'Rate all 6 parameters (1–5)' : totalScore >= 24 ? totalScore + '/30 · Campus-ready!' : totalScore >= 18 ? totalScore + '/30 · Solid — tighten weak bars' : totalScore + '/30 · Needs 3–4 timed peer rounds';

        const scorecardCard = '<section class="ap-card">' +
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px">' +
            '<h3 style="margin:0;font-size:18px;color:var(--ap-navy)">6-Parameter Assessor Scorecard</h3>' +
            '<span class="gd-pill ' + (allRated && totalScore >= 24 ? 'is-done' : '') + '">' + esc(scoreBand) + '</span></div>' +
            '<p class="gd-meta" style="margin:4px 0 10px">Score yourself after solo practice, or enter a batchmate’s name in a Google Meet peer round.</p>' +
            '<label for="gd-cand-name" style="font-size:12px;font-weight:700;color:var(--ap-navy)">Speaker Name (leave blank for Self)</label>' +
            '<input id="gd-cand-name" class="gd-input" type="text" value="' + esc(state.candidateName) + '" placeholder="Self (or peer’s name, e.g. Aditi)">' +
            '<div class="gd-score-rows">' +
            state.data.scorecardParams.map(p => '<div class="gd-score-row">' +
                '<div class="gd-score-head"><b>' + esc(p.label) + '</b><span class="gd-meta">' + (state.ratings[p.key] ? state.ratings[p.key] + '/5' : '—') + '</span></div>' +
                '<span class="gd-score-hint">' + esc(p.hint) + '</span>' +
                '<div class="gd-rating-pills">' + [1, 2, 3, 4, 5].map(n =>
                    '<button type="button" class="gd-rate-btn ' + (state.ratings[p.key] === n ? 'is-on' : '') + '" data-rate-key="' + esc(p.key) + '" data-rate-val="' + n + '">' + n + '</button>'
                ).join('') + '</div></div>').join('') +
            '</div>' +
            '<label for="gd-str-note" style="font-size:12px;font-weight:700;color:var(--ap-navy)">1 Key Strength</label>' +
            '<input id="gd-str-note" class="gd-input" type="text" value="' + esc(state.strengthNote) + '" placeholder="e.g. Dropped CPI & GST numbers cleanly in entry 2">' +
            '<label for="gd-fix-note" style="display:block;margin-top:8px;font-size:12px;font-weight:700;color:var(--ap-navy)">1 Habit to Fix Next Round</label>' +
            '<input id="gd-fix-note" class="gd-input" type="text" value="' + esc(state.fixNote) + '" placeholder="e.g. Enter before minute 3 and shorten turns to 35s">' +
            '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px">' +
            '<button type="button" class="gd-btn is-ok" data-save-debrief ' + (allRated ? '' : 'disabled') + '>Save Debrief</button>' +
            '<button type="button" class="gd-btn is-ghost is-sm" data-copy-feedback ' + (allRated ? '' : 'disabled') + '>Copy Meet/WhatsApp Feedback</button>' +
            (state.copiedMsg ? '<span class="gd-toast">' + esc(state.copiedMsg) + '</span>' : '') +
            '</div></section>';

        return '<div class="gd-room-grid"><div style="display:grid;gap:16px">' + timerCard + topicCard + '</div>' +
            '<div>' + scorecardCard + '</div></div>';
    }

    function renderTopicsTab() {
        const saved = state.store ? state.store.get() : { practisedIds: [] };
        const done = new Set(saved.practisedIds || []);
        const q = state.searchQuery.trim().toLowerCase();

        const list = state.data.topics.filter(t => {
            if (state.catFilter !== 'all' && t.category !== state.catFilter) return false;
            if (state.onlyUnpractised && done.has(t.id)) return false;
            if (q && !(t.title + ' ' + t.context).toLowerCase().includes(q)) return false;
            return true;
        });

        const chips = [{ id: 'all', short: 'All 40 Topics' }].concat(state.data.categories).map(c =>
            '<button type="button" class="gd-chip ' + (state.catFilter === c.id ? 'is-on' : '') + '" data-cat-filter="' + esc(c.id) + '">' + esc(c.short) + '</button>'
        ).join('');

        return '<div class="gd-filter-row">' + chips +
            '<button type="button" class="gd-chip ' + (state.onlyUnpractised ? 'is-on' : '') + '" data-toggle-unpractised>Unpractised only</button></div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px">' +
            '<input id="gd-topic-search" class="gd-input" style="flex:1 1 220px;margin:0" type="search" value="' + esc(state.searchQuery) + '" placeholder="Search Budget, AI, UPI, Case, GST, RBI…">' +
            '<button type="button" class="gd-btn is-primary is-sm" data-draw-blind="' + esc(state.catFilter) + '">🎲 Draw Blind from Filter</button></div>' +
            (list.length
                ? '<div class="gd-topics-grid">' + list.map(t => '<article class="gd-tcard">' +
                    '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px"><span class="gd-pill ' + (t.kind === 'Case GD' ? 'is-case' : '') + '">' + esc(catName(t.category)) + ' · ' + esc(t.kind) + '</span>' +
                    (done.has(t.id) ? '<span class="gd-pill is-done">✓ Practised</span>' : '') + '</div>' +
                    '<h3>' + esc(t.title) + '</h3>' +
                    '<p>' + esc(t.context) + '</p>' +
                    '<div style="display:flex;gap:8px;margin-top:auto;padding-top:8px">' +
                    '<button type="button" class="gd-btn is-primary is-sm" data-open-topic="' + esc(t.id) + '" data-blind="1">Blind Live Round</button>' +
                    '<button type="button" class="gd-btn is-ghost is-sm" data-open-topic="' + esc(t.id) + '" data-blind="0">Read Prep Sheet</button>' +
                    '</div></article>').join('') + '</div>'
                : '<p class="gd-empty">No topics match your current filter.</p>');
    }

    function renderRunSheetTab() {
        const rs = state.data.runSheet;
        const saved = state.store ? state.store.get() : { debriefs: [] };
        const debriefs = saved.debriefs || [];

        // Average skill trend across saved debriefs
        let trendHtml = '';
        if (debriefs.length) {
            const bars = state.data.scorecardParams.map(p => {
                const avg = Math.round((debriefs.reduce((s, d) => s + (d.ratings[p.key] || 0), 0) / debriefs.length) * 10) / 10;
                const pct = Math.round((avg / 5) * 100);
                const cls = avg >= 4 ? 'is-good' : avg < 3 ? 'is-weak' : '';
                return '<div><div class="gd-bar-top"><span>' + esc(p.label) + '</span><span>' + avg + ' / 5</span></div>' +
                    '<div class="gd-bar-track"><div class="gd-bar-fill ' + cls + '" style="width:' + pct + '%"></div></div></div>';
            }).join('');
            trendHtml = '<section class="ap-card" style="margin-bottom:16px">' +
                '<h2 class="ap-h2" style="margin-top:0">Your 6-Skill Debrief Trend (' + debriefs.length + ' Round' + (debriefs.length === 1 ? '' : 's') + ')</h2>' +
                '<div class="gd-bars">' + bars + '</div>' +
                '<div style="display:grid;gap:8px;margin-top:16px">' +
                debriefs.slice(0, 10).map(d => '<div style="padding:10px 12px;border-radius:10px;background:#F8FAFC;border:1px solid var(--ap-border);font-size:13.5px">' +
                    '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px"><strong>' + esc(d.candidate) + ' · ' + d.total + '/30</strong><span class="gd-meta">' + esc(fmtDate(d.at)) + '</span></div>' +
                    '<div style="color:var(--ap-navy);margin-top:2px">' + esc(d.topicTitle) + '</div>' +
                    (d.fix ? '<div class="gd-meta" style="margin-top:3px">Fix next: ' + esc(d.fix) + '</div>' : '') + '</div>').join('') +
                '</div></section>';
        }

        return trendHtml +
            '<section class="ap-card">' +
            '<h2 class="ap-h2" style="margin-top:0">' + esc(rs.title) + '</h2>' +
            '<p class="ap-lede" style="margin-top:4px">' + esc(rs.intro) + '</p>' +
            '<div class="gd-timeline">' +
            rs.timeline.map(s => '<div class="gd-slot"><span class="gd-slot-time">' + esc(s.slot) + '</span>' +
                '<div><strong style="display:block;color:var(--ap-navy);font-size:14.5px">' + esc(s.step) + '</strong>' +
                '<span style="font-size:13.5px;color:var(--ap-muted);line-height:1.5">' + esc(s.detail) + '</span></div></div>').join('') +
            '</div>' +
            '<h3 style="margin:18px 0 8px;font-size:16px;color:var(--ap-navy)">Five House Rules for Clean Mock Rounds</h3>' +
            '<ul class="gd-data-list" style="margin-bottom:16px">' + rs.rules.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul>' +
            '<div class="gd-quote-box"><strong style="display:block;color:var(--ap-navy);margin-bottom:6px">Ready WhatsApp Group Invite (paste in your batch group)</strong>' +
            '<span>' + esc(rs.inviteTemplate) + '</span>' +
            '<div style="margin-top:10px"><button type="button" class="gd-btn is-sm" data-copy-invite>Copy WhatsApp Invite</button>' +
            (state.inviteCopied ? '<span class="gd-toast">Copied!</span>' : '') + '</div></div>' +
            '</section>';
    }

    function render() {
        const app = root.document.getElementById('gd-app');
        if (!app || !state.data) return;
        const saved = state.store ? state.store.get() : { debriefs: [], practisedIds: [] };
        const practisedCount = (saved.practisedIds || []).length;
        const debriefCount = (saved.debriefs || []).length;

        const body = state.tab === 'topics'
            ? renderTopicsTab()
            : state.tab === 'runsheet'
                ? renderRunSheetTab()
                : renderRoomTab();

        app.innerHTML = '<section class="ap-hero">' +
            '<span class="gd-day-tag">Day 5 · Live Group Discussion Simulator</span>' +
            '<h1 class="ap-title">Mock <span class="ap-mark">GD Rounds</span></h1>' +
            '<p class="ap-lede">' + esc(state.data.lede) + '</p></section>' +
            '<div class="gd-tabs" role="tablist">' +
            '<button type="button" class="gd-tab ' + (state.tab === 'room' ? 'is-on' : '') + '" data-tab="room">Live GD Room</button>' +
            '<button type="button" class="gd-tab ' + (state.tab === 'topics' ? 'is-on' : '') + '" data-tab="topics">40 Curated Topics (' + practisedCount + '/40)</button>' +
            '<button type="button" class="gd-tab ' + (state.tab === 'runsheet' ? 'is-on' : '') + '" data-tab="runsheet">45-Min Peer Run-Sheet &amp; Log (' + debriefCount + ')</button>' +
            '</div>' + body;
    }

    function onClick(ev) {
        const btn = ev.target.closest ? ev.target.closest('button') : null;
        if (!btn) return;
        if (btn.hasAttribute('data-tab')) {
            state.tab = btn.getAttribute('data-tab'); render(); return;
        }
        if (btn.hasAttribute('data-draw-blind')) {
            drawBlindTopic(btn.getAttribute('data-draw-blind')); return;
        }
        if (btn.hasAttribute('data-open-topic')) {
            selectTopic(btn.getAttribute('data-open-topic'), btn.getAttribute('data-blind') === '1');
            state.tab = 'room';
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
            return;
        }
        if (btn.hasAttribute('data-toggle-prep')) {
            state.prepRevealed = !state.prepRevealed; render(); return;
        }
        if (btn.hasAttribute('data-toggle-timer')) {
            if (state.running) stopTimer(); else startTimer();
            render(); return;
        }
        if (btn.hasAttribute('data-set-stage')) {
            setStage(Number(btn.getAttribute('data-set-stage'))); render(); return;
        }
        if (btn.hasAttribute('data-next-stage') && state.stageIdx < 2) {
            setStage(state.stageIdx + 1); playChime('next'); render(); return;
        }
        if (btn.hasAttribute('data-reset-timer')) {
            setStage(0); render(); return;
        }
        if (btn.hasAttribute('data-toggle-sound')) {
            state.soundOn = !state.soundOn; render(); return;
        }
        if (btn.hasAttribute('data-toggle-dur')) {
            state.showCustomDur = !state.showCustomDur; render(); return;
        }
        if (btn.hasAttribute('data-preset-dur')) {
            const nums = btn.getAttribute('data-preset-dur').split(',').map(Number);
            if (nums.length === 3) { state.durationsMin = nums; setStage(0); render(); }
            return;
        }
        if (btn.hasAttribute('data-rate-key')) {
            state.ratings[btn.getAttribute('data-rate-key')] = Number(btn.getAttribute('data-rate-val'));
            state.copiedMsg = '';
            render(); return;
        }
        if (btn.hasAttribute('data-save-debrief')) {
            const topic = activeTopic();
            const total = Object.values(state.ratings).reduce((s, x) => s + x, 0);
            const entry = {
                topicId: topic.id,
                topicTitle: topic.title,
                candidate: state.candidateName.trim() || 'Self',
                ratings: Object.assign({}, state.ratings),
                total,
                strength: state.strengthNote.trim(),
                fix: state.fixNote.trim(),
                at: Date.now()
            };
            if (state.store) {
                state.store.update(d => {
                    d.debriefs = [entry].concat(d.debriefs || []).slice(0, 40);
                    d.practisedIds = Array.from(new Set((d.practisedIds || []).concat(topic.id)));
                    return d;
                });
            }
            state.copiedMsg = 'Saved to Debrief Log (' + total + '/30)!';
            render(); return;
        }
        if (btn.hasAttribute('data-copy-feedback')) {
            const topic = activeTopic();
            const total = Object.values(state.ratings).reduce((s, x) => s + x, 0);
            const lines = [
                'Mock GD Feedback · ' + (state.candidateName.trim() || 'Self') + ' (' + total + '/30)',
                'Topic: ' + topic.title,
                ...state.data.scorecardParams.map(p => '- ' + p.label + ': ' + state.ratings[p.key] + '/5')
            ];
            if (state.strengthNote.trim()) lines.push('Strength: ' + state.strengthNote.trim());
            if (state.fixNote.trim()) lines.push('Fix next round: ' + state.fixNote.trim());
            copyText(lines.join('\n'), () => {
                state.copiedMsg = 'Feedback copied for Meet / WhatsApp!';
                render();
            });
            return;
        }
        if (btn.hasAttribute('data-copy-invite')) {
            copyText(state.data.runSheet.inviteTemplate, () => {
                state.inviteCopied = true;
                render();
            });
            return;
        }
        if (btn.hasAttribute('data-cat-filter')) {
            state.catFilter = btn.getAttribute('data-cat-filter'); render(); return;
        }
        if (btn.hasAttribute('data-toggle-unpractised')) {
            state.onlyUnpractised = !state.onlyUnpractised; render();
        }
    }

    function onInput(ev) {
        const el = ev.target;
        if (!el) return;
        if (el.id === 'gd-scratch') { state.scratchNotes = el.value; return; }
        if (el.id === 'gd-cand-name') { state.candidateName = el.value; return; }
        if (el.id === 'gd-str-note') { state.strengthNote = el.value; return; }
        if (el.id === 'gd-fix-note') { state.fixNote = el.value; return; }
        if (el.hasAttribute('data-dur-idx')) {
            const i = Number(el.getAttribute('data-dur-idx'));
            const val = Math.max(1, Math.min(30, Number(el.value) || 1));
            state.durationsMin[i] = val;
            if (i === state.stageIdx && !state.running) {
                state.remainingSec = val * 60;
                updateClockDom();
            }
            return;
        }
        if (el.id === 'gd-topic-search') {
            state.searchQuery = el.value;
            const pos = el.selectionStart;
            render();
            const inp = root.document.getElementById('gd-topic-search');
            if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (_) { /* ignore */ } }
        }
    }

    async function fetchTopics() {
        for (const url of [DATA_URL, REL_DATA_URL]) {
            try {
                const res = await root.fetch(url, { cache: 'no-cache' });
                if (res.ok) return await res.json();
            } catch (_) { /* next */ }
        }
        throw new Error('Could not load topics.json');
    }

    async function start() {
        const app = root.document.getElementById('gd-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        try {
            const data = await fetchTopics();
            await allowed;
            state.data = data;
            state.store = createStore();
            setStage(0);
            root.document.addEventListener('click', onClick);
            root.document.addEventListener('input', onInput);
            render();
        } catch (_) {
            if (app) app.innerHTML = '<div class="ap-card gd-empty">Could not load the Mock GD topics. Check your connection and refresh.</div>';
        }
    }

    return { start, fmtTime, TOOL_ID };
});
