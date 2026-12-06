/**
 * MSC CA Fresher Program: Offer Comparer (/msc-ca-fresher-program/offer-comparer/).
 * Compare 2 to 4 CA fresher job offers side by side on exact Tax Year 2026-27 in-hand pay,
 * city living cost & monthly savings, effective hourly pay, bonds/notice, 5-yr exits, and weighted priorities.
 *
 * Browser: window.MSCFresherOfferComparer.start(). Node tests: require('./scripts/fresher-offer-comparer.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherOfferComparer = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/offer-comparer/offer-comparer-data.json';
    const TOOL_ID = 'offer-comparer';
    const FALLBACK_KEY = 'msc.fresher.offer-comparer.v1';

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    function getCalcEngine() {
        if (root.MSCFresherCTCCalculator && typeof root.MSCFresherCTCCalculator.calculate === 'function') {
            return root.MSCFresherCTCCalculator;
        }
        if (typeof require === 'function') {
            try { return require('./fresher-ctc-calculator.js'); } catch (_) {}
        }
        return null;
    }

    function inr(n) {
        const num = Math.round(Number(n) || 0);
        const sign = num < 0 ? '−' : '';
        return sign + '₹' + Math.abs(num).toLocaleString('en-IN');
    }

    function clamp(v, min, max) {
        const n = Number(v);
        if (!Number.isFinite(n)) return min;
        return Math.min(max, Math.max(min, n));
    }

    // ---------------- Pure Evaluation & Weighted Scoring Engine ----------------

    function normalizeWeights(weights) {
        const w = Object.assign({ pay: 30, brand: 25, role: 25, lifestyle: 20 }, weights || {});
        const sum = Math.max(1, (Number(w.pay) || 0) + (Number(w.brand) || 0) + (Number(w.role) || 0) + (Number(w.lifestyle) || 0));
        return {
            pay: Math.round(((Number(w.pay) || 0) / sum) * 100),
            brand: Math.round(((Number(w.brand) || 0) / sum) * 100),
            role: Math.round(((Number(w.role) || 0) / sum) * 100),
            lifestyle: Math.round(((Number(w.lifestyle) || 0) / sum) * 100)
        };
    }

    function computeLifestyleTermScore(offer) {
        // Combine qualitative 1-5 lifestyle rating (55%) + hours (25%) + bond/notice/clawback terms (20%)
        const base = (clamp(offer.lifestyleScore || 3, 1, 5) / 5) * 100;
        const hrs = clamp(offer.weeklyHours || 50, 35, 80);
        // 42 hrs -> 100, 50 hrs -> 78, 60 hrs -> 50, 70 hrs -> 22
        const hrsScore = clamp(100 - Math.max(0, hrs - 42) * 2.8, 10, 100);
        let termScore = 100;
        const bondM = Number(offer.bondMonths) || 0;
        const clawM = Number(offer.clawbackMonths) || 0;
        const notice = Number(offer.noticeDays) || 60;
        if (bondM >= 24) termScore -= 45;
        else if (bondM >= 12) termScore -= 25;
        else if (bondM > 0) termScore -= 15;
        if (clawM >= 24) termScore -= 15;
        else if (clawM >= 12) termScore -= 8;
        if (notice >= 90) termScore -= 18;
        else if (notice >= 60) termScore -= 6;
        termScore = clamp(termScore, 10, 100);
        return Math.round(base * 0.55 + hrsScore * 0.25 + termScore * 0.20);
    }

    function evaluateOffers(offers, catalog, weights) {
        const calc = getCalcEngine();
        const cities = (catalog && catalog.cities) || [];
        const domains = (catalog && catalog.domains) || [];
        const normW = normalizeWeights(weights);

        const evaluated = (offers || []).map((o, idx) => {
            const cityObj = cities.find(c => c.id === o.city) || cities[0] || { id: 'mumbai', name: 'Mumbai', state: 'maharashtra', colIndex: 100, monthlyLiving: 28000 };
            const domObj = domains.find(d => d.id === o.domain) || null;
            const ctcRes = calc ? calc.calculate({
                ctc: Number(o.ctc) || 10,
                fixedPct: Number(o.fixedPct) || 88,
                basicPct: 50,
                pfMode: o.pfMode || 'cap25k',
                gratuityInCTC: o.gratuityInCTC !== false,
                joiningBonus: Math.round((Number(o.joiningBonus) || 0) * 100000),
                joiningBonusInCTC: false,
                clawbackMonths: Number(o.clawbackMonths) || 0,
                state: cityObj.state || 'maharashtra',
                regime: 'new'
            }) : { monthlyFixedInHand: 0, annualTotalInHand: 0, avgMonthlyTotalInHand: 0, totalEpfCorpus: 0, activeTax: { totalTax: 0 } };

            const livingCost = o.livingWithFamily ? 0 : Math.max(0, Number(o.customLiving != null ? o.customLiving : cityObj.monthlyLiving) || 0);
            const monthlySavings = ctcRes.monthlyFixedInHand - livingCost;
            const monthlyTotalSavings = ctcRes.avgMonthlyTotalInHand - livingCost;
            const weeklyHrs = clamp(o.weeklyHours || 50, 30, 85);
            const hourlyInHand = Math.round(ctcRes.monthlyFixedInHand / (weeklyHrs * 4.33));

            const brandPts = Math.round((clamp(o.brandScore || 3, 1, 5) / 5) * 100);
            const rolePts = Math.round((clamp(o.roleFitScore || 3, 1, 5) / 5) * 100);
            const lifePts = computeLifestyleTermScore(o);

            return {
                idx,
                offer: o,
                label: (o.company || ('Offer ' + (idx + 1))).trim(),
                cityObj,
                domObj,
                ctcRes,
                livingCost,
                monthlySavings,
                monthlyTotalSavings,
                weeklyHrs,
                hourlyInHand,
                brandPts,
                rolePts,
                lifePts,
                payPts: 50,
                totalScore: 50
            };
        });

        // Relative Pay & Savings normalization across the active offers (floor 35, top 100 so scores feel grounded)
        const maxSavings = Math.max(1, ...evaluated.map(e => Math.max(0, e.monthlySavings)));
        const maxInHand = Math.max(1, ...evaluated.map(e => Math.max(0, e.ctcRes.monthlyFixedInHand)));
        const maxAnnual = Math.max(1, ...evaluated.map(e => Math.max(0, e.ctcRes.annualTotalInHand)));

        evaluated.forEach(e => {
            const savRatio = e.monthlySavings <= 0 ? 0.2 : clamp(e.monthlySavings / maxSavings, 0, 1);
            const inhRatio = clamp(e.ctcRes.monthlyFixedInHand / maxInHand, 0, 1);
            const annRatio = clamp(e.ctcRes.annualTotalInHand / maxAnnual, 0, 1);
            e.payPts = Math.round((savRatio * 0.50 + inhRatio * 0.30 + annRatio * 0.20) * 100);
            e.totalScore = Math.round(
                (e.payPts * normW.pay + e.brandPts * normW.brand + e.rolePts * normW.role + e.lifePts * normW.lifestyle) / 100
            );
        });

        // Leaders per dimension
        function topBy(fn) {
            if (!evaluated.length) return null;
            return evaluated.slice().sort((a, b) => fn(b) - fn(a))[0];
        }

        const ranked = evaluated.slice().sort((a, b) => b.totalScore - a.totalScore);
        const leaders = {
            overall: ranked[0] || null,
            runnerUp: ranked[1] || null,
            inHand: topBy(e => e.ctcRes.monthlyFixedInHand),
            savings: topBy(e => e.monthlySavings),
            hourly: topBy(e => e.hourlyInHand),
            brand: topBy(e => e.brandPts),
            role: topBy(e => e.rolePts),
            lifestyle: topBy(e => e.lifePts)
        };

        return { evaluated, ranked, leaders, weights: normW };
    }

    function buildVerdictCopy(result) {
        const { ranked, leaders, weights } = result;
        if (ranked.length < 2) return { summary: 'Add at least two offers to see the trade-off readout.', flip: '' };
        const a = ranked[0];
        const b = ranked[1];
        const gapPts = a.totalScore - b.totalScore;
        const savDiff = a.monthlySavings - b.monthlySavings;

        let summary = '';
        if (gapPts <= 3) {
            summary = a.label + ' (' + a.totalScore + '/100) and ' + b.label + ' (' + b.totalScore + '/100) are practically neck and neck under your current weights. ';
        } else {
            summary = a.label + ' leads your scorecard (' + a.totalScore + '/100 vs ' + b.label + ' at ' + b.totalScore + '/100). ';
        }

        if (savDiff > 2500) {
            summary += 'After ' + a.cityObj.name + ' living costs, ' + a.label + ' leaves ' + inr(savDiff) + '/month more cash in your bank than ' + b.label + '. ';
        } else if (savDiff < -2500) {
            summary += 'Even though ' + b.label + ' saves ' + inr(Math.abs(savDiff)) + '/month more cash after rent, ' + a.label + ' pulls ahead on brand/role fit under your chosen weights. ';
        } else {
            summary += 'Post-rent monthly savings are within ' + inr(Math.abs(savDiff)) + '/month of each other — so work quality, hours, and 5-year exits should settle this call. ';
        }

        // Bond / clawback warning on top offer
        if ((Number(a.offer.bondMonths) || 0) > 0) {
            summary += 'Watch out: ' + a.label + ' carries a ' + a.offer.bondMonths + '-month bond' + (Number(a.offer.bondAmount) ? ' (₹' + a.offer.bondAmount + 'L)' : '') + ' — read the recovery clause word for word before signing.';
        }

        // What would flip the decision
        let flip = '';
        if (b.brandPts > a.brandPts && weights.brand < 40) {
            flip = 'What would flip this: if 5-year brand & exit stamp matters more than Year-1 cash, push the Brand slider up — ' + b.label + ' wins on brand.';
        } else if (b.rolePts > a.rolePts) {
            flip = 'What would flip this: ' + b.label + ' scores higher on Role Fit. If you want that domain for the next 3 years, never pick the wrong domain for ₹5–8k extra a month.';
        } else if (b.lifePts > a.lifePts + 8) {
            flip = 'What would flip this: ' + b.label + ' offers better hours or cleaner exit terms (' + b.weeklyHrs + 'h/wk, ' + b.offer.noticeDays + 'd notice). Slide Work-Life up if you plan to study for CFA / FRM or want predictable evenings.';
        } else if (!b.offer.livingWithFamily && b.livingCost >= 15000) {
            flip = 'What would flip this: if you can stay with family for ' + b.label + ' (saving ' + inr(b.livingCost) + '/mo in rent), flip its Living with Family toggle and re-check the savings gap.';
        } else {
            flip = 'What would flip this: test shifting your top priority slider by +15% or entering exact rent quotes you checked for each office area.';
        }

        return { summary, flip };
    }

    function createBlankOffer(idx) {
        return {
            company: 'Offer ' + (idx + 1),
            role: 'CA Fresher',
            domain: 'fr',
            city: idx % 2 === 0 ? 'mumbai' : 'bengaluru',
            livingWithFamily: false,
            customLiving: idx % 2 === 0 ? 28000 : 23000,
            ctc: 12.0,
            fixedPct: 88,
            pfMode: 'cap25k',
            gratuityInCTC: true,
            joiningBonus: 0,
            clawbackMonths: 0,
            bondMonths: 0,
            bondAmount: 0,
            noticeDays: 60,
            weeklyHours: 50,
            brandScore: 3,
            roleFitScore: 3,
            lifestyleScore: 3
        };
    }

    // ---------------- Storage & Tracker Bridge ----------------

    function openStore(defaultState) {
        const P = root.MSCArticleshipProgress;
        if (P && typeof P.open === 'function') {
            try { return P.open(TOOL_ID, { defaults: defaultState }); } catch (_) {}
        }
        return {
            get() {
                try {
                    const raw = root.localStorage && root.localStorage.getItem(FALLBACK_KEY);
                    return raw ? Object.assign(JSON.parse(JSON.stringify(defaultState)), JSON.parse(raw)) : JSON.parse(JSON.stringify(defaultState));
                } catch (_) { return JSON.parse(JSON.stringify(defaultState)); }
            },
            update(fn) {
                const cur = this.get();
                const next = typeof fn === 'function' ? (fn(cur) || cur) : Object.assign(cur, fn);
                try { if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(next)); } catch (_) {}
                return next;
            }
        };
    }

    function readTrackerOffers() {
        try {
            const P = root.MSCArticleshipProgress;
            if (P && typeof P.open === 'function') {
                const tr = P.open('job-hunt-tracker', { defaults: { offers: [] } }).get();
                if (tr && Array.isArray(tr.offers) && tr.offers.length) return tr.offers;
            }
            const raw = root.localStorage && (root.localStorage.getItem('msc.fresher.job-hunt-tracker') || root.localStorage.getItem('msc.fresher.job-hunt-tracker.v1'));
            if (raw) {
                const parsed = JSON.parse(raw);
                const data = parsed.data || parsed;
                if (data && Array.isArray(data.offers) && data.offers.length) return data.offers;
            }
        } catch (_) {}
        return [];
    }

    function mapCityNameToId(cityStr, cities) {
        const s = String(cityStr || '').toLowerCase();
        if (!s) return 'mumbai';
        for (const c of (cities || [])) {
            if (s.includes(c.id.replace('-', ' ')) || s.includes(c.name.toLowerCase().split(' ')[0])) return c.id;
        }
        if (s.includes('gurugram') || s.includes('gurgaon') || s.includes('noida') || s.includes('delhi')) return 'delhi-ncr';
        if (s.includes('bangalore')) return 'bengaluru';
        return 'tier2';
    }

    // ---------------- Browser Controller ----------------

    let state = null;
    let toastTimer = null;

    function showToast(msg) {
        const old = root.document.getElementById('oc-toast');
        if (old) old.remove();
        if (toastTimer) clearTimeout(toastTimer);
        const el = root.document.createElement('div');
        el.id = 'oc-toast';
        el.className = 'oc-toast';
        el.setAttribute('role', 'status');
        el.textContent = msg;
        root.document.body.appendChild(el);
        toastTimer = setTimeout(() => { if (el.parentNode) el.remove(); }, 3000);
    }

    function persist() {
        if (!state || !state.store) return;
        state.store.update({
            offers: state.offers,
            weights: state.weights,
            scenarioId: state.scenarioId
        });
    }

    function renderOfferEditor(e, catalog, canRemove) {
        const o = e.offer;
        const idx = e.idx;
        const cities = catalog.cities || [];
        const domains = catalog.domains || [];

        const rateGroup = (field, label, val) => '<div class="oc-rate-row"><span>' + esc(label) + '</span><div class="oc-rate-pills">' +
            [1, 2, 3, 4, 5].map(n => '<button type="button" class="oc-rate-btn' + (Number(val) === n ? ' is-on' : '') + '" data-rate-idx="' + idx + '" data-rate-field="' + field + '" data-rate-val="' + n + '">' + n + '</button>').join('') +
            '</div></div>';

        return '<article class="ap-card oc-offer-card" data-idx="' + idx + '">' +
            '<div class="oc-offer-top"><span class="oc-offer-tag">Offer ' + (idx + 1) + '</span>' +
            (canRemove ? '<button type="button" class="oc-rm-btn" data-remove-offer="' + idx + '">Remove</button>' : '') +
            '</div>' +

            '<div class="oc-live-mini">' +
            '<div><span>Monthly In-Hand</span><b>' + inr(e.ctcRes.monthlyFixedInHand) + '</b></div>' +
            '<div><span>Post-Rent Savings</span><b>' + inr(e.monthlySavings) + '/mo</b></div>' +
            '</div>' +

            '<div class="oc-grid-2">' +
            '<div class="oc-field"><label>Company</label><input type="text" data-o-idx="' + idx + '" data-o-field="company" value="' + esc(o.company) + '"></div>' +
            '<div class="oc-field"><label>Role</label><input type="text" data-o-idx="' + idx + '" data-o-field="role" value="' + esc(o.role) + '"></div>' +
            '</div>' +

            '<div class="oc-grid-2">' +
            '<div class="oc-field"><label>Domain (for exits)</label><select data-o-idx="' + idx + '" data-o-field="domain">' +
            domains.map(d => '<option value="' + esc(d.id) + '"' + (d.id === o.domain ? ' selected' : '') + '>' + esc(d.name) + '</option>').join('') +
            '</select></div>' +
            '<div class="oc-field"><label>City</label><select data-o-idx="' + idx + '" data-o-field="city">' +
            cities.map(c => '<option value="' + esc(c.id) + '"' + (c.id === o.city ? ' selected' : '') + '>' + esc(c.name) + ' (COL ' + c.colIndex + ')</option>').join('') +
            '</select></div>' +
            '</div>' +

            '<div class="oc-grid-2">' +
            '<div class="oc-field"><label>Annual CTC (₹L)</label><input type="number" step="0.25" min="3" max="100" data-o-idx="' + idx + '" data-o-field="ctc" value="' + esc(o.ctc) + '"></div>' +
            '<div class="oc-field"><label>Fixed %</label><input type="number" step="1" min="50" max="100" data-o-idx="' + idx + '" data-o-field="fixedPct" value="' + esc(o.fixedPct) + '"></div>' +
            '</div>' +

            '<div class="oc-grid-2">' +
            '<div class="oc-field"><label>PF Structure</label><select data-o-idx="' + idx + '" data-o-field="pfMode">' +
            '<option value="cap25k"' + (o.pfMode === 'cap25k' ? ' selected' : '') + '>Statutory ₹3,000/mo</option>' +
            '<option value="cap15k"' + (o.pfMode === 'cap15k' ? ' selected' : '') + '>Legacy ₹1,800/mo</option>' +
            '<option value="basic12"' + (o.pfMode === 'basic12' ? ' selected' : '') + '>12% of Basic</option>' +
            '<option value="none"' + (o.pfMode === 'none' ? ' selected' : '') + '>No PF</option>' +
            '</select></div>' +
            '<div class="oc-field"><label>Monthly Rent + Living (₹)</label><input type="number" step="500" min="0" max="150000" data-o-idx="' + idx + '" data-o-field="customLiving"' + (o.livingWithFamily ? ' disabled' : '') + ' value="' + esc(o.livingWithFamily ? 0 : o.customLiving) + '"></div>' +
            '</div>' +

            '<label class="oc-toggle"><span>Living with family (₹0 rent)</span><input type="checkbox" data-o-idx="' + idx + '" data-o-bool="livingWithFamily"' + (o.livingWithFamily ? ' checked' : '') + '></label>' +

            '<div class="oc-grid-2">' +
            '<div class="oc-field"><label>Joining Bonus (₹L)</label><input type="number" step="0.1" min="0" max="20" data-o-idx="' + idx + '" data-o-field="joiningBonus" value="' + esc(o.joiningBonus || 0) + '"></div>' +
            '<div class="oc-field"><label>Clawback (Months)</label><select data-o-idx="' + idx + '" data-o-field="clawbackMonths">' +
            '<option value="0"' + (Number(o.clawbackMonths) === 0 ? ' selected' : '') + '>None</option>' +
            '<option value="12"' + (Number(o.clawbackMonths) === 12 ? ' selected' : '') + '>12 months</option>' +
            '<option value="24"' + (Number(o.clawbackMonths) === 24 ? ' selected' : '') + '>24 months</option>' +
            '</select></div></div>' +

            '<div class="oc-grid-2">' +
            '<div class="oc-field"><label>Bond (Months)</label><select data-o-idx="' + idx + '" data-o-field="bondMonths">' +
            '<option value="0"' + (Number(o.bondMonths) === 0 ? ' selected' : '') + '>No bond</option>' +
            '<option value="12"' + (Number(o.bondMonths) === 12 ? ' selected' : '') + '>12 months</option>' +
            '<option value="24"' + (Number(o.bondMonths) === 24 ? ' selected' : '') + '>24 months</option>' +
            '<option value="36"' + (Number(o.bondMonths) === 36 ? ' selected' : '') + '>36 months</option>' +
            '</select></div>' +
            '<div class="oc-field"><label>Notice / Weekly Hrs</label>' +
            '<div class="oc-grid-2">' +
            '<select aria-label="Notice days" data-o-idx="' + idx + '" data-o-field="noticeDays">' +
            '<option value="30"' + (Number(o.noticeDays) === 30 ? ' selected' : '') + '>30d</option>' +
            '<option value="60"' + (Number(o.noticeDays) === 60 ? ' selected' : '') + '>60d</option>' +
            '<option value="90"' + (Number(o.noticeDays) === 90 ? ' selected' : '') + '>90d</option>' +
            '</select>' +
            '<input type="number" min="35" max="80" step="1" aria-label="Weekly work hours" data-o-idx="' + idx + '" data-o-field="weeklyHours" value="' + esc(o.weeklyHours || 50) + '" title="Typical weekly work hours">' +
            '</div></div></div>' +

            '<div>' +
            rateGroup('brandScore', 'Brand & Exit Value (1–5)', o.brandScore) +
            rateGroup('roleFitScore', 'Role Fit & Learning (1–5)', o.roleFitScore) +
            rateGroup('lifestyleScore', 'Work-Life & Commute (1–5)', o.lifestyleScore) +
            '</div>' +
            '</article>';
    }

    function renderMatrix(res) {
        const ev = res.evaluated;
        const bestOf = fn => {
            const mx = Math.max(...ev.map(fn));
            return e => fn(e) === mx;
        };

        const rows = [
            { label: 'Annual CTC (Fixed %)', isBest: bestOf(e => Number(e.offer.ctc) || 0), val: e => '₹' + Number(e.offer.ctc).toFixed(1).replace(/\.0$/, '') + 'L', sub: e => e.offer.fixedPct + '% Fixed' + (Number(e.offer.joiningBonus) > 0 ? ' + ₹' + e.offer.joiningBonus + 'L JB' : '') },
            { label: 'Monthly In-Hand (Fixed)', isBest: bestOf(e => e.ctcRes.monthlyFixedInHand), val: e => inr(e.ctcRes.monthlyFixedInHand), sub: e => 'New Regime TY 2026-27' },
            { label: 'Annual Total In-Hand', isBest: bestOf(e => e.ctcRes.annualTotalInHand), val: e => inr(e.ctcRes.annualTotalInHand), sub: e => '+ ' + inr(e.ctcRes.totalEpfCorpus) + ' EPF/yr' },
            { label: 'City & Monthly Living', isBest: bestOf(e => -e.livingCost), val: e => e.cityObj.name, sub: e => e.offer.livingWithFamily ? '₹0 (living with family)' : inr(e.livingCost) + '/mo (COL ' + e.cityObj.colIndex + ')' },
            { label: 'Post-Rent Monthly Savings', isBest: bestOf(e => e.monthlySavings), val: e => inr(e.monthlySavings) + '/mo', sub: e => inr(e.monthlySavings * 12) + '/yr saved from fixed' },
            { label: 'Effective Hourly In-Hand', isBest: bestOf(e => e.hourlyInHand), val: e => inr(e.hourlyInHand) + '/hr', sub: e => e.weeklyHrs + ' hrs/week estimate' },
            { label: 'Bond, Clawback & Notice', isBest: bestOf(e => -(Number(e.offer.bondMonths) || 0) * 10 - (Number(e.offer.noticeDays) || 60)), val: e => (Number(e.offer.bondMonths) > 0 ? e.offer.bondMonths + 'm bond' : 'No bond') + ' · ' + (e.offer.noticeDays || 60) + 'd notice', sub: e => Number(e.offer.clawbackMonths) > 0 ? e.offer.clawbackMonths + 'm JB clawback' : 'No JB clawback' },
            { label: '2-Year & 5-Year Exits', isBest: () => false, val: e => e.domObj ? e.domObj.name : '—', sub: e => e.domObj ? e.domObj.y5 : '' },
            { label: 'Ratings (Brand / Role / Life)', isBest: bestOf(e => (e.offer.brandScore || 0) + (e.offer.roleFitScore || 0) + (e.offer.lifestyleScore || 0)), val: e => e.offer.brandScore + ' / ' + e.offer.roleFitScore + ' / ' + e.offer.lifestyleScore, sub: () => 'Out of 5 each' },
            { label: 'Weighted Score', isBest: bestOf(e => e.totalScore), val: e => e.totalScore + ' / 100', sub: e => 'Pay ' + e.payPts + ' · Brand ' + e.brandPts + ' · Role ' + e.rolePts + ' · Life ' + e.lifePts }
        ];

        const table = '<div class="oc-table-wrap"><table class="oc-table"><thead><tr><th>Dimension</th>' +
            ev.map(e => '<th scope="col">' + esc(e.label) + '<span class="oc-cell-sub">' + esc(e.offer.role || '') + '</span></th>').join('') +
            '</tr></thead><tbody>' +
            rows.map(r => '<tr><th scope="row">' + esc(r.label) + '</th>' +
                ev.map(e => '<td class="' + (r.isBest(e) ? 'oc-best-cell' : '') + '">' + esc(r.val(e)) + (r.sub(e) ? '<span class="oc-cell-sub">' + esc(r.sub(e)) + '</span>' : '') + '</td>').join('') +
                '</tr>').join('') +
            '</tbody></table></div>';

        const stack = '<div class="oc-stack">' + rows.map(r =>
            '<section class="oc-stack-row"><h3>' + esc(r.label) + '</h3>' +
            ev.map(e => '<div class="oc-stack-item' + (r.isBest(e) ? ' is-best' : '') + '"><span>' + esc(e.label) + '</span><b>' + esc(r.val(e)) + (r.sub(e) ? '<span class="oc-cell-sub">' + esc(r.sub(e)) + '</span>' : '') + '</b></div>').join('') +
            '</section>'
        ).join('') + '</div>';

        return '<section class="ap-card oc-matrix-card"><h2 class="oc-sec-h">Side-by-Side Comparison Matrix</h2>' + table + stack + '</section>';
    }

    function buildPlainSummary(res) {
        const lines = ['MSC Offer Comparer Summary (Tax Year 2026-27)', ''];
        res.ranked.forEach((e, i) => {
            lines.push((i + 1) + '. ' + e.label + ' — ' + e.offer.role + ' (' + e.cityObj.name + ') · Score: ' + e.totalScore + '/100');
            lines.push('   CTC: ₹' + e.offer.ctc + 'L (' + e.offer.fixedPct + '% fixed) | Monthly In-Hand: ' + inr(e.ctcRes.monthlyFixedInHand) + ' | Post-Rent Savings: ' + inr(e.monthlySavings) + '/mo | ' + e.weeklyHrs + 'h/wk');
        });
        const v = buildVerdictCopy(res);
        lines.push('', 'Trade-off: ' + v.summary, v.flip);
        return lines.join('\n');
    }

    function render() {
        const app = root.document.getElementById('oc-app');
        if (!app || !state) return;
        const res = evaluateOffers(state.offers, state.catalog, state.weights);
        const verdict = buildVerdictCopy(res);
        const scenarios = state.catalog.scenarios || [];
        const trackerOffers = readTrackerOffers();

        const scoreCards = res.ranked.map((e, rank) =>
            '<div class="oc-score-card' + (rank === 0 ? ' is-top' : '') + '">' +
            '<div class="oc-score-head"><span class="oc-score-name">' + (rank === 0 ? '★ ' : '#' + (rank + 1) + ' ') + esc(e.label) + '</span><span class="oc-score-pts">' + e.totalScore + '<small style="font-size:13px;color:#cbd5e1">/100</small></span></div>' +
            '<p class="oc-score-sub">' + esc(e.offer.role || 'CA Fresher') + ' · ' + esc(e.cityObj.name) + ' · ₹' + esc(e.offer.ctc) + 'L</p>' +
            '<div class="oc-score-bar"><span style="width:' + e.totalScore + '%"></span></div>' +
            '<div class="oc-score-kpis"><span>In-hand: <b>' + inr(e.ctcRes.monthlyFixedInHand) + '/mo</b></span><span>Savings: <b>' + inr(e.monthlySavings) + '/mo</b></span><span>Rate: <b>' + inr(e.hourlyInHand) + '/hr</b></span></div>' +
            '</div>'
        ).join('');

        const L = res.leaders;
        const leadChips = [
            L.inHand ? 'Highest In-Hand: <b>' + esc(L.inHand.label) + '</b>' : '',
            L.savings ? 'Highest Savings: <b>' + esc(L.savings.label) + '</b>' : '',
            L.hourly ? 'Best ₹/Hour: <b>' + esc(L.hourly.label) + '</b>' : '',
            L.brand ? 'Brand & Exits: <b>' + esc(L.brand.label) + '</b>' : '',
            L.role ? 'Role Fit: <b>' + esc(L.role.label) + '</b>' : '',
            L.lifestyle ? 'Work-Life & Terms: <b>' + esc(L.lifestyle.label) + '</b>' : ''
        ].filter(Boolean).map(x => '<span class="oc-lead-chip">' + x + '</span>').join('');

        const wItems = [
            { k: 'pay', label: 'Pay & Savings' },
            { k: 'brand', label: 'Brand & Exits' },
            { k: 'role', label: 'Role Fit' },
            { k: 'lifestyle', label: 'Work-Life & Terms' }
        ];

        app.innerHTML =
            '<section class="ap-hero oc-hero">' +
            '<div><p class="oc-day">Day 8 · Offer and Joining</p>' +
            '<h1 class="ap-title">Offer <span class="ap-mark">Comparer</span></h1>' +
            '<p class="ap-lede">Put 2 to 4 offers side by side on real Tax Year 2026-27 in-hand pay, city rent, hours, bond risk, and 5-year exits.</p></div>' +
            '<div class="oc-hero-actions">' +
            (trackerOffers.length ? '<button type="button" class="ap-btn" data-action="import-tracker">Import from Job Hunt Tracker (' + trackerOffers.length + ')</button>' : '') +
            '<button type="button" class="ap-btn is-secondary" data-action="copy-summary">Copy summary</button>' +
            '<button type="button" class="ap-btn is-secondary" data-action="print">Print</button>' +
            '</div></section>' +

            '<div class="oc-scenarios">' +
            '<p class="oc-label-sm">Try a 1-tap CA fresher scenario</p>' +
            '<div class="oc-scenario-row">' +
            scenarios.map(s => '<button type="button" class="oc-sc-btn' + (state.scenarioId === s.id ? ' is-on' : '') + '" data-scenario="' + esc(s.id) + '">' + esc(s.label) + '</button>').join('') +
            '</div></div>' +

            '<section class="ap-card oc-verdict">' +
            '<div class="oc-verdict-top"><h2 class="oc-verdict-title">Scorecard &amp; Trade-Off Verdict</h2>' +
            '<span class="oc-est-pill">Estimate · Tax Year 2026-27 (New Regime)</span></div>' +
            '<div class="oc-scores">' + scoreCards + '</div>' +
            '<div class="oc-leads">' + leadChips + '</div>' +
            '<div class="oc-mentor-box"><strong>Padam’s take on this trade-off:</strong>' +
            '<p>' + esc(verdict.summary) + '</p>' +
            (verdict.flip ? '<p><b>' + esc(verdict.flip) + '</b></p>' : '') +
            '</div></section>' +

            '<section class="ap-card oc-weights">' +
            '<div class="oc-weights-head"><h2 class="oc-sec-h">What matters most to you?</h2>' +
            '<div class="oc-w-presets">' +
            '<button type="button" class="oc-w-chip" data-w-preset="balanced">Balanced</button>' +
            '<button type="button" class="oc-w-chip" data-w-preset="career">Brand + Role</button>' +
            '<button type="button" class="oc-w-chip" data-w-preset="cash">Cash &amp; Savings</button>' +
            '<button type="button" class="oc-w-chip" data-w-preset="life">Work-Life First</button>' +
            '</div></div>' +
            '<div class="oc-w-grid">' +
            wItems.map(w => '<div class="oc-w-item"><div class="oc-w-top"><label for="oc-w-' + w.k + '">' + esc(w.label) + '</label><span>' + res.weights[w.k] + '%</span></div>' +
                '<input id="oc-w-' + w.k + '" class="oc-range" type="range" min="0" max="100" step="5" data-weight="' + w.k + '" value="' + (state.weights[w.k] || 0) + '"></div>').join('') +
            '</div></section>' +

            '<div class="oc-offers-head"><h2 class="oc-sec-h">Edit your offers (' + state.offers.length + ' of 4)</h2>' +
            (state.offers.length < 4 ? '<button type="button" class="ap-btn" data-action="add-offer">+ Add Offer ' + (state.offers.length + 1) + '</button>' : '') +
            '</div>' +
            '<div class="oc-offers-grid count-' + state.offers.length + '">' +
            res.evaluated.map(e => renderOfferEditor(e, state.catalog, state.offers.length > 2)).join('') +
            '</div>' +

            renderMatrix(res);
    }

    function onInput(ev) {
        if (!state) return;
        const t = ev.target;
        if (!t || !t.hasAttribute) return;

        if (t.hasAttribute('data-weight')) {
            const k = t.getAttribute('data-weight');
            state.weights[k] = Number(t.value) || 0;
            persist();
            render();
            return;
        }
        if (t.hasAttribute('data-o-field')) {
            const idx = Number(t.getAttribute('data-o-idx'));
            const field = t.getAttribute('data-o-field');
            const offer = state.offers[idx];
            if (!offer) return;
            if (field === 'company' || field === 'role' || field === 'domain' || field === 'pfMode') {
                offer[field] = t.value;
            } else if (field === 'city') {
                offer.city = t.value;
                const cObj = (state.catalog.cities || []).find(c => c.id === t.value);
                if (cObj) offer.customLiving = cObj.monthlyLiving;
            } else {
                offer[field] = Number(t.value) || 0;
            }
            state.scenarioId = '';
            persist();
            if (t.type === 'text' || t.type === 'number') {
                // Keep focus smoothly on blur/change instead of losing cursor mid-typing; update verdict on change
                return;
            }
            render();
        }
    }

    function onChange(ev) {
        if (!state) return;
        const t = ev.target;
        if (!t || !t.hasAttribute) return;
        if (t.hasAttribute('data-o-bool')) {
            const idx = Number(t.getAttribute('data-o-idx'));
            const field = t.getAttribute('data-o-bool');
            if (state.offers[idx]) {
                state.offers[idx][field] = Boolean(t.checked);
                state.scenarioId = '';
                persist();
                render();
            }
            return;
        }
        if (t.hasAttribute('data-o-field')) {
            persist();
            render();
        }
    }

    function onClick(ev) {
        if (!state) return;
        const el = ev.target.closest ? ev.target.closest('[data-scenario],[data-w-preset],[data-rate-idx],[data-remove-offer],[data-action]') : null;
        if (!el) return;

        if (el.hasAttribute('data-scenario')) {
            const sid = el.getAttribute('data-scenario');
            const found = (state.catalog.scenarios || []).find(s => s.id === sid);
            if (found) {
                state.scenarioId = sid;
                state.offers = JSON.parse(JSON.stringify(found.offers));
                state.weights = Object.assign({ pay: 30, brand: 25, role: 25, lifestyle: 20 }, found.weights || {});
                persist();
                render();
                showToast('Loaded scenario: ' + found.label);
            }
            return;
        }

        if (el.hasAttribute('data-w-preset')) {
            const wp = el.getAttribute('data-w-preset');
            const map = {
                balanced: { pay: 30, brand: 25, role: 25, lifestyle: 20 },
                career: { pay: 15, brand: 40, role: 35, lifestyle: 10 },
                cash: { pay: 55, brand: 15, role: 15, lifestyle: 15 },
                life: { pay: 20, brand: 15, role: 20, lifestyle: 45 }
            };
            if (map[wp]) { state.weights = map[wp]; persist(); render(); }
            return;
        }

        if (el.hasAttribute('data-rate-idx')) {
            const idx = Number(el.getAttribute('data-rate-idx'));
            const field = el.getAttribute('data-rate-field');
            const val = Number(el.getAttribute('data-rate-val'));
            if (state.offers[idx]) {
                state.offers[idx][field] = val;
                state.scenarioId = '';
                persist();
                render();
            }
            return;
        }

        if (el.hasAttribute('data-remove-offer')) {
            const idx = Number(el.getAttribute('data-remove-offer'));
            if (state.offers.length > 2) {
                state.offers.splice(idx, 1);
                state.scenarioId = '';
                persist();
                render();
            }
            return;
        }

        const action = el.getAttribute('data-action');
        if (action === 'add-offer' && state.offers.length < 4) {
            state.offers.push(createBlankOffer(state.offers.length));
            state.scenarioId = '';
            persist();
            render();
        } else if (action === 'import-tracker') {
            const list = readTrackerOffers();
            if (!list.length) { showToast('No offers found in Job Hunt Tracker yet.'); return; }
            const imported = list.slice(0, 4).map((o, i) => {
                const ctc = Number(o.ctc) || 12;
                const fixed = Number(o.fixed) || 0;
                const fixedPct = (ctc > 0 && fixed > 0) ? Math.round(clamp((fixed / ctc) * 100, 50, 100)) : 88;
                const cityId = mapCityNameToId(o.city, state.catalog.cities);
                const cObj = (state.catalog.cities || []).find(c => c.id === cityId);
                return Object.assign(createBlankOffer(i), {
                    company: o.company || ('Offer ' + (i + 1)),
                    role: o.role || 'CA Fresher',
                    domain: o.domain || 'fr',
                    city: cityId,
                    customLiving: cObj ? cObj.monthlyLiving : 20000,
                    ctc,
                    fixedPct,
                    joiningBonus: Number(o.joiningBonus) || 0
                });
            });
            if (imported.length === 1) imported.push(createBlankOffer(1));
            state.offers = imported;
            state.scenarioId = '';
            persist();
            render();
            showToast('Imported ' + list.slice(0, 4).length + ' offer(s) from Job Hunt Tracker');
        } else if (action === 'copy-summary') {
            const text = buildPlainSummary(evaluateOffers(state.offers, state.catalog, state.weights));
            if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
                root.navigator.clipboard.writeText(text).then(() => showToast('Comparison summary copied!')).catch(() => showToast('Copy blocked by browser'));
            }
        } else if (action === 'print') {
            if (root.print) root.print();
        }
    }

    async function start() {
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        let catalog = { cities: [], domains: [], scenarios: [] };
        try {
            const res = await root.fetch(DATA_URL, { cache: 'no-cache' });
            if (res.ok) catalog = await res.json();
        } catch (_) {}
        await allowed;

        const firstSc = catalog.scenarios[0] || { id: '', offers: [createBlankOffer(0), createBlankOffer(1)], weights: { pay: 30, brand: 25, role: 25, lifestyle: 20 } };
        const defaultState = {
            offers: JSON.parse(JSON.stringify(firstSc.offers)),
            weights: Object.assign({ pay: 30, brand: 25, role: 25, lifestyle: 20 }, firstSc.weights || {}),
            scenarioId: firstSc.id || ''
        };
        const store = openStore(defaultState);
        const saved = store.get();

        state = {
            catalog,
            store,
            offers: Array.isArray(saved.offers) && saved.offers.length >= 2 ? saved.offers : defaultState.offers,
            weights: saved.weights || defaultState.weights,
            scenarioId: saved.scenarioId || ''
        };

        // Optional hand-off query params from CTC Calculator (?ctc=14&fixed=90&pf=cap25k)
        try {
            const params = new URLSearchParams((root.location && root.location.search) || '');
            if (params.has('ctc')) {
                const ctcVal = Number(params.get('ctc'));
                if (ctcVal > 0 && state.offers[0]) {
                    state.offers[0].ctc = ctcVal;
                    if (params.has('fixed')) state.offers[0].fixedPct = clamp(Number(params.get('fixed')), 50, 100);
                    if (params.has('pf')) state.offers[0].pfMode = params.get('pf');
                    state.scenarioId = '';
                    persist();
                }
            }
        } catch (_) {}

        root.document.addEventListener('input', onInput);
        root.document.addEventListener('change', onChange);
        root.document.addEventListener('click', onClick);
        render();
    }

    return {
        DATA_URL, TOOL_ID,
        normalizeWeights, computeLifestyleTermScore, evaluateOffers, buildVerdictCopy,
        createBlankOffer, buildPlainSummary, start
    };
});
