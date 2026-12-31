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
 *
 * The page has a blue wall with an MSC badge that fills in as they type (#og-badge), and three steps (#og-stepper).
 * Load offer-ui.js first: it has the dropdown, calendar, icons and focus trap.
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

    /** The verified MSC badge as a square picture for a LinkedIn post. → PNG Blob, or null where it cannot be drawn. */
    async function cardImage(v, joining) {
        try {
            var S = 1080, W = 640, X = (S - W) / 2, PAD = 46;
            var F = function (weight, size) { return weight + ' ' + size + "px Poppins, 'Segoe UI', Roboto, sans-serif"; };
            if (document.fonts && document.fonts.load) await Promise.all(['500', '600', '700'].map(function (w) { return document.fonts.load(F(w, 30)); }));
            var logo = new Image();
            await new Promise(function (ok, bad) { logo.onload = ok; logo.onerror = bad; logo.src = '/assets/logo.png'; });
            var canvas = document.createElement('canvas');
            canvas.width = canvas.height = S;
            var g = canvas.getContext('2d');
            var text = function (s, x, y, font, color, max) {
                g.font = font; g.fillStyle = color;
                var t = String(s || '');
                if (max && g.measureText(t).width > max) { while (t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1); t = t.trim() + '…'; }
                g.fillText(t, x, y);
            };
            var wrap = function (s, font, max, most) {
                g.font = font;
                var lines = [''];
                String(s || '').split(' ').forEach(function (w) {
                    var next = (lines[lines.length - 1] + ' ' + w).trim();
                    if (g.measureText(next).width <= max || !lines[lines.length - 1]) lines[lines.length - 1] = next; else lines.push(w);
                });
                if (lines.length > most) lines = lines.slice(0, most - 1).concat(lines.slice(most - 1).join(' '));
                return lines;
            };
            var box = function (x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
            var company = wrap(v.company, F('700', 46), W - PAD * 2, 2);
            var rows = [['City', v.city], ['Domain', v.domain], ['Joining', joining]].filter(function (r) { return r[1]; });
            var H = 318 + company.length * 56 + rows.length * 50 + 34 + 92;
            var Y = Math.round((S - H) / 2) + 50;

            g.fillStyle = '#0057ff'; g.fillRect(0, 0, S, S);
            var strap = function (color, a, b) { g.fillStyle = color; g.beginPath(); g.moveTo(a, 0); g.lineTo(a + 58, 0); g.lineTo(b + 26, Y - 26); g.lineTo(b - 26, Y - 26); g.closePath(); g.fill(); };
            strap('#0b2350', S / 2 + 84, S / 2 + 6);
            strap('#06152f', S / 2 - 142, S / 2 - 6);
            g.save(); g.shadowColor = 'rgba(2,20,66,.38)'; g.shadowBlur = 60; g.shadowOffsetY = 30; g.fillStyle = '#fff'; box(X, Y, W, H, 36); g.fill(); g.restore();
            g.fillStyle = '#dfe6f2'; box(S / 2 - 25, Y - 34, 50, 26, 8); g.fill(); g.fillRect(S / 2 - 4, Y - 10, 8, 34);
            g.fillStyle = '#0057ff'; box(S / 2 - 52, Y + 24, 104, 18, 9); g.fill();
            g.drawImage(logo, X + PAD, Y + 76, 50 * logo.naturalWidth / logo.naturalHeight, 50);
            g.fillStyle = '#e9f0ff'; box(X + PAD, Y + 156, 118, 130, 20); g.fill();
            g.textAlign = 'center'; text(initials(v.name), X + PAD + 59, Y + 238, F('700', 48), '#0057ff'); g.textAlign = 'left';
            text(v.name, X + PAD + 144, Y + 214, F('600', 36), '#06152f', W - PAD * 2 - 144);
            text((CATEGORIES.filter(function (c) { return c.id === v.category; })[0] || {}).label || '', X + PAD + 144, Y + 258, F('500', 28), '#56647c');
            var y = Y + 318;
            company.forEach(function (l) { y += 40; text(l, X + PAD, y, F('700', 46), '#06152f', W - PAD * 2); y += 16; });
            rows.forEach(function (r) { y += 40; text(r[0], X + PAD, y, F('500', 29), '#56647c'); text(r[1], X + PAD + 164, y, F('600', 29), '#06152f', W - PAD * 2 - 164); y += 10; });
            g.save(); box(X, Y, W, H, 36); g.clip(); g.fillStyle = '#0f7f43'; g.fillRect(X, Y + H - 92, W, 92); g.restore();
            g.strokeStyle = '#fff'; g.lineWidth = 6; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(S / 2 - 98, Y + H - 45); g.lineTo(S / 2 - 87, Y + H - 34); g.lineTo(S / 2 - 66, Y + H - 57); g.stroke();
            text('Verified', S / 2 - 42, Y + H - 34, F('600', 34), '#fff');
            return await new Promise(function (done) { canvas.toBlob(done, 'image/png'); });
        } catch (e) { return null; }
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
        // A short query matches old names from their start only: "del" is not Bharat Petroleum, Delhi.
        Object.keys((data && data.aliases) || {}).forEach(function (alias) { if (typed.length < 4 ? nameWords(alias).indexOf(typed) === 0 : hit(alias)) add(data.aliases[alias], 3); });
        return Object.keys(found).map(function (k) { return found[k]; })
            .sort(function (a, b) { return a.score - b.score || a.name.length - b.name.length || a.name.localeCompare(b.name); })
            .slice(0, 8).map(function (f) { return f.name; });
    }

    /** Up to 8 listed cities for what is typed; old spellings (Bombay, Gurugram) find the current name. */
    function matchCities(query, data) {
        var typed = aliasKey(query);
        var out = [];
        if (!typed || !data) return out;
        var add = function (name) { if (out.indexOf(name) < 0) out.push(name); };
        data.cities.forEach(function (c) { if (aliasKey(c).indexOf(typed) === 0) add(c); });
        Object.keys(data.cityAliases).forEach(function (k) { if (k.indexOf(typed) === 0) add(data.cityAliases[k]); });
        data.cities.forEach(function (c) { if (aliasKey(c).indexOf(' ' + typed) >= 0) add(c); });
        return out.slice(0, 8);
    }

    function initials(name) {
        var parts = String(name || '').replace(/[^\p{L}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
        return parts.length ? (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() : '';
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

    // ---- type-and-pick lists ----

    /**
     * A suggestion list under a text input. o.match(q) → names to offer; o.known(q) → the listed spelling, or '';
     * o.first() → names offered before anything is typed; o.search(q) may fetch more names; o.addLabel(q) words the row
     * for a name that is not listed (leave it out to offer listed names only); o.onPick(name, isNew) hears every change.
     * Returns the element to place where the input would go.
     */
    function picker(input, o) {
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
            rows.forEach(function (row, i) { row.li.setAttribute('aria-selected', String(i === active)); });
            if (active < 0) return;
            input.setAttribute('aria-activedescendant', rows[active].li.id);
            if (rows[active].li.scrollIntoView) rows[active].li.scrollIntoView({ block: 'nearest' });
        }
        function render() {
            var q = typed();
            var first = !q && o.first ? o.first() : [];
            rows = (q ? o.match(q) : first).map(function (name) { return { name: name }; });
            if (o.addLabel && q.length >= 2 && !o.known(q)) rows.push({ name: q, isNew: true });
            list.replaceChildren();
            list.classList.toggle('og-suggest-quick', !!first.length);
            rows.forEach(function (row, i) {
                row.li = el('li', { id: list.id + '-' + i, role: 'option', class: row.isNew ? 'og-suggest-add' : '', text: row.isNew ? o.addLabel(row.name) : row.name });
                row.li.addEventListener('click', function () { choose(row); });
                list.append(row.li);
            });
            list.hidden = !rows.length;
            input.setAttribute('aria-expanded', String(!!rows.length));
            active = -1;
        }

        list.addEventListener('mousedown', function (e) { e.preventDefault(); }); // keep the input focused
        input.addEventListener('focus', function () {
            focused = true;
            render();
            // On a phone the keyboard takes half the screen: bring the field up so the list fits above it.
            if (o.first && global.matchMedia && global.matchMedia('(max-width: 640px)').matches) setTimeout(function () { if (focused) input.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 250);
        });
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
                e.stopPropagation();
                close();
            }
        });
        input.addEventListener('blur', function () {
            focused = false;
            close();
            var name = o.known(input.value);
            if (name) { input.value = name; picked(name, false); }
        });
        return el('div', { class: 'og-combo' }, [input, list]);
    }

    /** The company list. o.lists() → [offer-companies.json, other listed names]; the rest as in picker(). */
    function companyPicker(input, o) {
        return picker(input, {
            match: function (q) { var l = o.lists(); return matchCompanies(q, l[0], l[1]); },
            known: function (q) { var l = o.lists(); return listedCompany(q, l[0], l[1]); },
            first: o.first, search: o.search, addLabel: o.addLabel, onPick: o.onPick
        });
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

    var STEP = { form: 0, questions: 1, checking: 2, review: 2 }; // the other screens have no steps
    var BADGE_STATUS = {
        none: ['file', 'Offer letter not added yet'], added: ['check', 'Offer letter added'], checking: ['clock', 'Being checked'],
        review: ['clock', 'With the MSC team'], verified: ['check', 'Verified']
    };
    var LANYARD = '<svg class="og-lanyard" viewBox="0 0 150 116" aria-hidden="true"><path class="og-strap-back" d="M116 0h26L88 92H68z"/><path class="og-strap" d="M8 0h26l48 92H62z"/><rect class="og-clip" x="60" y="82" width="30" height="16" rx="5"/><path class="og-hook" d="M75 98v13"/></svg>';
    var QUICK_COMPANIES = ['Deloitte', 'EY', 'KPMG', 'PwC', 'Grant Thornton Bharat', 'BDO India'];
    var QUICK_CITIES = ['Mumbai', 'Delhi', 'Bangalore', 'Gurgaon', 'Hyderabad', 'Pune'];
    var categoryLabel = function (id) { return (CATEGORIES.filter(function (c) { return c.id === id; })[0] || {}).label || ''; };

    function init(opts) {
        var o = opts || {};
        var root = o.root || document.getElementById('offer-app');
        if (!root) return null;
        var ui = global.MSCOfferUI;
        var icon = ui.icon;
        var fetchImpl = o.fetch || global.fetch.bind(global);
        var verifyUrl = o.verifyUrl || global.MSC_OFFER_VERIFY_URL || VERIFY_URL;
        var prepare = o.prepareFile || prepareFile;
        var now = o.now || function () { return new Date(); };
        var state = { session: null, data: null, domains: {}, prepared: null, file: null, password: '', busy: false, values: {}, answers: null, approved: [], firms: [] };
        var wall = document.getElementById('og-badge');
        var stepper = document.getElementById('og-stepper');
        var sharing = null; // the LinkedIn post under the verified badge

        function client() {
            if (o.client) return o.client;
            return global.supabaseClient || (typeof global.getSupabaseClient === 'function' ? global.getSupabaseClient() : null);
        }

        /** Swaps the screen. `view` drives the steps and what the wall shows (offer-groups.css, body[data-view]). */
        function show(node, view) {
            root.replaceChildren(node);
            if (view !== 'verified' && sharing) { sharing.remove(); sharing = null; }
            root.setAttribute('aria-busy', 'false');
            document.body.setAttribute('data-view', view || 'message');
            if (stepper) {
                stepper.hidden = !(view in STEP);
                Array.prototype.forEach.call(stepper.children, function (li, i) {
                    li.className = i < STEP[view] ? 'og-done' : i === STEP[view] ? 'og-now' : '';
                    if (i === STEP[view]) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
                });
            }
            var focus = node.querySelector('[data-autofocus]') || node.querySelector('h1, h2');
            if (focus && o.focus !== false) {
                focus.setAttribute('tabindex', '-1');
                focus.focus({ preventScroll: true });
                global.scrollTo(0, 0);
            }
        }

        /** The MSC badge on the wall. v: { name, category, company, city, domain, joining_date }. */
        function paintBadge(v, status) {
            if (!wall) return;
            var line = function (label, value) { return el('div', {}, [el('dt', { text: label }), el('dd', value ? { text: value } : { class: 'og-blank' })]); };
            var s = BADGE_STATUS[status];
            var badge = el('div', { class: 'og-badge', 'data-status': status }, [
                el('span', { class: 'og-slot' }),
                el('img', { src: '/assets/logo.png', alt: '', class: 'og-badge-logo' }),
                el('div', { class: 'og-badge-who' }, [
                    el('span', { class: 'og-face' }, [initials(v.name) || icon('users')]),
                    el('div', {}, [el('strong', { class: v.name ? '' : 'og-faint', text: v.name || 'Your name' }), el('span', { text: categoryLabel(v.category) || 'Newly placed' })])
                ]),
                el('p', { class: 'og-badge-company' + (v.company ? '' : ' og-faint'), text: v.company || 'Your company' }),
                el('dl', {}, [line('City', v.city), line('Domain', v.domain), line('Joining', ui.longDate(v.joining_date))]),
                el('p', { class: 'og-badge-status' }, [icon(s[0]), el('span', { text: s[1] })])
            ]);
            var old = wall.querySelector('.og-badge');
            if (old) { old.replaceWith(badge); return; }
            var hang = el('div', { class: 'og-hang' });
            hang.innerHTML = LANYARD;
            hang.append(badge);
            wall.replaceChildren(hang);
        }

        function card(cls, children) { return el('section', { class: 'og-card ' + (cls || '') }, children); }

        function loadingView(text) {
            return card('og-plain', [el('div', { class: 'og-spinner', 'aria-hidden': 'true' }), el('p', { class: 'og-muted', text: text || 'Loading…' })]);
        }

        function messageView(title, body, action) {
            return card('og-plain', [el('h2', { text: title }), el('p', { class: 'og-muted', text: body }), action || null]);
        }

        function signInView() {
            var back = encodeURIComponent('/offer-groups');
            return messageView('Sign in to share your offer letter', 'Use the account you use on My Student Club. It takes a few seconds.',
                el('a', { class: 'og-btn og-btn-primary', href: '/login.html?redirect=' + back, text: 'Sign in' }));
        }

        function groupCard(g) {
            var where = [g.company, g.city].filter(Boolean).join(', ') || 'Every MSC student who got placed';
            return el('li', { class: 'og-group' }, [
                el('span', { class: 'og-group-icon' }, [icon(g.kind === 'general' ? 'users' : 'building')]),
                el('div', { class: 'og-group-text' }, [el('strong', { text: g.title }), el('span', { class: 'og-muted', text: where })]),
                el('a', { class: 'og-btn og-btn-wa', href: g.url, target: '_blank', rel: 'noopener noreferrer', text: 'Join' })
            ]);
        }

        /** Under the verified badge: a LinkedIn post with the badge as its picture. LinkedIn takes text from a link but
         *  no picture, so phones get the share sheet and computers get the picture copied (or saved) to add to the post. */
        function shareView(r) {
            var post = 'Happy to share that I am joining ' + r.company + (r.city ? ', ' + r.city : '') + '! Grateful to everyone who helped me along the way, including My Student Club. #CA #NewBeginnings';
            var url = 'https://www.linkedin.com/feed/?shareActive=true&text=' + encodeURIComponent(post);
            var phone = !!(global.matchMedia && global.matchMedia('(pointer: coarse)').matches);
            var nav = global.navigator || {};
            var file = null, saveUrl = '';
            var write = el('a', { class: 'og-btn og-share-btn', target: '_blank', rel: 'noopener noreferrer', href: url });
            write.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.4 2H3.6A1.6 1.6 0 0 0 2 3.6v16.8A1.6 1.6 0 0 0 3.6 22h16.8a1.6 1.6 0 0 0 1.6-1.6V3.6A1.6 1.6 0 0 0 20.4 2zM8 19H5V9.5h3V19zM6.5 8.2a1.7 1.7 0 1 1 0-3.5 1.7 1.7 0 0 1 0 3.5zM19 19h-3v-4.7c0-1.2-.4-2-1.5-2-1.2 0-1.8.8-1.8 2V19h-3V9.5h3v1.3c.4-.7 1.4-1.6 3-1.6 2.1 0 3.3 1.4 3.3 4V19z"/></svg>';
            write.append(document.createTextNode('Post it on LinkedIn'));
            var hint = el('p', { role: 'status', text: 'Tag My Student Club. We will like, comment and repost it.' });
            var save = el('a', { class: 'og-share-save', download: 'my-msc-card.png', text: 'Save card as a picture', hidden: '' });
            var canShare = function () { try { return !!(phone && file && nav.canShare && nav.canShare({ files: [file] })); } catch (e) { return false; } };
            cardImage(r, ui.longDate(r.joining_date)).then(function (blob) {
                if (!blob) return;
                file = typeof File === 'function' ? new File([blob], 'my-msc-card.png', { type: 'image/png' }) : null;
                if (global.flutter_inappwebview) return; // the app cannot save a picture from a page
                saveUrl = URL.createObjectURL(blob);
                save.href = saveUrl;
                save.hidden = false;
            });
            write.addEventListener('click', function (e) {
                if (canShare()) {
                    e.preventDefault();
                    nav.share({ files: [file], text: post }).catch(function () {});
                    return;
                }
                if (!file || phone || global.flutter_inappwebview) { hint.textContent = 'Add a picture of your card to the post, and tag My Student Club.'; return; } // plain link
                e.preventDefault();
                var copied = global.ClipboardItem && nav.clipboard && nav.clipboard.write
                    ? nav.clipboard.write([new global.ClipboardItem({ 'image/png': file })]).then(function () { return true; }, function () { return false; })
                    : Promise.resolve(false);
                var slow = new Promise(function (done) { setTimeout(function () { done(false); }, 1500); });
                Promise.race([copied, slow]).then(function (ok) { // the tab opens after the copy: a page without focus may not copy
                    if (!ok && saveUrl) save.click();
                    hint.textContent = ok ? 'Your card is copied. Paste it into the post and tag My Student Club.' : 'Your card is in Downloads. Add it to the post and tag My Student Club.';
                    var tab = global.open(url, '_blank');
                    if (tab) tab.opener = null; else file = null; // blocked: the next click is a plain link
                });
            });
            return el('div', { class: 'og-share' }, [write, hint, save]);
        }

        function successView(r) {
            var groups = safeGroups(r.groups);
            var email = state.session && state.session.user.email;
            paintBadge(r, 'verified');
            if (sharing) sharing.remove();
            sharing = shareView(r);
            if (wall) wall.after(sharing);
            return card('og-success', [
                el('h2', { class: 'og-hogaya', 'data-autofocus': '' }, [document.createTextNode('Hogaya! '), el('span', { 'aria-hidden': 'true', text: '❤️' })]),
                el('h3', { class: 'og-groups-title', text: groups.length ? 'Here are your group links' : 'Your group is on the way' }),
                groups.length ? el('ul', { class: 'og-groups' }, groups.map(groupCard)) : null,
                r.has_company_group ? null : el('p', { class: 'og-note' }, [icon('clock'), el('span', { text: 'You are verified. We will email you' + (email ? ' at ' + email : '') + ' when your ' + r.company + ' group is ready.' })]),
                el('div', { class: 'og-message' }, successMessage(r.name, r.category).map(function (t) { return el('p', { text: t }); }))
            ]);
        }

        function reviewView(r) {
            var why = (r.reasons || []).map(function (x) { return REVIEW_REASONS[x]; }).filter(Boolean)[0];
            paintBadge(r, 'review');
            return card('og-plain og-review', [
                el('h2', { 'data-autofocus': '', text: 'Almost there, ' + firstName(r.name) + '!' }),
                el('p', { text: 'Your ' + (r.company || '') + ' offer letter needs a quick check by the MSC team' + (why ? ' (' + why + ')' : '') + '. It happens sometimes, nothing to worry about.' }),
                el('p', { class: 'og-note' }, [icon('clock'), el('span', { text: 'We will check it within 24 hours. Your groups will appear right here, and we will email you too.' })])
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

        function field(label, input, id, control, hint) {
            return el('div', { class: 'og-field', 'data-field': id }, [
                el('label', { for: input.id, id: input.id + '-label', text: label }), control || input, hint ? el('p', { class: 'og-hint', text: hint }) : null,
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
            var city = el('input', { id: 'og-city', name: 'city', type: 'text', maxlength: '60', placeholder: 'City you will work in', required: '' });
            var domain = el('select', { id: 'og-domain', name: 'domain' });
            var date = el('input', { id: 'og-date', name: 'joining_date', type: 'date', required: '', min: addDays(todayIso(now()), -400), max: addDays(todayIso(now()), 550) });
            var name = el('input', { id: 'og-name', name: 'name', type: 'text', autocomplete: 'name', maxlength: '100', required: '' });
            company.value = v.company || '';
            city.value = v.city || '';
            date.value = v.joining_date || '';
            name.value = v.name || '';
            var checkedCategory = function () { var r = chips.querySelector('input[name=category]:checked'); return r ? r.value : ''; };
            var preview = function () {
                paintBadge({ name: name.value.trim(), category: checkedCategory(), company: company.value.trim(), city: city.value.trim(), domain: domain.value, joining_date: date.value }, state.prepared ? 'added' : 'none');
            };

            var newHint = el('p', { class: 'og-hint og-new-company', text: 'New company: our team will check the name. Your letter is verified as usual.', hidden: '' });
            var showNewHint = function () { newHint.hidden = !isAdded(company.value); };
            var companyBox = companyPicker(company, {
                lists: companyLists,
                first: function () { return state.data ? QUICK_COMPANIES : []; },
                search: searchFirms,
                addLabel: function (q) { return '+ Add "' + q + '" as my company'; },
                onPick: function (picked, isNew) { if (isNew) v.added = companyKey(picked); showNewHint(); preview(); }
            });
            showNewHint();
            var cityBox = picker(city, {
                match: function (q) { return matchCities(q, state.data); },
                known: function (q) { return snapCity(q, state.data); },
                first: function () { return state.data ? QUICK_CITIES : []; },
                onPick: preview
            });

            function fillDomains() {
                var cat = CATEGORIES.filter(function (c) { return c.id === checkedCategory(); })[0];
                domain.replaceChildren(el('option', { value: '', text: cat ? 'Choose your domain' : 'Pick “Joining as” first' }));
                (cat ? state.domains[cat.domains] || [] : []).forEach(function (d) {
                    domain.append(typeof d === 'string' ? el('option', { value: d, text: d })
                        : el('optgroup', { label: d.group || '' }, (d.items || []).map(function (i) { return el('option', { value: i, text: i }); })));
                });
                domain.disabled = !cat;
                domain.value = v.domain || '';
                if (domain.selectedIndex < 0) domain.selectedIndex = 0;
            }
            fillDomains();

            // The file picker and its states.
            var fileInput = el('input', { id: 'og-file', name: 'offer_letter', type: 'file', accept: 'application/pdf,image/png,image/jpeg,image/heic,image/webp,.pdf,.jpg,.jpeg,.png,.heic,.webp', class: 'og-file-input', 'aria-labelledby': 'og-letter-title', 'aria-describedby': 'og-file-error' });
            var drop = el('label', { class: 'og-drop', for: 'og-file' }, [
                el('span', { class: 'og-drop-icon' }, [icon('file')]),
                el('span', { class: 'og-drop-text' }, [
                    el('strong', { text: 'Upload your offer letter' }),
                    el('span', { class: 'og-muted', text: 'PDF, JPG or PNG, up to 10 MB. A screenshot of the offer email works too.' })
                ])
            ]);
            var fileBox = el('div', { class: 'og-file-box', hidden: '' });
            var passwordBox = el('div', { class: 'og-password', hidden: '' });
            var fileStatus = el('p', { class: 'og-field-error', id: 'og-file-error', role: 'alert' });
            var fileWrap = el('div', { class: 'og-field', 'data-field': 'file' }, [fileInput, drop, fileBox, passwordBox, fileStatus]);

            function showFile() {
                var p = state.prepared;
                preview();
                if (!p) { fileBox.hidden = true; drop.hidden = false; return; }
                drop.hidden = true;
                fileBox.hidden = false;
                fileStatus.textContent = '';
                var thumb = el('img', { class: 'og-thumb', alt: 'First page of your offer letter', src: 'data:image/jpeg;base64,' + p.pages[0] });
                var more = p.totalPages > MAX_PAGES ? ' (first ' + MAX_PAGES + ' of ' + p.totalPages + ' pages are checked)' : (p.totalPages > 1 ? ', ' + p.totalPages + ' pages' : '');
                var change = el('button', { type: 'button', class: 'og-link', text: 'Change file' });
                change.addEventListener('click', function () { fileInput.value = ''; state.prepared = null; state.file = null; showFile(); fileInput.click(); });
                fileBox.replaceChildren(thumb, el('div', {}, [el('strong', { text: state.file.name }), el('span', { class: 'og-ready' }, [icon('check'), document.createTextNode((p.encrypted ? 'Unlocked' : 'Ready') + more)]), change]));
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
                    showFile();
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
                    el('label', { for: 'og-pdf-password' }, [icon('lock'), document.createTextNode(wrong ? 'That password did not open it. Try again:' : 'This PDF is locked. Enter its password:')]),
                    el('div', { class: 'og-row' }, [pw, go]),
                    el('p', { class: 'og-hint', id: 'og-pdf-password-hint', text: 'Offer letters are often locked with your PAN or date of birth (check the email it came with). The password stays on your phone or laptop.' })
                );
                passwordBox.hidden = false;
                pw.focus();
            }

            fileInput.addEventListener('change', function () { handleFile(fileInput.files && fileInput.files[0]); });
            ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('og-drag'); }); });
            ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('og-drag'); }); });
            drop.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) handleFile(f); });

            var submit = el('button', { type: 'submit', class: 'og-btn og-btn-primary og-btn-block og-btn-big', text: 'Verify my offer letter' });
            var form = el('form', { class: 'og-form', novalidate: '' }, [
                notice || null,
                el('section', { class: 'og-section', 'aria-labelledby': 'og-joining-title' }, [
                    el('h2', { id: 'og-joining-title', text: 'Where are you joining?' }),
                    el('div', { class: 'og-field', 'data-field': 'category' }, [el('span', { class: 'og-label', id: 'og-cat-label', text: 'You are joining as' }), chips, el('p', { class: 'og-field-error', id: 'og-cat-error', role: 'alert' })]),
                    el('div', { class: 'og-grid' }, [
                        field('Company or firm', company, 'company', el('div', {}, [companyBox, newHint])),
                        field('City', city, 'city', cityBox),
                        field('Domain', domain, 'domain', ui.select(domain, { labelId: 'og-domain-label', title: 'Domain' })),
                        field('Joining date', date, 'joining_date', ui.date(date, { labelId: 'og-date-label', title: 'Joining date', today: todayIso(now()) }))
                    ]),
                    field('Your full name', name, 'name', null, 'As it is written on the offer letter.')
                ]),
                el('section', { class: 'og-section', 'aria-labelledby': 'og-letter-title' }, [
                    el('h2', { id: 'og-letter-title', text: 'Your offer letter' }),
                    fileWrap
                ]),
                submit
            ]);
            form.addEventListener('change', function (e) {
                if (e.target && e.target.name === 'category') { v.domain = ''; fillDomains(); }
                var box = e.target && e.target.closest ? e.target.closest('[data-field]') : null;
                if (box && e.target.value && e.target.type !== 'file') setError(box.getAttribute('data-field'), ''); // fixed: the message can go
                preview();
            });
            form.addEventListener('input', preview);
            if (state.prepared && state.file) showFile(); else preview();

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
                preview();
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
                    var target = form.querySelector('[data-field="' + first + '"] input, [data-field="' + first + '"] select');
                    if (target) target.focus();
                    return false;
                }
                return true;
            }

            function confirmDialog() {
                var tick = el('input', { type: 'checkbox', id: 'og-confirm' });
                var yes = el('button', { type: 'button', class: 'og-btn og-btn-primary', text: 'Yes, verify it', disabled: '' });
                var back = el('button', { type: 'button', class: 'og-btn og-btn-ghost', text: 'Go back' });
                var fact = function (label, value) { return el('div', {}, [el('dt', { text: label }), el('dd', { text: value })]); };
                var dialog = el('div', { class: 'og-modal ou-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'og-confirm-title' }, [
                    el('div', { class: 'og-modal-card ou-dialog' }, [
                        el('h2', { id: 'og-confirm-title', text: 'Before you send it' }),
                        el('dl', { class: 'og-summary' }, [
                            fact('Company', v.company), fact('Joining as', categoryLabel(v.category)), fact('City', v.city), fact('Joining date', ui.longDate(v.joining_date))
                        ]),
                        el('div', { class: 'og-warn' }, [icon('alert'), el('div', {}, [
                            el('strong', { text: 'You can do this only once.' }),
                            el('p', { text: "Please don't share the offer letter of a company you are not going to join, or a fake offer letter. That will permanently ban your MSC account." })
                        ])]),
                        el('label', { class: 'og-check', for: 'og-confirm' }, [tick, el('span', { text: 'This is my own offer letter and I am joining ' + v.company + '.' })]),
                        el('div', { class: 'ou-dialog-actions' }, [back, yes])
                    ])
                ]);
                var close = function () { dialog.remove(); document.removeEventListener('keydown', onKey); submit.focus(); };
                var onKey = function (e) { if (e.key === 'Escape') close(); };
                tick.addEventListener('change', function () { yes.disabled = !tick.checked; });
                back.addEventListener('click', close);
                yes.addEventListener('click', function () { dialog.remove(); document.removeEventListener('keydown', onKey); show(questionsView(), 'questions'); });
                document.addEventListener('keydown', onKey);
                ui.trap(dialog);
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
            var go = function (n) { show(questionsView(n), 'questions'); };

            var error = el('div', { class: 'og-alert', role: 'alert', hidden: '' });
            var back = el('button', { type: 'button', class: 'og-btn og-btn-ghost', text: 'Back' });
            back.addEventListener('click', function () { if (step === 0) show(formView(), 'form'); else go(step - 1); });
            var count = el('p', { class: 'og-qcount', text: 'Question ' + (step + 1) + ' of 3' });
            var form;

            if (step === 0) {
                var interview = el('textarea', { id: 'og-interview', name: 'interview_questions', rows: '9', maxlength: '8000', required: '', 'aria-describedby': 'og-interview-hint',
                    placeholder: v.company + ', Round 1 (technical): Explain Ind AS 115. What is deferred tax?…\nRound 2 (HR): Why ' + v.company + '? Where do you see yourself in 3 years?…\n\nOther companies, e.g. KPMG, Round 1: …' });
                interview.value = a.interview || '';
                var left = el('span', { class: 'og-count', 'aria-live': 'polite' });
                var updateCount = function () {
                    var n = interview.value.trim().length;
                    left.textContent = n < MIN_INTERVIEW ? (MIN_INTERVIEW - n) + ' more characters, please' : 'Thank you! Add anything else you remember.';
                    left.classList.toggle('og-count-ok', n >= MIN_INTERVIEW);
                };
                interview.addEventListener('input', function () { a.interview = interview.value; updateCount(); });
                updateCount();
                form = el('form', { class: 'og-form og-questions', novalidate: '', 'data-step': '0' }, [
                    count,
                    el('h2', { 'data-autofocus': '' }, [el('label', { for: 'og-interview', text: 'What were you asked in your interviews?' })]),
                    el('p', { class: 'og-lead', id: 'og-interview-hint', text: 'Someone is preparing for the same interview you just cleared. Please be detailed: every question you remember, round by round, technical and HR. Add the other companies you interviewed with too, with their names. We share questions with students without your name.' }),
                    el('div', { class: 'og-field', 'data-field': 'interview' }, [interview, left, el('p', { class: 'og-field-error', id: 'og-interview-error', role: 'alert' })]),
                    el('div', { class: 'og-row og-row-end' }, [back, el('button', { type: 'submit', class: 'og-btn og-btn-primary', text: 'Next' })])
                ]);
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
                var share = el('a', { class: 'og-btn og-btn-wa og-btn-block og-btn-big', href: hrWhatsAppLink(v.company), target: '_blank', rel: 'noopener noreferrer' }, [icon('chat'), document.createTextNode('Share HR contacts on WhatsApp')]);
                var next = el('button', { type: 'submit', class: 'og-btn og-btn-primary', text: a.sharedHr ? 'Done, next' : 'I don\'t have any, next' });
                share.addEventListener('click', function () { a.sharedHr = true; next.textContent = 'Done, next'; });
                form = el('form', { class: 'og-form og-questions', novalidate: '', 'data-step': '1' }, [
                    count,
                    el('h2', { 'data-autofocus': '', text: 'Have an HR\'s number? Share it with us' }),
                    el('p', { class: 'og-lead', text: 'The HR or recruiter you spoke to here, or at any company you interviewed with. It would be really, really helpful for someone in need. We only message them to help with their hiring, and we never mention you.' }),
                    share,
                    el('ol', { class: 'og-howto' }, [
                        el('li', { text: 'Tap the button. WhatsApp opens a chat with MSC (' + DESK_DISPLAY + ').' }),
                        el('li', { text: 'Tap 📎 (or +), then Contact, and pick the HR. Send as many as you have.' })
                    ]),
                    el('div', { class: 'og-row og-row-end' }, [back, next])
                ]);
                form.addEventListener('submit', function (e) { e.preventDefault(); go(2); });
            } else {
                var pledge = el('input', { type: 'checkbox', id: 'og-pledge' });
                pledge.checked = !!a.pledge;
                pledge.addEventListener('change', function () { a.pledge = pledge.checked; });
                var submitBtn = el('button', { type: 'submit', class: 'og-btn og-btn-primary', text: 'Submit and get my groups' });
                form = el('form', { class: 'og-form og-questions', novalidate: '', 'data-step': '2' }, [
                    count,
                    el('h2', { 'data-autofocus': '', text: 'One last thing: pass on vacancies' }),
                    el('p', { class: 'og-lead' }, [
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
                ]);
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
            paintBadge(state.values, 'checking');
            var view = card('og-plain og-checking', [
                el('h2', { text: 'Checking your offer letter…' }),
                el('p', { class: 'og-lead', text: 'This takes up to a minute. Please keep this page open.' }),
                el('div', { class: 'og-checking-body' }, [
                    el('div', { class: 'og-scan', 'aria-hidden': 'true' }, [el('img', { alt: '', src: 'data:image/jpeg;base64,' + state.prepared.pages[0] })]),
                    list
                ])
            ]);
            view._stop = function () { clearInterval(timer); };
            return view;
        }

        async function send() {
            if (state.busy) return;
            state.busy = true;
            var view = verifyingView();
            show(view, 'checking');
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
            var v = state.values;
            if (r.ok && r.status === 'verified') { show(successView(Object.assign({}, v, r)), 'verified'); return; }
            if (r.ok && r.status === 'review') { show(reviewView(Object.assign({}, v, { company: r.company || v.company })), 'review'); return; }
            if (r.error === 'sign_in') { show(signInView()); return; }
            if (r.error === 'already_done' || r.error === 'banned' || r.error === 'revoked') { start(); return; }
            var message = r.message || 'Something went wrong. Please try again.';
            if (r.ok && r.status === 'rejected') {
                if (typeof r.tries_left_today === 'number') message += r.tries_left_today > 0 ? ' (' + r.tries_left_today + ' more ' + (r.tries_left_today === 1 ? 'try' : 'tries') + ' today.)' : ' You can try again tomorrow.';
                // The letter was fine, the form was not: keep the letter so only the form needs changing.
                if (r.code !== 'company_mismatch' && r.code !== 'form_mismatch') {
                    state.prepared = null;
                    state.file = null;
                }
            }
            show(formView(alertBox(message)), 'form');
            (r.code === 'form_mismatch' && Array.isArray(r.fields) ? r.fields : []).forEach(function (f) {
                var note = root.querySelector('[data-field="' + String(f).replace(/\W/g, '') + '"] .og-field-error');
                if (note) note.textContent = 'This is different on your letter.';
            });
        }

        function alertBox(text) { return el('div', { class: 'og-alert', role: 'alert', 'data-autofocus': '' }, [icon('alert'), el('span', { text: text })]); }

        // ---- start ----

        async function loadData() {
            var get = function (url) { return fetchImpl(url, { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
            var both = await Promise.all([get('/assets/data/offer-companies.json'), get('/assets/data/offer-domains.json')]);
            state.data = both[0];
            state.domains = both[1] || {};
        }

        async function start() {
            root.setAttribute('aria-busy', 'true');
            paintBadge({}, 'none');
            show(loadingView(), 'loading');
            var c = client();
            if (!c) { show(messageView('Something did not load', 'Please refresh the page.', null)); return; }
            var sess = await c.auth.getSession();
            state.session = sess && sess.data ? sess.data.session : null;
            if (!state.session) { show(signInView(), 'signin'); return; }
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
            if (claim && claim.status === 'verified') { show(successView(Object.assign({}, claim, { groups: s.groups, has_company_group: s.has_company_group })), 'verified'); return; }
            if (claim && claim.status === 'review') { show(reviewView(claim), 'review'); return; }
            if (claim && claim.status === 'revoked') {
                show(messageView('Your earlier offer letter was withdrawn', 'The MSC team withdrew your earlier claim. Please write to us to sort it out.', el('a', { class: 'og-btn og-btn-ghost', href: '/contact.html', text: 'Contact us' })));
                return;
            }
            var notice = null;
            if (s.rejection) {
                var reason = String(s.rejection.note || '').trim().replace(/[.\s]+$/, '');
                notice = alertBox('The MSC team could not accept your ' + s.rejection.company + ' offer letter.' + (reason ? ' Reason: ' + reason + '.' : '') + ' Please upload it again.');
            }
            if (s.rejected_today >= 5) notice = alertBox("You've tried a few times today. Please try again tomorrow.");
            show(formView(notice), 'form');
        }

        start();
        return { start: start, state: state };
    }

    var api = { init: init, companyKey: companyKey, listedCompany: listedCompany, matchCompanies: matchCompanies, matchCities: matchCities, companyPicker: companyPicker, picker: picker, hrWhatsAppLink: hrWhatsAppLink, successMessage: successMessage, firstName: firstName, initials: initials, snapCompany: snapCompany, snapCity: snapCity, safeGroups: safeGroups, prepareFile: prepareFile, PasswordNeeded: PasswordNeeded, VERIFY_URL: VERIFY_URL };
    if (typeof module === 'object' && module.exports) module.exports = api;
    global.MSCOfferGroups = api;
    if (typeof document !== 'undefined' && !global.MSC_OFFER_GROUPS_MANUAL) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { init(); });
        else init();
    }
})(typeof window !== 'undefined' ? window : globalThis);
