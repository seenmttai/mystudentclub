// MSC CA Fresher Program: the "Hiring List" panel on the profile page.
// Shown when the page is opened from the programme (?list=fresher) and on later visits from the same device.
// It reads the profile form as it is (the same FormData refreshHeader reads), the saved portal (looking_for) and the
// last signed-in job board visit (last_access_date), and lists what recruiters filter on.
// Content (labels, hints, the one line, each item's portal gate) is generated JSON:
// /msc-ca-fresher-program/hiring-list/hiring-list.json.

export const HIRING_LIST_URL = '/msc-ca-fresher-program/hiring-list/hiring-list.json?v=20261125_3';
export const HIRING_LIST_KEY = 'msc.fresher.hiringList';
const DAY_MS = 86400000;

const text = value => String(value ?? '').trim();
const filledValue = value => {
    const v = text(value);
    return Boolean(v) && !/^(none|na|n\/a|select)$/i.test(v);
};

// The profiles.looking_for value for each Default Job Portal (the same words the onboarding wizard writes).
const LOOKING_FOR = {
    industrial: 'CA Industrial Training Default',
    articleship: 'CA Articleship',
    fresher_fresher: 'CA Freshers',
    fresher_experienced: 'CA Fresher (Experienced)',
    semi_fresher: 'Semi Qualified CA',
    semi_experienced: 'Semi Qualified CA',
};
export function lookingForOfPortal(jobPreference) {
    return LOOKING_FOR[text(jobPreference)] || null;
}
const portalGroup = value => {
    const v = text(value).toLowerCase();
    if (!v) return '';
    if (v.includes('semi')) return 'semi';
    if (v.includes('experienced')) return 'experienced';
    if (v.includes('industrial')) return 'industrial';
    if (v.includes('article')) return 'articleship';
    if (v.includes('fresher')) return 'fresher';
    return v;
};
// The looking_for to write with a profile save: only when one is saved and it means a different portal from the
// form's. Nothing saved yet: nothing written (the index then reads the form's portal, and the job board's default
// redirect stays off as before). Same portal in other words: left as it is.
export function lookingForUpdate(currentLookingFor, jobPreference) {
    const want = lookingForOfPortal(jobPreference);
    if (!want || !text(currentLookingFor)) return null;
    return portalGroup(currentLookingFor) === portalGroup(jobPreference) ? null : want;
}
// As the recruiter index reads it: a fresher portal, never experienced or semi-qualified. Empty = not set yet.
export function isFresherLookingFor(value) {
    const v = text(value).toLowerCase();
    return !v || (v.includes('fresher') && !v.includes('experienced') && !v.includes('semi'));
}

export function shouldShowHiringList(search = '', storage = null) {
    let fromUrl = false;
    try { fromUrl = new URLSearchParams(search).get('list') === 'fresher'; } catch (_) { fromUrl = false; }
    try {
        if (fromUrl) storage?.setItem?.(HIRING_LIST_KEY, '1');
        return fromUrl || storage?.getItem?.(HIRING_LIST_KEY) === '1';
    } catch (_) {
        return fromUrl;
    }
}

// ctx: { hasResume, lookingFor (saved profiles.looking_for), lastAccess (ISO or null), now (ms) }
export function isItemFilled(item, d = {}, ctx = {}) {
    const fields = item.fields || [];
    switch (item.rule) {
        case 'resume':
            return Boolean(ctx.hasResume);
        case 'consent':
            return d.cv_sharing_consent === 'on' || d.cv_sharing_consent === true || d.cv_sharing_consent === 'true';
        case 'portal':
            return (item.values || []).includes(text(d.job_preference)) && isFresherLookingFor(ctx.lookingFor);
        case 'recent': {
            const at = Date.parse(ctx.lastAccess || '');
            const now = ctx.now ?? Date.now();
            return Number.isFinite(at) && now - at <= (item.days || 15) * DAY_MS;
        }
        case 'amount': {
            const digits = text(d[fields[0]]).replace(/[^0-9]/g, '');
            return Boolean(digits) && Number(digits) >= (item.min || 0);
        }
        case 'attempts': {
            if (!fields.every(f => filledValue(d[f]))) return false;
            const type = fields.find(f => /_attempts_type$/.test(f));
            return !(type && text(d[type]) === 'Other' && item.count) || filledValue(d[item.count]);
        }
        case 'any':
            return fields.some(f => filledValue(d[f]));
        case 'firm':
        case 'all':
        default:
            return fields.every(f => filledValue(d[f]));
    }
}

// Each item with what the row shows: filled, the hint for this student, and where a tap goes.
export function hiringListItems(content, d = {}, ctx = {}) {
    const portal = text(d.job_preference);
    return (content?.items || []).map(item => {
        const filled = isItemFilled(item, d, ctx);
        const out = { ...item, filled, blocked: false };
        if (item.rule === 'portal' && !filled) {
            if (portal && item.alt_hints?.[portal]) out.hint = item.alt_hints[portal];
            else if ((item.values || []).includes(portal) && item.alt_hints?.unsaved) out.hint = item.alt_hints.unsaved;
        }
        // A field the profile form hides for this portal: the row opens the Career Profile instead.
        if (!filled && Array.isArray(item.gate) && !item.gate.includes(portal)) {
            out.blocked = true;
            out.section = 'sec-career';
            out.form = 'sec-career-form';
            if (item.url && item.blocked_url) out.url = item.blocked_url; // a web form gated the same way on www
        }
        return out;
    });
}

