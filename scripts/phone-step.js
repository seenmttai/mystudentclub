// Ask for a mobile number before an application goes out.
// Padam, 29 Dec 2026: "how can the contact number be not in portal fix it". Signing up brings only a name and an email,
// and the profile's onboarding, the one place that asks for a number, stays closed for anyone who already has a name
// and a job type. So one in three people applying had no number on file.
// Now Apply asks once, saves the number where the profile form keeps it (profiles.profile.contact_number) and carries
// on with the same application inside the same click. Someone whose number we have is never asked, and a check or a
// save that fails never holds an application back.
// The same file runs on www (branch master) and the phone site (branch mobile): keep the two copies identical.

const ON_FILE_KEY = 'msc_phone_on_file'; // the profile holds a number, so the next page knows it at once
const PENDING_KEY = 'msc_phone_pending'; // a number typed here that has not reached the profile yet
const ASKED_KEY = 'msc_phone_asked';     // the profile page has already asked in this browser

let page = null;     // { user, supabaseClient, onSaved } once the session is known
let checking = null; // the check in progress
let onFile = null;   // true or false: does the profile have a number? null until we know
let stepOpen = false;

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// The notes above belong to one account: another account's note reads as nothing.
function readNote(key) {
    try {
        const note = JSON.parse(localStorage.getItem(key) || 'null');
        return note?.uid === page.user.id ? note : null;
    } catch (_) {
        return null;
    }
}

function writeNote(key, note) {
    try {
        if (note) localStorage.setItem(key, JSON.stringify({ ...note, uid: page.user.id }));
        else localStorage.removeItem(key);
    } catch (_) { /* storage blocked: the profile itself is what counts */ }
}

// '98123 45678', '+91-98123-45678', '098123 45678' -> '+919812345678'; '+971 50 123 4567' -> '+971501234567'. Always
// with the country code: WhatsApp links need it. '' when it is not a number anyone could be reached on.
export function normalizeMobile(raw) {
    const text = String(raw ?? '')
        .replace(/[०-९]/g, (digit) => digit.charCodeAt(0) - 0x966)
        .replace(/\(0\)/g, '') // +44 (0)20 7946 0958: that 0 is only for calls inside the country
        // Spaces, brackets, dots, dashes, and the invisible marks a number copied from a contact card carries.
        .replace(/[\s().\-\u2010-\u2015\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, '');
    // India: 10 digits starting 6 to 9, after nothing, 0, 91 or +91.
    const indian = /^(?:(?:\+|00?)?910?|0)?([6-9]\d{9})$/.exec(text)?.[1];
    // Elsewhere: + or 00, then the country code and the number. With 10 digits starting 6 to 9 it is either an Indian
    // number without its 91 or one with digits missing, so ask again: a guess could save a stranger's number. Whole
    // numbers are that short only from +64 to +69 (New Zealand, Singapore, the Pacific), +95 9 (Myanmar), +960 and +961.
    const abroad = /^(?:\+|00)(?!91|(?!6[4-9]|959|96[01])[6-9]\d{9}$)([1-9]\d{7,14})$/.exec(text)?.[1];
    const number = indian || abroad || '';
    // 9999999999, 9000000000 and 9876543210 are what people type to get past a form. Anything else, however neat, can
    // be someone's real number.
    if (!number || /^(\d)\1+$|^\d0{9}$|^9876543210$/.test(number)) return '';
    return `+${indian ? 91 : ''}${number}`;
}

const isNumber = (value) => String(value ?? '').replace(/\D/g, '').length >= 8;

const needsPhone = () => Boolean(page) && !(onFile || readNote(ON_FILE_KEY) || readNote(PENDING_KEY));
const knownToHaveNone = () => needsPhone() && onFile === false;

// true or false; null when we could not find out.
async function askServer() {
    try {
        const { user, supabaseClient } = page; // signed out since: that counts as "could not find out"
        const { data, error } = await supabaseClient
            .from('profiles')
            .select('contact_number:profile->>contact_number, mobile_number, whatsapp')
            .eq('uuid', user.id)
            .maybeSingle();
        if (error) throw error;
        if (data && [data.contact_number, data.mobile_number, data.whatsapp].some(isNumber)) {
            writeNote(ON_FILE_KEY, {});
            writeNote(PENDING_KEY, null);
            return true;
        }
        // No row can also mean the login has just expired, and then we cannot tell.
        if (!data && !(await supabaseClient.auth.getSession()).data.session) return null;
        writeNote(ON_FILE_KEY, null);
        const unsaved = readNote(PENDING_KEY)?.phone;
        if (unsaved) savePhone(unsaved);
        return Boolean(unsaved);
    } catch (error) {
        console.warn('Could not check for a mobile number:', error?.message || error);
        return null;
    }
}

function check(after) {
    checking ||= Promise.resolve(after).catch(() => {}).then(askServer).then((has) => {
        checking = null;
        if (has !== null) onFile ||= has; // a number typed during the check stays known
    });
    return checking;
}

// Back from the app or another tab, where they may have added it.
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && needsPhone()) check();
});

