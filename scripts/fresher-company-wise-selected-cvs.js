/**
 * MSC CA Fresher Program: Company-wise Selected CVs (/msc-ca-fresher-program/company-wise-selected-cvs/).
 * A gallery of anonymised CVs of past freshers, each tagged with the company they joined as a first job after CA,
 * with three notes each. Three filters (company, domain, employer type), images only, view only.
 *
 * Everything the student sees about the CVs (the data JSON, every image, the one-file PDF) lives in the programme's
 * private bucket, never in this repo. The page downloads the JSON with the student's own session and signs images in
 * batches for 300 seconds (the bucket's read rule lets only this course's students read). "Open as one file" signs
 * the PDF and opens it in the site's protected reader with no download link.
 * On localhost, ?files=<base path> serves the JSON, images and PDF from a local folder so builders can drive the page.
 *
 * Browser: window.MSCFresherSelectedCvs.start({ bucket, prefix, data }). Node (tests): require(this file).
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherSelectedCvs = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const SIGN_SECONDS = 300;
    const RESIGN_AFTER_MS = 240 * 1000;   // re-sign before a 300-second link runs out
    const OTHER = 'other';

    const esc = value => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const fill = (text, vars) => String(text || '').replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));

    /** A path inside the bucket: relative, no "..", no scheme, no backslash. */
    function safePath(path) {
        const p = String(path || '');
        if (!p || p.startsWith('/') || p.includes('..') || /^[a-z]+:/i.test(p) || p.includes('\\')) return null;
        return p;
    }

    // ------------------------------------------------------------------ state and filters

    const KEYS = ['company', 'domain', 'type'];

    /** Filters from the URL (?company=&domain=&type=), each kept only if the data knows it. */
    function stateFromSearch(search, data) {
        const params = new URLSearchParams(search || '');
        const known = {
            company: new Set((data.filters.companies || []).map(c => c.key).concat(data.filters.otherCompanies ? [OTHER] : [])),
            domain: new Set((data.filters.domains || []).map(d => d.key)),
            type: new Set((data.filters.types || []).map(t => t.key))
        };
        const state = {};
        for (const k of KEYS) {
            const v = params.get(k);
            state[k] = v && known[k].has(v) ? v : '';
        }
        return state;
    }

    /** The query for the filters; on localhost a ?files= folder is kept so a reload still finds the local data. */
    function searchFromState(state, keepFiles) {
        const params = new URLSearchParams();
        if (keepFiles) params.set('files', keepFiles);
        for (const k of KEYS) if (state[k]) params.set(k, state[k]);
        const s = params.toString();
        return s ? '?' + s : '';
    }

    /** The Domain filter matches the job's domain, or the domain the CV is built on when the job does not state one. */
    function inDomain(cv, key) {
        return cv.domain === key || (Array.isArray(cv.builtOn) && cv.builtOn.includes(key));
    }

    function matches(cv, state, skip) {
        if (skip !== 'company' && state.company && cv.companyKey !== state.company) return false;
        if (skip !== 'domain' && state.domain && !inDomain(cv, state.domain)) return false;
        if (skip !== 'type' && state.type && cv.type !== state.type) return false;
        return true;
    }

    function filterCvs(data, state) {
        return (data.cvs || []).filter(cv => matches(cv, state || {}));
    }

    /** Options of one filter with the count each would show given the other two filters. */
    function optionsFor(data, state, key) {
        const rest = (data.cvs || []).filter(cv => matches(cv, state, key));
        const count = test => rest.filter(test).length;
        if (key === 'company') {
            const list = (data.filters.companies || []).map(c => ({ key: c.key, label: c.label, count: count(cv => cv.companyKey === c.key) }));
            if (data.filters.otherCompanies) list.push({ key: OTHER, label: data.labels.otherCompanies, count: count(cv => cv.companyKey === OTHER) });
            return list;
        }
        const src = key === 'domain' ? data.filters.domains : data.filters.types;
        return (src || []).map(o => ({ key: o.key, label: o.label, count: count(cv => (key === 'domain' ? inDomain(cv, o.key) : cv.type === o.key)) }));
    }

    // ------------------------------------------------------------------ rendering (strings; no HTML from the JSON)

    function tagLine(cv, labels) {
        return [cv.role, cv.domainName, cv.typeName, fill(labels.joined, { year: cv.year })].filter(Boolean).join(' · ');
    }

    function personLine(cv, labels) {
        const built = Array.isArray(cv.builtOnNames) && cv.builtOnNames.length ? fill(labels.builtOn, { domains: cv.builtOnNames.join(', ') }) : '';
        return [cv.firm ? fill(labels.firm, { firm: cv.firm }) : '', built, cv.moved ? labels.moved : '', cv.attempts, cv.keptOn ? labels.keptOn : '']
            .filter(Boolean).join(' · ');
    }

    function renderSelect(data, state, key, allLabel) {
        const opts = optionsFor(data, state, key);
        const label = data.labels[key];
        const out = [`<label class="scv-field"><span>${esc(label)}</span><select data-filter="${key}" aria-label="${esc(label)}">`,
            `<option value="">${esc(allLabel)}</option>`];
        for (const o of opts) {
            const disabled = o.count === 0 && state[key] !== o.key ? ' disabled' : '';
            out.push(`<option value="${esc(o.key)}"${state[key] === o.key ? ' selected' : ''}${disabled}>${esc(o.label)} (${o.count})</option>`);
        }
        out.push('</select></label>');
        return out.join('');
    }

    function renderShell(data) {
        const L = data.labels;
        return [
            '<div class="ap-hero scv-hero">',
            `<h1 class="ap-title">Company-wise <span class="ap-mark">Selected CVs</span></h1>`,
            `<p class="ap-lede">${esc(data.lead)}</p>`,
            `<p class="scv-stats">${esc(fill(data.stats, { cvs: data.counts.cvs, companies: data.counts.companies }))}</p>`,
            '</div>',
            '<section class="scv-filters ap-card" aria-label="Filters"></section>',
            '<div class="scv-bar"><p class="scv-count" role="status"></p>',
            `<button type="button" class="ap-btn is-secondary scv-clear" hidden>${esc(L.clear)}</button>`,
            `<button type="button" class="ap-btn scv-file">${esc(L.file)}</button></div>`,
            '<p class="scv-error" role="alert" hidden></p>',
            '<ol class="scv-grid"></ol>',
            '<section class="scv-viewer" hidden aria-modal="true" role="dialog" aria-label="CV"></section>'
        ].join('\n');
    }

    function renderFilters(data, state) {
        const L = data.labels;
        return renderSelect(data, state, 'company', L.allCompanies)
            + renderSelect(data, state, 'domain', L.allDomains)
            + renderSelect(data, state, 'type', L.allTypes);
    }

    function renderCard(cv, labels) {
        return `<li class="scv-card"><button type="button" class="scv-open" data-cv="${esc(cv.id)}" aria-label="${esc(cv.company)}: ${esc(tagLine(cv, labels))}">`
            + `<span class="scv-thumb"><img data-src="${esc(cv.thumb)}" alt="" draggable="false" loading="lazy" width="380" height="537"></span>`
            + `<span class="scv-co">${esc(cv.company)}</span>`
            + `<span class="scv-tags">${esc([cv.role, cv.domainName].filter(Boolean).join(' · ') || cv.typeName)}</span>`
            + (cv.role || cv.domainName ? `<span class="scv-sub">${esc(cv.named ? cv.typeName : fill(labels.joined, { year: cv.year }))}</span>` : '')
            + `<span class="scv-person">${esc(personLine(cv, labels))}</span>`
            + '</button></li>';
    }

    function renderGrid(data, list) {
        if (!list.length) return `<li class="scv-none ap-card">${esc(data.labels.none)}</li>`;
        return list.map(cv => renderCard(cv, data.labels)).join('');
    }

    function renderViewer(data, cv, list) {
        const L = data.labels;
        const i = list.findIndex(x => x.id === cv.id);
        const prev = i > 0 ? list[i - 1] : null;
        const next = i >= 0 && i < list.length - 1 ? list[i + 1] : null;
        const notes = [['s', L.s], ['f', L.f], ['c', L.c]]
            .map(([k, lab]) => `<div class="scv-note scv-note-${k}"><p class="scv-note-label">${esc(lab)}</p><p>${esc(cv.notes[k])}</p></div>`).join('');
        // Tap a page to zoom it (2.5x inside its own scrolling frame); the shield over the picture takes the tap.
        const pages = cv.pages.map((p, n) => `<figure class="scv-page"><div class="scv-zoom"><img data-src="${esc(p)}" alt="${esc(fill(L.page, { n: n + 1 }))}" draggable="false"><button type="button" class="scv-shield" aria-label="${esc(L.zoom)}" aria-pressed="false"></button></div></figure>`).join('')
            + `<p class="scv-zoom-hint">${esc(L.zoomHint)}</p>`;
        return [
            '<div class="scv-vbar">',
            `<button type="button" class="ap-btn is-secondary scv-back">${esc(L.back)}</button>`,
            `<span class="scv-pos">${i + 1} / ${list.length}</span>`,
            '</div>',
            '<div class="scv-vbody">',
            '<div class="scv-vhead">',
            `<h2 class="scv-vco">${esc(cv.company)}</h2>`,
            `<p class="scv-vtags">${esc(tagLine(cv, L))}</p>`,
            `<p class="scv-vperson">${esc(personLine(cv, L))}</p>`,
            '</div>',
            `<div class="scv-notes">${notes}</div>`,
            `<div class="scv-pages">${pages}</div>`,
            '</div>',
            '<div class="scv-vnav">',
            prev ? `<button type="button" class="ap-btn is-secondary scv-go" data-cv="${esc(prev.id)}">${esc(L.prev)}</button>` : '<span></span>',
            next ? `<button type="button" class="ap-btn scv-go" data-cv="${esc(next.id)}">${esc(L.next)}</button>` : '<span></span>',
            '</div>'
        ].join('\n');
    }

    // ------------------------------------------------------------------ files: signed (bucket) or local (?files=)

    function isLocalHost(hostname) {
        return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
    }

    function localBase(loc) {
        try {
            if (!loc || !isLocalHost(loc.hostname)) return null;
            const base = new URLSearchParams(loc.search || '').get('files');
            if (!base || !/^\/[\w\-./]*$/.test(base) || base.startsWith('//') || base.includes('..')) return null;
            return base.endsWith('/') ? base : base + '/';
        } catch (_) { return null; }
    }

    function getClient() {
        try { return root.supabaseClient || (typeof root.getSupabaseClient === 'function' ? root.getSupabaseClient() : null); } catch (_) { return null; }
    }

    /**
     * The file source: { url(paths) -> Promise<{path: url}>, json(name) -> Promise<data> }.
     * Bucket mode signs in one batch and remembers each link for four minutes.
     */
    function makeSource(opts) {
        const base = opts.base;
        if (base) {
            const fetchImpl = opts.fetch || root.fetch;
            return {
                local: true,
                async urls(paths) { const out = {}; for (const p of paths) { const s = safePath(p); if (s) out[p] = base + s; } return out; },
                async json(name) { const r = await fetchImpl(base + name, { cache: 'no-cache' }); if (!r.ok) throw new Error('data ' + r.status); return r.json(); }
            };
        }
        const cache = new Map();
        const now = opts.now || (() => Date.now());
        return {
            local: false,
            async urls(paths) {
                const client = opts.client || getClient();
                const out = {}, need = [];
                for (const p of paths) {
                    const s = safePath(p);
                    if (!s) continue;
                    const hit = cache.get(s);
                    if (hit && now() - hit.at < RESIGN_AFTER_MS) out[p] = hit.url; else need.push(s);
                }
                if (need.length && client) {
                    try {
                        const { data, error } = await client.storage.from(opts.bucket)
                            .createSignedUrls(need.map(s => opts.prefix + s), SIGN_SECONDS);
                        if (!error && Array.isArray(data)) {
                            for (const row of data) {
                                if (!row || !row.signedUrl || row.error) continue;
                                const rel = String(row.path || '').slice(opts.prefix.length);
                                cache.set(rel, { url: row.signedUrl, at: now() });
                                out[rel] = row.signedUrl;
                            }
                        }
                    } catch (_) { /* the caller shows what did not load */ }
                }
                return out;
            },
            async json(name) {
                const client = opts.client || getClient();
                if (!client) throw new Error('no client');
                const { data, error } = await client.storage.from(opts.bucket).download(opts.prefix + name);
                if (error || !data) throw new Error('data');
                return JSON.parse(await data.text());
            }
        };
    }

    /** The protected reader for the one-file PDF: never a download link. */
    function readerUrl(fileUrl, title) {
        return `/ca-resource/?pdf=${encodeURIComponent(fileUrl)}&title=${encodeURIComponent(title || '')}`;
    }

    // ------------------------------------------------------------------ the app

    async function fillImages(scope, source) {
        const imgs = Array.from(scope.querySelectorAll('img[data-src]'));
        if (!imgs.length) return;
        const urls = await source.urls(imgs.map(i => i.getAttribute('data-src')));
        for (const img of imgs) {
            const u = urls[img.getAttribute('data-src')];
            if (!u) continue;
            const path = img.getAttribute('data-src');
            img.setAttribute('data-path', path);
            img.removeAttribute('data-src');
            if (img.addEventListener) img.addEventListener('error', () => {
                img.setAttribute('data-src', path);
                img.removeAttribute('src');
                const tries = Number(img.getAttribute('data-tries') || 0);
                if (tries < 1 && typeof setTimeout === 'function') {   // one quiet retry; after that a tap retries
                    img.setAttribute('data-tries', String(tries + 1));
                    setTimeout(() => fillImages(img.parentNode, source), 1500);
                }
            }, { once: true });
            img.src = u;
        }
    }

    function createApp(doc, data, source, opts) {
        const o = opts || {};
        const win = o.window || doc.defaultView || root;
        const app = doc.getElementById(o.mount || 'scv-app');
        app.innerHTML = renderShell(data);
        const $ = sel => app.querySelector(sel);
        const filters = $('.scv-filters'), grid = $('.scv-grid'), count = $('.scv-count'), viewer = $('.scv-viewer');
        const errorBox = $('.scv-error'), clearBtn = $('.scv-clear');
        let state = stateFromSearch(win.location && win.location.search, data);
        let list = filterCvs(data, state);
        let openId = null, lastFocus = null;

        const showError = text => { errorBox.textContent = text; errorBox.hidden = !text; };

        function draw() {
            list = filterCvs(data, state);
            filters.innerHTML = renderFilters(data, state);
            grid.innerHTML = renderGrid(data, list);
            count.textContent = list.length === 1 ? data.labels.showingOne : fill(data.labels.showing, { n: list.length });
            clearBtn.hidden = !KEYS.some(k => state[k]);
            return fillImages(grid, source);
        }

        const filesParam = (() => { const b = localBase(win.location); return b ? b.replace(/\/$/, '') + '/' : ''; })();

        function writeUrl(hash) {
            try {
                const url = win.location.pathname + searchFromState(state, filesParam) + (hash ? '#' + hash : '');
                win.history.replaceState(null, '', url);
            } catch (_) { /* file:// or a sandbox */ }
        }

        async function open(id, push) {
            const cv = data.cvs.find(x => x.id === id);
            if (!cv) return;
            if (!list.some(x => x.id === id)) list = data.cvs.slice();   // a deep link outside the filters
            if (!openId) lastFocus = doc.activeElement;
            openId = id;
            viewer.innerHTML = renderViewer(data, cv, list);
            viewer.hidden = false;
            doc.body.classList.add('scv-viewing');
            try { viewer.scrollTop = 0; } catch (_) { /* jsdom */ }
            if (push) { try { win.history.pushState({ scv: id }, '', win.location.pathname + searchFromState(state, filesParam) + '#' + id); } catch (_) { /* sandbox */ } }
            else writeUrl(id);
            const back = viewer.querySelector('.scv-back');
            if (back && back.focus) back.focus();
            await fillImages(viewer, source);
            const missing = viewer.querySelectorAll('img[data-src]').length;
            if (missing) showError(data.labels.imgFailed);
        }

        /** Fit-width and 2.5x, keeping the tapped point under the finger. */
        function toggleZoom(fig, shield, event) {
            const on = !fig.classList.contains('is-zoomed');
            const rect = fig.getBoundingClientRect ? fig.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
            const fx = rect.width ? ((event.clientX || 0) - rect.left) / rect.width : 0;
            const fy = rect.height ? ((event.clientY || 0) - rect.top) / rect.height : 0;
            fig.classList.toggle('is-zoomed', on);
            shield.setAttribute('aria-pressed', on ? 'true' : 'false');
            if (on) { try { fig.scrollLeft = fx * fig.scrollWidth - rect.width / 2; fig.scrollTop = fy * fig.scrollHeight - rect.height / 2; } catch (_) { /* jsdom */ } }
        }

        function close(fromHistory) {
            if (!openId) return;
            openId = null;
            viewer.hidden = true;
            viewer.innerHTML = '';
            doc.body.classList.remove('scv-viewing');
            if (!fromHistory) writeUrl('');
            if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (_) { /* gone */ } }
        }

        app.addEventListener('change', event => {
            const sel = event.target.closest && event.target.closest('select[data-filter]');
            if (!sel) return;
            state = Object.assign({}, state, { [sel.getAttribute('data-filter')]: sel.value });
            writeUrl('');
            draw();
        });

        app.addEventListener('click', async event => {
            const t = event.target;
            const card = t.closest && t.closest('[data-cv]');
            if (card) { event.preventDefault(); await open(card.getAttribute('data-cv'), !openId); return; }
            if (t.closest && t.closest('.scv-back')) {
                if (win.history && win.history.state && win.history.state.scv) { try { win.history.back(); return; } catch (_) { /* fall through */ } }
                close(false); return;
            }
            if (t.closest && t.closest('.scv-clear')) { state = { company: '', domain: '', type: '' }; writeUrl(''); await draw(); return; }
            if (t.closest && t.closest('.scv-file')) {
                const tab = typeof win.open === 'function' ? win.open('', '_blank') : null;   // inside the tap, or phones block it
                const urls = await source.urls([data.file]);
                const u = urls[data.file];
                if (!u) { if (tab) { try { tab.close(); } catch (_) { /* closed */ } } showError(data.labels.failed); return; }
                showError('');
                const target = readerUrl(source.local ? new URL(u, win.location.href).href : u, data.title);
                if (tab) { try { tab.opener = null; } catch (_) { /* cross-origin */ } tab.location.href = target; } else win.location.href = target;
                return;
            }
            const fig = t.closest && t.closest('.scv-page');
            if (fig && fig.querySelector('img[data-src]')) {   // a page that did not load: tap to try again
                await fillImages(fig, source); if (!viewer.querySelector('img[data-src]')) showError(''); return;
            }
            const shield = t.closest && t.closest('.scv-shield');
            if (fig && shield) toggleZoom(fig, shield, event);
        });

        // View only: no save menu, no drag-out on the CV pictures.
        app.addEventListener('contextmenu', event => { if (event.target.closest && event.target.closest('.scv-thumb, .scv-page')) event.preventDefault(); });
        app.addEventListener('dragstart', event => { if (event.target.tagName === 'IMG') event.preventDefault(); });

        doc.addEventListener('keydown', event => {
            if (!openId) return;
            if (event.key === 'Escape') { close(false); return; }
            const i = list.findIndex(x => x.id === openId);
            if (event.key === 'ArrowRight' && i < list.length - 1) open(list[i + 1].id, false);
            if (event.key === 'ArrowLeft' && i > 0) open(list[i - 1].id, false);
        });
        if (win.addEventListener) {
            win.addEventListener('popstate', () => {
                const id = String(win.location.hash || '').slice(1);
                if (id && data.cvs.some(x => x.id === id)) open(id, false); else close(true);
            });
        }

        const ready = draw().then(() => {
            const id = String((win.location && win.location.hash) || '').slice(1);
            if (id && data.cvs.some(x => x.id === id)) return open(id, false);
            return null;
        });
        return { ready, get state() { return state; }, get list() { return list; }, open, close, draw };
    }

    async function start(options) {
        const opts = options || {};
        const doc = opts.document || root.document;
        const app = doc.getElementById(opts.mount || 'scv-app');
        const base = localBase(opts.location || root.location);
        const source = opts.source || makeSource({ base, bucket: opts.bucket, prefix: opts.prefix || '', client: opts.client, fetch: opts.fetch });
        try {
            const data = opts.data || await source.json(opts.dataFile || 'company-wise-selected-cvs.json');
            if (data.title) doc.title = data.title + ' | My Student Club';
            const ctl = createApp(doc, data, source, opts);
            await ctl.ready;
            return ctl;
        } catch (error) {
            if (app) app.innerHTML = '<div class="ap-card"><p>The CVs did not load. Check your connection and open the page again.</p></div>';
            if (root.console) root.console.error(error);
            return null;
        }
    }

    return Object.freeze({
        SIGN_SECONDS, OTHER, esc, fill, safePath, stateFromSearch, searchFromState, filterCvs, optionsFor, inDomain,
        tagLine, personLine, renderShell, renderFilters, renderGrid, renderViewer, localBase, makeSource, readerUrl,
        createApp, start
    });
});
