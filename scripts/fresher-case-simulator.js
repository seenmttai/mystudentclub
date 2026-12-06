/**
 * MSC CA Fresher Program: Technical Case Simulator (/msc-ca-fresher-program/technical-case-simulator/).
 * 24 interactive multi-step CA fresher technical challenges across 4 tracks:
 *   1) Business & Consulting Cases
 *   2) Indian Guesstimates (interactive assumption tree builder + tolerance bands)
 *   3) Valuation, FDD & Financial Modelling
 *   4) Tricky Accounting, Audit & Tax Challenges
 *
 * Browser: window.MSCFresherCaseSimulator.start(). Node (tests): require('./scripts/fresher-case-simulator.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherCaseSimulator = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const TOOL = 'case-simulator';
    const DATA_URL = '/msc-ca-fresher-program/technical-case-simulator/cases.json';
    const FALLBACK_KEY = 'msc.fresher.case-simulator.fallback';

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    // ---------------- Pure Evaluation & Assumption-Tree Math ----------------

    function computeTreeValue(step, valuesMap) {
        const vals = valuesMap || {};
        const getV = inp => (vals[inp.key] !== undefined ? Number(vals[inp.key]) : Number(inp.default_val));
        if (step.formula_op === 'qcomm') {
            // (HH Cr * Adopt% * Orders/mo) / 30 days = daily orders in lakh; * 100,000 / cap
            const hh = getV(step.inputs[0]);
            const adopt = getV(step.inputs[1]) / 100;
            const ord = getV(step.inputs[2]);
            const cap = Math.max(1, getV(step.inputs[3]));
            const dailyOrders = (hh * 1e7 * adopt * ord) / 30;
            return Math.round(dailyOrders / cap);
        }
        // Standard multiplicative tree
        let prod = 1;
        (step.inputs || []).forEach(inp => {
            prod *= getV(inp) * (inp.scale !== undefined ? Number(inp.scale) : 1);
        });
        return prod >= 100 ? Math.round(prod) : Math.round(prod * 100) / 100;
    }

    function gradeStep(step, submission) {
        if (step.type === 'mcq') {
            const idx = Number(submission);
            const ok = idx === step.correct_index;
            return {
                passed: ok,
                status: ok ? 'pass' : 'miss',
                score: ok ? 100 : 0,
                headline: ok ? 'Spot on — sharp diagnosis!' : 'Not quite — check the core driver below.',
                detail: step.explanation,
            };
        }
        if (step.type === 'numeric') {
            const cleaned = String(submission == null ? '' : submission).replace(/[,₹%\s]/g, '');
            const val = parseFloat(cleaned);
            if (isNaN(val)) {
                return { passed: false, status: 'miss', score: 0, headline: 'Enter a valid number first.', detail: '' };
            }
            const exp = Number(step.expected);
            const tol = Math.max(0.01, Math.abs(exp) * ((step.tolerance_pct || 3) / 100));
            const diff = Math.abs(val - exp);
            const close = diff <= tol;
            const near = diff <= tol * 2.5;
            if (close) {
                return {
                    passed: true, status: 'pass', score: 100,
                    headline: 'Exact! Your figure (' + val + ' ' + step.unit + ') hits the target (' + exp + ' ' + step.unit + ').',
                    detail: step.explanation,
                };
            }
            if (near) {
                return {
                    passed: true, status: 'warn', score: 70,
                    headline: 'Close (' + val + ' vs exact ' + exp + ' ' + step.unit + ') — tighten rounding or one intermediate step.',
                    detail: step.explanation,
                };
            }
            return {
                passed: false, status: 'miss', score: 20,
                headline: 'Off target (' + val + ' vs exact ' + exp + ' ' + step.unit + '). Review the exact formula below.',
                detail: step.explanation,
            };
        }
        if (step.type === 'tree') {
            const val = computeTreeValue(step, submission);
            const inRange = val >= step.benchmark_low && val <= step.benchmark_high;
            const near = val >= step.benchmark_low * 0.7 && val <= step.benchmark_high * 1.35;
            if (inRange) {
                return {
                    passed: true, status: 'pass', score: 100,
                    computed: val,
                    headline: 'Grounded Indian estimate! ' + val.toLocaleString('en-IN') + ' ' + step.output_unit + ' sits cleanly inside the realistic benchmark (' + step.benchmark_low + '–' + step.benchmark_high + ').',
                    detail: step.explanation,
                };
            }
            if (near) {
                return {
                    passed: true, status: 'warn', score: 70,
                    computed: val,
                    headline: 'Borderline estimate (' + val.toLocaleString('en-IN') + ' ' + step.output_unit + ' vs realistic band ' + step.benchmark_low + '–' + step.benchmark_high + '). Sanity-check your strongest lever.',
                    detail: step.explanation,
                };
            }
            return {
                passed: false, status: 'miss', score: 35,
                computed: val,
                headline: 'Outside realistic Indian range (' + val.toLocaleString('en-IN') + ' vs ' + step.benchmark_low + '–' + step.benchmark_high + ' ' + step.output_unit + '). Tune one assumption and sanity-check!',
                detail: step.explanation,
            };
        }
        if (step.type === 'thesis') {
            const raw = String(submission || '').trim();
            const low = raw.toLowerCase();
            const wc = raw ? raw.split(/\s+/).length : 0;
            const matched = [];
            const missed = [];
            (step.key_points || []).forEach(kp => {
                const hit = (kp.terms || []).some(t => low.includes(String(t).toLowerCase()));
                if (hit) matched.push(kp.label);
                else missed.push(kp.label);
            });
            const ratio = step.key_points.length ? matched.length / step.key_points.length : 1;
            const score = wc < 10 ? 15 : Math.min(100, Math.round(ratio * 85 + (wc >= 25 ? 15 : 8)));
            const status = score >= 75 ? 'pass' : (score >= 45 ? 'warn' : 'miss');
            return {
                passed: score >= 50,
                status,
                score,
                matched,
                missed,
                headline: score >= 75 ? 'Sharp executive synthesis (' + score + '/100)!'
                    : (score >= 45 ? 'Good core idea (' + score + '/100) — sharpen the missed points below.' : 'Needs more concrete decision criteria (' + score + '/100).'),
                detail: step.explanation,
            };
        }
        return { passed: false, status: 'miss', score: 0, headline: 'Unsupported step', detail: '' };
    }

    // ---------------- Storage Adapter ----------------

    function createAdapter() {
        const prog = root.MSCArticleshipProgress || null;
        if (prog && typeof prog.open === 'function') {
            const store = prog.open(TOOL, { defaults: { completed: {} } });
            return {
                get: () => store.get(),
                update: fn => store.update(fn),
                subscribe: fn => store.subscribe(fn),
            };
        }
        let mem = { completed: {} };
        try {
            const raw = root.localStorage && root.localStorage.getItem(FALLBACK_KEY);
            if (raw) mem = Object.assign({ completed: {} }, JSON.parse(raw));
        } catch (_) {}
        return {
            get: () => JSON.parse(JSON.stringify(mem)),
            update: fn => {
                const copy = JSON.parse(JSON.stringify(mem));
                mem = fn(copy) || copy;
                try { if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(mem)); } catch (_) {}
                return mem;
            },
            subscribe: () => () => {},
        };
    }

    // ---------------- UI Controller ----------------

    function start() {
        const mount = root.document && root.document.getElementById('cs-app');
        if (!mount) return;
        const gate = root.MSCArticleshipGate;
        const gateReady = gate && typeof gate.protect === 'function'
            ? gate.protect()
            : (root.document.documentElement.classList.remove('ap-gated'), Promise.resolve({ state: 'allow' }));

        const adapter = createAdapter();
        let data = null;
        let ui = {
            view: 'catalog',        // 'catalog' | 'case'
            activeTrack: 'all',
            caseId: null,
            stepIdx: 0,
            hintsShown: 0,
            results: [],            // per-step grade results
            mcqPick: null,
            numInput: '',
            thesisInput: '',
            treeVals: {},
            showFinal: false,
        };

        function getCase(id) {
            return data && data.cases.find(c => c.id === id);
        }

        function initStepDefaults(c, idx) {
            ui.stepIdx = idx;
            ui.hintsShown = 0;
            ui.mcqPick = null;
            ui.numInput = '';
            ui.thesisInput = '';
            ui.treeVals = {};
            const st = c.steps[idx];
            if (st && st.type === 'tree') {
                st.inputs.forEach(inp => { ui.treeVals[inp.key] = inp.default_val; });
            }
        }

        function openCase(id) {
            const c = getCase(id);
            if (!c) return;
            ui.view = 'case';
            ui.caseId = id;
            ui.results = [];
            ui.showFinal = false;
            initStepDefaults(c, 0);
            render();
            if (root.scrollTo) root.scrollTo({ top: 0, behavior: 'smooth' });
        }

        function renderCatalog() {
            const comp = (adapter.get().completed || {});
            const doneIds = Object.keys(comp);
            const avgScore = doneIds.length
                ? Math.round(doneIds.reduce((a, k) => a + (comp[k].score || 0), 0) / doneIds.length)
                : 0;

            const trackTabs = ['<button type="button" class="cs-tab' + (ui.activeTrack === 'all' ? ' is-active' : '') + '" data-track="all">All 24 Cases</button>']
                .concat(data.tracks.map(t => {
                    const tCases = data.cases.filter(c => c.track === t.id);
                    const tDone = tCases.filter(c => comp[c.id]).length;
                    return '<button type="button" class="cs-tab' + (ui.activeTrack === t.id ? ' is-active' : '') + '" data-track="' + esc(t.id) + '">' +
                        esc(t.short) + ' (' + tDone + '/' + tCases.length + ')</button>';
                })).join('');

            const visible = ui.activeTrack === 'all' ? data.cases : data.cases.filter(c => c.track === ui.activeTrack);
            const trackMeta = data.tracks.find(t => t.id === ui.activeTrack);

            const cards = visible.map(c => {
                const rec = comp[c.id];
                const tInfo = data.tracks.find(t => t.id === c.track);
                return (
                    '<article class="cs-card' + (rec ? ' is-solved' : '') + '">' +
                    '<div class="cs-card-top">' +
                    '<span class="cs-badge">' + esc(tInfo ? tInfo.short : c.track) + '</span>' +
                    '<span class="cs-badge is-time">' + esc(c.difficulty) + ' · ' + c.time_mins + ' min</span>' +
                    (rec ? '<span class="cs-badge is-done">✓ ' + rec.score + '/100</span>' : '') +
                    '</div>' +
                    '<h2>' + esc(c.title) + '</h2>' +
                    '<p>' + esc(c.brief) + '</p>' +
                    '<div class="cs-doms">' + c.domains.map(d => '<span class="cs-dom">' + esc(d) + '</span>').join('') + '</div>' +
                    '<div style="margin-top:auto;padding-top:6px;">' +
                    '<button type="button" class="cs-btn is-teal" style="width:100%;" data-open-case="' + esc(c.id) + '">' +
                    (rec ? 'Re-run Case Simulation →' : 'Launch Case (' + c.steps.length + ' Steps) →') + '</button>' +
                    '</div></article>'
                );
            }).join('');

            return (
                '<div>' +
                '<p class="cs-day">Day 6 · Interviews</p>' +
                '<h1 class="ap-title">Technical Case <span class="ap-mark">Simulator</span></h1>' +
                '<p class="ap-lede">' + esc(data.subtitle) + '</p>' +

                '<div class="cs-callout">' +
                '<div><strong>' + esc(data.ca_resource_title) + '</strong><p>' + esc(data.ca_resource_body) + '</p></div>' +
                '<a class="cs-callout-cta" href="' + esc(data.ca_resource_url) + '" target="_blank" rel="noopener">Open Company Questions →</a>' +
                '</div>' +

                '<div class="cs-stats">' +
                '<div class="cs-stat-box"><span>Cases Solved</span><b>' + doneIds.length + ' / ' + data.count + '</b></div>' +
                '<div class="cs-stat-box"><span>Avg Accuracy</span><b>' + (doneIds.length ? avgScore + '%' : '—') + '</b></div>' +
                '<div class="cs-stat-box"><span>4 Tracks</span><b>6 Each</b></div>' +
                '<div class="cs-stat-box"><span>Format</span><b>Multi-Step</b></div>' +
                '</div>' +

                '<div class="cs-tabs" role="tablist">' + trackTabs + '</div>' +
                (trackMeta ? '<p style="margin:0 0 12px;font-size:14px;color:#475569;"><b>' + esc(trackMeta.name) + ':</b> ' + esc(trackMeta.desc) + '</p>' : '') +
                '<div class="cs-grid">' + cards + '</div>' +
                '</div>'
            );
        }

        function renderExhibits(c) {
            return (c.exhibits || []).map(ex =>
                '<div class="cs-exhibit"><div class="cs-exhibit-h">' + esc(ex.title) + '</div>' +
                '<div class="cs-table-wrap"><table class="cs-table"><thead><tr>' +
                ex.headers.map(h => '<th>' + esc(h) + '</th>').join('') +
                '</tr></thead><tbody>' +
                ex.rows.map(r => '<tr>' + r.map(cell => '<td>' + esc(cell) + '</td>').join('') + '</tr>').join('') +
                '</tbody></table></div></div>'
            ).join('');
        }

        function renderCaseRoom() {
            const c = getCase(ui.caseId);
            if (!c) return renderCatalog();
            const tInfo = data.tracks.find(t => t.id === c.track);

            const dots = c.steps.map((s, i) => {
                const res = ui.results[i];
                const cls = res ? (res.status === 'pass' ? 'is-ok' : 'is-part') : (i === ui.stepIdx && !ui.showFinal ? 'is-cur' : '');
                return '<div class="cs-step-dot ' + cls + '"></div>';
            }).join('');

            let interactiveHtml = '';
            if (ui.showFinal) {
                const avg = ui.results.length ? Math.round(ui.results.reduce((a, r) => a + r.score, 0) / ui.results.length) : 0;
                const verdict = avg >= 85 ? 'Partner-Ready Execution!' : (avg >= 65 ? 'Solid Technical Grip' : 'Review Walkthrough & Retry');
                const stepSummary = c.steps.map((s, i) => {
                    const r = ui.results[i] || { score: 0, headline: '' };
                    return '<div style="padding:10px 12px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;font-size:13.5px;">' +
                        '<b>Step ' + (i + 1) + ' (' + r.score + '/100):</b> ' + esc(s.prompt) +
                        '<p style="margin:4px 0 0;color:#475569;">' + esc(s.explanation) + '</p></div>';
                }).join('');

                const nextIdx = (data.cases.findIndex(x => x.id === c.id) + 1) % data.cases.length;
                const nextCase = data.cases[nextIdx];

                interactiveHtml =
                    '<div class="cs-final">' +
                    '<div class="cs-final-head">' +
                    '<div class="cs-final-ring">' + avg + '</div>' +
                    '<div><strong style="font-size:20px;color:#06152F;">' + esc(verdict) + '</strong>' +
                    '<p style="margin:3px 0 0;font-size:14px;color:#475569;">Completed all ' + c.steps.length + ' steps of ' + esc(c.title) + '</p></div>' +
                    '</div>' +
                    '<div class="cs-walkthrough"><b>Complete Mentor Walkthrough</b>' + esc(c.walkthrough) + '</div>' +
                    '<div style="display:grid;gap:8px;">' + stepSummary + '</div>' +
                    '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
                    '<button type="button" class="cs-btn is-teal" data-open-case="' + esc(nextCase.id) + '">Next Case: ' + esc(nextCase.title) + ' →</button>' +
                    '<button type="button" class="cs-btn" data-open-case="' + esc(c.id) + '">Retry This Case</button>' +
                    '<button type="button" class="cs-btn is-navy" id="cs-back-list">All 24 Cases</button>' +
                    '</div>' +
                    '</div>' +
                    '<div class="cs-callout" style="margin-top:16px;">' +
                    '<div><strong>' + esc(data.ca_resource_title) + '</strong><p>' + esc(data.ca_resource_body) + '</p></div>' +
                    '<a class="cs-callout-cta" href="' + esc(data.ca_resource_url) + '" target="_blank" rel="noopener">Open Company Questions →</a>' +
                    '</div>';
            } else {
                const st = c.steps[ui.stepIdx];
                const res = ui.results[ui.stepIdx] || null;
                let inputHtml = '';

                if (st.type === 'mcq') {
                    const letters = ['A', 'B', 'C', 'D'];
                    inputHtml = '<div class="cs-mcq-list">' + st.options.map((opt, idx) => {
                        let cls = '';
                        if (res) {
                            if (idx === st.correct_index) cls = ' is-right';
                            else if (idx === ui.mcqPick) cls = ' is-wrong';
                        } else if (idx === ui.mcqPick) {
                            cls = ' is-picked';
                        }
                        return '<button type="button" class="cs-mcq-opt' + cls + '" data-mcq="' + idx + '"' + (res ? ' disabled' : '') + '>' +
                            '<span class="cs-opt-let">' + letters[idx] + '</span><span>' + esc(opt) + '</span></button>';
                    }).join('') + '</div>';
                } else if (st.type === 'numeric') {
                    inputHtml = '<div class="cs-num-row">' +
                        '<input type="number" step="any" class="cs-input cs-num-input" id="cs-num-val" placeholder="' + esc(st.input_hint || 'Enter number') + '" value="' + esc(ui.numInput) + '"' + (res ? ' disabled' : '') + '>' +
                        '<span class="cs-unit">' + esc(st.unit) + '</span>' +
                        '</div>';
                } else if (st.type === 'tree') {
                    const liveVal = computeTreeValue(st, ui.treeVals);
                    const nodes = st.inputs.map(inp => {
                        const v = ui.treeVals[inp.key] !== undefined ? ui.treeVals[inp.key] : inp.default_val;
                        return '<div class="cs-tree-node">' +
                            '<div class="cs-tree-row"><label for="tr-' + esc(inp.key) + '">' + esc(inp.label) + '</label>' +
                            '<span class="cs-tree-val" id="trv-' + esc(inp.key) + '">' + v + ' ' + esc(inp.unit) + '</span></div>' +
                            '<input type="range" class="cs-range" id="tr-' + esc(inp.key) + '" data-tree-key="' + esc(inp.key) + '" min="' + inp.min + '" max="' + inp.max + '" step="' + inp.step + '" value="' + v + '"' + (res ? ' disabled' : '') + '>' +
                            '</div>';
                    }).join('');
                    inputHtml = '<div class="cs-tree-grid">' + nodes + '</div>' +
                        '<div class="cs-tree-output"><span>Your Assumption Tree Implies:</span><b id="cs-tree-total">' + liveVal.toLocaleString('en-IN') + ' ' + esc(st.output_unit) + '</b></div>';
                } else if (st.type === 'thesis') {
                    inputHtml = '<textarea class="cs-textarea" id="cs-thesis-val" placeholder="Write your concise spoken recommendation / explanation (3–5 lines with key drivers and numbers)..."' + (res ? ' disabled' : '') + '>' + esc(ui.thesisInput) + '</textarea>';
                }

                const hintsHtml = (st.hints || []).slice(0, ui.hintsShown).map((h, i) =>
                    '<div class="cs-hint-box"><b>Hint ' + (i + 1) + ':</b> ' + esc(h) + '</div>'
                ).join('');

                let feedbackHtml = '';
                if (res) {
                    const tags = res.matched || res.missed
                        ? '<div class="cs-tags">' +
                          (res.matched || []).map(m => '<span class="cs-tag is-hit">✓ ' + esc(m) + '</span>').join('') +
                          (res.missed || []).map(m => '<span class="cs-tag is-miss">○ Add: ' + esc(m) + '</span>').join('') +
                          '</div>'
                        : '';
                    feedbackHtml = '<div class="cs-feedback is-' + res.status + '">' +
                        '<strong>' + esc(res.headline) + '</strong>' + tags +
                        '<div>' + esc(res.detail) + '</div></div>';
                }

                const stepTypeLabel = st.type === 'tree' ? 'Interactive Guesstimate Tree'
                    : st.type === 'numeric' ? 'Precision Calculation'
                        : st.type === 'thesis' ? 'Executive Thesis / Mentor Check'
                            : 'Structured Diagnosis';

                interactiveHtml =
                    '<div class="cs-step-box">' +
                    '<div class="cs-step-kicker">Step ' + (ui.stepIdx + 1) + ' of ' + c.steps.length + ' · ' + stepTypeLabel + '</div>' +
                    '<h3 class="cs-step-prompt">' + esc(st.prompt) + '</h3>' +
                    inputHtml +
                    hintsHtml +
                    (!res
                        ? '<div class="cs-hint-bar">' +
                          (ui.hintsShown < (st.hints || []).length
                              ? '<button type="button" class="cs-btn" id="cs-show-hint">Need a Hint (' + (ui.hintsShown + 1) + '/' + st.hints.length + ')</button>'
                              : '') +
                          '<button type="button" class="cs-btn is-teal" id="cs-check-step" style="margin-left:auto;">Check My Answer →</button>' +
                          '</div>'
                        : feedbackHtml +
                          '<div style="display:flex;justify-content:flex-end;">' +
                          '<button type="button" class="cs-btn is-teal" id="cs-next-step">' +
                          (ui.stepIdx + 1 < c.steps.length ? 'Continue to Step ' + (ui.stepIdx + 2) + ' →' : 'View Final Scorecard & Walkthrough →') +
                          '</button></div>') +
                    '</div>';
            }

            return (
                '<div>' +
                '<div class="cs-room-top">' +
                '<button type="button" class="cs-back" id="cs-back-list">← All 24 Cases</button>' +
                '<span class="cs-badge">' + esc(tInfo ? tInfo.name : c.track) + '</span>' +
                '</div>' +
                '<div class="cs-stepper">' + dots + '</div>' +
                '<div class="cs-brief-card">' +
                '<div class="cs-card-top"><span class="cs-badge is-time">' + esc(c.difficulty) + ' · ' + c.time_mins + ' min</span>' +
                c.domains.map(d => '<span class="cs-dom">' + esc(d) + '</span>').join('') + '</div>' +
                '<h2>' + esc(c.title) + '</h2>' +
                '<p>' + esc(c.brief) + '</p>' +
                renderExhibits(c) +
                '</div>' +
                interactiveHtml +
                '</div>'
            );
        }

        function render() {
            if (!data) return;
            mount.innerHTML = ui.view === 'case' ? renderCaseRoom() : renderCatalog();
        }

        mount.addEventListener('click', e => {
            const tab = e.target.closest('[data-track]');
            if (tab) { ui.activeTrack = tab.getAttribute('data-track'); render(); return; }

            const openBtn = e.target.closest('[data-open-case]');
            if (openBtn) { openCase(openBtn.getAttribute('data-open-case')); return; }

            if (e.target.id === 'cs-back-list') { ui.view = 'catalog'; render(); return; }

            const mcqBtn = e.target.closest('[data-mcq]');
            if (mcqBtn && !ui.results[ui.stepIdx]) {
                ui.mcqPick = Number(mcqBtn.getAttribute('data-mcq'));
                render();
                return;
            }
            if (e.target.id === 'cs-show-hint') {
                ui.hintsShown += 1;
                render();
                return;
            }
            if (e.target.id === 'cs-check-step') {
                const c = getCase(ui.caseId);
                if (!c) return;
                const st = c.steps[ui.stepIdx];
                let submission = null;
                if (st.type === 'mcq') {
                    if (ui.mcqPick === null) return;
                    submission = ui.mcqPick;
                } else if (st.type === 'numeric') {
                    const el = root.document.getElementById('cs-num-val');
                    if (el) ui.numInput = el.value;
                    if (!String(ui.numInput).trim()) return;
                    submission = ui.numInput;
                } else if (st.type === 'tree') {
                    submission = ui.treeVals;
                } else if (st.type === 'thesis') {
                    const el = root.document.getElementById('cs-thesis-val');
                    if (el) ui.thesisInput = el.value;
                    if (!String(ui.thesisInput).trim()) return;
                    submission = ui.thesisInput;
                }
                ui.results[ui.stepIdx] = gradeStep(st, submission);
                render();
                return;
            }
            if (e.target.id === 'cs-next-step') {
                const c = getCase(ui.caseId);
                if (!c) return;
                if (ui.stepIdx + 1 < c.steps.length) {
                    initStepDefaults(c, ui.stepIdx + 1);
                    render();
                } else {
                    const avg = Math.round(ui.results.reduce((a, r) => a + r.score, 0) / c.steps.length);
                    adapter.update(s => {
                        s.completed = s.completed || {};
                        const prev = s.completed[c.id];
                        s.completed[c.id] = {
                            score: prev ? Math.max(prev.score, avg) : avg,
                            lastScore: avg,
                            doneAt: new Date().toISOString().slice(0, 10),
                        };
                        return s;
                    });
                    ui.showFinal = true;
                    render();
                }
            }
        });

        mount.addEventListener('input', e => {
            if (e.target.id === 'cs-num-val') { ui.numInput = e.target.value; return; }
            if (e.target.id === 'cs-thesis-val') { ui.thesisInput = e.target.value; return; }
            const tKey = e.target.getAttribute('data-tree-key');
            if (tKey) {
                const c = getCase(ui.caseId);
                if (!c) return;
                const st = c.steps[ui.stepIdx];
                ui.treeVals[tKey] = Number(e.target.value);
                const inpMeta = st.inputs.find(x => x.key === tKey);
                const lblEl = root.document.getElementById('trv-' + tKey);
                if (lblEl && inpMeta) lblEl.textContent = ui.treeVals[tKey] + ' ' + inpMeta.unit;
                const totEl = root.document.getElementById('cs-tree-total');
                if (totEl) totEl.textContent = computeTreeValue(st, ui.treeVals).toLocaleString('en-IN') + ' ' + st.output_unit;
            }
        });

        adapter.subscribe(() => { if (ui.view === 'catalog') render(); });

        Promise.all([
            fetch(DATA_URL).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
            gateReady,
        ])
            .then(([json]) => { data = json; render(); })
            .catch(() => {
                mount.innerHTML = '<div class="ap-card">Could not load the Technical Case Simulator right now. Refresh the page and try again.</div>';
            });
    }

    return {
        TOOL,
        computeTreeValue,
        gradeStep,
        start,
    };
});
