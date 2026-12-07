// scripts/cv-upload.js and its use in scripts/profile.js: the CV is sent to storage as soon as it is picked, kept in
// memory for a retry, and the student is told when it did not get there (7 Dec 2026: 430 profiles in 14 days named a
// CV that never reached storage).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'scripts', 'cv-upload.js'), 'utf8');
const profile = fs.readFileSync(path.join(root, 'scripts', 'profile.js'), 'utf8').replace(/\r\n/g, '\n');

function load() {
  const context = { JSON, String, Array, setTimeout, clearTimeout, AbortController, globalThis: {} };
  vm.runInNewContext(source.replace(/^export (const|function|async function) /gm, '$1 ')
    + '\nthis.m = { STORER_URL, sendCvToStorage, cvUploadFailureMessage };', context);
  return context.m;
}
const reply = (body, { ok = true, status = 200 } = {}) => {
  const calls = [];
  const f = async (url, opts) => { calls.push({ url, opts }); return { ok, status, json: async () => body }; };
  f.calls = calls;
  return f;
};
const cv = { userId: 'u1', images: ['AAA', 'BBB'], pdf: 'PDF', pdfText: 'Asha Rao' };

test('sends the pages, the PDF and the text to storer, and reports a stored CV with its text', async () => {
  const m = load();
  const fetchImpl = reply({ ok: true, ocr_text: 'Asha Rao CV', uploaded: true, storage_error: null });
  const r = await m.sendCvToStorage(cv, { fetchImpl });
  assert.equal(r.stored, true);
  assert.equal(r.ocrText, 'Asha Rao CV');
  assert.equal(fetchImpl.calls[0].url, 'https://storer.bhansalimanan55.workers.dev');
  assert.equal(fetchImpl.calls[0].opts.method, 'POST');
  assert.deepEqual(JSON.parse(fetchImpl.calls[0].opts.body), { user_id: 'u1', images: ['AAA', 'BBB'], pdf_text: 'Asha Rao', pdf: 'PDF' });
});

test('no PDF: the pages alone are sent (the pages are what hire.msc needs)', async () => {
  const m = load();
  const fetchImpl = reply({ ok: true, uploaded: true });
  await m.sendCvToStorage({ userId: 'u1', images: ['AAA'] }, { fetchImpl });
  assert.equal('pdf' in JSON.parse(fetchImpl.calls[0].opts.body), false);
});

test('text read but storage failed is a failure, with the server\'s reason kept for the console', async () => {
  const m = load();
  const r = await m.sendCvToStorage(cv, { fetchImpl: reply({ ok: true, ocr_text: 'x', uploaded: false, storage_error: 'R2 upload error for page 1' }) });
  assert.equal(r.stored, false);
  assert.equal(r.reason, 'server');
  assert.equal(r.detail, 'R2 upload error for page 1');
  assert.equal(r.ocrText, 'x');
});

test('the AI failing (storer answers 500 without uploading) is a failure, not a silent success', async () => {
  const m = load();
  const r = await m.sendCvToStorage(cv, { fetchImpl: reply({ ok: false, error: 'Gemma API error', uploaded: false }, { ok: false, status: 500 }) });
  assert.deepEqual([r.stored, r.reason], [false, 'server']);
});

test('a reply that is not JSON is a server failure', async () => {
  const m = load();
  const fetchImpl = async () => ({ ok: false, status: 502, json: async () => { throw new Error('not json'); } });
  const r = await m.sendCvToStorage(cv, { fetchImpl });
  assert.deepEqual([r.stored, r.reason, r.detail], [false, 'server', 'HTTP 502']);
});

