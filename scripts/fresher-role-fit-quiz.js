/**
 * MSC CA Fresher Program: Role Fit Quiz (/msc-ca-fresher-program/role-fit-quiz/).
 * About twenty taps in three parts (what you have done, what you liked, your limits) return three domains ranked, a
 * one-line reason for each, the employer types that hire it, what a limit means for it, and next steps. The result
 * sets "my domain", the backup and "my cities" (shared programme settings and the MSC profile) for every other tool.
 * "Talk it through" sends a question to the CV reviewer Worker's /role-fit route, grounded in the Explorer's data.
 *
 * Every word, question and weight comes from role-fit-quiz.json next to the page (generated; the scoring table is in
 * it, not in this file). Scoring: see score() below and the content repo's quiz.py.
 *
 * Browser: window.MSCFresherRoleFit.start(). Node (tests): require('./scripts/fresher-role-fit-quiz.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherRoleFit = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/role-fit-quiz/role-fit-quiz.json';
    const TALK_URL = 'https://cv-reviewer.bhansalimanan55.workers.dev/role-fit';
    const COURSE = 'msc-ca-freshers-program';
    const TOOL = 'role-fit-quiz';
    const PART1 = ['firm', 'area', 'it', 'sectors'];

    const esc = value => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const fill = (template, values) => String(template).replace(/\{(\w+)\}/g, (_, k) => (values && values[k] != null ? values[k] : ''));
    const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
    const num = x => String(Math.round(Number(x) * 10) / 10);

    // ---------------- model (pure) ----------------

    function prepare(data) {
        const byId = {};
        data.domains.forEach(d => { byId[d.id] = d; });
        const qById = {};
        data.questions.forEach(q => { qById[q.id] = q; });
        return { data, byId, qById, text: data.text };
    }

    /** Is a question answered (enough to move on)? */
    function answered(q, answers) {
        const a = answers && answers[q.id];
        if (q.kind === 'area') return Boolean(a && a.main && a.second !== undefined);
        if (q.kind === 'many') return Array.isArray(a);
        if (q.kind === 'cities') return Array.isArray(a) && a.length > 0;
        if (q.kind === 'pair') return a === 'a' || a === 'b' || a === 'skip';
        return typeof a === 'string' && q.options.some(o => o.id === a);
    }

    /** The first question not answered, or -1 when all are. */
    function firstOpen(model, answers) {
        return model.data.questions.findIndex(q => !answered(q, answers));
    }

    function rangeText(cell) {
        if (cell.hi - cell.lo < 0.5) return 'about ₹' + num((cell.lo + cell.hi) / 2) + ' lakh';
        return '₹' + num(cell.lo) + ' to ' + num(cell.hi) + ' lakh';
    }

    /**
     * Fit of every domain for a set of answers: { id: { fit, done, liked, penalty, contrib: [{sid, v, part, slot}],
     * takes: [lines] } }. Deterministic; the content repo's check_out.py recomputes it independently.
     */
    function score(model, answers) {
        const data = model.data;
        const S = data.scoring;
        const T = S.table;
        const a = answers || {};
        const out = {};
        data.domains.forEach(d => { out[d.id] = { fit: 0, doneRaw: 0, chosen: 0, denom: 0, penalty: 0, contrib: [], takes: [] }; });
        const addDone = (sid, mult, slot) => {
            const row = T[sid];
            if (!row) return;
            Object.keys(row).forEach(id => {
                const v = row[id] * mult;
                out[id].doneRaw += v;
                out[id].contrib.push({ sid, v, part: 1, slot });
            });
        };
        if (a.firm) addDone('firm:' + a.firm, 1);
        if (a.area && a.area.main) {
            addDone('area:' + a.area.main, S.main_x, 'main');
            if (a.area.second && a.area.second !== 'none' && a.area.second !== a.area.main) addDone('area:' + a.area.second, S.second_x, 'second');
        }
        if (a.it) addDone('it:' + a.it, S.it_x);
        if (Array.isArray(a.sectors)) {
            const sum = {};
            a.sectors.forEach(sec => {
                const row = T['sec:' + sec] || {};
                Object.keys(row).forEach(id => {
                    sum[id] = (sum[id] || 0) + row[id];
                    out[id].contrib.push({ sid: 'sec:' + sec, v: row[id], part: 1 });
                });
            });
            Object.keys(sum).forEach(id => { out[id].doneRaw += Math.min(S.sector_cap, sum[id]); });
        }
        data.questions.filter(q => q.kind === 'pair').forEach(q => {
            const pick = a[q.id];
            if (pick !== 'a' && pick !== 'b') return;
            const A = T[q.id + ':a'] || {};
            const B = T[q.id + ':b'] || {};
            data.domains.forEach(d => {
                const big = Math.max(A[d.id] || 0, B[d.id] || 0);
                if (!big) return;
                out[d.id].denom += big;
                const got = (pick === 'a' ? A : B)[d.id] || 0;
                if (got) {
                    out[d.id].chosen += got;
                    out[d.id].contrib.push({ sid: q.id + ':' + pick, v: got, part: 2 });
                }
            });
        });
        limitsInto(model, a, out);
        data.domains.forEach(d => {
            const o = out[d.id];
            o.done = o.doneRaw / (o.doneRaw + S.done_half);
            o.liked = o.chosen / (o.denom + S.liked_prior);
            o.fit = S.done_share * o.done + (1 - S.done_share) * o.liked - o.penalty;
        });
        return out;
    }

    /** Limits: small penalties and the "what it takes" lines. Never a removal. */
    function limitsInto(model, a, out) {
        const data = model.data;
        const take = (id, line, p) => { out[id].takes.push(line); out[id].penalty += p || 0; };
        Object.keys(data.limits).forEach(key => {
            const lim = data.limits[key];
            const on = Object.keys(lim.when).every(k => a[k] === lim.when[k]);
            if (!on) return;
            Object.keys(lim.p).forEach(id => take(id, lim.takes[id] || '', lim.p[id]));
        });
        const payQ = model.qById.pay;
        const payOpt = payQ && payQ.options.find(o => o.id === a.pay);
        const floor = payOpt ? Number(payOpt.floor) || 0 : 0;
        if (floor > 0) {
            data.domains.forEach(d => {
                const cells = [];
                d.pay.forEach(r => {
                    if (r.off) cells.push({ name: r.name, type: r.type, ch: data.pay.off, c: r.off, off: true });
                    if (r.campus) cells.push({ name: r.name, type: r.type, ch: data.pay.campus, c: r.campus, off: false });
                });
                if (!cells.length) return;
                const meets = cells.filter(x => x.c.hi >= floor);
                if (!meets.length) {
                    const best = cells.slice().sort((x, y) => (y.c.hi - x.c.hi) || (y.off - x.off))[0];
                    take(d.id, fill(data.pay.takes, { d: d.name, range: rangeText(best.c), type: best.name, channel: best.ch, floor: num(floor) }), data.pay.penalty);
                } else if (!meets.some(x => d.types[0] && x.type === d.types[0].id)) {
                    const best = meets.slice().sort((x, y) => (y.off - x.off) || (y.c.lo - x.c.lo))[0];
                    take(d.id, fill(data.pay.meets, { d: d.name, range: rangeText(best.c), type: best.name, channel: best.ch, floor: num(floor) }), 0);
                }
            });
        }
        const cities = Array.isArray(a.cities) ? a.cities : [];
        const pan = cities.includes('Pan India');
        if (a.relocate === 'no' && cities.length && !pan) {
            data.domains.forEach(d => {
                if (!d.cities.length || d.cities.some(c => cities.includes(c))) return;
                const top = d.cities.slice(0, 2).join(' and ');
                take(d.id, fill(data.city.takes, { d: d.name, cities: top }), data.city.penalty);
            });
        }
        if (a.attempts === '3+' || a.attempts === '2') {
            data.domains.forEach(d => {
                const line = d.screen.find(l => /attempts limit/i.test(l));
                if (!line) return;
                if (a.attempts === '2' && !/first attempt only/i.test(line)) return;
                take(d.id, fill(data.attempts.takes, { line }), Number(data.attempts.penalty[a.attempts]) || 0);
            });
        }
        if (a.joining === '1-3m' || a.joining === '3m+') {
            data.domains.forEach(d => {
                const line = d.screen.find(l => /immediate joiner/i.test(l));
                if (line) take(d.id, fill(data.join.takes, { line }), 0);
            });
        }
    }

    function becauseOf(model, c) {
        const b = model.data.because[c.sid];
        if (!b) return '';
        if (typeof b === 'object') return c.slot === 'second' ? b.second : b.main;
        return b;
    }

    /** One line: the strongest answer from what you did and the strongest from what you liked. */
    function reasonFor(model, entry, domain) {
        const best = part => entry.contrib.filter(c => c.part === part && becauseOf(model, c))
            .sort((x, y) => y.v - x.v)[0];
        const d = best(1);
        const l = best(2);
        let picks = [d, l].filter(Boolean);
        if (picks.length === 1) {
            const part = picks[0].part;
            const more = entry.contrib.filter(c => c.part === part && c.sid !== picks[0].sid && becauseOf(model, c)
                && becauseOf(model, c) !== becauseOf(model, picks[0])).sort((x, y) => y.v - x.v)[0];
            if (more) picks.push(more);
        }
        const R = model.data.reason;
        if (picks.length >= 2) return fill(R.join, { a: cap(becauseOf(model, picks[0])), b: becauseOf(model, picks[1]) });
        const six = domain && domain.six ? (/^[A-Z][a-z]/.test(domain.six) ? domain.six.charAt(0).toLowerCase() + domain.six.slice(1) : domain.six) : '';
        if (picks.length === 1) return fill(R.one, { a: cap(becauseOf(model, picks[0])), six });
        return '';
    }

    /** Employer types that hire this domain, those paying the student's floor first; three at most. */
    function typesFor(model, d, answers) {
        const payQ = model.qById.pay;
        const opt = payQ && payQ.options.find(o => o.id === (answers && answers.pay));
        const floor = opt ? Number(opt.floor) || 0 : 0;
        const pays = t => d.pay.some(r => r.type === t.id && ((r.off && r.off.hi >= floor) || (r.campus && r.campus.hi >= floor)));
        const list = d.types.slice();
        if (floor > 0) list.sort((x, y) => (pays(y) - pays(x)));
        return list.slice(0, 3).map(t => t.name);
    }

    /** The ranked three, with reasons, types and what each takes. */
    function result(model, answers) {
        const scores = score(model, answers);
        const doms = model.data.domains;
        const empty = doms.every(d => scores[d.id].fit <= 1e-9 && scores[d.id].contrib.length === 0);
        let order;
        if (empty) order = doms.slice().sort((x, y) => (y.posts - x.posts) || (x.n - y.n));
        else order = doms.slice().sort((x, y) => (scores[y.id].fit - scores[x.id].fit) || (x.n - y.n));
        const top = order.slice(0, 3).map(d => ({
            id: d.id,
            name: d.name,
            six: d.six,
            reason: empty ? '' : reasonFor(model, scores[d.id], d) || cap(d.six) + '.',
            types: typesFor(model, d, answers),
            takes: scores[d.id].takes.filter(Boolean).slice(0, 2)
        }));
        const joined = answers && answers.firm && model.data.joined[answers.firm] ? model.data.joined[answers.firm].types : [];
        const pairs = model.data.questions.filter(q => q.kind === 'pair');
        const noPairs = !empty && pairs.every(q => !(answers && (answers[q.id] === 'a' || answers[q.id] === 'b')));
        return { ids: top.map(t => t.id), top, empty, noPairs, joined };
    }

    // ---------------- what the result saves ----------------

    const split = v => (Array.isArray(v) ? v : String(v || '').split(',')).map(x => String(x).trim()).filter(Boolean);
    const uniq = list => list.filter((x, i) => list.indexOf(x) === i);

    /** The shared programme settings the result sets (other fresher tools read these). */
    function settingsPatch(answers, ids) {
        const a = answers || {};
        return {
            myDomain: ids[0] || null,
            backupDomain: ids[1] || null,
            myCities: Array.isArray(a.cities) ? a.cities.slice() : [],
            attemptsBand: a.attempts || null,
            joining: a.joining || null,
            articleshipFirmType: a.firm || null
        };
    }

    /**
     * The MSC profile keys the result writes (profiles.profile, merged into what is there): the quiz's own keys, plus
     * the old preference fields with the quiz's values put first and the student's earlier values kept after them.
     */
    function profilePatch(model, current, answers, ids, today) {
        const cur = current || {};
        const a = answers || {};
        const map = model.data.profile;
        const cities = Array.isArray(a.cities) ? a.cities.slice() : [];
        const relocate = model.qById.relocate && model.qById.relocate.options.find(o => o.id === a.relocate);
        const patch = {
            fresher_domain: ids[0] || null,
            fresher_backup_domain: ids[1] || null,
            fresher_cities: cities,
            fresher_attempts_band: a.attempts || null,
            fresher_articleship_firm_type: a.firm || null,
            fresher_joining: a.joining || null,
            fresher_role_fit_at: today || new Date().toISOString().slice(0, 10)
        };
        const quizDomains = ids.slice(0, 2).map(id => map.domains[id]).filter(Boolean);
        if (quizDomains.length) patch.preferred_domains = uniq(quizDomains.concat(split(cur.preferred_domains))).join(', ');
        const quizCities = cities.map(c => map.cities[c] || c);
        if (quizCities.length) patch.preferred_locations = uniq(quizCities.concat(split(cur.preferred_locations))).join(', ');
        if (relocate && relocate.profile) patch.relocation_preference = relocate.profile;
        return patch;
    }

    // ---------------- release-aware links ----------------

    function progressApi() {
        return (root && root.MSCArticleshipProgress) || null;
    }

    function rowLive(row, isLive) {
        if (!row) return false;
        const check = isLive || (progressApi() && progressApi().isRowLive) || null;
        return check ? Boolean(check(row.title, row.day)) : true;
    }

    function courseHref(row) {
        const params = new URLSearchParams({ course: COURSE, session: String(Number(row.day) + 1), resource: row.title });
        return '/learning-management-system/course?' + params.toString();
    }

    /** Buttons under a domain: main (try the work, the card, companies) or the swap buttons for the other two. */
    function buttons(model, id, rank, isLive) {
        const L = model.data.links;
        const t = model.text;
        const out = [];
        if (rank === 0) {
            if (rowLive(L.sim, isLive)) out.push({ kind: 'link', main: true, label: t.try, href: fill(L.sim.href, { id }) });
            if (rowLive(L.card, isLive)) out.push({ kind: 'link', label: t.card, href: fill(L.card.href, { id }) });
            if (rowLive(L.companies, isLive)) out.push({ kind: 'link', label: t.companies, href: courseHref(L.companies) });
        } else {
            out.push({ kind: 'mine', label: t.make_mine, id });
            if (rowLive(L.card, isLive)) out.push({ kind: 'link', label: t.card, href: fill(L.card.href, { id }) });
        }
        return out;
    }

    /** Suggested questions for "Talk it through". */
    function chips(model, res, answers) {
        const t = model.text;
        const n = id => (model.byId[id] ? model.byId[id].name : '');
        const vals = { d1: n(res.ids[0]), d2: n(res.ids[1]) };
        const list = t.talk_chips.map(c => fill(c, vals));
        const a = answers || {};
        const auditDone = a.area && (a.area.main === 'sa' || a.area.second === 'sa');
        if (auditDone && res.ids[0] !== 'sa') list.unshift(fill(t.talk_chip_audit, vals));
        return list.slice(0, 3);
    }

    /** The request body for /role-fit: codes only (the Worker turns them into words), and the question. */
    function talkBody(question, answers, ids) {
        const a = answers || {};
        const codes = {};
        Object.keys(a).forEach(k => {
            const v = a[k];
            if (typeof v === 'string') codes[k] = v.slice(0, 20);
            else if (Array.isArray(v)) codes[k] = v.slice(0, 20).map(x => String(x).slice(0, 40));
            else if (v && typeof v === 'object') codes[k] = { main: String(v.main || '').slice(0, 20), second: String(v.second || '').slice(0, 20) };
        });
        return { question: String(question || '').replace(/\s+/g, ' ').trim().slice(0, 500), top: ids.slice(0, 3), answers: codes };
    }

    // ---------------- render (pure: strings) ----------------

    function partOf(model, index) {
        const q = model.data.questions[index];
        const inPart = model.data.questions.filter(x => x.part === q.part);
        return { part: q.part, at: inPart.indexOf(q) + 1, of: inPart.length };
    }

    function renderIntro(model, saved) {
        const t = model.text;
        const hasAnswers = saved && saved.answers && Object.keys(saved.answers).length > 0;
        const hasResult = saved && saved.result && Array.isArray(saved.result.ids) && saved.result.ids.length;
        let actions = '';
        if (hasResult) actions += '<a class="rf-btn rf-btn-main" href="#/result">' + esc(t.see_last) + '</a><button type="button" class="rf-btn" data-act="restart">' + esc(t.again) + '</button>';
        else if (hasAnswers) actions += '<a class="rf-btn rf-btn-main" href="#/q/' + Math.max(0, firstOpen(model, saved.answers)) + '">' + esc(t.resume) + '</a><button type="button" class="rf-btn" data-act="restart">' + esc(t.again) + '</button>';
        else actions += '<a class="rf-btn rf-btn-main" href="#/q/0">' + esc(t.start) + '</a>';
        const parts = ['1', '2', '3'].map(k => '<li><b>' + k + '</b> ' + esc(t.parts[k]) + '</li>').join('');
        return '<section class="rf-intro"><p class="rf-day">' + esc(t.day) + '</p><h1 class="ap-title">' + esc(t.h1_a) +
            ' <span class="ap-mark">' + esc(t.h1_mark) + '</span>?</h1><p class="ap-lede">' + esc(t.lede) + '</p>' +
            '<ol class="rf-parts">' + parts + '</ol><div class="rf-actions">' + actions + '</div></section>';
    }

    function progressBar(model, index) {
        const t = model.text;
        const p = partOf(model, index);
        const total = model.data.questions.length;
        const pct = Math.round((index / total) * 100);
        return '<div class="rf-prog"><p class="rf-prog-t"><b>' + p.part + ' · ' + esc(t.parts[String(p.part)]) + '</b> <span>' + p.at + ' ' + esc(t.of) + ' ' + p.of + '</span></p>' +
            '<div class="rf-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><span style="width:' + pct + '%"></span></div></div>';
    }

    function optionButton(id, label, on, attr) {
        return '<button type="button" class="rf-opt' + (on ? ' is-on' : '') + '" ' + attr + '="' + esc(id) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(label) + '</button>';
    }

    function renderQuestion(model, index, answers, sub) {
        const t = model.text;
        const q = model.data.questions[index];
        const a = (answers || {})[q.id];
        let body = '';
        let title = q.q;
        let hint = q.hint || '';
        let next = false;
        if (q.kind === 'one') {
            body = '<div class="rf-opts">' + q.options.map(o => optionButton(o.id, o.label, a === o.id, 'data-one')).join('') + '</div>';
        } else if (q.kind === 'area') {
            if (sub === 'second') {
                title = q.second_q;
                hint = '';
                const main = a && a.main;
                body = '<div class="rf-opts">' + q.options.filter(o => o.id !== main && o.id !== 'mixed')
                    .map(o => optionButton(o.id, o.label, a && a.second === o.id, 'data-second')).join('') +
                    optionButton('none', q.second_none, a && a.second === 'none', 'data-second') + '</div>';
            } else {
                body = '<div class="rf-opts">' + q.options.map(o => optionButton(o.id, o.label, a && a.main === o.id, 'data-main')).join('') + '</div>';
            }
        } else if (q.kind === 'many') {
            const on = Array.isArray(a) ? a : [];
            body = '<div class="rf-chips">' + q.options.map(o => optionButton(o.id, o.label, on.includes(o.id), 'data-many')).join('') + '</div>';
            next = true;
        } else if (q.kind === 'pair') {
            body = '<div class="rf-pair">' + q.options.map(o => '<button type="button" class="rf-side' + (a === o.id ? ' is-on' : '') + '" data-pair="' + o.id + '" aria-pressed="' + (a === o.id ? 'true' : 'false') + '">' + esc(o.label) + '</button>').join('<span class="rf-or">or</span>') +
                '</div><button type="button" class="rf-skip' + (a === 'skip' ? ' is-on' : '') + '" data-pair="skip">' + esc(t.skip) + '</button>';
        } else if (q.kind === 'cities') {
            const on = Array.isArray(a) ? a : [];
            const openMore = sub === 'more' || on.some(c => q.others.includes(c));
            body = '<div class="rf-chips">' + q.metros.concat([q.pan]).map(c => optionButton(c, c, on.includes(c), 'data-city')).join('') +
                (openMore ? q.others.map(c => optionButton(c, c, on.includes(c), 'data-city')).join('') : '<button type="button" class="rf-more" data-act="more">' + esc(q.more) + '</button>') + '</div>';
            next = true;
        }
        const nav = '<div class="rf-nav"><button type="button" class="rf-back" data-act="back">' + esc(t.back) + '</button>' +
            (next ? '<button type="button" class="rf-btn rf-btn-main" data-act="next">' + esc(index === model.data.questions.length - 1 ? t.done : t.next) + '</button>' : '') + '</div>';
        return progressBar(model, index) + '<section class="rf-q"><h2 class="rf-qt">' + esc(title) + '</h2>' +
            (hint ? '<p class="rf-hint">' + esc(hint) + '</p>' : '') + body + '<p class="rf-msg" id="rf-msg" role="status"></p>' + nav + '</section>';
    }

    function renderResult(model, res, ctx) {
        const t = model.text;
        const c = ctx || {};
        const mine = c.myDomain || res.ids[0];
        const backup = c.backupDomain || null;
        const tag = id => (id === mine ? '<span class="rf-tag">' + esc(t.mine) + '</span>' : id === backup ? '<span class="rf-tag is-b">' + esc(t.backup) + '</span>' : '');
        const cards = res.top.map((d, i) => {
            const btns = buttons(model, d.id, i, c.isLive).filter(b => !(b.kind === 'mine' && d.id === mine)).map(b => (b.kind === 'mine'
                ? '<button type="button" class="rf-btn" data-mine="' + esc(b.id) + '">' + esc(b.label) + '</button>'
                : '<a class="rf-btn' + (b.main ? ' rf-btn-main' : '') + '" href="' + esc(b.href) + '">' + esc(b.label) + '</a>')).join('');
            const takes = d.takes.length ? '<p class="rf-h">' + esc(t.takes) + '</p>' + d.takes.map(x => '<p class="rf-takes">' + esc(x) + '</p>').join('') : '';
            return '<article class="rf-card' + (i === 0 ? ' is-first' : '') + '"><p class="rf-rank">' + (i + 1) + '</p><div class="rf-cbody">' +
                '<h2 class="rf-name">' + esc(d.name) + ' ' + tag(d.id) + '</h2>' +
                (d.reason ? '<p class="rf-reason">' + esc(d.reason) + '</p>' : '') +
                '<p class="rf-h">' + esc(t.who) + '</p><ul class="rf-types">' + d.types.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' + takes +
                (btns ? '<div class="rf-actions">' + btns + '</div>' : '') + '</div></article>';
        }).join('');
        const joined = res.joined && res.joined.length ? '<section class="rf-joined"><p class="rf-h">' + esc(t.joined) + '</p><ul class="rf-types">' +
            res.joined.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul><p>' + esc(t.joined_tail) + '</p></section>' : '';
        const simLive = rowLive(model.data.links.sim, c.isLive);
        const set = c.setNote ? '<p class="rf-set" role="status">' + esc(fill(t.set_note, { d: model.byId[mine] ? model.byId[mine].name : '' })) + '</p>' : '';
        const talkChips = (c.chips || []).map(x => '<button type="button" class="rf-chip" data-ask="' + esc(x) + '">' + esc(x) + '</button>').join('');
        const talk = '<section class="rf-talk" id="rf-talk"><h2 class="rf-th">' + esc(t.talk_h) + '</h2><p class="rf-hint">' + esc(t.talk_lede) + '</p>' +
            '<div class="rf-chips">' + talkChips + '</div><form class="rf-ask" data-form="ask"><label class="ap-hidden" for="rf-q">' + esc(t.talk_h) + '</label>' +
            '<textarea id="rf-q" name="q" rows="2" maxlength="500" placeholder="' + esc(t.talk_ph) + '"></textarea>' +
            '<button type="submit" class="rf-btn rf-btn-main">' + esc(t.talk_go) + '</button></form><div class="rf-answers" id="rf-answers" aria-live="polite"></div></section>';
        return '<section class="rf-result"><p class="rf-day">' + esc(t.day) + '</p><h1 class="ap-title">' + esc(t.result_h) + '</h1>' +
            (res.empty ? '<p class="rf-note">' + esc(t.empty_reason) + '</p>' : '') + (res.noPairs ? '<p class="rf-note">' + esc(t.no_pairs) + '</p>' : '') + set + cards + joined +
            '<p class="rf-sticky">' + esc(simLive ? t.pick_sim : t.pick) + '</p>' + talk +
            '<p class="rf-foot"><button type="button" class="rf-link" data-act="restart">' + esc(t.again) + '</button></p>' +
            '<p class="rf-sign">' + esc(t.sign) + '</p></section>';
    }

    function renderAnswer(question, answer, kind) {
        const paras = String(answer || '').split(/\n+/).map(s => s.trim()).filter(Boolean).map(p => '<p>' + esc(p) + '</p>').join('');
        return '<div class="rf-qa' + (kind ? ' is-' + kind : '') + '"><p class="rf-qq">' + esc(question) + '</p><div class="rf-qa-a">' + paras + '</div></div>';
    }

    /** #/q/<n>[/second|/more], #/result, else the intro. */
    function route(hash, model) {
        const m = /^#\/q\/(\d+)(?:\/(second|more))?$/.exec(String(hash || ''));
        if (m) {
            const n = Number(m[1]);
            if (n >= 0 && n < model.data.questions.length) return { view: 'q', index: n, sub: m[2] || '' };
        }
        if (String(hash || '') === '#/result') return { view: 'result' };
        return { view: 'intro' };
    }

    // ---------------- browser ----------------

    let state = null;

    function getSettings() {
        const P = progressApi();
        try { return P && P.settings ? P.settings().get() : {}; } catch (_) { return {}; }
    }

    function saved() {
        try { return state.store ? state.store.get() : state.local; } catch (_) { return state.local; }
    }

    function save(change) {
        state.local = Object.assign({}, state.local, change);
        if (state.store) {
            try { state.store.update(d => Object.assign(d, change)); } catch (_) { /* device copy kept in memory */ }
        }
    }

    function answersNow() {
        return Object.assign({}, (saved() || {}).answers || {});
    }

    function go(hash) {
        if (root.location.hash === hash) draw();
        else root.location.hash = hash;
    }

    function draw() {
        if (!state) return;
        const app = root.document.getElementById('rf-app');
        const model = state.model;
        const r = route(root.location.hash, model);
        const s = saved() || {};
        if (r.view === 'q') {
            app.innerHTML = renderQuestion(model, r.index, s.answers || {}, r.sub);
        } else if (r.view === 'result') {
            const ans = s.answers || {};
            if (firstOpen(model, ans) !== -1) { go('#/q/' + Math.max(0, firstOpen(model, ans))); return; }
            const res = result(model, ans);
            const set = getSettings();
            app.innerHTML = renderResult(model, res, {
                myDomain: set.myDomain && res.ids.includes(set.myDomain) ? set.myDomain : res.ids[0],
                backupDomain: set.backupDomain || null,
                chips: chips(model, res, ans),
                setNote: state.justSet
            });
            state.justSet = false;
            state.talk.forEach(x => {
                root.document.getElementById('rf-answers').insertAdjacentHTML('beforeend', renderAnswer(x.q, x.a, x.kind));
            });
        } else {
            app.innerHTML = renderIntro(model, s);
        }
        if (root.scrollTo) root.scrollTo(0, 0);
    }

    function message(text) {
        const el = root.document.getElementById('rf-msg');
        if (el) el.textContent = text || '';
    }

    function setAnswer(id, value) {
        const ans = answersNow();
        ans[id] = value;
        save({ answers: ans });
        return ans;
    }

    function advance(index) {
        const total = state.model.data.questions.length;
        if (index + 1 < total) go('#/q/' + (index + 1));
        else finish();
    }

    /** All answered: rank, save the result, set the shared settings and the profile. */
    function finish() {
        const model = state.model;
        const ans = answersNow();
        const open = firstOpen(model, ans);
        if (open !== -1) { go('#/q/' + open); return; }
        const res = result(model, ans);
        save({ result: { ids: res.ids, at: new Date().toISOString() } });
        applyChoice(res.ids, ans);
        go('#/result');
    }

    function applyChoice(ids, ans) {
        const P = progressApi();
        const patch = settingsPatch(ans, ids);
        try {
            if (P && P.setMyDomain) P.setMyDomain(patch.myDomain, { backup: patch.backupDomain });
            if (P && P.settings) P.settings().update(d => {
                d.myCities = patch.myCities;
                d.attemptsBand = patch.attemptsBand;
                d.joining = patch.joining;
                d.articleshipFirmType = patch.articleshipFirmType;
                return d;
            });
        } catch (_) { /* settings unavailable: the result still shows */ }
        state.justSet = true;
        writeProfile(ids, ans);
    }

    /** Merge the quiz's keys into the student's profiles.profile, conditioned on updated_at (as the profile page does). */
    async function writeProfile(ids, ans) {
        const db = root.supabaseClient;
        if (!db || !db.auth || !db.from) return false;
        try {
            const { data } = await db.auth.getSession();
            const user = data && data.session && data.session.user;
            if (!user) return false;
            for (let attempt = 0; attempt < 3; attempt++) {
                const read = await db.from('profiles').select('profile, updated_at').eq('uuid', user.id).maybeSingle();
                if (read.error || !read.data) return false;
                const current = read.data.profile && typeof read.data.profile === 'object' ? read.data.profile : {};
                const merged = Object.assign({}, current, profilePatch(state.model, current, ans, ids));
                const upd = await db.from('profiles').update({ profile: merged, updated_at: new Date().toISOString() })
                    .eq('uuid', user.id).eq('updated_at', read.data.updated_at).select('uuid');
                if (!upd.error && Array.isArray(upd.data) && upd.data.length) return true;
            }
        } catch (_) { /* the settings already hold it; the profile catches up next time */ }
        return false;
    }

    async function ask(question) {
        const t = state.model.text;
        const q = String(question || '').trim();
        if (!q || state.asking) return;
        const box = root.document.getElementById('rf-answers');
        state.asking = true;
        const wait = root.document.createElement('p');
        wait.className = 'rf-wait';
        wait.textContent = t.talk_busy;
        if (box) box.appendChild(wait);
        let answer = t.talk_fail;
        let kind = 'fail';
        try {
            const db = root.supabaseClient;
            let token = null;
            if (db && db.auth) {
                const { data } = await db.auth.getSession();
                token = data && data.session ? data.session.access_token : null;
            }
            if (!token && !/^(localhost|127\.0\.0\.1)$/.test(root.location.hostname)) {
                answer = t.talk_login;
            } else {
                const ids = ((saved() || {}).result || {}).ids || [];
                const res = await root.fetch(state.talkUrl, {
                    method: 'POST',
                    headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
                    body: JSON.stringify(talkBody(q, answersNow(), ids))
                });
                const body = await res.json().catch(() => ({}));
                if (res.ok && body && body.ok && body.answer) { answer = body.answer; kind = body.refused ? 'refused' : ''; }
                else if (res.status === 401) answer = t.talk_login;
                // A refusal (daily limit, busy, not allowed) carries the Worker's own plain sentence.
                else if (body && typeof body.message === 'string' && body.message.trim()) answer = body.message.trim();
                else if (res.status === 429) answer = t.talk_limit;
            }
        } catch (_) { /* network: the fail line */ }
        state.asking = false;
        if (wait.parentNode) wait.parentNode.removeChild(wait);
        state.talk.push({ q, a: answer, kind });
        if (box) box.insertAdjacentHTML('beforeend', renderAnswer(q, answer, kind));
    }

    function onClick(ev) {
        if (!state) return;
        const el = ev.target.closest ? ev.target.closest('button') : null;
        if (!el) return;
        const model = state.model;
        const r = route(root.location.hash, model);
        const act = el.getAttribute('data-act');
        if (act === 'restart') { save({ answers: {}, result: null }); state.talk = []; go('#/q/0'); return; }
        if (el.hasAttribute('data-mine')) {
            const id = el.getAttribute('data-mine');
            const set = getSettings();
            const res = ((saved() || {}).result || {}).ids || [];
            const prev = set.myDomain && set.myDomain !== id ? set.myDomain : res.find(x => x !== id);
            const ids = [id, prev].concat(res.filter(x => x !== id && x !== prev));
            applyChoice(ids, answersNow());
            draw();
            return;
        }
        if (el.hasAttribute('data-ask')) { ask(el.getAttribute('data-ask')); return; }
        if (r.view !== 'q') return;
        const q = model.data.questions[r.index];
        if (act === 'back') {
            if (q.kind === 'area' && r.sub === 'second') go('#/q/' + r.index);
            else if (r.index === 0) go('#/');
            else {
                const prev = model.data.questions[r.index - 1];
                const prevMain = (answersNow()[prev.id] || {}).main;
                go('#/q/' + (r.index - 1) + (prev.kind === 'area' && prevMain && prevMain !== 'mixed' ? '/second' : ''));
            }
            return;
        }
        if (act === 'more') { go('#/q/' + r.index + '/more'); return; }
        if (el.hasAttribute('data-one')) { setAnswer(q.id, el.getAttribute('data-one')); advance(r.index); return; }
        if (el.hasAttribute('data-main')) {
            const main = el.getAttribute('data-main');
            const prev = answersNow()[q.id] || {};
            if (main === 'mixed') { setAnswer(q.id, { main, second: 'none' }); advance(r.index); return; }
            setAnswer(q.id, { main, second: prev.main === main && prev.second !== undefined ? prev.second : undefined });
            go('#/q/' + r.index + '/second');
            return;
        }
        if (el.hasAttribute('data-second')) {
            const prev = answersNow()[q.id] || {};
            setAnswer(q.id, { main: prev.main, second: el.getAttribute('data-second') });
            advance(r.index);
            return;
        }
        if (el.hasAttribute('data-pair')) { setAnswer(q.id, el.getAttribute('data-pair')); advance(r.index); return; }
        if (el.hasAttribute('data-many')) {
            const id = el.getAttribute('data-many');
            let on = Array.isArray(answersNow()[q.id]) ? answersNow()[q.id] : [];
            on = on.includes(id) ? on.filter(x => x !== id) : on.concat(id);
            if (on.length > (q.max || 99)) on = on.slice(-q.max);
            setAnswer(q.id, on);
            draw();
            return;
        }
        if (el.hasAttribute('data-city')) {
            const c = el.getAttribute('data-city');
            let on = Array.isArray(answersNow()[q.id]) ? answersNow()[q.id] : [];
            on = on.includes(c) ? on.filter(x => x !== c) : on.concat(c);
            setAnswer(q.id, on);
            draw();
            return;
        }
        if (act === 'next') {
            if (q.kind === 'many' && !Array.isArray(answersNow()[q.id])) setAnswer(q.id, []);
            if (!answered(q, answersNow())) { message(q.kind === 'cities' ? model.text.need_city : model.text.need_one); return; }
            advance(r.index);
        }
    }

    function onSubmit(ev) {
        const form = ev.target;
        if (!form || form.getAttribute('data-form') !== 'ask') return;
        ev.preventDefault();
        const field = form.querySelector('textarea');
        const value = field ? field.value : '';
        if (field) field.value = '';
        ask(value);
    }

    async function start(options) {
        const opts = options || {};
        const app = root.document.getElementById('rf-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        try {
            const res = await root.fetch(opts.dataUrl || DATA_URL, { cache: 'no-cache' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            await allowed;
            const P = progressApi();
            let store = null;
            try { store = P && P.open ? P.open(TOOL, { defaults: { answers: {}, result: null } }) : null; } catch (_) { store = null; }
            state = { model: prepare(data), store, local: { answers: {}, result: null }, talk: [], asking: false, justSet: false, talkUrl: opts.talkUrl || TALK_URL };
            root.document.addEventListener('click', onClick);
            root.document.addEventListener('submit', onSubmit);
            root.addEventListener('hashchange', draw);
            if (store && store.subscribe) store.subscribe(source => { if (source === 'remote' || source === 'other-tab') draw(); });
            draw();
        } catch (err) {
            app.innerHTML = '<p class="rf-none">' + esc('The quiz did not load. Check your connection and refresh.') + '</p>';
        }
    }

    return {
        DATA_URL, TALK_URL, TOOL, prepare, answered, firstOpen, score, result, reasonFor, typesFor, settingsPatch,
        profilePatch, buttons, chips, talkBody, rowLive, courseHref, rangeText, route,
        renderIntro, renderQuestion, renderResult, renderAnswer, start
    };
});
