/**
 * MSC CA Fresher Program: 5.3 Spoken English Test Practice (Versant / CEFR Style)
 * Tool id: 'spoken-english'
 * All 6 real test parts (62 prompts), Web SpeechSynthesis TTS, Web MediaRecorder
 * live recording + instant playback (graceful fallback if mic denied), strict
 * countdown timers, collapsible model responses, and 4-dimension CEFR rubric.
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherSpokenEnglish = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/spoken-english-test-practice/drills.json';
    const REL_DATA_URL = './drills.json';
    const TOOL_ID = 'spoken-english';
    const FALLBACK_KEY = 'msc.fresher.spoken-english.fallback';

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    function cefrFromScore(totalOutOf20) {
        if (totalOutOf20 >= 18) return { band: 'C1', versant: '69–80', label: 'Client-ready & crisp' };
        if (totalOutOf20 >= 14) return { band: 'B2', versant: '58–68', label: 'Clear of typical Big 4 & GCC cut-offs' };
        if (totalOutOf20 >= 10) return { band: 'B1', versant: '47–57', label: 'Borderline — drill aloud daily' };
        return { band: 'A2', versant: 'Below 47', label: 'Foundation stage — focus on Parts A–C first' };
    }

    function createStore() {
        const defaults = { scores: {}, mockHistory: [] };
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
        view: 'home',          // 'home' | 'part' | 'mock' | 'mock-done'
        partId: null,
        itemIdx: 0,
        mockQueue: [],         // [{ part, item }]
        mockIdx: 0,
        mockScores: {},
        ttsRate: 1.0,
        ttsSpeaking: false,
        ttsPlayedCount: 0,
        scriptRevealed: false,
        soundOn: true,
        phase: 'idle',         // 'idle' | 'prep' | 'speaking' | 'done'
        remainingSec: 0,
        totalSec: 12,
        timerHandle: null,
        // Recording state
        micStatus: 'unknown',  // 'unknown' | 'ready' | 'denied' | 'unsupported'
        recorder: null,
        stream: null,
        chunks: [],
        audioUrl: null,
        analyser: null,
        audioCtx: null,
        rafHandle: null,
        draftRubric: { fluency: 0, pronunciation: 0, grammar: 0, structure: 0 }
    };

    function playBeep(freq, durMs) {
        if (!state.soundOn) return;
        try {
            const Ctx = root.AudioContext || root.webkitAudioContext;
            if (!Ctx) return;
            const ctx = new Ctx();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq || 740;
            gain.gain.value = 0.08;
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            setTimeout(() => {
                try { osc.stop(); ctx.close(); } catch (_) { /* ignore */ }
            }, durMs || 140);
        } catch (_) { /* ignore */ }
    }

    function stopTTS() {
        try {
            if (root.speechSynthesis) root.speechSynthesis.cancel();
        } catch (_) { /* ignore */ }
        state.ttsSpeaking = false;
    }

    function pickEnglishVoice() {
        try {
            const voices = root.speechSynthesis ? root.speechSynthesis.getVoices() : [];
            if (!voices || !voices.length) return null;
            return voices.find(v => /en[-_]IN/i.test(v.lang)) ||
                voices.find(v => /en[-_]GB/i.test(v.lang)) ||
                voices.find(v => /^en/i.test(v.lang)) ||
                voices[0];
        } catch (_) {
            return null;
        }
    }

    function speakText(text, onDone) {
        stopTTS();
        if (!root.speechSynthesis || typeof root.SpeechSynthesisUtterance === 'undefined') {
            state.scriptRevealed = true;
            render();
            if (onDone) onDone();
            return;
        }
        const parts = String(text).split(' ... ').filter(Boolean);
        let idx = 0;
        state.ttsSpeaking = true;
        state.ttsPlayedCount += 1;
        render();

        function nextUtterance() {
            if (idx >= parts.length || !state.ttsSpeaking) {
                state.ttsSpeaking = false;
                render();
                if (onDone) onDone();
                return;
            }
            const u = new root.SpeechSynthesisUtterance(parts[idx]);
            const voice = pickEnglishVoice();
            if (voice) u.voice = voice;
            u.lang = (voice && voice.lang) || 'en-IN';
            u.rate = state.ttsRate;
            u.onend = () => {
                idx += 1;
                if (idx < parts.length) setTimeout(nextUtterance, 650);
                else {
                    state.ttsSpeaking = false;
                    render();
                    if (onDone) onDone();
                }
            };
            u.onerror = () => {
                state.ttsSpeaking = false;
                render();
            };
            root.speechSynthesis.speak(u);
        }
        nextUtterance();
    }

    function stopTimer() {
        if (state.timerHandle) {
            clearInterval(state.timerHandle);
            state.timerHandle = null;
        }
    }

    function stopMeter() {
        if (state.rafHandle) {
            cancelAnimationFrame(state.rafHandle);
            state.rafHandle = null;
        }
        if (state.audioCtx) {
            try { state.audioCtx.close(); } catch (_) { /* ignore */ }
            state.audioCtx = null;
            state.analyser = null;
        }
        const bar = root.document.getElementById('sp-meter-fill');
        if (bar) bar.style.width = '0%';
    }

    function stopStream() {
        if (state.stream) {
            try { state.stream.getTracks().forEach(t => t.stop()); } catch (_) { /* ignore */ }
            state.stream = null;
        }
    }

    function stopRecordingOnly() {
        if (state.recorder && state.recorder.state !== 'inactive') {
            try { state.recorder.stop(); } catch (_) { /* ignore */ }
        }
        state.recorder = null;
        stopMeter();
        stopStream();
    }

    function resetItemState(part, item) {
        stopTTS();
        stopTimer();
        stopRecordingOnly();
        if (state.audioUrl) {
            try { URL.revokeObjectURL(state.audioUrl); } catch (_) { /* ignore */ }
            state.audioUrl = null;
        }
        state.phase = 'idle';
        state.totalSec = part.speakSec;
        state.remainingSec = part.speakSec;
        state.ttsPlayedCount = 0;
        state.scriptRevealed = part.mode !== 'repeat' && part.mode !== 'retell';
        const saved = state.store ? (state.store.get().scores || {})[item.id] : null;
        state.draftRubric = saved
            ? { fluency: saved.fluency, pronunciation: saved.pronunciation, grammar: saved.grammar, structure: saved.structure }
            : { fluency: 0, pronunciation: 0, grammar: 0, structure: 0 };
    }

    function currentContext() {
        if (state.view === 'mock') {
            const entry = state.mockQueue[state.mockIdx];
            return entry ? { part: entry.part, item: entry.item, idx: state.mockIdx, total: state.mockQueue.length, isMock: true } : null;
        }
        const part = state.data && state.data.parts.find(p => p.id === state.partId);
        if (!part) return null;
        const item = part.items[state.itemIdx];
        return item ? { part, item, idx: state.itemIdx, total: part.items.length, isMock: false } : null;
    }

    function startMeter(stream) {
        try {
            const Ctx = root.AudioContext || root.webkitAudioContext;
            if (!Ctx) return;
            const ctx = new Ctx();
            const src = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            src.connect(analyser);
            state.audioCtx = ctx;
            state.analyser = analyser;
            const dataArr = new Uint8Array(analyser.frequencyBinCount);
            function tick() {
                if (!state.analyser) return;
                analyser.getByteFrequencyData(dataArr);
                let sum = 0;
                for (let i = 0; i < dataArr.length; i++) sum += dataArr[i];
                const avg = sum / dataArr.length;
                const pct = Math.min(100, Math.round((avg / 90) * 100));
                const bar = root.document.getElementById('sp-meter-fill');
                if (bar) bar.style.width = pct + '%';
                state.rafHandle = requestAnimationFrame(tick);
            }
            tick();
        } catch (_) { /* ignore */ }
    }

    function runCountdown(seconds, nextPhaseOnEnd) {
        stopTimer();
        state.totalSec = seconds;
        state.remainingSec = seconds;
        updateRingDom();
        state.timerHandle = setInterval(() => {
            state.remainingSec = Math.max(0, state.remainingSec - 1);
            updateRingDom();
            if (state.remainingSec <= 0) {
                stopTimer();
                if (nextPhaseOnEnd === 'speak') {
                    beginSpeakingPhase();
                } else {
                    finishSpeakingPhase();
                }
            }
        }, 1000);
    }

    function updateRingDom() {
        const num = root.document.getElementById('sp-ring-num');
        const circle = root.document.getElementById('sp-ring-fg');
        if (num) num.textContent = state.remainingSec + 's';
        if (circle) {
            const circ = 2 * Math.PI * 30;
            const frac = state.totalSec > 0 ? state.remainingSec / state.totalSec : 0;
            circle.setAttribute('stroke-dashoffset', String(circ * (1 - frac)));
        }
    }

    async function beginSpeakingPhase() {
        const ctx = currentContext();
        if (!ctx) return;
        stopTTS();
        if (state.audioUrl) {
            try { URL.revokeObjectURL(state.audioUrl); } catch (_) { /* ignore */ }
            state.audioUrl = null;
        }
        state.phase = 'speaking';
        playBeep(880, 120);

        const canRecord = root.navigator && root.navigator.mediaDevices &&
            typeof root.navigator.mediaDevices.getUserMedia === 'function' &&
            typeof root.MediaRecorder !== 'undefined';

        if (canRecord && state.micStatus !== 'denied') {
            try {
                const stream = await root.navigator.mediaDevices.getUserMedia({ audio: true });
                state.micStatus = 'ready';
                state.stream = stream;
                state.chunks = [];
                const rec = new root.MediaRecorder(stream);
                rec.ondataavailable = e => { if (e.data && e.data.size > 0) state.chunks.push(e.data); };
                rec.onstop = () => {
                    if (state.chunks.length) {
                        const blob = new Blob(state.chunks, { type: rec.mimeType || 'audio/webm' });
                        state.audioUrl = URL.createObjectURL(blob);
                        render();
                    }
                };
                state.recorder = rec;
                rec.start();
                startMeter(stream);
            } catch (_) {
                state.micStatus = 'denied';
            }
        } else if (!canRecord) {
            state.micStatus = 'unsupported';
        }

        render();
        runCountdown(ctx.part.speakSec, 'done');
    }

    function finishSpeakingPhase() {
        stopTimer();
        stopRecordingOnly();
        playBeep(540, 160);
        state.phase = 'done';
        state.scriptRevealed = true;
        render();
    }

    function startPrepThenSpeak() {
        const ctx = currentContext();
        if (!ctx) return;
        stopTTS();
        if (ctx.part.prepSec > 0) {
            state.phase = 'prep';
            render();
            runCountdown(ctx.part.prepSec, 'speak');
        } else {
            beginSpeakingPhase();
        }
    }

    function computeOverallStats() {
        const saved = state.store ? state.store.get() : { scores: {} };
        const entries = Object.values(saved.scores || {});
        if (!entries.length) return { count: 0, avgTotal: null, cefr: null, dims: null };
        const dims = { fluency: 0, pronunciation: 0, grammar: 0, structure: 0 };
        entries.forEach(e => {
            dims.fluency += e.fluency || 0;
            dims.pronunciation += e.pronunciation || 0;
            dims.grammar += e.grammar || 0;
            dims.structure += e.structure || 0;
        });
        Object.keys(dims).forEach(k => { dims[k] = Math.round((dims[k] / entries.length) * 10) / 10; });
        const avgTotal = Math.round((dims.fluency + dims.pronunciation + dims.grammar + dims.structure) * 10) / 10;
        return { count: entries.length, avgTotal, cefr: cefrFromScore(avgTotal), dims };
    }

    function renderHome() {
        const saved = state.store ? state.store.get() : { scores: {}, mockHistory: [] };
        const scores = saved.scores || {};
        const stats = computeOverallStats();
        const totalPrompts = state.data.parts.reduce((s, p) => s + p.items.length, 0);
        const curBand = stats.cefr ? stats.cefr.band : null;

        const gaugeHtml = state.data.cefrGuide.slice().reverse().map(g => {
            const on = curBand === g.band;
            return '<div class="sp-gauge-seg ' + (on ? 'is-active' : '') + '"><b>' + esc(g.band) + '</b><span>' + esc(g.versant) + '</span></div>';
        }).join('');

        const cefrHtml = '<section class="sp-cefr-card">' +
            '<div class="sp-cefr-top"><div><span class="sp-cefr-pill">' +
            (stats.cefr ? 'Current Band: ' + stats.cefr.band + ' · ' + stats.avgTotal + '/20' : 'CEFR Readiness Gauge') + '</span>' +
            '<p class="sp-cefr-sub">' +
            (stats.cefr
                ? esc(stats.cefr.label) + ' (' + stats.count + ' of ' + totalPrompts + ' prompts self-scored). Most Big 4 USI/GDS &amp; global banks screen at B2 (58–68+).'
                : 'Score yourself on any prompt to see your live CEFR band (A2 / B1 / B2 / C1). Most Big 4 USI/GDS, Genpact, Accenture, and global banks screen at B2.') +
            '</p></div></div>' +
            '<div class="sp-gauge">' + gaugeHtml + '</div></section>';

        const partCards = state.data.parts.map(p => {
            const doneCount = p.items.filter(it => Boolean(scores[it.id])).length;
            return '<article class="sp-part-card">' +
                '<div class="sp-part-top"><span class="sp-code">' + esc(p.code) + '</span>' +
                '<span class="sp-meta">' + p.items.length + ' prompts · ' + p.speakSec + 's timer</span></div>' +
                '<h2 class="sp-part-title">' + esc(p.name) + '</h2>' +
                '<p class="sp-part-desc">' + esc(p.tagline) + '</p>' +
                '<div class="sp-part-foot">' +
                '<span class="' + (doneCount ? 'sp-done-pill' : 'sp-meta') + '">' +
                (doneCount ? doneCount + '/' + p.items.length + ' scored' : 'Not started') + '</span>' +
                '<button type="button" class="sp-btn is-primary is-sm" data-open-part="' + esc(p.id) + '">Practise ' + esc(p.code) + '</button>' +
                '</div></article>';
        }).join('');

        return '<section class="ap-hero">' +
            '<span class="sp-day-tag">Day 5 · Versant &amp; CEFR Spoken Prep</span>' +
            '<h1 class="ap-title">Spoken English <span class="ap-mark">Test Practice</span></h1>' +
            '<p class="ap-lede">' + esc(state.data.lede) + '</p></section>' +
            cefrHtml +
            '<div class="sp-mock-banner"><div><h2>12-Item Timed Spoken Mini-Mock</h2>' +
            '<p>Two prompts from every part (A through F) back-to-back with strict timers and an instant CEFR readiness summary.</p></div>' +
            '<button type="button" class="sp-btn" data-start-mock>Run Timed Mini-Mock</button></div>' +
            '<div class="sp-parts">' + partCards + '</div>';
    }

    function renderDrillStage() {
        const ctx = currentContext();
        if (!ctx) return renderHome();
        const { part, item, idx, total, isMock } = ctx;
        const savedScores = state.store ? (state.store.get().scores || {}) : {};
        const circ = 2 * Math.PI * 30;
        const frac = state.totalSec > 0 ? state.remainingSec / state.totalSec : 1;
        const dashOffset = circ * (1 - frac);
        const ringColor = state.phase === 'speaking' ? '#C83A3A' : state.phase === 'prep' ? '#C98A04' : '#06152F';

        // Prompt area by part mode
        let promptInner = '';
        const hasAudio = Boolean(item.audioText);
        const audioLockedInMock = isMock && (part.mode === 'repeat' || part.mode === 'retell') && state.ttsPlayedCount >= 1;

        if (part.mode === 'read') {
            promptInner = '<p class="sp-prompt-text">“' + esc(item.prompt) + '”</p>';
        } else if (part.mode === 'repeat') {
            promptInner = state.scriptRevealed
                ? '<p class="sp-prompt-text">“' + esc(item.audioText) + '”</p>'
                : '<div class="sp-hidden-script"><strong>Audio prompt hidden</strong><br>Tap <b>Play Audio</b>, listen closely, then hit <b>Record &amp; Speak</b> and repeat it word-for-word.</div>';
        } else if (part.mode === 'build') {
            promptInner = '<p class="sp-meta" style="margin:0 0 6px">Rearrange these three chunks into one clean spoken sentence:</p>' +
                '<div class="sp-chunks">' + item.chunks.map(c => '<span class="sp-chunk">' + esc(c) + '</span>').join('') + '</div>';
        } else if (part.mode === 'short') {
            promptInner = '<p class="sp-prompt-text">' + esc(item.prompt) + '</p>' +
                '<p class="sp-meta" style="margin:8px 0 0">Strict 5-second timer — reply with 1 to 4 direct words.</p>';
        } else if (part.mode === 'retell') {
            promptInner = '<p class="sp-meta" style="margin:0 0 6px;font-weight:700;color:var(--ap-navy)">' + esc(item.title) + '</p>' +
                (state.scriptRevealed
                    ? '<p class="sp-prompt-text" style="font-size:15px;font-weight:500">' + esc(item.audioText) + '</p>'
                    : '<div class="sp-hidden-script"><strong>40-second story hidden while listening</strong><br>Tap <b>Play Story</b>, track Who / What / Why / Outcome, then retell cleanly in 30 seconds.</div>');
        } else {
            promptInner = '<p class="sp-prompt-text">' + esc(item.prompt) + '</p>' +
                (item.prepCues ? '<ul class="sp-checklist" style="color:var(--ap-muted);font-size:13px">' + item.prepCues.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul>' : '');
        }

        const audioControls = hasAudio
            ? '<div class="sp-audio-row">' +
              '<button type="button" class="sp-btn is-primary is-sm" data-play-tts ' + (state.ttsSpeaking || audioLockedInMock ? 'disabled' : '') + '>' +
              (state.ttsSpeaking ? 'Speaking…' : audioLockedInMock ? 'Played once (Mock rule)' : (part.mode === 'retell' ? '▶ Play Story' : '▶ Play Audio')) + '</button>' +
              (state.ttsSpeaking ? '<button type="button" class="sp-btn is-ghost is-sm" data-stop-tts>Stop audio</button>' : '') +
              (!state.scriptRevealed && !isMock ? '<button type="button" class="sp-btn is-ghost is-sm" data-reveal-script>Show script</button>' : '') +
              '</div>'
            : '';

        const statusLabel = state.phase === 'prep'
            ? 'Thinking prep — speak when the beep sounds'
            : state.phase === 'speaking'
                ? (state.micStatus === 'ready' ? 'Recording your voice — speak cleanly' : 'Timer running — speak aloud cleanly')
                : state.phase === 'done'
                    ? 'Time up — listen back and score yourself below'
                    : 'Ready when you are (' + part.speakSec + 's speaking timer)';

        const micNotice = (state.micStatus === 'denied' || state.micStatus === 'unsupported')
            ? '<div class="sp-mic-note">Microphone recording is turned off or unavailable on this browser. Speak aloud against the countdown timer — every drill and self-score works normally without mic access.</div>'
            : '';

        const playbackHtml = state.audioUrl
            ? '<div><p class="sp-meta" style="margin:0 0 4px">Your recorded attempt (play back to check pace &amp; fillers):</p>' +
              '<audio class="sp-playback" controls src="' + state.audioUrl + '"></audio></div>'
            : '';

        // Dots navigator (in Part mode)
        const dotsHtml = !isMock
            ? '<div class="sp-item-dots">' + part.items.map((it, i) => {
                const cls = ['sp-dot-btn'];
                if (savedScores[it.id]) cls.push('is-done');
                if (i === idx) cls.push('is-cur');
                return '<button type="button" class="' + cls.join(' ') + '" data-jump-item="' + i + '">' + (i + 1) + '</button>';
            }).join('') + '</div>'
            : '<p class="sp-meta" style="margin:0 0 10px">Mini-Mock Item ' + (idx + 1) + ' of ' + total + ' · ' + esc(part.code) + ' (' + esc(part.name) + ')</p>';

        // Rubric scoring
        const dr = state.draftRubric;
        const allScored = dr.fluency > 0 && dr.pronunciation > 0 && dr.grammar > 0 && dr.structure > 0;
        const sumScore = dr.fluency + dr.pronunciation + dr.grammar + dr.structure;
        const curCefr = allScored ? cefrFromScore(sumScore) : null;

        const rubricHtml = '<div class="sp-rubric">' +
            '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px">' +
            '<h3 style="margin:0;font-size:16px;color:var(--ap-navy)">Self-Score Rubric (1 = needs work · 5 = sharp)</h3>' +
            (curCefr ? '<span class="sp-code">' + sumScore + '/20 · Band ' + curCefr.band + '</span>' : '<span class="sp-meta">Rate all 4 to save</span>') +
            '</div><div class="sp-rubric-rows">' +
            state.data.rubric.map(r => '<div class="sp-rubric-row"><div class="sp-rubric-head"><b>' + esc(r.label) + '</b><span class="sp-meta">' + (dr[r.key] ? dr[r.key] + '/5' : '—') + '</span></div>' +
                '<span class="sp-rubric-hint">' + esc(r.hint) + '</span>' +
                '<div class="sp-score-pills">' + [1, 2, 3, 4, 5].map(n =>
                    '<button type="button" class="sp-score-pill ' + (dr[r.key] === n ? 'is-on' : '') + '" data-rate-dim="' + esc(r.key) + '" data-rate-val="' + n + '">' + n + '</button>'
                ).join('') + '</div></div>').join('') +
            '</div>' +
            '<div style="margin-top:12px;display:flex;flex-wrap:wrap;align-items:center;gap:10px">' +
            '<button type="button" class="sp-btn is-ok is-sm" data-save-score ' + (allScored ? '' : 'disabled') + '>' + (savedScores[item.id] ? 'Update score' : 'Save score') + '</button>' +
            (curCefr ? '<span class="sp-meta">' + esc(curCefr.label) + '</span>' : '') +
            '</div></div>';

        const keyFactsHtml = item.keyFacts
            ? '<p style="margin:10px 0 4px;font-weight:700;color:var(--ap-navy)">Key story points to hit:</p><ul class="sp-checklist">' +
              item.keyFacts.map(f => '<li>' + esc(f) + '</li>').join('') + '</ul>'
            : '';

        return '<button type="button" class="sp-back" data-go-home>← All 6 spoken parts</button>' +
            '<section class="ap-card">' +
            '<div class="sp-stage-bar"><div><span class="sp-code">' + esc(part.code) + ' · ' + esc(part.name) + '</span></div>' +
            '<div style="display:flex;align-items:center;gap:8px">' +
            (hasAudio ? '<div class="sp-speed-group" aria-label="Audio speed">' +
                [0.85, 1.0, 1.15].map(r => '<button type="button" class="sp-speed-btn ' + (state.ttsRate === r ? 'is-on' : '') + '" data-set-rate="' + r + '">' + (r === 0.85 ? '0.85×' : r === 1.0 ? '1×' : '1.15×') + '</button>').join('') +
                '</div>' : '') +
            '<button type="button" class="sp-btn is-ghost is-sm" data-toggle-sound>' + (state.soundOn ? 'Beep: On' : 'Beep: Off') + '</button>' +
            '</div></div>' +
            dotsHtml +
            '<p style="margin:0 0 8px;font-size:13px;color:var(--ap-muted)">' + esc(part.instructions) + '</p>' +
            '<div class="sp-prompt-box">' + promptInner + audioControls + '</div>' +
            '<div class="sp-recorder">' +
            '<div class="sp-rec-top">' +
            '<div class="sp-ring-wrap"><svg viewBox="0 0 72 72"><circle cx="36" cy="36" r="30" fill="none" stroke="#E2E8F0" stroke-width="6"></circle>' +
            '<circle id="sp-ring-fg" cx="36" cy="36" r="30" fill="none" stroke="' + ringColor + '" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' + dashOffset.toFixed(1) + '"></circle></svg>' +
            '<span id="sp-ring-num" class="sp-ring-num">' + state.remainingSec + 's</span></div>' +
            '<div class="sp-rec-info"><div class="sp-rec-status"><span class="sp-rec-dot ' + (state.phase === 'speaking' ? 'is-live' : state.phase === 'prep' ? 'is-prep' : '') + '"></span><span>' + esc(statusLabel) + '</span></div>' +
            '<div class="sp-meter"><div id="sp-meter-fill" class="sp-meter-fill"></div></div></div></div>' +
            '<div class="sp-rec-actions">' +
            (state.phase === 'idle' || state.phase === 'done'
                ? (part.prepSec > 0
                    ? '<button type="button" class="sp-btn is-primary" data-start-prep>Start ' + part.prepSec + 's Prep → ' + part.speakSec + 's Speak</button>' +
                      '<button type="button" class="sp-btn is-rec" data-start-speak>Record Now (' + part.speakSec + 's)</button>'
                    : '<button type="button" class="sp-btn is-rec" data-start-speak>● Record &amp; Speak (' + part.speakSec + 's)</button>')
                : '<button type="button" class="sp-btn is-rec" data-stop-speak>■ Stop now</button>') +
            (state.phase === 'done' ? '<button type="button" class="sp-btn is-ghost" data-reset-item>Retry prompt</button>' : '') +
            '</div>' +
            micNotice +
            playbackHtml +
            '</div>' +
            '<details class="sp-details"><summary>Model Spoken Response &amp; Coaching Tip</summary>' +
            '<div class="sp-details-body"><p style="margin:0 0 8px"><strong>Model response:</strong> ' + esc(item.model) + '</p>' +
            '<p style="margin:0;color:var(--sp-accent-ink)"><strong>Tip:</strong> ' + esc(item.tip) + '</p>' + keyFactsHtml + '</div></details>' +
            rubricHtml +
            '<div class="sp-nav-row">' +
            '<button type="button" class="sp-btn is-ghost" data-prev-item ' + (idx === 0 ? 'disabled' : '') + '>← Previous</button>' +
            (idx === total - 1
                ? (isMock ? '<button type="button" class="sp-btn is-ok" data-finish-mock>Finish Mini-Mock →</button>'
                    : '<button type="button" class="sp-btn is-ok" data-go-home>Done with ' + esc(part.code) + '</button>')
                : '<button type="button" class="sp-btn is-primary" data-next-item>Next prompt →</button>') +
            '</div></section>';
    }

    function renderMockDone() {
        const vals = Object.values(state.mockScores);
        const avg = vals.length
            ? Math.round((vals.reduce((s, x) => s + x.fluency + x.pronunciation + x.grammar + x.structure, 0) / vals.length) * 10) / 10
            : 0;
        const cefr = vals.length ? cefrFromScore(avg) : null;
        return '<button type="button" class="sp-back" data-go-home>← Back to all 6 parts</button>' +
            '<section class="sp-cefr-card">' +
            '<span class="sp-cefr-pill">Mini-Mock Complete</span>' +
            '<h1 class="ap-title" style="color:#fff;margin-top:10px">' + (cefr ? 'Band ' + cefr.band + ' · ' + avg + ' / 20' : '12-Item Mini-Mock Finished') + '</h1>' +
            '<p class="sp-cefr-sub">' + (cefr ? esc(cefr.label) + ' (Estimated Versant range: ' + cefr.versant + '). Scored ' + vals.length + ' of ' + state.mockQueue.length + ' prompts.'
                : 'You completed all 12 prompts. Score prompts using the 4-dimension rubric next time to generate your CEFR readiness band.') + '</p>' +
            '</section>' +
            '<div class="ap-card"><div style="display:flex;flex-wrap:wrap;gap:10px">' +
            '<button type="button" class="sp-btn is-primary" data-start-mock>Run Another Mini-Mock</button>' +
            '<button type="button" class="sp-btn is-ghost" data-go-home>Practise Individual Parts</button>' +
            '</div></div>';
    }

    function render() {
        const app = root.document.getElementById('sp-app');
        if (!app || !state.data) return;
        if (state.view === 'part' || state.view === 'mock') app.innerHTML = renderDrillStage();
        else if (state.view === 'mock-done') app.innerHTML = renderMockDone();
        else app.innerHTML = renderHome();
    }

    function startMock() {
        const queue = [];
        state.data.parts.forEach(part => {
            const shuffled = part.items.slice().sort(() => Math.random() - 0.5);
            shuffled.slice(0, 2).forEach(item => queue.push({ part, item }));
        });
        state.mockQueue = queue;
        state.mockIdx = 0;
        state.mockScores = {};
        state.view = 'mock';
        resetItemState(queue[0].part, queue[0].item);
        render();
        if (root.scrollTo) root.scrollTo(0, 0);
    }

    function onClick(ev) {
        const btn = ev.target.closest ? ev.target.closest('button') : null;
        if (!btn) return;
        if (btn.hasAttribute('data-go-home')) {
            stopTTS(); stopTimer(); stopRecordingOnly();
            state.view = 'home';
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
            return;
        }
        if (btn.hasAttribute('data-open-part')) {
            const pid = btn.getAttribute('data-open-part');
            const part = state.data.parts.find(p => p.id === pid);
            if (part) {
                state.partId = pid;
                state.itemIdx = 0;
                state.view = 'part';
                resetItemState(part, part.items[0]);
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
            }
            return;
        }
        if (btn.hasAttribute('data-start-mock')) {
            startMock();
            return;
        }
        const ctx = currentContext();
        if (!ctx) return;

        if (btn.hasAttribute('data-play-tts')) {
            speakText(ctx.item.audioText || ctx.item.prompt);
            return;
        }
        if (btn.hasAttribute('data-stop-tts')) {
            stopTTS();
            render();
            return;
        }
        if (btn.hasAttribute('data-reveal-script')) {
            state.scriptRevealed = true;
            render();
            return;
        }
        if (btn.hasAttribute('data-set-rate')) {
            state.ttsRate = Number(btn.getAttribute('data-set-rate')) || 1.0;
            render();
            return;
        }
        if (btn.hasAttribute('data-toggle-sound')) {
            state.soundOn = !state.soundOn;
            render();
            return;
        }
        if (btn.hasAttribute('data-start-prep')) {
            startPrepThenSpeak();
            return;
        }
        if (btn.hasAttribute('data-start-speak')) {
            beginSpeakingPhase();
            return;
        }
        if (btn.hasAttribute('data-stop-speak')) {
            finishSpeakingPhase();
            return;
        }
        if (btn.hasAttribute('data-reset-item')) {
            resetItemState(ctx.part, ctx.item);
            render();
            return;
        }
        if (btn.hasAttribute('data-rate-dim')) {
            const dim = btn.getAttribute('data-rate-dim');
            const val = Number(btn.getAttribute('data-rate-val'));
            state.draftRubric[dim] = val;
            render();
            return;
        }
        if (btn.hasAttribute('data-save-score')) {
            const entry = Object.assign({ at: Date.now() }, state.draftRubric);
            if (state.store) {
                state.store.update(d => {
                    d.scores = d.scores || {};
                    d.scores[ctx.item.id] = entry;
                    return d;
                });
            }
            if (ctx.isMock) state.mockScores[ctx.item.id] = entry;
            render();
            return;
        }
        if (btn.hasAttribute('data-jump-item') && !ctx.isMock) {
            state.itemIdx = Number(btn.getAttribute('data-jump-item'));
            resetItemState(ctx.part, ctx.part.items[state.itemIdx]);
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
            return;
        }
        if (btn.hasAttribute('data-prev-item') && ctx.idx > 0) {
            if (ctx.isMock) {
                state.mockIdx -= 1;
                const next = state.mockQueue[state.mockIdx];
                resetItemState(next.part, next.item);
            } else {
                state.itemIdx -= 1;
                resetItemState(ctx.part, ctx.part.items[state.itemIdx]);
            }
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
            return;
        }
        if (btn.hasAttribute('data-next-item') && ctx.idx < ctx.total - 1) {
            if (ctx.isMock) {
                state.mockIdx += 1;
                const next = state.mockQueue[state.mockIdx];
                resetItemState(next.part, next.item);
            } else {
                state.itemIdx += 1;
                resetItemState(ctx.part, ctx.part.items[state.itemIdx]);
            }
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
            return;
        }
        if (btn.hasAttribute('data-finish-mock')) {
            stopTTS(); stopTimer(); stopRecordingOnly();
            state.view = 'mock-done';
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
        }
    }

    async function fetchDrills() {
        for (const url of [DATA_URL, REL_DATA_URL]) {
            try {
                const res = await root.fetch(url, { cache: 'no-cache' });
                if (res.ok) return await res.json();
            } catch (_) { /* next */ }
        }
        throw new Error('Could not load drills.json');
    }

    async function start() {
        const app = root.document.getElementById('sp-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        try {
            const data = await fetchDrills();
            await allowed;
            state.data = data;
            state.store = createStore();
            if (root.speechSynthesis && typeof root.speechSynthesis.getVoices === 'function') {
                root.speechSynthesis.getVoices();
            }
            root.document.addEventListener('click', onClick);
            render();
        } catch (_) {
            if (app) app.innerHTML = '<div class="ap-card sp-empty">Could not load the spoken drills. Check your connection and refresh.</div>';
        }
    }

    return { start, cefrFromScore, TOOL_ID };
});
