/**
 * MSC CA Fresher Program: 5.8 Mock GD Rounds & Extempore
 * Tool id: 'mock-gd'
 * - Self-run & Peer-Group Mock GD Room: 45 curated topics across 5 categories (including 10 CA Case-Based GDs
 *   with 5 dedicated ₹-grounded mini-case briefs), hidden 3-minute prep sheets, multi-stage Live GD Timer
 *   (2m prep -> 10m discussion with 2-min-left visual pulse & soft chime -> 3m conclusion) with custom durations,
 *   6-parameter Assessor Scorecard with saved history, and 45-min Peer Run-Sheet.
 * - Dedicated Extempore (1 min prep + 2 min speak) Mode: 30 CA-fresher extempore prompts across 3 categories,
 *   auto-transitioning 1m prep -> 2m speak timer with 30s-left cue, optional browser microphone recording +
 *   instant playback (graceful fallback if mic unavailable), PREP / PEEL cue card + 3 talking angles, and a
 *   5-point self-scorecard persisted alongside GD debriefs.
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
        const defaults = { debriefs: [], practisedIds: [], extemporeLog: [], practisedExtemporeIds: [] };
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
        tab: 'room',          // 'room' | 'topics' | 'extempore' | 'runsheet'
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
        // GD Scorecard draft
        candidateName: '',
        ratings: { content: 0, listening: 0, entry: 0, structure: 0, delivery: 0, summary: 0 },
        strengthNote: '',
        fixNote: '',
        copiedMsg: '',
        inviteCopied: false,
        // Extempore (1 min prep + 2 min speak) state
        extTopicId: 'ext-01',
        extCatFilter: 'all',
        extOnlyUnpractised: false,
        extCueRevealed: false,
        extScratch: '',
        extPhase: 'idle',     // 'idle' | 'prep' | 'speak' | 'done'
        extRemainingSec: 60,
        extRunning: false,
        extWarned: false,
        extTimerHandle: null,
        extMicWant: true,
        extMicStatus: 'unknown', // 'unknown' | 'ready' | 'denied' | 'unsupported'
        extRecording: false,
        extRecorder: null,
        extStream: null,
        extChunks: [],
        extAudioUrl: null,
        extRatings: { hook: 0, structure: 0, substance: 0, fluency: 0, time: 0 },
        extFixNote: '',
        extSavedMsg: ''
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

    /* ---------- GD Timer ---------- */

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
        stopExtemporeTimerAndMic();
        state.running = true;
        state.timerHandle = setInterval(() => {
            if (!state.running) return;
            state.remainingSec = Math.max(0, state.remainingSec - 1);
            updateClockDom();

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

    function matchesCategory(topic, catFilter) {
        if (!catFilter || catFilter === 'all') return true;
        if (catFilter === 'case-gd') return topic.category === 'case-gd' || topic.kind === 'Case GD';
        return topic.category === catFilter;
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
        const pool = state.data.topics.filter(t => matchesCategory(t, catFilter));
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

    /* ---------- Extempore Timer & Optional Mic Recording ---------- */

    function releaseStream() {
        if (state.extStream) {
            try { state.extStream.getTracks().forEach(t => t.stop()); } catch (_) { /* ignore */ }
            state.extStream = null;
        }
    }

    function stopExtemporeMicOnly() {
        if (state.extRecorder) {
            try {
                if (state.extRecorder.state !== 'inactive') state.extRecorder.stop();
            } catch (_) { /* ignore */ }
            state.extRecorder = null;
        }
        releaseStream();
        state.extRecording = false;
    }

    function stopExtemporeTimerOnly() {
        if (state.extTimerHandle) {
            clearInterval(state.extTimerHandle);
            state.extTimerHandle = null;
        }
        state.extRunning = false;
    }

    function stopExtemporeTimerAndMic() {
        stopExtemporeTimerOnly();
        stopExtemporeMicOnly();
    }

    function clearExtemporeAudio() {
        if (state.extAudioUrl) {
            try { URL.revokeObjectURL(state.extAudioUrl); } catch (_) { /* ignore */ }
            state.extAudioUrl = null;
        }
    }

    function updateExtClockDom() {
        const el = root.document.getElementById('gd-ext-clock');
        if (el) el.textContent = fmtTime(state.extRemainingSec);
    }

    async function beginExtemporeSpeak() {
        stopExtemporeTimerOnly();
        stopExtemporeMicOnly();
        clearExtemporeAudio();

        state.extPhase = 'speak';
        state.extRemainingSec = 120;
        state.extWarned = false;
        state.extRunning = true;
        playChime('next');

        if (state.extMicWant) {
            const canRecord = root.navigator && root.navigator.mediaDevices &&
                typeof root.navigator.mediaDevices.getUserMedia === 'function' &&
                typeof root.MediaRecorder !== 'undefined';
            if (canRecord && state.extMicStatus !== 'denied') {
                try {
                    const stream = await root.navigator.mediaDevices.getUserMedia({ audio: true });
                    state.extMicStatus = 'ready';
                    state.extStream = stream;
                    state.extChunks = [];
                    const rec = new root.MediaRecorder(stream);
                    rec.ondataavailable = e => { if (e.data && e.data.size > 0) state.extChunks.push(e.data); };
                    rec.onstop = () => {
                        if (state.extChunks.length) {
                            const blob = new Blob(state.extChunks, { type: rec.mimeType || 'audio/webm' });
                            clearExtemporeAudio();
                            state.extAudioUrl = URL.createObjectURL(blob);
                            render();
                        }
                    };
                    state.extRecorder = rec;
                    state.extRecording = true;
                    rec.start();
                } catch (_) {
                    state.extMicStatus = 'denied';
                    state.extRecording = false;
                }
            } else if (!canRecord) {
                state.extMicStatus = 'unsupported';
                state.extRecording = false;
            }
        }

        render();
        runExtemporeTick();
    }

    function finishExtemporeSpeak() {
        stopExtemporeTimerAndMic();
        state.extPhase = 'done';
        state.extRemainingSec = 0;
        playChime('finish');
        render();
    }

    function runExtemporeTick() {
        stopExtemporeTimerOnly();
        state.extRunning = true;
        state.extTimerHandle = setInterval(() => {
            if (!state.extRunning) return;
            state.extRemainingSec = Math.max(0, state.extRemainingSec - 1);
            updateExtClockDom();

            if (state.extPhase === 'speak' && state.extRemainingSec === 30 && !state.extWarned) {
                state.extWarned = true;
                playChime('warn');
                render();
            }

            if (state.extRemainingSec <= 0) {
                if (state.extPhase === 'prep') {
                    beginExtemporeSpeak();
                } else if (state.extPhase === 'speak') {
                    finishExtemporeSpeak();
                } else {
                    stopExtemporeTimerOnly();
                    render();
                }
            }
        }, 1000);
    }

    function startExtemporePrep() {
        stopTimer();
        stopExtemporeTimerAndMic();
        clearExtemporeAudio();
        state.extPhase = 'prep';
        state.extRemainingSec = 60;
        state.extWarned = false;
        render();
        runExtemporeTick();
    }

    function resetExtemporeClock() {
        stopExtemporeTimerAndMic();
        clearExtemporeAudio();
        state.extPhase = 'idle';
        state.extRemainingSec = 60;
        state.extWarned = false;
    }

    function selectExtemporeTopic(id, hideCue) {
        resetExtemporeClock();
        state.extTopicId = id;
        state.extCueRevealed = !hideCue;
        state.extScratch = '';
        state.extSavedMsg = '';
    }

    function drawBlindExtempore(catFilter) {
        const list = (state.data && state.data.extemporeTopics) || [];
        if (!list.length) return;
        const saved = state.store ? state.store.get() : { practisedExtemporeIds: [] };
        const done = new Set(saved.practisedExtemporeIds || []);
        const pool = list.filter(t => (!catFilter || catFilter === 'all') ? true : t.category === catFilter);
        const fresh = pool.filter(t => !done.has(t.id) && t.id !== state.extTopicId);
        const pickFrom = fresh.length ? fresh : pool.filter(t => t.id !== state.extTopicId);
        const chosen = pickFrom.length ? pickFrom[Math.floor(Math.random() * pickFrom.length)] : pool[0];
        if (chosen) {
            selectExtemporeTopic(chosen.id, true);
            state.tab = 'extempore';
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
        }
    }

    function activeExtemporeTopic() {
        const list = (state.data && state.data.extemporeTopics) || [];
        return list.find(t => t.id === state.extTopicId) || list[0];
    }

    function extCatName(catId) {
        const cats = (state.data && state.data.extemporeCategories) || [];
        const c = cats.find(x => x.id === catId);
        return c ? c.short : catId;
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

    /* ---------- Tab 1: Live GD Room ---------- */

    function renderRoomTab() {
        const topic = activeTopic();
        const saved = state.store ? state.store.get() : { practisedIds: [] };
        const isPractised = (saved.practisedIds || []).includes(topic.id);
        const isTwoMinAlert = state.stageIdx === 1 && state.durationsMin[1] > 2 && state.remainingSec <= 120 && state.remainingSec > 0;
        const isCase = topic.kind === 'Case GD';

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

        const caseBriefHtml = Array.isArray(topic.caseBrief) && topic.caseBrief.length
            ? '<div class="gd-case-brief"><div class="gd-case-brief-h"><strong>Mini-Case Facts &amp; Numbers</strong>' +
              (state.durationsMin[1] !== 15 ? '<button type="button" class="gd-btn is-ghost is-sm" data-preset-dur="5,15,3">Set Case Timer (5/15/3)</button>' : '<span class="gd-pill is-case">Case Timer Active</span>') +
              '</div><ul>' + topic.caseBrief.map(line => '<li>' + esc(line) + '</li>').join('') + '</ul></div>'
            : '';

        const prepHtml = state.prepRevealed
            ? '<div class="gd-prep-sheet">' +
              '<div style="display:flex;justify-content:space-between;align-items:center">' +
              '<span class="gd-sheet-h" style="margin:0">3-Minute Prep Sheet</span>' +
              '<button type="button" class="gd-btn is-ghost is-sm" data-toggle-prep>Hide Prep Sheet</button></div>' +
              '<div><h4 class="gd-sheet-h">Key Data Points (with period)</h4><ul class="gd-data-list">' +
              topic.dataPoints.map(d => '<li>' + esc(d) + '</li>').join('') + '</ul></div>' +
              '<div class="gd-fa-grid">' +
              '<div class="gd-fa-box is-for"><strong style="color:var(--gd-ok);font-size:13px">' + (isCase ? 'ACTION OPTIONS / STRENGTHS' : 'FOR ANGLES') + '</strong><ul>' +
              topic.forAngles.map(a => '<li>' + esc(a) + '</li>').join('') + '</ul></div>' +
              '<div class="gd-fa-box is-against"><strong style="color:var(--gd-no);font-size:13px">' + (isCase ? 'RISKS / TRAPS TO WATCH' : 'AGAINST ANGLES') + '</strong><ul>' +
              topic.againstAngles.map(a => '<li>' + esc(a) + '</li>').join('') + '</ul></div></div>' +
              '<div class="gd-quote-box"><strong style="display:block;color:var(--ap-navy);margin-bottom:3px">Smart Opening Line</strong>“' + esc(topic.openingLine) + '”</div>' +
              '<div class="gd-quote-box" style="background:#EFF6FF"><strong style="display:block;color:var(--ap-navy);margin-bottom:3px">Strong 30-Second Summary Template</strong>“' + esc(topic.summaryTemplate) + '”</div>' +
              '</div>'
            : '<div class="gd-prep-locked">' +
              '<strong style="display:block;color:var(--ap-navy);margin-bottom:4px">3-Minute Prep Sheet Hidden (Blind Practice Mode)</strong>' +
              '<p style="margin:0 0 12px;font-size:13px;color:var(--gd-accent-ink)">Jot 3 points on your own during silent prep, then reveal data points, ' + (isCase ? 'action options & risks' : 'For/Against angles') + ', opening line, and summary template.</p>' +
              '<button type="button" class="gd-btn is-sm" data-toggle-prep>Reveal Prep Sheet</button></div>';

        const topicCard = '<section class="ap-card">' +
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px">' +
            '<div style="display:flex;flex-wrap:wrap;gap:6px"><span class="gd-pill">' + esc(catName(topic.category)) + '</span>' +
            '<span class="gd-pill ' + (isCase ? 'is-case' : '') + '">' + esc(topic.kind) + '</span>' +
            (isPractised ? '<span class="gd-pill is-done">✓ Practised</span>' : '') + '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:6px">' +
            '<button type="button" class="gd-btn is-ghost is-sm" data-draw-blind="case-gd">📂 Blind Case GD</button>' +
            '<button type="button" class="gd-btn is-primary is-sm" data-draw-blind="all">🎲 Draw Blind Topic</button></div></div>' +
            '<h2 class="gd-topic-title">' + esc(topic.title) + '</h2>' +
            '<p class="gd-context">' + esc(topic.context) + '</p>' +
            caseBriefHtml +
            '<label for="gd-scratch" style="font-size:12px;font-weight:700;color:var(--ap-navy);text-transform:uppercase;letter-spacing:0.04em">Your Silent Prep Scratchpad</label>' +
            '<textarea id="gd-scratch" class="gd-scratch" placeholder="Jot 1 crisp opening angle, 1 number, and 2 points before speaking…">' + esc(state.scratchNotes) + '</textarea>' +
            prepHtml + '</section>';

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

    /* ---------- Tab 2: Curated GD Topics Library (45 Topics + Dedicated Case-Based GD Filter) ---------- */

    function renderTopicsTab() {
        const saved = state.store ? state.store.get() : { practisedIds: [] };
        const done = new Set(saved.practisedIds || []);
        const q = state.searchQuery.trim().toLowerCase();
        const totalTopics = state.data.topics.length;
        const caseCount = state.data.topics.filter(t => t.category === 'case-gd' || t.kind === 'Case GD').length;

        let list = state.data.topics.filter(t => {
            if (!matchesCategory(t, state.catFilter)) return false;
            if (state.onlyUnpractised && done.has(t.id)) return false;
            if (q) {
                const hay = (t.title + ' ' + t.context + ' ' + (Array.isArray(t.caseBrief) ? t.caseBrief.join(' ') : '')).toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });

        // Show the 5 dedicated mini-case briefs right at the top when Case-Based GD filter is active
        if (state.catFilter === 'case-gd') {
            list = list.slice().sort((a, b) => (b.category === 'case-gd' ? 1 : 0) - (a.category === 'case-gd' ? 1 : 0));
        }

        const chips = [{ id: 'all', short: 'All ' + totalTopics + ' Topics' }]
            .concat(state.data.categories.map(c => ({
                id: c.id,
                short: c.id === 'case-gd' ? c.short + ' (' + caseCount + ')' : c.short,
                isCase: c.id === 'case-gd'
            })))
            .map(c => '<button type="button" class="gd-chip ' + (c.isCase ? 'is-case-chip ' : '') + (state.catFilter === c.id ? 'is-on' : '') + '" data-cat-filter="' + esc(c.id) + '">' + esc(c.short) + '</button>')
            .join('');

        return '<div class="gd-filter-row">' + chips +
            '<button type="button" class="gd-chip ' + (state.onlyUnpractised ? 'is-on' : '') + '" data-toggle-unpractised>Unpractised only</button></div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px">' +
            '<input id="gd-topic-search" class="gd-input" style="flex:1 1 220px;margin:0" type="search" value="' + esc(state.searchQuery) + '" placeholder="Search Case, NBFC, ERP, FMCG, Budget, AI, GST…">' +
            '<button type="button" class="gd-btn is-primary is-sm" data-draw-blind="' + esc(state.catFilter) + '">🎲 Draw Blind from Filter</button></div>' +
            (list.length
                ? '<div class="gd-topics-grid">' + list.map(t => {
                    const isCase = t.kind === 'Case GD';
                    const hasBrief = Array.isArray(t.caseBrief) && t.caseBrief.length > 0;
                    return '<article class="gd-tcard ' + (isCase ? 'is-case-card' : '') + '">' +
                        '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px"><div style="display:flex;flex-wrap:wrap;gap:5px"><span class="gd-pill ' + (isCase ? 'is-case' : '') + '">' + esc(catName(t.category)) + ' · ' + esc(t.kind) + '</span>' +
                        (hasBrief ? '<span class="gd-pill">Mini-Case Brief</span>' : '') + '</div>' +
                        (done.has(t.id) ? '<span class="gd-pill is-done">✓ Practised</span>' : '') + '</div>' +
                        '<h3>' + esc(t.title) + '</h3>' +
                        '<p>' + esc(t.context) + '</p>' +
                        '<div style="display:flex;gap:8px;margin-top:auto;padding-top:8px">' +
                        '<button type="button" class="gd-btn is-primary is-sm" data-open-topic="' + esc(t.id) + '" data-blind="1">Blind Live Round</button>' +
                        '<button type="button" class="gd-btn is-ghost is-sm" data-open-topic="' + esc(t.id) + '" data-blind="0">Read Prep Sheet</button>' +
                        '</div></article>';
                }).join('') + '</div>'
                : '<p class="gd-empty">No topics match your current filter.</p>');
    }

    /* ---------- Tab 3: Dedicated Extempore (1 min prep + 2 min speak) Mode ---------- */

    function renderExtemporeTab() {
        const topic = activeExtemporeTopic();
        if (!topic) return '<p class="gd-empty">Extempore topics are unavailable right now.</p>';
        const saved = state.store ? state.store.get() : { practisedExtemporeIds: [], extemporeLog: [] };
        const doneSet = new Set(saved.practisedExtemporeIds || []);
        const isPractised = doneSet.has(topic.id);
        const extLog = saved.extemporeLog || [];
        const isThirtyWarn = state.extPhase === 'speak' && state.extRemainingSec <= 30 && state.extRemainingSec > 0;

        const phaseLabel = state.extPhase === 'prep'
            ? 'Phase 1 · Silent Prep (1 Min)'
            : state.extPhase === 'speak'
                ? 'Phase 2 · Speak Live (2 Min)'
                : state.extPhase === 'done'
                    ? 'Speech Complete — Playback & Self-Score'
                    : 'Ready · 1 Min Prep → 2 Min Speak';

        const prepStepCls = state.extPhase === 'prep' ? 'is-active' : (state.extPhase === 'speak' || state.extPhase === 'done') ? 'is-done' : '';
        const speakStepCls = state.extPhase === 'speak' ? 'is-active' : state.extPhase === 'done' ? 'is-done' : '';

        const micNotice = (state.extMicStatus === 'denied' || state.extMicStatus === 'unsupported')
            ? '<div class="gd-mic-fallback">Microphone recording is turned off or unavailable on this browser. Your 1-min prep → 2-min speak countdown and 5-point self-scorecard work completely normally without mic access.</div>'
            : '';

        const recBanner = state.extRecording
            ? '<div class="gd-rec-banner"><span class="gd-rec-dot" aria-hidden="true"></span><span>Recording your 2-minute speech — speak aloud clearly</span></div>'
            : '';

        const playbackHtml = state.extAudioUrl
            ? '<div class="gd-playback-box"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><strong style="font-size:13px">Your Recorded Speech — Listen Back</strong>' +
              '<button type="button" class="gd-btn is-ghost is-sm" data-ext-clear-audio>Clear</button></div>' +
              '<audio controls src="' + state.extAudioUrl + '"></audio></div>'
            : '';

        const timerCard = '<section class="gd-timer-card ' + (isThirtyWarn ? 'is-chime' : '') + '">' +
            '<div class="gd-stepper is-two">' +
            '<button type="button" class="gd-step ' + prepStepCls + '" data-ext-start-prep><b>1. Silent Prep</b><span>01:00</span></button>' +
            '<button type="button" class="gd-step ' + speakStepCls + '" data-ext-start-speak><b>2. Speak Live</b><span>02:00</span></button>' +
            '</div>' +
            '<div class="gd-clock-row"><div>' +
            '<div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#FDE68A;font-weight:700;margin-bottom:4px">' + esc(phaseLabel) + '</div>' +
            '<div id="gd-ext-clock" class="gd-clock">' + fmtTime(state.extRemainingSec) + '</div></div>' +
            '<div style="text-align:right"><span style="font-size:12px;color:#CBD5E1">Campus Extempore · 1 + 2 min</span></div></div>' +
            (isThirtyWarn ? '<div class="gd-chime-banner">30 seconds left — land your closing Point crisply!</div>' : '') +
            recBanner + micNotice + playbackHtml +
            '<div class="gd-timer-controls">' +
            (state.extPhase === 'idle' || state.extPhase === 'done'
                ? '<button type="button" class="gd-btn is-primary" data-ext-start-prep>▶ Start 1-Min Prep</button>' +
                  '<button type="button" class="gd-btn is-ok is-sm" data-ext-start-speak>Skip Prep → Speak (2m)</button>'
                : '<button type="button" class="gd-btn is-primary" data-ext-toggle-pause>' + (state.extRunning ? '⏸ Pause' : '▶ Resume') + '</button>' +
                  (state.extPhase === 'prep'
                      ? '<button type="button" class="gd-btn is-ok is-sm" data-ext-start-speak>Start Speaking Now →</button>'
                      : '<button type="button" class="gd-btn is-danger is-sm" data-ext-finish-speak>■ Finish Speaking</button>')) +
            '<button type="button" class="gd-btn is-ghost is-sm" data-ext-reset>Reset</button>' +
            '<button type="button" class="gd-btn is-ghost is-sm" data-ext-toggle-mic>' + (state.extMicWant ? 'Mic Recording: On' : 'Mic Recording: Off') + '</button>' +
            '<button type="button" class="gd-btn is-ghost is-sm" data-toggle-sound>' + (state.soundOn ? 'Chime: On' : 'Chime: Off') + '</button>' +
            '</div></section>';

        const cueHtml = state.extCueRevealed
            ? '<div class="gd-prep-sheet">' +
              '<div style="display:flex;justify-content:space-between;align-items:center">' +
              '<span class="gd-sheet-h" style="margin:0">PREP / PEEL Structure Cue Card</span>' +
              '<button type="button" class="gd-btn is-ghost is-sm" data-ext-toggle-cue>Hide Cue Card</button></div>' +
              '<div class="gd-prep-grid">' +
              '<div class="gd-prep-row"><span class="gd-prep-badge">P</span><div><b>Point · First 15–20 sec (Your Clear Stand)</b><span>' + esc(topic.prepCue.point) + '</span></div></div>' +
              '<div class="gd-prep-row"><span class="gd-prep-badge is-gold">R</span><div><b>Reason · Next 35 sec (Core Logic / Why)</b><span>' + esc(topic.prepCue.reason) + '</span></div></div>' +
              '<div class="gd-prep-row"><span class="gd-prep-badge is-gold">E</span><div><b>Example · Next 40 sec (CA / India Proof)</b><span>' + esc(topic.prepCue.example) + '</span></div></div>' +
              '<div class="gd-prep-row"><span class="gd-prep-badge">P</span><div><b>Point Close · Final 20–25 sec (Memorable Takeaway)</b><span>' + esc(topic.prepCue.close) + '</span></div></div>' +
              '</div>' +
              '<div><h4 class="gd-sheet-h">3 Crisp Talking Angles</h4><ul class="gd-data-list">' +
              topic.angles.map(a => '<li>' + esc(a) + '</li>').join('') + '</ul></div></div>'
            : '<div class="gd-prep-locked">' +
              '<strong style="display:block;color:var(--ap-navy);margin-bottom:4px">PREP / PEEL Cue Card Hidden (Blind Extempore Mode)</strong>' +
              '<p style="margin:0 0 12px;font-size:13px;color:var(--gd-accent-ink)">Draft your own Point → Reason → Example → Close during the 1-minute countdown, speak for 2 minutes, then reveal the model PREP card &amp; 3 angles.</p>' +
              '<button type="button" class="gd-btn is-sm" data-ext-toggle-cue>Reveal PREP Cue Card &amp; 3 Angles</button></div>';

        const topicCard = '<section class="ap-card">' +
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px">' +
            '<div style="display:flex;flex-wrap:wrap;gap:6px"><span class="gd-pill">' + esc(extCatName(topic.category)) + '</span>' +
            '<span class="gd-pill is-case">Extempore · 1+2 Min</span>' +
            (isPractised ? '<span class="gd-pill is-done">✓ Practised</span>' : '') + '</div>' +
            '<button type="button" class="gd-btn is-primary is-sm" data-ext-draw="all">🎲 Draw Blind Extempore</button></div>' +
            '<h2 class="gd-topic-title">' + esc(topic.title) + '</h2>' +
            '<p class="gd-context">' + esc(topic.promptHint) + '</p>' +
            '<label for="gd-ext-scratch" style="font-size:12px;font-weight:700;color:var(--ap-navy);text-transform:uppercase;letter-spacing:0.04em">Your 1-Min PREP Scratchpad (Point · Reason · Example · Close)</label>' +
            '<textarea id="gd-ext-scratch" class="gd-scratch" placeholder="P: My core stand...\nR: Main reason...\nE: 1 Indian finance / articleship example...\nP: Crisp closing line...">' + esc(state.extScratch) + '</textarea>' +
            cueHtml + '</section>';

        const extParams = state.data.extemporeScorecardParams || [];
        const extVals = extParams.map(p => state.extRatings[p.key] || 0);
        const extTotal = extVals.reduce((s, x) => s + x, 0);
        const extAllRated = extVals.length > 0 && extVals.every(v => v > 0);
        const extBand = !extAllRated
            ? 'Rate all 5 parameters (1–5)'
            : extTotal >= 20
                ? extTotal + '/25 · Sharp 2-Min Delivery!'
                : extTotal >= 15
                    ? extTotal + '/25 · Solid — tighten structure'
                    : extTotal + '/25 · Run 2 more blind rounds';

        const recentExtHtml = extLog.length
            ? '<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--ap-border)"><strong style="font-size:13.5px;color:var(--ap-navy)">Recent Extempore Runs (' + extLog.length + ')</strong>' +
              '<div style="display:grid;gap:7px;margin-top:8px">' +
              extLog.slice(0, 5).map(e => '<div style="padding:8px 10px;border-radius:9px;background:#F8FAFC;border:1px solid var(--ap-border);font-size:12.5px">' +
                  '<div style="display:flex;justify-content:space-between;gap:6px"><strong>' + e.total + '/25</strong><span class="gd-meta">' + esc(fmtDate(e.at)) + '</span></div>' +
                  '<div style="color:var(--ap-navy);margin-top:2px">' + esc(e.topicTitle) + '</div>' +
                  (e.fix ? '<div class="gd-meta" style="margin-top:2px">Next fix: ' + esc(e.fix) + '</div>' : '') + '</div>').join('') +
              '</div></div>'
            : '';

        const scorecardCard = '<section class="ap-card">' +
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px">' +
            '<h3 style="margin:0;font-size:18px;color:var(--ap-navy)">5-Point Extempore Self-Scorecard</h3>' +
            '<span class="gd-pill ' + (extAllRated && extTotal >= 20 ? 'is-done' : '') + '">' + esc(extBand) + '</span></div>' +
            '<p class="gd-meta" style="margin:4px 0 10px">Listen back to your recording (or review mentally right after finishing) and rate yourself honestly.</p>' +
            '<div class="gd-score-rows">' +
            extParams.map(p => '<div class="gd-score-row">' +
                '<div class="gd-score-head"><b>' + esc(p.label) + '</b><span class="gd-meta">' + (state.extRatings[p.key] ? state.extRatings[p.key] + '/5' : '—') + '</span></div>' +
                '<span class="gd-score-hint">' + esc(p.hint) + '</span>' +
                '<div class="gd-rating-pills">' + [1, 2, 3, 4, 5].map(n =>
                    '<button type="button" class="gd-rate-btn ' + (state.extRatings[p.key] === n ? 'is-on' : '') + '" data-ext-rate-key="' + esc(p.key) + '" data-ext-rate-val="' + n + '">' + n + '</button>'
                ).join('') + '</div></div>').join('') +
            '</div>' +
            '<label for="gd-ext-fix" style="font-size:12px;font-weight:700;color:var(--ap-navy)">1 Habit to Fix Next Speech</label>' +
            '<input id="gd-ext-fix" class="gd-input" type="text" value="' + esc(state.extFixNote) + '" placeholder="e.g. Cut filler words in the first 20 seconds and close at 1:50">' +
            '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px">' +
            '<button type="button" class="gd-btn is-ok" data-ext-save ' + (extAllRated ? '' : 'disabled') + '>Save Extempore Score</button>' +
            (state.extSavedMsg ? '<span class="gd-toast">' + esc(state.extSavedMsg) + '</span>' : '') +
            '</div>' + recentExtHtml + '</section>';

        // 30-Topic Extempore Library below the Live Room
        const allExt = state.data.extemporeTopics || [];
        const filteredExt = allExt.filter(t => {
            if (state.extCatFilter !== 'all' && t.category !== state.extCatFilter) return false;
            if (state.extOnlyUnpractised && doneSet.has(t.id)) return false;
            return true;
        });

        const extChips = [{ id: 'all', short: 'All ' + allExt.length }]
            .concat(state.data.extemporeCategories || [])
            .map(c => '<button type="button" class="gd-chip ' + (state.extCatFilter === c.id ? 'is-on' : '') + '" data-ext-cat="' + esc(c.id) + '">' + esc(c.short) + '</button>')
            .join('');

        const libraryHtml = '<section style="margin-top:24px">' +
            '<h2 class="ap-h2">All 30 CA-Fresher Extempore Topics</h2>' +
            '<div class="gd-filter-row">' + extChips +
            '<button type="button" class="gd-chip ' + (state.extOnlyUnpractised ? 'is-on' : '') + '" data-ext-toggle-unpractised>Unpractised only</button>' +
            '<button type="button" class="gd-btn is-primary is-sm" style="margin-left:auto" data-ext-draw="' + esc(state.extCatFilter) + '">🎲 Draw Blind from Filter</button></div>' +
            (filteredExt.length
                ? '<div class="gd-topics-grid">' + filteredExt.map(t => '<article class="gd-tcard">' +
                    '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px"><span class="gd-pill">' + esc(extCatName(t.category)) + '</span>' +
                    (doneSet.has(t.id) ? '<span class="gd-pill is-done">✓ Practised</span>' : '') + '</div>' +
                    '<h3>' + esc(t.title) + '</h3>' +
                    '<p>' + esc(t.promptHint) + '</p>' +
                    '<div style="display:flex;gap:8px;margin-top:auto;padding-top:8px">' +
                    '<button type="button" class="gd-btn is-primary is-sm" data-ext-open="' + esc(t.id) + '" data-blind="1">Blind 1+2 Min</button>' +
                    '<button type="button" class="gd-btn is-ghost is-sm" data-ext-open="' + esc(t.id) + '" data-blind="0">Read PREP Card</button>' +
                    '</div></article>').join('') + '</div>'
                : '<p class="gd-empty">No extempore topics match this filter.</p>') +
            '</section>';

        return '<div class="gd-room-grid"><div style="display:grid;gap:16px">' + timerCard + topicCard + '</div>' +
            '<div>' + scorecardCard + '</div></div>' + libraryHtml;
    }

    /* ---------- Tab 4: 45-Min Peer Run-Sheet & Log ---------- */

    function renderRunSheetTab() {
        const rs = state.data.runSheet;
        const saved = state.store ? state.store.get() : { debriefs: [] };
        const debriefs = saved.debriefs || [];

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
                '<h2 class="ap-h2" style="margin-top:0">Your 6-Skill GD Debrief Trend (' + debriefs.length + ' Round' + (debriefs.length === 1 ? '' : 's') + ')</h2>' +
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
        const saved = state.store ? state.store.get() : { debriefs: [], practisedIds: [], practisedExtemporeIds: [] };
        const practisedCount = (saved.practisedIds || []).length;
        const totalGd = state.data.topics.length;
        const extTotal = (state.data.extemporeTopics || []).length;
        const extDone = (saved.practisedExtemporeIds || []).length;
        const debriefCount = (saved.debriefs || []).length;

        const body = state.tab === 'topics'
            ? renderTopicsTab()
            : state.tab === 'extempore'
                ? renderExtemporeTab()
                : state.tab === 'runsheet'
                    ? renderRunSheetTab()
                    : renderRoomTab();

        app.innerHTML = '<section class="ap-hero">' +
            '<span class="gd-day-tag">Day 5 · Live GD &amp; Extempore Simulator</span>' +
            '<h1 class="ap-title">Mock <span class="ap-mark">GD Rounds &amp; Extempore</span></h1>' +
            '<p class="ap-lede">' + esc(state.data.lede) + '</p></section>' +
            '<div class="gd-tabs" role="tablist">' +
            '<button type="button" class="gd-tab ' + (state.tab === 'room' ? 'is-on' : '') + '" data-tab="room">Live GD Room</button>' +
            '<button type="button" class="gd-tab ' + (state.tab === 'topics' ? 'is-on' : '') + '" data-tab="topics">' + totalGd + ' Curated Topics (' + practisedCount + '/' + totalGd + ')</button>' +
            '<button type="button" class="gd-tab ' + (state.tab === 'extempore' ? 'is-on' : '') + '" data-tab="extempore">Extempore 1+2 Min (' + extDone + '/' + extTotal + ')</button>' +
            '<button type="button" class="gd-tab ' + (state.tab === 'runsheet' ? 'is-on' : '') + '" data-tab="runsheet">Peer Run-Sheet &amp; Log (' + debriefCount + ')</button>' +
            '</div>' + body;
    }

    function onClick(ev) {
        const btn = ev.target.closest ? ev.target.closest('button') : null;
        if (!btn) return;
        if (btn.hasAttribute('data-tab')) {
            const nextTab = btn.getAttribute('data-tab');
            if (nextTab !== 'extempore') stopExtemporeTimerAndMic();
            if (nextTab !== 'room') stopTimer();
            state.tab = nextTab;
            render();
            return;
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
            state.onlyUnpractised = !state.onlyUnpractised; render(); return;
        }

        // --- Extempore handlers ---
        if (btn.hasAttribute('data-ext-draw')) {
            drawBlindExtempore(btn.getAttribute('data-ext-draw')); return;
        }
        if (btn.hasAttribute('data-ext-open')) {
            selectExtemporeTopic(btn.getAttribute('data-ext-open'), btn.getAttribute('data-blind') === '1');
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
            return;
        }
        if (btn.hasAttribute('data-ext-toggle-cue')) {
            state.extCueRevealed = !state.extCueRevealed; render(); return;
        }
        if (btn.hasAttribute('data-ext-start-prep')) {
            startExtemporePrep(); return;
        }
        if (btn.hasAttribute('data-ext-start-speak')) {
            beginExtemporeSpeak(); return;
        }
        if (btn.hasAttribute('data-ext-finish-speak')) {
            finishExtemporeSpeak(); return;
        }
        if (btn.hasAttribute('data-ext-toggle-pause')) {
            if (state.extRunning) {
                stopExtemporeTimerOnly();
            } else if (state.extPhase === 'prep' || state.extPhase === 'speak') {
                runExtemporeTick();
            }
            render(); return;
        }
        if (btn.hasAttribute('data-ext-reset')) {
            resetExtemporeClock(); render(); return;
        }
        if (btn.hasAttribute('data-ext-toggle-mic')) {
            state.extMicWant = !state.extMicWant;
            if (!state.extMicWant) stopExtemporeMicOnly();
            render(); return;
        }
        if (btn.hasAttribute('data-ext-clear-audio')) {
            clearExtemporeAudio(); render(); return;
        }
        if (btn.hasAttribute('data-ext-rate-key')) {
            state.extRatings[btn.getAttribute('data-ext-rate-key')] = Number(btn.getAttribute('data-ext-rate-val'));
            state.extSavedMsg = '';
            render(); return;
        }
        if (btn.hasAttribute('data-ext-save')) {
            const topic = activeExtemporeTopic();
            const extParams = state.data.extemporeScorecardParams || [];
            const total = extParams.reduce((s, p) => s + (state.extRatings[p.key] || 0), 0);
            const entry = {
                topicId: topic.id,
                topicTitle: topic.title,
                ratings: Object.assign({}, state.extRatings),
                total,
                fix: state.extFixNote.trim(),
                at: Date.now()
            };
            if (state.store) {
                state.store.update(d => {
                    d.extemporeLog = [entry].concat(d.extemporeLog || []).slice(0, 40);
                    d.practisedExtemporeIds = Array.from(new Set((d.practisedExtemporeIds || []).concat(topic.id)));
                    return d;
                });
            }
            state.extSavedMsg = 'Saved Extempore Score (' + total + '/25)!';
            render(); return;
        }
        if (btn.hasAttribute('data-ext-cat')) {
            state.extCatFilter = btn.getAttribute('data-ext-cat'); render(); return;
        }
        if (btn.hasAttribute('data-ext-toggle-unpractised')) {
            state.extOnlyUnpractised = !state.extOnlyUnpractised; render(); return;
        }
    }

    function onInput(ev) {
        const el = ev.target;
        if (!el) return;
        if (el.id === 'gd-scratch') { state.scratchNotes = el.value; return; }
        if (el.id === 'gd-cand-name') { state.candidateName = el.value; return; }
        if (el.id === 'gd-str-note') { state.strengthNote = el.value; return; }
        if (el.id === 'gd-fix-note') { state.fixNote = el.value; return; }
        if (el.id === 'gd-ext-scratch') { state.extScratch = el.value; return; }
        if (el.id === 'gd-ext-fix') { state.extFixNote = el.value; return; }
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

    return { start, fmtTime, matchesCategory, TOOL_ID };
});
