/**
 * MSC CA Fresher Program: CV Templates (/msc-ca-fresher-program/cv-templates/), driven by cv-templates.json.
 *
 * On top, "Choose your CV": one chip per strength (first attempt, a rank, Big 4, small firm, industrial training,
 * changing domain, multiple attempts, a careers portal). A tap shows that strength's section order and my pick,
 * and filters the designs below to the ones that suit it. Below, every design grouped by domain, each with a
 * thumbnail and three buttons: View (its PDF), Download Word (its DOCX) and Open in CV Builder (by its number);
 * each domain has "Download all" (a zip of that domain's Word and PDF files). The Builder button shows only when
 * the JSON says builderReady: true (the CV Builder's fresher mode opens design N by its number); until then a card
 * carries View and Download Word.
 *
 * Files sit in the course's private bucket. Taps are handled by fresher-file-gallery.js (signed for 300 seconds
 * with the student's own session); thumbnails are signed in one batch on load. On localhost, ?files=<path> serves
 * everything from a folder (builders only).
 *
 * Config keys: title, kicker, heading, lead, chooseTitle, chooseNote, situations:[{key,title,line,order,pick,also}],
 *   rules:[text], tags:{<tag>:text}, listTitle, listNote, filterAll, labels:{view,download,builder,zip,pick}, bucket,
 *   prefix, builderReady, catalogue:{label,note,file}, domains:[{id,name,items,zip,zipName}],
 *   items:[{n,name,domain,tag,sits,best,person,view,download,downloadName,thumb,builder}], closing:{label,text}
 * Every string is plain text, escaped here.
 *
 * Browser: window.MSCFresherCvTemplates.start({ config: '<url>' }) after fresher-file-gallery.js.
 * Node (tests): require('./scripts/fresher-cv-templates.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherCvTemplates = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const esc = value => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const pad2 = n => String(n).padStart(2, '0');

    function gallery() {
        if (root.MSCFresherFileGallery) return root.MSCFresherFileGallery;
        if (typeof require === 'function') {
            try { return require('./fresher-file-gallery.js'); } catch (_) { /* browser without it */ }
        }
        return null;
    }

    /** The Builder link: only a same-site path to the CV Builder, nothing else. */
    function builderHref(href) {
        const h = String(href || '');
        return /^\/cv-builder\/\?[\w=&-]*$/.test(h) ? h : '/cv-builder/';
    }

    /**
     * The page as HTML. opts.fileUrl(path) gives direct links (offline copy and ?files on localhost); without it the
     * links carry data-file and are signed on tap, and thumbnails carry data-thumb and are signed on load.
     */
    function renderHTML(config, opts) {
        const c = config || {};
        const o = opts || {};
        const L = Object.assign({ view: 'View', download: 'Download Word', builder: 'Open in CV Builder', zip: 'Download all', pick: 'My pick' }, c.labels || {});
        const link = (path, kind, name) => o.fileUrl
            ? `href="${esc(o.fileUrl(path))}"${kind === 'download' ? ` download="${esc(name || '')}"` : ' target="_blank" rel="noopener"'}`
            : `href="#" data-file="${esc(path)}" data-kind="${esc(kind)}"${name ? ` data-name="${esc(name)}"` : ''}`;
        const byNum = new Map((c.items || []).map(it => [it.n, it]));
        const out = [];

        out.push('<section class="fg-guide ap-card">');
        if (c.kicker) out.push(`<p class="fg-kicker">${esc(c.kicker)}</p>`);
        out.push(`<h1 class="fg-h1">${esc(c.heading || c.title)}</h1>`);
        if (c.lead) out.push(`<p class="fg-lead">${esc(c.lead)}</p>`);
        out.push(`<h2 class="fg-h2" id="ct-choose">${esc(c.chooseTitle || '')}</h2>`);
        if (c.chooseNote) out.push(`<p class="fg-note">${esc(c.chooseNote)}</p>`);
        out.push('<div class="ct-chips" role="group" aria-labelledby="ct-choose">');
        out.push(`<button type="button" class="ct-chip" data-sit="" aria-pressed="true">${esc(c.filterAll || 'All')}</button>`);
        for (const s of c.situations || []) {
            out.push(`<button type="button" class="ct-chip" data-sit="${esc(s.key)}" aria-pressed="false">${esc(s.title)}</button>`);
        }
        out.push('</div>');
        for (const s of c.situations || []) {
            const pick = byNum.get(s.pick);
            out.push(`<div class="ct-sit" data-sit-panel="${esc(s.key)}" hidden>`
                + `<p class="ct-sit-line">${esc(s.line)}</p>`
                + `<p class="ct-order"><span>Order</span> ${esc(s.order)}</p>`
                + (pick ? `<p class="ct-pick"><span>${esc(L.pick)}</span> <a href="#ct-${esc(pick.n)}">${esc(pick.n)} · ${esc(pick.name)}</a></p>` : '')
                + '</div>');
        }
        if (Array.isArray(c.rules) && c.rules.length) {
            out.push('<ul class="ct-rules">' + c.rules.map(r => `<li>${esc(r)}</li>`).join('') + '</ul>');
        }
        if (c.tags) {
            out.push('<p class="ct-tags">' + Object.entries(c.tags).map(([t, d]) => `<span class="ct-tag">${esc(t)}</span> ${esc(d)}`).join('<br>') + '</p>');
        }
        out.push('</section>');

        out.push('<section class="fg-list" aria-labelledby="ct-list-title">');
        out.push(`<h2 class="fg-h2" id="ct-list-title">${esc(c.listTitle || '')}</h2>`);
        if (c.listNote) out.push(`<p class="fg-note">${esc(c.listNote)}</p>`);
        for (const d of c.domains || []) {
            out.push(`<section class="ct-domain" data-domain="${esc(d.id)}" aria-labelledby="ct-d-${esc(d.id)}">`);
            out.push(`<div class="ct-dhead"><h3 class="ct-dname" id="ct-d-${esc(d.id)}">${esc(d.name)}</h3>`
                + `<a class="ap-btn is-secondary ct-zip" ${link(d.zip, 'download', d.zipName)}>${esc(L.zip)}</a></div>`);
            out.push('<ol class="ct-items">');
            for (const n of d.items || []) {
                const it = byNum.get(n);
                if (!it) continue;
                const img = o.fileUrl
                    ? `<img src="${esc(o.fileUrl(it.thumb))}" alt="" loading="lazy" width="150" height="212">`
                    : `<img data-thumb="${esc(it.thumb)}" alt="" loading="lazy" width="150" height="212">`;
                out.push(`<li class="ct-item ap-card" id="ct-${esc(it.n)}" data-sits="${esc((it.sits || []).join(' '))}">`
                    + `<a class="ct-thumb" ${link(it.view, 'view')} aria-label="${esc(`View design ${it.n}, ${it.name}`)}">${img}</a>`
                    + '<div class="ct-body">'
                    + `<p class="ct-num">${esc(pad2(it.n))}</p>`
                    + `<h4 class="ct-name">${esc(it.name)}</h4>`
                    + `<p class="ct-meta"><span class="ct-tag">${esc(it.tag)}</span> ${esc(it.person || '')}</p>`
                    + `<p class="ct-best">${esc(it.best)}</p>`
                    + '</div>'
                    + '<p class="ct-actions">'
                    + `<a class="ap-btn is-secondary fg-view" ${link(it.view, 'view')}>${esc(L.view)}</a>`
                    + `<a class="ap-btn fg-download" ${link(it.download, 'download', it.downloadName)}>${esc(L.download)}</a>`
                    + (c.builderReady === true && it.builder
                        ? `<a class="ap-btn is-secondary ct-builder" href="${esc(builderHref(it.builder))}">${esc(L.builder)}</a>` : '')
                    + '</p></li>');
            }
            out.push('</ol></section>');
        }
        out.push('</section>');

        if (c.catalogue && c.catalogue.file) {
            out.push('<section class="fg-catalogue ap-card">'
                + `<p><strong>${esc(c.catalogue.label)}</strong>${c.catalogue.note ? ` <span>${esc(c.catalogue.note)}</span>` : ''}</p>`
                + `<p class="fg-actions"><a class="ap-btn is-secondary fg-view" ${link(c.catalogue.file, 'view')}>${esc(L.view)}</a></p>`
                + '</section>');
        }
        if (c.closing) out.push(`<div class="fg-sticky fg-closing"><strong>${esc(c.closing.label)}</strong> ${esc(c.closing.text)}</div>`);
        out.push('<p class="fg-error" role="alert" hidden></p>');
        return out.join('\n');
    }

    /** The strength chips: show the chosen strength's order and pick; keep only the designs that suit it. */
    function bindFilters(doc) {
        const chips = Array.from(doc.querySelectorAll('.ct-chip'));
        const apply = key => {
            for (const ch of chips) ch.setAttribute('aria-pressed', String(ch.getAttribute('data-sit') === key));
            for (const p of doc.querySelectorAll('[data-sit-panel]')) p.hidden = p.getAttribute('data-sit-panel') !== key;
            for (const li of doc.querySelectorAll('.ct-item')) {
                const sits = (li.getAttribute('data-sits') || '').split(' ');
                li.hidden = Boolean(key) && !sits.includes(key);
            }
            for (const sec of doc.querySelectorAll('.ct-domain')) {
                sec.hidden = !Array.from(sec.querySelectorAll('.ct-item')).some(li => !li.hidden);
            }
        };
        for (const ch of chips) ch.addEventListener('click', () => apply(ch.getAttribute('data-sit') || ''));
        return apply;
    }

    /** Thumbnails in one batch of signed URLs (300 seconds); a failure leaves the card without a picture. */
    async function signThumbs(doc, config, client) {
        const imgs = Array.from(doc.querySelectorAll('img[data-thumb]'));
        const g = gallery();
        if (!imgs.length || !client || !config.bucket || !g) return 0;
        const names = imgs.map(img => g.objectName(config, img.getAttribute('data-thumb')));
        if (names.some(n => !n)) return 0;
        try {
            const { data, error } = await client.storage.from(config.bucket).createSignedUrls(names, g.SIGN_SECONDS);
            if (error || !Array.isArray(data)) return 0;
            let n = 0;
            data.forEach((row, i) => { if (row && row.signedUrl) { imgs[i].src = row.signedUrl; n += 1; } });
            return n;
        } catch (_) {
            return 0;
        }
    }

    function getClient() {
        try { return root.supabaseClient || (typeof root.getSupabaseClient === 'function' ? root.getSupabaseClient() : null); } catch (_) { return null; }
    }

    async function start(options) {
        const opts = options || {};
        const doc = opts.document || root.document;
        const app = doc.getElementById(opts.mount || 'fg-app');
        const g = gallery();
        try {
            const res = opts.data ? null : await (opts.fetch || root.fetch)(opts.config, { cache: 'no-cache' });
            if (res && !res.ok) throw new Error('config ' + res.status);
            const config = opts.data || await res.json();
            const base = g ? g.localBase(opts.location || root.location) : null;
            app.innerHTML = renderHTML(config, base ? { fileUrl: p => base + p } : {});
            if (config.title) doc.title = config.title + ' | My Student Club';
            bindFilters(doc);
            if (!base && g) {
                g.bind(doc, config, opts);
                await signThumbs(doc, config, opts.client || getClient());
            }
            return config;
        } catch (error) {
            if (app) app.innerHTML = '<div class="ap-card"><p>This page did not load. Check your connection and open it again.</p></div>';
            if (root.console) root.console.error(error);
            return null;
        }
    }

    return Object.freeze({ esc, builderHref, renderHTML, bindFilters, signThumbs, start });
});
