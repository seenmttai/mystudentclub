/**
 * MSC CA Fresher Program: 5.9 Psychometric and Behavioural Practice Test
 * Tool id: 'fresher-psychometric'
 * Mode 1: 30-block forced-choice Personality Consistency Test (SHL / Mercer Mettl / Aon style)
 *         with 6-trait profile bars, 12 hidden paired consistency checks, and 6 faking-good alerts.
 * Mode 2: 25 realistic CA Fresher Situational Judgement Test (SJT) scenarios (Best + Worst action)
 *         with instant Practice Mode or Timed 25-min Mock Mode and competency breakdown.
 * Mode 3: Quick Cheat Sheet for Big 4, Banking, FMCG, and GCC psychometric screening.
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherPsychometricTest = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/psychometric-test-practice/psychometric-data.json';
    const REL_DATA_URL = './psychometric-data.json';
    const TOOL_ID = 'fresher-psychometric';
    const FALLBACK_KEY = 'msc.fresher.psychometric.fallback';
    const LETTERS = ['A', 'B', 'C', 'D'];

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
        const defaults = {
            personalityHistory: [],
            personalityActive: null,
            sjtHistory: [],
            sjtActive: null,
            sjtBestScores: {}
        };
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

    /* ---------- Pure Scoring Engines (exported for unit tests) ---------- */

    function evaluatePersonality(data, answers, elapsedSec) {
        const blockIndex = {};
        const stmtLookup = {};
        data.blocks.forEach((b, bIdx) => {
            blockIndex[b.id] = bIdx;
            b.statements.forEach((s, sIdx) => {
                stmtLookup[s.id] = { blockId: b.id, blockNum: bIdx + 1, stmtIdx: sIdx, stmt: s };
            });
        });

        // 1. Compute 6-trait ipsative scores
        const traitRaw = {};
        const traitMax = {};
        data.traits.forEach(t => { traitRaw[t.id] = 0; traitMax[t.id] = 0; });

        const fakingFlags = [];
        let answeredBlocks = 0;

        data.blocks.forEach(b => {
            const ans = answers[b.id];
            if (ans && ans.most !== undefined && ans.least !== undefined) answeredBlocks += 1;
            b.statements.forEach((s, sIdx) => {
                const isMost = ans && ans.most === sIdx;
                const isLeast = ans && ans.least === sIdx;
                if (s.idealised) {
                    if (isMost) {
                        fakingFlags.push({
                            blockId: b.id,
                            blockNum: blockIndex[b.id] + 1,
                            trait: s.trait,
                            text: s.text
                        });
                    }
                    return;
                }
                traitMax[s.trait] += 1;
                if (isMost) traitRaw[s.trait] += s.polarity;
                else if (isLeast) traitRaw[s.trait] -= s.polarity;
            });
        });

        const traitProfiles = data.traits.map(t => {
            const maxSpan = Math.max(1, traitMax[t.id]);
            // Ipsative raw spans [-maxSpan, +maxSpan]; map smoothly into 12–96% so relative strengths read clearly
            const norm = (traitRaw[t.id] + maxSpan) / (2 * maxSpan);
            const pct = Math.max(12, Math.min(96, Math.round(12 + norm * 84)));
            const band = pct >= 68 ? 'Strong' : pct >= 46 ? 'Balanced' : 'Watch';
            const note = pct >= 68 ? t.highNote : pct >= 46 ? t.midNote : t.lowNote;
            return {
                id: t.id,
                name: t.name,
                short: t.short,
                raw: traitRaw[t.id],
                pct,
                band,
                note,
                hrLooksFor: t.hrLooksFor
            };
        });

        // 2. Check all 12 hidden consistency pairs
        const pairChecks = data.consistencyPairs.map(pair => {
            const info1 = stmtLookup[pair.first.stmtId];
            const info2 = stmtLookup[pair.second.stmtId];
            const a1 = answers[pair.first.blockId] || {};
            const a2 = answers[pair.second.blockId] || {};
            const pick1 = a1.most === info1.stmtIdx ? 'most' : a1.least === info1.stmtIdx ? 'least' : 'neutral';
            const pick2 = a2.most === info2.stmtIdx ? 'most' : a2.least === info2.stmtIdx ? 'least' : 'neutral';

            let contradicted = false;
            if (pair.relation === 'same') {
                contradicted = (pick1 === 'most' && pick2 === 'least') || (pick1 === 'least' && pick2 === 'most');
            } else {
                // Opposite-stance pair: claiming BOTH opposing extremes as Most like me is an unmistakable contradiction
                contradicted = (pick1 === 'most' && pick2 === 'most');
            }

            const traitObj = data.traits.find(t => t.id === pair.trait);
            return {
                id: pair.id,
                trait: pair.trait,
                traitName: traitObj ? traitObj.name : pair.trait,
                relation: pair.relation,
                contradicted,
                why: pair.why,
                first: { blockNum: info1.blockNum, text: info1.stmt.text, pick: pick1 },
                second: { blockNum: info2.blockNum, text: info2.stmt.text, pick: pick2 }
            };
        });

        const contradictions = pairChecks.filter(p => p.contradicted);
        const alignedPairs = pairChecks.length - contradictions.length;
        // Each direct contradiction drops Consistency sharply (real SHL/Mettl auto-flags at 3+ contradictions)
        const consistencyPct = Math.max(10, Math.round(100 - contradictions.length * 14));

        // 3. Faking-Good / Social Desirability score
        const saintlyPicked = fakingFlags.length;
        const authenticityPct = Math.max(15, Math.round(100 - saintlyPicked * 18));
        const fakingBand = saintlyPicked <= 1
            ? 'Natural & Credible'
            : saintlyPicked === 2
                ? 'Mild Impression Management'
                : 'High Faking-Good Alert';
        const fakingRisk = saintlyPicked <= 1 ? 'low' : saintlyPicked === 2 ? 'warn' : 'high';

        // 4. Overall Reliability Score & Screening Verdict
        const reliabilityPct = Math.round(consistencyPct * 0.7 + authenticityPct * 0.3);
        let verdict = 'Cleared — Credible & Consistent Profile';
        let verdictTone = 'ok';
        if (contradictions.length >= 3 || saintlyPicked >= 3 || reliabilityPct < 65) {
            verdict = 'High Risk — Likely Flagged by HR Auto-Screen';
            verdictTone = 'no';
        } else if (contradictions.length >= 1 || saintlyPicked === 2 || reliabilityPct < 82) {
            verdict = 'Borderline — Tighten Consistency Before Real Test';
            verdictTone = 'warn';
        }

        const totalSec = Math.max(1, Math.round(elapsedSec || 0));
        const avgSecPerBlock = Math.round(totalSec / Math.max(1, answeredBlocks));
        const topTrait = traitProfiles.slice().sort((a, b) => b.pct - a.pct)[0];

        return {
            at: Date.now(),
            answeredBlocks,
            totalBlocks: data.blocks.length,
            elapsedSec: totalSec,
            avgSecPerBlock,
            consistencyPct,
            alignedPairs,
            totalPairs: pairChecks.length,
            contradictions,
            pairChecks,
            saintlyPicked,
            totalSaintly: 6,
            fakingFlags,
            authenticityPct,
            fakingBand,
            fakingRisk,
            reliabilityPct,
            verdict,
            verdictTone,
            topTraitName: topTrait ? topTrait.short : '',
            traitProfiles
        };
    }

    function scoreSjtItem(scenario, pick) {
        if (!pick || pick.best === undefined || pick.worst === undefined) {
            return { points: 0, max: 2, bestRight: false, worstRight: false, inverted: false, skipped: true };
        }
        const bestRight = pick.best === scenario.best;
        const worstRight = pick.worst === scenario.worst;
        const inverted = pick.best === scenario.worst || pick.worst === scenario.best;
        const points = (bestRight ? 1 : 0) + (worstRight ? 1 : 0);
        return { points, max: 2, bestRight, worstRight, inverted, skipped: false };
    }

    function evaluateSjt(scenarios, answers, mode, domainFilter, elapsedSec) {
        let earned = 0;
        let exact = 0;
        let partial = 0;
        let missed = 0;
        let skipped = 0;
        const compMap = {};

        const items = scenarios.map(sc => {
            const pick = answers[sc.id];
            const res = scoreSjtItem(sc, pick);
            earned += res.points;
            if (res.skipped) skipped += 1;
            else if (res.points === 2) exact += 1;
            else if (res.points === 1) partial += 1;
            else missed += 1;

            if (!compMap[sc.competency]) {
                compMap[sc.competency] = { competency: sc.competency, earned: 0, max: 0, count: 0 };
            }
            compMap[sc.competency].earned += res.points;
            compMap[sc.competency].max += 2;
            compMap[sc.competency].count += 1;

            return {
                id: sc.id,
                pick: pick ? { best: pick.best, worst: pick.worst } : null,
                points: res.points,
                bestRight: res.bestRight,
                worstRight: res.worstRight,
                inverted: res.inverted,
                skipped: res.skipped
            };
        });

        const maxPoints = scenarios.length * 2;
        const pct = maxPoints ? Math.round((earned / maxPoints) * 100) : 0;
        const competencies = Object.values(compMap)
            .map(c => Object.assign({}, c, { pct: Math.round((c.earned / Math.max(1, c.max)) * 100) }))
            .sort((a, b) => a.pct - b.pct);

        return {
            at: Date.now(),
            mode,
            domainFilter,
            count: scenarios.length,
            earned,
            maxPoints,
            pct,
            exact,
            partial,
            missed,
            skipped,
            elapsedSec: Math.max(1, Math.round(elapsedSec || 0)),
            competencies,
            items
        };
    }

    /* ---------- State ---------- */

    let state = {
        data: null,
        store: null,
        tab: 'personality',       // 'personality' | 'sjt' | 'cheatsheet'
        // Mode 1: Personality
        pView: 'hub',             // 'hub' | 'sit' | 'result'
        pSession: null,           // { idx, answers: { [blockId]: { most, least } }, elapsedSec }
        pResult: null,
        // Mode 2: SJT
        sView: 'hub',             // 'hub' | 'sit' | 'result'
        sMode: 'practice',        // 'practice' | 'timed'
        sDomain: 'all',
        sSession: null,           // { mode, domain, ids, idx, answers: { [id]: { best, worst } }, checked: {}, remainingSec, elapsedSec, paused }
        sResult: null,
        sRevFilter: 'all',        // 'all' | 'miss' | 'partial' | 'exact'
        // Modals & timer
        modal: null,              // null | 'p-palette' | 'p-confirm' | 's-palette' | 's-confirm'
        timerHandle: null
    };

    function stopTimer() {
        if (state.timerHandle) {
            clearInterval(state.timerHandle);
            state.timerHandle = null;
        }
    }

    function saveProgress() {
        if (!state.store) return;
        state.store.update(d => {
            d.personalityActive = state.pSession ? JSON.parse(JSON.stringify(state.pSession)) : null;
            d.sjtActive = state.sSession ? JSON.parse(JSON.stringify(state.sSession)) : null;
            return d;
        });
    }

    function updateTimerDom() {
        const pEl = root.document.getElementById('ps-p-timer');
        if (pEl && state.pSession) pEl.textContent = fmtTime(state.pSession.elapsedSec);

        const sEl = root.document.getElementById('ps-s-timer');
        if (sEl && state.sSession) {
            if (state.sSession.mode === 'timed') {
                sEl.textContent = fmtTime(state.sSession.remainingSec);
                sEl.className = 'ps-timer' + (state.sSession.remainingSec <= 120 ? ' is-low' : state.sSession.remainingSec <= 300 ? ' is-warn' : '');
            } else {
                sEl.textContent = fmtTime(state.sSession.elapsedSec);
                sEl.className = 'ps-timer';
            }
        }
    }

    function ensureTimerRunning() {
        stopTimer();
        const needsP = state.tab === 'personality' && state.pView === 'sit' && state.pSession;
        const needsS = state.tab === 'sjt' && state.sView === 'sit' && state.sSession && !state.sSession.paused;
        if (!needsP && !needsS) return;

        state.timerHandle = setInterval(() => {
            if (state.tab === 'personality' && state.pView === 'sit' && state.pSession) {
                state.pSession.elapsedSec += 1;
                updateTimerDom();
                if (state.pSession.elapsedSec % 10 === 0) saveProgress();
            } else if (state.tab === 'sjt' && state.sView === 'sit' && state.sSession && !state.sSession.paused) {
                state.sSession.elapsedSec += 1;
                if (state.sSession.mode === 'timed') {
                    state.sSession.remainingSec = Math.max(0, state.sSession.remainingSec - 1);
                    updateTimerDom();
                    if (state.sSession.remainingSec % 5 === 0) saveProgress();
                    if (state.sSession.remainingSec <= 0) finishSjt();
                } else {
                    updateTimerDom();
                    if (state.sSession.elapsedSec % 10 === 0) saveProgress();
                }
            }
        }, 1000);
    }

    function getSjtList(ids) {
        const map = {};
        state.data.sjtScenarios.forEach(s => { map[s.id] = s; });
        return ids.map(id => map[id]).filter(Boolean);
    }

    function finishPersonality() {
        stopTimer();
        if (!state.pSession) return;
        const res = evaluatePersonality(state.data, state.pSession.answers, state.pSession.elapsedSec);
        state.pResult = res;
        state.pSession = null;
        state.modal = null;
        state.pView = 'result';
        if (state.store) {
            state.store.update(d => {
                d.personalityActive = null;
                d.personalityHistory = [res].concat(d.personalityHistory || []).slice(0, 15);
                return d;
            });
        }
        render();
        if (root.scrollTo) root.scrollTo(0, 0);
    }

    function finishSjt() {
        stopTimer();
        if (!state.sSession) return;
        const scenarios = getSjtList(state.sSession.ids);
        const res = evaluateSjt(scenarios, state.sSession.answers, state.sSession.mode, state.sSession.domain, state.sSession.elapsedSec);
        state.sResult = res;
        state.sSession = null;
        state.modal = null;
        state.sRevFilter = 'all';
        state.sView = 'result';
        if (state.store) {
            state.store.update(d => {
                d.sjtActive = null;
                d.sjtHistory = [res].concat(d.sjtHistory || []).slice(0, 20);
                d.sjtBestScores = d.sjtBestScores || {};
                res.items.forEach(it => {
                    if (!it.skipped) {
                        const prev = d.sjtBestScores[it.id] || 0;
                        if (it.points >= prev) d.sjtBestScores[it.id] = it.points;
                    }
                });
                return d;
            });
        }
        render();
        if (root.scrollTo) root.scrollTo(0, 0);
    }

    /* ---------- Renderers ---------- */

    function renderSummaryStrip(saved) {
        const pHist = saved.personalityHistory || [];
        const latestP = pHist[0];
        const sHist = saved.sjtHistory || [];
        const bestSjt = sHist.length ? sHist.reduce((best, h) => (h.pct > best.pct ? h : best), sHist[0]) : null;
        const practisedSjt = Object.keys(saved.sjtBestScores || {}).length;

        const consVal = latestP ? latestP.consistencyPct + '%' : 'Not taken';
        const consCls = !latestP ? '' : latestP.consistencyPct >= 86 ? 'is-ok' : latestP.consistencyPct >= 72 ? 'is-warn' : 'is-no';

        const fakeVal = latestP
            ? (latestP.fakingRisk === 'low' ? 'Natural' : latestP.fakingRisk === 'warn' ? 'Borderline' : 'Alert (' + latestP.saintlyPicked + '/6)')
            : '—';
        const fakeCls = !latestP ? '' : latestP.fakingRisk === 'low' ? 'is-ok' : latestP.fakingRisk === 'warn' ? 'is-warn' : 'is-no';

        const sjtVal = bestSjt ? bestSjt.pct + '%' : (practisedSjt ? practisedSjt + '/25' : '0/25');
        const sjtCls = !bestSjt ? '' : bestSjt.pct >= 76 ? 'is-ok' : bestSjt.pct >= 58 ? 'is-warn' : 'is-no';

        return '<div class="ps-summary-strip">' +
            '<div class="ps-stat"><span class="ps-stat-val ' + consCls + '">' + esc(consVal) + '</span><span class="ps-stat-lbl">Consistency Score</span></div>' +
            '<div class="ps-stat"><span class="ps-stat-val ' + fakeCls + '">' + esc(fakeVal) + '</span><span class="ps-stat-lbl">Faking-Good Check</span></div>' +
            '<div class="ps-stat"><span class="ps-stat-val ' + sjtCls + '">' + esc(sjtVal) + '</span><span class="ps-stat-lbl">' + (bestSjt ? 'Best SJT Score' : 'SJT Completed') + '</span></div>' +
            '</div>';
    }

    function renderPersonalityHub(saved) {
        const active = saved.personalityActive;
        const hist = saved.personalityHistory || [];
        const activeDone = active ? Object.values(active.answers || {}).filter(a => a && a.most !== undefined && a.least !== undefined).length : 0;

        const histHtml = hist.length
            ? '<section class="ap-card" style="margin-top:16px"><h2 class="ap-h2" style="margin-top:0">Your Past Personality Reports</h2>' +
              '<div class="ps-hist-list">' +
              hist.slice(0, 6).map((h, i) => '<div class="ps-hist-row"><div>' +
                  '<strong>Consistency ' + h.consistencyPct + '% · ' + esc(h.fakingBand) + '</strong>' +
                  '<div class="ps-meta">' + esc(fmtDate(h.at)) + ' · ' + fmtTime(h.elapsedSec) + ' · Top trait: ' + esc(h.topTraitName) + '</div></div>' +
                  '<button type="button" class="ps-btn is-ghost is-sm" data-view-p-hist="' + i + '">View Report</button></div>').join('') +
              '</div></section>'
            : '';

        return '<section class="ap-card">' +
            '<span class="ps-pill">SHL / Mercer Mettl / Aon Forced-Choice Format</span>' +
            '<h2 class="ap-h2" style="margin-top:8px">30-Block Personality Consistency Test</h2>' +
            '<p class="ap-lede">Each block gives three realistic CA workplace statements. Pick ONE <strong>Most like me</strong> and ONE <strong>Least like me</strong>. Takes 12–15 minutes — zero trick trivia, pure screening diagnostics.</p>' +
            '<div class="ps-feature-grid">' +
            '<div class="ps-feature-box"><strong>6 Core CA Trait Bars</strong><span>Detail &amp; Audit Rigour, Ownership, Stakeholder Composure, Deadline Resilience, Ethical Integrity, and Commercial Adaptability.</span></div>' +
            '<div class="ps-feature-box"><strong>12 Hidden Consistency Pairs</strong><span>Flags exact statement pairs where you contradicted yourself — the #1 reason sharp CA freshers silently fail Big 4 screens.</span></div>' +
            '<div class="ps-feature-box"><strong>Faking-Good Alert</strong><span>Detects saintly zero-flaw answers that trip automated HR impression-management filters.</span></div>' +
            '</div>' +
            '<div class="ap-sticky"><strong>Mentor Rule:</strong> Answer with your real structured workplace self from Block 1 to Block 30. Do not overthink individual statements — steady instincts beat trying to game the test.</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:16px">' +
            (active ? '<button type="button" class="ps-btn is-primary" data-p-resume>Resume Test (' + activeDone + '/30 done)</button>' : '') +
            '<button type="button" class="ps-btn ' + (active ? 'is-ghost' : 'is-primary') + '" data-p-start>' + (active ? 'Start Fresh 30-Block Run' : 'Start 30-Block Personality Test') + '</button>' +
            '</div></section>' + histHtml;
    }

    function renderPersonalityPalette(sess) {
        const blocks = state.data.blocks;
        const doneCnt = blocks.filter(b => {
            const a = sess.answers[b.id];
            return a && a.most !== undefined && a.least !== undefined;
        }).length;
        const btns = blocks.map((b, i) => {
            const a = sess.answers[b.id];
            const cls = ['ps-pal-btn'];
            if (a && a.most !== undefined && a.least !== undefined) cls.push('is-done');
            else if (a && (a.most !== undefined || a.least !== undefined)) cls.push('is-part');
            if (i === sess.idx) cls.push('is-cur');
            return '<button type="button" class="' + cls.join(' ') + '" data-p-jump="' + i + '" aria-label="Block ' + (i + 1) + '">' + (i + 1) + '</button>';
        }).join('');
        return '<p class="ps-meta" style="margin:0 0 6px">' + doneCnt + ' of 30 blocks complete</p>' +
            '<div class="ps-palette-grid">' + btns + '</div>';
    }

    function renderPersonalitySit() {
        const sess = state.pSession;
        const blocks = state.data.blocks;
        const block = blocks[sess.idx];
        const ans = sess.answers[block.id] || {};
        const doneCnt = blocks.filter(b => {
            const a = sess.answers[b.id];
            return a && a.most !== undefined && a.least !== undefined;
        }).length;
        const pct = Math.round((doneCnt / blocks.length) * 100);
        const bothPicked = ans.most !== undefined && ans.least !== undefined;

        const stmtsHtml = block.statements.map((st, sIdx) => {
            const isMost = ans.most === sIdx;
            const isLeast = ans.least === sIdx;
            const isNeutral = bothPicked && !isMost && !isLeast;
            const cls = ['ps-stmt-card'];
            if (isMost) cls.push('is-most');
            else if (isLeast) cls.push('is-least');
            else if (isNeutral) cls.push('is-neutral');

            return '<div class="' + cls.join(' ') + '">' +
                '<div class="ps-stmt-top"><span class="ps-stmt-key">' + LETTERS[sIdx] + '</span>' +
                '<p class="ps-stmt-txt">' + esc(st.text) + '</p></div>' +
                '<div class="ps-pick-row">' +
                '<button type="button" class="ps-pick-btn ' + (isMost ? 'is-most-on' : '') + '" data-p-pick="most" data-stmt-idx="' + sIdx + '">' + (isMost ? '✓ Most like me' : 'Most like me') + '</button>' +
                '<button type="button" class="ps-pick-btn ' + (isLeast ? 'is-least-on' : '') + '" data-p-pick="least" data-stmt-idx="' + sIdx + '">' + (isLeast ? '✕ Least like me' : 'Least like me') + '</button>' +
                '</div>' +
                (isNeutral ? '<span class="ps-neutral-tag">● Left in between (neutral)</span>' : '') +
                '</div>';
        }).join('');

        const palBody = renderPersonalityPalette(sess);
        let modalHtml = '';
        if (state.modal === 'p-palette') {
            modalHtml = '<div class="ps-modal-backdrop" data-close-modal><div class="ps-modal" role="dialog" aria-modal="true" aria-label="Block navigator">' +
                '<h3>Block Navigator (30 Blocks)</h3>' + palBody +
                '<div style="display:flex;gap:8px;margin-top:14px">' +
                '<button type="button" class="ps-btn is-ok" style="flex:1" data-p-ask-submit>Finish &amp; Score</button>' +
                '<button type="button" class="ps-btn is-ghost" data-close-modal>Close</button></div></div></div>';
        } else if (state.modal === 'p-confirm') {
            const left = blocks.length - doneCnt;
            modalHtml = '<div class="ps-modal-backdrop" data-close-modal><div class="ps-modal" role="dialog" aria-modal="true" aria-label="Submit personality test">' +
                '<h3>Generate Your Profile Report?</h3>' +
                '<p style="font-size:14px;color:var(--ap-muted);margin:0 0 14px">You have completed <strong>' + doneCnt + ' of 30</strong> blocks' +
                (left > 0 ? ' (' + left + ' still incomplete — finishing all 30 gives the sharpest consistency check).' : '. All 12 consistency checks are ready.') + '</p>' +
                '<div style="display:flex;gap:8px">' +
                '<button type="button" class="ps-btn is-ok" style="flex:1" data-p-confirm-submit>See Profile Report</button>' +
                '<button type="button" class="ps-btn is-ghost" data-close-modal>Keep Going</button></div></div></div>';
        }

        return '<div class="ps-sit-bar">' +
            '<div class="ps-sit-title">Block ' + (sess.idx + 1) + ' of ' + blocks.length + ' · Personality Consistency</div>' +
            '<div class="ps-sit-right">' +
            '<span id="ps-p-timer" class="ps-timer">' + fmtTime(sess.elapsedSec) + '</span>' +
            '<button type="button" class="ps-btn is-ok is-sm" data-p-ask-submit>Finish</button>' +
            '</div></div>' +
            '<div class="ps-progress-track" aria-hidden="true"><div class="ps-progress-fill" style="width:' + pct + '%"></div></div>' +
            '<div class="ps-sit-layout"><div>' +
            '<section class="ap-card">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px">' +
            '<span class="ps-pill">Block ' + (sess.idx + 1) + ' / ' + blocks.length + '</span>' +
            '<span class="ps-meta">' + (bothPicked ? '✓ Both picked' : ans.most !== undefined ? 'Now pick Least like me' : ans.least !== undefined ? 'Now pick Most like me' : 'Pick 1 Most & 1 Least') + '</span></div>' +
            '<div class="ps-inst-banner">Choose <strong>one</strong> statement that is <strong>Most like you</strong> at work and <strong>one</strong> that is <strong>Least like you</strong>. The third stays in between.</div>' +
            '<div class="ps-stmt-list">' + stmtsHtml + '</div>' +
            '</section>' +
            '<div class="ps-bottom-bar">' +
            '<button type="button" class="ps-btn is-ghost" data-p-prev ' + (sess.idx === 0 ? 'disabled' : '') + '>← Prev</button>' +
            '<button type="button" class="ps-btn is-ghost ps-mobile-pal-btn" data-open-modal="p-palette">Grid (' + doneCnt + '/30)</button>' +
            (sess.idx === blocks.length - 1
                ? '<button type="button" class="ps-btn is-ok" data-p-ask-submit>See Report →</button>'
                : '<button type="button" class="ps-btn is-primary" data-p-next ' + (bothPicked ? '' : 'disabled') + '>Next →</button>') +
            '</div></div>' +
            '<aside class="ap-card ps-palette-desk"><h3 style="margin:0 0 6px;font-size:15px;color:var(--ap-navy)">Block Navigator</h3>' +
            palBody +
            '<button type="button" class="ps-btn is-ok" style="width:100%;margin-top:8px" data-p-ask-submit>Finish &amp; Score</button>' +
            '<button type="button" class="ps-btn is-ghost is-sm" style="width:100%;margin-top:8px" data-p-exit>Save &amp; Back to Hub</button>' +
            '</aside></div>' + modalHtml;
    }

    function pickLabel(p) {
        if (p === 'most') return 'MOST like me';
        if (p === 'least') return 'LEAST like me';
        return 'Neutral';
    }

    function renderPersonalityResult() {
        const res = state.pResult;
        if (!res) return renderPersonalityHub(state.store ? state.store.get() : {});

        const traitBarsHtml = res.traitProfiles.map(t => {
            const fillCls = t.pct >= 68 ? 'is-good' : t.pct < 46 ? 'is-weak' : '';
            const pillCls = t.band === 'Strong' ? 'is-ok' : t.band === 'Watch' ? 'is-no' : '';
            return '<div class="ps-trait-item">' +
                '<div class="ps-bar-top"><strong>' + esc(t.name) + '</strong>' +
                '<div style="display:flex;align-items:center;gap:6px"><span class="ps-pill ' + pillCls + '">' + esc(t.band) + '</span><strong>' + t.pct + '%</strong></div></div>' +
                '<div class="ps-bar-track"><div class="ps-bar-fill ' + fillCls + '" style="width:' + t.pct + '%"></div></div>' +
                '<p class="ps-trait-note">' + esc(t.note) + '</p>' +
                '<p class="ps-trait-hr"><strong>What HR / Big 4 looks for:</strong> ' + esc(t.hrLooksFor) + '</p>' +
                '</div>';
        }).join('');

        const contradictionsHtml = res.contradictions.length
            ? '<p style="margin:0 0 10px;font-size:14px;color:var(--ap-muted)"><strong>' + res.contradictions.length + ' contradictory pair' + (res.contradictions.length === 1 ? '' : 's') + ' detected</strong> out of ' + res.totalPairs + ' hidden consistency checks. Real SHL / Mercer Mettl portals flag profiles like this automatically:</p>' +
              '<div class="ps-flag-list">' +
              res.contradictions.map((c, idx) => '<article class="ps-flag-card">' +
                  '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;align-items:center">' +
                  '<strong style="color:var(--ps-no);font-size:14px">Contradiction #' + (idx + 1) + ' · ' + esc(c.traitName) + '</strong>' +
                  '<span class="ps-pill is-no">' + (c.relation === 'same' ? 'Same-stance flip' : 'Opposite-stance clash') + '</span></div>' +
                  '<div class="ps-pair-grid">' +
                  '<div class="ps-pair-side"><div class="ps-meta" style="margin-bottom:4px">Block ' + c.first.blockNum + ' · You picked: <strong>' + pickLabel(c.first.pick) + '</strong></div>“' + esc(c.first.text) + '”</div>' +
                  '<div class="ps-pair-side"><div class="ps-meta" style="margin-bottom:4px">Block ' + c.second.blockNum + ' · You picked: <strong>' + pickLabel(c.second.pick) + '</strong></div>“' + esc(c.second.text) + '”</div>' +
                  '</div>' +
                  '<p style="margin:0;font-size:13.5px;color:var(--ap-ink);line-height:1.5"><strong>Why HR flags this:</strong> ' + esc(c.why) + '</p>' +
                  '</article>').join('') +
              '</div>'
            : '<div class="ps-clean-banner"><strong>Clean Sweep — Zero Contradictions (12/12 aligned)!</strong> Across every hidden rephrased and opposite-stance check, your answers stayed steady. That puts you ahead of candidates who get auto-filtered on reliability.</div>';

        const allPairsDetails = '<details class="ps-details-box"><summary>Inspect all ' + res.totalPairs + ' hidden consistency pairs (' + res.alignedPairs + ' aligned, ' + res.contradictions.length + ' flagged)</summary>' +
            '<div class="ps-details-inner">' +
            res.pairChecks.map(p => '<div style="padding:9px 11px;border-radius:9px;background:#fff;border:1px solid var(--ap-border);font-size:13px">' +
                '<div style="display:flex;justify-content:space-between;gap:6px;align-items:center;margin-bottom:4px"><strong>' + esc(p.traitName) + ' (Block ' + p.first.blockNum + ' ↔ Block ' + p.second.blockNum + ')</strong>' +
                '<span class="ps-pill ' + (p.contradicted ? 'is-no' : 'is-ok') + '">' + (p.contradicted ? 'Contradicted' : 'Consistent') + '</span></div>' +
                '<div class="ps-meta">B' + p.first.blockNum + ': ' + pickLabel(p.first.pick) + ' · B' + p.second.blockNum + ': ' + pickLabel(p.second.pick) + '</div></div>').join('') +
            '</div></details>';

        const fakingHtml = res.fakingFlags.length
            ? '<div class="ps-flag-card ' + (res.fakingRisk === 'high' ? '' : 'is-warn') + '" style="margin-top:10px">' +
              '<strong style="display:block;color:' + (res.fakingRisk === 'high' ? 'var(--ps-no)' : 'var(--ps-warn)') + ';font-size:14.5px;margin-bottom:4px">' +
              esc(res.fakingBand) + ' · ' + res.saintlyPicked + ' of 6 saintly trap statements picked as MOST</strong>' +
              '<p style="margin:0 0 10px;font-size:13.5px;line-height:1.5;color:var(--ap-ink)">Choosing "Most like me" on zero-flaw statements trips HR impression-management filters. These items triggered your warning:</p>' +
              '<ul class="ps-list">' + res.fakingFlags.map(f => '<li><strong>Block ' + f.blockNum + ':</strong> “' + esc(f.text) + '”</li>').join('') + '</ul>' +
              '<p style="margin:10px 0 0;font-size:13.5px;color:var(--ap-muted)"><strong>Fix:</strong> Leave saintly "never make a slip / never feel stress" statements Neutral or Least, and pick real working habits as Most.</p></div>'
            : '<div class="ps-clean-banner" style="margin-top:10px"><strong>Natural &amp; Credible (0/6 saintly traps picked as Most).</strong> You avoided every zero-flaw impression-management trap — your profile reads as authentic rather than rehearsed.</div>';

        const paceNote = res.avgSecPerBlock < 5
            ? '<div class="ap-sticky" style="margin-top:14px"><strong>Pacing Alert (' + res.avgSecPerBlock + 's / block):</strong> Clicking faster than 5 seconds per block trips random-answering flags on real SHL &amp; Mettl portals. Slow down to 25–40 seconds per block.</div>'
            : res.avgSecPerBlock > 65
                ? '<div class="ap-sticky" style="margin-top:14px"><strong>Pacing Tip (' + res.avgSecPerBlock + 's / block):</strong> Aim for 30–40 seconds per block. Spending over a minute on a triad increases second-guessing and creates contradictions later.</div>'
                : '<div class="ap-sticky" style="margin-top:14px"><strong>Spot-on Pace (' + res.avgSecPerBlock + 's / block):</strong> Right inside the 25–45 second sweet spot where instincts stay fast and consistent.</div>';

        return '<button type="button" class="ps-btn is-ghost is-sm" style="margin-bottom:12px" data-p-hub>← Personality Hub</button>' +
            '<section class="ps-res-hero">' +
            '<span class="ps-res-band is-' + res.verdictTone + '">' + esc(res.verdict) + '</span>' +
            '<div class="ps-res-score">' + res.consistencyPct + '% <span style="font-size:19px;font-weight:700;opacity:0.86">Consistency Score</span></div>' +
            '<p class="ps-res-sub">Combined Reliability: ' + res.reliabilityPct + '% · ' + res.alignedPairs + '/' + res.totalPairs + ' hidden pairs aligned · ' + esc(res.fakingBand) + '</p>' +
            '<div class="ps-res-grid">' +
            '<div class="ps-res-cell"><b>' + res.alignedPairs + '/' + res.totalPairs + '</b><span>Pairs Consistent</span></div>' +
            '<div class="ps-res-cell"><b>' + res.saintlyPicked + '/6</b><span>Saintly Traps</span></div>' +
            '<div class="ps-res-cell"><b>' + res.avgSecPerBlock + 's</b><span>Avg / Block</span></div>' +
            '<div class="ps-res-cell"><b>' + esc(res.topTraitName) + '</b><span>Lead CA Trait</span></div>' +
            '</div></section>' +
            '<section class="ap-card" style="margin-bottom:16px">' +
            '<h2 class="ap-h2" style="margin-top:0">Consistency &amp; Faking-Good Audit</h2>' +
            contradictionsHtml +
            fakingHtml +
            allPairsDetails +
            paceNote +
            '</section>' +
            '<section class="ap-card" style="margin-bottom:16px">' +
            '<h2 class="ap-h2" style="margin-top:0">Your 6-Trait CA Workplace Profile</h2>' +
            '<p class="ap-lede" style="margin-top:0">Ipsative bars reflect your relative workplace preferences across all 30 forced-choice triads — not a pass/fail IQ grade.</p>' +
            '<div class="ps-bars">' + traitBarsHtml + '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:18px">' +
            '<button type="button" class="ps-btn is-primary" data-p-start>Retake 30-Block Test</button>' +
            '<button type="button" class="ps-btn is-ok" data-tab="sjt">Practise 25 CA SJT Scenarios →</button>' +
            '</div></section>';
    }

    /* ---------- Mode 2: SJT Renderers ---------- */

    function renderSjtHub(saved) {
        const active = saved.sjtActive;
        const hist = saved.sjtHistory || [];
        const domCounts = { all: state.data.sjtScenarios.length };
        state.data.sjtScenarios.forEach(s => { domCounts[s.domain] = (domCounts[s.domain] || 0) + 1; });
        const selectedCount = domCounts[state.sDomain] || state.data.sjtScenarios.length;

        const chips = state.data.sjtDomains.map(d =>
            '<button type="button" class="ps-chip ' + (state.sDomain === d.id ? 'is-on' : '') + '" data-s-domain="' + esc(d.id) + '">' + esc(d.label) + (d.id !== 'all' ? ' (' + (domCounts[d.id] || 0) + ')' : '') + '</button>'
        ).join('');

        const histHtml = hist.length
            ? '<section class="ap-card" style="margin-top:16px"><h2 class="ap-h2" style="margin-top:0">Recent SJT Attempts</h2><div class="ps-hist-list">' +
              hist.slice(0, 6).map((h, i) => '<div class="ps-hist-row"><div>' +
                  '<strong>' + h.earned + '/' + h.maxPoints + ' (' + h.pct + '%) · ' + (h.mode === 'timed' ? 'Timed Mock' : 'Practice') + '</strong>' +
                  '<div class="ps-meta">' + esc(fmtDate(h.at)) + ' · ' + h.exact + ' exact · ' + h.partial + ' partial · ' + fmtTime(h.elapsedSec) + '</div></div>' +
                  '<button type="button" class="ps-btn is-ghost is-sm" data-view-s-hist="' + i + '">Review</button></div>').join('') +
              '</div></section>'
            : '';

        return '<section class="ap-card">' +
            '<span class="ps-pill">Big 4 · Tax · FP&amp;A · Banking · GCC · Campus</span>' +
            '<h2 class="ap-h2" style="margin-top:8px">CA Fresher Situational Judgement Test (25 Scenarios)</h2>' +
            '<p class="ap-lede">Pick BOTH the <strong>Best Action</strong> (most effective) and the <strong>Worst Action</strong> (least effective) in real CA workplace dilemmas. Exact Best + Worst earns <strong>2/2</strong>; getting one right earns <strong>1/2</strong> partial credit.</p>' +
            '<h3 style="margin:16px 0 6px;font-size:15px;color:var(--ap-navy)">1. Choose your mode</h3>' +
            '<div class="ps-mode-grid">' +
            '<button type="button" class="ps-mode-opt ' + (state.sMode === 'practice' ? 'is-selected' : '') + '" data-s-mode="practice">' +
            '<strong>Instant Rationale Mode (Untimed)</strong>' +
            '<span>Check every scenario immediately and read the exact recruiter logic for Best, Worst, and middle options before moving on.</span></button>' +
            '<button type="button" class="ps-mode-opt ' + (state.sMode === 'timed' ? 'is-selected' : '') + '" data-s-mode="timed">' +
            '<strong>Timed Screening Mock (25 Scenarios · 25 Min)</strong>' +
            '<span>1 minute per scenario under real Big 4 / campus clock pressure, with full competency breakdown at the end.</span></button>' +
            '</div>' +
            (state.sMode === 'practice'
                ? '<h3 style="margin:14px 0 6px;font-size:15px;color:var(--ap-navy)">2. Filter workplace setting</h3><div class="ps-chip-row">' + chips + '</div>'
                : '<p class="ps-meta" style="margin:0 0 14px">Timed Mock always runs all 25 scenarios across all 5 CA domains in 25 minutes.</p>') +
            '<div style="display:flex;flex-wrap:wrap;gap:10px">' +
            (active ? '<button type="button" class="ps-btn is-primary" data-s-resume>Resume SJT (Scenario ' + (active.idx + 1) + '/' + active.ids.length + ')</button>' : '') +
            '<button type="button" class="ps-btn ' + (active ? 'is-ghost' : 'is-primary') + '" data-s-start>Start ' + (state.sMode === 'timed' ? '25-Min SJT Mock' : 'SJT Practice (' + selectedCount + ' Scenarios)') + '</button>' +
            '</div></section>' + histHtml;
    }

    function renderSjtPalette(sess, list) {
        const doneCnt = list.filter(s => {
            const a = sess.answers[s.id];
            return a && a.best !== undefined && a.worst !== undefined;
        }).length;
        const btns = list.map((s, i) => {
            const a = sess.answers[s.id];
            const cls = ['ps-pal-btn'];
            if (a && a.best !== undefined && a.worst !== undefined) cls.push('is-done');
            else if (a && (a.best !== undefined || a.worst !== undefined)) cls.push('is-part');
            if (i === sess.idx) cls.push('is-cur');
            return '<button type="button" class="' + cls.join(' ') + '" data-s-jump="' + i + '" aria-label="Scenario ' + (i + 1) + '">' + (i + 1) + '</button>';
        }).join('');
        return '<p class="ps-meta" style="margin:0 0 6px">' + doneCnt + ' of ' + list.length + ' answered</p>' +
            '<div class="ps-palette-grid">' + btns + '</div>';
    }

    function renderSjtSit() {
        const sess = state.sSession;
        const list = getSjtList(sess.ids);
        const sc = list[sess.idx];
        if (!sc) return renderSjtHub(state.store ? state.store.get() : {});

        const pick = sess.answers[sc.id] || {};
        const bothPicked = pick.best !== undefined && pick.worst !== undefined;
        const isChecked = sess.mode === 'practice' && Boolean(sess.checked[sc.id]);
        const doneCnt = list.filter(s => {
            const a = sess.answers[s.id];
            return a && a.best !== undefined && a.worst !== undefined;
        }).length;
        const pct = Math.round((doneCnt / list.length) * 100);
        const timeStr = sess.mode === 'timed' ? fmtTime(sess.remainingSec) : fmtTime(sess.elapsedSec);
        const timerCls = sess.mode === 'timed' ? (sess.remainingSec <= 120 ? ' is-low' : sess.remainingSec <= 300 ? ' is-warn' : '') : '';

        const optsHtml = sc.options.map((opt, idx) => {
            const isPickedBest = pick.best === idx;
            const isPickedWorst = pick.worst === idx;
            const cls = ['ps-sjt-opt'];
            if (isChecked) {
                if (idx === sc.best) cls.push('is-true-best');
                else if (idx === sc.worst) cls.push('is-true-worst');
            } else {
                if (isPickedBest) cls.push('is-picked-best');
                if (isPickedWorst) cls.push('is-picked-worst');
            }

            let tags = '';
            if (isChecked) {
                if (idx === sc.best) tags += '<span class="ps-pill is-ok">Official Best Action</span> ';
                if (idx === sc.worst) tags += '<span class="ps-pill is-no">Official Worst Action</span> ';
                if (isPickedBest && idx !== sc.best) tags += '<span class="ps-pill is-warn">You picked Best</span> ';
                if (isPickedWorst && idx !== sc.worst) tags += '<span class="ps-pill is-warn">You picked Worst</span> ';
            }

            return '<div class="' + cls.join(' ') + '">' +
                '<div class="ps-stmt-top"><span class="ps-stmt-key">' + LETTERS[idx] + '</span>' +
                '<div style="flex:1"><p class="ps-stmt-txt">' + esc(opt) + '</p>' +
                (tags ? '<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:5px">' + tags + '</div>' : '') +
                '</div></div>' +
                (!isChecked
                    ? '<div class="ps-pick-row">' +
                      '<button type="button" class="ps-pick-btn ' + (isPickedBest ? 'is-most-on' : '') + '" data-s-pick="best" data-opt-idx="' + idx + '">' + (isPickedBest ? '★ Best Action' : 'Best Action') + '</button>' +
                      '<button type="button" class="ps-pick-btn ' + (isPickedWorst ? 'is-least-on' : '') + '" data-s-pick="worst" data-opt-idx="' + idx + '">' + (isPickedWorst ? '✕ Worst Action' : 'Worst Action') + '</button>' +
                      '</div>'
                    : '') +
                '</div>';
        }).join('');

        let rationaleHtml = '';
        if (isChecked) {
            const scored = scoreSjtItem(sc, pick);
            const rCls = scored.points === 2 ? '' : scored.points === 1 ? 'is-partial' : 'is-miss';
            const headline = scored.points === 2
                ? '2/2 Full Marks — Exact Best & Worst match!'
                : scored.points === 1
                    ? '1/2 Partial Credit — ' + (scored.bestRight ? 'Best right, check Worst red flag' : 'Worst right, sharpen Best action')
                    : '0/2 — Study the recruiter rubric below';
            rationaleHtml = '<div class="ps-rationale ' + rCls + '">' +
                '<strong style="font-size:15px;color:var(--ap-navy)">' + esc(headline) + '</strong>' +
                '<p><strong>Why Option ' + LETTERS[sc.best] + ' is Best:</strong> ' + esc(sc.rationale.bestWhy) + '</p>' +
                '<p><strong>Why Option ' + LETTERS[sc.worst] + ' is Worst:</strong> ' + esc(sc.rationale.worstWhy) + '</p>' +
                '<p style="color:var(--ap-muted)"><strong>Middle options:</strong> ' + esc(sc.rationale.middleNote) + '</p>' +
                '</div>';
        }

        const palBody = renderSjtPalette(sess, list);
        let modalHtml = '';
        if (state.modal === 's-palette') {
            modalHtml = '<div class="ps-modal-backdrop" data-close-modal><div class="ps-modal" role="dialog" aria-modal="true" aria-label="SJT Navigator">' +
                '<h3>Scenario Navigator</h3>' + palBody +
                '<div style="display:flex;gap:8px;margin-top:14px">' +
                '<button type="button" class="ps-btn is-ok" style="flex:1" data-s-ask-submit>Finish SJT</button>' +
                '<button type="button" class="ps-btn is-ghost" data-close-modal>Close</button></div></div></div>';
        } else if (state.modal === 's-confirm') {
            const left = list.length - doneCnt;
            modalHtml = '<div class="ps-modal-backdrop" data-close-modal><div class="ps-modal" role="dialog" aria-modal="true" aria-label="Submit SJT">' +
                '<h3>Submit SJT Round?</h3>' +
                '<p style="font-size:14px;color:var(--ap-muted);margin:0 0 14px">You answered <strong>' + doneCnt + ' of ' + list.length + '</strong> scenarios' + (left > 0 ? ' (' + left + ' incomplete).' : '.') + '</p>' +
                '<div style="display:flex;gap:8px">' +
                '<button type="button" class="ps-btn is-ok" style="flex:1" data-s-confirm-submit>Submit &amp; Score</button>' +
                '<button type="button" class="ps-btn is-ghost" data-close-modal>Keep Going</button></div></div></div>';
        }

        return '<div class="ps-sit-bar">' +
            '<div class="ps-sit-title">Scenario ' + (sess.idx + 1) + ' of ' + list.length + ' · ' + esc(sc.domainLabel) + '</div>' +
            '<div class="ps-sit-right">' +
            '<span id="ps-s-timer" class="ps-timer' + timerCls + '">' + timeStr + '</span>' +
            (sess.mode === 'timed' ? '<button type="button" class="ps-btn is-ghost is-sm" data-s-pause>' + (sess.paused ? 'Resume' : 'Pause') + '</button>' : '') +
            '<button type="button" class="ps-btn is-ok is-sm" data-s-ask-submit>Finish</button>' +
            '</div></div>' +
            '<div class="ps-progress-track" aria-hidden="true"><div class="ps-progress-fill" style="width:' + pct + '%"></div></div>' +
            (sess.paused
                ? '<section class="ap-card" style="text-align:center;padding:30px 16px"><h2 class="ap-h2" style="margin-top:0">SJT Timer Paused</h2><p class="ap-lede">Resume whenever you are ready to continue.</p><div style="margin-top:16px"><button type="button" class="ps-btn is-primary" data-s-pause>Resume SJT</button></div></section>'
                : '<div class="ps-sit-layout"><div>' +
                  '<section class="ap-card">' +
                  '<div class="ps-sjt-head"><div style="display:flex;flex-wrap:wrap;gap:6px"><span class="ps-pill">' + esc(sc.domainLabel) + '</span><span class="ps-pill is-blue">' + esc(sc.competency) + '</span></div>' +
                  '<span class="ps-meta">' + esc(sc.roleContext) + '</span></div>' +
                  '<h2 class="ps-sjt-title">' + esc(sc.title) + '</h2>' +
                  '<p class="ps-sjt-body">' + esc(sc.scenario) + '</p>' +
                  '<div class="ps-inst-banner">Select both your <strong>Best Action</strong> (most effective) and <strong>Worst Action</strong> (least effective).</div>' +
                  '<div class="ps-stmt-list">' + optsHtml + '</div>' +
                  (sess.mode === 'practice' && bothPicked && !isChecked
                      ? '<div style="margin-top:14px"><button type="button" class="ps-btn is-primary" style="width:100%" data-s-check>Check Decision &amp; Read Recruiter Rationale</button></div>'
                      : '') +
                  rationaleHtml +
                  '</section>' +
                  '<div class="ps-bottom-bar">' +
                  '<button type="button" class="ps-btn is-ghost" data-s-prev ' + (sess.idx === 0 ? 'disabled' : '') + '>← Prev</button>' +
                  '<button type="button" class="ps-btn is-ghost ps-mobile-pal-btn" data-open-modal="s-palette">Grid (' + doneCnt + '/' + list.length + ')</button>' +
                  (sess.idx === list.length - 1
                      ? '<button type="button" class="ps-btn is-ok" data-s-ask-submit>Finish &amp; Score →</button>'
                      : '<button type="button" class="ps-btn is-primary" data-s-next>Next →</button>') +
                  '</div></div>' +
                  '<aside class="ap-card ps-palette-desk"><h3 style="margin:0 0 6px;font-size:15px;color:var(--ap-navy)">Scenario Navigator</h3>' +
                  palBody +
                  '<button type="button" class="ps-btn is-ok" style="width:100%;margin-top:8px" data-s-ask-submit>Finish &amp; Score</button>' +
                  '<button type="button" class="ps-btn is-ghost is-sm" style="width:100%;margin-top:8px" data-s-exit>Save &amp; Back to Hub</button>' +
                  '</aside></div>') + modalHtml;
    }

    function renderSjtResult() {
        const res = state.sResult;
        if (!res) return renderSjtHub(state.store ? state.store.get() : {});
        const scMap = {};
        state.data.sjtScenarios.forEach(s => { scMap[s.id] = s; });

        const band = res.pct >= 80
            ? 'Campus & Big 4 SJT Ready (80%+)'
            : res.pct >= 62
                ? 'Solid Workplace Judgement — Tighten Red Flags'
                : 'Drill the 4-Step SJT Decision Filter Below';
        const tone = res.pct >= 80 ? 'ok' : res.pct >= 62 ? 'warn' : 'no';

        const compBars = res.competencies.map(c => {
            const cls = c.pct >= 80 ? 'is-good' : c.pct < 60 ? 'is-weak' : '';
            return '<div><div class="ps-bar-top"><strong>' + esc(c.competency) + '</strong><span class="ps-meta">' + c.earned + '/' + c.max + ' (' + c.pct + '%)</span></div>' +
                '<div class="ps-bar-track"><div class="ps-bar-fill ' + cls + '" style="width:' + c.pct + '%"></div></div></div>';
        }).join('');

        const filters = [
            ['all', 'All (' + res.items.length + ')'],
            ['miss', 'Missed 0/2 (' + (res.missed + res.skipped) + ')'],
            ['partial', 'Partial 1/2 (' + res.partial + ')'],
            ['exact', 'Exact 2/2 (' + res.exact + ')']
        ];
        const filtered = res.items.filter(it => {
            if (state.sRevFilter === 'miss') return it.points === 0;
            if (state.sRevFilter === 'partial') return it.points === 1;
            if (state.sRevFilter === 'exact') return it.points === 2;
            return true;
        });

        const revHtml = filtered.length ? filtered.map((it, idx) => {
            const sc = scMap[it.id];
            if (!sc) return '';
            const badgeCls = it.points === 2 ? 'is-ok' : it.points === 1 ? 'is-warn' : 'is-no';
            const pickSummary = it.pick
                ? 'Your Best: <strong>' + LETTERS[it.pick.best] + '</strong> · Your Worst: <strong>' + LETTERS[it.pick.worst] + '</strong>'
                : 'Unattempted';
            return '<article class="ap-card" style="margin-bottom:12px">' +
                '<div class="ps-sjt-head"><span class="ps-pill ' + badgeCls + '">' + it.points + '/2 · ' + (it.points === 2 ? 'Exact' : it.points === 1 ? 'Partial' : 'Review') + '</span>' +
                '<span class="ps-pill is-blue">' + esc(sc.competency) + '</span></div>' +
                '<h3 style="margin:4px 0 6px;font-size:16.5px;color:var(--ap-navy)">' + (idx + 1) + '. ' + esc(sc.title) + '</h3>' +
                '<p style="margin:0 0 8px;font-size:13.5px;color:var(--ap-muted);line-height:1.5">' + esc(sc.scenario) + '</p>' +
                '<p style="margin:0 0 8px;font-size:13.5px">' + pickSummary + ' · Official Best: <strong>' + LETTERS[sc.best] + '</strong> · Official Worst: <strong>' + LETTERS[sc.worst] + '</strong></p>' +
                '<div class="ps-rationale ' + (it.points === 2 ? '' : it.points === 1 ? 'is-partial' : 'is-miss') + '" style="margin-top:8px">' +
                '<p><strong>Best (' + LETTERS[sc.best] + '):</strong> ' + esc(sc.options[sc.best]) + ' — ' + esc(sc.rationale.bestWhy) + '</p>' +
                '<p><strong>Worst (' + LETTERS[sc.worst] + '):</strong> ' + esc(sc.options[sc.worst]) + ' — ' + esc(sc.rationale.worstWhy) + '</p>' +
                '</div></article>';
        }).join('') : '<p class="ps-empty">No scenarios match this filter.</p>';

        return '<button type="button" class="ps-btn is-ghost is-sm" style="margin-bottom:12px" data-s-hub>← SJT Hub</button>' +
            '<section class="ps-res-hero">' +
            '<span class="ps-res-band is-' + tone + '">' + esc(band) + '</span>' +
            '<div class="ps-res-score">' + res.earned + ' / ' + res.maxPoints + ' <span style="font-size:20px;font-weight:700;opacity:0.86">(' + res.pct + '%)</span></div>' +
            '<p class="ps-res-sub">' + (res.mode === 'timed' ? 'Timed SJT Mock' : 'SJT Practice') + ' · ' + res.count + ' CA workplace scenarios</p>' +
            '<div class="ps-res-grid">' +
            '<div class="ps-res-cell"><b>' + res.exact + '</b><span>Exact (2/2)</span></div>' +
            '<div class="ps-res-cell"><b>' + res.partial + '</b><span>Partial (1/2)</span></div>' +
            '<div class="ps-res-cell"><b>' + (res.missed + res.skipped) + '</b><span>Missed (0/2)</span></div>' +
            '<div class="ps-res-cell"><b>' + fmtTime(res.elapsedSec) + '</b><span>Time Taken</span></div>' +
            '</div></section>' +
            '<section class="ap-card" style="margin-bottom:16px">' +
            '<h2 class="ap-h2" style="margin-top:0">Score by SJT Competency</h2>' +
            '<div class="ps-bars">' + compBars + '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:16px">' +
            '<button type="button" class="ps-btn is-primary" data-s-hub>Run Another SJT Round</button>' +
            '<button type="button" class="ps-btn is-ghost" data-tab="cheatsheet">Read Quick Cheat Sheet</button>' +
            '</div></section>' +
            '<section><h2 class="ap-h2">Recruiter Rationale Breakdown</h2>' +
            '<div class="ps-chip-row">' + filters.map(([k, lbl]) => '<button type="button" class="ps-chip ' + (state.sRevFilter === k ? 'is-on' : '') + '" data-s-rev-filter="' + k + '">' + esc(lbl) + '</button>').join('') + '</div>' +
            revHtml + '</section>';
    }

    /* ---------- Mode 3: Quick Cheat Sheet ---------- */

    function renderCheatSheet() {
        const cs = state.data.cheatSheet;
        return '<section class="ap-card" style="margin-bottom:16px">' +
            '<span class="ps-pill">Big 4 · Banking · FMCG · GCC Playbook</span>' +
            '<h2 class="ap-h2" style="margin-top:8px">How Psychometric &amp; Behavioural Screens Work</h2>' +
            '<p class="ap-lede">' + esc(cs.intro) + '</p>' +
            '<div class="ps-cheat-grid">' +
            cs.providers.map(p => '<article class="ps-cheat-card"><h3>' + esc(p.name) + '</h3>' +
                '<p><strong>Format:</strong> ' + esc(p.format) + '</p>' +
                '<p><strong>What eliminates freshers:</strong> ' + esc(p.whatFails) + '</p></article>').join('') +
            '</div></section>' +
            '<section class="ap-card" style="margin-bottom:16px">' +
            '<h2 class="ap-h2" style="margin-top:0">Why “Always Picking the Saintly Answer” Fails</h2>' +
            '<p class="ap-lede" style="margin-top:0">SHL, Mercer Mettl, and Aon embed zero-flaw statements specifically to detect candidates faking perfection. Spot these traps cold:</p>' +
            '<div class="ps-cheat-grid">' +
            cs.saintlyTraps.map(t => '<article class="ps-cheat-card" style="border-top-color:var(--ps-no)">' +
                '<h3 style="color:var(--ps-no)">' + esc(t.trap) + '</h3>' +
                '<p><strong>Why it fails:</strong> ' + esc(t.whyFails) + '</p>' +
                '<p><strong>Smarter pick:</strong> ' + esc(t.betterPick) + '</p></article>').join('') +
            '</div></section>' +
            '<section class="ap-card" style="margin-bottom:16px">' +
            '<h2 class="ap-h2" style="margin-top:0">The 4-Rule CA SJT Decision Filter</h2>' +
            '<div class="ps-cheat-grid">' +
            cs.sjtRules.map(r => '<article class="ps-cheat-card" style="border-top-color:var(--ps-ok)">' +
                '<h3>' + esc(r.step) + '</h3><p>' + esc(r.detail) + '</p></article>').join('') +
            '</div>' +
            '<div class="ps-flag-card" style="margin-top:14px">' +
            '<strong style="display:block;color:var(--ps-no);font-size:14.5px;margin-bottom:4px">5 Instant-Fail “Worst Action” Red Flags in CA SJTs</strong>' +
            '<ul class="ps-list">' + cs.instantFailRedFlags.map(f => '<li>' + esc(f) + '</li>').join('') + '</ul></div></section>' +
            '<section class="ap-card">' +
            '<h2 class="ap-h2" style="margin-top:0">Time-Pacing Rule &amp; Pre-Test Routine</h2>' +
            '<div class="ps-cheat-grid" style="margin-bottom:14px">' +
            cs.pacing.map(p => '<article class="ps-cheat-card"><h3>' + esc(p.label) + ' · <span style="color:var(--ps-accent-ink)">' + esc(p.target) + '</span></h3><p>' + esc(p.note) + '</p></article>').join('') +
            '</div>' +
            '<h3 style="margin:10px 0 6px;font-size:16px;color:var(--ap-navy)">6 Pre-Test Habits (10 Minutes Before Starting)</h3>' +
            '<ul class="ps-list">' + cs.preTestHabits.map(h => '<li>' + esc(h) + '</li>').join('') + '</ul>' +
            '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:18px">' +
            '<button type="button" class="ps-btn is-primary" data-tab="personality">Take 30-Block Personality Test</button>' +
            '<button type="button" class="ps-btn is-ok" data-tab="sjt">Practise 25 SJT Scenarios</button>' +
            '</div></section>';
    }

    function render() {
        const app = root.document.getElementById('ps-app');
        if (!app || !state.data) return;
        const saved = state.store ? state.store.get() : {};

        let body = '';
        if (state.tab === 'personality') {
            if (state.pView === 'sit' && state.pSession) body = renderPersonalitySit();
            else if (state.pView === 'result' && state.pResult) body = renderPersonalityResult();
            else body = renderPersonalityHub(saved);
        } else if (state.tab === 'sjt') {
            if (state.sView === 'sit' && state.sSession) body = renderSjtSit();
            else if (state.sView === 'result' && state.sResult) body = renderSjtResult();
            else body = renderSjtHub(saved);
        } else {
            body = renderCheatSheet();
        }

        const isSitting = (state.tab === 'personality' && state.pView === 'sit') || (state.tab === 'sjt' && state.sView === 'sit');

        app.innerHTML = (isSitting ? '' : '<section class="ap-hero">' +
            '<span class="ps-day-tag">Day 5 · Behavioural &amp; Psychometric Screening</span>' +
            '<h1 class="ap-title">Psychometric &amp; <span class="ap-mark">Behavioural Practice Test</span></h1>' +
            '<p class="ap-lede">' + esc(state.data.lede) + '</p></section>' +
            renderSummaryStrip(saved) +
            '<div class="ps-tabs" role="tablist">' +
            '<button type="button" class="ps-tab ' + (state.tab === 'personality' ? 'is-on' : '') + '" data-tab="personality">1. Personality Consistency (30)</button>' +
            '<button type="button" class="ps-tab ' + (state.tab === 'sjt' ? 'is-on' : '') + '" data-tab="sjt">2. CA Workplace SJT (25)</button>' +
            '<button type="button" class="ps-tab ' + (state.tab === 'cheatsheet' ? 'is-on' : '') + '" data-tab="cheatsheet">3. Quick Cheat Sheet</button>' +
            '</div>') + body;
    }

    /* ---------- Event Handlers ---------- */

    function onClick(ev) {
        const btn = ev.target.closest ? ev.target.closest('button, [data-close-modal]') : null;
        if (!btn) return;

        if (btn.hasAttribute('data-close-modal') && ev.target === btn) {
            state.modal = null; render(); return;
        }
        if (btn.hasAttribute('data-open-modal')) {
            state.modal = btn.getAttribute('data-open-modal'); render(); return;
        }
        if (btn.hasAttribute('data-tab')) {
            stopTimer();
            state.tab = btn.getAttribute('data-tab');
            state.modal = null;
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
            return;
        }

        // --- Mode 1: Personality ---
        if (btn.hasAttribute('data-p-start')) {
            state.pSession = { idx: 0, answers: {}, elapsedSec: 0 };
            state.pView = 'sit';
            state.modal = null;
            saveProgress();
            ensureTimerRunning();
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
            return;
        }
        if (btn.hasAttribute('data-p-resume')) {
            const saved = state.store ? state.store.get() : {};
            if (saved.personalityActive) {
                state.pSession = saved.personalityActive;
                state.pView = 'sit';
                state.modal = null;
                ensureTimerRunning();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
            }
            return;
        }
        if (btn.hasAttribute('data-p-hub') || btn.hasAttribute('data-p-exit')) {
            stopTimer();
            saveProgress();
            state.pView = 'hub';
            state.modal = null;
            render();
            return;
        }
        if (btn.hasAttribute('data-view-p-hist')) {
            const idx = Number(btn.getAttribute('data-view-p-hist'));
            const hist = (state.store && state.store.get().personalityHistory) || [];
            if (hist[idx]) {
                state.pResult = hist[idx];
                state.pView = 'result';
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
            }
            return;
        }
        if (state.tab === 'personality' && state.pView === 'sit' && state.pSession) {
            const block = state.data.blocks[state.pSession.idx];
            if (btn.hasAttribute('data-p-pick')) {
                const role = btn.getAttribute('data-p-pick');
                const sIdx = Number(btn.getAttribute('data-stmt-idx'));
                const cur = Object.assign({}, state.pSession.answers[block.id] || {});
                if (role === 'most') {
                    if (cur.most === sIdx) delete cur.most;
                    else {
                        cur.most = sIdx;
                        if (cur.least === sIdx) delete cur.least;
                    }
                } else {
                    if (cur.least === sIdx) delete cur.least;
                    else {
                        cur.least = sIdx;
                        if (cur.most === sIdx) delete cur.most;
                    }
                }
                state.pSession.answers[block.id] = cur;
                saveProgress();
                render();
                return;
            }
            if (btn.hasAttribute('data-p-prev') && state.pSession.idx > 0) {
                state.pSession.idx -= 1;
                saveProgress();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
                return;
            }
            if (btn.hasAttribute('data-p-next') && state.pSession.idx < state.data.blocks.length - 1) {
                state.pSession.idx += 1;
                saveProgress();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
                return;
            }
            if (btn.hasAttribute('data-p-jump')) {
                state.pSession.idx = Number(btn.getAttribute('data-p-jump'));
                state.modal = null;
                saveProgress();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
                return;
            }
            if (btn.hasAttribute('data-p-ask-submit')) {
                state.modal = 'p-confirm'; render(); return;
            }
            if (btn.hasAttribute('data-p-confirm-submit')) {
                finishPersonality(); return;
            }
        }

        // --- Mode 2: SJT ---
        if (btn.hasAttribute('data-s-mode')) {
            state.sMode = btn.getAttribute('data-s-mode'); render(); return;
        }
        if (btn.hasAttribute('data-s-domain')) {
            state.sDomain = btn.getAttribute('data-s-domain'); render(); return;
        }
        if (btn.hasAttribute('data-s-start')) {
            const domain = state.sMode === 'timed' ? 'all' : state.sDomain;
            const list = state.data.sjtScenarios.filter(s => domain === 'all' ? true : s.domain === domain);
            state.sSession = {
                mode: state.sMode,
                domain,
                ids: list.map(s => s.id),
                idx: 0,
                answers: {},
                checked: {},
                remainingSec: list.length * 60,
                elapsedSec: 0,
                paused: false
            };
            state.sView = 'sit';
            state.modal = null;
            saveProgress();
            ensureTimerRunning();
            render();
            if (root.scrollTo) root.scrollTo(0, 0);
            return;
        }
        if (btn.hasAttribute('data-s-resume')) {
            const saved = state.store ? state.store.get() : {};
            if (saved.sjtActive) {
                state.sSession = saved.sjtActive;
                state.sSession.paused = false;
                state.sView = 'sit';
                state.modal = null;
                ensureTimerRunning();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
            }
            return;
        }
        if (btn.hasAttribute('data-s-hub') || btn.hasAttribute('data-s-exit')) {
            stopTimer();
            saveProgress();
            state.sView = 'hub';
            state.modal = null;
            render();
            return;
        }
        if (btn.hasAttribute('data-view-s-hist')) {
            const idx = Number(btn.getAttribute('data-view-s-hist'));
            const hist = (state.store && state.store.get().sjtHistory) || [];
            if (hist[idx]) {
                state.sResult = hist[idx];
                state.sRevFilter = 'all';
                state.sView = 'result';
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
            }
            return;
        }
        if (btn.hasAttribute('data-s-rev-filter')) {
            state.sRevFilter = btn.getAttribute('data-s-rev-filter'); render(); return;
        }
        if (state.tab === 'sjt' && state.sView === 'sit' && state.sSession) {
            const list = getSjtList(state.sSession.ids);
            const sc = list[state.sSession.idx];
            if (btn.hasAttribute('data-s-pick') && sc) {
                const role = btn.getAttribute('data-s-pick');
                const oIdx = Number(btn.getAttribute('data-opt-idx'));
                const cur = Object.assign({}, state.sSession.answers[sc.id] || {});
                if (role === 'best') {
                    if (cur.best === oIdx) delete cur.best;
                    else {
                        cur.best = oIdx;
                        if (cur.worst === oIdx) delete cur.worst;
                    }
                } else {
                    if (cur.worst === oIdx) delete cur.worst;
                    else {
                        cur.worst = oIdx;
                        if (cur.best === oIdx) delete cur.best;
                    }
                }
                state.sSession.answers[sc.id] = cur;
                saveProgress();
                render();
                return;
            }
            if (btn.hasAttribute('data-s-check') && sc) {
                state.sSession.checked[sc.id] = true;
                const scored = scoreSjtItem(sc, state.sSession.answers[sc.id]);
                if (state.store && !scored.skipped) {
                    state.store.update(d => {
                        d.sjtBestScores = d.sjtBestScores || {};
                        const prev = d.sjtBestScores[sc.id] || 0;
                        if (scored.points >= prev) d.sjtBestScores[sc.id] = scored.points;
                        return d;
                    });
                }
                saveProgress();
                render();
                return;
            }
            if (btn.hasAttribute('data-s-prev') && state.sSession.idx > 0) {
                state.sSession.idx -= 1;
                saveProgress();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
                return;
            }
            if (btn.hasAttribute('data-s-next') && state.sSession.idx < list.length - 1) {
                state.sSession.idx += 1;
                saveProgress();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
                return;
            }
            if (btn.hasAttribute('data-s-jump')) {
                state.sSession.idx = Number(btn.getAttribute('data-s-jump'));
                state.modal = null;
                saveProgress();
                render();
                if (root.scrollTo) root.scrollTo(0, 0);
                return;
            }
            if (btn.hasAttribute('data-s-pause')) {
                state.sSession.paused = !state.sSession.paused;
                saveProgress();
                ensureTimerRunning();
                render();
                return;
            }
            if (btn.hasAttribute('data-s-ask-submit')) {
                state.modal = 's-confirm'; render(); return;
            }
            if (btn.hasAttribute('data-s-confirm-submit')) {
                finishSjt(); return;
            }
        }
    }

    async function fetchData() {
        for (const url of [DATA_URL, REL_DATA_URL]) {
            try {
                const res = await root.fetch(url, { cache: 'no-cache' });
                if (res.ok) return await res.json();
            } catch (_) { /* try next */ }
        }
        throw new Error('Could not load psychometric-data.json');
    }

    async function start() {
        const app = root.document.getElementById('ps-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        try {
            const data = await fetchData();
            await allowed;
            state.data = data;
            state.store = createStore();
            root.document.addEventListener('click', onClick);
            render();
        } catch (_) {
            if (app) app.innerHTML = '<div class="ap-card ps-empty">Could not load the psychometric practice test. Check your internet connection and refresh.</div>';
        }
    }

    return { start, evaluatePersonality, evaluateSjt, scoreSjtItem, fmtTime, TOOL_ID };
});
