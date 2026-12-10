// The student's CV and the resume Worker (resume.mystudentclub.com), which keeps the CV and reads it with AI.
// It replaced two Workers in Dec 2026: storer (kept the CV) and profile (filled the profile form from it), so one
// upload is now stored once and read once. Every call carries the student's login token: the Worker takes the
// student from it, so nobody can upload or read a CV for someone else.
// 7 Dec 2026: 430 profiles in 14 days named a CV that never reached storage, so pages send the CV as soon as it is
// picked, keep it in memory for a retry, and tell the student when it did not get there.
// Self-contained on purpose (like cv-on-file.js): no other import, so a cached older page cannot break it.
export const RESUME_URL = 'https://resume.mystudentclub.com';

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
        try { data = await res.json(); } catch (_) { /* not JSON: a server error page */ }
        return { status: res?.status || 0, data };
    } catch (error) {
        const reason = error && error.name === 'AbortError' ? 'timeout' : 'network';
        return { status: 0, data: null, reason, detail: String(error?.message || error).slice(0, 200) };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

// Stores the CV (and reads its text). token: the Supabase session's access_token.
// { stored: true, ocrText, unchanged } or { stored: false, reason, detail, message, ocrText }.
// reason: 'signed-out' | 'no-pages' | 'timeout' | 'network' | 'limit' | 'too-large' | 'bad-file' | 'server'.
export async function sendCvToStorage({ token, images, pdf = '', pdfText = '' } = {}, opts = {}) {
    if (!token) return { stored: false, reason: 'signed-out', detail: '', message: '', ocrText: '' };
    if (!Array.isArray(images) || !images.length) return { stored: false, reason: 'no-pages', detail: '', message: '', ocrText: '' };
    const body = { images, pdf_text: pdfText || '' };
    if (pdf) body.pdf = pdf;
    const { status, data, reason, detail } = await callResume('/cv', { token, body }, opts);
    if (reason) return { stored: false, reason, detail, message: '', ocrText: '' };
    const ocrText = data && data.ok === true && typeof data.ocr_text === 'string' ? data.ocr_text : '';
    if (data && data.uploaded === true) return { stored: true, reason: '', detail: '', message: '', ocrText, unchanged: data.unchanged === true };
    return {
        stored: false, reason: reasonFor(status, data), ocrText,
        detail: String((data && data.error) || `HTTP ${status}`).slice(0, 200),
        message: (data && typeof data.message === 'string' && data.message) || ''
    };
}

// Stores the CV and reads the profile fields from it in one AI read (the profile page's auto-fill).
// { fields: <the AI's JSON text> | '', stored, ocrText, reason, error, message }. fields is empty when the read failed
// or was refused; the CV may still have been stored (stored: true). error is the Worker's code, e.g. 'daily_fields'
// (today's auto-fills are used up: the CV was not stored, so send it with sendCvToStorage). notCv: the AI found the
// file is not a CV, so it was not stored and the CV already on file stays.
export async function readCvForProfile({ token, images, pdf = '', pdfText = '', portalType = '', store = true } = {}, opts = {}) {
    if (!token) return { fields: '', stored: false, ocrText: '', reason: 'signed-out', error: '', message: '' };
    const body = { images: Array.isArray(images) ? images : [], pdf_text: pdfText || '', read_fields: true };
    if (pdf) body.pdf = pdf;
    if (portalType) body.portal_type = portalType;
    if (store === false) body.store = false; // read the fields only: nothing is stored (mobile, before consent)
    const { status, data, reason } = await callResume('/cv', { token, body }, { timeoutMs: 90000, ...opts });
    if (reason) return { fields: '', stored: false, ocrText: '', reason, error: '', message: '' };
    const ok = Boolean(data && data.ok === true && typeof data.response === 'string' && data.response);
    return {
        fields: ok ? data.response : '',
        stored: Boolean(data && data.uploaded === true),
        ocrText: data && typeof data.ocr_text === 'string' ? data.ocr_text : '',
        reason: ok ? '' : reasonFor(status, data),
        error: (!ok && data && typeof data.error === 'string' && data.error) || '',
        notCv: Boolean(data && data.not_a_cv === true), // the AI found it is not a CV: nothing was stored
        message: (!ok && data && typeof data.message === 'string' && data.message) || ''
    };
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
