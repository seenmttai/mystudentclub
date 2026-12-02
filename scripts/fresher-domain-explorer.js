/**
 * MSC CA Fresher Program: Domain Explorer (/msc-ca-fresher-program/domain-explorer/).
 * One card per domain (18, in the programme's order), every card with the same 14 blocks, one real JD explained line by
 * line, four buttons out (the job simulation, the interview booklet, the companies, people on LinkedIn), and a compare
 * view for two or three domains. Data and every word on screen: domain-explorer.json next to the page (generated).
 *
 * Routes: #/d/<id> (a card), #/pick/<ids> (choose up to three), #/compare/<id>,<id>[,<id>] (the table), else the tiles.
 * ?domain=<id> opens a card.
 * "My domain" is the shared programme setting (MSCArticleshipProgress.setMyDomain); its card comes first in the tiles.
 * A button or pointer to a course row not in the course yet is not drawn (MSCArticleshipProgress.isRowLive).
 *
 * Browser: window.MSCFresherDomainExplorer.start(). Node (tests): require('./scripts/fresher-domain-explorer.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherDomainExplorer = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/domain-explorer/domain-explorer.json';
    const COURSE = 'msc-ca-freshers-program';
    const LINKEDIN_PEOPLE = 'https://www.linkedin.com/search/results/people/';
    const LINKEDIN_INDIA = '["102713980"]';
    const TOOL = 'domain-explorer';
    const MAX_COMPARE = 3;

    const esc = value => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const fill = (template, values) => String(template).replace(/\{(\w+)\}/g, (_, k) => (values && values[k] != null ? values[k] : ''));

    // ---------------- model (pure) ----------------

    function progressApi() {
        if (root && root.MSCArticleshipProgress) return root.MSCArticleshipProgress;
        return null;
    }

    /** Is this course row in the course? Without the platform script (tests, preview), every row counts as live. */
    function rowLive(row, isLive) {
        if (!row) return false;
        const check = isLive || (progressApi() && progressApi().isRowLive) || null;
        return check ? Boolean(check(row.title, row.day)) : true;
    }

    function courseHref(row) {
        const params = new URLSearchParams({ course: COURSE, session: String(Number(row.day) + 1), resource: row.title });
        return '/learning-management-system/course?' + params.toString();
    }

    function linkedinHref(words) {
        const query = '(' + String(words || '') + ') AND "chartered accountant"';
        return LINKEDIN_PEOPLE + '?keywords=' + encodeURIComponent(query) + '&geoUrn=' + encodeURIComponent(LINKEDIN_INDIA) + '&origin=GLOBAL_SEARCH_HEADER';
    }

    function num(x) {
        const r = Math.round(Number(x) * 10) / 10;
        return String(r);
    }

    /** "₹10.5 to 12.5 lakh" (one figure when low equals high). */
    function rangeText(cell, text) {
        if (!cell) return '';
        const t = text || {};
        if (cell.hi - cell.lo < 0.5) return (t.b5_about || 'about') + ' ₹' + num((cell.lo + cell.hi) / 2) + ' ' + (t.lakh || 'lakh');
        return '₹' + num(cell.lo) + ' ' + (t.to || 'to') + ' ' + num(cell.hi) + ' ' + (t.lakh || 'lakh');
    }

    function prepare(data) {
        const byId = {};
        data.domains.forEach(d => { byId[d.id] = d; });
        return { data, byId, text: data.text };
    }

    /** Tiles in the programme's order, grouped; "my domain" first when set. */
    function tiles(model, myDomain) {
        const groups = model.data.groups.map(g => ({ name: g, domains: model.data.domains.filter(d => d.group === g) }));
        const mine = myDomain && model.byId[myDomain] ? model.byId[myDomain] : null;
        return { mine, groups };
    }

    /** The four buttons of a card, each only when its course row is in the course (the LinkedIn search always). */
    function buttons(card, text, isLive) {
        const out = [];
        const l = card.links;
        if (l.sim && rowLive(l.sim, isLive)) out.push({ key: 'sim', label: text.btn_sim, href: courseHref(l.sim) });
        if (l.booklet && rowLive(l.booklet, isLive)) out.push({ key: 'booklet', label: text.btn_booklet, href: courseHref(l.booklet) });
        if (l.companies_row && rowLive(l.companies_row, isLive)) out.push({ key: 'companies', label: text.btn_companies, href: courseHref(l.companies_row) });
        out.push({ key: 'people', label: text.btn_people, href: linkedinHref(l.linkedin_words), external: true });
        return out;
    }

    function route(hash, search, model) {
        const h = String(hash || '').replace(/^#\/?/, '');
        const parts = h.split('/');
        if (parts[0] === 'd' && model.byId[parts[1]]) return { view: 'card', id: parts[1] };
        if (parts[0] === 'compare' || parts[0] === 'pick') {
            const ids = String(parts[1] || '').split(',').filter(id => model.byId[id]);
            const uniq = [...new Set(ids)].slice(0, MAX_COMPARE);
            if (parts[0] === 'compare' && uniq.length >= 2) return { view: 'compare', ids: uniq };
            return { view: 'pick', ids: uniq };
        }
        const q = new URLSearchParams(String(search || '').replace(/^\?/, '')).get('domain');
        if (q && model.byId[q]) return { view: 'card', id: q };
        return { view: 'tiles' };
    }

    /** One compare row per field; each cell is plain text built from the card. */
    function compareRows(cards, text) {
        // Pay cells: one entry per employer type, { h: the type, t: range and scope }.
        const allPay = (c, key) => c.pay.rows.filter(r => r[key]).map(r => ({ h: r.type_name, t: rangeText(r[key], text) + ' (' +
            (r[key].scope === 'domain' ? text.b5_scope_domain : text.b5_scope_type) + ')' }));
        return [
            { label: text.cmp_work, cells: cards.map(c => c.six) },
            { label: text.cmp_types, cells: cards.map(c => c.who.types.slice(0, 3).map(t => t.name).join(' · ')) },
            { label: text.cmp_pay, cells: cards.map(c => allPay(c, 'off')) },
            { label: text.cmp_campus, cells: cards.map(c => allPay(c, 'campus')) },
            { label: text.cmp_cities, cells: cards.map(c => c.cities.list.slice(0, 3).join(', ')) },
            { label: text.cmp_hours, cells: cards.map(c => c.glance.hours) },
            { label: text.cmp_level, cells: cards.map(c => c.interview.level) },
            { label: text.cmp_cv, cells: cards.map(c => c.glance.cv_must) },
            { label: text.cmp_y5, cells: cards.map(c => c.exits.y5) },
            { label: text.cmp_suits, cells: cards.map(c => c.suits.yes[0]) }
        ];
    }

    // ---------------- render (strings) ----------------

    const ul = items => '<ul class="de-list">' + items.map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>';
    const note = t => (t ? '<p class="de-note">' + esc(t) + '</p>' : '');

    function block(n, title, body, open) {
        return '<details class="de-block" data-block="' + n + '"' + (open ? ' open' : '') + '>' +
            '<summary><span class="de-bn">' + n + '</span>' + esc(title) + '</summary><div class="de-body">' + body + '</div></details>';
    }

    function renderPay(card, t) {
        const cell = c => (c ? '<b>' + esc(rangeText(c, t)) + '</b><span class="de-sub">' +
            esc(c.scope === 'domain' ? t.b5_scope_domain : t.b5_scope_type) +
            (c.fixed ? ' · ' + esc(fill(t.b5_fixed, { pct: c.fixed })) : '') + '</span>' +
            (c.min != null && c.max != null && (c.min < c.lo || c.max > c.hi) ? '<span class="de-sub">' + esc(fill(t.b5_seen, { min: num(c.min), max: num(c.max) })) + '</span>' : '')
            : '<span class="de-sub">–</span>');
        const rows = card.pay.rows.map(r => '<tr><th scope="row">' + esc(r.type_name) + '</th><td><span class="de-ch">' + esc(t.b5_off) + '</span>' + cell(r.off) +
            '</td><td><span class="de-ch">' + esc(t.b5_campus) + '</span>' + cell(r.campus) + '</td></tr>').join('');
        return '<p class="de-sub">' + esc(t.b5_head) + '</p><div class="de-tablewrap"><table class="de-table de-pay"><thead><tr><th>' +
            esc(t.b5_type) + '</th><th>' + esc(t.b5_off) + '</th><th>' + esc(t.b5_campus) + '</th></tr></thead><tbody>' + rows +
            '</tbody></table></div>' + (card.pay.order ? '<p>' + esc(card.pay.order) + '</p>' : '') + note(card.pay.note);
    }

    function renderCard(model, id, ctx) {
        const c = model.byId[id];
        const t = model.text;
        const isLive = ctx && ctx.isLive;
        const mine = ctx && ctx.myDomain === id;
        const btns = buttons(c, t, isLive).map(b => '<a class="de-btn" data-btn="' + b.key + '" href="' + esc(b.href) + '"' +
            (b.external ? ' target="_blank" rel="noopener"' : '') + '>' + esc(b.label) + '</a>').join('');
        const fy = c.first_year;
        const types = c.who.types.map(x => '<li>' + esc(x.name) + ' <span class="de-pct">' + x.pct + '%</span></li>').join('');
        const emps = c.who.employers.map(e => '<li><b>' + esc(e.name) + '</b><span class="de-sub">' +
            [e.seat, e.city, e.type].filter(Boolean).map(esc).join(' · ') + '</span></li>').join('');
        const iv = c.interview;
        const pointers = [];
        const certsRow = model.data.pointers && model.data.pointers.certs;
        if (certsRow && rowLive(certsRow, isLive)) pointers.push('<p class="de-ptr"><a href="' + esc(courseHref(certsRow)) + '">' + esc(t.ptr_certs) + '</a></p>');
        const refRow = model.data.pointers && model.data.pointers.referral;
        const refPtr = refRow && rowLive(refRow, isLive) ? '<p class="de-ptr"><a href="' + esc(courseHref(refRow)) + '">' + esc(t.ptr_referral) + '</a></p>' : '';

        const blocks = [
            block(1, t.b1, ul(c.work), true),
            block(2, t.b2, '<dl class="de-dl"><dt>' + esc(t.b2_m1) + '</dt><dd>' + esc(fy.m1_3) + '</dd><dt>' + esc(t.b2_m4) + '</dt><dd>' +
                esc(fy.m4_6) + '</dd><dt>' + esc(t.b2_m7) + '</dt><dd>' + esc(fy.m7_12) + '</dd></dl>', true),
            block(3, t.b3, '<p class="de-h">' + esc(t.b3_types) + '</p><ul class="de-types">' + types + '</ul>' +
                '<p class="de-h">' + esc(t.b3_names) + '</p><ul class="de-emps">' + emps + '</ul>' + note(c.who.few_note) +
                '<p class="de-stat"><b>' + c.who.posts_12m.toLocaleString('en-IN') + '</b> ' + esc(t.b3_posts) + '</p>' + note(c.who.note)),
            block(4, t.b4, ul(c.titles.list) + note(c.titles.note)),
            block(5, t.b5, renderPay(c, t)),
            block(6, t.b6, '<p class="de-cities">' + c.cities.list.map(esc).join(' · ') + '</p>' +
                (c.cities.remote_pct >= 5 ? '<p class="de-sub">' + c.cities.remote_pct + '% ' + esc(t.b6_remote) + '</p>' : '') + note(c.cities.note)),
            block(7, t.b7, '<dl class="de-dl"><dt>' + esc(t.b7_normal) + '</dt><dd>' + esc(c.hours.normal) + '</dd><dt>' + esc(t.b7_travel) +
                '</dt><dd>' + esc(c.hours.travel) + '</dd><dt>' + esc(t.b7_busy) + '</dt><dd>' + esc(c.hours.busy) + '</dd></dl>'),
            block(8, t.b8, (c.screen.lines.length ? ul(c.screen.lines) : '') + note(c.screen.note) + '<p>' + esc(t.b8_campus) + '</p>' +
                '<p class="de-h">' + esc(t.b8_cv) + '</p>' + ul(c.screen.cv_must)),
            block(9, t.b9, ul(c.hiring.lines) + (c.hiring.season ? '<p class="de-sub"><b>' + esc(t.b9_season) + ':</b> ' + esc(c.hiring.season) + '</p>'
                : '<p class="de-sub"><b>' + esc(t.b9_months) + ':</b> ' + c.hiring.busiest.map(esc).join(', ') +
                '. ' + esc(t.b9_quiet) + ': ' + c.hiring.quiet.map(esc).join(', ') + '.</p>') + note(c.hiring.note) + refPtr),
            block(10, t.b10, ul(iv.rounds) + '<dl class="de-dl"><dt>' + esc(t.b10_test) + '</dt><dd>' + esc(iv.test) + '</dd><dt>' +
                esc(t.b10_level) + '</dt><dd><b>' + esc(iv.level) + '.</b> ' + esc(iv.level_why) + '</dd><dt>' + esc(t.b10_decides) +
                '</dt><dd>' + esc(iv.decides) + '</dd></dl>'),
            block(11, t.b11, '<ol class="de-ol">' + c.topics.map(x => '<li>' + esc(x) + '</li>').join('') + '</ol>'),
            block(12, t.b12, '<p class="de-h">' + esc(t.b12_tools) + '</p><p>' + c.tools.list.map(esc).join(' · ') + '</p>' + note(c.tools.note) +
                '<p class="de-h">' + esc(t.b12_certs) + '</p><ul class="de-list">' + c.tools.certs.map(x => '<li><b>' + esc(x.name) + '.</b> ' + esc(x.why) + '</li>').join('') + '</ul>' + pointers.join('')),
            block(13, t.b13, '<dl class="de-dl"><dt>' + esc(t.b13_y2) + '</dt><dd>' + esc(c.exits.y2) + '</dd><dt>' + esc(t.b13_y5) + '</dt><dd>' + esc(c.exits.y5) + '</dd></dl>'),
            block(14, t.b14, '<p class="de-h">' + esc(t.b14_yes) + '</p>' + ul(c.suits.yes) + '<p class="de-h">' + esc(t.b14_no) + '</p>' + ul(c.suits.no))
        ].join('');

        const jd = c.jd;
        const jdLines = jd.lines.map(l => l.h ? '<p class="de-jd-h">' + esc(l.t) + '</p>'
            : '<div class="de-jd-line"><p class="de-jd-t">' + esc(l.t) + '</p><p class="de-jd-n">' + esc(l.n) + '</p></div>').join('');
        const jdBlock = '<details class="de-block de-jd" data-block="jd"><summary>' + esc(t.jd) + '</summary><div class="de-body">' +
            '<p class="de-jd-title"><b>' + esc(jd.title) + '</b></p><p class="de-sub">' + esc(jd.employer) +
            (jd.type_name ? ' · ' + esc(jd.type_name) : '') + ' · ' + esc(jd.city) + ' · ' + esc(t.jd_posted) + ' ' + esc(jd.month_label) + '</p>' +
            '<p class="de-sticky"><b>' + esc(t.jd_read) + ':</b> ' + esc(jd.read) + '</p>' + jdLines + '</div></details>';

        return '<article class="de-card" data-id="' + esc(c.id) + '">' +
            '<a class="de-back" href="#/">' + esc(t.all_domains) + '</a>' +
            '<p class="de-group">' + esc(c.group) + '</p>' +
            '<h2 class="de-name">' + esc(c.name) + '</h2>' +
            '<p class="de-six">' + esc(c.six) + '</p>' +
            '<div class="de-actions">' + btns + '</div>' +
            '<p class="de-mine-row">' + (mine ? '<span class="de-chip is-on">' + esc(t.is_mine) + '</span>'
                : '<button type="button" class="de-chip" data-set-mine="' + esc(c.id) + '">' + esc(t.set_mine) + '</button>') +
            ' <a class="de-cmp-link" href="#/pick/' + esc(c.id) + '">' + esc(t.compare) + '</a></p>' +
            blocks + jdBlock +
            '<div class="de-actions de-actions-end">' + btns + '</div>' +
            '<p class="de-sticky de-pick">' + esc(c.pick) + '</p>' +
            '<p class="de-signoff">' + esc(t.signoff) + '</p>' +
            '</article>';
    }

    function renderTiles(model, ctx) {
        const t = model.text;
        const tl = tiles(model, ctx && ctx.myDomain);
        const tile = d => '<a class="de-tile' + (tl.mine && tl.mine.id === d.id ? ' is-mine' : '') + '" href="#/d/' + esc(d.id) + '">' +
            '<b>' + esc(d.name) + '</b><span>' + esc(d.six) + '</span></a>';
        const mine = tl.mine ? '<section class="de-group-sec"><h2 class="de-gh">' + esc(t.mine) + '</h2><div class="de-tiles">' + tile(tl.mine) + '</div></section>' : '';
        const groups = tl.groups.map(g => '<section class="de-group-sec"><h2 class="de-gh">' + esc(t.groups[g.name] || g.name) + '</h2><div class="de-tiles">' +
            g.domains.map(tile).join('') + '</div></section>').join('');
        return '<div class="de-hero"><p class="de-day">' + esc(t.day) + '</p><h1 class="ap-title">' + esc(t.h1_a) + ' <span class="ap-mark">' +
            esc(t.h1_mark) + '</span></h1><p class="ap-lede">' + esc(t.lede) + '</p>' +
            '<a class="de-btn de-btn-main" href="#/pick/' + (tl.mine ? esc(tl.mine.id) : '') + '">' + esc(t.compare) + '</a></div>' + mine + groups;
    }

    function renderPick(model, ids) {
        const t = model.text;
        const chosen = new Set(ids);
        const chips = model.data.domains.map(d => '<button type="button" class="de-chip' + (chosen.has(d.id) ? ' is-on' : '') +
            '" data-pick="' + esc(d.id) + '" aria-pressed="' + (chosen.has(d.id) ? 'true' : 'false') + '">' + esc(d.name) + '</button>').join('');
        const ready = ids.length >= 2;
        return '<div class="de-pick-view"><a class="de-back" href="#/">' + esc(t.all_domains) + '</a><h2 class="de-name">' + esc(t.compare_pick) + '</h2>' +
            '<div class="de-chips">' + chips + '</div>' +
            '<p class="de-actions">' + (ready ? '<a class="de-btn de-btn-main" href="#/compare/' + ids.map(esc).join(',') + '">' + esc(t.compare_go) + '</a>'
                : '<span class="de-sub">' + esc(ids.length ? t.compare_need : (t.compare_need0 || t.compare_need)) + '</span>') +
            (ids.length ? ' <a class="de-cmp-link" href="#/pick/">' + esc(t.compare_clear) + '</a>' : '') + '</p></div>';
    }

    function renderCompare(model, ids) {
        const t = model.text;
        const cards = ids.map(id => model.byId[id]);
        const rows = compareRows(cards, t);
        const head = '<tr><th></th>' + cards.map(c => '<th scope="col"><a href="#/d/' + esc(c.id) + '">' + esc(c.name) + '</a></th>').join('') + '</tr>';
        const cellHtml = x => (Array.isArray(x) ? x.map(v => (v && typeof v === 'object'
            ? '<span class="de-cl"><b>' + esc(v.h) + '</b><span class="de-ct">' + esc(v.t) + '</span></span>'
            : '<span class="de-cl">' + esc(v) + '</span>')).join('') : esc(x));
        const body = rows.map(r => '<tr><th scope="row">' + esc(r.label) + '</th>' + r.cells.map(x => '<td>' + cellHtml(x) + '</td>').join('') + '</tr>').join('');
        return '<div class="de-compare"><a class="de-back" href="#/pick/' + ids.map(esc).join(',') + '">' + esc(t.compare_pick) + '</a>' +
            '<h2 class="de-name">' + esc(t.compare) + '</h2><div class="de-tablewrap"><table class="de-table de-cmp n' + cards.length + '"><thead>' + head +
            '</thead><tbody>' + body + '</tbody></table></div>' +
            '<div class="de-cmp-stack">' + rows.map(r => '<section class="de-cmp-row"><p class="de-h">' + esc(r.label) + '</p>' +
                r.cells.map((x, i) => '<p><b>' + esc(cards[i].name) + ':</b> ' + cellHtml(x) + '</p>').join('') + '</section>').join('') + '</div>' +
            '<p><a class="de-back" href="#/">' + esc(t.compare_close) + '</a></p></div>';
    }

    // ---------------- browser ----------------

    let state = null;

    function myDomain() {
        const P = progressApi();
        try { return P && P.getMyDomain ? P.getMyDomain() : null; } catch (_) { return null; }
    }

    function draw() {
        if (!state) return;
        const app = root.document.getElementById('de-app');
        const r = route(root.location.hash, root.location.search, state.model);
        const ctx = { myDomain: myDomain() };
        if (r.view === 'card') app.innerHTML = renderCard(state.model, r.id, ctx);
        else if (r.view === 'compare') app.innerHTML = renderCompare(state.model, r.ids);
        else if (r.view === 'pick') app.innerHTML = renderPick(state.model, r.ids);
        else app.innerHTML = renderTiles(state.model, ctx);
        if (r.view !== 'tiles' && r.view !== 'pick' && root.scrollTo) root.scrollTo(0, 0);
        if (state.store && r.view === 'card') {
            try { state.store.update(d => { d.last = r.id; return d; }); } catch (_) { /* device only */ }
        }
    }

    function onClick(ev) {
        const el = ev.target.closest ? ev.target.closest('[data-set-mine],[data-pick]') : null;
        if (!el || !state) return;
        if (el.hasAttribute('data-set-mine')) {
            const P = progressApi();
            try { if (P && P.setMyDomain) P.setMyDomain(el.getAttribute('data-set-mine')); } catch (_) { /* unknown domain */ }
            draw();
            return;
        }
        const id = el.getAttribute('data-pick');
        const r = route(root.location.hash, '', state.model);
        let ids = (r.ids || []).slice();
        ids = ids.includes(id) ? ids.filter(x => x !== id) : ids.concat(id).slice(-MAX_COMPARE);
        root.location.hash = '#/pick/' + ids.join(',');
    }

    async function start() {
        const app = root.document.getElementById('de-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        try {
            const res = await root.fetch(DATA_URL, { cache: 'no-cache' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const data = await res.json();
            await allowed;
            const P = progressApi();
            let store = null;
            try { store = P && P.open ? P.open(TOOL, { defaults: { last: null } }) : null; } catch (_) { store = null; }
            state = { model: prepare(data), store };
            root.document.addEventListener('click', onClick);
            root.addEventListener('hashchange', draw);
            draw();
        } catch (err) {
            app.innerHTML = '<p class="de-none">The domains did not load. Check your connection and refresh.</p>';
        }
    }

    return {
        DATA_URL, prepare, tiles, buttons, route, compareRows, rangeText, courseHref, linkedinHref, rowLive,
        renderCard, renderTiles, renderPick, renderCompare, start
    };
});
