/**
 * MSC CA Fresher Program: the public page of a Job Simulations completion record
 * (/msc-ca-fresher-program/job-simulations/verify/?r=<id>). No sign-in: a recruiter opens it from a CV.
 *
 * It shows the record and nothing else: the name, the simulation and level, the date passed and what the level
 * involved. Name, level and date come from public.fresher_simulation_record(p_id) (the only fields it returns); the
 * level's name and "what it involved" come from the programme's own catalogue, never from the database, so no text a
 * student typed (other than their name) can appear on this page.
 *
 * Browser: runs on load. Node (tests): require(...) gives { parseId, render, formatDate, run }.
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else {
        root.MSCJobSimulationRecord = api;
        if (root.document) root.document.addEventListener('DOMContentLoaded', () => { api.run(); });
    }
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const CATALOGUE_URL = '../data/catalogue.json';
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

    function parseId(search) {
        let r = null;
        try { r = new URLSearchParams(search || '').get('r'); } catch (_) { r = null; }
        r = String(r || '').trim().toLowerCase();
        return /^[a-f0-9]{12}$/.test(r) ? r : null;
    }

    /** "2026-11-26" → "26 November 2026" (the date as stored, no time zone shift). */
    function formatDate(iso) {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
        if (!m) return '';
        return Number(m[3]) + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1];
    }

    /** HTML of the page body. rec: { name, level_id, passed_on } or null; state: 'ok' | 'missing' | 'error'. */
    function render(cat, rec, state) {
        const v = (cat && cat.edition && cat.edition.verify) || {};
        const L = v.labels || {};
        const level = rec && cat ? (cat.levels || []).find(l => l.id === rec.level_id) : null;
        const domain = level ? (cat.domains || []).find(d => d.id === level.domain) : null;
        if (state !== 'ok' || !rec || !level || !domain) {
            return '<div class="card err"><h1 class="screen-title">' + esc(v.title || 'Completion record') + '</h1><p>' +
                esc(state === 'error' ? v.error : v.missing) + '</p></div>';
        }
        const rows = [
            [L.name || 'Name', esc(rec.name)],
            [L.simulation || 'Simulation', esc(domain.cvName + ', Level ' + level.number + ': ' + level.title)],
            [L.date || 'Passed on', esc(formatDate(rec.passed_on))],
            [L.involved || 'What the level involved', esc(level.involved)]
        ];
        return '<section class="casefile workpaper record-page" aria-labelledby="rec-h"><h1 class="screen-title" id="rec-h" data-focus>' + esc(v.title || 'Completion record') + '</h1>' +
            '<dl>' + rows.map(r => '<div class="cf-row"><dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd></div>').join('') + '</dl>' +
            '<p class="meta rec-foot">' + esc(v.foot || 'Job Simulations, My Student Club') + '</p></section>';
    }

    /** Browser: read ?r=, ask the database for the record, read the catalogue, draw. */
    function run(options) {
        const opts = options || {};
        const doc = opts.document || root.document;
        const box = doc && doc.getElementById('record');
        if (!box) return Promise.resolve(null);
        const id = parseId(opts.search !== undefined ? opts.search : (root.location && root.location.search));
        const fetchJson = opts.fetchJson || (url => root.fetch(url, { credentials: 'same-origin' }).then(r => (r.ok ? r.json() : null)));
        const client = opts.client || root.supabaseClient || null;
        const catP = Promise.resolve().then(() => fetchJson(CATALOGUE_URL)).catch(() => null);
        const recP = !id ? Promise.resolve({ state: 'missing' }) : !client || typeof client.rpc !== 'function' ? Promise.resolve({ state: 'error' })
            : Promise.resolve(client.rpc('fresher_simulation_record', { p_id: id })).then(res => {
                if (!res || res.error) return { state: 'error' };
                const row = Array.isArray(res.data) ? res.data[0] : res.data;
                return row ? { state: 'ok', rec: row } : { state: 'missing' };
            }, () => ({ state: 'error' }));
        return Promise.all([catP, recP]).then(([cat, r]) => {
            const state = r.state === 'ok' && !cat ? 'error' : r.state;
            box.innerHTML = render(cat, r.rec || null, state);
            if (state === 'ok' && doc.title !== undefined) doc.title = 'Completion record: ' + String(r.rec.name) + ' | My Student Club';
            return state;
        });
    }

    return Object.freeze({ parseId, formatDate, render, run });
});