// todo: something in "now" or "result" is empty · ready: "now" complete, the result is not in yet · done: all filled.
export function hiringListState(items) {
    const counted = items.filter(i => i.group === 'now' || i.group === 'result');
    const now = items.filter(i => i.group === 'now');
    const filled = counted.filter(i => i.filled).length;
    let state = 'todo';
    if (filled === counted.length && counted.length) state = 'done';
    else if (now.length && now.every(i => i.filled)) state = 'ready';
    const next = (now.find(i => !i.filled) || counted.find(i => !i.filled) || null);
    return { state, filled, total: counted.length, next: next ? next.label : '' };
}

const escapeHtml = value => text(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function rowHtml(i, content) {
    const cls = `p2-hl-row${i.filled ? ' is-filled' : ''}${i.group === 'optional' ? ' is-optional' : ''}${i.blocked ? ' is-blocked' : ''}`;
    const status = i.filled ? 'Filled' : i.blocked ? text(content.gatedStatus) : (i.action || 'Add');
    const inner = `
                <i class="fas ${i.filled ? 'fa-check-circle' : 'fa-circle'}" aria-hidden="true"></i>
                <span class="p2-hl-text"><span class="p2-hl-label">${escapeHtml(i.label)}</span><span class="p2-hl-hint">${escapeHtml(i.hint)}</span></span>
                <span class="p2-hl-status">${escapeHtml(status)}</span>`;
    if (i.url) {
        return `
            <a class="${cls}" href="${escapeHtml(i.url)}" data-item="${escapeHtml(i.id)}">${inner}</a>`;
    }
    return `
            <button type="button" class="p2-missing-row ${cls}" data-section="${escapeHtml(i.section)}" data-form="${escapeHtml(i.form)}" data-item="${escapeHtml(i.id)}">${inner}</button>`;
}

export function hiringListHtml(content, items) {
    const { state, filled, total, next } = hiringListState(items);
    const states = content.states || {};
    const stateLine = state === 'todo' ? text(states.todo).replace('{next}', next) : text(states[state]);
    const badge = state === 'done'
        ? '<span class="p2-hl-badge is-done"><i class="fas fa-check-circle" aria-hidden="true"></i> Done</span>'
        : `<span class="p2-hl-badge">${filled} / ${total}</span>`;
    const groups = (content.groups || []).map(group => {
        const rows = items.filter(i => i.group === group.id);
        if (!rows.length) return '';
        return `<h3 class="p2-hl-group">${escapeHtml(group.heading)}</h3>` + rows.map(i => rowHtml(i, content)).join('');
    }).join('');
    return `
        <div class="p2-card-header"><h2 id="hiringListTitle">${escapeHtml(content.title)} ${badge}</h2></div>
        <p class="p2-card-sub">${escapeHtml(content.line)}</p>
        <p class="p2-hl-state is-${state}" role="status" aria-live="polite">${escapeHtml(stateLine)}</p>
        <div class="p2-hl-list" id="hiringList">${groups}</div>`;
}

// ---- Browser glue (profile.js calls updateHiringList from refreshHeader) ----
let contentPromise = null;
let lastAccessPromise = null;
let latest = null;
let scrolled = false;

function loadContent(fetchFn) {
    if (!contentPromise) {
        contentPromise = fetchFn(HIRING_LIST_URL)
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null);
    }
    return contentPromise;
}

function loadLastAccess(getLastAccess) {
    if (!lastAccessPromise && typeof getLastAccess === 'function') {
        lastAccessPromise = Promise.resolve()
            .then(() => getLastAccess())
            .catch(() => null)
            .then(value => {
                if (!value) lastAccessPromise = null; // not known yet (signed-in session still loading): ask again next time
                return value || null;
            });
    }
    return lastAccessPromise || Promise.resolve(null);
}

// extra: { lookingFor, getLastAccess }
export function updateHiringList(d, hasResume, extra = {}, env = globalThis) {
    const doc = env.document;
    const card = doc?.getElementById?.('sec-hiring-list');
    if (!card) return Promise.resolve(false);
    let storage = null;
    try { storage = env.localStorage; } catch (_) { storage = null; }
    if (!shouldShowHiringList(env.location?.search || '', storage)) return Promise.resolve(false);
    latest = { d, hasResume, lookingFor: extra.lookingFor ?? null };
    return Promise.all([loadContent(env.fetch.bind(env)), loadLastAccess(extra.getLastAccess)]).then(([content, lastAccess]) => {
        if (!content || !latest) return false;
        const ctx = { hasResume: latest.hasResume, lookingFor: latest.lookingFor, lastAccess, now: Date.now() };
        card.innerHTML = hiringListHtml(content, hiringListItems(content, latest.d, ctx));
        card.hidden = false;
        const params = new URLSearchParams(env.location?.search || '');
        if (params.get('list') === 'fresher' && !scrolled && !params.get('section')) {
            scrolled = true;
            card.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
        }
        return true;
    });
}
