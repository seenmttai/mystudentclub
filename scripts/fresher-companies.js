/**
 * MSC CA Fresher Program: Companies That Hire CA Freshers (/msc-ca-fresher-program/companies-that-hire-ca-freshers/).
 * One list of employers with filters (domain, city, employer type, pay band, campus or off campus), a Pay view
 * (domain x employer type x city) and a Saved list that the Job Hunt Tracker reads once that row is in the course.
 * Data and every word on screen: companies-that-hire-ca-freshers.json next to the page (generated, never typed here).
 *
 * Saved companies: progress store "companies" (account tool "fresher-companies"), data
 *   { saved: { <company key>: { name, type, domain, addedAt } }, filters: { domain, city, type, band, channel, sort } }
 * The Job Hunt Tracker reads `saved` to offer these companies; this page never writes the tracker's own store.
 *
 * Browser: window.MSCFresherCompanies.start(). Node (tests): require('./scripts/fresher-companies.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherCompanies = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const DATA_URL = '/msc-ca-fresher-program/companies-that-hire-ca-freshers/companies-that-hire-ca-freshers.json';
    const SHEET_URL = '/ca-resource/resource/?name=fresher-program-v1/day-3/companies-that-hire-ca-freshers/companies-that-hire-ca-freshers.xlsx&program=ca-fresher&download=1';
    const COURSE_DAY3 = '/learning-management-system/course?course=msc-ca-freshers-program&session=4';
    const TOOL = 'companies';
    const PAGE = 30;
    const FILTER_KEYS = ['domain', 'city', 'type', 'band', 'channel', 'sort'];
    const DEFAULT_FILTERS = Object.freeze({ domain: '', city: '', type: '', band: '', channel: '', sort: 'open' });

    const esc = value => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const fill = (template, values) => String(template).replace(/\{(\w+)\}/g, (_, k) => (values && values[k] != null ? values[k] : ''));

    // ---------------- model (pure) ----------------

    // Up to two decimals, as stated (ICAI's 13.39 stays 13.39; 14.95 stays 14.95); ranges are already one decimal.
    function num(x) {
        const r = Math.round((Number(x) + 1e-9) * 100) / 100;
        return String(r);
    }

    /** Lower case, letters and digits only: "S.R. Batliboi", "SR Batliboi" and "srbatliboi" are one string. */
    function norm(x) {
        return String(x || '').toLowerCase().replace(/&/g, '').replace(/[^a-z0-9]/g, '');
    }

    /** One typo allowed in a word of four letters or more ("deloite" finds Deloitte). */
    function nearWord(q, words) {
        if (q.length < 4) return false;
        return words.some(w => {
            if (Math.abs(w.length - q.length) > 1) return false;
            let i = 0, j = 0, edits = 0;
            while (i < q.length && j < w.length) {
                if (q[i] === w[j]) { i++; j++; continue; }
                if (++edits > 1) return false;
                if (q.length > w.length) i++; else if (q.length < w.length) j++; else { i++; j++; }
            }
            return edits + (q.length - i) + (w.length - j) <= 1;
        });
    }
    function rangeText(cell) {
        return cell.lo === cell.hi ? num(cell.lo) : num(cell.lo) + ' to ' + num(cell.hi);
    }

    function prepare(data) {
        const domainName = {};
        data.domains.forEach(d => { domainName[d.id] = d.name; });
        const typeName = {};
        data.types.forEach(t => { typeName[t.id] = t.name; });
        const byKey = {};
        data.companies.forEach((c, i) => {
            c._i = i;
            c._name = c.n.toLowerCase();
            c._hay = [norm(c.n)].concat(c.a ? c.a.split('|') : []);
            c._words = (c.n + ' ' + (c.a || '').replace(/\|/g, ' ')).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4);
            byKey[c.k] = c;
        });
        return { data, domainName, typeName, byKey, text: data.text };
    }

    /** The pay cells to show for a company under the current domain filter. */
    function payFor(company, domain) {
        const campus = company.pay.filter(p => p.ch === 'campus' && p.b !== 'plus');
        const offs = company.pay.filter(p => p.ch === 'off');
        // A domain's own cell; else the employer type's all-domain cell that covers the domains without one.
        const off = domain ? (offs.find(p => p.d === domain) || offs.find(p => !p.d && (!p.ds || p.ds.includes(domain))))
            : offs[0];
        return { campus: campus[0] || null, off: off || null, plus: company.pay.find(p => p.b === 'plus') || null };
    }

    function inBand(cell, band) {
        return !!cell && cell.hi >= band.lo && cell.lo < band.hi;
    }

    function matches(company, f, model) {
        if (f.domain && !company.d.includes(f.domain)) return false;
        if (f.city && !company.c.includes(f.city)) return false;
        if (f.type && company.t !== f.type) return false;
        const cam = company.cam;
        const onCampus = !!(cam && (cam.recent || cam.plus));
        if (f.channel === 'campus' && !onCampus) return false;
        if (f.channel === 'off' && !(company.o > 0)) return false;
        if (f.band) {
            const band = model.data.bands.find(b => b.id === f.band);
            if (band) {
                const pay = payFor(company, f.domain);
                const cells = f.channel === 'campus' ? [pay.campus] : f.channel === 'off' ? [pay.off] : [pay.campus, pay.off];
                if (!cells.some(c => inBand(c, band))) return false;
            }
        }
        if (f.q && !nameMatches(company, f.q)) return false;
        return true;
    }

    /** The name or any spelling F.04 merged into it (SRBC, BSR, MSKA, Walker Chandiok find the parent card). */
    function nameMatches(company, query) {
        const q = norm(query);
        if (!q) return true;
        return company._hay.some(h => h.includes(q));
    }

    /** Typo search: only when the exact search finds nothing, each typed word may be one letter off. */
    function nearMatches(company, query) {
        const words = String(query || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        return words.length > 0 && words.every(w => company._words.some(x => x.startsWith(w)) || nearWord(w, company._words));
    }

    function topPay(company, f) {
        const pay = payFor(company, f.domain);
        const cells = f.channel === 'campus' ? [pay.campus] : f.channel === 'off' ? [pay.off] : [pay.campus, pay.off];
        return Math.max(0, ...cells.filter(Boolean).map(c => (c.lo + c.hi) / 2));
    }

    function select(model, f) {
        let list = model.data.companies.filter(c => matches(c, f, model));
        if (!list.length && f.q) {
            const g = Object.assign({}, f, { q: '' });
            list = model.data.companies.filter(c => matches(c, g, model) && nearMatches(c, f.q));
        }
        const openings = c => (f.domain ? (c.od[f.domain] || 0) : c.o);
        if (f.sort === 'name') list.sort((a, b) => a._name.localeCompare(b._name));
        else if (f.sort === 'pay') list.sort((a, b) => topPay(b, f) - topPay(a, f) || openings(b) - openings(a) || a._i - b._i);
        else list.sort((a, b) => openings(b) - openings(a) || a._i - b._i);
        return list;
    }

    /** Pay view rows for a domain (or all) and a city (or all): one row per employer type with any range. */
    function payView(model, domain, city) {
        const pv = model.data.payView;
        const pick = (t, ch) => {
            const exact = pv.filter(p => p.t === t && p.ch === ch && (p.d || '') === (domain || ''));
            const allDom = pv.filter(p => p.t === t && p.ch === ch && !p.d);
            let cell = city ? exact.find(p => p.city === city) : null;
            let cityOwn = !!cell;
            if (!cell) cell = exact.find(p => !p.city) || null;
            let wide = false;
            if (!cell && domain) {
                cell = (city && allDom.find(p => p.city === city)) || allDom.find(p => !p.city) || null;
                wide = !!cell;
                cityOwn = !!(cell && cell.city);
            }
            return cell ? Object.assign({}, cell, { wide, cityOwn }) : null;
        };
        return model.data.types.map(t => ({ type: t, campus: pick(t.id, 'campus'), off: pick(t.id, 'off') }))
            .filter(r => r.campus || r.off);
    }

    /** With a domain set: the ICAI campus employers whose campus role is tied to no domain (no fresher post of
     * their own), under the other filters, so a domain filter never hides them. */
    function campusOnly(model, f) {
        if (!f.domain || f.channel === 'off') return [];
        const g = Object.assign({}, f, { domain: '', channel: 'campus' });
        return model.data.companies.filter(c => c.campusOnly && matches(c, g, model))
            .sort((a, b) => a._i - b._i);
    }

    /** Companies in a domain (or all) with a figure stated at ICAI campus, highest first. */
    function campusTop(model, domain, limit) {
        return model.data.companies
            .filter(c => (!domain || c.d.includes(domain)) && c.pay.some(p => p.ch === 'campus' && p.b === 'icai'))
            .map(c => ({ c, p: c.pay.find(p => p.ch === 'campus' && p.b === 'icai') }))
            .sort((a, b) => b.p.hi - a.p.hi || b.p.lo - a.p.lo || a.c._i - b.c._i)
            .slice(0, limit || 15);
    }

    /** Domain and city from the shared settings and the MSC profile (quiz fields first, then the old profile fields). */
    function prefill(profile, settingsDomain, maps, data) {
        const p = profile || {};
        const split = v => (Array.isArray(v) ? v : String(v || '').split(',')).map(x => String(x).trim()).filter(Boolean);
        const ids = new Set(data.domains.map(d => d.id));
        let domain = settingsDomain && ids.has(settingsDomain) ? settingsDomain : '';
        if (!domain && p.fresher_domain && ids.has(p.fresher_domain)) domain = p.fresher_domain;
        if (!domain) {
            const mapped = split(p.preferred_domains).flatMap(v => (maps.domains[v] || []));
            domain = mapped.find(id => ids.has(id)) || '';
        }
        const cities = new Set(data.metros.concat(data.cities));
        let city = '';
        const quiz = Array.isArray(p.fresher_cities) ? p.fresher_cities.filter(c => cities.has(c)) : [];
        if (quiz.length) city = quiz[0];
        else {
            const mapped = split(p.preferred_locations).map(v => maps.cities[v]).filter(c => cities.has(c));
            city = mapped[0] || '';
        }
        return { domain, city };
    }

    // ---------------- rendering (pure: state in, HTML out) ----------------

    function options(list, value, allLabel) {
        return `<option value="">${esc(allLabel)}</option>` + list.map(o =>
            `<option value="${esc(o.v)}"${o.v === value ? ' selected' : ''}>${esc(o.l)}</option>`).join('');
    }

    function renderFilters(model, f) {
        const t = model.text;
        const d = model.data;
        const domains = d.domains.map(x => ({ v: x.id, l: x.name }));
        const cities = d.metros.concat(d.cities).map(x => ({ v: x, l: x })).concat([{ v: 'Pan India', l: t.f_city_pan }]);
        const types = d.types.map(x => ({ v: x.id, l: x.name }));
        const bands = d.bands.map(x => ({ v: x.id, l: x.label }));
        const channels = [{ v: 'campus', l: t.f_channel_campus }, { v: 'off', l: t.f_channel_off }];
        const sel = (name, label, html) => `<label class="cf-field"><span class="cf-label">${esc(label)}</span><select name="${name}">${html}</select></label>`;
        const sorts = [['open', t.sort_open], ['pay', t.sort_pay], ['name', t.sort_name]]
            .map(([v, l]) => `<option value="${v}"${f.sort === v ? ' selected' : ''}>${esc(l)}</option>`).join('');
        return `<form class="cf-filters" id="cf-filters" role="search" onsubmit="return false">
  <input class="cf-search" type="search" name="q" placeholder="${esc(t.search)}" aria-label="${esc(t.search)}" value="${esc(f.q || '')}" autocomplete="off">
  <div class="cf-grid">
    ${sel('domain', t.f_domain, options(domains, f.domain, t.f_domain_all))}
    ${sel('city', t.f_city, options(cities, f.city, t.f_city_all))}
    ${sel('type', t.f_type, options(types, f.type, t.f_type_all))}
    ${sel('band', t.f_band, options(bands, f.band, t.f_band_all))}
    ${sel('channel', t.f_channel, options(channels, f.channel, t.f_channel_all))}
    <label class="cf-field"><span class="cf-label">${esc(t.sort)}</span><select name="sort">${sorts}</select></label>
  </div>
</form>`;
    }

    function linkOf(c, t) {
        if (c.cu) return { href: c.cu, label: t.l_careers };
        if (c.li) return { href: c.li, label: t.l_linkedin };
        return { href: c.ls, label: t.l_search };
    }

    function payLine(cell, label, t) {
        if (!cell) return '';
        const typical = cell.b === 'td' || cell.b === 'ta' || cell.b === 'tc';
        return `<span class="cf-pay"><span class="cf-pay-k">${esc(label)}</span> <b>${esc(fill(t.lakh, { r: rangeText(cell) }))}</b>`
            + (typical ? ` <span class="cf-typ">${esc(t.typical)}</span>` : '') + '</span>';
    }

    function openingsLine(c, f, model) {
        const t = model.text;
        if (!(c.o > 0)) return t.openings_none;
        const all = c.o === 1 ? t.openings_one : fill(t.openings, { n: c.o });
        if (f.domain && c.d.includes(f.domain)) {
            return all + ' · ' + fill(t.openings_dom, { n: c.od[f.domain] || 0, d: model.domainName[f.domain] });
        }
        return all;
    }

    /** Titles by domain, in the order of the company's openings there; the filtered domain first. */
    function titlesByDomain(c, model, domain) {
        const dn = model.domainName;
        const tid = c.tid || {};
        const order = c.d.slice().sort((a, b) => (c.od[b] || 0) - (c.od[a] || 0));
        if (domain && order.includes(domain)) order.splice(order.indexOf(domain), 1), order.unshift(domain);
        return order.filter(d => tid[d] && tid[d].length).map(d => `${dn[d]}: ${tid[d].join('; ')}`);
    }

    function detail(c, model, domain) {
        const t = model.text;
        const dn = model.domainName;
        const rows = [];
        const row = (k, v) => { if (v) rows.push(`<div class="cf-row"><dt>${esc(k)}</dt><dd>${v}</dd></div>`); };
        row(t.d_domains, c.d.map(id => `${esc(dn[id])}${c.od[id] ? ` <span class="cf-n">${c.od[id]}</span>` : ''}`).join(', '));
        const byDom = titlesByDomain(c, model, domain);
        row(t.d_titles, c.campusOnly ? esc(t.campus_role) : byDom.map(esc).join(' · '));
        if (c.pn) row(t.d_pay, esc(c.pn));
        else row(t.d_pay, '<ul class="cf-paylist">' + c.pay.map(p => {
            const others = c.pay.some(x => x.ch === 'off' && x.d);
            const head = p.b === 'plus' ? t.pay_plus : p.ch === 'campus' ? t.pay_campus
                : t.pay_off + (p.d ? ', ' + dn[p.d] : others ? ', ' + t.pay_off_other : '');
            return `<li><b>${esc(head)}: ${esc(fill(t.lakh, { r: rangeText(p) }))}</b><span class="cf-lab">${esc(p.lab)}</span></li>`;
        }).join('') + '</ul>');
        if (c.cam) {
            const bits = [];
            if (c.cam.last) {
                bits.push(esc(c.cam.last) + ' batch');
                if (c.cam.rounds > 1) bits.push(esc(c.cam.since ? fill(t.d_campus_rounds, { n: c.cam.rounds, y: c.cam.since })
                    : fill(t.d_campus_rounds_n, { n: c.cam.rounds })));
                if (c.cam.slot) bits.push(esc(c.cam.slot));
                if (c.cam.tests && c.cam.tests.length) bits.push(esc(c.cam.tests.join(', ')));
            } else if (c.cam.plus) bits.push(esc(t.d_campus_plus));
            if (c.cam.vac) bits.push(esc(fill(t.d_campus_vac, { n: c.cam.vac })));
            if (c.cam.mg && c.cam.mg.length) bits.push(esc(fill(t.d_campus_mg, { r: c.cam.mg.map(num).join(' to ') })));
            if (c.cam.centres && c.cam.centres.length) bits.push(esc(fill(t.d_campus_centres, { c: c.cam.centres.join(', ') })));
            row(t.d_campus, bits.join('; '));
        }
        row(t.d_how, esc(c.how.filter(h => !/^ICAI/.test(h)).join(', ')));
        row(t.d_months, esc(c.m.join(', ')));
        row(t.d_filters, esc(c.f.join('; ')));
        row(t.d_cities, esc(c.c.join(', ')));
        return `<dl class="cf-dl">${rows.join('')}</dl>`;
    }

    function card(c, f, model, ui) {
        const t = model.text;
        const pay = payFor(c, f.domain);
        const link = linkOf(c, t);
        const saved = !!(ui.saved && ui.saved[c.k]);
        const btn = ui.trackerLive ? (saved ? t.tracked : t.track) : (saved ? t.saved : t.save);
        const titles = c.campusOnly ? [] : f.domain ? ((c.tid || {})[f.domain] || []) : c.ti;
        const where = [titles.slice(0, 2).join('; '), c.ct.join(', ')].filter(Boolean).join(' · ');
        return `<article class="cf-card ap-card" data-key="${esc(c.k)}">
  <h3 class="cf-name">${esc(c.n)}</h3>
  <p class="cf-meta">${esc(model.typeName[c.t])} · ${esc(openingsLine(c, f, model))}</p>
  ${where ? `<p class="cf-titles">${esc(where)}</p>` : ''}
  ${c.pn ? `<p class="cf-pays"><span class="cf-typ">${esc(c.pn)}</span></p>` : ''}
  <p class="cf-pays">${payLine(pay.off, t.pay_off + (!f.domain && pay.off && pay.off.d ? ', ' + model.domainName[pay.off.d] : ''), t)}${payLine(pay.campus, t.pay_campus, t)}${payLine(pay.plus, t.pay_plus, t)}</p>
  <details class="cf-more" data-detail="${esc(c.k)}"><summary>${esc(t.details)}</summary>${ui.full ? detail(c, model, f.domain) : ''}</details>
  <div class="cf-actions">
    <a class="cf-link" href="${esc(link.href)}" target="_blank" rel="noopener">${esc(link.label)}</a>
    <button type="button" class="cf-save${saved ? ' is-on' : ''}" data-save="${esc(c.k)}" aria-pressed="${saved}">${esc(btn)}</button>
  </div>
</article>`;
    }

    function renderList(model, f, ui, shown) {
        const t = model.text;
        const list = select(model, f);
        const n = list.length;
        const count = n === 1 ? t.count_one : fill(t.count_many, { n: n.toLocaleString('en-IN') });
        const active = FILTER_KEYS.some(k => k !== 'sort' && f[k]) || !!f.q;
        const cards = list.slice(0, shown).map(c => card(c, f, model, ui)).join('');
        const rest = n - Math.min(n, shown);
        const extra = campusOnly(model, f);
        return `<p class="cf-count" id="cf-count" aria-live="polite">${esc(count)}${active ? ` <button type="button" class="cf-clear" data-clear>${esc(t.clear)}</button>` : ''}</p>`
            + (n ? cards : `<p class="cf-none ap-card">${esc(t.none)}</p>`)
            + (rest > 0 ? `<button type="button" class="ap-btn cf-morebtn" data-more>${esc(fill(t.more, { n: Math.min(PAGE, rest) }))}</button>` : '')
            + (extra.length ? `<details class="cf-also" id="cf-also"><summary>${esc(fill(t.also_campus, { n: extra.length }))}</summary>`
                + `<p class="cf-sub">${esc(t.also_campus_lede)}</p>` + extra.map(c => card(c, Object.assign({}, f, { domain: '' }), model, ui)).join('') + '</details>' : '');
    }

    function renderPay(model, domain, city, ui) {
        const t = model.text;
        const d = model.data;
        const rows = payView(model, domain, city);
        // With a domain: types with that domain's own off-campus range first; the rest (all-domain range) folded.
        const main = domain ? rows.filter(r => r.off && !r.off.wide) : rows;
        const folded = domain ? rows.filter(r => !(r.off && !r.off.wide)) : [];
        const cellHtml = (cell, campusCol) => {
            if (!cell) return `<td class="cf-dash">${esc(t.pay_dash)}</td>`;
            return `<td><b>${esc(rangeText(cell))}</b><span class="cf-n">${esc(fill(t.pay_figures, { n: cell.n }))}${cell.cityOwn ? ', ' + esc(cell.city) : ''}${campusCol && cell.last2 ? ', ' + esc(t.pay_last2) : ''}</span></td>`;
        };
        const row = r => `<tr><th scope="row">${esc(r.type.name)}</th>${cellHtml(r.campus, true)}${cellHtml(r.off)}</tr>`;
        const domains = d.domains.map(x => ({ v: x.id, l: x.name }));
        const cities = d.metros.map(x => ({ v: x, l: x }));
        const top = campusTop(model, domain, 15);
        const sel = (name, label, html) => `<label class="cf-field"><span class="cf-label">${esc(label)}</span><select name="${name}">${html}</select></label>`;
        return `<form class="cf-filters" id="cf-payform" onsubmit="return false"><div class="cf-grid">
    ${sel('pdomain', t.f_domain, options(domains, domain, t.f_domain_all))}
    ${sel('pcity', t.f_city, options(cities, city, t.f_city_all))}
  </div></form>
<section class="ap-card cf-paycard">
  <h2 class="ap-h2">${esc(t.pay_h)}</h2>
  <p class="cf-sub">${esc(t.pay_lede)}</p>
  <div class="cf-tablewrap"><table class="cf-table">
    <thead><tr><th scope="col">${esc(t.pay_col_type)}</th><th scope="col">${esc(domain ? t.pay_col_campus_all : t.pay_col_campus)}</th><th scope="col">${esc(domain ? fill(t.pay_col_off_dom, { d: model.domainName[domain] }) : t.pay_col_off)}</th></tr></thead>
    <tbody>${main.map(row).join('')}</tbody>
  </table></div>
  ${folded.length ? `<details class="cf-fold"><summary>${esc(fill(t.pay_fold, { n: folded.length }))}</summary>
  <div class="cf-tablewrap"><table class="cf-table"><tbody>${folded.map(row).join('')}</tbody></table></div></details>` : ''}
  ${city ? `<p class="cf-sub">${esc(fill(t.pay_city_note, { c: city }))}</p>` : ''}
</section>
${top.length ? `<section class="ap-card cf-paycard">
  <h2 class="ap-h2">${esc(t.pay_top_h)}</h2>
  <p class="cf-sub">${esc(t.pay_top_lede)}</p>
  <ol class="cf-top">${top.map(x => `<li><span>${esc(x.c.n)}</span><b>${esc(fill(t.lakh, { r: rangeText(x.p) }))}</b><span class="cf-lab">${esc(x.p.r)}</span></li>`).join('')}</ol>
</section>` : ''}
<section class="ap-card cf-paycard cf-ctc">
  <h2 class="ap-h2">${esc(t.ctc_h)}</h2>
  <p>${esc(t.ctc_1)}</p>
  <p>${esc(t.ctc_2)}</p>
  ${ui.calcLive ? `<p>${esc(t.ctc_calc)}</p>` : ''}
</section>`;
    }

    function renderSaved(model, f, ui) {
        const t = model.text;
        const keys = Object.keys(ui.saved || {}).filter(k => model.byKey[k])
            .sort((a, b) => String(ui.saved[b].addedAt || '').localeCompare(String(ui.saved[a].addedAt || '')));
        if (!keys.length) return `<p class="cf-none ap-card">${esc(t.saved_empty)}</p>`;
        return (ui.trackerLive ? `<p class="cf-sub">${esc(t.saved_tracker)}</p>` : '')
            + keys.map(k => card(model.byKey[k], f, model, ui)).join('');
    }

    function renderShell(model, ui) {
        const t = model.text;
        const n = model.data.companies.length.toLocaleString('en-IN');
        const savedN = Object.keys(ui.saved || {}).filter(k => model.byKey[k]).length;
        const tab = (id, label) => `<button type="button" role="tab" class="cf-tab${ui.view === id ? ' is-on' : ''}" data-view="${id}" aria-selected="${ui.view === id}">${esc(label)}</button>`;
        return `<div class="ap-hero cf-hero">
  <a class="cf-back" href="${COURSE_DAY3}">‹ ${esc(t.back)}</a>
  <h1 class="ap-title">${esc(t.h1_before)} <span class="ap-mark">${esc(t.h1_mark)}</span></h1>
  <p class="ap-lede">${esc(fill(t.lede, { n }))}</p>
  <p class="cf-dl-link"><a href="${SHEET_URL}">${esc(t.download)}</a> <span>${esc(t.download_note)}</span></p>
</div>
<div class="cf-tabs" role="tablist">${tab('list', t.tab_list)}${tab('pay', t.tab_pay)}${tab('saved', t.tab_saved + (savedN ? ' (' + savedN + ')' : ''))}</div>
<div id="cf-view"></div>`;
    }

    // ---------------- controller ----------------

    function mount(container, data, opts) {
        const o = opts || {};
        const model = prepare(data);
        const P = o.progress === undefined ? root.MSCArticleshipProgress : o.progress;
        const store = o.store || (P && typeof P.open === 'function'
            ? P.open(TOOL, { defaults: { saved: {}, filters: {} } }) : null);
        const stored = (store && store.get()) || {};
        const f = Object.assign({}, DEFAULT_FILTERS, stored.filters || {}, o.initial || {});
        FILTER_KEYS.forEach(k => { if (f[k] == null) f[k] = DEFAULT_FILTERS[k]; });
        const isLive = (title, day) => (P && typeof P.isRowLive === 'function' ? P.isRowLive(title, day) : false);
        const ui = {
            view: o.view || 'list', saved: Object.assign({}, stored.saved || {}), shown: PAGE,
            trackerLive: isLive('Job Hunt Tracker', 0), calcLive: isLive('CTC to In-hand Calculator', 8),
            payDomain: f.domain || '', payCity: data.metros.includes(f.city) ? f.city : ''
        };
        container.innerHTML = renderShell(model, ui);
        const view = () => container.querySelector('#cf-view');

        function persist() {
            if (!store) return;
            const filters = {};
            FILTER_KEYS.forEach(k => { filters[k] = f[k]; });
            store.update(d => Object.assign(d || {}, { saved: ui.saved, filters }));
        }

        function drawList(keepFilters) {
            const v = view();
            if (!keepFilters || !v.querySelector('#cf-filters')) {
                v.innerHTML = renderFilters(model, f) + '<div id="cf-results"></div>';
            }
            v.querySelector('#cf-results').innerHTML = renderList(model, f, ui, ui.shown);
        }
        function draw() {
            container.querySelectorAll('.cf-tab').forEach(b => {
                const on = b.getAttribute('data-view') === ui.view;
                b.classList.toggle('is-on', on);
                b.setAttribute('aria-selected', String(on));
            });
            const savedN = Object.keys(ui.saved).filter(k => model.byKey[k]).length;
            const st = container.querySelector('[data-view="saved"]');
            if (st) st.textContent = model.text.tab_saved + (savedN ? ' (' + savedN + ')' : '');
            if (ui.view === 'list') drawList(false);
            else if (ui.view === 'pay') view().innerHTML = renderPay(model, ui.payDomain, ui.payCity, ui);
            else view().innerHTML = renderSaved(model, f, ui);
        }

        // Details are drawn when a card is opened, so the first screen stays light on a phone.
        container.addEventListener('toggle', e => {
            const d = e.target;
            if (!d || !d.matches || !d.matches('details[data-detail]') || !d.open || d.querySelector('.cf-dl')) return;
            const c = model.byKey[d.getAttribute('data-detail')];
            if (c) d.insertAdjacentHTML('beforeend', detail(c, model, d.closest('#cf-also') ? '' : f.domain));
        }, true);

        let timer = null;
        container.addEventListener('input', e => {
            if (e.target.name !== 'q') return;
            f.q = e.target.value;
            clearTimeout(timer);
            timer = setTimeout(() => { ui.shown = PAGE; drawList(true); }, o.debounceMs === undefined ? 150 : o.debounceMs);
        });
        container.addEventListener('change', e => {
            const name = e.target.name;
            if (FILTER_KEYS.includes(name)) {
                f[name] = e.target.value;
                ui.shown = PAGE;
                persist();
                drawList(true);
            } else if (name === 'pdomain' || name === 'pcity') {
                if (name === 'pdomain') ui.payDomain = e.target.value; else ui.payCity = e.target.value;
                view().innerHTML = renderPay(model, ui.payDomain, ui.payCity, ui);
            }
        });
        container.addEventListener('click', e => {
            const tab = e.target.closest('[data-view]');
            if (tab) { ui.view = tab.getAttribute('data-view'); draw(); return; }
            if (e.target.closest('[data-more]')) { ui.shown += PAGE; drawList(true); return; }
            if (e.target.closest('[data-clear]')) {
                FILTER_KEYS.forEach(k => { if (k !== 'sort') f[k] = ''; });
                f.q = '';
                ui.shown = PAGE;
                persist();
                drawList(false);
                return;
            }
            const save = e.target.closest('[data-save]');
            if (save) {
                const key = save.getAttribute('data-save');
                const c = model.byKey[key];
                if (!c) return;
                if (ui.saved[key]) delete ui.saved[key];
                else ui.saved[key] = { name: c.n, type: c.t, domain: f.domain || c.d[0] || null, addedAt: new Date().toISOString() };
                persist();
                if (ui.view === 'saved') view().innerHTML = renderSaved(model, f, ui);
                else {
                    const t = model.text;
                    const on = !!ui.saved[key];
                    container.querySelectorAll(`[data-save="${key}"]`).forEach(b => {
                        b.classList.toggle('is-on', on);
                        b.setAttribute('aria-pressed', String(on));
                        b.textContent = ui.trackerLive ? (on ? t.tracked : t.track) : (on ? t.saved : t.save);
                    });
                }
                const st = container.querySelector('[data-view="saved"]');
                const savedN = Object.keys(ui.saved).filter(k => model.byKey[k]).length;
                if (st) st.textContent = model.text.tab_saved + (savedN ? ' (' + savedN + ')' : '');
            }
        });

        draw();
        return {
            filters: () => Object.assign({}, f), ui, model,
            setFilters(next) { Object.assign(f, next); ui.shown = PAGE; persist(); drawList(false); },
            show(v) { ui.view = v; draw(); }
        };
    }

    async function readProfile() {
        try {
            const db = root.supabaseClient || (typeof root.getSupabaseClient === 'function' ? root.getSupabaseClient() : null);
            if (!db) return null;
            const s = await db.auth.getSession();
            const user = s && s.data && s.data.session && s.data.session.user;
            if (!user) return null;
            const res = await db.from('profiles').select('profile').eq('uuid', user.id).maybeSingle();
            return (res && res.data && res.data.profile) || null;
        } catch (_) { return null; }
    }

    async function start(options) {
        const o = options || {};
        const doc = root.document;
        const container = doc.getElementById(o.containerId || 'cf-app');
        const gate = root.MSCArticleshipGate;
        const allowed = gate && typeof gate.protect === 'function' ? gate.protect() : Promise.resolve({ state: 'allow' });
        let data;
        try {
            const res = await root.fetch(o.dataUrl || DATA_URL, { cache: 'no-cache' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            data = await res.json();
        } catch (error) {
            container.innerHTML = `<div class="ap-card cf-none"><p>The list did not load. Check your connection and try again.</p><button type="button" class="ap-btn" onclick="location.reload()">Try again</button></div>`;
            return null;
        }
        await allowed;
        const P = root.MSCArticleshipProgress;
        const store = P && typeof P.open === 'function' ? P.open(TOOL, { defaults: { saved: {}, filters: {} } }) : null;
        const stored = store ? store.get() : {};
        let initial = null;
        if (!stored.filters || !Object.keys(stored.filters).length) {
            const settingsDomain = P && typeof P.getMyDomain === 'function' ? P.getMyDomain() : null;
            const profile = await readProfile();
            initial = prefill(profile, settingsDomain, data.profileMaps || { domains: {}, cities: {} }, data);
        }
        return mount(container, data, { store, progress: P, initial });
    }

    return Object.freeze({ DATA_URL, SHEET_URL, TOOL, PAGE, prepare, payFor, inBand, matches, select, payView, campusTop, campusOnly, norm,
        prefill, rangeText, renderList, renderPay, renderSaved, mount, start });
});
