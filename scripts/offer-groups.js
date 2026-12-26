/**
 * /offer-groups: a signed-in student shares their offer letter once and, when it is verified, gets the WhatsApp
 * group for their company. With no company group yet, the offer-verify Worker emails them when one is added.
 *
 * The company is picked from a type-and-pick list: MSC's names (and their old or legal spellings), names the team has
 * approved (RPC offer_company_list) and the CA firms of the review portal (RPC search_firms). A company on none of them
 * can be added by the student; the team approves or merges it on /admin-offer-groups, without holding the student.
 *
 * Status comes from the Supabase RPC my_offer_status() (migration 202610310001_offer_groups.sql). The letter goes to
 * the offer-verify Worker:
 *   POST https://offer.mystudentclub.com/verify   Authorization: Bearer <Supabase access token>
 *   { category, company, city, domain, joining_date, name, confirm: true, pages: [base64 JPEG], text,
 *     file: { name, type, data } | null, encrypted }
 *   → { ok: true, status: 'verified', name, company, city, groups, has_company_group }
 *   → { ok: true, status: 'review', message } | { ok: true, status: 'rejected', code, message, tries_left_today }
 *   → { ok: false, error, message, field? }
 * PDFs are drawn to JPEG pages here (pdf.js), so locked PDFs and scans work the same as screenshots.
 *
 * After the one-time warning and before the letter is sent, the student answers "help the next student", one question
 * per screen: the interview questions they were asked, HR contacts (forwarded as WhatsApp contact cards to the desk),
 * and a tick to pass on vacancies. Those go to the RPC
 * save_offer_insights() (migration 202611170001_offer_insights.sql) first; only then is the letter checked.
 */
