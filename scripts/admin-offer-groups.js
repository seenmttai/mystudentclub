/**
 * /admin-offer-groups (super admins): WhatsApp group links for /offer-groups, the review queue of doubtful offer
 * letters (approve / reject / ban), verified students still waiting for a company group, and every claim.
 * Everything goes through the admin_offer_* RPCs (migration 202610310001_offer_groups.sql), each gated by
 * is_super_admin(). Letters open through short-lived signed URLs from the private offer-letters bucket.
 * "Interview answers" and "HR contacts" come from the "help the next student" step (migration
 * 202611170001_offer_insights.sql): read the answers, message each HR once with the intro below, mark it sent.
 * Load offer-ui.js (icons, dropdown, dialogs) and offer-groups.js (the company list) first.
 */
(function (global) {
    'use strict';

    var CATEGORY_LABELS = { all: 'All categories', articleship: 'Articleship', 'industrial-training': 'Industrial Training', 'ca-fresher': 'CA Fresher', 'semi-qualified': 'Semi Qualified CA' };
    var REASONS = {
        company_unclear: 'Issuer not clear', name_mismatch: 'Name differs from account', suspected_edit: 'Looks edited',
        suspected_fake: 'Looks fake', duplicate_letter: 'Same letter on another account', not_clearly_an_offer: 'Not clearly an offer',
        needs_human: 'Checker could not finish', company_mismatch: 'Different company', not_offer_letter: 'Not an offer letter', unreadable: 'Unreadable', form_mismatch: 'Form differs from letter'
    };
    var NOTES = { company_related: 'Group company', category_differs: 'Category differs', joining_date_differs: 'Joining date differs', city_differs: 'City differs', domain_differs: 'Domain differs' };
    var STATUS = { verified: ['Verified', 'green'], review: ['To review', 'amber'], rejected: ['Rejected', 'red'], revoked: ['Withdrawn', 'red'] };
    var REJECT_REASONS = ['The name on the letter is different from your MSC name', 'We could not read the letter clearly', 'The letter is from a different company', 'This is not an offer letter'];
    var BAN_REASONS = ['Fake / edited offer letter', 'Someone else\'s offer letter', 'Not joining this company'];
    var ENOUGH = 5; // students waiting before a company group is worth making
    var QUIET_MS = 800; // after an action, before the next one is taken
    var LINK = /^https:\/\/(chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}|(www\.)?whatsapp\.com\/channel\/[A-Za-z0-9]{10,40})\/?(\?[A-Za-z0-9_=&.-]*)?$/;

    function el(tag, attrs, children) {
        var node = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) {
            if (k === 'text') node.textContent = attrs[k];
            else if (k === 'class') node.className = attrs[k];
            else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
            else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) node.setAttribute(k, attrs[k]);
        });
        (children || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) node.append(c); });
        return node;
    }
    var date = function (s) { return s ? new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
    var dateTime = function (s) { return s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''; };
    var day = function (s) { return s ? new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''; };
    var statusChip = function (s) { return chip((STATUS[s] || [s])[0], (STATUS[s] || [])[1]); };
    var chip = function (text, kind) { return el('span', { class: 'aog-chip aog-chip-' + (kind || 'grey'), text: text }); };

    /** The intro the team sends an HR a student shared (WhatsApp or email). */
    function hrIntro(name) {
        var first = String(name || '').trim().split(/\s+/)[0];
        return 'Hi' + (first ? ' ' + first : '') + ', this is Team My Student Club (MSC). We help companies hire CA students for Industrial Training and Articleship, and CA Freshers.\n\n'
            + 'If you are going to hire for industrial training anytime soon, please let us know. We will be really glad to help you with the right talent who can join immediately, as per your specific criteria.\n\n'
            + 'You can also post the role on hire.mystudentclub.com and use our AI tools to shortlist. Thank you!';
    }

    function csv(rows) {
        var cols = ['created_at', 'status', 'name', 'email', 'category', 'company', 'city', 'domain', 'joining_date', 'reasons', 'notes'];
        var esc = function (v) { var s = Array.isArray(v) ? v.join('; ') : String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; /* else Excel runs it as a formula */ return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
        return [cols.join(',')].concat(rows.map(function (r) { return cols.map(function (c) { return esc(r[c]); }).join(','); })).join('\n');
    }

    function init(opts) {
        var o = opts || {};
        var root = o.root || document.getElementById('aog-app');
        if (!root) return null;
        var ui = global.MSCOfferUI; // offer-ui.js: icons, dropdown, dialogs
        var og = global.MSCOfferGroups; // offer-groups.js: the company dropdown and its spelling rules
        var icon = ui.icon;
        var client = o.client || global.supabaseClient || (typeof global.getSupabaseClient === 'function' ? global.getSupabaseClient() : null);
        /** d: { title, text, value, label, choices, multiline, confirm, danger } → the text, or null when cancelled. */
        var ask = function (d) { return o.prompt ? Promise.resolve(o.prompt(d.title, d.value)) : ui.ask({ title: d.title, text: d.text, confirm: d.confirm, danger: d.danger, input: { label: d.label, value: d.value, choices: d.choices, multiline: d.multiline } }); };
        var sure = function (d) { return o.confirm ? Promise.resolve(o.confirm(d.title)) : ui.ask(d); };
        var state = { tab: 'review', data: null, approved: [], firms: [], counts: {}, open: {} };
        var companyLists = function () { return [state.data, state.approved.concat(state.firms)]; };
        var listed = function (name) { var l = companyLists(); return og.listedCompany(name, l[0], l[1]); };
        var sameCompany = function (a, b) { return og.companyKey(a) === og.companyKey(b); };
        var withDropdown = function (input, addLabel, onPick) { return og.companyPicker(input, { lists: companyLists, addLabel: addLabel, onPick: onPick }); };
        var status = el('p', { class: 'aog-status', role: 'status' });
        var body = el('div', { class: 'aog-body' });
        var tabs = el('nav', { class: 'aog-tabs', 'aria-label': 'Sections' });
        var title = el('h1', {});
        var about = el('p', { class: 'aog-about' });
        var drawer = el('div', {});
        var hideTimer = null;

        function say(text, bad) {
            clearTimeout(hideTimer);
            status.replaceChildren();
            status.className = 'aog-status' + (bad ? ' aog-bad' : '');
            if (!text) return;
            status.append(icon(bad ? 'alert' : 'check'), el('span', { text: text }), el('button', { type: 'button', class: 'aog-status-x', 'aria-label': 'Close message', onclick: function () { say(''); } }, [icon('x')]));
            if (!bad) hideTimer = setTimeout(function () { say(''); }, 9000);
        }
        var fail = function (e) { say(e.message, true); };
        /**
         * One action at a time. The next letter (or contact) opens with its buttons in the very same place, so a second
         * click on "Approve" must not land on it: clicks are ignored while an action runs and for a moment after.
         * `asked`: they already answered a dialog about this one, so it is not a stray click.
         */
        var working = false, quietUntil = 0;
        async function act(box, fn, asked) {
            if (working || (!asked && Date.now() < quietUntil)) return;
            var buttons = Array.prototype.filter.call(box.querySelectorAll('button'), function (b) { return !b.disabled; });
            working = true;
            buttons.forEach(function (b) { b.disabled = true; });
            try { await fn(); } catch (e) { fail(e); }
            buttons.forEach(function (b) { b.disabled = false; });
            working = false;
            quietUntil = Date.now() + QUIET_MS;
        }
        async function rpc(fn, args) {
            var r = await client.rpc(fn, args || {});
            if (r.error) throw new Error(r.error.message || 'Something went wrong');
            return r.data;
        }
        var button = function (text, onclick, cls, ic) { return el('button', { type: 'button', class: 'aog-btn' + (cls ? ' ' + cls : ''), onclick: onclick }, [ic ? icon(ic) : null, document.createTextNode(text)]); };
        var empty = function (ic, heading, text) { return el('div', { class: 'aog-empty' }, [icon(ic), el('h2', { text: heading }), text ? el('p', { text: text }) : null]); };
        var searchBox = function (placeholder, label, load) {
            var t;
            var input = el('input', { type: 'search', placeholder: placeholder, 'aria-label': label });
            input.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { load().catch(fail); }, 300); });
            return { input: input, box: el('div', { class: 'aog-search' }, [icon('search'), input]) };
        };

        var TABS = [
            ['review', 'To review', 'inbox', 'Letters the checker was not sure about. Compare what the student typed with the letter, then decide.'],
            ['groups', 'Group links', 'chat', 'The WhatsApp groups students get once their letter is verified.'],
            ['missing', 'Missing groups', 'hourglass', 'Verified students whose company has no group yet. When about 5 are waiting, make the WhatsApp group and add its link: they are emailed to come and join.'],
            ['claims', 'All claims', 'list', 'Every offer letter students have shared.'],
            ['answers', 'Interview answers', 'book', 'What students were asked in their interviews, for the interview-prep material. Share questions without the student\'s name.'],
            ['hr', 'HR contacts', 'phone', 'Students forward HR contact cards on WhatsApp to 81041 35784, so most arrive in the desk inbox. Message each contact saved here once with the intro (it never mentions the student), then mark it messaged.']
        ];

        function renderTabs() {
            tabs.replaceChildren.apply(tabs, TABS.map(function (t) {
                var n = state.counts[t[0]];
                var on = state.tab === t[0];
                return el('button', { type: 'button', class: 'aog-tab' + (on ? ' aog-tab-on' : ''), 'aria-current': on ? 'page' : null, onclick: function () { state.tab = t[0]; show(); } },
                    [icon(t[2]), document.createTextNode(t[1]), n ? el('span', { class: 'aog-count', text: String(n) }) : null]);
            }));
            var on = tabs.querySelector('.aog-tab-on');
            tabs.scrollLeft = on.offsetLeft - 16; // on a phone the row scrolls sideways
            var now = TABS.filter(function (t) { return t[0] === state.tab; })[0];
            title.textContent = now[1];
            about.textContent = now[3];
        }

        async function show(done) {
            renderTabs();
            say('');
            closeDrawer();
            var page = el('div', { class: 'aog-page-body aog-loading' }); // a slow tab left behind fills its own, detached page
            body.replaceChildren(page);
            try {
                await ({ review: showClaims, claims: showClaims, groups: showGroups, missing: showMissing, answers: showAnswers, hr: showHr })[state.tab](page, state.tab);
                if (typeof done === 'string') say(done);
            } catch (e) { fail(e); }
            page.classList.remove('aog-loading');
        }

        // ---- side panel for forms ----

        function closeDrawer() { drawer.replaceChildren(); }
        /** Opens a form in the side panel; Cancel, ✕, Escape and a click outside close it. */
        function openDrawer(heading, form) {
            var before = document.activeElement;
            var close = function () { closeDrawer(); if (before && before.focus) before.focus(); };
            var panel = el('div', { class: 'aog-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': heading }, [
                el('div', { class: 'aog-drawer-head' }, [el('h2', { text: heading }), el('button', { type: 'button', class: 'aog-x', 'aria-label': 'Close', onclick: close }, [icon('x')])]), form
            ]);
            var veil = el('div', { class: 'aog-veil' }, [panel]);
            veil.addEventListener('mousedown', function (e) { if (e.target === veil) close(); });
            veil.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
            ui.trap(panel);
            form.querySelector('.aog-cancel').addEventListener('click', close);
            drawer.replaceChildren(veil);
            var first = form.querySelector('input');
            if (first) first.focus();
        }

        // ---- claims: a list on the left, one letter on the right ----

        async function loadLetter(c, holder) {
            var pages = c.page_paths || [];
            var all = pages.concat(c.file_path ? [c.file_path] : []);
            if (!all.length) { holder.replaceChildren(el('p', { class: 'aog-muted', text: 'No file was saved with this letter.' })); return; }
            holder.replaceChildren(el('p', { class: 'aog-muted', text: 'Opening the letter…' }));
            var sign = function () { return Promise.all(all.map(function (p) { return client.storage.from('offer-letters').createSignedUrl(p, 600); })); };
            var signed = await sign();
            var bad = signed.filter(function (r) { return r.error; })[0];
            if (bad) { holder.replaceChildren(el('p', { class: 'aog-bad', text: 'Could not open the letter: ' + bad.error.message })); return; }
            var link = function (url, cls, children) { return el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: cls }, children); };
            holder.replaceChildren.apply(holder, [
                el('div', { class: 'aog-letter-head' }, [el('h3', { text: 'The letter' }), c.file_path ? link(signed[pages.length].data.signedUrl, 'aog-link', [document.createTextNode('Open original file'), icon('out')]) : null])
            ].concat(pages.map(function (p, i) {
                return link(signed[i].data.signedUrl, 'aog-sheet', [el('img', { src: signed[i].data.signedUrl, alt: 'Page ' + (i + 1) + ' of the letter, open full size' })]);
            })));
            // The links last 10 minutes: renew them for as long as the letter stays open.
            var sheets = Array.prototype.slice.call(holder.querySelectorAll('.aog-sheet')).concat(Array.prototype.slice.call(holder.querySelectorAll('.aog-letter-head a')));
            (function renew() {
                setTimeout(async function () {
                    if (!holder.isConnected) return;
                    var fresh = await sign().catch(function () { return []; });
                    sheets.forEach(function (a, i) { if (fresh[i] && fresh[i].data) a.href = fresh[i].data.signedUrl; });
                    renew();
                }, 9 * 60 * 1000);
            })();
        }

        /** What the student typed next to what the checker read, with the differences it found marked. */
        function compare(c) {
            var ai = c.ai || {};
            var flags = (c.reasons || []).concat(c.notes || []);
            var has = function (f) { return flags.indexOf(f) >= 0; };
            var role = (CATEGORY_LABELS[c.category] || c.category) + (c.domain ? ', ' + c.domain : '');
            var rows = [
                ['Name', c.name, ai.candidate_name, has('name_mismatch')],
                ['Company', c.company, ai.issuer_as_printed, has('company_unclear') || has('company_mismatch') || has('company_related')],
                ['City', c.city, ai.work_city, has('city_differs')],
                ['Joining', date(c.joining_date), /^\d{4}-\d\d-\d\d$/.test(ai.joining_date || '') ? date(ai.joining_date) : ai.joining_date, has('joining_date_differs')],
                ['Role', role, ai.designation, has('category_differs') || has('domain_differs')]
            ];
            return el('table', { class: 'aog-compare' }, [
                el('thead', {}, [el('tr', {}, [el('td', {}), el('th', { scope: 'col', text: 'Student typed' }), el('th', { scope: 'col', text: 'On the letter' })])]),
                el('tbody', {}, rows.map(function (r) {
                    return el('tr', { class: r[3] ? 'aog-differs' : '' }, [
                        el('th', { scope: 'row', text: r[0] }), el('td', { text: r[1] || '' }),
                        el('td', {}, [r[2] ? document.createTextNode(r[2]) : el('span', { class: 'aog-muted', text: 'Not found' }), r[3] ? el('span', { class: 'aog-flag' }, [icon('alert'), document.createTextNode('Check')]) : null])
                    ]);
                }))
            ]);
        }

        function claimCard(c, reload, back) {
            var ai = c.ai || {};
            var letter = el('div', { class: 'aog-letter' });
            var decide = function (decision, note, done) {
                return act(card, async function () { await rpc('admin_offer_claim_decide', { p_id: c.id, p_decision: decision, p_note: note || null }); await reload(); say(done); }, decision !== 'approve');
            };
            var reject = async function () {
                var note = await ask({ title: 'Reject this letter?', text: 'The student sees your reason, gets it by email, and can upload again.', label: 'Reason', value: '', choices: REJECT_REASONS, confirm: 'Reject letter', danger: true });
                if (note !== null) decide('reject', note, 'Rejected. ' + c.name + ' can upload again.');
            };
            var withdraw = async function () {
                if (await sure({ title: 'Withdraw ' + c.name + '\'s groups?', text: 'They stop seeing the group links here and are asked to write to MSC. Remove them from the WhatsApp group yourself.', confirm: 'Withdraw groups', danger: true })) decide('revoke', '', 'Groups withdrawn for ' + c.name + '.');
            };
            var ban = async function () {
                var reason = await ask({ title: 'Ban ' + c.name + ' permanently?', text: 'This blocks sign-in on the site, the app and hire.msc for ' + c.email + '.', label: 'Reason (only the team sees it)', value: 'Fake / edited offer letter', choices: BAN_REASONS, confirm: 'Ban account', danger: true });
                if (!reason) return;
                act(card, async function () {
                    var r = await rpc('admin_offer_ban', { p_claim_id: c.id, p_reason: reason });
                    await reload();
                    say(r && r.auth_banned ? 'Banned ' + c.email + '.' : 'Recorded as banned, but Supabase Auth did not take the ban. Ban the user in Supabase → Authentication too.', !(r && r.auth_banned));
                }, true);
            };
            var unban = async function () {
                if (!(await sure({ title: 'Lift the ban on ' + c.email + '?', text: 'They can sign in again.', confirm: 'Lift ban' }))) return;
                act(card, async function () { await rpc('admin_offer_unban', { p_user_id: c.user_id }); await reload(); say('Ban lifted.'); }, true);
            };
            var why = (c.reasons || []).map(function (r) { return REASONS[r] || r; }).concat((c.notes || []).map(function (n) { return NOTES[n] || n; }));
            var card = el('article', { class: 'aog-card' }, [
                el('button', { type: 'button', class: 'aog-back', onclick: back }, [icon('left'), document.createTextNode('All letters')]),
                el('header', { class: 'aog-card-head' }, [
                    el('div', {}, [el('h2', { text: c.name }), el('p', { class: 'aog-muted', text: (c.email || '') + ', sent ' + dateTime(c.created_at) })]),
                    el('div', { class: 'aog-chips' }, [statusChip(c.status), c.banned ? chip('Banned', 'red') : null, c.attempts > 1 ? chip(c.attempts + ' attempts') : null])
                ]),
                why.length ? el('ul', { class: 'aog-why', 'aria-label': 'Why it needs a look' }, why.map(function (w) { return el('li', { text: w }); })) : null,
                el('div', { class: 'aog-cols' }, [
                    el('div', { class: 'aog-facts' }, [
                        compare(c),
                        ai.summary ? el('p', { class: 'aog-summary' }, [el('b', { text: 'The checker says: ' }), document.createTextNode(ai.summary)]) : ai.error ? el('p', { class: 'aog-summary aog-bad', text: 'Checker error: ' + ai.error }) : null,
                        (ai.tamper_signs || []).length ? el('div', { class: 'aog-signs' }, [el('h3', { text: 'Signs of editing' }), el('ul', { class: 'aog-tamper' }, ai.tamper_signs.map(function (t) { return el('li', { text: t }); }))]) : null,
                        c.review_note ? el('p', { class: 'aog-summary' }, [el('b', { text: 'Team note: ' }), document.createTextNode(c.review_note + (c.reviewed_at ? ' (' + dateTime(c.reviewed_at) + ')' : ''))]) : null
                    ]),
                    letter
                ]),
                el('footer', { class: 'aog-actions' }, [
                    c.status !== 'verified' ? button('Approve', function () { decide('approve', '', 'Approved: ' + c.name + ' now sees the groups.'); }, 'aog-btn-ok', 'check') : null,
                    c.status === 'review' || c.status === 'verified' ? button('Reject (can retry)', reject) : null,
                    c.status === 'verified' ? button('Withdraw groups', withdraw) : null,
                    c.banned ? button('Lift ban', unban) : button('Ban account', ban, 'aog-btn-bad')
                ])
            ]);
            loadLetter(c, letter).catch(function (e) { letter.replaceChildren(el('p', { class: 'aog-bad', text: 'Could not open the letter: ' + e.message })); });
            return card;
        }

        async function showClaims(page, mode) {
            var reviewing = mode === 'review';
            var rows = [];
            var list = el('div', { class: 'aog-queue' });
            var detail = el('div', { class: 'aog-detail' });
            var split = el('div', { class: 'aog-split' }, [list, detail]);
            var filter = el('select', { id: 'aog-status-filter', 'aria-label': 'Status' }, [['all', 'All statuses']].concat(Object.keys(STATUS).map(function (s) { return [s, STATUS[s][0]]; })).map(function (s) { return el('option', { value: s[0], text: s[1] }); }));
            filter.value = 'verified';
            var search = searchBox('Search name, email, company, city', 'Search claims', load);

            function pick(i) {
                var c = rows[i];
                state.open[mode] = c.id;
                Array.prototype.forEach.call(list.children, function (b, n) { b.setAttribute('aria-pressed', String(n === i)); });
                detail.replaceChildren(claimCard(c, load, function () { split.classList.remove('aog-reading'); list.children[i].focus(); }));
            }
            async function load() {
                var at = rows.map(function (c) { return c.id; }).indexOf(state.open[mode]);
                rows = await rpc('admin_offer_claims', { p_status: reviewing ? 'review' : filter.value, p_search: reviewing ? null : search.input.value || null, p_limit: 500 });
                if (reviewing) { state.counts.review = rows.length; renderTabs(); }
                split.classList.remove('aog-reading');
                split.hidden = !rows.length;
                none.hidden = !!rows.length;
                list.replaceChildren.apply(list, rows.map(function (c, i) {
                    return el('button', { type: 'button', class: 'aog-row', 'aria-pressed': 'false', onclick: function () { pick(i); split.classList.add('aog-reading'); if (global.matchMedia && global.matchMedia('(max-width: 1100px)').matches) global.scrollTo(0, 0); } }, [
                        el('span', { class: 'aog-row-top' }, [el('strong', { text: c.name }), el('span', { class: 'aog-muted', text: day(c.created_at) })]),
                        el('span', { text: c.company + ', ' + (CATEGORY_LABELS[c.category] || c.category) }),
                        reviewing ? el('span', { class: 'aog-row-why', text: (c.reasons || []).map(function (r) { return REASONS[r] || r; }).join(', ') || 'Needs a look' }) : statusChip(c.status)
                    ]);
                }));
                if (!rows.length) { detail.replaceChildren(); return; }
                // Stay on the open letter; once it is decided, the one that takes its place.
                var still = rows.map(function (c) { return c.id; }).indexOf(state.open[mode]);
                pick(still >= 0 ? still : Math.min(Math.max(at, 0), rows.length - 1));
            }
            var none = reviewing ? empty('check', 'Nothing to review', 'Letters land here when the checker is not sure about them. The rest are verified on their own.') : empty('search', 'No claims match', 'Try another status or search.');
            none.hidden = true;
            if (!reviewing) {
                filter.addEventListener('change', function () { load().catch(fail); });
                page.append(el('div', { class: 'aog-toolbar' }, [ui.select(filter, { title: 'Status' }), search.box, button('Download CSV', function () {
                    var a = el('a', { href: URL.createObjectURL(new Blob([csv(rows)], { type: 'text/csv' })), download: 'offer-claims-' + new Date().toISOString().slice(0, 10) + '.csv' });
                    document.body.append(a); a.click(); a.remove();
                })]));
            }
            page.append(split, none);
            await load();
        }

        // ---- groups ----

        var fieldBox = function (label, control, input, hint) { return el('div', { class: 'aog-field' }, [el('label', { for: input.id, id: input.id + '-label', text: label }), control, hint ? el('p', { class: 'aog-hint', text: hint }) : null]); };

        /** Adds or edits a group. `g` may be a new one filled in from "Missing groups". */
        function openGroup(g) {
            var editing = !!(g && g.id);
            var category = el('select', { id: 'aog-g-cat', required: '' }, Object.keys(CATEGORY_LABELS).map(function (k) { return el('option', { value: k, text: CATEGORY_LABELS[k] }); }));
            var company = el('input', { id: 'aog-g-company', placeholder: 'Start typing, then pick it', maxlength: '80' });
            var city = el('input', { id: 'aog-g-city', placeholder: 'Every city', maxlength: '60' });
            var name = el('input', { id: 'aog-g-title', required: '', maxlength: '80', placeholder: 'e.g. MSC · Deloitte' });
            var url = el('input', { id: 'aog-g-url', required: '', type: 'url', placeholder: 'https://chat.whatsapp.com/…' });
            var active = el('input', { id: 'aog-g-active', type: 'checkbox' });
            category.value = (g && g.category) || 'all';
            company.value = (g && g.company) || '';
            city.value = (g && g.city) || '';
            name.value = (g && g.title) || '';
            url.value = (g && g.url) || '';
            active.checked = !g || g.active !== false;

            // The name follows the company until someone types their own.
            var named = company.value.trim();
            var suggested = named && name.value === 'MSC · ' + named ? name.value : '';
            var preview = el('div', { class: 'aog-preview' });
            var refresh = function () {
                var now = company.value.trim();
                if (now !== named && (!name.value || name.value === suggested)) name.value = suggested = now ? 'MSC · ' + now : '';
                named = now;
                preview.replaceChildren(el('p', { class: 'aog-hint', text: 'What students see' }), el('div', { class: 'og-group' }, [
                    el('span', { class: 'og-group-icon' }, [icon(company.value.trim() ? 'building' : 'users')]),
                    el('div', { class: 'og-group-text' }, [el('strong', { text: name.value.trim() || 'Group name' }), el('span', { class: 'og-muted', text: [company.value.trim(), city.value.trim()].filter(Boolean).join(', ') || 'Every MSC student who got placed' })]),
                    el('span', { class: 'og-btn og-btn-wa', text: 'Join' })
                ]));
            };
            // Picked from the dropdown, so a typo cannot split a company's students from their group.
            var added = (g && g.company) || '';
            var companyBox = withDropdown(company, function (q) { return '+ Use "' + q + '" as a new company'; }, function (picked, isNew) { if (isNew) added = picked; if (picked) refresh(); });
            var err = el('p', { class: 'aog-bad', role: 'alert' });
            var save = el('button', { type: 'submit', class: 'aog-btn aog-btn-ok', text: 'Save group' });
            var form = el('form', { class: 'aog-form', novalidate: '' }, [
                fieldBox('Company', companyBox, company, 'Leave it blank for a general group that every placed student gets.'),
                fieldBox('Joining as', ui.select(category, { labelId: 'aog-g-cat-label', title: 'Joining as' }), category, 'One group for everyone at the company, or one per type for big firms.'),
                fieldBox('City', city, city, 'Leave it blank unless the company has a group per city.'),
                fieldBox('WhatsApp invite link', url, url),
                fieldBox('Name students see', name, name),
                el('label', { class: 'aog-switch', for: 'aog-g-active' }, [active, el('span', { text: 'Students can join this group' })]),
                preview,
                el('p', { class: 'aog-hint', text: 'Anyone waiting for this group is emailed within 10 minutes.' }),
                err,
                el('div', { class: 'aog-actions' }, [save, el('button', { type: 'button', class: 'aog-btn aog-cancel', text: 'Cancel' })])
            ]);
            form.addEventListener('input', refresh);
            refresh();
            form.addEventListener('submit', async function (e) {
                e.preventDefault();
                err.textContent = '';
                var typed = company.value.trim();
                var picked = typed && (listed(typed) || (added && sameCompany(typed, added) ? typed : ''));
                if (typed && !picked) { err.textContent = 'Pick the company from the list, or tap "+ Use" under it.'; company.focus(); return; }
                var link = url.value.trim().replace(/\/+$/, '');
                if (!LINK.test(link)) { err.textContent = 'Use a WhatsApp invite link like https://chat.whatsapp.com/AbCdEf1234567890'; url.focus(); return; }
                if (name.value.trim().length < 2) { err.textContent = 'Give the group a name.'; name.focus(); return; }
                save.disabled = true;
                try {
                    await rpc('admin_offer_group_save', { p_id: editing ? g.id : null, p_category: category.value, p_company: picked || null, p_city: city.value.trim() || null, p_title: name.value.trim(), p_url: link, p_active: active.checked });
                    await loadApproved();
                    show('Saved. Students who match see it straight away; anyone waiting is emailed within 10 minutes.');
                } catch (e2) { err.textContent = e2.message; save.disabled = false; }
            });
            openDrawer(editing ? 'Edit group' : 'Add a group', form);
        }

        async function showGroups(page) {
            var groups = await rpc('admin_offer_groups');
            page.append(el('div', { class: 'aog-toolbar' }, [button('+ Add a group', function () { openGroup(null); }, 'aog-btn-ok')]));
            if (!groups.length) { page.append(empty('chat', 'No groups yet', 'Start with one general group for everyone, then add company groups.')); return; }
            page.append(el('table', { class: 'aog-table' }, [
                el('thead', {}, [el('tr', {}, ['Group', 'Joining as', 'Company', 'City', 'Students', ''].map(function (h) { return el('th', { text: h }); }))]),
                el('tbody', {}, groups.map(function (g) {
                    return el('tr', { class: g.active ? '' : 'aog-off' }, [
                        el('td', {}, [el('a', { href: g.url, target: '_blank', rel: 'noopener noreferrer' }, [document.createTextNode(g.title), icon('out')]), g.active ? null : chip('Off')]),
                        el('td', { 'data-label': 'Joining as', text: CATEGORY_LABELS[g.category] || g.category }),
                        el('td', { 'data-label': 'Company', text: g.company || 'Any' }),
                        el('td', { 'data-label': 'City', text: g.city || 'Any' }),
                        el('td', { 'data-label': 'Students', text: String(g.members) }),
                        el('td', { class: 'aog-row-actions' }, [
                            button('Edit', function () { openGroup(g); }, 'aog-btn-sm'),
                            button('Delete', async function () {
                                if (!(await sure({ title: 'Delete "' + g.title + '"?', text: 'Students stop seeing it. Anyone left without a group is emailed when you add a new one.', confirm: 'Delete group', danger: true }))) return;
                                try { await rpc('admin_offer_group_delete', { p_id: g.id }); show('Deleted "' + g.title + '".'); } catch (e) { fail(e); }
                            }, 'aog-btn-sm aog-btn-bad')
                        ])
                    ]);
                }))
            ]));
        }

        async function loadApproved() {
            try { state.approved = (await rpc('offer_company_list')) || []; } catch (_) { /* the dropdown still has the MSC names */ }
        }

        /** Everything the dropdown offers, loaded before the first tab so "New" is right. */
        async function loadCompanies() {
            await Promise.all([
                loadApproved(),
                rpc('admin_list_firms').then(function (f) { state.firms = (f || []).map(function (x) { return x.name; }); }).catch(function () { /* fewer suggestions */ }),
                typeof fetch === 'function' ? fetch('/assets/data/offer-companies.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { state.data = d; }).catch(function () { /* fewer suggestions */ }) : null
            ]);
        }

        /** Move a company's students into a listed one: a typo, or an old name. */
        function openMerge(r) {
            var to = el('input', { id: 'aog-m-to', maxlength: '80', placeholder: 'Start typing the right company' });
            var err = el('p', { class: 'aog-bad', role: 'alert' });
            var move = el('button', { type: 'submit', class: 'aog-btn aog-btn-ok', text: 'Move students' });
            var form = el('form', { class: 'aog-form', novalidate: '' }, [
                el('p', { text: r.students + (r.students === 1 ? ' student' : ' students') + ' typed "' + r.company + '". Pick the company it should be: they move there and get its group.' }),
                fieldBox('Right company', withDropdown(to), to),
                err,
                el('div', { class: 'aog-actions' }, [move, el('button', { type: 'button', class: 'aog-btn aog-cancel', text: 'Cancel' })])
            ]);
            form.addEventListener('submit', async function (e) {
                e.preventDefault();
                var target = listed(to.value.trim());
                if (!target) { err.textContent = 'Pick a company from the list.'; to.focus(); return; }
                if (sameCompany(target, r.company)) { err.textContent = 'That is the same company.'; to.focus(); return; }
                if (move.disabled) return;
                move.disabled = true;
                if (!(await sure({ title: 'Move "' + r.company + '" into "' + target + '"?', text: 'This cannot be undone. ' + (r.students === 1 ? 'The student gets' : 'All ' + r.students + ' students get') + ' the group for ' + target + '.', confirm: 'Yes, move them', danger: true }))) { move.disabled = false; return; }
                try {
                    var moved = await rpc('admin_offer_company_merge', { p_from: r.company, p_to: target });
                    await loadApproved();
                    show('Moved ' + moved + (moved === 1 ? ' student' : ' students') + ' to "' + target + '". If it has a group, they are emailed within 10 minutes.');
                } catch (e2) { err.textContent = e2.message; move.disabled = false; }
            });
            openDrawer('Merge "' + r.company + '"', form);
        }

        async function approveCompany(r) {
            var name = await ask({ title: 'Add "' + r.company + '" to the company list?', text: 'Every student can then pick it.', label: 'Spelling students will see', value: r.company, multiline: false, confirm: 'Add company' });
            if (name === null || name.trim().length < 2) return;
            try {
                await rpc('admin_offer_company_approve', { p_company: r.company, p_name: name.trim() });
                await loadApproved();
                show('"' + name.trim() + '" is now in the company dropdown.');
            } catch (e) { fail(e); }
        }

        async function showMissing(page) {
            var rows = await rpc('admin_offer_missing_groups');
            state.counts.missing = rows.length;
            renderTabs();
            if (!rows.length) { page.append(empty('check', 'Every verified student has a company group', '')); return; }
            page.append(el('table', { class: 'aog-table aog-missing' }, [
                el('thead', {}, [el('tr', {}, ['Company', 'Waiting', 'Joining as', 'Latest', ''].map(function (h) { return el('th', { text: h }); }))]),
                el('tbody', {}, rows.map(function (r) {
                    var isNew = !listed(r.company);
                    var bar = el('span', { class: 'aog-meter' + (r.students >= ENOUGH ? ' aog-meter-full' : ''), title: r.students + ' waiting; make the group at about ' + ENOUGH }, [el('i', { style: 'width:' + Math.min(100, r.students / ENOUGH * 100) + '%' })]);
                    return el('tr', {}, [
                        el('td', {}, [el('strong', { text: r.company }), isNew ? chip('New', 'amber') : null]),
                        el('td', { 'data-label': 'Waiting' }, [el('span', { class: 'aog-waiting' }, [document.createTextNode(String(r.students)), bar])]),
                        el('td', { 'data-label': 'Joining as', text: r.categories.map(function (c) { return (CATEGORY_LABELS[c.category] || c.category) + ' ' + c.students; }).join(', ') }),
                        el('td', { 'data-label': 'Latest', text: date(r.latest) }),
                        el('td', { class: 'aog-row-actions' }, [
                            button('Add group', function () { openGroup({ category: r.categories.length === 1 ? r.categories[0].category : 'all', company: r.company, title: 'MSC · ' + r.company }); }, 'aog-btn-sm aog-btn-ok'),
                            isNew ? button('Approve', function () { approveCompany(r); }, 'aog-btn-sm') : null,
                            button('Merge', function () { openMerge(r); }, 'aog-btn-sm')
                        ])
                    ]);
                }))
            ]), el('p', { class: 'aog-hint', text: '"New" is a company a student added that is on no list. Approve it if it is a real one, or merge it into the right one if it is a typo.' }));
        }

        // ---- "help the next student" answers ----

        var copy = function (text, done) {
            if (global.navigator && navigator.clipboard) navigator.clipboard.writeText(text).then(function () { say(done); }, function () { say('Copy failed: select the text instead.', true); });
        };

        async function showAnswers(page) {
            var list = el('div', { class: 'aog-list' });
            async function load() {
                var rows = await rpc('admin_offer_insights', { p_search: search.input.value || null, p_limit: 300 });
                list.replaceChildren.apply(list, rows.length ? rows.map(function (r) {
                    return el('article', { class: 'aog-card' }, [
                        el('header', { class: 'aog-card-head' }, [
                            el('div', {}, [el('h2', { text: r.company || 'Company not given' }), el('p', { class: 'aog-muted', text: [CATEGORY_LABELS[r.category], r.city, day(r.updated_at)].filter(Boolean).join(', ') })]),
                            button('Copy questions', function () { copy(r.interview_questions, 'Questions copied.'); }, 'aog-btn-sm', 'copy')
                        ]),
                        el('div', { class: 'aog-pre', text: r.interview_questions }),
                        el('footer', { class: 'aog-foot' }, [
                            el('span', { class: 'aog-muted', text: 'From ' + ([r.name, r.email].filter(Boolean).join(', ') || 'a student') }),
                            r.claim_status ? chip('Letter ' + (STATUS[r.claim_status] || [r.claim_status])[0].toLowerCase(), (STATUS[r.claim_status] || [])[1]) : null,
                            r.hr_shared_whatsapp ? chip('Opened WhatsApp to share HR contacts', 'green') : null,
                            r.hr_count ? chip(r.hr_count + ' HR contact' + (r.hr_count === 1 ? '' : 's'), 'green') : null
                        ])
                    ]);
                }) : [empty('book', search.input.value ? 'No answers match' : 'No answers yet', search.input.value ? '' : 'They arrive as students share their offer letters.')]);
            }
            var search = searchBox('Search company, city, name or a question', 'Search answers', load);
            page.append(el('div', { class: 'aog-toolbar' }, [search.box]), list);
            await load();
        }

        async function showHr(page) {
            var filter = el('select', { id: 'aog-hr-filter', 'aria-label': 'Status' }, [['new', 'Not messaged yet'], ['sent', 'Messaged'], ['skip', 'Skipped'], ['all', 'All']].map(function (x) { return el('option', { value: x[0], text: x[1] }); }));
            var list = el('div', { class: 'aog-list aog-contacts' });
            function mark(h, to) {
                return act(list, async function () { await rpc('admin_offer_hr_mark', { p_id: h.id, p_status: to }); await load(); say(to === 'sent' ? 'Marked as messaged: ' + (h.name || h.phone || h.email) + '.' : to === 'skip' ? 'Skipped.' : 'Moved back.'); });
            }
            function hrCard(h) {
                var intro = hrIntro(h.name);
                var link = function (href, text, cls, ic) { return el('a', { class: 'aog-btn ' + (cls || ''), href: href, target: '_blank', rel: 'noopener noreferrer' }, [icon(ic), document.createTextNode(text)]); };
                return el('article', { class: 'aog-card' }, [
                    el('header', { class: 'aog-card-head' }, [
                        el('div', {}, [el('h2', { text: h.name || 'HR' }), el('p', { class: 'aog-muted', text: [h.company, h.city].filter(Boolean).join(', ') })]),
                        el('div', { class: 'aog-chips' }, [
                            h.intro_status === 'sent' ? chip('Messaged ' + date(h.intro_sent_at), 'green') : h.intro_status === 'skip' ? chip('Skipped') : chip('Not messaged yet', 'amber'),
                            h.already_messaged ? chip('Already messaged via another student', 'red') : null
                        ])
                    ]),
                    el('p', { class: 'aog-reach' }, [h.phone ? el('span', { text: '+' + h.phone }) : null, h.email ? el('span', { text: h.email }) : null]),
                    el('p', { class: 'aog-muted', text: 'Shared by ' + ([h.student_name, h.student_email].filter(Boolean).join(', ') || 'a student') + (h.shared_by_others ? ' and ' + h.shared_by_others + ' other' + (h.shared_by_others === 1 ? '' : 's') : '') + ', ' + day(h.created_at) }),
                    el('footer', { class: 'aog-actions' }, [
                        h.phone ? link('https://wa.me/' + h.phone + '?text=' + encodeURIComponent(intro), 'WhatsApp intro', 'aog-btn-wa', 'chat') : null,
                        h.email ? el('a', { class: 'aog-btn', href: 'mailto:' + h.email + '?subject=' + encodeURIComponent('Hiring CA students? My Student Club can help') + '&body=' + encodeURIComponent(intro), text: 'Email intro' }) : null,
                        button('Copy intro', function () { copy(intro, 'Intro copied.'); }),
                        h.intro_status !== 'sent' ? button('Mark messaged', function () { mark(h, 'sent'); }) : null,
                        h.intro_status === 'new' ? button('Skip', function () { mark(h, 'skip'); }) : button('Move back to not messaged', function () { mark(h, 'new'); })
                    ])
                ]);
            }
            async function load() {
                var rows = await rpc('admin_offer_hr_contacts', { p_status: filter.value, p_search: search.input.value || null, p_limit: 500 });
                if (filter.value === 'new' && !search.input.value) { state.counts.hr = rows.length; renderTabs(); }
                list.replaceChildren.apply(list, rows.length ? rows.map(hrCard) : [filter.value === 'new' && !search.input.value ? empty('check', 'No HR contacts waiting', 'Most students send theirs to the desk on WhatsApp.') : empty('search', 'No HR contacts match', 'Try another status or search.')]);
            }
            var search = searchBox('Search company, name, phone or email', 'Search HR contacts', load);
            filter.addEventListener('change', function () { load().catch(fail); });
            page.append(el('div', { class: 'aog-toolbar' }, [ui.select(filter, { title: 'Status' }), search.box]), list);
            await load();
        }

        function gate(heading, text, action) { root.replaceChildren(el('div', { class: 'aog-gate' }, [el('img', { src: '/assets/logo.png', alt: 'My Student Club' }), el('h1', { text: heading }), text ? el('p', { text: text }) : null, action || null])); }

        async function start() {
            if (!client) { gate('This page did not load', 'Refresh the page to try again.'); return; }
            var s = await client.auth.getSession();
            if (!s.data || !s.data.session) { gate('Sign in first', 'Use your MSC admin account.', el('a', { class: 'aog-btn aog-btn-ok', href: '/login.html?redirect=' + encodeURIComponent('/admin-offer-groups'), text: 'Sign in' })); return; }
            var admin = await client.rpc('is_super_admin');
            if (admin.error || !admin.data) { gate('No access', 'This page is only for MSC super admins.', el('a', { class: 'aog-btn', href: '/', text: 'Go to My Student Club' })); return; }
            root.replaceChildren(
                el('aside', { class: 'aog-side' }, [
                    el('a', { class: 'aog-brand', href: '/admin.html' }, [el('img', { src: '/assets/logo-dark.png', alt: 'My Student Club admin' })]),
                    tabs,
                    el('a', { class: 'aog-home', href: '/admin.html' }, [icon('left'), document.createTextNode('Back to admin')])
                ]),
                el('div', { class: 'aog-main' }, [el('header', { class: 'aog-top' }, [title, about]), status, body]), drawer);
            await loadCompanies();
            try { state.counts.missing = (await rpc('admin_offer_missing_groups')).length; } catch (_) { /* shown when the tab opens */ }
            show();
        }

        start();
        return { state: state, show: show };
    }

    var api = { init: init, csv: csv, hrIntro: hrIntro };
    if (typeof module === 'object' && module.exports) module.exports = api;
    global.MSCAdminOfferGroups = api;
    if (typeof document !== 'undefined' && !global.MSC_ADMIN_OFFER_GROUPS_MANUAL) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { init(); });
        else init();
    }
})(typeof window !== 'undefined' ? window : globalThis);
