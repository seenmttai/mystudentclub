/**
 * MSC CA Fresher Program: AI Interview Bot (/msc-ca-fresher-program/ai-interview-bot/).
 * Works 100% offline/zero-API via deterministic synonym-cluster concept matcher, STAR structure analyser,
 * filler-word & spoken-length engine, Web Speech API (SpeechRecognition + SpeechSynthesis),
 * live timer, instant scorecard, adaptive follow-up probe, session report card & transcript download.
 * Also supports clean optional upgrade via window.MSCFresherInterviewConfig = { workerUrl: '...' }.
 *
 * Browser: window.MSCFresherInterviewBot.start(). Node (tests): require('./scripts/fresher-ai-interview.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherInterviewBot = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const TOOL = 'ai-interview-bot';
    const DATA_URL = '/msc-ca-fresher-program/ai-interview-bot/question-bank.json';
    const FALLBACK_KEY = 'msc.fresher.ai-interview-bot.fallback';

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    const STRUCT_CUES = [
        'first', 'second', 'third', 'finally', 'because', 'therefore', 'for example', 'for instance',
        'specifically', 'however', 'whereas', 'compared to', 'result', 'step', 'on day', 'start with',
    ];

    // ---------------- Pure Deterministic Evaluation Engine ----------------

    function wordCount(text) {
        const cleaned = String(text || '').trim();
        return cleaned ? cleaned.split(/\s+/).length : 0;
    }

    function detectFillers(text, fillerList) {
        const low = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9'\s-]/g, ' ') + ' ';
        const found = [];
        let total = 0;
        (fillerList || []).forEach(f => {
            const needle = f.toLowerCase().trim();
            if (!needle) return;
            const re = new RegExp('\\b' + needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g');
            const matches = low.match(re);
            if (matches && matches.length) {
                total += matches.length;
                found.push({ word: f, count: matches.length });
            }
        });
        return { total, found };
    }

    function evaluateAnswer(questionObj, answerText, elapsedSec, bankMeta) {
        const raw = String(answerText || '').trim();
        const low = raw.toLowerCase();
        const wc = wordCount(raw);
        const concepts = questionObj.key_concepts || [];
        const matched = [];
        const missed = [];

        concepts.forEach(c => {
            const hit = (c.terms || []).some(term => {
                const t = String(term).toLowerCase();
                return low.includes(t);
            });
            if (hit) matched.push(c.label);
            else missed.push(c.label);
        });

        // 1. Technical / Key Concept Coverage (0–40)
        const conceptRatio = concepts.length ? (matched.length / concepts.length) : 1;
        const conceptScore = wc < 8 ? 0 : Math.round(conceptRatio * 40);

        // 2. Structure & Clarity (0–25)
        let structScore = 0;
        let starReport = null;
        if (wc >= 15) {
            const sentences = raw.split(/[.!?]+/).filter(s => s.trim().length > 4).length;
            const cueHits = STRUCT_CUES.filter(c => low.includes(c)).length;
            const hasNumbers = /\d/.test(raw);
            structScore = Math.min(25,
                (sentences >= 2 ? 8 : 4) +
                Math.min(9, cueHits * 3) +
                (hasNumbers ? 4 : 0) +
                (wc >= 40 ? 4 : 0)
            );
        }
        if (questionObj.requires_star && bankMeta && bankMeta.star_markers) {
            const sm = bankMeta.star_markers;
            const hasS = (sm.situation || []).some(w => low.includes(w));
            const hasA = (sm.action || []).some(w => low.includes(w));
            const hasR = (sm.result || []).some(w => low.includes(w));
            starReport = { situation: hasS, action: hasA, result: hasR };
            const starPts = (hasS ? 8 : 0) + (hasA ? 9 : 0) + (hasR ? 8 : 0);
            structScore = Math.round((structScore + starPts) / 2);
        }

        // 3. Spoken Length & Pacing (0–20)
        const [minW, maxW] = questionObj.ideal_words || [45, 145];
        let lengthScore = 0;
        let lengthFeedback = '';
        if (wc < 15) {
            lengthScore = 3;
            lengthFeedback = 'Too brief (' + wc + ' words). Aim for ' + minW + '–' + maxW + ' words with concrete proof.';
        } else if (wc < minW) {
            lengthScore = Math.round(12 * (wc / minW));
            lengthFeedback = 'Slightly short (' + wc + ' words). Expand slightly to hit ' + minW + '–' + maxW + ' words.';
        } else if (wc <= maxW + 25) {
            lengthScore = 20;
            lengthFeedback = 'Crisp spoken length (' + wc + ' words, ' + Math.round(elapsedSec || 0) + 's).';
        } else {
            lengthScore = 13;
            lengthFeedback = 'A bit long (' + wc + ' words). Panels tune out after ~90 seconds — tighten filler sentences.';
        }

        // 4. Filler Words & Crisp Delivery (0–15)
        const fillers = detectFillers(raw, (bankMeta && bankMeta.filler_words) || []);
        const fillerScore = wc < 10 ? 5 : Math.max(0, 15 - fillers.total * 3);

        const totalScore = Math.min(100, Math.max(0, conceptScore + structScore + lengthScore + fillerScore));
        const band = totalScore >= 80 ? 'Interview-Ready'
            : totalScore >= 62 ? 'Strong Foundation'
                : totalScore >= 42 ? 'Needs Tightening'
                    : 'Rehearse Again';

        const probe = conceptRatio >= 0.65 ? questionObj.followup_strong : questionObj.followup_weak;

        return {
            totalScore,
            band,
            dimensions: {
                concepts: { score: conceptScore, max: 40 },
                structure: { score: structScore, max: 25 },
                pacing: { score: lengthScore, max: 20 },
                delivery: { score: fillerScore, max: 15 },
            },
            wordCount: wc,
            elapsedSec: Math.round(elapsedSec || 0),
            matched,
            missed,
            fillers,
            starReport,
            lengthFeedback,
            probe,
        };
    }

    function pickSessionQuestions(bank, modeId, domainId) {
        let pool = [];
        let limit = 8;
        if (modeId === 'screening') { pool = bank.banks.screening || []; limit = 6; }
        else if (modeId === 'hr-panel') { pool = bank.banks['hr-panel'] || []; limit = 8; }
        else if (modeId === 'campus-pressure') { pool = bank.banks['campus-pressure'] || []; limit = 8; }
        else if (modeId === 'domain-tech') {
            pool = (bank.banks.domains && bank.banks.domains[domainId]) || (bank.banks.domains && bank.banks.domains.sa) || [];
            limit = 8;
        }
        // Keep Question 1 anchored (TMAY / core opener), shuffle rest gently for variety
        if (pool.length <= limit) return pool.slice();
        const head = pool[0];
        const rest = pool.slice(1);
        for (let i = rest.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = rest[i]; rest[i] = rest[j]; rest[j] = tmp;
        }
        return [head].concat(rest.slice(0, limit - 1));
    }

    function buildTranscriptText(session) {
        const lines = [
            'MSC CA FRESHER PROGRAM — MOCK INTERVIEW REPORT CARD',
            '====================================================',
            'Mode: ' + session.modeTitle + (session.domainName ? ' (' + session.domainName + ')' : ''),
            'Date: ' + new Date(session.finishedAt || Date.now()).toLocaleString('en-IN'),
            'Overall Score: ' + session.avgScore + '/100 (' + session.grade + ')',
            '',
        ];
        (session.turns || []).forEach((t, idx) => {
            lines.push('Q' + (idx + 1) + ': ' + t.question.question);
            lines.push('Your Answer (' + t.eval.wordCount + ' words, ' + t.eval.elapsedSec + 's):');
            lines.push(t.answer);
            lines.push('Score: ' + t.eval.totalScore + '/100 | Matched: ' + (t.eval.matched.join(', ') || 'None') + ' | Missed: ' + (t.eval.missed.join(', ') || 'None'));
            if (t.probeAnswer) {
                lines.push('Follow-up Probe: ' + t.eval.probe);
                lines.push('Your Follow-up: ' + t.probeAnswer);
            }
            lines.push("Padam's Spoken Model Answer:");
            lines.push(t.question.model_answer);
            lines.push('----------------------------------------------------');
        });
        lines.push('Want company-specific interview questions? Visit https://www.mystudentclub.com/ca-resource');
        return lines.join('\n');
    }

    // Optional live Worker hook (zero cost by default; only runs if explicitly configured)
    async function evaluateWithOptionalWorker(questionObj, answerText, elapsedSec, bankMeta) {
        const localEval = evaluateAnswer(questionObj, answerText, elapsedSec, bankMeta);
        const cfg = root.MSCFresherInterviewConfig;
        if (!cfg || !cfg.workerUrl) return localEval;
        try {
            const resp = await fetch(cfg.workerUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ question: questionObj.question, answer: answerText, concepts: questionObj.key_concepts }),
            });
            if (!resp.ok) return localEval;
            const live = await resp.json();
            if (live && typeof live.totalScore === 'number') return Object.assign({}, localEval, live);
        } catch (_) {}
        return localEval;
    }

    // ---------------- Storage Adapter ----------------

    function createAdapter() {
        const prog = root.MSCArticleshipProgress || null;
        if (prog && typeof prog.open === 'function') {
            let myDomain = null;
            try { myDomain = prog.getMyDomain(); } catch (_) {}
            const store = prog.open(TOOL, { defaults: { history: [] } });
            return {
                get: () => store.get(),
                update: fn => store.update(fn),
                myDomain: myDomain || 'sa',
            };
        }
        let mem = { history: [] };
        try {
            const raw = root.localStorage && root.localStorage.getItem(FALLBACK_KEY);
            if (raw) mem = Object.assign({ history: [] }, JSON.parse(raw));
        } catch (_) {}
        return {
            get: () => JSON.parse(JSON.stringify(mem)),
            update: fn => {
                const copy = JSON.parse(JSON.stringify(mem));
                mem = fn(copy) || copy;
                try { if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(mem)); } catch (_) {}
                return mem;
            },
            myDomain: 'sa',
        };
    }

    // ---------------- Browser UI Controller ----------------

    function formatClock(sec) {
        const s = Math.max(0, Math.floor(sec || 0));
        return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    }

    function start() {
        const mount = root.document && root.document.getElementById('ib-app');
        if (!mount) return;
        const gate = root.MSCArticleshipGate;
        const gateReady = gate && typeof gate.protect === 'function'
            ? gate.protect()
            : (root.document.documentElement.classList.remove('ap-gated'), Promise.resolve({ state: 'allow' }));

        const adapter = createAdapter();
        const SpeechRec = root.SpeechRecognition || root.webkitSpeechRecognition || null;
        const synth = root.speechSynthesis || null;

        let bank = null;
        let state = {
            screen: 'lobby',        // 'lobby' | 'interview' | 'report'
            selectedMode: 'screening',
            selectedDomain: adapter.myDomain || 'sa',
            ttsOn: Boolean(synth),
            questions: [],
            qIdx: 0,
            turns: [],
            currentAnswer: '',
            currentEval: null,
            showProbeBox: false,
            probeAnswer: '',
            elapsedSec: 0,
            recording: false,
            micNotice: '',
            finishedSession: null,
        };

        let timerHandle = null;
        let recInstance = null;

        function stopTimer() {
            if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
        }
        function startTimer() {
            stopTimer();
            state.elapsedSec = 0;
            timerHandle = setInterval(() => {
                state.elapsedSec += 1;
                const el = root.document.getElementById('ib-timer');
                if (el && state.questions[state.qIdx]) {
                    const ideal = state.questions[state.qIdx].ideal_seconds || 60;
                    el.textContent = formatClock(state.elapsedSec) + ' / ' + ideal + 's target';
                    el.classList.toggle('is-over', state.elapsedSec > ideal + 25);
                }
            }, 1000);
        }

        function stopVoice() {
            if (recInstance) { try { recInstance.stop(); } catch (_) {} recInstance = null; }
            state.recording = false;
        }

        function speakText(text) {
            if (!state.ttsOn || !synth) return;
            try {
                synth.cancel();
                const u = new SpeechSynthesisUtterance(String(text || ''));
                u.lang = 'en-IN';
                u.rate = 0.98;
                const voices = synth.getVoices ? synth.getVoices() : [];
                const indian = voices.find(v => /en-IN/i.test(v.lang)) || voices.find(v => /en/i.test(v.lang));
                if (indian) u.voice = indian;
                synth.speak(u);
            } catch (_) {}
        }

        function toggleMic(targetField) {
            if (!SpeechRec) {
                state.micNotice = 'Voice recognition is not supported on this browser — type your spoken answer cleanly below.';
                render();
                return;
            }
            if (state.recording) {
                stopVoice();
                render();
                return;
            }
            try {
                if (synth) synth.cancel();
                const rec = new SpeechRec();
                rec.lang = 'en-IN';
                rec.continuous = true;
                rec.interimResults = true;
                const baseText = targetField === 'probe' ? state.probeAnswer : state.currentAnswer;
                let finalChunk = baseText ? baseText.trim() + ' ' : '';

                rec.onresult = ev => {
                    let interim = '';
                    for (let i = ev.resultIndex; i < ev.results.length; i++) {
                        const seg = ev.results[i][0].transcript;
                        if (ev.results[i].isFinal) finalChunk += seg + ' ';
                        else interim += seg;
                    }
                    const combined = (finalChunk + interim).trim();
                    if (targetField === 'probe') {
                        state.probeAnswer = combined;
                        const ta = root.document.getElementById('ib-probe-ta');
                        if (ta) ta.value = combined;
                    } else {
                        state.currentAnswer = combined;
                        const ta = root.document.getElementById('ib-answer-ta');
                        if (ta) ta.value = combined;
                        const wm = root.document.getElementById('ib-word-meta');
                        if (wm) wm.textContent = wordCount(combined) + ' words spoken';
                    }
                };
                rec.onerror = () => {
                    state.recording = false;
                    state.micNotice = 'Mic unavailable or permission denied — continue cleanly by typing below.';
                    render();
                };
                rec.onend = () => {
                    if (state.recording) { state.recording = false; render(); }
                };
                recInstance = rec;
                state.recording = true;
                state.micNotice = '';
                rec.start();
                render();
            } catch (_) {
                state.recording = false;
                state.micNotice = 'Could not access microphone — type your spoken answer below.';
                render();
            }
        }

        function launchSession() {
            stopVoice();
            const modeMeta = bank.modes.find(m => m.id === state.selectedMode) || bank.modes[0];
            const domMeta = state.selectedMode === 'domain-tech'
                ? bank.domains.find(d => d.id === state.selectedDomain)
                : null;
            state.questions = pickSessionQuestions(bank, state.selectedMode, state.selectedDomain);
            state.qIdx = 0;
            state.turns = [];
            state.currentAnswer = '';
            state.currentEval = null;
            state.showProbeBox = false;
            state.probeAnswer = '';
            state.micNotice = '';
            state.modeTitle = modeMeta.title;
            state.domainName = domMeta ? domMeta.name : '';
            state.screen = 'interview';
            startTimer();
            render();
            if (state.questions[0]) speakText(state.questions[0].question);
        }

        function finishSession() {
            stopTimer();
            stopVoice();
            if (synth) try { synth.cancel(); } catch (_) {}
            const turns = state.turns;
            const avg = turns.length ? Math.round(turns.reduce((a, t) => a + t.eval.totalScore, 0) / turns.length) : 0;
            const grade = avg >= 80 ? 'Interview-Ready' : (avg >= 62 ? 'Strong Foundation' : (avg >= 42 ? 'Needs Tightening' : 'Rehearse Again'));
            const summary = {
                id: 'sess-' + Date.now(),
                modeId: state.selectedMode,
                modeTitle: state.modeTitle,
                domainName: state.domainName,
                avgScore: avg,
                grade,
                count: turns.length,
                finishedAt: Date.now(),
                turns,
            };
            state.finishedSession = summary;
            adapter.update(s => {
                s.history = s.history || [];
                s.history.unshift({
                    id: summary.id,
                    modeTitle: summary.modeTitle,
                    domainName: summary.domainName,
                    avgScore: summary.avgScore,
                    grade: summary.grade,
                    count: summary.count,
                    date: new Date().toISOString().slice(0, 10),
                });
                s.history = s.history.slice(0, 15);
                return s;
            });
            state.screen = 'report';
            render();
        }

        function renderLobby() {
            const hist = (adapter.get().history || []);
            const modeCards = bank.modes.map(m =>
                '<button type="button" class="ib-mode-card' + (state.selectedMode === m.id ? ' is-selected' : '') + '" data-mode="' + esc(m.id) + '">' +
                '<span class="ib-mode-badge">' + esc(m.badge) + '</span>' +
                '<h2>' + esc(m.title) + '</h2>' +
                '<p>' + esc(m.desc) + '</p>' +
                '</button>'
            ).join('');

            const domSelect = state.selectedMode === 'domain-tech'
                ? '<div class="ib-field"><label for="ib-dom-select">Pick Your CA Fresher Domain (All 18 Available)</label>' +
                  '<select class="ib-select" id="ib-dom-select">' +
                  bank.domains.map(d => '<option value="' + esc(d.id) + '"' + (d.id === state.selectedDomain ? ' selected' : '') + '>' + esc(d.name) + ' (' + esc(d.group) + ')</option>').join('') +
                  '</select></div>'
                : '';

            const histHtml = hist.length
                ? '<section style="margin-top:20px;"><h2 class="ap-h2" style="margin-top:0;">Recent Mock Sessions</h2><div class="ib-history-grid">' +
                  hist.map(h =>
                      '<div class="ib-hist-row"><div><b>' + esc(h.modeTitle) + (h.domainName ? ' · ' + esc(h.domainName) : '') + '</b>' +
                      '<span style="display:block;font-size:12px;color:#64748b;">' + esc(h.date) + ' · ' + h.count + ' questions</span></div>' +
                      '<span class="ib-mode-badge">' + h.avgScore + '/100 · ' + esc(h.grade) + '</span></div>'
                  ).join('') + '</div></section>'
                : '';

            return (
                '<div>' +
                '<p class="ib-day">Day 6 · Interviews</p>' +
                '<h1 class="ap-title">AI Interview <span class="ap-mark">Bot</span></h1>' +
                '<p class="ap-lede">' + esc(bank.subtitle) + '</p>' +
                '<div class="ib-callout">' +
                '<div><strong>' + esc(bank.ca_resource_title) + '</strong><p>' + esc(bank.ca_resource_body) + '</p></div>' +
                '<a class="ib-callout-cta" href="' + esc(bank.ca_resource_url) + '" target="_blank" rel="noopener">Open Company Questions →</a>' +
                '</div>' +

                '<div class="ib-modes">' + modeCards + '</div>' +

                '<div class="ib-setup-box">' +
                domSelect +
                '<div class="ib-toggles-row">' +
                (synth ? '<label class="ib-switch"><input type="checkbox" id="ib-tts-toggle"' + (state.ttsOn ? ' checked' : '') + '> Read interviewer questions aloud (Voice TTS)</label>' : '') +
                '<span style="font-size:12.5px;color:#64748b;">' + (SpeechRec ? '🎙️ Voice input + typing ready' : '⌨️ Clean text practice ready') + ' · ' + bank.stats.total_questions + ' CA fresher questions loaded</span>' +
                '</div>' +
                '<div><button type="button" class="ib-btn is-teal" id="ib-start-btn" style="width:100%;">Start Mock Interview →</button></div>' +
                '</div>' +
                histHtml +
                '</div>'
            );
        }

        function renderInterview() {
            const qObj = state.questions[state.qIdx];
            if (!qObj) return '';
            const total = state.questions.length;
            const ideal = qObj.ideal_seconds || 60;
            const [minW, maxW] = qObj.ideal_words || [45, 145];
            const ev = state.currentEval;

            let evalHtml = '';
            if (ev) {
                const circCls = ev.totalScore >= 75 ? ' is-great' : (ev.totalScore < 50 ? ' is-low' : '');
                const tags = ev.matched.map(m => '<span class="ib-ctag is-hit">✓ ' + esc(m) + '</span>')
                    .concat(ev.missed.map(m => '<span class="ib-ctag is-miss">○ Missed: ' + esc(m) + '</span>')).join('');
                const starHtml = ev.starReport
                    ? '<div style="font-size:13px;"><b>STAR Check:</b> ' +
                      '<span class="ib-ctag ' + (ev.starReport.situation ? 'is-hit' : 'is-miss') + '">' + (ev.starReport.situation ? '✓' : '○') + ' Situation</span> ' +
                      '<span class="ib-ctag ' + (ev.starReport.action ? 'is-hit' : 'is-miss') + '">' + (ev.starReport.action ? '✓' : '○') + ' Action</span> ' +
                      '<span class="ib-ctag ' + (ev.starReport.result ? 'is-hit' : 'is-miss') + '">' + (ev.starReport.result ? '✓' : '○') + ' Result</span></div>'
                    : '';
                const fillerNote = ev.fillers.total > 0
                    ? 'Detected ' + ev.fillers.total + ' filler word' + (ev.fillers.total > 1 ? 's' : '') + ': ' + ev.fillers.found.map(f => '"' + f.word + '" (' + f.count + ')').join(', ')
                    : 'Zero verbal filler clutter detected — crisp delivery!';

                evalHtml =
                    '<div class="ib-scorecard">' +
                    '<div class="ib-score-head">' +
                    '<div class="ib-score-circle' + circCls + '">' + ev.totalScore + '</div>' +
                    '<div><strong style="font-size:18px;color:#06152F;">' + esc(ev.band) + '</strong>' +
                    '<p style="margin:3px 0 0;font-size:13.5px;color:#475569;">' + esc(ev.lengthFeedback) + ' · ' + esc(fillerNote) + '</p></div>' +
                    '</div>' +

                    '<div class="ib-dims">' +
                    '<div class="ib-dim"><span>Key Concepts</span><b>' + ev.dimensions.concepts.score + '/' + ev.dimensions.concepts.max + '</b></div>' +
                    '<div class="ib-dim"><span>Structure</span><b>' + ev.dimensions.structure.score + '/' + ev.dimensions.structure.max + '</b></div>' +
                    '<div class="ib-dim"><span>Length &amp; Pace</span><b>' + ev.dimensions.pacing.score + '/' + ev.dimensions.pacing.max + '</b></div>' +
                    '<div class="ib-dim"><span>Crisp Delivery</span><b>' + ev.dimensions.delivery.score + '/' + ev.dimensions.delivery.max + '</b></div>' +
                    '</div>' +

                    '<div><p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;">Technical &amp; Rubric Concept Coverage</p>' +
                    '<div class="ib-concept-list">' + tags + '</div></div>' +
                    starHtml +

                    '<div class="ib-probe-banner"><b>Interviewer Follow-Up Probe:</b> ' + esc(ev.probe) +
                    (state.showProbeBox
                        ? '<div style="margin-top:8px;"><textarea class="ib-textarea" id="ib-probe-ta" style="min-height:74px;" placeholder="Type or speak your quick 20-second response to this follow-up...">' + esc(state.probeAnswer) + '</textarea></div>'
                        : '<div style="margin-top:8px;"><button type="button" class="ib-btn" id="ib-open-probe" style="min-height:34px;font-size:12.5px;padding:4px 12px;">Answer Follow-Up Probe</button></div>') +
                    '</div>' +

                    '<div class="ib-model-box"><h4>Padam\'s Spoken Model Answer</h4>' + esc(qObj.model_answer) + '</div>' +
                    '<div class="ib-tip"><b>Mentor Tip:</b> ' + esc(qObj.padam_tip) + '</div>' +

                    '<div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;">' +
                    '<button type="button" class="ib-btn" id="ib-retry-q">Re-record / Retry Question</button>' +
                    '<button type="button" class="ib-btn is-teal" id="ib-next-q">' + (state.qIdx + 1 < total ? 'Next Question (' + (state.qIdx + 2) + '/' + total + ') →' : 'View Final Report Card →') + '</button>' +
                    '</div>' +
                    '</div>';
            }

            return (
                '<div>' +
                '<div class="ib-room-bar">' +
                '<div class="ib-room-pills">' +
                '<span class="ib-room-pill">' + esc(state.modeTitle) + (state.domainName ? ' · ' + esc(state.domainName) : '') + '</span>' +
                '<span class="ib-room-pill">Q ' + (state.qIdx + 1) + ' of ' + total + '</span>' +
                '</div>' +
                '<div class="ib-room-pills">' +
                '<span class="ib-timer" id="ib-timer">' + formatClock(state.elapsedSec) + ' / ' + ideal + 's target</span>' +
                (synth ? '<button type="button" class="ib-room-pill" id="ib-toggle-tts-live" style="border:0;color:#fff;cursor:pointer;">' + (state.ttsOn ? '🔊 Voice On' : '🔇 Muted') + '</button>' : '') +
                '<button type="button" class="ib-room-pill" id="ib-quit-room" style="border:0;color:#fff;cursor:pointer;">Exit</button>' +
                '</div></div>' +

                '<div class="ib-interviewer">' +
                '<div class="ib-q-meta"><span class="ib-q-diff">' + esc(qObj.difficulty) + '</span>' +
                '<span>Target: ~' + ideal + ' sec (' + minW + '–' + maxW + ' words)</span>' +
                (qObj.requires_star ? '<span class="ib-q-diff" style="background:#fef3c7;color:#92400e;">STAR Story</span>' : '') +
                (synth ? '<button type="button" class="ib-btn" id="ib-replay-q" style="min-height:28px;padding:2px 10px;font-size:12px;margin-left:auto;">▶ Replay Audio</button>' : '') +
                '</div>' +
                '<h2 class="ib-q-text">' + esc(qObj.question) + '</h2>' +
                '</div>' +

                (!ev
                    ? '<div class="ib-composer">' +
                      '<div class="ib-mic-bar">' +
                      '<button type="button" class="ib-mic-btn' + (state.recording ? ' is-rec' : '') + '" id="ib-mic-btn">' +
                      (state.recording ? '⏹ Stop Recording' : '🎙️ Speak Your Answer') + '</button>' +
                      '<span class="ib-word-meta" id="ib-word-meta">' + wordCount(state.currentAnswer) + ' words</span>' +
                      '</div>' +
                      (state.micNotice ? '<p style="margin:0;font-size:12.5px;color:#b45309;">' + esc(state.micNotice) + '</p>' : '') +
                      '<textarea class="ib-textarea" id="ib-answer-ta" placeholder="Speak with the mic button above or type your spoken answer here just as you would say it in the interview room...">' + esc(state.currentAnswer) + '</textarea>' +
                      '<div class="ib-compose-foot">' +
                      '<button type="button" class="ib-btn" id="ib-skip-q">Skip Question</button>' +
                      '<button type="button" class="ib-btn is-teal" id="ib-submit-ans">Submit &amp; Score Answer →</button>' +
                      '</div></div>'
                    : evalHtml) +
                '</div>'
            );
        }

        function renderReport() {
            const s = state.finishedSession;
            if (!s) return '';
            const allMissed = [];
            let totalFillers = 0;
            s.turns.forEach(t => {
                totalFillers += t.eval.fillers.total;
                t.eval.missed.forEach(m => allMissed.push(m));
            });

            const turnCards = s.turns.map((t, idx) =>
                '<div class="ib-rep-item">' +
                '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:6px;">' +
                '<strong style="font-size:15px;color:#06152F;">Q' + (idx + 1) + '. ' + esc(t.question.question) + '</strong>' +
                '<span class="ib-mode-badge">' + t.eval.totalScore + '/100</span></div>' +
                '<p style="margin:4px 0;font-size:13.5px;color:#334155;"><b>Your answer (' + t.eval.wordCount + 'w, ' + t.eval.elapsedSec + 's):</b> ' + esc(t.answer) + '</p>' +
                '<div class="ib-model-box" style="margin-top:8px;"><h4>Padam\'s Model Answer</h4>' + esc(t.question.model_answer) + '</div>' +
                '</div>'
            ).join('');

            return (
                '<div>' +
                '<p class="ib-day">Mock Interview Complete</p>' +
                '<h1 class="ap-title">Session <span class="ap-mark">Report Card</span></h1>' +

                '<div class="ib-scorecard" style="margin:14px 0;">' +
                '<div class="ib-score-head">' +
                '<div class="ib-score-circle' + (s.avgScore >= 75 ? ' is-great' : (s.avgScore < 50 ? ' is-low' : '')) + '">' + s.avgScore + '</div>' +
                '<div><strong style="font-size:20px;color:#06152F;">' + esc(s.grade) + ' · ' + esc(s.modeTitle) + (s.domainName ? ' (' + esc(s.domainName) + ')' : '') + '</strong>' +
                '<p style="margin:4px 0 0;font-size:14px;color:#475569;">Answered ' + s.count + ' questions · Total filler words: ' + totalFillers + ' · Missed concepts to revise: ' + allMissed.length + '</p></div>' +
                '</div>' +
                (allMissed.length
                    ? '<div><p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;">Revise These Missed Concepts Next</p>' +
                      '<div class="ib-concept-list">' + [...new Set(allMissed)].slice(0, 12).map(m => '<span class="ib-ctag is-miss">' + esc(m) + '</span>').join('') + '</div></div>'
                    : '<div class="ib-tip"><b>Padam\'s Note:</b> Clean sweep — you hit every core concept across this session. Hojayega!</div>') +
                '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
                '<button type="button" class="ib-btn is-teal" id="ib-dl-transcript">Download Full Transcript (.txt)</button>' +
                '<button type="button" class="ib-btn is-navy" id="ib-new-session">Start Another Mock Round</button>' +
                '</div>' +
                '</div>' +

                '<div class="ib-callout">' +
                '<div><strong>' + esc(bank.ca_resource_title) + '</strong><p>' + esc(bank.ca_resource_body) + '</p></div>' +
                '<a class="ib-callout-cta" href="' + esc(bank.ca_resource_url) + '" target="_blank" rel="noopener">Open Company Questions →</a>' +
                '</div>' +

                '<div class="ib-report-list">' + turnCards + '</div>' +
                '</div>'
            );
        }

        function render() {
            if (!bank) return;
            if (state.screen === 'lobby') mount.innerHTML = renderLobby();
            else if (state.screen === 'interview') mount.innerHTML = renderInterview();
            else mount.innerHTML = renderReport();
        }

        mount.addEventListener('click', async e => {
            const modeBtn = e.target.closest('[data-mode]');
            if (modeBtn) { state.selectedMode = modeBtn.getAttribute('data-mode'); render(); return; }
            if (e.target.id === 'ib-start-btn') { launchSession(); return; }
            if (e.target.id === 'ib-mic-btn') { toggleMic('main'); return; }
            if (e.target.id === 'ib-replay-q') {
                const qObj = state.questions[state.qIdx];
                if (qObj) speakText(qObj.question);
                return;
            }
            if (e.target.id === 'ib-toggle-tts-live') {
                state.ttsOn = !state.ttsOn;
                if (!state.ttsOn && synth) try { synth.cancel(); } catch (_) {}
                render();
                return;
            }
            if (e.target.id === 'ib-quit-room') {
                stopTimer(); stopVoice();
                if (synth) try { synth.cancel(); } catch (_) {}
                state.screen = 'lobby';
                render();
                return;
            }
            if (e.target.id === 'ib-submit-ans') {
                const ta = root.document.getElementById('ib-answer-ta');
                if (ta) state.currentAnswer = ta.value;
                if (wordCount(state.currentAnswer) < 5) {
                    state.micNotice = 'Speak or type at least one full sentence before scoring.';
                    render();
                    return;
                }
                stopVoice();
                stopTimer();
                const qObj = state.questions[state.qIdx];
                state.currentEval = await evaluateWithOptionalWorker(qObj, state.currentAnswer, state.elapsedSec, bank);
                render();
                if (state.ttsOn && state.currentEval.probe) speakText(state.currentEval.probe);
                return;
            }
            if (e.target.id === 'ib-skip-q') {
                stopVoice();
                if (state.qIdx + 1 < state.questions.length) {
                    state.qIdx += 1;
                    state.currentAnswer = '';
                    state.currentEval = null;
                    state.showProbeBox = false;
                    state.probeAnswer = '';
                    startTimer();
                    render();
                    speakText(state.questions[state.qIdx].question);
                } else {
                    finishSession();
                }
                return;
            }
            if (e.target.id === 'ib-open-probe') {
                state.showProbeBox = true;
                render();
                return;
            }
            if (e.target.id === 'ib-retry-q') {
                state.currentEval = null;
                state.showProbeBox = false;
                state.probeAnswer = '';
                startTimer();
                render();
                return;
            }
            if (e.target.id === 'ib-next-q') {
                const probeTa = root.document.getElementById('ib-probe-ta');
                if (probeTa) state.probeAnswer = probeTa.value;
                state.turns.push({
                    question: state.questions[state.qIdx],
                    answer: state.currentAnswer,
                    eval: state.currentEval,
                    probeAnswer: state.probeAnswer.trim(),
                });
                if (state.qIdx + 1 < state.questions.length) {
                    state.qIdx += 1;
                    state.currentAnswer = '';
                    state.currentEval = null;
                    state.showProbeBox = false;
                    state.probeAnswer = '';
                    startTimer();
                    render();
                    speakText(state.questions[state.qIdx].question);
                } else {
                    finishSession();
                }
                return;
            }
            if (e.target.id === 'ib-dl-transcript' && state.finishedSession) {
                const txt = buildTranscriptText(state.finishedSession);
                const blob = new Blob([txt], { type: 'text/plain;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = root.document.createElement('a');
                a.href = url;
                a.download = 'msc-mock-interview-transcript.txt';
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                return;
            }
            if (e.target.id === 'ib-new-session') {
                state.screen = 'lobby';
                render();
            }
        });

        mount.addEventListener('change', e => {
            if (e.target.id === 'ib-dom-select') state.selectedDomain = e.target.value;
            if (e.target.id === 'ib-tts-toggle') state.ttsOn = e.target.checked;
        });

        mount.addEventListener('input', e => {
            if (e.target.id === 'ib-answer-ta') {
                state.currentAnswer = e.target.value;
                const wm = root.document.getElementById('ib-word-meta');
                if (wm) wm.textContent = wordCount(state.currentAnswer) + ' words';
            }
            if (e.target.id === 'ib-probe-ta') state.probeAnswer = e.target.value;
        });

        Promise.all([
            fetch(DATA_URL).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
            gateReady,
        ])
            .then(([json]) => { bank = json; render(); })
            .catch(() => {
                mount.innerHTML = '<div class="ap-card">Could not load the mock interview bank right now. Refresh the page and try again.</div>';
            });
    }

    return {
        TOOL,
        wordCount,
        detectFillers,
        evaluateAnswer,
        pickSessionQuestions,
        buildTranscriptText,
        start,
    };
});
