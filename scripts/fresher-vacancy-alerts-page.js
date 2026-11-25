/**
 * MSC CA Fresher Program: Vacancy Alerts page (/msc-ca-fresher-program/vacancy-alerts/).
 * One screen: alerts on or off, domains, cities, Pan India / remote / no-experience switches, employer types, where to
 * send; and this week's matching vacancies. Settings live in public.fresher_vacancy_alerts (own row). Push goes to the
 * student's own topic (fva-<alert key>), which this page subscribes the device to through the same Cloud Function the
 * job-board bell uses. ?off=<key> (the mail's one-tap link) switches alerts off with no sign-in.
 * Matching: scripts/fresher-vacancy-alerts.js. Words and data: vacancy-alerts.json next to the page.
 *
 * Browser: window.MSCFresherVacancyAlertsPage.start(). Node (tests): require('./scripts/fresher-vacancy-alerts-page.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherVacancyAlertsPage = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const COURSE = 'msc-ca-freshers-program';
    const CONFIG_URL = '/msc-ca-fresher-program/vacancy-alerts/vacancy-alerts.json';
    const TABLE = 'fresher_vacancy_alerts';
    const DEVICE_KEY = 'msc.fresher.vacancy-alerts.device';
    const TOPIC_URL = 'https://us-central1-msc-notif.cloudfunctions.net/manageTopicSubscription';
    // Same public Firebase web config and VAPID key as the job-board bell (scripts/portal3.js); a test keeps them equal.
    const FIREBASE_CONFIG = {
        apiKey: 'AIzaSyBTIXRJbaZy_3ulG0C8zSI_irZI7Ht2Y-8',
        authDomain: 'msc-notif.firebaseapp.com',
        projectId: 'msc-notif',
        storageBucket: 'msc-notif.appspot.com',
        messagingSenderId: '228639798414',
        appId: '1:228639798414:web:b8b3c96b15da5b770a45df',
        measurementId: 'G-X4M23TB936',
    };
    const VAPID_KEY = 'BGlNz4fQGzftJPr2U860MsoIo0dgNcqb2y2jAEbwJzjmj8CbDwJy_kD4eRAcruV6kNRs6Kz-mh9rdC37tVgeI5I';
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const POST_COLUMNS = 'id,Company,Job_Title,Location,Created_At,Category,"Primary Domain","Secondary Domain",Experience,yoe,pqe_required,employer_type,"Company Type",work_mode,is_pan_india,pay_min,pay_max,"CTC Range",deadline,company_key';

    const esc = value => String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const PREF_KEYS = ['is_on', 'domains', 'cities', 'home_town', 'employer_types', 'include_pan_india', 'include_remote', 'freshers_only', 'by_push', 'by_mail'];

    function getClient() {
        try { return root.supabaseClient || (typeof root.getSupabaseClient === 'function' ? root.getSupabaseClient() : null); } catch (_) { return null; }
    }
    function readDevice() {
        try { return JSON.parse(root.localStorage.getItem(DEVICE_KEY) || 'null'); } catch (_) { return null; }
    }
    function writeDevice(value) {
        try {
            if (value) root.localStorage.setItem(DEVICE_KEY, JSON.stringify(value));
            else root.localStorage.removeItem(DEVICE_KEY);
        } catch (_) { /* private mode: the subscription still works, it is only re-checked next time */ }
    }

    function isEnrolled(courses) {
        const access = root.MSCProgramAccess;
        const canon = access && access.canonicalCourse ? access.canonicalCourse : (c => String(c || '').trim().toLowerCase());
        return (courses || []).some(c => canon(c) === COURSE);
    }

    /** The row to save: only the student's own settings (the server keeps the key and the Worker's columns). */
    function rowFor(userId, prefs) {
        const row = { user_id: userId };
        for (const key of PREF_KEYS) row[key] = prefs[key];
        return row;
    }

    // ---------------- rendering (pure: state in, HTML out) ----------------

    function chip(name, value, label, checked) {
        return `<label class="va-chip${checked ? ' is-on' : ''}"><input type="checkbox" name="${esc(name)}" value="${esc(value)}"${checked ? ' checked' : ''}><span>${esc(label)}</span></label>`;
    }
    function toggle(name, label, hint, checked, hintClass) {
        return `<label class="va-toggle"><span class="va-toggle-text"><span class="va-toggle-label">${esc(label)}</span>`
            + (hint ? `<span class="va-hint${hintClass ? ' ' + hintClass : ''}">${esc(hint)}</span>` : '') + '</span>'
            + `<input type="checkbox" name="${esc(name)}"${checked ? ' checked' : ''}><span class="va-switch" aria-hidden="true"></span></label>`;
    }
    function hero(t, withLede) {
        return `<div class="ap-hero"><p class="va-day">${esc(t.day)}</p>`
            + `<h1 class="ap-title">${esc(t.h1_before)} <span class="ap-mark">${esc(t.h1_mark)}</span></h1>`
            + (withLede ? `<p class="ap-lede">${esc(t.lede)}</p>` : '') + '</div>';
    }

    /**
     * The setting form. A block the profile already filled (domains, cities) shows only the picked chips, with
     * "Change" to open the whole list; the switches and employer types sit under one "More filters" line.
     */
    function renderForm(config, prefs, note, canCancel) {
        const t = config.text;
        const groups = [];
        for (const d of config.domains) {
            let g = groups.find(x => x.name === d.group);
            if (!g) groups.push(g = { name: d.group, items: [] });
            g.items.push(d);
        }
        const domainsShut = prefs.domains.length > 0;
        const citiesShut = prefs.cities.length > 0 || !!prefs.home_town;
        const domainHtml = groups.map(g => `<div class="va-group"><span class="va-group-name">${esc(g.name)}</span><div class="va-chips">`
            + g.items.map(d => chip('domains', d.id, d.name, prefs.domains.includes(d.id))).join('') + '</div></div>').join('');
        const cityChips = config.cities.hubs.concat(config.cities.others).map(c => chip('cities', c.name, c.name, prefs.cities.includes(c.name))).join('');
        const types = config.employer_types.map(e => chip('employer_types', e.id, e.name, prefs.employer_types.includes(e.id))).join('');
        const filtersOn = prefs.freshers_only || prefs.employer_types.length > 0 || !prefs.include_pan_india || !prefs.include_remote;
        const change = block => `<button type="button" class="va-change" data-open="${block}">${esc(t.change)}</button>`;
        const channels = config.rules.mail_live
            ? `<fieldset class="ap-card va-set"><legend class="va-legend">${esc(t.channels_label)}</legend>`
              + `<div class="va-chips">${chip('by_push', '1', t.channel_push, prefs.by_push)}${chip('by_mail', '1', t.channel_mail, prefs.by_mail)}</div></fieldset>`
            : '<input type="checkbox" name="by_push" value="1" checked hidden>';
        return `
${hero(t, true)}
<form class="va-form" id="va-form" novalidate>
  ${note ? `<p class="va-note">${esc(note)}</p>` : ''}
  <fieldset class="ap-card va-set va-block${domainsShut ? ' is-shut' : ''}" data-block="domains">
    <legend class="va-legend">${esc(t.domains_label)}</legend>${domainsShut ? change('domains') : ''}
    <p class="va-hint va-open-only">${esc(t.domains_hint)}</p>
    ${domainHtml}
  </fieldset>
  <fieldset class="ap-card va-set va-block${citiesShut ? ' is-shut' : ''}" data-block="cities">
    <legend class="va-legend">${esc(t.cities_label)}</legend>${citiesShut ? change('cities') : ''}
    <p class="va-hint va-open-only">${esc(t.cities_hint)}</p>
    <div class="va-chips">${cityChips}${prefs.home_town ? `<span class="va-chip is-on va-shut-only">${esc(prefs.home_town)}</span>` : ''}</div>
    <label class="va-field va-open-only"><span class="va-toggle-label">${esc(t.home_town_label)}</span>
      <span class="va-hint">${esc(t.home_town_hint)}</span>
      <input type="text" name="home_town" maxlength="${config.rules.home_town_max}" autocomplete="address-level2" placeholder="${esc(t.home_town_example)}" value="${esc(prefs.home_town)}"></label>
  </fieldset>
  <details class="ap-card va-set va-filters"${filtersOn ? ' open' : ''}><summary>${esc(t.more_filters)}</summary>
    ${toggle('include_pan_india', t.pan_india_label, t.pan_india_hint, prefs.include_pan_india)}
    ${toggle('include_remote', t.remote_label, t.remote_hint, prefs.include_remote)}
    ${toggle('freshers_only', t.freshers_only_label, t.freshers_only_hint, prefs.freshers_only)}
    <p class="va-toggle-label">${esc(t.employer_label)}</p><p class="va-hint">${esc(t.employer_hint)}</p><div class="va-chips">${types}</div>
  </details>
  ${channels}
  <p class="va-status" id="va-status" role="status"></p>
  <button type="submit" class="ap-btn is-block" id="va-save">${esc(t.save)}</button>
  ${canCancel ? `<button type="button" class="ap-btn is-secondary is-block" id="va-cancel">${esc(t.cancel)}</button>` : ''}
</form>
<div class="ap-sticky va-sticky"><strong>${esc(t.sticky_label)}:</strong> ${esc(t.sticky)}</div>
<div id="va-matches" class="va-matches"></div>`;
    }

    /** One line that says what this setting is: "FP&A and Business Finance · Pune, Mumbai". */
    function summaryLine(config, prefs) {
        const names = prefs.domains.map(id => (config.domains.find(d => d.id === id) || {}).name).filter(Boolean);
        const places = prefs.cities.slice();
        if (prefs.home_town) places.push(prefs.home_town);
        if (!places.length && prefs.include_pan_india) places.push(config.text.place_pan);
        return [names.join(', '), places.join(', ')].filter(Boolean).join(' · ');
    }

    /** Where this device stands: '' (fine), or a text key for one line under the switch. */
    function deviceLine(t, state, mailLive) {
        if (!state) return '';
        if (state === 'need_permission') return `<p class="va-device">${esc(t.notify_off_here)} <button type="button" class="ap-link va-notify" id="va-notify">${esc(t.notify_turn_on)}</button></p>`;
        // Only a browser that really cannot notify is sent to the app; a passing error says "save again".
        const key = state === 'push_failed' ? 'push_failed' : (mailLive ? state : 'cannot_notify');
        return `<p class="va-device is-error">${esc(t[key] || t.cannot_notify)}</p>`;
    }

    /** A saved setting: the vacancies first, the setting in one line under them. */
    function renderView(config, prefs, deviceState) {
        const t = config.text;
        const noDevice = prefs.is_on && (deviceState === 'unsupported' || deviceState === 'push_blocked') && !config.rules.mail_live;
        const label = prefs.is_on ? (noDevice ? t.switch_saved : t.switch_on) : t.switch_off;
        return `
${hero(t, false)}
<form class="va-form" id="va-form" novalidate>
  <div class="ap-card va-onoff">${toggle('is_on', label, '', prefs.is_on)}${prefs.is_on ? deviceLine(t, deviceState, config.rules.mail_live) : ''}
    <p class="va-summary"><span>${esc(summaryLine(config, prefs))}</span> <button type="button" class="ap-link va-edit" id="va-edit">${esc(t.change)}</button></p>
    <p class="va-status" id="va-status" role="status"></p>
  </div>
</form>
<div id="va-matches" class="va-matches"><div class="ap-card va-loading"><span class="ap-spinner" aria-hidden="true"></span></div></div>
<div class="ap-sticky va-sticky"><strong>${esc(t.sticky_label)}:</strong> ${esc(t.sticky)}</div>`;
    }

    function renderCards(config, items) {
        const t = config.text;
        return items.map(it => `
<li class="ap-card va-item">
  <div class="va-item-head"><span class="va-company">${esc(it.company)}</span><span class="va-posted">${esc(it.posted)}</span></div>
  <div class="va-role">${esc(it.role)}</div>
  <div class="va-meta"><span>${esc(it.place || it.city)}</span>${it.pay ? `<span>${esc(t.pay_label)} ${esc(it.pay)}</span>` : ''}${it.experience ? `<span>${esc(it.experience)}</span>` : ''}${it.deadline ? `<span>${esc(it.deadline)}</span>` : ''}${it.tag ? `<span class="va-tag">${esc(it.tag)}</span>` : ''}</div>
  <a class="ap-btn is-secondary va-apply" href="${esc(it.url)}">${esc(t.apply)}</a>
</li>`).join('');
    }

    /**
     * The vacancies, freshest first: "Since this morning's alert" / "Since yesterday's alert" (posts after the latest
     * 07:59 IST cut-off, when there are any), then the alert ("This morning's alert", "Yesterday's alert" or "Alert of
     * 22 Nov": ten, then "Show n more"), then "Rest of the week",
     * newest first. Every card says its own day and time, so no heading sits over a card that contradicts it.
     * groups = { since: [], alertTitle, alert: {items, rest}, alertEmpty, rest: [] }.
     */
    function renderGroups(config, groups) {
        const t = config.text;
        let html = '';
        if (groups.since.length) {
            html += `<section class="va-since"><h2 class="ap-h2">${esc(groups.sinceTitle)}</h2><ul class="va-list">${renderCards(config, groups.since)}</ul></section>`;
        }
        html += `<section class="va-day-group" id="va-day"><h2 class="ap-h2">${esc(groups.alertTitle)}</h2>`;
        if (groups.alert.items.length) {
            html += `<ul class="va-list">${renderCards(config, groups.alert.items)}</ul>`;
            if (groups.alert.rest.length) {
                html += `<details class="va-rest"><summary>${esc(t.show_more.replace('{n}', groups.alert.rest.length))}</summary><ul class="va-list">${renderCards(config, groups.alert.rest)}</ul></details>`;
            }
        } else html += `<p class="ap-card va-empty">${esc(groups.since.length || groups.rest.length ? groups.alertEmpty : t.matches_empty)}</p>`;
        html += '</section>';
        if (groups.rest.length) {
            html += `<section class="va-week"><h2 class="ap-h2">${esc(t.rest_week)}</h2><ul class="va-list">${renderCards(config, groups.rest)}</ul></section>`;
        }
        return html + `<p class="va-more-link"><a class="ap-link" href="${esc(config.rules.jobs_url)}">${esc(t.matches_more)}</a></p>`;
    }

    // An empty or flat list (a load error, or a first visit before anything is saved).
    function renderItems(config, items) {
        return renderGroups(config, { since: [], sinceTitle: '', alertTitle: config.text.alert_today, alert: { items, rest: [] }, alertEmpty: config.text.none_today, rest: [] });
    }

    function renderCard(title, body, button, href) {
        return `<div class="ap-card va-card"><h1 class="va-card-title">${esc(title)}</h1><p>${esc(body)}</p>`
            + (button ? `<a class="ap-btn" href="${esc(href)}" data-action="card">${esc(button)}</a>` : '') + '</div>';
    }

    /** Read the form back into a setting (is_on is kept from the current setting: the form has no switch). */
    function readForm(form, lib, current) {
        const values = name => Array.from(form.querySelectorAll(`input[name="${name}"]`)).filter(i => i.checked).map(i => i.value);
        const on = name => { const el = form.querySelector(`input[name="${name}"]`); return !!(el && el.checked); };
        const town = form.querySelector('input[name="home_town"]');
        return lib.normalisePrefs({
            is_on: current ? current.is_on : true,
            domains: values('domains'),
            cities: values('cities'),
            home_town: town ? town.value : '',
            employer_types: values('employer_types'),
            include_pan_india: on('include_pan_india'),
            include_remote: on('include_remote'),
            freshers_only: on('freshers_only'),
            by_push: on('by_push'),
            by_mail: on('by_mail'),
        });
    }

    // ---------------- push on this device ----------------

    // Inside the MSC app the WebView hands its push token to window.setFcmToken (the job board defines the same
    // bridge). This page defines it when it is missing and keeps any handler already there; a token that arrives
    // after the page has drawn re-runs the device sync.
    const tokenListeners = [];
    if (root.window === root) {
        if (!root.flutter_app) root.flutter_app = { isReady: false, fcmToken: null };
        const previous = typeof root.setFcmToken === 'function' ? root.setFcmToken : null;
        root.setFcmToken = function (token) {
            root.flutter_app.fcmToken = token;
            if (previous) { try { previous(token); } catch (_) { /* the other page's handler */ } }
            tokenListeners.slice().forEach(fn => { try { fn(token); } catch (_) { /* keep going */ } });
        };
    }

    const hasNotifications = () => !!(root.firebase && 'Notification' in root && root.Notification);

    /**
     * Ask the browser for permission. Call it straight from a tap, before any await: Safari and Firefox show the
     * prompt only inside the gesture. Returns the promise of the answer (or null when there is nothing to ask).
     */
    function askPermission() {
        const app = root.flutter_app;
        if (app && app.fcmToken) return null;
        if (!hasNotifications() || root.Notification.permission !== 'default') return null;
        try { return Promise.resolve(root.Notification.requestPermission()); } catch (_) { return null; }
    }

    /** This device's FCM token, or { unsupported | blocked | needPermission }. Never prompts. */
    async function deviceToken() {
        const app = root.flutter_app;
        if (app && app.fcmToken) return app.fcmToken;
        if (!hasNotifications()) return { unsupported: true };
        const permission = root.Notification.permission;
        if (permission === 'denied') return { blocked: true };
        if (permission !== 'granted') return { needPermission: true };
        if (!root.firebase.apps.length) root.firebase.initializeApp(FIREBASE_CONFIG);
        let registration;
        if (root.navigator && root.navigator.serviceWorker) registration = await root.navigator.serviceWorker.register('/firebase-messaging-sw.js');
        return root.firebase.messaging().getToken({ vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
    }

    async function topicCall(token, topic, action, fetchImpl) {
        const res = await (fetchImpl || root.fetch)(TOPIC_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token, topic, action }),
        });
        if (!res.ok) throw new Error('topic ' + action + ' failed');
    }

    /**
     * Keep this device on the student's topic exactly when alerts and push are on. Returns '' (fine) or a state:
     * 'need_permission', 'push_blocked', 'unsupported' or 'push_failed'. Runs on every visit, so a second phone or a
     * renewed browser token is subscribed the first time the student opens the page there.
     * The topic is personal (the alert key), so no other student's alerts can reach this device.
     */
    async function syncDevice(lib, prefs, alertKey, deps) {
        const d = deps || {};
        const want = prefs.is_on && prefs.by_push && alertKey ? lib.topicFor(alertKey) : null;
        const saved = (d.readDevice || readDevice)();
        try {
            if (!want) {
                if (saved && saved.token && saved.topic) await topicCall(saved.token, saved.topic, 'unsubscribe', d.fetch);
                (d.writeDevice || writeDevice)(null);
                return '';
            }
            const token = await (d.deviceToken || deviceToken)();
            if (!token) return 'push_failed';
            if (token.unsupported) return 'unsupported';
            if (token.blocked) return 'push_blocked';
            if (token.needPermission) return 'need_permission';
            if (saved && saved.token === token && saved.topic === want) return '';
            if (saved && saved.token && saved.topic && (saved.token !== token || saved.topic !== want)) {
                await topicCall(saved.token, saved.topic, 'unsubscribe', d.fetch).catch(() => {});
            }
            await topicCall(token, want, 'subscribe', d.fetch);
            (d.writeDevice || writeDevice)({ token, topic: want });
            return '';
        } catch (_) {
            return 'push_failed';
        }
    }

    // ---------------- data ----------------

    /** The day's digest window (the one the morning alert used) for ?day=YYYY-MM-DD, or the latest one. */
    function dayWindow(lib, now, day) {
        if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
            const morning = new Date(`${day}T08:00:00+05:30`);
            if (!Number.isNaN(morning.getTime()) && morning.getTime() <= now.getTime() + 60000) return lib.windowFor(new Date(morning.getTime() + 60000));
        }
        return lib.windowFor(now);
    }

    async function loadGroups(db, lib, prefs, now, day) {
        const rules = lib.config.rules;
        const t = lib.config.text;
        const from = new Date(now.getTime() - rules.page_days * 24 * 60 * 60 * 1000);
        const { data, error } = await db.from('Fresher Jobs').select(POST_COLUMNS)
            .eq('Experience', rules.fresher_experience)
            .not('hidden', 'is', true)
            .gt('Created_At', from.toISOString())
            .order('Created_At', { ascending: false })
            .limit(1000);
        if (error) throw error;
        const posts = data || [];
        const latest = lib.windowFor(now);
        const w = dayWindow(lib, now, day);
        const since = lib.digest(prefs, posts, latest.through, now, 1000).items;
        const alert = lib.digest(prefs, posts, w.from, w.through, 1000).items;
        const taken = new Set(since.concat(alert).map(p => lib.dedupeKey(p)));
        const rest = lib.digest(prefs, posts, from, now, 1000).items.filter(p => !taken.has(lib.dedupeKey(p))).slice(0, rules.page_max_items);
        // The pay phrase is in the post's description: read it for the cards on screen only, to parse, never to show.
        const shown = since.concat(alert, rest);
        if (shown.length) {
            try {
                const res = await db.from('Fresher Jobs').select('id,Description').in('id', shown.map(p => p.id)).limit(shown.length);
                const byId = new Map((res.data || []).map(r => [String(r.id), r.Description]));
                for (const p of shown) if (byId.has(String(p.id))) p.Description = byId.get(String(p.id));
            } catch (_) { /* cards show without pay */ }
        }
        // Name each group after the alert it follows, by its day against today (IST): before 07:59 the latest alert
        // is yesterday's, and the headings say so.
        const today = lib.istDate(now);
        const yesterday = lib.istDate(new Date(now.getTime() - 86400000));
        const dayOf = win => lib.istDate(win.through);
        const label = win => new Date(win.through.getTime() + 330 * 60000).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
        const title = (win, k) => (dayOf(win) === today ? t[`${k}_today`] : dayOf(win) === yesterday ? t[`${k}_yesterday`] : t[`${k}_on`].replace('{date}', label(win)));
        const card = post => lib.item(post, now, prefs);
        return {
            since: since.map(card),
            sinceTitle: title(latest, 'since'),
            alertTitle: title(w, 'alert'),
            alertEmpty: dayOf(w) === today ? t.none_today : t.none_on,
            alert: { items: alert.slice(0, rules.max_items).map(card), rest: alert.slice(rules.max_items).map(card) },
            rest: rest.map(card),
        };
    }

    // ---------------- the page ----------------

    async function start(options) {
        const opts = options || {};
        const doc = opts.document || root.document;
        const app = doc.getElementById('va-app');
        const db = opts.client || getClient();
        const loc = opts.location || root.location;
        const fetchImpl = opts.fetch || (root.fetch ? root.fetch.bind(root) : null);
        let config;
        try {
            config = opts.config || await (await fetchImpl(CONFIG_URL, { cache: 'no-cache' })).json();
        } catch (_) {
            app.innerHTML = renderCard('Could not load this page', 'Check your connection and try again.', 'Try again', loc.href);
            return;
        }
        const t = config.text;
        const lib = root.MSCFresherVacancyAlerts.create(config);
        const params = new URLSearchParams(loc.search || '');
        const now = () => opts.now || new Date();

        // One tap from the mail: switch off, no sign-in.
        const offKey = params.get('off');
        if (offKey) {
            let ok = false;
            if (UUID_RE.test(offKey) && db) {
                try { const { data, error } = await db.rpc('fresher_vacancy_alerts_off', { p_key: offKey }); ok = !error && data === true; } catch (_) { ok = false; }
            }
            app.innerHTML = ok
                ? renderCard(t.off_title, t.off_body, t.off_again, loc.pathname)
                : renderCard(t.off_failed_title, t.off_failed, t.login_button, '/login.html?redirect=' + encodeURIComponent(loc.pathname));
            return;
        }

        const access = root.MSCProgramAccess ? await root.MSCProgramAccess.getAccess(db) : { error: new Error('no access check') };
        if (access.error) { app.innerHTML = renderCard(t.retry_title, t.retry_body, t.retry_button, loc.href); return; }
        if (!access.user) {
            app.innerHTML = renderCard(t.login_title, t.login_body, t.login_button, '/login.html?redirect=' + encodeURIComponent(loc.pathname + (loc.search || '')));
            return;
        }
        if (!isEnrolled(access.courses)) { app.innerHTML = renderCard(t.enrol_title, t.enrol_body, t.enrol_button, t.enrol_url); return; }
        const userId = access.user.id;

        let row = null;
        try {
            const res = await db.from(TABLE).select('*').eq('user_id', userId).maybeSingle();
            if (!res.error) row = res.data;
        } catch (_) { row = null; }
        let prefs;
        let note = '';
        if (row) prefs = lib.normalisePrefs(row);
        else {
            let profile = {};
            try {
                const res = await db.from('profiles').select('profile').eq('uuid', userId).maybeSingle();
                profile = (res.data && res.data.profile) || {};
            } catch (_) { profile = {}; }
            prefs = lib.prefsFromProfile(profile);
            if (!config.rules.mail_live) prefs.by_mail = false;
            if (prefs.domains.length || prefs.cities.length) note = t.prefilled;
        }
        let alertKey = row ? row.alert_key : null;
        let saved = !!row;
        let deviceState = '';
        const day = params.get('day');

        const status = (key, kind) => {
            const el = doc.getElementById('va-status');
            if (el) { el.textContent = key ? (t[key] || key) : ''; el.className = 'va-status' + (kind ? ' is-' + kind : ''); }
        };
        const refreshMatches = async () => {
            const box = doc.getElementById('va-matches');
            if (!box) return;
            try {
                box.innerHTML = renderGroups(config, await loadGroups(db, lib, prefs, now(), saved ? day : null));
                if (day && saved) { const el = doc.getElementById('va-day'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }
            } catch (_) { box.innerHTML = renderItems(config, []); }
        };
        const drawView = () => {
            app.innerHTML = renderView(config, prefs, deviceState);
            bindView();
            refreshMatches();
        };
        const drawForm = () => {
            app.innerHTML = renderForm(config, prefs, note, saved);
            bindForm();
            if (!saved) refreshMatches();
        };
        const sync = async () => {
            deviceState = await syncDevice(lib, prefs, alertKey, opts.deviceDeps);
            return deviceState;
        };
        const save = async (next, permission) => {
            const problem = next.is_on ? lib.problem(next) : null;
            if (problem) { status(problem, 'error'); return false; }
            const btn = doc.getElementById('va-save');
            if (btn) { btn.disabled = true; btn.textContent = t.saving; }
            try {
                const { data, error } = await db.from(TABLE).upsert(rowFor(userId, next), { onConflict: 'user_id' }).select('alert_key').maybeSingle();
                if (error) throw error;
                alertKey = (data && data.alert_key) || alertKey;
                prefs = next;
                saved = true;
                note = '';
                if (permission) await permission.catch(() => null);
                await sync();
                drawView();
                const deliverable = !deviceState || config.rules.mail_live;
                status(prefs.is_on && deliverable ? 'saved' : '', 'ok');
                return true;
            } catch (_) {
                status('save_failed', 'error');
                const again = doc.getElementById('va-save');
                if (again) { again.disabled = false; again.textContent = t.save; }
                return false;
            }
        };
        const bindView = () => {
            const form = doc.getElementById('va-form');
            form.addEventListener('change', event => {
                const input = event.target;
                if (input && input.name === 'is_on') {
                    // One tap: alerts off (or back on) is saved at once; turning on asks for notifications in the same tap.
                    const permission = input.checked ? askPermission() : null;
                    save(Object.assign({}, prefs, { is_on: input.checked }), permission);
                }
            });
            const edit = doc.getElementById('va-edit');
            if (edit) edit.addEventListener('click', () => drawForm());
            const notify = doc.getElementById('va-notify');
            if (notify) notify.addEventListener('click', async () => {
                const permission = askPermission();
                if (permission) await permission.catch(() => null);
                await sync();
                drawView();
            });
        };
        const bindForm = () => {
            const form = doc.getElementById('va-form');
            form.addEventListener('click', event => {
                const btn = event.target && event.target.closest ? event.target.closest('.va-change') : null;
                if (!btn) return;
                const block = form.querySelector(`.va-block[data-block="${btn.getAttribute('data-open')}"]`);
                if (block) block.classList.remove('is-shut');
                btn.remove();
            });
            form.addEventListener('change', event => {
                const input = event.target;
                const label = input && input.closest ? input.closest('.va-chip') : null;
                if (label) label.classList.toggle('is-on', input.checked);
                const limits = { domains: config.rules.max_domains, cities: config.rules.max_cities };
                if (input && limits[input.name] && input.checked) {
                    const picked = form.querySelectorAll(`input[name="${input.name}"]:checked`).length;
                    if (picked > limits[input.name]) {
                        input.checked = false;
                        if (label) label.classList.remove('is-on');
                        status(input.name === 'domains' ? 'too_many_domains' : 'too_many_cities', 'error');
                        return;
                    }
                }
                status('');
            });
            form.addEventListener('submit', event => {
                event.preventDefault();
                const next = readForm(form, lib, saved ? prefs : null);
                // Ask in the tap itself, before anything is awaited (Safari and Firefox prompt only inside the gesture).
                const permission = next.is_on && next.by_push && !lib.problem(next) ? askPermission() : null;
                save(next, permission);
            });
            const cancel = doc.getElementById('va-cancel');
            if (cancel) cancel.addEventListener('click', () => drawView());
        };

        tokenListeners.push(async () => {
            if (!saved || !prefs.is_on || !prefs.by_push) return;
            await sync();
            if (doc.getElementById('va-edit')) drawView();
        });

        if (saved) {
            // Every visit: make sure this device is on the student's topic (a second phone, a renewed token). Quiet:
            // it never prompts; when permission is still to be given, the page shows one line with a button.
            if (prefs.is_on && prefs.by_push) await sync();
            drawView();
        } else drawForm();
    }

    return { start, renderForm, renderView, renderGroups, renderItems, renderCard, readForm, rowFor, syncDevice, askPermission, isEnrolled, summaryLine, FIREBASE_CONFIG, VAPID_KEY, TOPIC_URL };
});