(function (global) {
    'use strict';

    var VERIFY_URL = 'https://offer.mystudentclub.com/verify';
    var MAX_FILE_BYTES = 10 * 1024 * 1024;
    var MAX_PAGES = 4;
    var PAGE_WIDTH = 1400;
    var CATEGORIES = [
        { id: 'articleship', label: 'Articleship', domains: 'Articleship Jobs' },
        { id: 'industrial-training', label: 'Industrial Training', domains: 'Industrial Training Job Portal' },
        { id: 'ca-fresher', label: 'CA Fresher', domains: 'Fresher Jobs' },
        { id: 'semi-qualified', label: 'Semi Qualified CA', domains: 'Semi Qualified Jobs' }
    ];
    var GROUP_LINK = /^https:\/\/(chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}|(www\.)?whatsapp\.com\/channel\/[A-Za-z0-9]{10,40})\/?(\?[A-Za-z0-9_=&.-]*)?$/;
    var REVIEW_REASONS = {
        company_unclear: 'we could not clearly match the letter to the company',
        name_mismatch: 'the name on the letter is different from the name on your MSC account',
        not_clearly_an_offer: 'the document does not clearly read as an offer',
        needs_human: 'our checker could not finish on its own'
    };

    // ---- small helpers (exported for tests) ----

    function titleCase(s) {
        return String(s || '').toLowerCase().replace(/(^|[\s.'-])([a-z])/g, function (m, a, b) { return a + b.toUpperCase(); });
    }

    /** "ASHA R. VERMA" → "Asha"; the first word people are called by. */
    function firstName(name) {
        var parts = String(name || '').trim().split(/\s+/).filter(function (p) { return p.replace(/\W/g, '').length > 1; });
        var first = parts[0] || String(name || '').trim();
        return first === first.toUpperCase() || first === first.toLowerCase() ? titleCase(first) : first;
    }

    /** Padam's message, as paragraphs. CA Freshers already have the prefix, so their middle line is different. */
    function successMessage(name, category) {
        var middle = category === 'ca-fresher'
            ? 'Please let us know in case of any future vacancies in your organisation. Enjoy your tenure, work hard and keep growing.'
            : 'Please let us know in case of any future vacancies in your organisation. Manage your studies well, enjoy your tenure, work hard and soon come back with the beautiful two-letter prefix as a CA Fresher.';
        return [
            'Congratulations ' + firstName(name) + '! All your efforts paid off well. Have the best of time ahead!!',
            'Hope we were able to add a bit of value in your journey.',
            middle,
            'Congratulations again. Looking forward to like, comment and repost your joining post.'
        ];
    }

    var aliasKey = function (s) { return String(s || '').toLowerCase().replace(/[ēé]/g, 'e').replace(/[^a-z0-9]+/g, ' ').trim(); };

    /** The MSC spelling of a company ("deloitte haskins & sells llp" → "Deloitte"); the typed text when unknown. */
    function snapCompany(value, data) {
        var text = String(value || '').replace(/\s+/g, ' ').trim();
        if (!text || !data) return text;
        var hit = data.aliases[aliasKey(text)] || data.aliases[aliasKey(text.replace(/&/g, ' and '))];
        if (hit) return hit;
        var bare = text.replace(/\b(private|pvt|limited|ltd|llp|inc|corporation|co)\b\.?/gi, ' ').replace(/[\s,.&-]+$/, '').replace(/\s+and$/i, '').replace(/\s+/g, ' ').trim();
        return data.aliases[aliasKey(bare)] || text;
    }

    function snapCity(value, data) {
        var text = String(value || '').replace(/\s+/g, ' ').trim();
        if (!text || !data) return text;
        return data.cityAliases[aliasKey(text)] || text;
    }

    var SUFFIX = /\s+(private limited|pvt ?ltd|pvt limited|private ltd|limited|ltd|llp|inc|incorporated|plc|company|co)$/;
    var nameWords = function (s) { return aliasKey(s).replace(/\band\b/g, ' ').replace(/\s+/g, ' ').trim(); };

    /** Same rules as SQL offer_company_key(): two spellings with one key are one company. */
    function companyKey(name) {
        var s = nameWords(name);
        for (var i = 0; i < 3 && SUFFIX.test(s); i++) s = s.replace(SUFFIX, '');
        return s;
    }

    /** The listed spelling of a company, or '' when it is on no list. `extra`: approved names and CA firms. */
    function listedCompany(value, data, extra) {
        var key = companyKey(snapCompany(value, data));
        var all = ((data && data.companies) || []).concat(extra || []);
        for (var i = 0; key && i < all.length; i++) if (companyKey(all[i]) === key) return all[i];
        return '';
    }

    /** Up to 8 listed companies for what is typed, best first. Old and legal spellings find the MSC name. */
    function matchCompanies(query, data, extra) {
        var typed = nameWords(query);
        if (typed.length < 2) return [];
        var parts = typed.split(' ');
        var exact = companyKey(snapCompany(query, data));
        var hit = function (text) {
            var words = nameWords(text).split(' ');
            return parts.every(function (p) { return words.some(function (w) { return w.indexOf(p) === 0; }); });
        };
        var found = {};
        var add = function (name, score) {
            var key = companyKey(name);
            if (!key) return;
            if (key === exact) score = 0;
            if (!found[key]) found[key] = { name: name, score: score };
            else if (score < found[key].score) found[key].score = score;
        };
        ((data && data.companies) || []).concat(extra || []).forEach(function (raw) {
            var name = snapCompany(raw, data);
            if (companyKey(name) === exact) add(name, 0);
            else if (hit(name) || hit(raw)) add(name, nameWords(name).indexOf(typed) === 0 ? 1 : 2);
        });
        Object.keys((data && data.aliases) || {}).forEach(function (alias) { if (hit(alias)) add(data.aliases[alias], 3); });
        return Object.keys(found).map(function (k) { return found[k]; })
            .sort(function (a, b) { return a.score - b.score || a.name.length - b.name.length || a.name.localeCompare(b.name); })
            .slice(0, 8).map(function (f) { return f.name; });
    }

    function safeGroups(groups) {
        return (Array.isArray(groups) ? groups : []).filter(function (g) { return g && GROUP_LINK.test(String(g.url || '')); });
    }

    function todayIso(now) {
        var d = now || new Date();
        return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    }

    function addDays(iso, days) {
        var d = new Date(iso + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() + days);
        return d.toISOString().slice(0, 10);
    }

    function el(tag, attrs, children) {
        var node = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) {
            if (k === 'text') node.textContent = attrs[k];
            else if (k === 'class') node.className = attrs[k];
            else node.setAttribute(k, attrs[k]);
        });
        (children || []).forEach(function (c) { if (c) node.append(c); });
        return node;
    }

    function bytesToBase64(bytes) {
        var chunks = [];
        for (var i = 0; i < bytes.length; i += 0x8000) chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)));
        return btoa(chunks.join(''));
    }

    function canvasToBase64(canvas) {
        return canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
    }

    // ---- the company dropdown ----

    /**
     * Type-and-pick under a company input. o.lists() → [offer-companies.json, other listed names]; o.search(q) may fetch
     * more names; o.addLabel(q) words the "add as new" row (leave it out to offer listed names only); o.onPick(name,
     * isNew) hears every change. Returns the element to place where the input would go.
     */
    function companyPicker(input, o) {
        var list = el('ul', { class: 'og-suggest', id: input.id + '-list', role: 'listbox', hidden: '' });
        var rows = [];
        var active = -1;
        var focused = false;
        var timer = null;
        input.setAttribute('role', 'combobox');
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-controls', list.id);
        input.setAttribute('aria-expanded', 'false');
        var picked = o.onPick || function () {};
        var typed = function () { return input.value.replace(/\s+/g, ' ').trim(); };

        function close() {
            list.hidden = true;
            active = -1;
            input.setAttribute('aria-expanded', 'false');
            input.removeAttribute('aria-activedescendant');
        }
        function choose(row) {
            input.value = row.name.slice(0, 80);
            close();
            picked(input.value, !!row.isNew);
        }
        function highlight() {
            Array.prototype.forEach.call(list.children, function (li, i) { li.setAttribute('aria-selected', String(i === active)); });
            if (active < 0) return;
            input.setAttribute('aria-activedescendant', list.children[active].id);
            if (list.children[active].scrollIntoView) list.children[active].scrollIntoView({ block: 'nearest' });
        }
        function render() {
            var q = typed();
            var lists = o.lists();
            rows = matchCompanies(q, lists[0], lists[1]).map(function (name) { return { name: name }; });
            if (o.addLabel && q.length >= 2 && !listedCompany(q, lists[0], lists[1])) rows.push({ name: q, isNew: true });
            list.replaceChildren.apply(list, rows.map(function (row, i) {
                var li = el('li', { id: list.id + '-' + i, role: 'option', class: row.isNew ? 'og-suggest-add' : '', text: row.isNew ? o.addLabel(row.name) : row.name });
                li.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep the input focused
                li.addEventListener('click', function () { choose(row); });
                return li;
            }));
            list.hidden = !rows.length;
            input.setAttribute('aria-expanded', String(!!rows.length));
            active = -1;
        }

        input.addEventListener('focus', function () { focused = true; if (typed().length >= 2) render(); });
        input.addEventListener('input', function () {
            focused = true;
            picked('', false);
            render();
            clearTimeout(timer);
            var q = typed();
            if (o.search && q.length >= 2) timer = setTimeout(function () {
                o.search(q).then(function () { if (focused && typed() === q) render(); });
            }, 250);
        });
        input.addEventListener('keydown', function (e) {
            if (list.hidden) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                active = e.key === 'ArrowDown' ? (active + 1) % rows.length : (active > 0 ? active : rows.length) - 1;
                highlight();
            } else if (e.key === 'Enter' && active >= 0) {
                e.preventDefault();
                choose(rows[active]);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                close();
            }
        });
        input.addEventListener('blur', function () {
            focused = false;
            close();
            var lists = o.lists();
            var name = listedCompany(input.value, lists[0], lists[1]);
            if (name) { input.value = name; picked(name, false); }
        });
        return el('div', { class: 'og-combo' }, [input, list]);
    }

    // ---- "help the next student" ----

    var DESK_WHATSAPP = '918104135784';
    var DESK_DISPLAY = '81041 35784';
    var HIRE_URL = 'https://hire.mystudentclub.com';
    var MIN_INTERVIEW = 60;

    function hrWhatsAppLink(company) {
        var text = 'Hi MSC, sharing HR contacts' + (company ? ' (I am joining ' + company + ')' : '') + '. Contact cards below 👇';
        return 'https://wa.me/' + DESK_WHATSAPP + '?text=' + encodeURIComponent(text);
    }

    // ---- reading the file in the browser ----

    var PasswordNeeded = function (wrong) { this.wrong = wrong; };

    async function readPdf(bytes, password) {
        var lib = global.pdfjsLib;
        if (!lib) throw new Error('The PDF reader did not load. Please refresh the page and try again.');
        if (lib.GlobalWorkerOptions && !lib.GlobalWorkerOptions.workerSrc) lib.GlobalWorkerOptions.workerSrc = '/scripts/vendor/pdf.worker.min.js';
        var pdf;
        try {
            pdf = await lib.getDocument({ data: bytes.slice(), password: password || undefined }).promise;
        } catch (e) {
            if (e && e.name === 'PasswordException') throw new PasswordNeeded(e.code === 2 || !!password);
            throw new Error('We could not open this PDF. If it is a scan or a phone photo, upload it as a JPG or PNG instead.');
        }
        var pages = [];
        var text = [];
        var count = Math.min(pdf.numPages, MAX_PAGES);
        for (var n = 1; n <= count; n++) {
            var page = await pdf.getPage(n);
            var base = page.getViewport({ scale: 1 });
            var viewport = page.getViewport({ scale: Math.min(2.5, PAGE_WIDTH / base.width) });
            var canvas = document.createElement('canvas');
            canvas.width = Math.round(viewport.width);
            canvas.height = Math.round(viewport.height);
            var ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport: viewport }).promise;
            pages.push(canvasToBase64(canvas));
            try {
                var content = await page.getTextContent();
                text.push(content.items.map(function (i) { return i.str; }).join(' '));
            } catch (_) { /* text is only a hint */ }
        }
        return { pages: pages, text: text.join('\n\n').replace(/[ \t]+/g, ' ').trim(), totalPages: pdf.numPages, encrypted: !!password };
    }

    function loadImage(file) {
        return new Promise(function (resolve, reject) {
            var url = URL.createObjectURL(file);
            var img = new Image();
            img.onload = function () { resolve({ img: img, url: url }); };
            img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('We could not open this image. Please upload a PDF, JPG or PNG (a screenshot works).')); };
            img.src = url;
        });
    }

    async function readImage(file) {
        var loaded = await loadImage(file);
        var img = loaded.img;
        var scale = Math.min(1, 1600 / img.naturalWidth, 2400 / img.naturalHeight);
        var canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(loaded.url);
        return { pages: [canvasToBase64(canvas)], text: '', totalPages: 1, encrypted: false };
    }

    function fileKind(file) {
        var name = (file.name || '').toLowerCase();
        if (file.type === 'application/pdf' || /\.pdf$/.test(name)) return 'pdf';
        if (/^image\//.test(file.type) || /\.(jpe?g|png|heic|heif|webp)$/.test(name)) return 'image';
        return null;
    }

    /** → { pages, text, totalPages, encrypted, original: { name, type, data } | null } */
    async function prepareFile(file, password) {
        if (!file) throw new Error('Please choose your offer letter.');
        if (file.size > MAX_FILE_BYTES) throw new Error('That file is larger than 10 MB. Please upload a smaller one or a screenshot.');
        var kind = fileKind(file);
        if (!kind) throw new Error('Please upload the offer letter as a PDF, JPG or PNG. Word files: save as PDF first.');
        var bytes = new Uint8Array(await file.arrayBuffer());
        var read = kind === 'pdf' ? await readPdf(bytes, password) : await readImage(file);
        var type = kind === 'pdf' ? 'application/pdf' : file.type;
        read.original = ['application/pdf', 'image/png', 'image/jpeg'].indexOf(type) >= 0 ? { name: file.name, type: type, data: bytesToBase64(bytes) } : null;
        return read;
    }

    // ---- the page ----

    function init(opts) {
        var o = opts || {};
        var root = o.root || document.getElementById('offer-app');
        if (!root) return null;
        var fetchImpl = o.fetch || global.fetch.bind(global);
        var verifyUrl = o.verifyUrl || global.MSC_OFFER_VERIFY_URL || VERIFY_URL;
        var prepare = o.prepareFile || prepareFile;
        var now = o.now || function () { return new Date(); };
        var state = { session: null, data: null, domains: {}, prepared: null, file: null, password: '', busy: false, values: {}, answers: null, approved: [], firms: [] };

        function client() {
            if (o.client) return o.client;
            return global.supabaseClient || (typeof global.getSupabaseClient === 'function' ? global.getSupabaseClient() : null);
        }

        function show(node) {
            root.replaceChildren(node);
            root.setAttribute('aria-busy', 'false');
            var focus = node.querySelector('[data-autofocus]') || node.querySelector('h1, h2');
            if (focus && o.focus !== false) { focus.setAttribute('tabindex', '-1'); focus.focus({ preventScroll: false }); }
        }

        function card(cls, children) { return el('section', { class: 'og-card ' + (cls || '') }, children); }

        function loadingView(text) {
            return card('og-center', [el('div', { class: 'og-spinner', 'aria-hidden': 'true' }), el('p', { class: 'og-muted', text: text || 'Loading…' })]);
        }

        function messageView(title, body, action) {
            return card('og-center', [el('h2', { text: title }), el('p', { class: 'og-muted', text: body }), action || null]);
        }

        function signInView() {
            var back = encodeURIComponent('/offer-groups');
            return messageView('Sign in to share your offer letter', 'Use the account you use on My Student Club. It takes a few seconds.',
                el('a', { class: 'og-btn og-btn-primary', href: '/login.html?redirect=' + back, text: 'Sign in' }));
        }

        function groupCard(g) {
            var icon = { company_city: '🏢', company: '🏢', city: '📍', general: '🎓' }[g.kind] || '💬';
            var where = [g.company, g.city].filter(Boolean).join(' · ');
            return el('li', { class: 'og-group' }, [
                el('span', { class: 'og-group-icon', 'aria-hidden': 'true', text: icon }),
                el('div', { class: 'og-group-text' }, [el('strong', { text: g.title }), where ? el('span', { class: 'og-muted', text: where }) : null]),
                el('a', { class: 'og-btn og-btn-wa', href: g.url, target: '_blank', rel: 'noopener noreferrer', text: 'Join' })
            ]);
        }

        function successView(r) {
            var groups = safeGroups(r.groups);
            var paras = successMessage(r.name, r.category).map(function (t) { return el('p', { text: t }); });
            var list = el('ul', { class: 'og-groups' }, groups.map(groupCard));
            var email = state.session && state.session.user.email;
            var pending = r.has_company_group ? null : el('p', { class: 'og-note', text: 'You are verified. We will email you' + (email ? ' at ' + email : '') + ' when your ' + r.company + ' group is ready.' });
            var post = 'Happy to share that I am joining ' + r.company + (r.city ? ', ' + r.city : '') + '! Grateful to everyone who helped me along the way, including My Student Club. #CA #NewBeginnings';
            return card('og-success', [
                el('p', { class: 'og-hogaya', 'data-autofocus': '' }, [document.createTextNode('Hogaya! '), el('span', { class: 'og-heart', 'aria-hidden': 'true', text: '❤️' })]),
                el('div', { class: 'og-message' }, paras),
                el('h2', { class: 'og-groups-title', text: groups.length ? 'Here are your group links' : 'Your group is on the way' }),
                groups.length ? list : null,
                pending,
                el('div', { class: 'og-share' }, [
                    el('p', { text: 'Post about your joining on LinkedIn and tag My Student Club. We will like, comment and repost it.' }),
                    el('a', { class: 'og-btn og-btn-ghost', target: '_blank', rel: 'noopener noreferrer', href: 'https://www.linkedin.com/feed/?shareActive=true&text=' + encodeURIComponent(post), text: 'Write my joining post' })
                ])
            ]);
        }

        function reviewView(r) {
            var why = (r.reasons || []).map(function (x) { return REVIEW_REASONS[x]; }).filter(Boolean)[0];
            return card('og-center og-review', [
                el('p', { class: 'og-big-emoji', 'aria-hidden': 'true', text: '🙌' }),
                el('h2', { 'data-autofocus': '', text: 'Almost there, ' + firstName(r.name) + '!' }),
                el('p', { text: 'Your ' + (r.company || '') + ' offer letter needs a quick check by the MSC team' + (why ? ' (' + why + ')' : '') + '. It happens sometimes, nothing to worry about.' }),
                el('p', { class: 'og-muted', text: 'We will check it within 24 hours. Your groups will appear right here, and we will email you too.' })
            ]);
        }

        // ---- the form ----

        var companyLists = function () { return [state.data, state.approved.concat(state.firms)]; };
        var listed = function (name) { var l = companyLists(); return listedCompany(name, l[0], l[1]); };
        var isAdded = function (name) { return !!state.values.added && companyKey(name) === state.values.added; };

        /** More CA firms for the dropdown, from the review portal's search. Failures just leave the list shorter. */
        function searchFirms(q) {
            var c = client();
            if (!c) return Promise.resolve();
            return Promise.resolve(c.rpc('search_firms', { q: q })).then(function (r) {
                (r && Array.isArray(r.data) ? r.data : []).forEach(function (f) { if (f && f.name && state.firms.indexOf(f.name) < 0) state.firms.push(f.name); });
            }, function () {});
        }

        function field(label, input, hint, id, control) {
            return el('div', { class: 'og-field', 'data-field': id }, [
                el('label', { for: input.id, text: label }), control || input, hint ? el('p', { class: 'og-hint', text: hint }) : null,
                el('p', { class: 'og-field-error', id: input.id + '-error', role: 'alert' })
            ]);
        }

        function formView(notice) {
            var v = state.values;
            var chips = el('div', { class: 'og-chips', role: 'radiogroup', 'aria-labelledby': 'og-cat-label' }, CATEGORIES.map(function (c) {
                var id = 'og-cat-' + c.id;
                var input = el('input', { type: 'radio', name: 'category', id: id, value: c.id });
                if (v.category === c.id) input.checked = true;
                return el('label', { class: 'og-chip', for: id }, [input, el('span', { text: c.label })]);
            }));
            var company = el('input', { id: 'og-company', name: 'company', type: 'text', maxlength: '80', placeholder: 'Start typing, then pick it', required: '' });
            var city = el('input', { id: 'og-city', name: 'city', type: 'text', autocomplete: 'address-level2', list: 'og-city-list', maxlength: '60', placeholder: 'e.g. Mumbai', required: '' });
            var domain = el('select', { id: 'og-domain', name: 'domain' });
            var date = el('input', { id: 'og-date', name: 'joining_date', type: 'date', required: '', min: addDays(todayIso(now()), -400), max: addDays(todayIso(now()), 550) });
            var name = el('input', { id: 'og-name', name: 'name', type: 'text', autocomplete: 'name', maxlength: '100', required: '' });
            company.value = v.company || '';
            city.value = v.city || '';
            date.value = v.joining_date || '';
            name.value = v.name || '';

            var newHint = el('p', { class: 'og-hint og-new-company', text: 'New company: our team will check the name. Your letter is verified as usual.', hidden: '' });
            var showNewHint = function () { newHint.hidden = !isAdded(company.value); };
            var companyBox = companyPicker(company, {
                lists: companyLists,
                search: searchFirms,
                addLabel: function (q) { return '+ Add "' + q + '" as my company'; },
                onPick: function (name, isNew) { if (isNew) v.added = companyKey(name); showNewHint(); }
            });
            showNewHint();
            var cityList = el('datalist', { id: 'og-city-list' }, ((state.data && state.data.cities) || []).map(function (n) { return el('option', { value: n }); }));
            city.addEventListener('blur', function () { city.value = snapCity(city.value, state.data); });

            function fillDomains() {
                var cat = CATEGORIES.filter(function (c) { return c.id === checkedCategory(); })[0];
                var items = cat ? state.domains[cat.domains] || [] : [];
                domain.replaceChildren(el('option', { value: '', text: cat ? 'Choose your domain' : 'Choose what you are joining as first' }));
                items.forEach(function (d) { domain.append(el('option', { value: d, text: d })); });
                domain.disabled = !cat;
                if (v.domain && items.indexOf(v.domain) >= 0) domain.value = v.domain;
            }

            // The file picker and its states.
            var fileInput = el('input', { id: 'og-file', name: 'offer_letter', type: 'file', accept: 'application/pdf,image/png,image/jpeg,image/heic,image/webp,.pdf,.jpg,.jpeg,.png,.heic,.webp', class: 'og-file-input' });
            var drop = el('label', { class: 'og-drop', for: 'og-file' }, [
                el('span', { class: 'og-drop-icon', 'aria-hidden': 'true', text: '📄' }),
                el('strong', { text: 'Upload your offer letter' }),
                el('span', { class: 'og-muted', text: 'PDF, JPG or PNG, up to 10 MB. A screenshot of the offer email works too.' })
            ]);
            var fileBox = el('div', { class: 'og-file-box', hidden: '' });
            var passwordBox = el('div', { class: 'og-password', hidden: '' });
            var fileStatus = el('p', { class: 'og-field-error', id: 'og-file-error', role: 'alert' });
            var fileWrap = el('div', { class: 'og-field', 'data-field': 'file' }, [el('span', { class: 'og-label', text: 'Offer letter' }), fileInput, drop, fileBox, passwordBox, fileStatus]);

            function showFile() {
                var p = state.prepared;
                if (!p) { fileBox.hidden = true; drop.hidden = false; return; }
                drop.hidden = true;
                fileBox.hidden = false;
                var thumb = el('img', { class: 'og-thumb', alt: 'First page of your offer letter', src: 'data:image/jpeg;base64,' + p.pages[0] });
                var more = p.totalPages > MAX_PAGES ? ' (first ' + MAX_PAGES + ' of ' + p.totalPages + ' pages are checked)' : (p.totalPages > 1 ? ' · ' + p.totalPages + ' pages' : '');
                var change = el('button', { type: 'button', class: 'og-link', text: 'Change file' });
                change.addEventListener('click', function () { fileInput.value = ''; state.prepared = null; state.file = null; showFile(); fileInput.click(); });
                fileBox.replaceChildren(thumb, el('div', {}, [el('strong', { text: state.file.name }), el('span', { class: 'og-muted', text: (p.encrypted ? 'Unlocked' : 'Ready') + more }), change]));
            }

            async function handleFile(file, password) {
                fileStatus.textContent = '';
                passwordBox.hidden = true;
                if (!file) return;
                state.file = file;
                state.prepared = null;
                fileBox.hidden = false;
                drop.hidden = true;
                fileBox.replaceChildren(el('div', { class: 'og-spinner og-spinner-sm', 'aria-hidden': 'true' }), el('span', { class: 'og-muted', text: 'Reading your file…' }));
                try {
                    state.prepared = await prepare(file, password);
                    showFile();
                } catch (e) {
                    state.prepared = null;
                    fileBox.hidden = true;
                    drop.hidden = false;
                    if (e instanceof PasswordNeeded || (e && e.passwordNeeded)) {
                        askPassword(file, e.wrong);
                    } else {
                        fileStatus.textContent = e.message || 'We could not read that file.';
                    }
                }
            }

            function askPassword(file, wrong) {
                var pw = el('input', { id: 'og-pdf-password', type: 'password', autocomplete: 'off', 'aria-describedby': 'og-pdf-password-hint' });
                var go = el('button', { type: 'button', class: 'og-btn og-btn-primary og-btn-sm', text: 'Unlock' });
                var unlock = function () { if (pw.value) handleFile(file, pw.value); };
                go.addEventListener('click', unlock);
                pw.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); unlock(); } });
                passwordBox.replaceChildren(
                    el('label', { for: 'og-pdf-password', text: wrong ? 'That password did not open it. Try again:' : 'This PDF is locked. Enter its password:' }),
                    el('div', { class: 'og-row' }, [pw, go]),
                    el('p', { class: 'og-hint', id: 'og-pdf-password-hint', text: 'Offer letters are often locked with your PAN or date of birth (check the email it came with). The password stays on your phone or laptop.' })
                );
                passwordBox.hidden = false;
                drop.hidden = false;
                pw.focus();
            }

            fileInput.addEventListener('change', function () { handleFile(fileInput.files && fileInput.files[0]); });
            ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('og-drag'); }); });
            ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('og-drag'); }); });
            drop.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) handleFile(f); });

            var checkedCategory = function () { var r = chips.querySelector('input[name=category]:checked'); return r ? r.value : ''; };
            var submit = el('button', { type: 'submit', class: 'og-btn og-btn-primary og-btn-block', text: 'Verify my offer letter' });
            var form = el('form', { class: 'og-form', novalidate: '' }, [
                notice || null,
                el('div', { class: 'og-field', 'data-field': 'category' }, [el('span', { class: 'og-label', id: 'og-cat-label', text: 'You are joining as' }), chips, el('p', { class: 'og-field-error', id: 'og-cat-error', role: 'alert' })]),
                el('div', { class: 'og-grid' }, [
                    field('Company or firm', company, null, 'company', el('div', {}, [companyBox, newHint])),
                    field('City', city, null, 'city'),
                    field('Domain', domain, null, 'domain'),
                    field('Joining date', date, null, 'joining_date')
                ]),
                field('Your full name', name, 'As it is written on the offer letter.', 'name'),
                cityList, fileWrap,
                submit
            ]);
            form.addEventListener('change', function (e) { if (e.target && e.target.name === 'category') { v.domain = ''; fillDomains(); } });
            fillDomains();
            if (state.prepared && state.file) showFile();

            form.addEventListener('submit', function (e) {
                e.preventDefault();
                collect();
                if (validate()) confirmDialog();
            });

            function collect() {
                v.category = checkedCategory();
                v.company = listed(company.value) || snapCompany(company.value, state.data);
                v.city = snapCity(city.value, state.data);
                v.domain = domain.value;
                v.joining_date = date.value;
                v.name = name.value.replace(/\s+/g, ' ').trim();
                company.value = v.company;
                city.value = v.city;
            }

            function setError(fieldName, message) {
                var box = form.querySelector('[data-field="' + fieldName + '"] .og-field-error');
                if (box) box.textContent = message || '';
                var input = form.querySelector('[data-field="' + fieldName + '"] input:not([type=radio]):not([type=file]), [data-field="' + fieldName + '"] select');
                if (input) { if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); }
            }

            function validate() {
                var errors = {};
                if (!v.category) errors.category = 'Choose what you are joining as.';
                if (v.company.length < 2) errors.company = 'Enter the company or firm name.';
                else if (!listed(v.company) && !isAdded(v.company)) errors.company = 'Pick your company from the list, or tap "+ Add" under it.';
                if (v.city.length < 2) errors.city = 'Enter the city you will work in.';
                if (!v.domain) errors.domain = 'Choose your domain.';
                if (!/^\d{4}-\d{2}-\d{2}$/.test(v.joining_date)) errors.joining_date = 'Enter your joining date.';
                else if (v.joining_date < date.min || v.joining_date > date.max) errors.joining_date = 'That joining date looks wrong. Please check it.';
                if (v.name.length < 2 || !/[a-z]/i.test(v.name)) errors.name = 'Enter your full name as it is on the letter.';
                if (!state.prepared) errors.file = state.file ? 'Your file is still being read, or needs its password.' : 'Upload your offer letter.';
                ['category', 'company', 'city', 'domain', 'joining_date', 'name', 'file'].forEach(function (k) { setError(k, errors[k]); });
                var first = Object.keys(errors)[0];
                if (first) {
                    var target = form.querySelector('[data-field="' + first + '"] input, [data-field="' + first + '"] select, [data-field="' + first + '"] .og-drop');
                    if (target && target.focus) target.focus();
                    return false;
                }
                return true;
            }

            function confirmDialog() {
                var label = CATEGORIES.filter(function (c) { return c.id === v.category; })[0].label;
                var tick = el('input', { type: 'checkbox', id: 'og-confirm' });
                var yes = el('button', { type: 'button', class: 'og-btn og-btn-primary', text: 'Yes, verify it', disabled: '' });
                var back = el('button', { type: 'button', class: 'og-btn og-btn-ghost', text: 'Go back' });
                var dialog = el('div', { class: 'og-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'og-confirm-title' }, [
                    el('div', { class: 'og-modal-card' }, [
                        el('p', { class: 'og-big-emoji', 'aria-hidden': 'true', text: '⚠️' }),
                        el('h2', { id: 'og-confirm-title', text: 'Before you send it' }),
                        el('p', { class: 'og-warn', text: 'You can do this only once.' }),
                        el('p', { text: "Please don't share the offer letter of a company you are not going to join, or a fake offer letter. That will permanently ban your MSC account." }),
                        el('div', { class: 'og-summary' }, [
                            el('span', { text: label }), el('strong', { text: v.company }), el('span', { text: v.city + ' · joining ' + v.joining_date.split('-').reverse().join('/') })
                        ]),
                        el('label', { class: 'og-check', for: 'og-confirm' }, [tick, el('span', { text: 'This is my own offer letter and I am joining ' + v.company + '.' })]),
                        el('div', { class: 'og-row og-row-end' }, [back, yes])
                    ])
                ]);
                var close = function () { dialog.remove(); document.removeEventListener('keydown', onKey); submit.focus(); };
                var onKey = function (e) { if (e.key === 'Escape') close(); };
                tick.addEventListener('change', function () { yes.disabled = !tick.checked; });
                back.addEventListener('click', close);
                yes.addEventListener('click', function () { dialog.remove(); document.removeEventListener('keydown', onKey); show(questionsView()); });
                document.addEventListener('keydown', onKey);
                document.body.append(dialog);
                tick.focus();
            }

            return card('og-form-card', [form]);
        }

        // ---- "help the next student": asked once the warning is accepted, before the letter is checked. One question
        // per screen: interview questions → HR contacts (forwarded on WhatsApp) → the vacancy tick. ----

        function questionsView(step) {
            var v = state.values;
            var a = state.answers || (state.answers = { interview: '', sharedHr: false, pledge: false });
            step = step || 0;
            var go = function (n) { show(questionsView(n)); };

            var error = el('div', { class: 'og-alert', role: 'alert', hidden: '' });
            var back = el('button', { type: 'button', class: 'og-btn og-btn-ghost', text: 'Back' });
            back.addEventListener('click', function () { if (step === 0) show(formView()); else go(step - 1); });
            var head = [
                el('p', { class: 'og-eyebrow', text: 'Help the next student 🙏 · ' + (step + 1) + ' of 3' }),
                el('div', { class: 'og-progress', 'aria-hidden': 'true' }, [0, 1, 2].map(function (i) { return el('span', { class: i <= step ? 'og-progress-on' : '' }); }))
            ];
            var form;

            if (step === 0) {
                var interview = el('textarea', { id: 'og-interview', name: 'interview_questions', rows: '9', maxlength: '8000', required: '', 'aria-describedby': 'og-interview-hint',
                    placeholder: v.company + ', Round 1 (technical): Explain Ind AS 115. What is deferred tax?…\nRound 2 (HR): Why ' + v.company + '? Where do you see yourself in 3 years?…\n\nOther companies, e.g. KPMG, Round 1: …' });
                interview.value = a.interview || '';
                var count = el('span', { class: 'og-count', 'aria-live': 'polite' });
                var updateCount = function () {
                    var n = interview.value.trim().length;
                    count.textContent = n < MIN_INTERVIEW ? (MIN_INTERVIEW - n) + ' more characters, please' : 'Thank you! Add anything else you remember.';
                };
                interview.addEventListener('input', function () { a.interview = interview.value; updateCount(); });
                updateCount();
                form = el('form', { class: 'og-form og-questions', novalidate: '', 'data-step': '0' }, head.concat([
                    el('h2', { 'data-autofocus': '' }, [el('label', { for: 'og-interview', text: 'What were you asked in your interviews?' })]),
                    el('p', { class: 'og-muted', id: 'og-interview-hint', text: 'Someone is preparing for the same interview you just cleared. Please be detailed: every question you remember, round by round, technical and HR. Add the other companies you interviewed with too, with their names. We share questions with students without your name.' }),
                    el('div', { class: 'og-field', 'data-field': 'interview' }, [interview, count, el('p', { class: 'og-field-error', id: 'og-interview-error', role: 'alert' })]),
                    el('div', { class: 'og-row og-row-end' }, [back, el('button', { type: 'submit', class: 'og-btn og-btn-primary', text: 'Next' })])
                ]));
                form.addEventListener('submit', function (e) {
                    e.preventDefault();
                    a.interview = interview.value;
                    if (interview.value.trim().length < MIN_INTERVIEW) {
                        form.querySelector('#og-interview-error').textContent = 'Please write the questions you remember, a few lines at least.';
                        interview.setAttribute('aria-invalid', 'true');
                        interview.focus();
                        return;
                    }
                    go(1);
                });
            } else if (step === 1) {
                var share = el('a', { class: 'og-btn og-btn-wa og-btn-block og-btn-big', href: hrWhatsAppLink(v.company), target: '_blank', rel: 'noopener noreferrer', text: 'Share HR contacts on WhatsApp' });
                var next = el('button', { type: 'submit', class: 'og-btn og-btn-primary', text: a.sharedHr ? 'Done, next' : 'I don\'t have any, next' });
                share.addEventListener('click', function () { a.sharedHr = true; next.textContent = 'Done, next'; });
                form = el('form', { class: 'og-form og-questions', novalidate: '', 'data-step': '1' }, head.concat([
                    el('h2', { 'data-autofocus': '', text: 'Have an HR\'s number? Share it with us' }),
                    el('p', { class: 'og-muted', text: 'The HR or recruiter you spoke to here, or at any company you interviewed with. It would be really, really helpful for someone in need. We only message them to help with their hiring, and we never mention you.' }),
                    share,
                    el('ol', { class: 'og-howto' }, [
                        el('li', { text: 'Tap the button. WhatsApp opens a chat with MSC (' + DESK_DISPLAY + ').' }),
                        el('li', { text: 'Tap 📎 (or +), then Contact, and pick the HR. Send as many as you have.' })
                    ]),
                    el('div', { class: 'og-row og-row-end' }, [back, next])
                ]));
                form.addEventListener('submit', function (e) { e.preventDefault(); go(2); });
            } else {
                var pledge = el('input', { type: 'checkbox', id: 'og-pledge' });
                pledge.checked = !!a.pledge;
                pledge.addEventListener('change', function () { a.pledge = pledge.checked; });
                var submitBtn = el('button', { type: 'submit', class: 'og-btn og-btn-primary', text: 'Submit and get my groups' });
                form = el('form', { class: 'og-form og-questions', novalidate: '', 'data-step': '2' }, head.concat([
                    el('h2', { 'data-autofocus': '', text: 'One last thing: pass on vacancies' }),
                    el('p', { class: 'og-muted' }, [
                        document.createTextNode('Whenever you hear of a vacancy, in your organisation or any other, please share it with us: just WhatsApp '),
                        el('a', { href: 'https://wa.me/' + DESK_WHATSAPP, target: '_blank', rel: 'noopener noreferrer', text: DESK_DISPLAY }),
                        document.createTextNode(' or post it on '),
                        // Plain text in the app: it treats this address as "home", closes the page and loses the answers.
                        global.flutter_inappwebview ? el('strong', { text: 'hire.mystudentclub.com' })
                            : el('a', { href: HIRE_URL, target: '_blank', rel: 'noopener noreferrer', text: 'hire.mystudentclub.com' }),
                        document.createTextNode('. It would be a great help for every one of us. One vacancy you pass on can shape someone\'s future, and recruiters can use our AI tools to find the right talent.')
                    ]),
                    el('div', { class: 'og-field', 'data-field': 'pledge' }, [
                        el('label', { class: 'og-check', for: 'og-pledge' }, [pledge, el('span', { text: 'Yes, I will share the vacancies I come to know of with MSC.' })]),
                        el('p', { class: 'og-field-error', id: 'og-pledge-error', role: 'alert' })
                    ]),
                    error,
                    el('div', { class: 'og-row og-row-end' }, [back, submitBtn])
                ]));
                form.addEventListener('submit', async function (e) {
                    e.preventDefault();
                    if (state.busy) return;
                    if (!pledge.checked) { form.querySelector('#og-pledge-error').textContent = 'Please tick this to continue.'; pledge.focus(); return; }
                    form.querySelector('#og-pledge-error').textContent = '';
                    error.hidden = true;
                    submitBtn.disabled = true;
                    back.disabled = true;
                    submitBtn.textContent = 'Saving…';
                    try {
                        var r = await client().rpc('save_offer_insights', {
                            p_name: v.name, p_category: v.category, p_company: v.company, p_city: v.city,
                            p_interview: String(a.interview || '').trim(), p_hr: [], p_pledge: true, p_hr_whatsapp: !!a.sharedHr
                        });
                        if (r.error) throw new Error(r.error.message);
                    } catch (err) {
                        submitBtn.disabled = false;
                        back.disabled = false;
                        submitBtn.textContent = 'Submit and get my groups';
                        var msg = err && err.message && !/fetch|network|JWT|function/i.test(err.message) ? err.message : 'We could not save your answers. Please check your connection and try again.';
                        error.textContent = msg + (/[.!?]$/.test(msg) ? '' : '.');
                        error.hidden = false;
                        error.setAttribute('tabindex', '-1');
                        error.focus();
                        return;
                    }
                    send();
                });
            }
            return card('og-form-card', [form]);
        }

        // ---- sending ----

        function verifyingView() {
            var steps = ['Reading your letter', 'Checking it is from ' + state.values.company, 'Finding your groups'];
            var list = el('ol', { class: 'og-steps' }, steps.map(function (s, i) { return el('li', { class: i === 0 ? 'og-step-on' : '', text: s }); }));
            var i = 0;
            var timer = setInterval(function () {
                i = Math.min(i + 1, steps.length - 1);
                Array.prototype.forEach.call(list.children, function (li, n) { li.className = n < i ? 'og-step-done' : (n === i ? 'og-step-on' : ''); });
                if (i === steps.length - 1) clearInterval(timer);
            }, 6000);
            var view = card('og-center', [el('div', { class: 'og-spinner', 'aria-hidden': 'true' }), el('h2', { text: 'Checking your offer letter…' }), list, el('p', { class: 'og-muted', text: 'This takes up to a minute. Please keep this page open.' })]);
            view._stop = function () { clearInterval(timer); };
            return view;
        }

        async function send() {
            if (state.busy) return;
            state.busy = true;
            var view = verifyingView();
            show(view);
            var v = state.values;
            var p = state.prepared;
            var result;
            try {
                var c = client();
                var res0 = c ? await c.auth.getSession() : null;
                var token = res0 && res0.data && res0.data.session && res0.data.session.access_token;
                if (!token) { show(signInView()); return; }
                var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
                var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 150000) : null;
                try {
                    var res = await fetchImpl(verifyUrl, {
                        method: 'POST',
                        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Accept: 'application/json' },
                        body: JSON.stringify({
                            category: v.category, company: v.company, city: v.city, domain: v.domain, joining_date: v.joining_date, name: v.name,
                            confirm: true, pages: p.pages, text: p.text, file: p.original, encrypted: p.encrypted
                        }),
                        credentials: 'omit',
                        signal: ctrl ? ctrl.signal : undefined
                    });
                    result = await res.json().catch(function () { return { ok: false, message: 'Something went wrong on our side. Please try again in a few minutes.' }; });
                } finally {
                    if (timer) clearTimeout(timer);
                }
            } catch (e) {
                result = { ok: false, error: 'offline', message: navigator.onLine === false ? 'You seem to be offline. Check your connection and try again.' : 'We could not reach our letter checker. Please try again in a minute. Nothing was used up.' };
            } finally {
                state.busy = false;
                if (view._stop) view._stop();
            }
            handleResult(result || {});
        }

        function handleResult(r) {
            if (r.ok && r.status === 'verified') { show(successView(r)); return; }
            if (r.ok && r.status === 'review') { show(reviewView({ name: state.values.name, company: r.company || state.values.company })); return; }
            if (r.error === 'sign_in') { show(signInView()); return; }
            if (r.error === 'already_done' || r.error === 'banned' || r.error === 'revoked') { start(); return; }
            var message = r.message || 'Something went wrong. Please try again.';
            if (r.ok && r.status === 'rejected') {
                if (typeof r.tries_left_today === 'number') message += r.tries_left_today > 0 ? ' (' + r.tries_left_today + ' more ' + (r.tries_left_today === 1 ? 'try' : 'tries') + ' today.)' : ' You can try again tomorrow.';
                // A wrong company means the letter was fine: keep it so only the company needs changing.
                if (r.code !== 'company_mismatch') {
                    state.prepared = null;
                    state.file = null;
                }
            }
            show(formView(el('div', { class: 'og-alert', role: 'alert', 'data-autofocus': '', text: message })));
        }

        // ---- start ----

        async function loadData() {
            var get = function (url) { return fetchImpl(url, { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
            var both = await Promise.all([get('/assets/data/offer-companies.json'), get('/categories.json')]);
            state.data = both[0];
            Object.keys(both[1] || {}).forEach(function (k) {
                state.domains[k] = (both[1][k] || []).reduce(function (all, g) { return all.concat(typeof g === 'string' ? [g] : (g.items || [])); }, []);
            });
        }

        async function start() {
            root.setAttribute('aria-busy', 'true');
            show(loadingView());
            var c = client();
            if (!c) { show(messageView('Something did not load', 'Please refresh the page.', null)); return; }
            var sess = await c.auth.getSession();
            state.session = sess && sess.data ? sess.data.session : null;
            if (!state.session) { show(signInView()); return; }
            var results = await Promise.all([
                c.rpc('my_offer_status'),
                state.answers ? null : Promise.resolve(c.rpc('my_offer_insights')).then(function (r) { return r; }, function () { return {}; }),
                c.from('profiles').select('profile').eq('uuid', state.session.user.id).maybeSingle().then(function (r) { return r; }, function () { return {}; }),
                state.data ? null : loadData(),
                Promise.resolve(c.rpc('offer_company_list')).then(function (r) { if (r && Array.isArray(r.data)) state.approved = r.data; }, function () {})
            ]);
            var status = results[0];
            if (status.error || !status.data) {
                show(messageView('This page is not ready yet', 'Please try again in a little while.', null));
                return;
            }
            var s = status.data;
            var earlier = results[1] && results[1].data;
            if (earlier && !state.answers) {
                state.answers = { interview: earlier.interview_questions || '', sharedHr: !!earlier.hr_shared_whatsapp, pledge: !!earlier.vacancy_pledge };
            }
            var profile = results[2] && results[2].data && results[2].data.profile;
            var meta = state.session.user.user_metadata || {};
            if (!state.values.name) state.values.name = (profile && (profile.name || profile.full_name)) || meta.full_name || meta.name || '';
            if (s.banned) {
                show(messageView('This account cannot share an offer letter', 'If you think this is a mistake, please write to the MSC team.', el('a', { class: 'og-btn og-btn-ghost', href: '/contact.html', text: 'Contact us' })));
                return;
            }
            var claim = s.claim;
            if (claim && claim.status === 'verified') { show(successView({ name: claim.name, category: claim.category, company: claim.company, city: claim.city, groups: s.groups, has_company_group: s.has_company_group })); return; }
            if (claim && claim.status === 'review') { show(reviewView(claim)); return; }
            if (claim && claim.status === 'revoked') {
                show(messageView('Your earlier offer letter was withdrawn', 'The MSC team withdrew your earlier claim. Please write to us to sort it out.', el('a', { class: 'og-btn og-btn-ghost', href: '/contact.html', text: 'Contact us' })));
                return;
            }
            var notice = null;
            if (s.rejection) {
                var reason = String(s.rejection.note || '').trim().replace(/[.\s]+$/, '');
                notice = el('div', { class: 'og-alert', role: 'alert', 'data-autofocus': '', text: 'The MSC team could not accept your ' + s.rejection.company + ' offer letter.' + (reason ? ' Reason: ' + reason + '.' : '') + ' Please upload it again.' });
            }
            if (s.rejected_today >= 5) notice = el('div', { class: 'og-alert', role: 'alert', text: "You've tried a few times today. Please try again tomorrow." });
            show(formView(notice));
        }

        start();
        return { start: start, state: state };
    }

    var api = { init: init, companyKey: companyKey, listedCompany: listedCompany, matchCompanies: matchCompanies, companyPicker: companyPicker, hrWhatsAppLink: hrWhatsAppLink, successMessage: successMessage, firstName: firstName, snapCompany: snapCompany, snapCity: snapCity, safeGroups: safeGroups, prepareFile: prepareFile, PasswordNeeded: PasswordNeeded, VERIFY_URL: VERIFY_URL };
    if (typeof module === 'object' && module.exports) module.exports = api;
    global.MSCOfferGroups = api;
    if (typeof document !== 'undefined' && !global.MSC_OFFER_GROUPS_MANUAL) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { init(); });
        else init();
    }
})(typeof window !== 'undefined' ? window : globalThis);
