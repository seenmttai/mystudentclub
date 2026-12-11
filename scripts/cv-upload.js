// The student's CV and the resume Worker (resume.mystudentclub.com), which keeps the CV and reads it with AI.
// It replaced two Workers in Dec 2026: storer (kept the CV) and profile (filled the profile form from it), so one
// upload is now stored once and read once. Every call carries the student's login token: the Worker takes the
// student from it, so nobody can upload or read a CV for someone else.
// 7 Dec 2026: 430 profiles in 14 days named a CV that never reached storage, so pages send the CV as soon as it is
// picked, keep it in memory for a retry, and tell the student when it did not get there.
// 12 Dec 2026: every upload carries its own id (upload_id). When the answer never came (the page stopped waiting, the
// network dropped) or the Worker could not confirm it ("pending"), the page asks what became of THAT upload
// (GET /cv?upload_id=) instead of sending a fresh one that could replace a newer CV. The Worker never stores the same
// id twice, so sending it again is safe too.
// 12 Dec 2026 (round 3): a 200/202 whose body could not be read is unsure too (checked by its id); an id is retried
// for at most UPLOAD_ID_RETRY_MS (the Worker refuses older ids: "expired"); removing the CV goes through the Worker
// (DELETE /cv), which clears the CV text with the right generation (a page never clears ocr_cv itself).
// Self-contained on purpose (like cv-on-file.js): no other import, so a cached older page cannot break it.
export const RESUME_URL = 'https://resume.mystudentclub.com';

// How long one upload id may be sent again (the Worker allows 24 hours; a little less here for clock drift).
export const UPLOAD_ID_RETRY_MS = 23 * 60 * 60 * 1000;

// A new id for one upload attempt ('' where the browser has no crypto.randomUUID: the Worker then makes one).
export function newUploadId() {
    try {
        return typeof globalThis.crypto?.randomUUID === 'function' ? globalThis.crypto.randomUUID() : '';
    } catch (_) {
        return '';
    }
}

// What a refusal means for the student. The Worker sends a ready message for its limits.
function reasonFor(status, data) {
    if (status === 401) return 'signed-out';
    if (status === 429) return 'limit';
    if (status === 413) return 'too-large';
    if (status === 400 && data && (data.error === 'bad_image' || data.error === 'no_content')) return 'bad-file';
    return 'server';
}

