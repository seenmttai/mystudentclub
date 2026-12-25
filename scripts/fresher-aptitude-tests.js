/**
 * MSC CA Fresher Program: 5.2 Aptitude and English Practice Tests
 * Tool id: 'aptitude-tests'
 * Timed Exam Mode & Practice Mode across 5 papers (125 verified questions),
 * question palette, mark-for-review, instant topic breakdown, worked solutions,
 * and persistent attempt history via MSCArticleshipProgress with local fallback.
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherAptitudeTests = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/aptitude-and-english-practice-tests/papers.json';
    const REL_DATA_URL = './papers.json';
    const TOOL_ID = 'aptitude-tests';
    const FALLBACK_KEY = 'msc.fresher.aptitude-tests.fallback';
    const LETTERS = ['A', 'B', 'C', 'D'];

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    function fmtTime(sec) {
        const s = Math.max(0, Math.floor(sec));
        const m = Math.floor(s / 60);
        const r = s % 60;
        return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
    }

    function fmtDate(ts) {
        try {
            return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        } catch (_) {
            return '';
        }
    }

    function createStore() {
        const defaults = { history: [], active: null };
        try {
            if (root.MSCArticleshipProgress && typeof root.MSCArticleshipProgress.open === 'function') {
                return root.MSCArticleshipProgress.open(TOOL_ID, { defaults });
            }
        } catch (_) { /* fallback below */ }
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

    function evaluateAttempt(paper, answers, flagged, negMarking, elapsedSec) {
        let correct = 0;
        let wrong = 0;
        let skipped = 0;
        const topicMap = {};
        paper.questions.forEach((q, idx) => {
            if (!topicMap[q.topic]) topicMap[q.topic] = { topic: q.topic, total: 0, correct: 0, wrong: 0, skipped: 0 };
            topicMap[q.topic].total += 1;
            const pick = answers[idx];
            if (pick === undefined || pick === null) {
                skipped += 1;
                topicMap[q.topic].skipped += 1;
            } else if (pick === q.answer) {
                correct += 1;
                topicMap[q.topic].correct += 1;
            } else {
                wrong += 1;
                topicMap[q.topic].wrong += 1;
            }
        });
        const total = paper.questions.length;
        const attempted = correct + wrong;
        const rawScore = negMarking ? Math.round((correct - wrong * 0.25) * 100) / 100 : correct;
        const pct = Math.round((Math.max(0, rawScore) / total) * 100);
        const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
        const topics = Object.values(topicMap).map(t => Object.assign({}, t, {
            pct: Math.round((t.correct / t.total) * 100)
        })).sort((a, b) => a.pct - b.pct);
        return {
            paperId: paper.id,
            paperCode: paper.code,
            paperTitle: paper.title,
            total,
            correct,
            wrong,
            skipped,
            attempted,
            rawScore,
            pct,
            accuracy,
            negMarking: Boolean(negMarking),
            elapsedSec: Math.max(1, Math.round(elapsedSec || 0)),
            topics,
            answers: Object.assign({}, answers),
            flagged: Array.isArray(flagged) ? flagged.slice() : [],
            at: Date.now()
        };
    }

    let state = {
        data: null,
        store: null,
        view: 'home',       // 'home' | 'setup' | 'sit' | 'result'
        paperId: null,
        mode: 'timed',      // 'timed' | 'practice'
        negMarking: false,
        session: null,      // { paperId, mode, negMarking, idx, answers, flagged, checked, remainingSec, elapsedSec, paused }
        result: null,
        reviewFilter: 'all',
        modal: null,        // null | 'palette' | 'confirm'
        timerHandle: null
    };

    function getPaper(id) {
        return state.data && state.data.papers.find(p => p.id === id);
    }

    function stopTimer() {
        if (state.timerHandle) {
            clearInterval(state.timerHandle);
            state.timerHandle = null;
        }
    }

    function saveActive() {
        if (!state.store) return;
        state.store.update(d => {
            d.active = state.session ? JSON.parse(JSON.stringify(state.session)) : null;
            return d;
        });
    }

    function startTimer() {
        stopTimer();
        state.timerHandle = setInterval(() => {
            if (state.view !== 'sit' || !state.session || state.session.paused) return;
            state.session.elapsedSec += 1;
            if (state.session.mode === 'timed') {
                state.session.remainingSec = Math.max(0, state.session.remainingSec - 1);
                updateTimerDom();
                if (state.session.remainingSec % 5 === 0) saveActive();
                if (state.session.remainingSec <= 0) {
                    finishSession();
                }
            } else {
                updateTimerDom();
                if (state.session.elapsedSec % 10 === 0) saveActive();
            }
        }, 1000);
    }

    function updateTimerDom() {
        const el = root.document.getElementById('at-timer-val');
        if (!el || !state.session) return;
        if (state.session.mode === 'timed') {
            el.textContent = fmtTime(state.session.remainingSec);
            el.className = 'at-timer' + (state.session.remainingSec <= 120 ? ' is-low' : state.session.remainingSec <= 300 ? ' is-warn' : '');
        } else {
            el.textContent = fmtTime(state.session.elapsedSec);
            el.className = 'at-timer';
        }
    }

    function finishSession() {
        stopTimer();
        const paper = getPaper(state.session.paperId);
        if (!paper) return;
        const res = evaluateAttempt(paper, state.session.answers, state.session.flagged, state.session.negMarking, state.session.elapsedSec);
        res.mode = state.session.mode;
        state.result = res;
        state.session = null;
        state.modal = null;
        state.reviewFilter = 'all';
        state.view = 'result';
        if (state.store) {
            state.store.update(d => {
                d.active = null;
                d.history = [res].concat(d.history || []).slice(0, 25);
                return d;
            });
        }
        render();
        if (root.scrollTo) root.scrollTo(0, 0);
    }

    function renderTableHtml(tbl) {
        if (!tbl) return '';
        const head = '<tr>' + tbl.headers.map(h => '<th scope="col">' + esc(h) + '</th>').join('') + '</tr>';
        const rows = tbl.rows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('');
        return '<details class="at-context-box" open><summary>' + esc(tbl.title) + '</summary>' +
            '<div class="at-table-wrap"><table class="at-data-table"><thead>' + head + '</thead><tbody>' + rows + '</tbody></table></div></details>';
    }

    function renderContextHtml(ctx) {
        if (!ctx) return '';
        return '<details class="at-context-box" open><summary>' + esc(ctx.title) + '</summary>' +
            '<div class="at-context-body">' + esc(ctx.text) + '</div></details>';
    }

    function renderHome() {
        const saved = state.store ? state.store.get() : { history: [], active: null };
        const hist = saved.history || [];
        const active = saved.active;
        const distinctDone = new Set(hist.map(h => h.paperId)).size;
        const avgPct = hist.length ? Math.round(hist.reduce((a, h) => a + h.pct, 0) / hist.length) : null;
        const bestByPaper = {};
        hist.forEach(h => {
            if (!bestByPaper[h.paperId] || h.pct > bestByPaper[h.paperId].pct) bestByPaper[h.paperId] = h;
        });

        const totalQs = state.data.papers.reduce((s, p) => s + p.questions.length, 0);

        const cards = state.data.papers.map(p => {
            const best = bestByPaper[p.id];
            const isRunning = active && active.paperId === p.id;
            const statusHtml = isRunning
                ? '<span class="at-resume-badge">In progress · Q' + (active.idx + 1) + '/' + p.questions.length + '</span>'
                : best
                    ? '<span class="at-best-badge">Best: ' + best.rawScore + '/' + best.total + ' (' + best.pct + '%)</span>'
                    : '<span class="at-meta-pill">Not attempted yet</span>';

            return '<article class="at-paper-card">' +
                '<div class="at-paper-top"><span class="at-code-pill">' + esc(p.code) + ' · ' + esc(p.difficulty) + '</span>' +
                '<span class="at-meta-pill">' + p.questions.length + ' Qs · ' + p.durationMin + ' min</span></div>' +
                '<h2 class="at-paper-title">' + esc(p.title) + '</h2>' +
                '<p class="at-paper-sub">' + esc(p.subtitle) + '</p>' +
                '<div class="at-tags">' + p.sections.map(s => '<span class="at-tag">' + esc(s) + '</span>').join('') + '</div>' +
                '<div class="at-paper-foot">' + statusHtml +
                '<div class="at-btn-row">' +
                (isRunning ? '<button type="button" class="at-btn is-primary is-sm" data-resume="' + esc(p.id) + '">Resume</button>' : '') +
                '<button type="button" class="at-btn ' + (isRunning ? 'is-ghost' : 'is-primary') + ' is-sm" data-open-paper="' + esc(p.id) + '">' + (isRunning ? 'Restart' : 'Open paper') + '</button>' +
                '</div></div></article>';
        }).join('');

        const histHtml = hist.length
            ? '<section style="margin-top:26px"><h2 class="ap-h2">Your recent attempts</h2><div class="at-hist-list">' +
              hist.slice(0, 8).map((h, i) => '<div class="at-hist-row"><div><strong>' + esc(h.paperCode) + ' · ' + esc(h.paperTitle) + '</strong>' +
                  '<div class="at-meta-pill">' + (h.mode === 'timed' ? 'Timed Mock' : 'Practice') + ' · ' + esc(fmtDate(h.at)) + ' · ' + fmtTime(h.elapsedSec) + '</div></div>' +
                  '<div style="display:flex;align-items:center;gap:10px"><strong>' + h.rawScore + '/' + h.total + ' (' + h.pct + '%)</strong>' +
                  '<button type="button" class="at-btn is-ghost is-sm" data-view-hist="' + i + '">Review</button></div></div>').join('') +
              '</div></section>'
            : '';

        return '<section class="ap-hero">' +
            '<span class="at-day-tag">Day 5 · Online Screening Prep</span>' +
            '<h1 class="ap-title">Aptitude &amp; <span class="ap-mark">English Practice Tests</span></h1>' +
            '<p class="ap-lede">' + esc(state.data.lede) + '</p>' +
            '</section>' +
            '<div class="at-summary-strip">' +
            '<div class="at-stat"><span class="at-stat-val">' + totalQs + '</span><span class="at-stat-lbl">Fresh Questions</span></div>' +
            '<div class="at-stat"><span class="at-stat-val">' + distinctDone + '/5</span><span class="at-stat-lbl">Papers Sat</span></div>' +
            '<div class="at-stat"><span class="at-stat-val">' + (avgPct === null ? '—' : avgPct + '%') + '</span><span class="at-stat-lbl">Average Score</span></div>' +
            '</div>' +
            '<div class="at-papers">' + cards + '</div>' +
            histHtml;
    }

    function renderSetup() {
        const p = getPaper(state.paperId);
        if (!p) return renderHome();
        return '<button type="button" class="at-back" data-go-home>← All 5 papers</button>' +
            '<section class="ap-card">' +
            '<span class="at-code-pill">' + esc(p.code) + ' · ' + p.questions.length + ' Questions · ' + p.durationMin + ' Minutes</span>' +
            '<h1 class="ap-title" style="margin-top:8px">' + esc(p.title) + '</h1>' +
            '<p class="ap-lede">' + esc(p.subtitle) + '</p>' +
            '<div class="at-tags" style="margin-top:12px">' + p.sections.map(s => '<span class="at-tag">' + esc(s) + '</span>').join('') + '</div>' +
            '<div class="ap-sticky" style="margin-top:16px"><strong>Before you hit start:</strong> ' + esc(p.tip) + '</div>' +
            '<h2 class="ap-h2" style="margin-top:20px">Choose your mode</h2>' +
            '<div class="at-mode-grid">' +
            '<button type="button" class="at-mode-opt ' + (state.mode === 'timed' ? 'is-selected' : '') + '" data-pick-mode="timed">' +
            '<strong>Timed Exam Mode (' + p.durationMin + ' min)</strong>' +
            '<span>Strict countdown clock, mark-for-review palette, and full score breakdown + worked solutions right after submission.</span></button>' +
            '<button type="button" class="at-mode-opt ' + (state.mode === 'practice' ? 'is-selected' : '') + '" data-pick-mode="practice">' +
            '<strong>Practice Mode (Untimed)</strong>' +
            '<span>Check each answer immediately and read the step-by-step solution on the spot before moving ahead.</span></button>' +
            '</div>' +
            '<label class="at-toggle-row"><span><strong>Negative marking (−0.25 per wrong answer)</strong><br><span class="at-meta-pill">Turn on for stricter Big 4 &amp; bank aptitude cut-off drills</span></span>' +
            '<input type="checkbox" id="at-neg-toggle" ' + (state.negMarking ? 'checked' : '') + '></label>' +
            '<div style="display:flex;flex-wrap:wrap;gap:10px">' +
            '<button type="button" class="at-btn is-primary" data-start-paper="' + esc(p.id) + '">Start ' + (state.mode === 'timed' ? 'Timed Exam' : 'Practice') + '</button>' +
            '<button type="button" class="at-btn is-ghost" data-go-home>Cancel</button>' +
            '</div></section>';
    }

    function renderPaletteGrid(paper, sess) {
        const ansCount = Object.keys(sess.answers).length;
        const flagCount = sess.flagged.length;
        const leftCount = paper.questions.length - ansCount;
        const buttons = paper.questions.map((q, i) => {
            const cls = ['at-pal-btn'];
            if (sess.answers[i] !== undefined) cls.push('is-ans');
            if (sess.flagged.includes(i)) cls.push('is-flag');
            if (i === sess.idx) cls.push('is-cur');
            return '<button type="button" class="' + cls.join(' ') + '" data-jump="' + i + '" aria-label="Question ' + (i + 1) + '">' + (i + 1) + '</button>';
        }).join('');
        return '<p class="at-meta-pill" style="margin:0 0 6px">' + ansCount + ' answered · ' + flagCount + ' marked · ' + leftCount + ' blank</p>' +
            '<div class="at-palette-grid">' + buttons + '</div>' +
            '<div class="at-legend"><span><i class="at-dot is-ans"></i>Answered</span><span><i class="at-dot is-flag"></i>Marked</span><span><i class="at-dot"></i>Blank</span></div>';
    }

    function renderSit() {
        const sess = state.session;
        const paper = getPaper(sess.paperId);
        if (!paper) return renderHome();
        const q = paper.questions[sess.idx];
        const picked = sess.answers[sess.idx];
        const isFlagged = sess.flagged.includes(sess.idx);
        const isChecked = sess.mode === 'practice' && Boolean(sess.checked[sess.idx]);
        const timeStr = sess.mode === 'timed' ? fmtTime(sess.remainingSec) : fmtTime(sess.elapsedSec);
        const timerCls = sess.mode === 'timed'
            ? (sess.remainingSec <= 120 ? ' is-low' : sess.remainingSec <= 300 ? ' is-warn' : '')
            : '';

        const optsHtml = q.options.map((opt, idx) => {
            const cls = ['at-opt'];
            if (isChecked) {
                if (idx === q.answer) cls.push('is-right');
                else if (idx === picked && picked !== q.answer) cls.push('is-wrong');
            } else if (idx === picked) {
                cls.push('is-picked');
            }
            return '<button type="button" class="' + cls.join(' ') + '" data-pick-opt="' + idx + '"' + (isChecked ? ' disabled' : '') + '>' +
                '<span class="at-opt-key">' + LETTERS[idx] + '</span>' +
                '<span class="at-opt-txt">' + esc(opt) + '</span></button>';
        }).join('');

        let solHtml = '';
        if (isChecked) {
            const right = picked === q.answer;
            solHtml = '<div class="at-solution ' + (right ? '' : 'is-wrong-sol') + '">' +
                '<strong>' + (right ? 'Spot on!' : 'Correct answer: Option ' + LETTERS[q.answer]) + '</strong>' +
                esc(q.explanation) + '</div>';
        }

        const palBody = renderPaletteGrid(paper, sess);
        let modalHtml = '';
        if (state.modal === 'palette') {
            modalHtml = '<div class="at-modal-backdrop" data-close-modal><div class="at-modal" role="dialog" aria-modal="true" aria-label="Question navigator">' +
                '<h3>Question Navigator</h3>' + palBody +
                '<div style="display:flex;gap:8px;margin-top:16px">' +
                '<button type="button" class="at-btn is-ok" style="flex:1" data-ask-submit>Submit paper</button>' +
                '<button type="button" class="at-btn is-ghost" data-close-modal>Close</button></div></div></div>';
        } else if (state.modal === 'confirm') {
            const ansCount = Object.keys(sess.answers).length;
            const left = paper.questions.length - ansCount;
            modalHtml = '<div class="at-modal-backdrop" data-close-modal><div class="at-modal" role="dialog" aria-modal="true" aria-label="Confirm submission">' +
                '<h3>Submit ' + esc(paper.code) + '?</h3>' +
                '<p>You have answered <strong>' + ansCount + ' of ' + paper.questions.length + '</strong> questions' +
                (left > 0 ? ' (' + left + ' left blank).' : '.') +
                (sess.flagged.length ? ' ' + sess.flagged.length + ' marked for review.' : '') + '</p>' +
                '<div style="display:flex;gap:8px">' +
                '<button type="button" class="at-btn is-ok" style="flex:1" data-confirm-submit>Yes, submit now</button>' +
                '<button type="button" class="at-btn is-ghost" data-close-modal>Keep going</button></div></div></div>';
        }

        return '<div class="at-sit-bar">' +
            '<div class="at-sit-title">' + esc(paper.code) + ' · ' + esc(paper.title) + '</div>' +
            '<div class="at-sit-right">' +
            '<span id="at-timer-val" class="at-timer' + timerCls + '">' + timeStr + '</span>' +
            '<button type="button" class="at-btn is-ghost is-sm" data-toggle-pause>' + (sess.paused ? 'Resume' : 'Pause') + '</button>' +
            '<button type="button" class="at-btn is-ok is-sm" data-ask-submit>Submit</button>' +
            '</div></div>' +
            (sess.paused
                ? '<section class="ap-card" style="text-align:center;padding:32px 18px"><h2 class="ap-h2" style="margin-top:0">Timer paused</h2><p class="ap-lede">Take a breath and resume whenever you are ready.</p><div style="margin-top:16px"><button type="button" class="at-btn is-primary" data-toggle-pause>Resume test</button></div></section>'
                : '<div class="at-sit-layout"><div>' +
                  '<section class="ap-card at-q-card">' +
                  '<div class="at-q-head"><span class="at-q-num">Question ' + (sess.idx + 1) + ' of ' + paper.questions.length + '</span>' +
                  '<span class="at-q-topic">' + esc(q.topic) + '</span></div>' +
                  renderTableHtml(q.table) +
                  renderContextHtml(q.sharedContext) +
                  '<p class="at-stem">' + esc(q.stem) + '</p>' +
                  '<div class="at-options">' + optsHtml + '</div>' +
                  '<div class="at-q-tools">' +
                  '<button type="button" class="at-flag-btn ' + (isFlagged ? 'is-on' : '') + '" data-toggle-flag>' + (isFlagged ? '★ Marked for review' : '☆ Mark for review') + '</button>' +
                  '<div style="display:flex;gap:8px">' +
                  (picked !== undefined && !isChecked ? '<button type="button" class="at-btn is-ghost is-sm" data-clear-opt>Clear</button>' : '') +
                  (sess.mode === 'practice' && picked !== undefined && !isChecked ? '<button type="button" class="at-btn is-primary is-sm" data-check-practice>Check answer</button>' : '') +
                  '</div></div>' +
                  solHtml +
                  '</section>' +
                  '<div class="at-bottom-bar">' +
                  '<button type="button" class="at-btn is-ghost" data-prev ' + (sess.idx === 0 ? 'disabled' : '') + '>← Prev</button>' +
                  '<button type="button" class="at-btn is-ghost at-mobile-pal-btn" data-open-palette>Grid (' + Object.keys(sess.answers).length + '/' + paper.questions.length + ')</button>' +
                  (sess.idx === paper.questions.length - 1
                      ? '<button type="button" class="at-btn is-ok" data-ask-submit>Submit →</button>'
                      : '<button type="button" class="at-btn is-primary" data-next>Next →</button>') +
                  '</div></div>' +
                  '<aside class="ap-card at-palette-desk"><h3 style="margin:0 0 8px;font-size:15px;color:var(--ap-navy)">Question Palette</h3>' +
                  palBody +
                  '<div style="margin-top:14px"><button type="button" class="at-btn is-ok" style="width:100%" data-ask-submit>Submit paper</button></div>' +
                  '<p class="at-meta-pill" style="margin:10px 0 0">Tip: Press A–D to pick, M to mark, ← / → to move.</p></aside></div>') +
            modalHtml;
    }

    function renderResult() {
        const res = state.result;
        const paper = getPaper(res.paperId);
        if (!res || !paper) return renderHome();

        const band = res.pct >= 76
            ? 'Strong screening clearance (75%+)'
            : res.pct >= 60
                ? 'Close to cut-off — sharpen the red bars below'
                : 'Needs focused timed drilling before campus tests';

        const weakest = res.topics[0];
        const coachLine = weakest && weakest.pct < 70
            ? 'Your biggest score leak was ' + weakest.topic + ' (' + weakest.correct + '/' + weakest.total + '). Review those worked steps right now, then sit another timed round tomorrow.'
            : 'Clean accuracy across every section. Try turning on −0.25 negative marking on your next paper to build extra margin.';

        const barsHtml = res.topics.map(t => {
            const cls = t.pct >= 75 ? 'is-good' : t.pct < 55 ? 'is-weak' : '';
            return '<div class="at-bar-row"><div class="at-bar-top"><span>' + esc(t.topic) + '</span><span>' + t.correct + '/' + t.total + ' (' + t.pct + '%)</span></div>' +
                '<div class="at-bar-track"><div class="at-bar-fill ' + cls + '" style="width:' + t.pct + '%"></div></div></div>';
        }).join('');

        const filterCounts = { all: paper.questions.length, wrong: res.wrong, skip: res.skipped, flag: res.flagged.length, right: res.correct };
        const filters = [
            ['all', 'All (' + filterCounts.all + ')'],
            ['wrong', 'Wrong (' + filterCounts.wrong + ')'],
            ['skip', 'Blank (' + filterCounts.skip + ')'],
            ['flag', 'Marked (' + filterCounts.flag + ')'],
            ['right', 'Correct (' + filterCounts.right + ')']
        ];

        const filteredQs = paper.questions.map((q, idx) => ({ q, idx })).filter(({ q, idx }) => {
            const pick = res.answers[idx];
            if (state.reviewFilter === 'wrong') return pick !== undefined && pick !== q.answer;
            if (state.reviewFilter === 'skip') return pick === undefined;
            if (state.reviewFilter === 'flag') return res.flagged.includes(idx);
            if (state.reviewFilter === 'right') return pick === q.answer;
            return true;
        });

        const revHtml = filteredQs.length ? filteredQs.map(({ q, idx }) => {
            const pick = res.answers[idx];
            const isRight = pick === q.answer;
            const isSkip = pick === undefined;
            const statusCls = isSkip ? 'is-skip' : isRight ? 'is-right' : 'is-wrong';
            const statusTxt = isSkip ? 'Unattempted' : isRight ? 'Correct' : 'Wrong · You picked ' + LETTERS[pick];
            return '<article class="at-rev-item">' +
                '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;align-items:center">' +
                '<span class="at-rev-status ' + statusCls + '">Q' + (idx + 1) + ' · ' + statusTxt + '</span>' +
                '<span class="at-q-topic">' + esc(q.topic) + '</span></div>' +
                '<p class="at-stem" style="font-size:15px;margin-bottom:10px">' + esc(q.stem) + '</p>' +
                '<p style="margin:0 0 8px;font-size:14px"><strong>Right answer:</strong> ' + LETTERS[q.answer] + '. ' + esc(q.options[q.answer]) + '</p>' +
                '<div class="at-solution ' + (isRight ? '' : 'is-wrong-sol') + '"><strong>Worked solution</strong>' + esc(q.explanation) + '</div>' +
                '</article>';
        }).join('') : '<p class="at-empty">No questions match this filter.</p>';

        return '<button type="button" class="at-back" data-go-home>← Back to all 5 papers</button>' +
            '<section class="at-res-hero">' +
            '<span class="at-res-band">' + esc(band) + '</span>' +
            '<div class="at-res-score">' + res.rawScore + ' / ' + res.total + ' <span style="font-size:22px;font-weight:700;opacity:0.85">(' + res.pct + '%)</span></div>' +
            '<p class="at-res-sub">' + esc(res.paperCode) + ' · ' + esc(res.paperTitle) + (res.negMarking ? ' · −0.25 negative marking on' : '') + '</p>' +
            '<div class="at-res-grid">' +
            '<div class="at-res-cell"><b>' + res.correct + '</b><span>Correct</span></div>' +
            '<div class="at-res-cell"><b>' + res.wrong + '</b><span>Wrong</span></div>' +
            '<div class="at-res-cell"><b>' + res.accuracy + '%</b><span>Accuracy</span></div>' +
            '<div class="at-res-cell"><b>' + fmtTime(res.elapsedSec) + '</b><span>Time taken</span></div>' +
            '</div></section>' +
            '<section class="ap-card" style="margin-bottom:16px">' +
            '<h2 class="ap-h2" style="margin-top:0">Score breakdown by topic</h2>' +
            '<div class="at-bars">' + barsHtml + '</div>' +
            '<div class="ap-sticky" style="margin-top:16px"><strong>What to do next:</strong> ' + esc(coachLine) + '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:16px">' +
            '<button type="button" class="at-btn is-primary" data-open-paper="' + esc(paper.id) + '">Retake this paper</button>' +
            '<button type="button" class="at-btn is-ghost" data-go-home>Try another paper</button>' +
            '</div></section>' +
            '<section><h2 class="ap-h2">Step-by-step worked solutions</h2>' +
            '<div class="at-filter-row">' +
            filters.map(([k, lbl]) => '<button type="button" class="at-chip ' + (state.reviewFilter === k ? 'is-on' : '') + '" data-rev-filter="' + k + '">' + esc(lbl) + '</button>').join('') +
            '</div><div class="at-rev-list">' + revHtml + '</div></section>';
    }

    function render() {
        const app = root.document.getElementById('at-app');
        if (!app || !state.data) return;
        if (state.view === 'setup') app.innerHTML = renderSetup();
        else if (state.view === 'sit') app.innerHTML = renderSit();
        else if (state.view === 'result') app.innerHTML = renderResult();
        else app.innerHTML = renderHome();
    }

    function beginPaper(paperId) {
        const p = getPaper(paperId);
        if (!p) return;
        state.session = {
            paperId: p.id,
            mode: state.mode,
            negMarking: state.negMarking,
            idx: 0,
            answers: {},
            flagged: [],
            checked: {},
            remainingSec: p.durationMin * 60,
            elapsedSec: 0,
            paused: false
        };
        state.view = 'sit';
        state.modal = null;
        saveActive();
        startTimer();
        render();
        if (root.scrollTo) root.scrollTo(0, 0);
    }

    function onClick(ev) {
        const btn = ev.target.closest ? ev.target.closest('button, [data-close-modal]') : null;
        if (!btn) return;
        if (btn.hasAttribute('data-close-modal') && ev.target === btn) {
            state.modal = null;
            render();
            return;
        }
        if (btn.hasAttribute('data-go-home')) {
            stopTimer();
            state.view = 'home';
            state.modal = null;
            render();
            return;
        }
        if (btn.hasAttribute('data-open-paper')) {
            state.paperId = btn.getAttribute('data-open-paper');
            state.view = 'setup';
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
            return;
        }
        if (btn.hasAttribute('data-resume')) {
            const saved = state.store ? state.store.get() : {};
            if (saved.active && saved.active.paperId === btn.getAttribute('data-resume')) {
                state.session = saved.active;
                state.session.paused = false;
                state.view = 'sit';
                startTimer();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
            }
            return;
        }
        if (btn.hasAttribute('data-pick-mode')) {
            state.mode = btn.getAttribute('data-pick-mode');
            render();
            return;
        }
        if (btn.hasAttribute('data-start-paper')) {
            beginPaper(btn.getAttribute('data-start-paper'));
            return;
        }
        if (btn.hasAttribute('data-view-hist')) {
            const idx = Number(btn.getAttribute('data-view-hist'));
            const hist = (state.store && state.store.get().history) || [];
            if (hist[idx]) {
                state.result = hist[idx];
                state.reviewFilter = 'all';
                state.view = 'result';
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
            }
            return;
        }
        if (state.view === 'sit' && state.session) {
            const paper = getPaper(state.session.paperId);
            if (btn.hasAttribute('data-pick-opt')) {
                const optIdx = Number(btn.getAttribute('data-pick-opt'));
                state.session.answers[state.session.idx] = optIdx;
                saveActive();
                render();
                return;
            }
            if (btn.hasAttribute('data-clear-opt')) {
                delete state.session.answers[state.session.idx];
                saveActive();
                render();
                return;
            }
            if (btn.hasAttribute('data-check-practice')) {
                state.session.checked[state.session.idx] = true;
                saveActive();
                render();
                return;
            }
            if (btn.hasAttribute('data-toggle-flag')) {
                const i = state.session.idx;
                const pos = state.session.flagged.indexOf(i);
                if (pos >= 0) state.session.flagged.splice(pos, 1);
                else state.session.flagged.push(i);
                saveActive();
                render();
                return;
            }
            if (btn.hasAttribute('data-prev') && state.session.idx > 0) {
                state.session.idx -= 1;
                saveActive();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
                return;
            }
            if (btn.hasAttribute('data-next') && paper && state.session.idx < paper.questions.length - 1) {
                state.session.idx += 1;
                saveActive();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
                return;
            }
            if (btn.hasAttribute('data-jump')) {
                state.session.idx = Number(btn.getAttribute('data-jump'));
                state.modal = null;
                saveActive();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
                return;
            }
            if (btn.hasAttribute('data-open-palette')) {
                state.modal = 'palette';
                render();
                return;
            }
            if (btn.hasAttribute('data-ask-submit')) {
                state.modal = 'confirm';
                render();
                return;
            }
            if (btn.hasAttribute('data-confirm-submit')) {
                finishSession();
                return;
            }
            if (btn.hasAttribute('data-toggle-pause')) {
                state.session.paused = !state.session.paused;
                saveActive();
                render();
                return;
            }
            if (btn.hasAttribute('data-close-modal')) {
                state.modal = null;
                render();
                return;
            }
        }
        if (btn.hasAttribute('data-rev-filter')) {
            state.reviewFilter = btn.getAttribute('data-rev-filter');
            render();
        }
    }

    function onChange(ev) {
        if (ev.target && ev.target.id === 'at-neg-toggle') {
            state.negMarking = Boolean(ev.target.checked);
        }
    }

    function onKeyDown(ev) {
        if (state.view !== 'sit' || !state.session || state.session.paused || state.modal) return;
        const tag = ev.target && ev.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        const paper = getPaper(state.session.paperId);
        if (!paper) return;
        const k = ev.key.toLowerCase();
        const isChecked = state.session.mode === 'practice' && Boolean(state.session.checked[state.session.idx]);
        if (!isChecked && ['a', 'b', 'c', 'd', '1', '2', '3', '4'].includes(k)) {
            const map = { a: 0, b: 1, c: 2, d: 3, '1': 0, '2': 1, '3': 2, '4': 3 };
            state.session.answers[state.session.idx] = map[k];
            saveActive();
            render();
        } else if (k === 'm') {
            const i = state.session.idx;
            const pos = state.session.flagged.indexOf(i);
            if (pos >= 0) state.session.flagged.splice(pos, 1);
            else state.session.flagged.push(i);
            saveActive();
            render();
        } else if (ev.key === 'ArrowRight' && state.session.idx < paper.questions.length - 1) {
            state.session.idx += 1;
            saveActive();
            render();
        } else if (ev.key === 'ArrowLeft' && state.session.idx > 0) {
            state.session.idx -= 1;
            saveActive();
            render();
        }
    }

    async function fetchPapers() {
        for (const url of [DATA_URL, REL_DATA_URL]) {
            try {
                const res = await root.fetch(url, { cache: 'no-cache' });
                if (res.ok) return await res.json();
            } catch (_) { /* try next */ }
        }
        throw new Error('Could not load papers.json');
    }

    async function start() {
        const app = root.document.getElementById('at-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        try {
            const data = await fetchPapers();
            await allowed;
            state.data = data;
            state.store = createStore();
            root.document.addEventListener('click', onClick);
            root.document.addEventListener('change', onChange);
            root.document.addEventListener('keydown', onKeyDown);
            render();
        } catch (_) {
            if (app) app.innerHTML = '<div class="ap-card at-empty">Could not load the practice papers. Check your internet connection and refresh.</div>';
        }
    }

    return { start, evaluateAttempt, fmtTime, TOOL_ID };
});