test('a network error and a timeout are told apart', async () => {
  const m = load();
  const down = await m.sendCvToStorage(cv, { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  assert.deepEqual([down.stored, down.reason], [false, 'network']);
  const slow = (url, opts) => new Promise((_, reject) => opts.signal.addEventListener('abort', () => {
    const e = new Error('aborted'); e.name = 'AbortError'; reject(e);
  }));
  const late = await m.sendCvToStorage(cv, { fetchImpl: slow, timeoutMs: 5 });
  assert.deepEqual([late.stored, late.reason], [false, 'timeout']);
});

test('nothing is sent without a signed-in student or without pages', async () => {
  const m = load();
  const fetchImpl = reply({ ok: true, uploaded: true });
  assert.equal((await m.sendCvToStorage({ images: ['AAA'] }, { fetchImpl })).reason, 'signed-out');
  assert.equal((await m.sendCvToStorage({ userId: 'u1', images: [] }, { fetchImpl })).reason, 'no-pages');
  assert.equal(fetchImpl.calls.length, 0);
});

test('every failure has a plain message for the student', () => {
  const m = load();
  for (const reason of ['timeout', 'network', 'server', 'signed-out', 'no-pages', 'anything-else']) {
    const text = m.cvUploadFailureMessage(reason);
    assert.ok(text.length > 20 && !/undefined|null/.test(text), reason);
  }
  assert.match(m.cvUploadFailureMessage('network'), /mobile data or another Wi-Fi/);
});

test('profile.js (mobile) sends the CV right after it is picked and checked, when sharing consent is ticked', () => {
  const upload = profile.slice(profile.indexOf('images = await convertPdfToImages(pdf);'), profile.indexOf('} else if (file.type === "text/plain") {'));
  assert.ok(upload.indexOf('extractProfileData(') < upload.indexOf('rememberCv(images, "", textContent);'), 'only a CV that passed the check is sent');
  assert.match(upload, /rememberCv\(images, "", textContent\);\s*if \(document\.getElementById\("cvSharingConsent"\)\?\.checked\) \{\s*showLoading\(true, "Uploading your resume\.\.\."\);\s*await storeCvNow\(\);/);
  assert.doesNotMatch(upload, /Resume is too large\. Please reupload/, 'a full localStorage no longer stops the upload');
});

test('Save (mobile) still needs consent, no longer needs the localStorage copy, and does not send the CV twice', () => {
  const save = profile.slice(profile.indexOf('async function handleSave('), profile.indexOf('  if (profileData.job_preference) {'));
  assert.match(save, /if \(consentCheckbox && !consentCheckbox\.checked\) \{[\s\S]*consentRequiredModal[\s\S]*return;/);
  assert.doesNotMatch(save, /storer\.bhansalimanan55/);
  assert.match(save, /const cvCopy = currentCvCopy\(\);[\s\S]*syncSuccess = await storeCvNow\(\);/);
  const store = profile.slice(profile.indexOf('function storeCvNow()'), profile.indexOf('function renderCvNotice('));
  assert.match(store, /if \(cv\.stored\) return Promise\.resolve\(true\);/);
  assert.match(store, /if \(cvSendingFor === cv\) return cvSending;/);
  assert.match(profile, /import \{ sendCvToStorage, cvUploadFailureMessage \} from '\.\/cv-upload\.js\?v=\d+_\d+';/);
});

test('the banner (mobile) offers a way out, and asks for consent before storing', () => {
  const notice = profile.slice(profile.indexOf('function renderCvNotice('));
  assert.match(notice, /"Upload it now" : "Choose your resume"/);
  assert.match(notice, /input\.value = "";[^\n]*\n\s*input\.click\(\);/);
  assert.match(notice, /consentRequiredModal/);
  assert.match(profile, /window\.addEventListener\("beforeunload"[\s\S]{0,80}if \(!cvSending\) return;/);
});

test('removing the CV forgets the copy in memory, so it is never uploaded afterwards', () => {
  const hide = profile.slice(profile.indexOf('function hideFileDisplay('), profile.indexOf('function showProjectFileDisplay('));
  assert.match(hide, /if \(type === "resume"\) cvInMemory = null;/);
  assert.match(profile, /if \(cvInMemory !== cv\) \{[\s\S]{0,160}return false;/);
  assert.equal((profile.match(/cvInMemory = null; \/\/ an upload still on its way/g) || []).length, 2, 'both logout buttons');
});

test('profile.html loads the new profile.js (cache bump), so returning students get the fix', () => {
  const html = fs.readFileSync(path.join(root, 'profile.html'), 'utf8');
  assert.match(html, /scripts\/profile\.js\?v=20261207_1/);
});

// ---- profile.js's own upload functions, run in a browser-like page with a fake storer ----
const { JSDOM } = require('jsdom');
function page({ known = null, cachedPages = null } = {}) {
  const dom = new JSDOM('<section id="sec-resume"><p class="p2-card-sub">Resume</p></section><input type="file" id="resume"><input type="checkbox" id="cvSharingConsent" checked><div id="consentRequiredModal" style="display:none"></div>',
    { url: 'https://mobile.mystudentclub.com/profile.html', runScripts: 'outside-only' });
  const w = dom.window;
  if (cachedPages) w.localStorage.setItem('userCVImages', JSON.stringify(cachedPages));
  const sends = [];
  const log = { synced: 0, unsynced: 0, marked: [], toasts: [] };
  w.sendCvToStorage = (cv) => new Promise(resolve => sends.push({ cv, resolve }));
  w.cvUploadFailureMessage = (reason) => `failed: ${reason}`;
  w.setCloudSyncFlag = () => { log.synced++; };
  w.clearCloudSyncFlag = () => { log.unsynced++; };
  w.markCvOnFile = (uid, yes) => log.marked.push([uid, yes]);
  w.readCvOnFile = () => known;
  w.refreshHeader = () => {};
  w.showToast = (m) => log.toasts.push(m);
  w.CV_BACKUP_TIMEOUT_MS = 60000;
  const block = profile.slice(profile.indexOf('function currentCvCopy()'), profile.indexOf('function setCloudSyncFlag()'));
  w.eval('var currentUser = { id: "u1" }, cvInMemory = null, cvSending = null, ocrChangedInTab = false;\n' + block
    + '\nwindow.api = { currentCvCopy, rememberCv, storeCvNow, renderCvNotice, get cv() { return cvInMemory; }, set cv(v) { cvInMemory = v; } };');
  const notice = () => w.document.getElementById('cvOnFileNotice');
  return { w, api: w.api, sends, log, notice };
}
const flush = () => new Promise(r => setTimeout(r, 0));

test('a picked CV is sent once even when asked twice, keeps the storer\'s text, and the notice clears', async () => {
  const { w, api, sends, log, notice } = page();
  api.rememberCv(['P1'], 'PDF', 'pdf text');
  const a = api.storeCvNow(), b = api.storeCvNow();
  assert.equal(sends.length, 1);
  assert.match(notice().textContent, /Uploading your resume/);
  sends[0].resolve({ stored: true, ocrText: 'storer text' });
  assert.deepEqual([await a, await b], [true, true]);
  assert.equal(api.cv.ocrText, 'storer text');
  assert.equal(w.localStorage.getItem('userCVText'), 'storer text');
  assert.equal(notice(), null);
  assert.deepEqual(log.marked, [['u1', true]]);
  assert.equal(await api.storeCvNow(), true);
  assert.equal(sends.length, 1, 'a stored CV is not sent again (Save)');
});

test('a different CV picked mid-upload goes up after it; the first one\'s answer is ignored', async () => {
  const { api, sends, log, notice } = page();
  api.rememberCv(['OLD'], '', '');
  const first = api.storeCvNow();
  api.rememberCv(['NEW'], '', '');
  const second = api.storeCvNow();
  assert.equal(sends.length, 1);
  sends[0].resolve({ stored: true, ocrText: 'old text' });
  assert.equal(await first, false);
  await flush();
  assert.equal(sends.length, 2);
  assert.deepEqual(sends[1].cv.images, ['NEW']);
  assert.match(notice().textContent, /Uploading your resume/);
  sends[1].resolve({ stored: true, ocrText: '' });
  assert.equal(await second, true);
  assert.equal(log.synced, 1, 'only the new CV marked it synced');
  assert.equal(notice(), null);
});

test('a CV removed (or a sign-out) mid-upload writes nothing and leaves no stuck notice', async () => {
  const { w, api, sends, log, notice } = page();
  api.rememberCv(['P1'], '', '');
  const run = api.storeCvNow();
  api.cv = null;
  sends[0].resolve({ stored: true, ocrText: 'someone\'s CV' });
  assert.equal(await run, false);
  assert.equal(w.localStorage.getItem('userCVText'), null);
  assert.deepEqual([log.synced, log.marked.length], [0, 0]);
  assert.equal(notice(), null);
});

test('a failed upload says why and offers "Upload it now", which sends it again', async () => {
  const { w, api, sends, log, notice } = page();
  api.rememberCv(['P1'], '', '');
  const run = api.storeCvNow();
  sends[0].resolve({ stored: false, reason: 'network', detail: 'Failed to fetch', ocrText: '' });
  assert.equal(await run, false);
  assert.equal(log.unsynced, 1);
  assert.deepEqual(log.marked, [], 'an earlier CV may still be stored, so "no CV" is not recorded');
  assert.match(notice().textContent, /did not upload\. failed: network/);
  assert.equal(log.toasts.length, 1);
  const button = w.document.getElementById('cvOnFileAction');
  assert.equal(button.textContent, 'Upload it now');
  button.click();
  assert.equal(sends.length, 2);
});

test('pages left by an earlier visit: not resent when hire.msc already has the CV, sent once when it does not', async () => {
  const stored = page({ known: { uid: 'u1', state: 'yes' }, cachedPages: ['P1'] });
  assert.equal(await stored.api.storeCvNow(), true);
  assert.equal(stored.sends.length, 0);
  const missing = page({ known: { uid: 'u1', state: 'no' }, cachedPages: ['P1'] });
  missing.api.storeCvNow();
  assert.equal(missing.sends.length, 1);
});

test('no copy in this browser: the notice asks to choose the file again', () => {
  const { w, api } = page();
  api.renderCvNotice('missing');
  const button = w.document.getElementById('cvOnFileAction');
  assert.equal(button.textContent, 'Choose your resume');
  let picked = 0;
  w.document.getElementById('resume').addEventListener('click', () => { picked++; });
  button.click();
  assert.equal(picked, 1);
});

test('mobile: without sharing consent, "Upload it now" asks for consent instead of storing', async () => {
  const { w, api, sends } = page();
  api.rememberCv(['P1'], '', '');
  w.document.getElementById('cvSharingConsent').checked = false;
  api.renderCvNotice('failed', 'network');
  w.document.getElementById('cvOnFileAction').click();
  assert.equal(sends.length, 0);
  assert.equal(w.document.getElementById('consentRequiredModal').style.display, 'flex');
});

test("handleFile keeps the storer's text over the PDF's own (scanned PDFs have none)", () => {
  assert.match(profile, /const storerText = type === "resume" && cvInMemory\?\.images === images \? cvInMemory\.ocrText : "";\s*localStorage\.setItem\(config\.storageKeyText, storerText \|\| textContent\);/);
});
