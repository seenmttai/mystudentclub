// Send the student's CV to storage (the storer Worker) and say plainly whether it got there.
// 7 Dec 2026: 430 profiles in 14 days named a CV that never reached storage, so the "Upload your resume again"
// banner kept coming back. The page kept the CV pages only in localStorage (about 5 MB for the whole site) and sent
// them only on Save, and only while that copy was still there: a full localStorage, another device, cleared browser
// data or a skipped Save left the file in the browser. The page now sends the CV as soon as it is picked, keeps the
// pages in memory for a retry, and tells the student when it did not get there.
// Self-contained on purpose (like cv-on-file.js): no other import, so a cached older page cannot break it.
export const STORER_URL = 'https://storer.bhansalimanan55.workers.dev';

// { stored: true, ocrText } or { stored: false, reason, detail, ocrText }.
// reason: 'signed-out' | 'no-pages' | 'timeout' | 'network' | 'server'.
export async function sendCvToStorage({ userId, images, pdf = '', pdfText = '' } = {},
    { fetchImpl = globalThis.fetch, timeoutMs = 60000 } = {}) {
    if (!userId) return { stored: false, reason: 'signed-out', detail: '', ocrText: '' };
    if (!Array.isArray(images) || !images.length) return { stored: false, reason: 'no-pages', detail: '', ocrText: '' };
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
        const body = { user_id: userId, images, pdf_text: pdfText || '' };
        if (pdf) body.pdf = pdf;
        const res = await fetchImpl(STORER_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller?.signal
        });
        let data = null;
        try { data = await res.json(); } catch (_) { /* not JSON: a server error page */ }
        const ocrText = data && data.ok === true && typeof data.ocr_text === 'string' ? data.ocr_text : '';
        if (data && data.uploaded === true) return { stored: true, reason: '', detail: '', ocrText };
        const detail = String((data && (data.storage_error || data.error)) || `HTTP ${res?.status}`).slice(0, 200);
        return { stored: false, reason: 'server', detail, ocrText };
    } catch (error) {
        const reason = error && error.name === 'AbortError' ? 'timeout' : 'network';
        return { stored: false, reason, detail: String(error?.message || error).slice(0, 200), ocrText: '' };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

// What the student reads when the upload did not get there.
export function cvUploadFailureMessage(reason) {
    if (reason === 'timeout') return 'The upload took too long. Check your internet and try again.';
    if (reason === 'network') return 'The upload could not reach our server. Check your internet, or try mobile data or another Wi-Fi, and try again.';
    if (reason === 'signed-out') return 'You are signed out. Sign in again, then upload your resume.';
    if (reason === 'no-pages') return 'We could not read the pages of this PDF. Please choose your resume again.';
    return 'Our server could not save your resume this time. Please try again in a minute.';
}
