/**
 * MSC CA Fresher Program: CTC to In-hand Calculator (/msc-ca-fresher-program/ctc-to-in-hand-calculator/).
 * Exact Tax Year 2026-27 (Income-tax Act, 2025) calculation engine — New Regime (Sec 202(1), ₹75k std ded,
 * Sec 156 rebate up to ₹12L + marginal relief) vs Old Regime (Sec 202(4), ₹50k std ded, PT, 80C/HRA/80D/24(b)).
 * Also exported for reuse by Offer Comparer and Node unit tests.
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherCTCCalculator = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/ctc-to-in-hand-calculator/ctc-presets.json';
    const OFFER_COMPARER_URL = '/msc-ca-fresher-program/offer-comparer/';
    const TOOL_ID = 'ctc-calc';
    const FALLBACK_KEY = 'msc.fresher.ctc-calc.v1';

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    function inr(n) {
        const num = Math.round(Number(n) || 0);
        const sign = num < 0 ? '−' : '';
        return sign + '₹' + Math.abs(num).toLocaleString('en-IN');
    }

    function clamp(val, min, max) {
        const n = Number(val);
        if (!Number.isFinite(n)) return min;
        return Math.min(max, Math.max(min, n));
    }

    // ---------------- Pure Tax Year 2026-27 (Income-tax Act, 2025) Engine ----------------

    /** Compute New Regime slab tax (Sec 202(1) / former 115BAC) with exact slab breakdown. */
    function computeNewSlabTax(taxableIncome) {
        const ti = Math.max(0, Math.round(taxableIncome));
        const bands = [
            { label: 'Up to ₹4,00,000', from: 0, to: 400000, rate: 0 },
            { label: '₹4,00,001 to ₹8,00,000', from: 400000, to: 800000, rate: 0.05 },
            { label: '₹8,00,001 to ₹12,00,000', from: 800000, to: 1200000, rate: 0.10 },
            { label: '₹12,00,001 to ₹16,00,000', from: 1200000, to: 1600000, rate: 0.15 },
            { label: '₹16,00,001 to ₹20,00,000', from: 1600000, to: 2000000, rate: 0.20 },
            { label: '₹20,00,001 to ₹24,00,000', from: 2000000, to: 2400000, rate: 0.25 },
            { label: 'Above ₹24,00,000', from: 2400000, to: Infinity, rate: 0.30 }
        ];
        let total = 0;
        const rows = [];
        for (const b of bands) {
            if (ti <= b.from) continue;
            const slice = Math.min(ti, b.to) - b.from;
            const tax = slice * b.rate;
            total += tax;
            rows.push({ label: b.label, ratePct: Math.round(b.rate * 100), amount: slice, tax: Math.round(tax) });
        }
        return { slabTax: Math.round(total), rows };
    }

    /** Compute Old Regime slab tax (Sec 202(4) option, individual below 60). */
    function computeOldSlabTax(taxableIncome) {
        const ti = Math.max(0, Math.round(taxableIncome));
        const bands = [
            { label: 'Up to ₹2,50,000', from: 0, to: 250000, rate: 0 },
            { label: '₹2,50,001 to ₹5,00,000', from: 250000, to: 500000, rate: 0.05 },
            { label: '₹5,00,001 to ₹10,00,000', from: 500000, to: 1000000, rate: 0.20 },
            { label: 'Above ₹10,00,000', from: 1000000, to: Infinity, rate: 0.30 }
        ];
        let total = 0;
        const rows = [];
        for (const b of bands) {
            if (ti <= b.from) continue;
            const slice = Math.min(ti, b.to) - b.from;
            const tax = slice * b.rate;
            total += tax;
            rows.push({ label: b.label, ratePct: Math.round(b.rate * 100), amount: slice, tax: Math.round(tax) });
        }
        return { slabTax: Math.round(total), rows };
    }

    /** Compute surcharge with marginal relief for high-income brackets (>₹50L). */
    function computeSurcharge(ti, baseTax, regime) {
        if (ti <= 5000000 || baseTax <= 0) return 0;
        const slabs = regime === 'new'
            ? [
                { threshold: 5000000, rate: 0.10, prevRate: 0 },
                { threshold: 10000000, rate: 0.15, prevRate: 0.10 },
                { threshold: 20000000, rate: 0.25, prevRate: 0.15 }
            ]
            : [
                { threshold: 5000000, rate: 0.10, prevRate: 0 },
                { threshold: 10000000, rate: 0.15, prevRate: 0.10 },
                { threshold: 20000000, rate: 0.25, prevRate: 0.15 },
                { threshold: 50000000, rate: 0.37, prevRate: 0.25 }
            ];
        let active = slabs[0];
        for (const s of slabs) {
            if (ti > s.threshold) active = s;
        }
        const rawSurcharge = baseTax * active.rate;
        const taxAtThreshold = regime === 'new'
            ? computeNewSlabTax(active.threshold).slabTax
            : computeOldSlabTax(active.threshold).slabTax;
        const maxTotal = taxAtThreshold * (1 + active.prevRate) + (ti - active.threshold);
        const rawTotal = baseTax + rawSurcharge;
        const finalTotal = Math.min(rawTotal, maxTotal);
        return Math.max(0, Math.round(finalTotal - baseTax));
    }

    /** Full New Regime tax calculation (Sec 202(1) + Sec 156 rebate & marginal relief + 4% cess). */
    function computeNewRegimeTax(taxableIncome) {
        const ti = Math.max(0, Math.round(taxableIncome));
        const { slabTax, rows } = computeNewSlabTax(ti);
        let rebate = 0;
        let marginalRelief = 0;
        let taxAfterRebate = slabTax;
        if (ti <= 1200000) {
            rebate = Math.min(slabTax, 60000);
            taxAfterRebate = slabTax - rebate;
        } else {
            const excess = ti - 1200000;
            if (slabTax > excess) {
                marginalRelief = slabTax - excess;
                taxAfterRebate = excess;
            }
        }
        const surcharge = computeSurcharge(ti, taxAfterRebate, 'new');
        const cess = Math.round((taxAfterRebate + surcharge) * 0.04);
        const totalTax = Math.round(taxAfterRebate + surcharge + cess);
        return { taxableIncome: ti, slabTax, rebate, marginalRelief, taxAfterRebate, surcharge, cess, totalTax, rows };
    }

    /** Full Old Regime tax calculation (Sec 202(4) + Sec 156 rebate up to ₹5L + 4% cess). */
    function computeOldRegimeTax(taxableIncome) {
        const ti = Math.max(0, Math.round(taxableIncome));
        const { slabTax, rows } = computeOldSlabTax(ti);
        let rebate = 0;
        let taxAfterRebate = slabTax;
        if (ti <= 500000) {
            rebate = Math.min(slabTax, 12500);
            taxAfterRebate = slabTax - rebate;
        }
        const surcharge = computeSurcharge(ti, taxAfterRebate, 'old');
        const cess = Math.round((taxAfterRebate + surcharge) * 0.04);
        const totalTax = Math.round(taxAfterRebate + surcharge + cess);
        return { taxableIncome: ti, slabTax, rebate, marginalRelief: 0, taxAfterRebate, surcharge, cess, totalTax, rows };
    }

    /** Annual Professional Tax by State (verified FACTS.md P-05, P-06, P-08, P-09, P-10, P-07). */
    function computeAnnualPT(stateId, monthlyFixedGross, customMonthlyPT) {
        const mg = Math.max(0, Number(monthlyFixedGross) || 0);
        if (stateId === 'maharashtra') {
            if (mg <= 7500) return { annual: 0, label: 'Maharashtra (nil up to ₹7,500/mo)' };
            if (mg <= 10000) return { annual: 2100, label: 'Maharashtra (₹175/mo)' };
            return { annual: 2500, label: 'Maharashtra (₹200/mo, ₹300 in Feb)' };
        }
        if (stateId === 'karnataka') {
            if (mg < 25000) return { annual: 0, label: 'Karnataka (exempt below ₹25,000/mo)' };
            return { annual: 2500, label: 'Karnataka (₹200/mo, ₹300 in Feb)' };
        }
        if (stateId === 'telangana') {
            if (mg <= 15000) return { annual: 0, label: 'Telangana (nil up to ₹15,000/mo)' };
            if (mg <= 20000) return { annual: 1800, label: 'Telangana (₹150/mo)' };
            return { annual: 2400, label: 'Telangana (₹200/mo)' };
        }
        if (stateId === 'tamil-nadu') {
            const halfYearly = mg * 6;
            let hy = 0;
            if (halfYearly > 75000) hy = 1250;
            else if (halfYearly > 60000) hy = 1025;
            else if (halfYearly > 45000) hy = 930;
            else if (halfYearly > 30000) hy = 425;
            else if (halfYearly > 21000) hy = 180;
            return { annual: hy * 2, label: 'Tamil Nadu / Chennai (₹' + hy.toLocaleString('en-IN') + ' half-yearly)' };
        }
        const custom = clamp(customMonthlyPT || 0, 0, 208.33);
        const annual = Math.min(2500, Math.round(custom * 12));
        return {
            annual,
            label: annual > 0 ? 'As per annexure (₹' + Math.round(custom) + '/mo)' : 'As per your State (₹0 entered)'
        };
    }

    /** Compute HRA exemption helper (min of HRA received, rent - 10% basic, 50% metro / 40% non-metro basic). */
    function computeHraExemption(annualBasic, annualRentPaid, isMetro, hraPctOfBasic) {
        const rent = Math.max(0, Number(annualRentPaid) || 0);
        if (rent <= 0 || annualBasic <= 0) return 0;
        const hraRec = annualBasic * clamp(hraPctOfBasic == null ? 50 : hraPctOfBasic, 0, 100) / 100;
        const rentMinus10 = Math.max(0, rent - annualBasic * 0.10);
        const metroCap = annualBasic * (isMetro ? 0.50 : 0.40);
        return Math.round(Math.min(hraRec, rentMinus10, metroCap));
    }

    /**
     * Master CTC-to-In-Hand calculation.
     * input:
     *   ctc (lakhs), fixedPct (0-100), basicPct (30-70),
     *   pfMode ('cap25k' | 'cap15k' | 'basic12' | 'none'),
     *   gratuityInCTC (bool), insurance (₹/yr), employerNpsPct (0-14),
     *   joiningBonus (₹), joiningBonusInCTC (bool), clawbackMonths (0|12|24),
     *   state ('maharashtra'...), customMonthlyPT (₹/mo),
     *   regime ('new' | 'old'),
     *   oldExtra80C (₹), oldHra (₹), old80D (₹), oldHomeLoan (₹), oldOtherDed (₹)
     */
    function calculate(rawInput) {
        const inp = Object.assign({
            ctc: 12.0,
            fixedPct: 90,
            basicPct: 50,
            pfMode: 'cap25k',
            gratuityInCTC: true,
            insurance: 0,
            employerNpsPct: 0,
            joiningBonus: 0,
            joiningBonusInCTC: false,
            clawbackMonths: 12,
            state: 'maharashtra',
            customMonthlyPT: 0,
            regime: 'new',
            oldExtra80C: 0,
            oldHra: 0,
            old80D: 0,
            oldHomeLoan: 0,
            oldOtherDed: 0
        }, rawInput || {});

        const headlineCTC = Math.round(clamp(inp.ctc, 1, 200) * 100000);
        const joiningBonus = Math.round(clamp(inp.joiningBonus, 0, 5000000));
        const regularCTC = inp.joiningBonusInCTC ? Math.max(0, headlineCTC - joiningBonus) : headlineCTC;
        const totalYear1CTC = inp.joiningBonusInCTC ? headlineCTC : headlineCTC + joiningBonus;

        const fixedPct = clamp(inp.fixedPct, 40, 100);
        const annualFixedCTC = Math.round(regularCTC * (fixedPct / 100));
        const annualVariable = Math.max(0, regularCTC - annualFixedCTC);

        const basicPct = clamp(inp.basicPct, 25, 75);
        const annualBasic = Math.round(annualFixedCTC * (basicPct / 100));

        // Employer & Employee PF (FACTS.md P-01, P-02)
        let employerPF = 0;
        if (inp.pfMode === 'basic12') employerPF = Math.round(annualBasic * 0.12);
        else if (inp.pfMode === 'cap25k') employerPF = Math.min(Math.round(annualBasic * 0.12), 36000);
        else if (inp.pfMode === 'cap15k') employerPF = Math.min(Math.round(annualBasic * 0.12), 21600);
        const employeePF = employerPF;

        // Gratuity (FACTS.md P-04: 15/26 of monthly basic = 15/312 of annual basic ≈ 4.8077%)
        const gratuity = inp.gratuityInCTC ? Math.round(annualBasic * 15 / 312) : 0;
        const insurance = Math.round(clamp(inp.insurance, 0, 500000));
        const employerNPS = Math.round(annualBasic * clamp(inp.employerNpsPct, 0, 14) / 100);

        const nonCashAndRetirals = employerPF + gratuity + insurance + employerNPS;
        const fixedCashGross = Math.max(0, annualFixedCTC - nonCashAndRetirals);
        const monthlyFixedGross = fixedCashGross / 12;

        // Sec 17(1)(h): Employer PF + NPS above ₹7,50,000 is taxable perquisite
        const excessRetiralPerq = Math.max(0, (employerPF + employerNPS) - 750000);

        const ptInfo = computeAnnualPT(inp.state, monthlyFixedGross, inp.customMonthlyPT);
        const annualPT = ptInfo.annual;

        const annualGrossCash = fixedCashGross + annualVariable + joiningBonus;

        // Helper to compute regime tax on any salary base (fixed-only vs total-year)
        function evalNew(grossCash) {
            const salaryWithNps = grossCash + employerNPS + excessRetiralPerq;
            const stdDed = Math.min(75000, salaryWithNps);
            const npsDed = Math.min(employerNPS, Math.round(annualBasic * 0.14));
            const ti = Math.max(0, salaryWithNps - stdDed - npsDed);
            return Object.assign({ stdDed, npsDed, ptDed: 0, totalDeductions: stdDed + npsDed }, computeNewRegimeTax(ti));
        }

        function evalOld(grossCash) {
            const salaryWithNps = grossCash + employerNPS + excessRetiralPerq;
            const stdDed = Math.min(50000, salaryWithNps);
            const ptDed = annualPT;
            const npsDed = Math.min(employerNPS, Math.round(annualBasic * 0.10));
            const sec80C = Math.min(150000, employeePF + Math.round(clamp(inp.oldExtra80C, 0, 150000)));
            const hra = Math.round(clamp(inp.oldHra, 0, annualFixedCTC));
            const sec80D = Math.round(clamp(inp.old80D, 0, 100000));
            const homeLoan = Math.round(clamp(inp.oldHomeLoan, 0, 200000));
            const other = Math.round(clamp(inp.oldOtherDed, 0, 500000));
            const totalDeductions = stdDed + ptDed + npsDed + sec80C + hra + sec80D + homeLoan + other;
            const ti = Math.max(0, salaryWithNps - totalDeductions);
            return Object.assign({ stdDed, ptDed, npsDed, sec80C, hra, sec80D, homeLoan, other, totalDeductions }, computeOldRegimeTax(ti));
        }

        const newTotal = evalNew(annualGrossCash);
        const newFixed = evalNew(fixedCashGross);
        const oldTotal = evalOld(annualGrossCash);
        const oldFixed = evalOld(fixedCashGross);

        const activeRegime = inp.regime === 'old' ? 'old' : 'new';
        const activeTotal = activeRegime === 'old' ? oldTotal : newTotal;
        const activeFixed = activeRegime === 'old' ? oldFixed : newFixed;

        const annualFixedInHand = Math.max(0, fixedCashGross - employeePF - annualPT - activeFixed.totalTax);
        const monthlyFixedInHand = Math.round(annualFixedInHand / 12);

        const bonusAndVarGross = annualVariable + joiningBonus;
        const taxOnBonusAndVar = Math.max(0, activeTotal.totalTax - activeFixed.totalTax);
        const bonusAndVarNet = Math.max(0, bonusAndVarGross - taxOnBonusAndVar);

        const annualTotalInHand = Math.max(0, annualGrossCash - employeePF - annualPT - activeTotal.totalTax);
        const avgMonthlyTotalInHand = Math.round(annualTotalInHand / 12);

        const effectiveTaxRate = annualGrossCash > 0 ? (activeTotal.totalTax / annualGrossCash) * 100 : 0;
        const inHandPctOfCTC = totalYear1CTC > 0 ? (annualTotalInHand / totalYear1CTC) * 100 : 0;
        const totalEpfCorpus = employerPF + employeePF;

        // Regime comparison
        const taxDiff = oldTotal.totalTax - newTotal.totalTax; // >0 means New saves more
        let betterRegime = 'tie';
        if (taxDiff > 0) betterRegime = 'new';
        else if (taxDiff < 0) betterRegime = 'old';

        return {
            input: inp,
            headlineCTC,
            regularCTC,
            totalYear1CTC,
            annualFixedCTC,
            annualVariable,
            joiningBonus,
            annualBasic,
            employerPF,
            employeePF,
            totalEpfCorpus,
            gratuity,
            insurance,
            employerNPS,
            fixedCashGross,
            monthlyFixedGross: Math.round(monthlyFixedGross),
            annualGrossCash,
            annualPT,
            ptLabel: ptInfo.label,
            newRegime: { total: newTotal, fixed: newFixed },
            oldRegime: { total: oldTotal, fixed: oldFixed },
            activeRegime,
            activeTax: activeTotal,
            activeFixedTax: activeFixed,
            taxOnBonusAndVar,
            bonusAndVarGross,
            bonusAndVarNet,
            annualFixedInHand,
            monthlyFixedInHand,
            annualTotalInHand,
            avgMonthlyTotalInHand,
            effectiveTaxRate,
            inHandPctOfCTC,
            betterRegime,
            taxSavings: Math.abs(taxDiff)
        };
    }

    // ---------------- Browser UI ----------------

    let state = null;

    function defaultInput() {
        return {
            ctc: 12.0,
            fixedPct: 90,
            basicPct: 50,
            pfMode: 'cap25k',
            gratuityInCTC: true,
            insurance: 0,
            employerNpsPct: 0,
            joiningBonus: 0,
            joiningBonusInCTC: false,
            clawbackMonths: 12,
            state: 'maharashtra',
            customMonthlyPT: 0,
            regime: 'new',
            oldExtra80C: 0,
            oldHra: 0,
            old80D: 0,
            oldHomeLoan: 0,
            oldOtherDed: 0,
            hraRentMonthly: 0,
            hraMetro: true
        };
    }

    function openStore() {
        const defaults = { input: defaultInput(), presetId: '' };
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

    function buildWatchouts(res) {
        const inp = res.input;
        const items = [];

        if (res.employerPF > 0) {
            items.push({
                alert: false,
                title: 'The PF double-cut (' + inr(res.totalEpfCorpus / 12) + '/mo locked in EPF)',
                body: 'Employer PF (' + inr(res.employerPF / 12) + '/mo) leaves CTC before Gross, and Employee PF (' + inr(res.employeePF / 12) + '/mo) leaves Gross before bank credit — so monthly bank cash drops by ' + inr(res.totalEpfCorpus / 12) + '/mo. Both halves are still your money compounding in EPF.'
            });
        }
        if (res.gratuity > 0) {
            items.push({
                alert: false,
                title: 'Gratuity in CTC (' + inr(res.gratuity) + '/yr) vests only after 5 years',
                body: 'Gratuity (4.81% of Basic) only pays out after 5 years of continuous service (or 1 year on a fixed-term contract). Treat it as deferred, not monthly spending money.'
            });
        }
        if (res.annualVariable > 0) {
            items.push({
                alert: false,
                title: 'Variable pay (' + inr(res.annualVariable) + '/yr gross · ' + inr(res.bonusAndVarNet - (res.joiningBonus > 0 ? Math.max(0, res.joiningBonus - Math.round(res.joiningBonus * (res.taxOnBonusAndVar / Math.max(1, res.bonusAndVarGross)))) : 0)) + ' est. net)',
                body: 'Variable pay arrives once a year (usually April–June), pro-rated to your joining month and linked to rating & company results. Budget rent and EMIs strictly from Fixed In-Hand (' + inr(res.monthlyFixedInHand) + '/mo).'
            });
        }
        if (res.joiningBonus > 0) {
            const claw = Number(inp.clawbackMonths) || 0;
            items.push({
                alert: claw > 0,
                title: 'Joining bonus (' + inr(res.joiningBonus) + ')' + (claw > 0 ? ' — ' + claw + '-month clawback alert' : ''),
                body: claw > 0
                    ? 'You receive the joining bonus net of TDS, but if you leave before ' + claw + ' months, most employers recover the full gross ' + inr(res.joiningBonus) + '. ' + (inp.joiningBonusInCTC ? 'Also note: because it sits inside Year-1 CTC, Year-2 CTC drops unless your increment covers it.' : 'Good: this sits over and above your ongoing annual CTC.')
                    : 'Confirm the payout month (usually Month 1 or Month 3 payroll) and whether any recovery clause sits in the appointment letter.'
            });
        }
        if (res.activeRegime === 'new' && res.activeTax.marginalRelief > 0) {
            items.push({
                alert: false,
                title: 'Section 156 marginal relief saved you ' + inr(res.activeTax.marginalRelief),
                body: 'Because your taxable income (' + inr(res.activeTax.taxableIncome) + ') sits just above ₹12,00,000, tax before cess is capped at the amount over ₹12,00,000 instead of jumping to full slab tax.'
            });
        }
        return items;
    }

    function render() {
        const app = root.document.getElementById('ctc-app');
        if (!app || !state) return;
        const inp = state.input;
        const res = calculate(inp);
        const presets = state.catalog.presets || [];
        const states = state.catalog.states || [];
        const quickCTCs = state.catalog.quickCtcLakhs || [9, 11, 12, 14, 16, 20, 25];
        const activeStateObj = states.find(s => s.id === inp.state) || states[0] || { id: 'maharashtra', mode: 'slab', hint: '' };

        // Waterfall bar percentages (share of totalYear1CTC)
        const denom = Math.max(1, res.totalYear1CTC);
        const pctCash = (res.annualFixedInHand / denom) * 100;
        const pctVar = (res.bonusAndVarNet / denom) * 100;
        const pctPf = (res.totalEpfCorpus / denom) * 100;
        const pctTax = ((res.activeTax.totalTax + res.annualPT) / denom) * 100;
        const pctNonCash = Math.max(0, 100 - pctCash - pctVar - pctPf - pctTax);

        const presetsHtml = '<div class="ctc-presets-wrap">' +
            '<p class="ctc-presets-label">10 Typical CA Fresher Offer Structures (1 tap)</p>' +
            '<div class="ctc-presets">' +
            presets.map(p => '<button type="button" class="ctc-preset-btn' + (state.presetId === p.id ? ' is-on' : '') + '" data-preset="' + esc(p.id) + '">' + esc(p.label) + '</button>').join('') +
            '</div></div>';

        const activePreset = presets.find(p => p.id === state.presetId);

        // Input column
        const inputCol = '<section class="ap-card ctc-panel" aria-label="CTC inputs">' +
            '<h2 class="ctc-sec-h">1. Your offer numbers</h2>' +
            '<div class="ctc-field">' +
            '<div class="ctc-field-head"><label for="ctc-val">Annual CTC (₹ lakh)</label><span class="ctc-val-pill">₹' + Number(inp.ctc).toFixed(1).replace(/\.0$/, '') + 'L (' + inr(res.headlineCTC) + ')</span></div>' +
            '<input id="ctc-val" class="ctc-input" type="number" step="0.25" min="3" max="100" data-bind="ctc" value="' + esc(inp.ctc) + '">' +
            '<input class="ctc-range" type="range" min="5" max="35" step="0.5" data-bind="ctc" aria-label="Annual CTC slider" value="' + Math.min(35, Math.max(5, Number(inp.ctc) || 12)) + '">' +
            '<div class="ctc-chips">' + quickCTCs.map(v => '<button type="button" class="ctc-chip' + (Number(inp.ctc) === v ? ' is-on' : '') + '" data-quick-ctc="' + v + '">₹' + v + 'L</button>').join('') + '</div>' +
            '</div>' +

            '<div class="ctc-field">' +
            '<div class="ctc-field-head"><label for="ctc-fixed">Fixed vs Variable split</label><span class="ctc-val-pill">' + inp.fixedPct + '% Fixed · ' + (100 - inp.fixedPct) + '% Variable</span></div>' +
            '<input id="ctc-fixed" class="ctc-range" type="range" min="60" max="100" step="1" data-bind="fixedPct" value="' + inp.fixedPct + '">' +
            '<p class="ctc-hint">Fixed CTC: ' + inr(res.annualFixedCTC) + ' · Variable: ' + inr(res.annualVariable) + '</p>' +
            '</div>' +

            '<div class="ctc-field">' +
            '<div class="ctc-field-head"><label>Basic % of Fixed CTC</label><span class="ctc-val-pill">' + inp.basicPct + '% (' + inr(res.annualBasic / 12) + '/mo)</span></div>' +
            '<div class="ctc-chips">' +
            [40, 45, 50].map(p => '<button type="button" class="ctc-chip' + (Number(inp.basicPct) === p ? ' is-on' : '') + '" data-set-field="basicPct" data-val="' + p + '">' + p + '% Basic' + (p === 50 ? ' (Labour Code norm)' : '') + '</button>').join('') +
            '</div></div>' +

            '<div class="ctc-field">' +
            '<label for="ctc-pf">Employer &amp; Employee PF (12% each)</label>' +
            '<select id="ctc-pf" class="ctc-select" data-bind="pfMode">' +
            '<option value="cap25k"' + (inp.pfMode === 'cap25k' ? ' selected' : '') + '>Statutory cap — ₹3,000/mo each (12% of ₹25,000 ceiling)</option>' +
            '<option value="cap15k"' + (inp.pfMode === 'cap15k' ? ' selected' : '') + '>Legacy cap — ₹1,800/mo each (12% of ₹15,000)</option>' +
            '<option value="basic12"' + (inp.pfMode === 'basic12' ? ' selected' : '') + '>Full Basic — 12% of Basic (' + inr(Math.round(res.annualBasic * 0.12 / 12)) + '/mo each)</option>' +
            '<option value="none"' + (inp.pfMode === 'none' ? ' selected' : '') + '>No PF (₹0 — small firm / retainer)</option>' +
            '</select>' +
            '</div>' +

            '<label class="ctc-toggle-row"><span>Gratuity included inside CTC<small>4.81% of Basic (' + inr(Math.round(res.annualBasic * 15 / 312)) + '/yr) — vests after 5 yrs</small></span>' +
            '<input type="checkbox" data-bind-bool="gratuityInCTC"' + (inp.gratuityInCTC ? ' checked' : '') + '></label>' +

            '<div class="ctc-field">' +
            '<label for="ctc-state">State of Posting (Professional Tax)</label>' +
            '<select id="ctc-state" class="ctc-select" data-bind="state">' +
            states.map(s => '<option value="' + esc(s.id) + '"' + (s.id === inp.state ? ' selected' : '') + '>' + esc(s.label) + '</option>').join('') +
            '</select>' +
            '<p class="ctc-hint">' + esc(activeStateObj.hint) + '</p>' +
            (activeStateObj.mode === 'custom'
                ? '<div class="ctc-field" style="margin-top:4px"><label for="ctc-custom-pt">Monthly PT shown on your annexure (₹, optional)</label><input id="ctc-custom-pt" class="ctc-input" type="number" min="0" max="208" step="10" data-bind="customMonthlyPT" value="' + esc(inp.customMonthlyPT || 0) + '"></div>'
                : '') +
            '</div>' +

            '<details class="ctc-acc"' + ((inp.joiningBonus > 0 || inp.insurance > 0 || inp.employerNpsPct > 0) ? ' open' : '') + '>' +
            '<summary>Joining Bonus, Insurance &amp; Employer NPS</summary>' +
            '<div class="ctc-acc-body">' +
            '<div class="ctc-grid-2">' +
            '<div class="ctc-field"><label for="ctc-jb">Joining Bonus (₹)</label><input id="ctc-jb" class="ctc-input" type="number" min="0" step="10000" data-bind="joiningBonus" value="' + esc(inp.joiningBonus) + '"></div>' +
            '<div class="ctc-field"><label for="ctc-claw">Clawback Period</label><select id="ctc-claw" class="ctc-select" data-bind="clawbackMonths">' +
            '<option value="0"' + (Number(inp.clawbackMonths) === 0 ? ' selected' : '') + '>No clawback</option>' +
            '<option value="12"' + (Number(inp.clawbackMonths) === 12 ? ' selected' : '') + '>12 months</option>' +
            '<option value="24"' + (Number(inp.clawbackMonths) === 24 ? ' selected' : '') + '>24 months</option>' +
            '</select></div></div>' +
            '<label class="ctc-toggle-row"><span>Joining bonus is bundled inside CTC<small>Off = paid over and above Annual CTC</small></span>' +
            '<input type="checkbox" data-bind-bool="joiningBonusInCTC"' + (inp.joiningBonusInCTC ? ' checked' : '') + '></label>' +
            '<div class="ctc-grid-2">' +
            '<div class="ctc-field"><label for="ctc-ins">Insurance / Non-cash in CTC (₹/yr)</label><input id="ctc-ins" class="ctc-input" type="number" min="0" step="1000" data-bind="insurance" value="' + esc(inp.insurance) + '"></div>' +
            '<div class="ctc-field"><label for="ctc-nps">Employer NPS u/s 124(2) (% Basic)</label><input id="ctc-nps" class="ctc-input" type="number" min="0" max="14" step="1" data-bind="employerNpsPct" value="' + esc(inp.employerNpsPct) + '"></div>' +
            '</div></div></details>' +

            '<details class="ctc-acc"' + (inp.regime === 'old' ? ' open' : '') + '>' +
            '<summary>Old Regime Deductions (80C, HRA, 80D, Home Loan)</summary>' +
            '<div class="ctc-acc-body">' +
            '<p class="ctc-hint">Employee PF (' + inr(res.employeePF) + ') is counted inside Section 123 (80C) automatically. Remaining 80C room: ' + inr(Math.max(0, 150000 - res.employeePF)) + '.</p>' +
            '<div class="ctc-grid-2">' +
            '<div class="ctc-field"><label for="ctc-80c">Extra 80C / Sec 123 (₹/yr)</label><input id="ctc-80c" class="ctc-input" type="number" min="0" max="150000" step="5000" data-bind="oldExtra80C" value="' + esc(inp.oldExtra80C) + '"></div>' +
            '<div class="ctc-field"><label for="ctc-80d">Health Ins. 80D / Sec 126 (₹/yr)</label><input id="ctc-80d" class="ctc-input" type="number" min="0" max="100000" step="5000" data-bind="old80D" value="' + esc(inp.old80D) + '"></div>' +
            '</div>' +
            '<div class="ctc-grid-2">' +
            '<div class="ctc-field"><label for="ctc-rent">Monthly Rent Paid (for HRA)</label><input id="ctc-rent" class="ctc-input" type="number" min="0" step="1000" data-bind="hraRentMonthly" value="' + esc(inp.hraRentMonthly || 0) + '"></div>' +
            '<div class="ctc-field"><label for="ctc-hra">HRA Exempt (₹/yr)</label><input id="ctc-hra" class="ctc-input" type="number" min="0" step="5000" data-bind="oldHra" value="' + esc(inp.oldHra) + '"></div>' +
            '</div>' +
            '<label class="ctc-toggle-row"><span>Metro city for HRA (Mumbai / Delhi / Chennai / Kolkata = 50%)<small>Untick for 40% (Bengaluru, Pune, Hyderabad, etc.)</small></span>' +
            '<input type="checkbox" data-bind-bool="hraMetro"' + (inp.hraMetro ? ' checked' : '') + '></label>' +
            '<div class="ctc-grid-2">' +
            '<div class="ctc-field"><label for="ctc-hl">Home Loan Int. Sec 22 / 24(b) (₹)</label><input id="ctc-hl" class="ctc-input" type="number" min="0" max="200000" step="10000" data-bind="oldHomeLoan" value="' + esc(inp.oldHomeLoan) + '"></div>' +
            '<div class="ctc-field"><label for="ctc-oth">Other Old Exemptions (LTA/NPS)</label><input id="ctc-oth" class="ctc-input" type="number" min="0" step="5000" data-bind="oldOtherDed" value="' + esc(inp.oldOtherDed) + '"></div>' +
            '</div></div></details>' +
            '</section>';

        // Regime Winner Banner
        let winBadge = 'Both regimes = ₹0 tax';
        if (res.betterRegime === 'new') winBadge = 'New Regime saves ' + inr(res.taxSavings) + '/yr';
        else if (res.betterRegime === 'old') winBadge = 'Old Regime saves ' + inr(res.taxSavings) + '/yr';
        else if (res.newRegime.total.totalTax > 0) winBadge = 'Both regimes cost the same tax';

        // Slab table for active regime
        const slabRows = res.activeTax.rows.map(r =>
            '<tr><td>' + esc(r.label) + '</td><td class="num">' + r.ratePct + '%</td><td class="num">' + inr(r.tax) + '</td></tr>'
        ).join('');

        const watchouts = buildWatchouts(res);

        // Results column
        const resultsCol = '<div class="ctc-results" id="ctc-results">' +
            '<section class="ap-card ctc-hero-card">' +
            '<div class="ctc-hero-top">' +
            '<span class="ctc-est-pill">Estimate · Tax Year 2026-27 · Income-tax Act, 2025</span>' +
            '<div class="ctc-regime-switch" role="group" aria-label="Choose tax regime">' +
            '<button type="button" class="' + (res.activeRegime === 'new' ? 'is-on' : '') + '" data-set-field="regime" data-val="new">New Regime</button>' +
            '<button type="button" class="' + (res.activeRegime === 'old' ? 'is-on' : '') + '" data-set-field="regime" data-val="old">Old Regime</button>' +
            '</div></div>' +
            '<p style="margin:0;font-size:13px;color:#94a3b8;font-weight:600">Monthly In-Hand Salary (Fixed regular month)</p>' +
            '<p class="ctc-hero-figure">' + inr(res.monthlyFixedInHand) + ' <span style="font-size:18px;font-weight:500;color:#cbd5e1">/ mo</span></p>' +
            '<p class="ctc-hero-sub">' +
            (res.bonusAndVarGross > 0
                ? 'Plus est. ' + inr(res.bonusAndVarNet) + ' net from variable / joining bonus paid separately · Avg ' + inr(res.avgMonthlyTotalInHand) + '/mo over the year'
                : '100% of your cash salary arrives evenly every month') +
            '</p>' +
            '<div class="ctc-hero-kpis">' +
            '<div class="ctc-kpi"><span>Annual In-Hand</span><b>' + inr(res.annualTotalInHand) + '</b></div>' +
            '<div class="ctc-kpi"><span>Effective Tax Rate</span><b>' + res.effectiveTaxRate.toFixed(1) + '%</b></div>' +
            '<div class="ctc-kpi"><span>In-Hand % of CTC</span><b>' + res.inHandPctOfCTC.toFixed(1) + '%</b></div>' +
            '<div class="ctc-kpi"><span>Annual EPF Wealth</span><b>' + inr(res.totalEpfCorpus) + '</b></div>' +
            '</div></section>' +

            '<section class="ap-card ctc-compare-card">' +
            '<div class="ctc-compare-head">' +
            '<h2 class="ctc-sec-h" style="margin:0">New vs Old Regime (Tax Year 2026-27)</h2>' +
            '<span class="ctc-compare-badge">' + esc(winBadge) + '</span>' +
            '</div>' +
            '<div class="ctc-compare-cols">' +
            '<div class="ctc-reg-box' + (res.betterRegime === 'new' || res.betterRegime === 'tie' ? ' is-win' : '') + '">' +
            '<small>New Regime (Sec 202(1), Default)</small>' +
            '<strong>Tax: ' + inr(res.newRegime.total.totalTax) + '/yr</strong>' +
            '<span>Monthly Fixed In-Hand: ' + inr(Math.round(Math.max(0, res.fixedCashGross - res.employeePF - res.annualPT - res.newRegime.fixed.totalTax) / 12)) + '</span>' +
            '<span>Std Ded ₹75,000 · Sec 156 rebate ≤ ₹12L</span></div>' +
            '<div class="ctc-reg-box' + (res.betterRegime === 'old' ? ' is-win' : '') + '">' +
            '<small>Old Regime (Sec 202(4) Option)</small>' +
            '<strong>Tax: ' + inr(res.oldRegime.total.totalTax) + '/yr</strong>' +
            '<span>Monthly Fixed In-Hand: ' + inr(Math.round(Math.max(0, res.fixedCashGross - res.employeePF - res.annualPT - res.oldRegime.fixed.totalTax) / 12)) + '</span>' +
            '<span>Deductions used: ' + inr(res.oldRegime.total.totalDeductions) + '</span></div>' +
            '</div></section>' +

            '<section class="ap-card">' +
            '<h2 class="ctc-sec-h">Where every rupee of your CTC goes</h2>' +
            '<div class="ctc-bar-track" aria-hidden="true">' +
            '<span class="ctc-seg-cash" style="width:' + pctCash.toFixed(1) + '%"></span>' +
            '<span class="ctc-seg-var" style="width:' + pctVar.toFixed(1) + '%"></span>' +
            '<span class="ctc-seg-pf" style="width:' + pctPf.toFixed(1) + '%"></span>' +
            '<span class="ctc-seg-tax" style="width:' + pctTax.toFixed(1) + '%"></span>' +
            '<span class="ctc-seg-noncash" style="width:' + pctNonCash.toFixed(1) + '%"></span>' +
            '</div>' +
            '<div class="ctc-legend">' +
            '<span><i class="ctc-dot ctc-seg-cash"></i>Fixed In-Hand (' + pctCash.toFixed(0) + '%)</span>' +
            (res.bonusAndVarNet > 0 ? '<span><i class="ctc-dot ctc-seg-var"></i>Variable/Bonus Net (' + pctVar.toFixed(0) + '%)</span>' : '') +
            (res.totalEpfCorpus > 0 ? '<span><i class="ctc-dot ctc-seg-pf"></i>EPF Both Halves (' + pctPf.toFixed(0) + '%)</span>' : '') +
            '<span><i class="ctc-dot ctc-seg-tax"></i>Income Tax + PT (' + pctTax.toFixed(0) + '%)</span>' +
            (pctNonCash >= 0.5 ? '<span><i class="ctc-dot ctc-seg-noncash"></i>Gratuity / Ins / NPS (' + pctNonCash.toFixed(0) + '%)</span>' : '') +
            '</div>' +

            '<div class="ctc-table-wrap" style="margin-top:12px"><table class="ctc-table">' +
            '<thead><tr><th>CTC Waterfall Line</th><th class="num">Monthly</th><th class="num">Annual</th></tr></thead><tbody>' +
            '<tr class="is-sub"><th>Total Year-1 Package (CTC' + (!inp.joiningBonusInCTC && res.joiningBonus > 0 ? ' + Bonus' : '') + ')</th><td class="num">' + inr(res.totalYear1CTC / 12) + '</td><td class="num">' + inr(res.totalYear1CTC) + '</td></tr>' +
            (res.employerPF > 0 ? '<tr class="is-neg"><th>− Employer PF (12%)<span class="ctc-row-note">Goes straight to your EPF account</span></th><td class="num">−' + inr(res.employerPF / 12) + '</td><td class="num">−' + inr(res.employerPF) + '</td></tr>' : '') +
            (res.gratuity > 0 ? '<tr class="is-neg"><th>− Gratuity provision (4.81% Basic)<span class="ctc-row-note">Payable after 5 years continuous service</span></th><td class="num">−' + inr(res.gratuity / 12) + '</td><td class="num">−' + inr(res.gratuity) + '</td></tr>' : '') +
            (res.insurance > 0 ? '<tr class="is-neg"><th>− Group Insurance / Non-cash in CTC</th><td class="num">−' + inr(res.insurance / 12) + '</td><td class="num">−' + inr(res.insurance) + '</td></tr>' : '') +
            (res.employerNPS > 0 ? '<tr class="is-neg"><th>− Employer NPS (Sec 124(2))<span class="ctc-row-note">Invested in Tier-I NPS, tax-exempt up to limit</span></th><td class="num">−' + inr(res.employerNPS / 12) + '</td><td class="num">−' + inr(res.employerNPS) + '</td></tr>' : '') +
            '<tr class="is-sub"><th>= Fixed Gross Salary<span class="ctc-row-note">Basic (' + inr(res.annualBasic / 12) + '/mo) + HRA + Special Allowance</span></th><td class="num">' + inr(res.monthlyFixedGross) + '</td><td class="num">' + inr(res.fixedCashGross) + '</td></tr>' +
            (res.employeePF > 0 ? '<tr class="is-neg"><th>− Employee PF (12%)<span class="ctc-row-note">Matches Employer PF on payslip</span></th><td class="num">−' + inr(res.employeePF / 12) + '</td><td class="num">−' + inr(res.employeePF) + '</td></tr>' : '') +
            '<tr class="is-neg"><th>− Professional Tax<span class="ctc-row-note">' + esc(res.ptLabel) + '</span></th><td class="num">−' + inr(res.annualPT / 12) + '</td><td class="num">−' + inr(res.annualPT) + '</td></tr>' +
            '<tr class="is-neg"><th>− Income Tax + 4% Cess (on Fixed)<span class="ctc-row-note">' + (res.activeRegime === 'new' ? 'New Regime Sec 202(1)' : 'Old Regime Sec 202(4)') + '</span></th><td class="num">−' + inr(res.activeFixedTax.totalTax / 12) + '</td><td class="num">−' + inr(res.activeFixedTax.totalTax) + '</td></tr>' +
            '<tr class="is-total"><th>= Regular Monthly Fixed In-Hand</th><td class="num">' + inr(res.monthlyFixedInHand) + '</td><td class="num">' + inr(res.annualFixedInHand) + '</td></tr>' +
            (res.bonusAndVarGross > 0
                ? '<tr><th>+ Variable Pay &amp; Joining Bonus (Gross)<span class="ctc-row-note">Variable ' + inr(res.annualVariable) + (res.joiningBonus > 0 ? ' + Joining ' + inr(res.joiningBonus) : '') + '</span></th><td class="num">—</td><td class="num">' + inr(res.bonusAndVarGross) + '</td></tr>' +
                  '<tr class="is-neg"><th>− Tax + 4% Cess on Variable &amp; Bonus</th><td class="num">—</td><td class="num">−' + inr(res.taxOnBonusAndVar) + '</td></tr>' +
                  '<tr class="is-total"><th>= Total Annual In-Hand (Fixed + Variable + Bonus)</th><td class="num">' + inr(res.avgMonthlyTotalInHand) + ' avg</td><td class="num">' + inr(res.annualTotalInHand) + '</td></tr>'
                : '') +
            (res.totalEpfCorpus > 0
                ? '<tr class="is-wealth"><th>+ Total EPF Built (Employer + Employee)</th><td class="num">' + inr(res.totalEpfCorpus / 12) + '</td><td class="num">' + inr(res.totalEpfCorpus) + '</td></tr>'
                : '') +
            '</tbody></table></div>' +

            '<details class="ctc-acc" style="margin-top:12px"><summary>See exact Tax Year 2026-27 slab computation (' + inr(res.activeTax.totalTax) + ' total tax)</summary>' +
            '<div class="ctc-acc-body">' +
            '<p class="ctc-hint">Annual Cash Gross: ' + inr(res.annualGrossCash) + ' − Deductions: ' + inr(res.activeTax.totalDeductions) + ' = Taxable Income: <b>' + inr(res.activeTax.taxableIncome) + '</b></p>' +
            '<table class="ctc-table"><thead><tr><th>Slab</th><th class="num">Rate</th><th class="num">Tax</th></tr></thead><tbody>' +
            slabRows +
            (res.activeTax.rebate > 0 ? '<tr class="is-sub"><th>Less: Sec 156 (87A) Rebate</th><td class="num">—</td><td class="num">−' + inr(res.activeTax.rebate) + '</td></tr>' : '') +
            (res.activeTax.marginalRelief > 0 ? '<tr class="is-sub"><th>Less: Sec 156 Marginal Relief</th><td class="num">—</td><td class="num">−' + inr(res.activeTax.marginalRelief) + '</td></tr>' : '') +
            (res.activeTax.surcharge > 0 ? '<tr><th>Add: Surcharge</th><td class="num">—</td><td class="num">' + inr(res.activeTax.surcharge) + '</td></tr>' : '') +
            '<tr><th>Add: Health &amp; Education Cess (4%)</th><td class="num">4%</td><td class="num">' + inr(res.activeTax.cess) + '</td></tr>' +
            '<tr class="is-total"><th>Total Annual Income Tax</th><td class="num">—</td><td class="num">' + inr(res.activeTax.totalTax) + '</td></tr>' +
            '</tbody></table></div></details>' +
            '</section>' +

            '<section class="ap-card">' +
            '<h2 class="ctc-sec-h">Padam’s Offer Watchouts</h2>' +
            (activePreset && activePreset.note ? '<div class="ap-sticky" style="margin-bottom:8px"><strong>Preset note:</strong> ' + esc(activePreset.note) + '</div>' : '') +
            '<ul class="ctc-watchouts">' +
            watchouts.map(w => '<li class="ctc-watchout' + (w.alert ? ' is-alert' : '') + '"><b>' + esc(w.title) + '</b>' + esc(w.body) + '</li>').join('') +
            '</ul>' +
            '<h3 style="margin:14px 0 4px;font-size:14px;color:var(--ap-navy)">How to read any fresher salary number (5 rules)</h3>' +
            '<ol class="ctc-rules-list">' +
            '<li>Always ask HR for the <b>Fixed vs Variable split</b> before celebrating a headline CTC.</li>' +
            '<li>Check whether PF is on <b>12% of Full Basic</b> or capped at the statutory ceiling (₹25,000 wage ceiling from Sep 2026 = ₹3,000/mo; some older templates still show ₹1,800/mo).</li>' +
            '<li>Under the Income-tax Act, 2025 (New Regime), gross salary up to <b>₹12,75,000</b> pays ₹0 income tax after the ₹75,000 standard deduction and Section 156 rebate.</li>' +
            '<li>Strip out Gratuity and Insurance from monthly mental math — neither lands in your bank account this year.</li>' +
            '<li>Compare two offers on <b>post-rent monthly savings</b>, not headline CTC — ₹14L in Mumbai can save less cash than ₹11.5L in Hyderabad.</li>' +
            '</ol>' +
            '<div class="ctc-cta-row">' +
            '<a class="ap-btn" href="' + OFFER_COMPARER_URL + '?ctc=' + encodeURIComponent(inp.ctc) + '&fixed=' + encodeURIComponent(inp.fixedPct) + '&pf=' + encodeURIComponent(inp.pfMode) + '">Compare this with another offer →</a>' +
            '<button type="button" class="ap-btn is-secondary" data-action="reset">Reset defaults</button>' +
            '<button type="button" class="ap-btn is-secondary" data-action="print">Print breakdown</button>' +
            '</div></section>' +
            '</div>';

        app.innerHTML =
            '<div class="ctc-mobile-bar">' +
            '<div><span>Monthly Fixed In-Hand (' + (res.activeRegime === 'new' ? 'New' : 'Old') + ')</span><b>' + inr(res.monthlyFixedInHand) + ' / mo</b></div>' +
            '<a href="#ctc-results">Full breakdown ↓</a></div>' +
            '<section class="ap-hero">' +
            '<p class="ctc-day">Day 8 · Offer and Joining</p>' +
            '<h1 class="ap-title">CTC to <span class="ap-mark">In-hand Calculator</span></h1>' +
            '<p class="ap-lede">Type any fresher CTC and see what hits your bank account every month under the Income-tax Act, 2025 (Tax Year 2026-27).</p>' +
            '</section>' +
            presetsHtml +
            '<div class="ctc-layout">' + inputCol + resultsCol + '</div>';
    }

    function persist() {
        if (!state || !state.store) return;
        state.store.update({ input: state.input, presetId: state.presetId });
    }

    function syncHraIfRentChanged() {
        const inp = state.input;
        const calc = calculate(inp);
        if (Number(inp.hraRentMonthly) > 0) {
            inp.oldHra = computeHraExemption(calc.annualBasic, Number(inp.hraRentMonthly) * 12, Boolean(inp.hraMetro), 50);
        }
    }

    function onInput(ev) {
        if (!state) return;
        const t = ev.target;
        if (!t || !t.getAttribute) return;
        const field = t.getAttribute('data-bind');
        if (!field) return;
        if (field === 'pfMode' || field === 'state') {
            state.input[field] = t.value;
        } else {
            state.input[field] = Number(t.value) || 0;
        }
        state.presetId = '';
        if (field === 'hraRentMonthly' || field === 'ctc' || field === 'fixedPct' || field === 'basicPct') {
            if (Number(state.input.hraRentMonthly) > 0) syncHraIfRentChanged();
        }
        persist();
        const activeId = t.id;
        const selStart = t.selectionStart;
        render();
        if (activeId && t.type !== 'range' && t.tagName !== 'SELECT') {
            const again = root.document.getElementById(activeId);
            if (again) {
                again.focus();
                if (typeof selStart === 'number' && again.setSelectionRange && again.type === 'text') {
                    again.setSelectionRange(selStart, selStart);
                }
            }
        }
    }

    function onChange(ev) {
        if (!state) return;
        const t = ev.target;
        if (!t || !t.getAttribute) return;
        const boolField = t.getAttribute('data-bind-bool');
        if (boolField) {
            state.input[boolField] = Boolean(t.checked);
            if (boolField === 'hraMetro' && Number(state.input.hraRentMonthly) > 0) syncHraIfRentChanged();
            state.presetId = '';
            persist();
            render();
            return;
        }
        if (t.tagName === 'SELECT' && t.hasAttribute('data-bind')) {
            onInput(ev);
        }
    }

    function onClick(ev) {
        if (!state) return;
        const el = ev.target.closest ? ev.target.closest('[data-preset],[data-quick-ctc],[data-set-field],[data-action]') : null;
        if (!el) return;

        if (el.hasAttribute('data-preset')) {
            const pid = el.getAttribute('data-preset');
            const found = (state.catalog.presets || []).find(p => p.id === pid);
            if (found) {
                state.presetId = pid;
                state.input = Object.assign(defaultInput(), {
                    ctc: found.ctc,
                    fixedPct: found.fixedPct,
                    basicPct: found.basicPct,
                    pfMode: found.pfMode,
                    gratuityInCTC: Boolean(found.gratuityInCTC),
                    insurance: found.insurance || 0,
                    joiningBonus: found.joiningBonus || 0,
                    joiningBonusInCTC: Boolean(found.joiningBonusInCTC),
                    clawbackMonths: found.clawbackMonths != null ? found.clawbackMonths : 12,
                    state: found.state || 'maharashtra',
                    regime: state.input.regime
                });
                persist();
                render();
            }
            return;
        }
        if (el.hasAttribute('data-quick-ctc')) {
            state.input.ctc = Number(el.getAttribute('data-quick-ctc')) || 12;
            state.presetId = '';
            if (Number(state.input.hraRentMonthly) > 0) syncHraIfRentChanged();
            persist();
            render();
            return;
        }
        if (el.hasAttribute('data-set-field')) {
            const f = el.getAttribute('data-set-field');
            const raw = el.getAttribute('data-val');
            state.input[f] = (f === 'regime') ? raw : Number(raw);
            if (f !== 'regime') state.presetId = '';
            if (f === 'basicPct' && Number(state.input.hraRentMonthly) > 0) syncHraIfRentChanged();
            persist();
            render();
            return;
        }
        const action = el.getAttribute('data-action');
        if (action === 'reset') {
            state.input = defaultInput();
            state.presetId = '';
            persist();
            render();
        } else if (action === 'print') {
            if (root.print) root.print();
        }
    }

    async function start() {
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        let catalog = { quickCtcLakhs: [9, 11, 12, 14, 16, 20, 25], presets: [], states: [] };
        try {
            const res = await root.fetch(DATA_URL, { cache: 'no-cache' });
            if (res.ok) catalog = await res.json();
        } catch (_) {}
        await allowed;
        const store = openStore();
        const saved = store.get();
        state = {
            catalog,
            store,
            input: Object.assign(defaultInput(), saved.input || {}),
            presetId: saved.presetId || ''
        };
        root.document.addEventListener('input', onInput);
        root.document.addEventListener('change', onChange);
        root.document.addEventListener('click', onClick);
        render();
    }

    return {
        DATA_URL, TOOL_ID, inr,
        computeNewSlabTax, computeOldSlabTax, computeSurcharge,
        computeNewRegimeTax, computeOldRegimeTax, computeAnnualPT,
        computeHraExemption, calculate, defaultInput, start
    };
});