async function callResume(path, { token, method = 'POST', body } = {}, { fetchImpl = globalThis.fetch, timeoutMs = 60000 } = {}) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
        const headers = { Authorization: `Bearer ${token}` };
        if (body) headers['Content-Type'] = 'application/json';
        const res = await fetchImpl(RESUME_URL + path, {
            method, headers, body: body ? JSON.stringify(body) : undefined, signal: controller?.signal
        });
        let data = null;
        let unreadable = false;
        try { data = await res.json(); } catch (_) { unreadable = true; /* not JSON (an error page), or cut off */ }
        const status = res?.status || 0;
        // A success whose body was cut off (the connection dropped while it was read): the upload may be on file.
        return { status, data, unsure: unreadable && (status === 200 || status === 202) };
    } catch (error) {
        const reason = error && error.name === 'AbortError' ? 'timeout' : 'network';
        return { status: 0, data: null, reason, detail: String(error?.message || error).slice(0, 200) };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

// What became of one upload: 'current' | 'replaced' (a newer CV is on file) | 'failed' (never made the CV) |
// 'pending' (still being stored) | 'expired' (too old to retry: start a new upload) | 'unknown' (the Worker never
// got it) | '' (could not ask).
export async function checkCvUpload(token, uploadId, opts = {}) {
    if (!token || !uploadId) return '';
    const { data } = await callResume(`/cv?upload_id=${encodeURIComponent(uploadId)}`, { token, method: 'GET' }, { timeoutMs: 20000, ...opts });
    const state = data && typeof data.upload_state === 'string' ? data.upload_state : '';
    return ['current', 'replaced', 'failed', 'pending', 'expired', 'unknown'].includes(state) ? state : '';
}

// Asks a few times while the answer is "pending" (or the check itself failed). opts.waitsMs: the pauses before
// each check (the first is short: the Worker settles an unsure upload right after it answers).
async function confirmUpload(token, uploadId, opts = {}) {
    const waits = Array.isArray(opts.waitsMs) ? opts.waitsMs : [3000, 6000, 10000];
    let state = '';
    for (const ms of waits) {
        if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
        state = await checkCvUpload(token, uploadId, opts);
        if (state && state !== 'pending') return state;
    }
    return state || 'pending';
}

// After an answer that does not say whether the upload is the CV now (202 "pending", a timeout, a dropped
// connection): what the page should take from it. null = nothing to check (no id).
// { stored, uploadState }: stored when it is the CV, or a newer CV is already on file (nothing to send again).
async function settleUnsure(token, uploadId, opts) {
    if (!uploadId) return null;
    const state = await confirmUpload(token, uploadId, opts);
    return { stored: state === 'current' || state === 'replaced', uploadState: state };
}

// Stores the CV (and reads its text). token: the Supabase session's access_token. uploadId: newUploadId() for this
// upload; the same id again for a retry of the same upload.
// { stored: true, ocrText, unchanged, uploadState } or { stored: false, reason, detail, message, ocrText, uploadState }.
// reason: 'signed-out' | 'no-pages' | 'timeout' | 'network' | 'limit' | 'too-large' | 'bad-file' | 'server'.
// uploadState (when known): 'current' | 'replaced' | 'failed' | 'pending' | 'unknown'. 'failed' = that upload will
// never become the CV: a retry needs a new id. 'unknown' = the Worker never got it: sending the same id again is safe.
export async function sendCvToStorage({ token, images, pdf = '', pdfText = '', uploadId = '' } = {}, opts = {}) {
    if (!token) return { stored: false, reason: 'signed-out', detail: '', message: '', ocrText: '' };
    if (!Array.isArray(images) || !images.length) return { stored: false, reason: 'no-pages', detail: '', message: '', ocrText: '' };
    const body = { images, pdf_text: pdfText || '' };
    if (pdf) body.pdf = pdf;
    if (uploadId) body.upload_id = uploadId;
    const { status, data, reason: failed, detail, unsure: cutOff } = await callResume('/cv', { token, body }, opts);
    const reason = failed || (cutOff ? 'network' : '');
    if (reason) {
        const unsure = await settleUnsure(token, uploadId, opts);
        if (unsure?.stored) return { stored: true, reason: '', detail: '', message: '', ocrText: '', unchanged: false, uploadState: unsure.uploadState };
        return { stored: false, reason, detail, message: '', ocrText: '', uploadState: unsure?.uploadState || '' };
    }
    const ocrText = data && data.ok === true && typeof data.ocr_text === 'string' ? data.ocr_text : '';
    if (data && data.uploaded === true) return { stored: true, reason: '', detail: '', message: '', ocrText, unchanged: data.unchanged === true, uploadState: 'current' };
    if (data && data.uploaded === 'pending') {
        const unsure = await settleUnsure(token, uploadId || data.upload_id || '', opts);
        if (unsure?.stored) return { stored: true, reason: '', detail: '', message: '', ocrText, unchanged: false, uploadState: unsure.uploadState };
        return { stored: false, reason: unsure?.uploadState === 'failed' ? 'server' : 'timeout', detail: 'pending', message: '', ocrText, uploadState: unsure?.uploadState || 'pending' };
    }
    // This id was already used: a newer CV is on file (nothing to send), or it failed for good.
    if (data && data.error === 'upload_replaced') return { stored: true, reason: '', detail: '', message: '', ocrText: '', unchanged: true, uploadState: 'replaced' };
    return {
        stored: false, reason: reasonFor(status, data), ocrText,
        detail: String((data && data.error) || `HTTP ${status}`).slice(0, 200),
        message: (data && typeof data.message === 'string' && data.message) || '',
        uploadState: data && data.error === 'upload_failed' ? 'failed' : data && data.error === 'upload_expired' ? 'expired'
            : (data && typeof data.upload_state === 'string' ? data.upload_state : '')
    };
}

// Stores the CV and reads the profile fields from it in one AI read (the profile page's auto-fill).
// { fields: <the AI's JSON text> | '', stored, ocrText, reason, error, message, uploadState }. fields is empty when
// the read failed or was refused; the CV may still have been stored (stored: true). error is the Worker's code, e.g.
// 'daily_fields' (today's auto-fills are used up: the CV was not stored, so send it with sendCvToStorage and the
// same uploadId). notCv: the AI found the file is not a CV, so it was not stored and the CV already on file stays.
export async function readCvForProfile({ token, images, pdf = '', pdfText = '', portalType = '', store = true, uploadId = '' } = {}, opts = {}) {
    if (!token) return { fields: '', stored: false, ocrText: '', reason: 'signed-out', error: '', message: '' };
    const body = { images: Array.isArray(images) ? images : [], pdf_text: pdfText || '', read_fields: true };
    if (pdf) body.pdf = pdf;
    if (portalType) body.portal_type = portalType;
    if (store === false) body.store = false; // read the fields only: nothing is stored (mobile, before consent)
    if (uploadId && store !== false) body.upload_id = uploadId;
    const { status, data, reason: failed, unsure: cutOff } = await callResume('/cv', { token, body }, { timeoutMs: 90000, ...opts });
    const reason = failed || (cutOff ? 'network' : '');
    if (reason) {
        // We stopped waiting (or the connection dropped): the Worker may have stored it. Ask about this upload.
        const unsure = store === false ? null : await settleUnsure(token, uploadId, opts);
        return { fields: '', stored: Boolean(unsure?.stored), ocrText: '', reason: unsure?.stored ? '' : reason, error: '', message: '', uploadState: unsure?.uploadState || '' };
    }
    const ok = Boolean(data && data.ok === true && typeof data.response === 'string' && data.response);
    let stored = Boolean(data && data.uploaded === true);
    let uploadState = stored ? 'current' : '';
    if (data && data.uploaded === 'pending') {
        // The fields were read; whether the CV became the student's CV could not be confirmed in time.
        const unsure = await settleUnsure(token, uploadId || data.upload_id || '', opts);
        stored = Boolean(unsure?.stored);
        uploadState = unsure?.uploadState || 'pending';
    }
    return {
        fields: ok ? data.response : '',
        stored,
        ocrText: data && typeof data.ocr_text === 'string' ? data.ocr_text : '',
        reason: ok ? '' : reasonFor(status, data),
        error: (!ok && data && typeof data.error === 'string' && data.error) || '',
        notCv: Boolean(data && data.not_a_cv === true), // the AI found it is not a CV: nothing was stored
        message: (!ok && data && typeof data.message === 'string' && data.message) || '',
        uploadState
    };
}

// Removes the student's CV (the profile page's "remove"): the Worker makes a new generation with no CV, so hire.msc
// and the interview stop showing it, and clears the CV text with that generation. { removed, textCleared, reason }.
export async function removeStoredCv(token, opts = {}) {
    if (!token) return { removed: false, textCleared: false, reason: 'signed-out' };
    const { status, data, reason } = await callResume('/cv', { token, method: 'DELETE' }, { timeoutMs: 30000, ...opts });
    if (data && data.ok === true && data.removed === true) return { removed: true, textCleared: data.text_cleared === true, reason: '' };
    return { removed: false, textCleared: false, reason: reason || reasonFor(status, data) };
}

// Signed links to the student's stored pages (they open for 1–2 hours). { pages: [url] } or { pages: [], status }.
export async function listStoredCvPages(token, opts = {}) {
    if (!token) return { pages: [], status: 401 };
    const { status, data } = await callResume('/cv', { token, method: 'GET' }, { timeoutMs: 20000, ...opts });
    const pages = data && data.ok === true && Array.isArray(data.pages) ? data.pages : [];
    return { pages, status };
}

// What the student reads when the upload did not get there. For a limit the Worker's own message says which one.
export function cvUploadFailureMessage(reason, message = '') {
    if (reason === 'limit' && message) return message;
    if (reason === 'limit') return 'Too many uploads for now. Please try again later.';
    if (reason === 'timeout') return 'The upload took too long. Check your internet and try again.';
    if (reason === 'network') return 'The upload could not reach our server. Check your internet, or try mobile data or another Wi-Fi, and try again.';
    if (reason === 'signed-out') return 'You are signed out. Sign in again, then upload your resume.';
    if (reason === 'no-pages') return 'We could not read the pages of this PDF. Please choose your resume again.';
    if (reason === 'too-large') return 'This file is too large. Please upload a smaller PDF.';
    if (reason === 'bad-file') return 'We could not open this file. Please upload your resume as a PDF.';
    return 'Our server could not save your resume this time. Please try again in a minute.';
}
