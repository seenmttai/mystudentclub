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
    const PREF_KEYS = ['is_on', 'domains', 'cities', 'employer_types', 'include_pan_india', 'include_remote', 'freshers_only', 'by_push', 'by_mail'];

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

    function chip(name, value, label, checked, extra) {
        return `<label class="va-chip${checked ? ' is-on' : ''}"><input type="checkbox" name="${esc(name)}" value="${esc(value)}"${checked ? ' checked' : ''}${extra || ''}><span>${esc(label)}</span></label>`;
    }
    function toggle(name, label, hint, checked) {
        return `<label class="va-toggle"><span class="va-toggle-text"><span class="va-toggle-label">${esc(label)}</span>`
            + `<span class="va-hint">${esc(hint)}</span></span>`
            + `<input type="checkbox" name="${esc(name)}"${checked ? ' checked' : ''}><span class="va-switch" aria-hidden="true"></span></label>`;
    }

    function renderForm(config, prefs, note) {
        const t = config.text;
        const groups = [];
        for (const d of config.domains) {
            let g = groups.find(x => x.name === d.group);
            if (!g) groups.push(g = { name: d.group, items: [] });
            g.items.push(d);
        }
        const domainHtml = groups.map(g => `<div class="va-group"><span class="va-group-name">${esc(g.name)}</span><div class="va-chips">`
            + g.items.map(d => chip('domains', d.id, d.name, prefs.domains.includes(d.id))).join('') + '</div></div>').join('');
        const hubs = config.cities.hubs.map(c => chip('cities', c.name, c.name, prefs.cities.includes(c.name))).join('');
        const othersOpen = config.cities.others.some(c => prefs.cities.includes(c.name));
        const others = config.cities.others.map(c => chip('cities', c.name, c.name, prefs.cities.includes(c.name))).join('');
        const typesOpen = prefs.employer_types.length > 0;
        const types = config.employer_types.map(e => chip('employer_types', e.id, e.name, prefs.employer_types.includes(e.id))).join('');
        return `
<div class="ap-hero">
  <p class="va-day">${esc(t.day)}</p>
  <h1 class="ap-title">${esc(t.h1_before)} <span class="ap-mark">${esc(t.h1_mark)}</span></h1>
  <p class="ap-lede">${esc(t.lede)}</p>
</div>
<form class="va-form" id="va-form" novalidate>
  <div class="ap-card va-onoff">${toggle('is_on', prefs.is_on ? t.switch_on : t.switch_off, '', prefs.is_on)}</div>
  ${note ? `<p class="va-note">${esc(note)}</p>` : ''}
  <fieldset class="ap-card va-set"${prefs.is_on ? '' : ' disabled'}>
    <legend class="va-legend">${esc(t.domains_label)}</legend>
    <p class="va-hint">${esc(t.domains_hint)}</p>
    ${domainHtml}
  </fieldset>
  <fieldset class="ap-card va-set"${prefs.is_on ? '' : ' disabled'}>
    <legend class="va-legend">${esc(t.cities_label)}</legend>
    <p class="va-hint">${esc(t.cities_hint)}</p>
    <div class="va-chips">${hubs}</div>
    <details class="va-more"${othersOpen ? ' open' : ''}><summary>${esc(t.cities_more)}</summary><div class="va-chips">${others}</div></details>
    ${toggle('include_pan_india', t.pan_india_label, t.pan_india_hint, prefs.include_pan_india)}
    ${toggle('include_remote', t.remote_label, t.remote_hint, prefs.include_remote)}
  </fieldset>
  <fieldset class="ap-card va-set"${prefs.is_on ? '' : ' disabled'}>
    ${toggle('freshers_only', t.freshers_only_label, t.freshers_only_hint, prefs.freshers_only)}
    <details class="va-more"${typesOpen ? ' open' : ''}><summary>${esc(t.employer_label)}</summary>
      <p class="va-hint">${esc(t.employer_hint)}</p><div class="va-chips">${types}</div></details>
  </fieldset>
  <fieldset class="ap-card va-set"${prefs.is_on ? '' : ' disabled'}>
    <legend class="va-legend">${esc(t.channels_label)}</legend>
    <div class="va-chips">${chip('by_push', '1', t.channel_push, prefs.by_push)}${config.rules.mail_live ? chip('by_mail', '1', t.channel_mail, prefs.by_mail) : ''}</div>
  </fieldset>
  <p class="va-status" id="va-status" role="status"></p>
  <button type="submit" class="ap-btn is-block" id="va-save">${esc(t.save)}</button>
</form>
<div class="ap-sticky va-sticky"><strong>${esc(t.sticky_label)}:</strong> ${esc(t.sticky)}</div>
<h2 class="ap-h2">${esc(t.matches_title)}</h2>
<div id="va-matches" class="va-matches"><div class="ap-card va-loading"><span class="ap-spinner" aria-hidden="true"></span></div></div>`;
    }

    function renderItems(config, items) {
        const t = config.text;
        if (!items.length) return `<p class="ap-card va-empty">${esc(t.matches_empty)}</p>`;
        return '<ul class="va-list">' + items.map(it => `
<li class="ap-card va-item">
  <div class="va-item-head"><span class="va-company">${esc(it.company)}</span><span class="va-posted">${esc(it.posted)}</span></div>
  <div class="va-role">${esc(it.role)}</div>
  <div class="va-meta"><span>${esc(it.city)}</span>${it.pay ? `<span>${esc(t.pay_label)} ${esc(it.pay)}</span>` : ''}${it.experience ? `<span>${esc(it.experience)}</span>` : ''}${it.deadline ? `<span>${esc(it.deadline)}</span>` : ''}</div>
  <a class="ap-btn is-secondary va-apply" href="${esc(it.url)}">${esc(t.apply)}</a>
</li>`).join('') + '</ul>'
            + `<p class="va-more-link"><a class="ap-link" href="${esc(config.rules.jobs_url)}">${esc(t.matches_more)}</a></p>`;
    }

    function renderCard(title, body, button, href) {
        return `<div class="ap-card va-card"><h1 class="va-card-title">${esc(title)}</h1><p>${esc(body)}</p>`
            + (button ? `<a class="ap-btn" href="${esc(href)}" data-action="card">${esc(button)}</a>` : '') + '</div>';
    }

    /** Read the form back into a setting. */
    function readForm(form, lib) {
        const values = name => Array.from(form.querySelectorAll(`input[name="${name}"]`)).filter(i => i.checked).map(i => i.value);
        const on = name => { const el = form.querySelector(`input[name="${name}"]`); return !!(el && el.checked); };
        return lib.normalisePrefs({
            is_on: on('is_on'),
            domains: values('domains'),
            cities: values('cities'),
            employer_types: values('employer_types'),
            include_pan_india: on('include_pan_india'),
            include_remote: on('include_remote'),
            freshers_only: on('freshers_only'),
            by_push: on('by_push'),
            by_mail: on('by_mail'),
        });
    }

    // ---------------- push on this device ----------------

    async function deviceToken() {
        const app = root.flutter_app;
        if (app && app.fcmToken) return app.fcmToken;
        if (!root.firebase || !('Notification' in root)) return null;
        let permission = root.Notification.permission;
        if (permission === 'default') permission = await root.Notification.requestPermission();
        if (permission !== 'granted') return { blocked: true };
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
     * Keep this device on the student's topic exactly when alerts and push are on. Returns '' or a text key.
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
            if (token.blocked) return 'push_blocked';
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

    async function loadMatches(db, lib, prefs, now) {
        const days = lib.config.rules.page_days;
        const from = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
        const { data, error } = await db.from('Fresher Jobs').select(POST_COLUMNS)
            .eq('Experience', lib.config.rules.fresher_experience)
            .not('hidden', 'is', true)
            .gt('Created_At', from.toISOString())
            .order('Created_At', { ascending: false })
            .limit(1000);
        if (error) throw error;
        const result = lib.digest(prefs, data || [], from, now, lib.config.rules.page_max_items);
        return result.items.map(post => lib.item(post, now));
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

        // One tap from the mail: switch off, no sign-in.
        const offKey = params.get('off');
        if (offKey) {
            let ok = false;
            if (UUID_RE.test(offKey) && db) {
                try { const { data, error } = await db.rpc('fresher_vacancy_alerts_off', { p_key: offKey }); ok = !error && data === true; } catch (_) { ok = false; }
            }
            app.innerHTML = ok
                ? renderCard(t.off_title, t.off_body, t.off_again, loc.pathname)
                : renderCard(t.off_title, t.off_failed, t.login_button, '/login.html?redirect=' + encodeURIComponent(loc.pathname));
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
            if (prefs.domains.length || prefs.cities.length) note = t.prefilled;
        }
        let alertKey = row ? row.alert_key : null;

        const draw = () => {
            app.innerHTML = renderForm(config, prefs, note);
            bind();
            refreshMatches();
        };
        const status = (key, kind) => {
            const el = doc.getElementById('va-status');
            if (el) { el.textContent = key ? (t[key] || key) : ''; el.className = 'va-status' + (kind ? ' is-' + kind : ''); }
        };
        const refreshMatches = async () => {
            const box = doc.getElementById('va-matches');
            if (!box) return;
            try { box.innerHTML = renderItems(config, await loadMatches(db, lib, prefs, opts.now || new Date())); }
            catch (_) { box.innerHTML = renderItems(config, []); }
        };
        const save = async (next) => {
            const problem = next.is_on ? lib.problem(next) : null;
            if (problem) { status(problem, 'error'); return false; }
            const btn = doc.getElementById('va-save');
            if (btn) { btn.disabled = true; btn.textContent = t.saving; }
            try {
                const { data, error } = await db.from(TABLE).upsert(rowFor(userId, next), { onConflict: 'user_id' }).select('alert_key').maybeSingle();
                if (error) throw error;
                alertKey = (data && data.alert_key) || alertKey;
                prefs = next;
                note = '';
                draw();
                const pushProblem = await syncDevice(lib, prefs, alertKey, opts.deviceDeps);
                status(pushProblem || (prefs.is_on ? 'saved' : ''), pushProblem ? 'error' : 'ok');
                return true;
            } catch (_) {
                status('save_failed', 'error');
                return false;
            } finally {
                const again = doc.getElementById('va-save');
                if (again) { again.disabled = false; again.textContent = t.save; }
            }
        };
        const bind = () => {
            const form = doc.getElementById('va-form');
            form.addEventListener('change', event => {
                const input = event.target;
                if (input && input.name === 'is_on') {
                    // One tap: alerts off (or back on) is saved at once.
                    const next = Object.assign({}, prefs, { is_on: input.checked });
                    save(next);
                    return;
                }
                const label = input && input.closest ? input.closest('.va-chip') : null;
                if (label) label.classList.toggle('is-on', input.checked);
                const draft = readForm(form, lib);
                const limits = { domains: config.rules.max_domains, cities: config.rules.max_cities };
                if (input && limits[input.name] && input.checked) {
                    const picked = form.querySelectorAll(`input[name="${input.name}"]:checked`).length;
                    if (picked > limits[input.name]) {
                        input.checked = false;
                        if (label) label.classList.remove('is-on');
                    }
                }
                status('');
                return draft;
            });
            form.addEventListener('submit', event => {
                event.preventDefault();
                save(readForm(form, lib));
            });
        };
        draw();
    }

    return { start, renderForm, renderItems, renderCard, readForm, rowFor, syncDevice, isEnrolled, FIREBASE_CONFIG, VAPID_KEY, TOPIC_URL };
});