// Some page saves send this browser's copy of the profile back whole, so the number goes in there too.
function updateCachedProfile(phone) {
    try {
        const owner = localStorage.getItem('userProfileDataUserId');
        const cached = JSON.parse(localStorage.getItem('userProfileData') || 'null');
        if (!cached || (owner && owner !== page.user.id)) return;
        localStorage.setItem('userProfileData', JSON.stringify({ ...cached, contact_number: phone }));
    } catch (_) { /* the next page load reads the profile again */ }
}

// Adds the number to the newest copy of the profile. The write only lands if that copy is still the newest (same
// updated_at), so an edit made meanwhile in the app or another tab is kept. This runs on while the application opens;
// if the page closes first, the next page finishes it.
async function savePhone(phone) {
    const { user, supabaseClient, onSaved } = page;
    onFile = true;
    writeNote(PENDING_KEY, { phone });
    updateCachedProfile(phone);
    for (let attempt = 0; attempt < 4; attempt += 1) {
        if (attempt) await pause(attempt * 1500);
        try {
            const { data: row, error: readError } = await supabaseClient
                .from('profiles')
                .select('profile, updated_at')
                .eq('uuid', user.id)
                .maybeSingle();
            if (readError) throw readError;
            // A number that got there first stays: it is newer, e.g. a correction saved on the profile page.
            let saved = row?.profile?.contact_number;
            if (!isNumber(saved)) {
                const record = {
                    // A new profile gets no name: the phone site's first-time wizard opens only while it is missing.
                    profile: { ...(row ? row.profile : user.email && { email: user.email }), contact_number: phone },
                    updated_at: new Date().toISOString(),
                };
                const profiles = supabaseClient.from('profiles');
                const { data: written, error } = await (row
                    ? profiles.update(record).eq('uuid', user.id).filter('updated_at', row.updated_at ? 'eq' : 'is', row.updated_at)
                    : profiles.insert({ uuid: user.id, ...record })).select('uuid');
                if (error) throw error;
                if (!written?.length) continue;
                saved = phone;
            }
            writeNote(PENDING_KEY, null);
            writeNote(ON_FILE_KEY, {});
            updateCachedProfile(saved);
            onSaved?.(saved);
            return;
        } catch (error) {
            console.warn('Mobile number not saved yet:', error?.message || error);
        }
    }
}

function addStyles() {
    if (document.getElementById('msc-phone-step-style')) return;
    const style = document.createElement('style');
    style.id = 'msc-phone-step-style';
    // The card, icon, text and buttons are the site's own .cv-popup-* styles; this adds only the field, and puts the
    // step above an open job (on the phone site at tablet width and up, the job sheet sits above other popups).
    style.textContent = `
        .cv-popup-overlay.msc-phone-step { z-index: 2100; }
        .msc-phone-step label { display: block; margin-bottom: 6px; text-align: left; font-size: 0.85rem; font-weight: 600; color: var(--text-primary, var(--text, #1f2937)); }
        .msc-phone-step input { width: 100%; box-sizing: border-box; padding: 12px 14px; font-family: inherit; font-size: 16px; color: var(--text-primary, var(--text, #1f2937)); background: transparent; border: 1px solid var(--border-medium, var(--line, #d1d5db)); border-radius: 10px; }
        .msc-phone-step input:focus { outline: 2px solid var(--primary-brand, var(--brand, #3b82f6)); outline-offset: 1px; }
        .msc-phone-step input[aria-invalid="true"] { border-color: #dc2626; }
        .msc-phone-step .cv-popup-card .msc-phone-error { min-height: 1.4em; margin: 6px 0 12px; text-align: left; font-size: 0.8rem; line-height: 1.4; color: #dc2626; }
        [data-theme="dark"] .msc-phone-step .cv-popup-card .msc-phone-error { color: #f87171; }
        .msc-phone-step button { width: 100%; border-width: 0; font-family: inherit; cursor: pointer; }
        @media (max-width: 600px) { .msc-phone-step { align-items: flex-start; padding-top: 10vh; } }
    `;
    document.head.appendChild(style);
}

