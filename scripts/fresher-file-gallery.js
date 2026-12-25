/**
 * MSC CA Fresher Program: a gallery page of single files (each with View and Download Word), driven by one JSON.
 * Used by Cover Letters (/msc-ca-fresher-program/cover-letters/); written to be reused by any gallery of single files
 * (CV Templates) with its own JSON beside its own page. Nothing about one gallery is in this script.
 *
 * Files live in a private bucket. On a tap the page signs one file for 300 seconds with the student's own session
 * (the bucket's read rule lets only this course's students read), then opens it (View) or downloads it (Download Word).
 * On localhost, ?files=<base url> serves the files from a folder instead, so builders can drive the page offline.
 *
 * Config (JSON): { title, kicker, heading, lead, situations:[{where,is,do,before}], story:{label,text}, paras:[text],
 *   cards:[{title, lead, steps:[{label,text}], copy:{label,text}, sticky:{label,text}}],
 *   listTitle, listNote, labels:{view,download,where,is,do,copy,copied}, bucket, prefix, catalogue:{label,note,file},
 *   items:[{n,title,tag,use,view,download,downloadName}], closing:{label,text} }
 * situations[].before: a short label shown above that row (e.g. "Otherwise"). cards[].copy: a text block with a Copy
 * button (the browser's clipboard).
 * Every string is plain text (escaped here); no HTML comes from the JSON.
 *
 * Browser: window.MSCFresherFileGallery.start({ config: '<url of the JSON>' }).
 * Node (tests): require('./scripts/fresher-file-gallery.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherFileGallery = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const SIGN_SECONDS = 300;
    const esc = value => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    /** A file path inside the bucket: no leading slash, no "..", no scheme. */
    function safePath(path) {
        const p = String(path || '');
        if (!p || p.startsWith('/') || p.includes('..') || /^[a-z]+:/i.test(p) || p.includes('\\')) return null;
        return p;
    }

    function objectName(config, path) {
        const p = safePath(path);
        if (!p) return null;
        return String(config.prefix || '') + p;
    }

    /** The whole page as an HTML string (also used to write the offline preview). */
    function renderHTML(config, opts) {
        const c = config || {};
        const o = opts || {};
        const labels = Object.assign({ view: 'View', download: 'Download Word', where: 'Where you apply', is: 'The letter is', do: 'What I’d do', copy: 'Copy', copied: 'Copied' }, c.labels || {});
        const href = path => (o.fileUrl ? o.fileUrl(path) : '#');
        const linkAttrs = (path, kind, name) => o.fileUrl
            ? `href="${esc(href(path))}"${kind === 'download' ? ` download="${esc(name || '')}"` : ' target="_blank" rel="noopener"'}`
            : `href="#" data-file="${esc(path)}" data-kind="${esc(kind)}"${name ? ` data-name="${esc(name)}"` : ''}`;
        const out = [];
        out.push('<section class="fg-guide ap-card">');
        if (c.kicker) out.push(`<p class="fg-kicker">${esc(c.kicker)}</p>`);
        out.push(`<h1 class="fg-h1">${esc(c.heading || c.title)}</h1>`);
        if (c.lead) out.push(`<p class="fg-lead">${esc(c.lead)}</p>`);
        if (Array.isArray(c.situations) && c.situations.length) {
            out.push('<ul class="fg-sits">');
            for (const s of c.situations) {
                if (s.before) out.push(`<li class="fg-sit-label">${esc(s.before)}</li>`);
                out.push(`<li><p class="fg-where">${esc(s.where)}</p><p class="fg-is"><span>${esc(labels.is)}</span> ${esc(s.is)}</p><p class="fg-do"><span>${esc(labels.do)}</span> ${esc(s.do)}</p></li>`);
            }
            out.push('</ul>');
        }
        if (c.story) out.push(`<div class="fg-sticky"><strong>${esc(c.story.label)}</strong> ${esc(c.story.text)}</div>`);
        for (const p of c.paras || []) out.push(`<p class="fg-p">${esc(p)}</p>`);
        out.push('</section>');

        (c.cards || []).forEach((card, ci) => {
            out.push('<section class="fg-guide fg-card ap-card">');
            out.push(`<h2 class="fg-h2">${esc(card.title)}</h2>`);
            if (card.lead) out.push(`<p class="fg-p">${esc(card.lead)}</p>`);
            if (Array.isArray(card.steps) && card.steps.length) {
                out.push('<ol class="fg-steps">');
                for (const st of card.steps) out.push(`<li><strong>${esc(st.label)}</strong> ${esc(st.text)}</li>`);
                out.push('</ol>');
            }
            if (card.copy) {
                out.push(`<p class="fg-copy-label">${esc(card.copy.label)}</p>`
                    + `<p class="fg-copytext" id="fg-copy-${ci}">${esc(card.copy.text)}</p>`
                    + `<p class="fg-actions fg-copy-row"><button type="button" class="ap-btn is-secondary fg-copy" data-copy="fg-copy-${ci}">${esc(labels.copy)}</button></p>`);
            }
            if (card.sticky) out.push(`<div class="fg-sticky"><strong>${esc(card.sticky.label)}</strong> ${esc(card.sticky.text)}</div>`);
            out.push('</section>');
        });

        out.push('<section class="fg-list" aria-labelledby="fg-list-title">');
        out.push(`<h2 class="fg-h2" id="fg-list-title">${esc(c.listTitle || '')}</h2>`);
        if (c.listNote) out.push(`<p class="fg-note">${esc(c.listNote)}</p>`);
        out.push('<ol class="fg-items">');
        for (const it of c.items || []) {
            out.push(`<li class="fg-item ap-card" id="item-${esc(it.n)}">`
                + `<p class="fg-num">${esc(it.n)}</p>`
                + '<div class="fg-body">'
                + `<h3 class="fg-title">${esc(it.title)}</h3>`
                + (it.tag ? `<p class="fg-tag">${esc(it.tag)}</p>` : '')
                + (it.use ? `<p class="fg-use">${esc(it.use)}</p>` : '')
                + '<p class="fg-actions">'
                + `<a class="ap-btn is-secondary fg-view" ${linkAttrs(it.view, 'view')}>${esc(labels.view)}</a>`
                + `<a class="ap-btn fg-download" ${linkAttrs(it.download, 'download', it.downloadName)}>${esc(labels.download)}</a>`
                + '</p></div></li>');
        }
        out.push('</ol></section>');

        if (c.catalogue && c.catalogue.file) {
            out.push('<section class="fg-catalogue ap-card">'
                + `<p><strong>${esc(c.catalogue.label)}</strong>${c.catalogue.note ? ` <span>${esc(c.catalogue.note)}</span>` : ''}</p>`
                + `<p class="fg-actions"><a class="ap-btn is-secondary fg-view" ${linkAttrs(c.catalogue.file, 'view')}>${esc(labels.view)}</a></p>`
                + '</section>');
        }
        if (c.closing) out.push(`<div class="fg-sticky fg-closing"><strong>${esc(c.closing.label)}</strong> ${esc(c.closing.text)}</div>`);
        out.push('<p class="fg-error" role="alert" hidden></p>');
        return out.join('\n');
    }

    function getClient() {
        try { return root.supabaseClient || (typeof root.getSupabaseClient === 'function' ? root.getSupabaseClient() : null); } catch (_) { return null; }
    }

    /** A signed URL for one object, or null. kind 'download' asks for an attachment under the given name. */
    async function sign(client, config, path, kind, name) {
        const object = objectName(config, path);
        if (!client || !object || !config.bucket) return null;
        const options = kind === 'download' ? { download: name || true } : undefined;
        try {
            const { data, error } = await client.storage.from(config.bucket).createSignedUrl(object, SIGN_SECONDS, options);
            if (error || !data || !data.signedUrl) return null;
            return data.signedUrl;
        } catch (_) {
            return null;
        }
    }

    function isLocalHost(hostname) {
        return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
    }

    /** ?files=<base> on localhost only: direct links to a local folder (builders). */
    function localBase(loc) {
        try {
            if (!loc || !isLocalHost(loc.hostname)) return null;
            const base = new URLSearchParams(loc.search || '').get('files');
            if (!base || !/^\/[\w\-./]*$/.test(base)) return null;
            return base.endsWith('/') ? base : base + '/';
        } catch (_) { return null; }
    }

    /** Copy buttons: the text of the element named in data-copy, to the clipboard. */
    function bindCopy(doc, deps) {
        const d = deps || {};
        const win = d.window || root;
        const labels = Object.assign({ copy: 'Copy', copied: 'Copied' }, (d.config && d.config.labels) || {});
        doc.addEventListener('click', async event => {
            const b = event.target && event.target.closest ? event.target.closest('button[data-copy]') : null;
            if (!b) return;
            const box = doc.getElementById(b.getAttribute('data-copy'));
            if (!box) return;
            const text = box.textContent;
            let ok = false;
            try {
                if (win.navigator && win.navigator.clipboard && win.navigator.clipboard.writeText) {
                    await win.navigator.clipboard.writeText(text);
                    ok = true;
                }
            } catch (_) { ok = false; }
            if (!ok) {
                // No clipboard (an old WebView): select the text so a long press copies it.
                try {
                    const range = doc.createRange();
                    range.selectNodeContents(box);
                    const sel = win.getSelection();
                    sel.removeAllRanges();
                    sel.addRange(range);
                } catch (_) { /* nothing more to do */ }
            }
            b.textContent = ok ? labels.copied : labels.copy;
            if (ok && typeof win.setTimeout === 'function') win.setTimeout(() => { b.textContent = labels.copy; }, 2000);
        });
    }

    function bind(doc, config, deps) {
        const d = deps || {};
        const win = d.window || root;
        const errorBox = doc.querySelector('.fg-error');
        const showError = text => {
            if (!errorBox) return;
            errorBox.textContent = text;
            errorBox.hidden = false;
        };
        doc.addEventListener('click', async event => {
            const a = event.target && event.target.closest ? event.target.closest('a[data-file]') : null;
            if (!a) return;
            event.preventDefault();
            if (a.getAttribute('aria-busy') === 'true') return;
            const kind = a.getAttribute('data-kind');
            const path = a.getAttribute('data-file');
            const name = a.getAttribute('data-name') || '';
            // Open the tab inside the tap, before the network call, or a phone browser blocks it.
            const tab = kind === 'view' && typeof win.open === 'function' ? win.open('', '_blank') : null;
            a.setAttribute('aria-busy', 'true');
            const url = await sign(d.client || getClient(), config, path, kind, name);
            a.removeAttribute('aria-busy');
            if (!url) {
                if (tab) { try { tab.close(); } catch (_) { /* already closed */ } }
                showError((config.messages && config.messages.failed) || 'That file did not open. Check your connection and tap again.');
                return;
            }
            if (errorBox) errorBox.hidden = true;
            if (tab) {
                try { tab.opener = null; } catch (_) { /* cross-origin */ }
                tab.location.href = url;
            } else {
                win.location.href = url;
            }
        });
    }

    async function loadConfig(url, fetchImpl) {
        const res = await (fetchImpl || root.fetch)(url, { cache: 'no-cache' });
        if (!res.ok) throw new Error('config ' + res.status);
        return res.json();
    }

    async function start(options) {
        const opts = options || {};
        const doc = opts.document || root.document;
        const app = doc.getElementById(opts.mount || 'fg-app');
        try {
            const config = opts.data || await loadConfig(opts.config, opts.fetch);
            const base = localBase(opts.location || root.location);
            const html = renderHTML(config, base ? { fileUrl: p => base + p } : {});
            app.innerHTML = html;
            if (config.title) doc.title = config.title + ' | My Student Club';
            if (!base) bind(doc, config, opts);
            bindCopy(doc, Object.assign({ config }, opts));
            return config;
        } catch (error) {
            if (app) app.innerHTML = '<div class="ap-card"><p>This page did not load. Check your connection and open it again.</p></div>';
            if (root.console) root.console.error(error);
            return null;
        }
    }

    return Object.freeze({ SIGN_SECONDS, esc, safePath, objectName, renderHTML, sign, bind, bindCopy, localBase, start });
});
