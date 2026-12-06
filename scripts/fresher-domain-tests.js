/**
 * MSC CA Fresher Program: 5.4 Domain Technical Tests
 * Tool id: 'domain-tests'
 * 200 technically airtight CA fresher MCQs across 10 core domain suites,
 * Custom Mixed Test builder, Timed 20-min Mock & Practice Mode, topic-level
 * accuracy diagnostics, Retry Wrong Questions drill, and direct Day 6 booklet links.
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherDomainTests = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/domain-technical-tests/bank.json';
    const REL_DATA_URL = './bank.json';
    const TOOL_ID = 'domain-tests';
    const FALLBACK_KEY = 'msc.fresher.domain-tests.fallback';
    const LETTERS = ['A', 'B', 'C', 'D'];

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    function fmtTime(sec) {
        const s = Math.max(0, Math.floor(sec));
        return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }

    function shuffle(arr) {
        const out = arr.slice();
        for (let i = out.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = out[i];
            out[i] = out[j];
            out[j] = tmp;
        }
        return out;
    }

    function createStore() {
        const defaults = { history: [], suiteBest: {} };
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

    function getMyDomain() {
        try {
            const P = root.MSCArticleshipProgress;
            return P && typeof P.getMyDomain === 'function' ? P.getMyDomain() : null;
        } catch (_) {
            return null;
        }
    }

    function evaluateTest(title, suiteId, questions, answers, flagged, elapsedSec, mode) {
        let correct = 0;
        let wrong = 0;
        let skipped = 0;
        const subMap = {};
        const suiteMap = {};
        const diffMap = { Core: { t: 0, c: 0 }, 'Interview-grade': { t: 0, c: 0 }, Tricky: { t: 0, c: 0 } };
        const wrongQuestions = [];

        questions.forEach((q, idx) => {
            const subKey = q.subtopic;
            if (!subMap[subKey]) subMap[subKey] = { subtopic: subKey, suiteId: q._suiteId, suiteName: q._suiteName, total: 0, correct: 0 };
            subMap[subKey].total += 1;

            if (!suiteMap[q._suiteId]) {
                suiteMap[q._suiteId] = {
                    suiteId: q._suiteId,
                    suiteName: q._suiteName,
                    bookletTitle: q._bookletTitle,
                    bookletHref: q._bookletHref,
                    total: 0,
                    correct: 0
                };
            }
            suiteMap[q._suiteId].total += 1;

            if (diffMap[q.difficulty]) diffMap[q.difficulty].t += 1;

            const pick = answers[idx];
            if (pick === undefined || pick === null) {
                skipped += 1;
            } else if (pick === q.answer) {
                correct += 1;
                subMap[subKey].correct += 1;
                suiteMap[q._suiteId].correct += 1;
                if (diffMap[q.difficulty]) diffMap[q.difficulty].c += 1;
            } else {
                wrong += 1;
                wrongQuestions.push(q);
            }
        });

        const total = questions.length;
        const attempted = correct + wrong;
        const pct = total ? Math.round((correct / total) * 100) : 0;
        const accuracy = attempted ? Math.round((correct / attempted) * 100) : 0;

        const subtopics = Object.values(subMap).map(s => Object.assign({}, s, {
            pct: Math.round((s.correct / s.total) * 100)
        })).sort((a, b) => a.pct - b.pct);

        const domains = Object.values(suiteMap).map(d => Object.assign({}, d, {
            pct: Math.round((d.correct / d.total) * 100)
        })).sort((a, b) => a.pct - b.pct);

        return {
            title,
            suiteId,
            mode,
            total,
            correct,
            wrong,
            skipped,
            attempted,
            pct,
            accuracy,
            elapsedSec: Math.max(1, Math.round(elapsedSec || 0)),
            subtopics,
            domains,
            diffMap,
            questions,
            wrongQuestions,
            answers: Object.assign({}, answers),
            flagged: Array.isArray(flagged) ? flagged.slice() : [],
            at: Date.now()
        };
    }

    let state = {
        data: null,
        store: null,
        view: 'home',         // 'home' | 'sit' | 'result'
        homeTab: 'suites',    // 'suites' | 'builder' | 'history'
        searchQuery: '',
        builder: {
            selectedSuites: ['accounting-indas', 'statutory-audit', 'direct-tax'],
            count: 20,
            difficulty: 'all', // 'all' | 'Core' | 'hard'
            mode: 'timed'      // 'timed' | 'practice'
        },
        session: null,
        result: null,
        reviewFilter: 'all',
        modal: null,
        timerHandle: null
    };

    function tagQuestions(suite) {
        return suite.questions.map(q => Object.assign({}, q, {
            _suiteId: suite.id,
            _suiteName: suite.name,
            _shortName: suite.shortName,
            _bookletTitle: suite.bookletTitle,
            _bookletHref: suite.bookletHref
        }));
    }

    function stopTimer() {
        if (state.timerHandle) {
            clearInterval(state.timerHandle);
            state.timerHandle = null;
        }
    }

    function startTimer() {
        stopTimer();
        state.timerHandle = setInterval(() => {
            if (state.view !== 'sit' || !state.session || state.session.paused) return;
            state.session.elapsedSec += 1;
            if (state.session.mode === 'timed') {
                state.session.remainingSec = Math.max(0, state.session.remainingSec - 1);
                updateTimerDom();
                if (state.session.remainingSec <= 0) finishSession();
            } else {
                updateTimerDom();
            }
        }, 1000);
    }

    function updateTimerDom() {
        const el = root.document.getElementById('dt-timer-val');
        if (!el || !state.session) return;
        if (state.session.mode === 'timed') {
            el.textContent = fmtTime(state.session.remainingSec);
            el.className = 'dt-timer' + (state.session.remainingSec <= 120 ? ' is-low' : state.session.remainingSec <= 300 ? ' is-warn' : '');
        } else {
            el.textContent = fmtTime(state.session.elapsedSec);
            el.className = 'dt-timer';
        }
    }

    function launchTest(title, suiteId, questions, mode, durationMin) {
        if (!questions.length) return;
        state.session = {
            title,
            suiteId,
            mode,
            questions,
            idx: 0,
            answers: {},
            flagged: [],
            checked: {},
            remainingSec: Math.max(1, durationMin) * 60,
            elapsedSec: 0,
            paused: false
        };
        state.modal = null;
        state.view = 'sit';
        startTimer();
        render();
        if (root.scrollTo) root.scrollTo(0, 0);
    }

    function finishSession() {
        stopTimer();
        const s = state.session;
        if (!s) return;
        const res = evaluateTest(s.title, s.suiteId, s.questions, s.answers, s.flagged, s.elapsedSec, s.mode);
        state.result = res;
        state.session = null;
        state.modal = null;
        state.reviewFilter = 'all';
        state.view = 'result';
        if (state.store) {
            state.store.update(d => {
                const compact = {
                    title: res.title,
                    suiteId: res.suiteId,
                    mode: res.mode,
                    correct: res.correct,
                    total: res.total,
                    pct: res.pct,
                    accuracy: res.accuracy,
                    elapsedSec: res.elapsedSec,
                    at: res.at
                };
                d.history = [compact].concat(d.history || []).slice(0, 30);
                d.suiteBest = d.suiteBest || {};
                if (res.suiteId && res.suiteId !== 'custom' && res.suiteId !== 'retry') {
                    const prev = d.suiteBest[res.suiteId];
                    if (!prev || res.pct > prev.pct) {
                        d.suiteBest[res.suiteId] = { correct: res.correct, total: res.total, pct: res.pct, at: res.at };
                    }
                }
                return d;
            });
        }
        render();
        if (root.scrollTo) root.scrollTo(0, 0);
    }

    function buildCustomQuestions() {
        const b = state.builder;
        let pool = [];
        state.data.suites.forEach(s => {
            if (b.selectedSuites.includes(s.id)) {
                pool = pool.concat(tagQuestions(s));
            }
        });
        if (b.difficulty === 'Core') pool = pool.filter(q => q.difficulty === 'Core');
        else if (b.difficulty === 'hard') pool = pool.filter(q => q.difficulty !== 'Core');
        return shuffle(pool).slice(0, Math.min(b.count, pool.length));
    }

    function renderSuitesTab() {
        const saved = state.store ? state.store.get() : { suiteBest: {} };
        const bestMap = saved.suiteBest || {};
        const myDom = getMyDomain();
        const q = state.searchQuery.trim().toLowerCase();

        const ordered = state.data.suites.slice().sort((a, b) => {
            const am = myDom && a.domainSlugs.includes(myDom) ? 1 : 0;
            const bm = myDom && b.domainSlugs.includes(myDom) ? 1 : 0;
            return bm - am;
        }).filter(s => {
            if (!q) return true;
            return (s.name + ' ' + s.tagline + ' ' + s.shortName).toLowerCase().includes(q);
        });

        const cards = ordered.map(s => {
            const isMine = myDom && s.domainSlugs.includes(myDom);
            const best = bestMap[s.id];
            return '<article class="dt-card ' + (isMine ? 'is-mine' : '') + '">' +
                '<div class="dt-card-top">' +
                (isMine ? '<span class="dt-pill is-mine">★ Your Domain</span>' : '<span class="dt-pill">' + esc(s.shortName) + '</span>') +
                '<span class="dt-meta">' + s.questions.length + ' MCQs · ' + s.durationMin + ' min</span></div>' +
                '<h2>' + esc(s.name) + '</h2>' +
                '<p>' + esc(s.tagline) + '</p>' +
                '<div class="dt-card-foot">' +
                (best ? '<span class="dt-best">Best: ' + best.correct + '/' + best.total + ' (' + best.pct + '%)</span>' : '<span class="dt-meta">Not attempted</span>') +
                '<div style="display:flex;gap:8px;margin-left:auto">' +
                '<button type="button" class="dt-btn is-ghost is-sm" data-start-suite="' + esc(s.id) + '" data-mode="practice">Practice</button>' +
                '<button type="button" class="dt-btn is-primary is-sm" data-start-suite="' + esc(s.id) + '" data-mode="timed">Timed Mock</button>' +
                '</div></div></article>';
        }).join('');

        return '<div class="dt-filter-bar">' +
            '<input id="dt-search-input" class="dt-search" type="search" value="' + esc(state.searchQuery) + '" aria-label="Search domains or topics" placeholder="Search Ind AS, CARO, 74A, WACC, SAP, GST…">' +
            '</div>' +
            (cards ? '<div class="dt-grid">' + cards + '</div>' : '<p class="dt-empty">No domain suites matched that search.</p>');
    }

    function renderBuilderTab() {
        const b = state.builder;
        const available = buildCustomQuestions().length;
        const presets = [
            { label: 'Big 4 Stat Audit', ids: ['accounting-indas', 'statutory-audit', 'direct-tax'] },
            { label: 'Corporate Finance & FP&A', ids: ['accounting-indas', 'reporting-fpa', 'gst-indirect-tax'] },
            { label: 'Deals, FDD & IB', ids: ['accounting-indas', 'fdd-valuation', 'ib-equity-research'] },
            { label: 'Tax Specialist', ids: ['direct-tax', 'gst-indirect-tax'] },
            { label: 'All 10 Domains', ids: state.data.suites.map(s => s.id) }
        ];

        return '<section class="ap-card">' +
            '<h2 class="ap-h2" style="margin-top:0">Build a Custom Mixed Technical Test</h2>' +
            '<p class="ap-lede" style="margin-top:4px">Combine any domains you are interviewing for — questions are pulled cleanly across your chosen suites.</p>' +
            '<div class="dt-presets">' +
            presets.map((pr, i) => '<button type="button" class="dt-chip" data-preset="' + i + '">' + esc(pr.label) + '</button>').join('') +
            '</div>' +
            '<span class="dt-field-lbl">1. Pick domains (' + b.selectedSuites.length + ' selected)</span>' +
            '<div class="dt-domain-checks">' +
            state.data.suites.map(s => {
                const on = b.selectedSuites.includes(s.id);
                return '<button type="button" class="dt-dom-toggle ' + (on ? 'is-on' : '') + '" data-toggle-dom="' + esc(s.id) + '">' +
                    '<span>' + (on ? '✓ ' : '+ ') + esc(s.name) + '</span>' +
                    '<span class="dt-meta">' + s.questions.length + ' Qs</span></button>';
            }).join('') +
            '</div>' +
            '<div class="dt-builder-opts">' +
            '<div><span class="dt-field-lbl">2. Question Count</span><div style="display:flex;flex-wrap:wrap;gap:6px">' +
            [10, 20, 30, 40].map(n => '<button type="button" class="dt-chip ' + (b.count === n ? 'is-on' : '') + '" data-set-count="' + n + '">' + n + ' Qs</button>').join('') +
            '</div></div>' +
            '<div><span class="dt-field-lbl">3. Difficulty Filter</span><div style="display:flex;flex-wrap:wrap;gap:6px">' +
            [['all', 'All Levels'], ['Core', 'Core Only'], ['hard', 'Interview & Tricky']].map(([k, l]) =>
                '<button type="button" class="dt-chip ' + (b.difficulty === k ? 'is-on' : '') + '" data-set-diff="' + k + '">' + esc(l) + '</button>'
            ).join('') +
            '</div></div>' +
            '<div><span class="dt-field-lbl">4. Test Mode</span><div style="display:flex;flex-wrap:wrap;gap:6px">' +
            [['timed', 'Timed Mock'], ['practice', 'Practice']].map(([k, l]) =>
                '<button type="button" class="dt-chip ' + (b.mode === k ? 'is-on' : '') + '" data-set-bmode="' + k + '">' + esc(l) + '</button>'
            ).join('') +
            '</div></div></div>' +
            '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px">' +
            '<button type="button" class="dt-btn is-primary" data-launch-custom ' + (available === 0 ? 'disabled' : '') + '>Launch Custom Test (' + available + ' Qs · ' + available + ' min)</button>' +
            (available === 0 ? '<span class="dt-meta">Pick at least one domain above.</span>' : '') +
            '</div></section>';
    }

    function renderHistoryTab() {
        const hist = (state.store && state.store.get().history) || [];
        if (!hist.length) {
            return '<div class="ap-card dt-empty">No completed technical tests yet. Start with your target domain suite to see your accuracy history here.</div>';
        }
        return '<div class="dt-rev-list">' + hist.map(h =>
            '<div class="dt-rev-item" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px">' +
            '<div><strong style="color:var(--ap-navy)">' + esc(h.title) + '</strong>' +
            '<div class="dt-meta">' + (h.mode === 'timed' ? 'Timed Mock' : 'Practice') + ' · ' + fmtTime(h.elapsedSec) + '</div></div>' +
            '<div><strong style="font-size:16px;color:var(--ap-navy)">' + h.correct + '/' + h.total + ' (' + h.pct + '%)</strong></div></div>'
        ).join('') + '</div>';
    }

    function renderHome() {
        const saved = state.store ? state.store.get() : { history: [], suiteBest: {} };
        const hist = saved.history || [];
        const suitesDone = Object.keys(saved.suiteBest || {}).length;
        const avgPct = hist.length ? Math.round(hist.reduce((s, h) => s + h.pct, 0) / hist.length) : null;
        const totalBank = state.data.suites.reduce((s, d) => s + d.questions.length, 0);

        return '<section class="ap-hero">' +
            '<span class="dt-day-tag">Day 5 · Technical Domain Screening</span>' +
            '<h1 class="ap-title">Domain <span class="ap-mark">Technical Tests</span></h1>' +
            '<p class="ap-lede">' + esc(state.data.lede) + '</p></section>' +
            '<div class="dt-stats">' +
            '<div class="dt-stat"><b>' + totalBank + '</b><span>Verified MCQs</span></div>' +
            '<div class="dt-stat"><b>' + suitesDone + '/10</b><span>Domains Tested</span></div>' +
            '<div class="dt-stat"><b>' + (avgPct === null ? '—' : avgPct + '%') + '</b><span>Average Score</span></div>' +
            '</div>' +
            '<div class="dt-tabs" role="tablist">' +
            '<button type="button" class="dt-tab ' + (state.homeTab === 'suites' ? 'is-on' : '') + '" data-home-tab="suites">10 Domain Suites</button>' +
            '<button type="button" class="dt-tab ' + (state.homeTab === 'builder' ? 'is-on' : '') + '" data-home-tab="builder">Custom Mixed Test</button>' +
            '<button type="button" class="dt-tab ' + (state.homeTab === 'history' ? 'is-on' : '') + '" data-home-tab="history">History (' + hist.length + ')</button>' +
            '</div>' +
            (state.homeTab === 'builder' ? renderBuilderTab() : state.homeTab === 'history' ? renderHistoryTab() : renderSuitesTab());
    }

    function renderPaletteBody(sess) {
        const ans = Object.keys(sess.answers).length;
        return '<p class="dt-meta" style="margin:0 0 6px">' + ans + ' answered · ' + sess.flagged.length + ' marked · ' + (sess.questions.length - ans) + ' blank</p>' +
            '<div class="dt-palette-grid">' +
            sess.questions.map((q, i) => {
                const cls = ['dt-pal-btn'];
                if (sess.answers[i] !== undefined) cls.push('is-ans');
                if (sess.flagged.includes(i)) cls.push('is-flag');
                if (i === sess.idx) cls.push('is-cur');
                return '<button type="button" class="' + cls.join(' ') + '" data-jump="' + i + '">' + (i + 1) + '</button>';
            }).join('') + '</div>';
    }

    function renderSit() {
        const s = state.session;
        const q = s.questions[s.idx];
        const picked = s.answers[s.idx];
        const isFlagged = s.flagged.includes(s.idx);
        const isChecked = s.mode === 'practice' && Boolean(s.checked[s.idx]);
        const diffCls = q.difficulty === 'Core' ? 'is-core' : q.difficulty === 'Tricky' ? 'is-tricky' : 'is-interview';
        const timeStr = s.mode === 'timed' ? fmtTime(s.remainingSec) : fmtTime(s.elapsedSec);
        const timerCls = s.mode === 'timed' ? (s.remainingSec <= 120 ? ' is-low' : s.remainingSec <= 300 ? ' is-warn' : '') : '';

        const optsHtml = q.options.map((opt, idx) => {
            const cls = ['dt-opt'];
            if (isChecked) {
                if (idx === q.answer) cls.push('is-right');
                else if (idx === picked && picked !== q.answer) cls.push('is-wrong');
            } else if (idx === picked) {
                cls.push('is-picked');
            }
            return '<button type="button" class="' + cls.join(' ') + '" data-pick-opt="' + idx + '"' + (isChecked ? ' disabled' : '') + '>' +
                '<span class="dt-opt-key">' + LETTERS[idx] + '</span>' +
                '<span class="dt-opt-txt">' + esc(opt) + '</span></button>';
        }).join('');

        let solHtml = '';
        if (isChecked) {
            const right = picked === q.answer;
            solHtml = '<div class="dt-solution ' + (right ? '' : 'is-wrong-sol') + '">' +
                '<strong>' + (right ? 'Right!' : 'Right answer: Option ' + LETTERS[q.answer]) + '</strong>' +
                esc(q.explanation) + '</div>';
        }

        const palBody = renderPaletteBody(s);
        let modalHtml = '';
        if (state.modal === 'palette') {
            modalHtml = '<div class="dt-modal-backdrop" data-close-modal><div class="dt-modal" role="dialog" aria-modal="true"><h3 style="margin:0 0 8px;color:var(--ap-navy)">Question Grid</h3>' + palBody +
                '<div style="display:flex;gap:8px;margin-top:14px"><button type="button" class="dt-btn is-ok" style="flex:1" data-ask-submit>Submit test</button>' +
                '<button type="button" class="dt-btn is-ghost" data-close-modal>Close</button></div></div></div>';
        } else if (state.modal === 'confirm') {
            const ans = Object.keys(s.answers).length;
            modalHtml = '<div class="dt-modal-backdrop" data-close-modal><div class="dt-modal" role="dialog" aria-modal="true"><h3 style="margin:0 0 8px;color:var(--ap-navy)">Submit ' + esc(s.title) + '?</h3>' +
                '<p class="dt-meta" style="font-size:14px;margin:0 0 14px">Answered ' + ans + ' of ' + s.questions.length + ' questions.</p>' +
                '<div style="display:flex;gap:8px"><button type="button" class="dt-btn is-ok" style="flex:1" data-confirm-submit>Yes, finish &amp; score</button>' +
                '<button type="button" class="dt-btn is-ghost" data-close-modal>Keep going</button></div></div></div>';
        }

        return '<div class="dt-sit-bar">' +
            '<div class="dt-sit-title">' + esc(s.title) + '</div>' +
            '<div style="display:flex;align-items:center;gap:8px;flex-shrink:0">' +
            '<span id="dt-timer-val" class="dt-timer' + timerCls + '">' + timeStr + '</span>' +
            '<button type="button" class="dt-btn is-ghost is-sm" data-toggle-pause>' + (s.paused ? 'Resume' : 'Pause') + '</button>' +
            '<button type="button" class="dt-btn is-ok is-sm" data-ask-submit>Submit</button>' +
            '</div></div>' +
            (s.paused
                ? '<section class="ap-card" style="text-align:center;padding:30px 18px"><h2 class="ap-h2" style="margin-top:0">Test paused</h2><button type="button" class="dt-btn is-primary" data-toggle-pause>Resume</button></section>'
                : '<div class="dt-sit-layout"><div><section class="ap-card">' +
                  '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;margin-bottom:12px">' +
                  '<span style="font-weight:800;font-size:14px;color:var(--ap-navy)">Q' + (s.idx + 1) + ' / ' + s.questions.length + ' · ' + esc(q._shortName) + '</span>' +
                  '<div style="display:flex;flex-wrap:wrap;gap:6px"><span class="dt-pill">' + esc(q.subtopic) + '</span><span class="dt-pill ' + diffCls + '">' + esc(q.difficulty) + '</span></div></div>' +
                  '<p class="dt-stem">' + esc(q.stem) + '</p>' +
                  '<div class="dt-options">' + optsHtml + '</div>' +
                  '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-top:14px">' +
                  '<button type="button" class="dt-chip ' + (isFlagged ? 'is-on' : '') + '" data-toggle-flag>' + (isFlagged ? '★ Marked' : '☆ Mark for review') + '</button>' +
                  '<div style="display:flex;gap:8px">' +
                  (picked !== undefined && !isChecked ? '<button type="button" class="dt-btn is-ghost is-sm" data-clear-opt>Clear</button>' : '') +
                  (s.mode === 'practice' && picked !== undefined && !isChecked ? '<button type="button" class="dt-btn is-primary is-sm" data-check-practice>Check answer</button>' : '') +
                  '</div></div>' + solHtml + '</section>' +
                  '<div class="dt-bottom-bar">' +
                  '<button type="button" class="dt-btn is-ghost" data-prev ' + (s.idx === 0 ? 'disabled' : '') + '>← Prev</button>' +
                  '<button type="button" class="dt-btn is-ghost dt-mobile-pal-btn" data-open-palette>Grid (' + Object.keys(s.answers).length + '/' + s.questions.length + ')</button>' +
                  (s.idx === s.questions.length - 1
                      ? '<button type="button" class="dt-btn is-ok" data-ask-submit>Submit →</button>'
                      : '<button type="button" class="dt-btn is-primary" data-next>Next →</button>') +
                  '</div></div>' +
                  '<aside class="ap-card dt-palette-desk"><h3 style="margin:0 0 8px;font-size:15px;color:var(--ap-navy)">Question Grid</h3>' + palBody +
                  '<div style="margin-top:12px"><button type="button" class="dt-btn is-ok" style="width:100%" data-ask-submit>Submit test</button></div></aside></div>') +
            modalHtml;
    }

    function renderResult() {
        const r = state.result;
        if (!r) return renderHome();
        const barsHtml = r.subtopics.map(t => {
            const cls = t.pct >= 75 ? 'is-good' : t.pct < 60 ? 'is-weak' : '';
            return '<div><div class="dt-bar-top"><span>' + esc(t.subtopic) + '</span><span>' + t.correct + '/' + t.total + ' (' + t.pct + '%)</span></div>' +
                '<div class="dt-bar-track"><div class="dt-bar-fill ' + cls + '" style="width:' + t.pct + '%"></div></div></div>';
        }).join('');

        const bookletHtml = r.domains.map(d => '<div class="dt-booklet-card">' +
            '<div><strong>' + esc(d.bookletTitle) + '</strong>' +
            '<span>' + esc(d.suiteName) + ': ' + d.correct + '/' + d.total + ' (' + d.pct + '%)' + (d.pct < 70 ? ' · Priority revision' : ' · Quick brush-up') + '</span></div>' +
            '<a class="dt-btn is-sm" href="' + esc(d.bookletHref) + '">Open Day 6 Booklet →</a></div>').join('');

        const filters = [
            ['all', 'All (' + r.total + ')'],
            ['wrong', 'Wrong (' + r.wrong + ')'],
            ['skip', 'Blank (' + r.skipped + ')'],
            ['right', 'Correct (' + r.correct + ')']
        ];

        const filtered = r.questions.map((q, idx) => ({ q, idx })).filter(({ q, idx }) => {
            const pick = r.answers[idx];
            if (state.reviewFilter === 'wrong') return pick !== undefined && pick !== q.answer;
            if (state.reviewFilter === 'skip') return pick === undefined;
            if (state.reviewFilter === 'right') return pick === q.answer;
            return true;
        });

        const revHtml = filtered.length ? filtered.map(({ q, idx }) => {
            const pick = r.answers[idx];
            const isRight = pick === q.answer;
            const isSkip = pick === undefined;
            return '<article class="dt-rev-item">' +
                '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;margin-bottom:8px">' +
                '<span class="dt-pill ' + (isSkip ? '' : isRight ? 'is-core' : 'is-tricky') + '">Q' + (idx + 1) + ' · ' + (isSkip ? 'Unattempted' : isRight ? 'Correct' : 'Wrong · Picked ' + LETTERS[pick]) + '</span>' +
                '<span class="dt-pill">' + esc(q.subtopic) + '</span></div>' +
                '<p class="dt-stem" style="font-size:15px">' + esc(q.stem) + '</p>' +
                '<p style="margin:8px 0 0;font-size:14px"><strong>Right answer:</strong> ' + LETTERS[q.answer] + '. ' + esc(q.options[q.answer]) + '</p>' +
                '<div class="dt-solution ' + (isRight ? '' : 'is-wrong-sol') + '"><strong>Mentor explanation</strong>' + esc(q.explanation) + '</div></article>';
        }).join('') : '<p class="dt-empty">No questions in this filter.</p>';

        return '<button type="button" class="dt-back" data-go-home>← All 10 domain suites</button>' +
            '<section class="dt-res-hero">' +
            '<span class="dt-pill" style="background:rgba(254,247,224,0.18);color:#FDE68A;margin-bottom:8px">' + esc(r.title) + '</span>' +
            '<div class="dt-res-score">' + r.correct + ' / ' + r.total + ' <span style="font-size:22px;opacity:0.85">(' + r.pct + '%)</span></div>' +
            '<div class="dt-res-grid">' +
            '<div class="dt-res-cell"><b>' + r.accuracy + '%</b><span>Accuracy</span></div>' +
            '<div class="dt-res-cell"><b>' + r.wrong + '</b><span>Wrong</span></div>' +
            '<div class="dt-res-cell"><b>' + r.skipped + '</b><span>Blank</span></div>' +
            '<div class="dt-res-cell"><b>' + fmtTime(r.elapsedSec) + '</b><span>Time spent</span></div>' +
            '</div></section>' +
            '<section class="ap-card" style="margin-bottom:16px">' +
            '<h2 class="ap-h2" style="margin-top:0">Weak-area breakdown by sub-topic</h2>' +
            '<div class="dt-bars">' + barsHtml + '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:16px">' +
            (r.wrongQuestions.length ? '<button type="button" class="dt-btn is-primary" data-retry-wrong>Drill ' + r.wrongQuestions.length + ' Wrong Question' + (r.wrongQuestions.length === 1 ? '' : 's') + ' Only</button>' : '') +
            '<button type="button" class="dt-btn is-ghost" data-go-home>Pick another domain</button></div></section>' +
            '<section class="ap-card" style="margin-bottom:16px">' +
            '<h2 class="ap-h2" style="margin-top:0">Revise directly in Day 6 Interview Booklets</h2>' +
            '<p class="dt-meta" style="margin:0 0 8px">Sorted weakest domain first so you close technical gaps straight away.</p>' +
            '<div class="dt-booklet-list">' + bookletHtml + '</div></section>' +
            '<section><h2 class="ap-h2">Detailed explanations</h2>' +
            '<div style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 14px">' +
            filters.map(([k, l]) => '<button type="button" class="dt-chip ' + (state.reviewFilter === k ? 'is-on' : '') + '" data-rev-filter="' + k + '">' + esc(l) + '</button>').join('') +
            '</div><div class="dt-rev-list">' + revHtml + '</div></section>';
    }

    function render() {
        const app = root.document.getElementById('dt-app');
        if (!app || !state.data) return;
        if (state.view === 'sit') app.innerHTML = renderSit();
        else if (state.view === 'result') app.innerHTML = renderResult();
        else app.innerHTML = renderHome();
    }

    function onClick(ev) {
        const btn = ev.target.closest ? ev.target.closest('button, [data-close-modal]') : null;
        if (!btn) return;
        if (btn.hasAttribute('data-close-modal') && ev.target === btn) {
            state.modal = null; render(); return;
        }
        if (btn.hasAttribute('data-go-home')) {
            stopTimer(); state.view = 'home'; state.modal = null; render(); return;
        }
        if (btn.hasAttribute('data-home-tab')) {
            state.homeTab = btn.getAttribute('data-home-tab'); render(); return;
        }
        if (btn.hasAttribute('data-start-suite')) {
            const sid = btn.getAttribute('data-start-suite');
            const mode = btn.getAttribute('data-mode') || 'timed';
            const suite = state.data.suites.find(s => s.id === sid);
            if (suite) launchTest(suite.name, suite.id, tagQuestions(suite), mode, suite.durationMin);
            return;
        }
        if (btn.hasAttribute('data-toggle-dom')) {
            const sid = btn.getAttribute('data-toggle-dom');
            const list = state.builder.selectedSuites;
            const i = list.indexOf(sid);
            if (i >= 0) list.splice(i, 1);
            else list.push(sid);
            render(); return;
        }
        if (btn.hasAttribute('data-preset')) {
            const idx = Number(btn.getAttribute('data-preset'));
            const presets = [
                ['accounting-indas', 'statutory-audit', 'direct-tax'],
                ['accounting-indas', 'reporting-fpa', 'gst-indirect-tax'],
                ['accounting-indas', 'fdd-valuation', 'ib-equity-research'],
                ['direct-tax', 'gst-indirect-tax'],
                state.data.suites.map(s => s.id)
            ];
            if (presets[idx]) { state.builder.selectedSuites = presets[idx].slice(); render(); }
            return;
        }
        if (btn.hasAttribute('data-set-count')) { state.builder.count = Number(btn.getAttribute('data-set-count')); render(); return; }
        if (btn.hasAttribute('data-set-diff')) { state.builder.difficulty = btn.getAttribute('data-set-diff'); render(); return; }
        if (btn.hasAttribute('data-set-bmode')) { state.builder.mode = btn.getAttribute('data-set-bmode'); render(); return; }
        if (btn.hasAttribute('data-launch-custom')) {
            const qs = buildCustomQuestions();
            launchTest('Custom Mixed Test (' + state.builder.selectedSuites.length + ' Domains)', 'custom', qs, state.builder.mode, qs.length);
            return;
        }
        if (btn.hasAttribute('data-retry-wrong') && state.result && state.result.wrongQuestions.length) {
            const qs = state.result.wrongQuestions.slice();
            launchTest('Retry Missed Questions', 'retry', qs, 'practice', qs.length);
            return;
        }
        if (state.view === 'sit' && state.session) {
            const s = state.session;
            if (btn.hasAttribute('data-pick-opt')) { s.answers[s.idx] = Number(btn.getAttribute('data-pick-opt')); render(); return; }
            if (btn.hasAttribute('data-clear-opt')) { delete s.answers[s.idx]; render(); return; }
            if (btn.hasAttribute('data-check-practice')) { s.checked[s.idx] = true; render(); return; }
            if (btn.hasAttribute('data-toggle-flag')) {
                const pos = s.flagged.indexOf(s.idx);
                if (pos >= 0) s.flagged.splice(pos, 1); else s.flagged.push(s.idx);
                render(); return;
            }
            if (btn.hasAttribute('data-prev') && s.idx > 0) { s.idx -= 1; render(); if (root.scrollTo) root.scrollTo(0, 0); return; }
            if (btn.hasAttribute('data-next') && s.idx < s.questions.length - 1) { s.idx += 1; render(); if (root.scrollTo) root.scrollTo(0, 0); return; }
            if (btn.hasAttribute('data-jump')) { s.idx = Number(btn.getAttribute('data-jump')); state.modal = null; render(); if (root.scrollTo) root.scrollTo(0, 0); return; }
            if (btn.hasAttribute('data-open-palette')) { state.modal = 'palette'; render(); return; }
            if (btn.hasAttribute('data-ask-submit')) { state.modal = 'confirm'; render(); return; }
            if (btn.hasAttribute('data-confirm-submit')) { finishSession(); return; }
            if (btn.hasAttribute('data-toggle-pause')) { s.paused = !s.paused; render(); return; }
            if (btn.hasAttribute('data-close-modal')) { state.modal = null; render(); return; }
        }
        if (btn.hasAttribute('data-rev-filter')) {
            state.reviewFilter = btn.getAttribute('data-rev-filter'); render();
        }
    }

    function onInput(ev) {
        if (ev.target && ev.target.id === 'dt-search-input') {
            state.searchQuery = ev.target.value;
            const pos = ev.target.selectionStart;
            render();
            const el = root.document.getElementById('dt-search-input');
            if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) { /* ignore */ } }
        }
    }

    function onKeyDown(ev) {
        if (state.view !== 'sit' || !state.session || state.session.paused || state.modal) return;
        const tag = ev.target && ev.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        const s = state.session;
        const k = ev.key.toLowerCase();
        const isChecked = s.mode === 'practice' && Boolean(s.checked[s.idx]);
        if (!isChecked && ['a', 'b', 'c', 'd', '1', '2', '3', '4'].includes(k)) {
            const map = { a: 0, b: 1, c: 2, d: 3, '1': 0, '2': 1, '3': 2, '4': 3 };
            s.answers[s.idx] = map[k];
            render();
        } else if (k === 'm') {
            const pos = s.flagged.indexOf(s.idx);
            if (pos >= 0) s.flagged.splice(pos, 1); else s.flagged.push(s.idx);
            render();
        } else if (ev.key === 'ArrowRight' && s.idx < s.questions.length - 1) {
            s.idx += 1; render();
        } else if (ev.key === 'ArrowLeft' && s.idx > 0) {
            s.idx -= 1; render();
        }
    }

    async function fetchBank() {
        for (const url of [DATA_URL, REL_DATA_URL]) {
            try {
                const res = await root.fetch(url, { cache: 'no-cache' });
                if (res.ok) return await res.json();
            } catch (_) { /* next */ }
        }
        throw new Error('Could not load bank.json');
    }

    async function start() {
        const app = root.document.getElementById('dt-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        try {
            const data = await fetchBank();
            await allowed;
            state.data = data;
            state.store = createStore();
            root.document.addEventListener('click', onClick);
            root.document.addEventListener('input', onInput);
            root.document.addEventListener('keydown', onKeyDown);
            render();
        } catch (_) {
            if (app) app.innerHTML = '<div class="ap-card dt-empty">Could not load the technical question bank. Check your connection and refresh.</div>';
        }
    }

    return { start, evaluateTest, TOOL_ID };
});