function openStep({ submitLabel, laterLabel, onSubmit }) {
    if (stepOpen) return;
    stepOpen = true;
    addStyles();
    // Sign-up keeps a number only on the login record, which recruiters never see. It is filled in here for them to
    // confirm: they may have taken it off their profile since.
    const given = normalizeMobile(page.user.user_metadata?.phone);
    const openedFrom = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'cv-popup-overlay msc-phone-step';
    overlay.innerHTML = `
        <div class="cv-popup-card" role="dialog" aria-modal="true" aria-labelledby="mscPhoneTitle" aria-describedby="mscPhoneText">
            <div class="cv-popup-icon"><i class="fas fa-mobile-alt" aria-hidden="true"></i></div>
            <h3 id="mscPhoneTitle">${given ? 'Confirm' : 'Add'} your mobile number</h3>
            <p id="mscPhoneText">Recruiters and the MSC team use it to reach you about your applications. You only need to do this once.</p>
            <form novalidate>
                <label for="mscPhoneInput">Mobile number</label>
                <input id="mscPhoneInput" name="tel" type="tel" inputmode="tel" autocomplete="tel" enterkeyhint="go" placeholder="10-digit number" aria-describedby="mscPhoneError">
                <p class="msc-phone-error" id="mscPhoneError" role="alert"></p>
                <div class="cv-popup-btns">
                    <button type="submit" class="cv-popup-btn-primary">${submitLabel}</button>
                    <button type="button" class="cv-popup-btn-secondary">${laterLabel}</button>
                </div>
            </form>
        </div>`;
    const input = overlay.querySelector('input');
    input.value = given;
    const error = overlay.querySelector('.msc-phone-error');

    const close = () => {
        if (!stepOpen) return;
        stepOpen = false;
        document.removeEventListener('keydown', onKeydown, true);
        overlay.classList.remove('show');
        setTimeout(() => overlay.remove(), 300);
        openedFrom?.focus?.({ preventScroll: true });
    };
    // Caught before the page's own Escape handler, which would close the job behind the step.
    const onKeydown = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopImmediatePropagation();
            close();
        } else if (event.key === 'Tab') {
            const stops = [...overlay.querySelectorAll('input, button')];
            const at = stops.indexOf(document.activeElement);
            const leaving = event.shiftKey ? at <= 0 : at < 0 || at === stops.length - 1;
            if (!leaving) return;
            event.preventDefault();
            stops[event.shiftKey ? stops.length - 1 : 0].focus();
        }
    };

    overlay.querySelector('form').addEventListener('submit', (event) => {
        event.preventDefault();
        if (!stepOpen) return; // a second tap while the step fades out
        const phone = normalizeMobile(input.value);
        if (!phone) {
            const typed = input.value.trim();
            error.textContent = !typed ? 'Enter your mobile number.'
                : /^\W*(\+|00)(?!\W*91)/.test(typed) ? 'Type the country code and the full number. For India, that is +91 and 10 digits.'
                    : 'Enter a valid 10-digit mobile number. Outside India, start with + and your country code.';
            input.setAttribute('aria-invalid', 'true');
            input.focus();
            return;
        }
        close();
        onSubmit(phone);
    });
    input.addEventListener('input', () => {
        error.textContent = '';
        input.removeAttribute('aria-invalid');
    });
    overlay.querySelector('.cv-popup-btn-secondary').addEventListener('click', close);
    // A tap outside closes the step, but never throws away a number being typed.
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay && input.value.trim() === given) close();
    });
    document.addEventListener('keydown', onKeydown, true);
    document.body.appendChild(overlay);
    input.focus();
    setTimeout(() => overlay.classList.add('show'), 10);
}

// They are typing in a field, or a popup covers the middle of the screen. The open job is no popup: #modal on www and on
// the phone site's jobs by email, #jobDetailOverlay on its portal.
function isBusy() {
    if (document.activeElement?.matches('input, select, textarea')) return true;
    let layer = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
    while (layer && window.getComputedStyle(layer).position !== 'fixed') layer = layer.parentElement;
    return Boolean(layer) && !layer.matches('#modal, #jobDetailOverlay');
}

// With no application waiting for it, the step never interrupts: the next Apply asks instead. true: it opened.
function askToSave() {
    if (!knownToHaveNone() || isBusy()) return false;
    openStep({ submitLabel: 'Save number', laterLabel: 'Later', onSubmit: savePhone });
    return true;
}

// Call as soon as the page knows the session. `after` is a profile load already under way: www's writes the name and
// email back without looking, so a number saved during it would be lost. `onSaved(phone)` lets the page show it.
export function primePhoneStep({ session, supabaseClient, after, onSaved }) {
    page = session?.user?.id ? { user: session.user, supabaseClient, onSaved } : null;
    onFile = null;
    if (page) check(after);
}

// Runs `proceed` (open the company's link or mail, note the application). Signed out, or with a number on file, that is
// all. Without a number the step comes first, and "Save and apply" runs `proceed` inside that click, so the browser
// lets the link open. When a slow check has not answered yet, the application goes first (a link opened after a wait can
// be blocked) and the step follows once it is done, so it never covers an assessment.
export function withPhone(proceed) {
    if (knownToHaveNone()) {
        openStep({
            submitLabel: 'Save and apply',
            laterLabel: 'Cancel',
            onSubmit: (phone) => { savePhone(phone); proceed(); },
        });
        return;
    }
    const sent = proceed();
    if (needsPhone()) Promise.resolve(sent).finally(() => check().then(askToSave));
}

// withPhone for a plain link, which the browser opens by itself. true: held back for the step, which then clicks it
// again, so it opens exactly as the page wrote it.
export function holdLink(event) {
    const link = event.currentTarget;
    const hold = knownToHaveNone();
    if (hold) event.preventDefault();
    withPhone(() => { if (hold) link.click(); });
    return hold;
}

// The profile page asks once per account in this browser; "Later" leaves it to the next Apply.
export async function askPhoneOnce() {
    if (!needsPhone() || readNote(ASKED_KEY)) return;
    await check();
    if (askToSave()) writeNote(ASKED_KEY, {});
}
