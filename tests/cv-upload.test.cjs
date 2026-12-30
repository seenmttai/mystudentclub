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
    + '\nthis.m = { RESUME_URL, sendCvToStorage, readCvForProfile, listStoredCvPages, cvUploadFailureMessage, newUploadId, checkCvUpload, removeStoredCv, UPLOAD_ID_RETRY_MS };', context);
  return context.m;
}
const reply = (body, { ok = true, status = 200 } = {}) => {
  const calls = [];
  const f = async (url, opts) => { calls.push({ url, opts }); return { ok, status, json: async () => body }; };
  f.calls = calls;
  return f;
};
const cv = { token: 't1', images: ['AAA', 'BBB'], pdf: 'PDF', pdfText: 'Asha Rao' };

test('sends the pages, the PDF and the text to the resume Worker with the login token, and reports a stored CV with its text', async () => {
  const m = load();
  const fetchImpl = reply({ ok: true, ocr_text: 'Asha Rao CV', uploaded: true });
  const r = await m.sendCvToStorage(cv, { fetchImpl });
  assert.equal(r.stored, true);
  assert.equal(r.ocrText, 'Asha Rao CV');
  assert.equal(fetchImpl.calls[0].url, 'https://resume.mystudentclub.com/cv');
  assert.equal(fetchImpl.calls[0].opts.method, 'POST');
  assert.equal(fetchImpl.calls[0].opts.headers.Authorization, 'Bearer t1');
  assert.deepEqual(JSON.parse(fetchImpl.calls[0].opts.body), { images: ['AAA', 'BBB'], pdf_text: 'Asha Rao', pdf: 'PDF' }, 'no user id in the body');
});

test('the CV already stored counts as stored', async () => {
  const m = load();
  const r = await m.sendCvToStorage(cv, { fetchImpl: reply({ ok: true, uploaded: true, unchanged: true, ocr_text: '' }) });
  assert.deepEqual([r.stored, r.unchanged], [true, true]);
});

test('a limit is reported with the Worker\'s own message', async () => {
  const m = load();
  const r = await m.sendCvToStorage(cv, { fetchImpl: reply({ ok: false, error: 'daily_upload', message: 'You have uploaded your resume many times today.' }, { ok: false, status: 429 }) });
  assert.deepEqual([r.stored, r.reason], [false, 'limit']);
  assert.equal(m.cvUploadFailureMessage(r.reason, r.message), 'You have uploaded your resume many times today.');
  const out = await m.sendCvToStorage(cv, { fetchImpl: reply({ ok: false, error: 'login_required' }, { ok: false, status: 401 }) });
  assert.equal(out.reason, 'signed-out');
});

test('readCvForProfile asks for the fields in the same call, and says when the CV was stored', async () => {
  const m = load();
  const fetchImpl = reply({ ok: true, response: '{"name":"Asha"}', uploaded: true, ocr_text: 'CV TEXT' });
  const r = await m.readCvForProfile({ ...cv, portalType: 'industrial' }, { fetchImpl });
  assert.deepEqual(JSON.parse(fetchImpl.calls[0].opts.body), { images: ['AAA', 'BBB'], pdf_text: 'Asha Rao', read_fields: true, pdf: 'PDF', portal_type: 'industrial' });
  assert.deepEqual([r.fields, r.stored, r.ocrText, r.reason], ['{"name":"Asha"}', true, 'CV TEXT', '']);
  const noStore = reply({ ok: true, response: '{}', uploaded: false });
  await m.readCvForProfile({ ...cv, store: false }, { fetchImpl: noStore });
  assert.equal(JSON.parse(noStore.calls[0].opts.body).store, false);
  const used = await m.readCvForProfile(cv, { fetchImpl: reply({ ok: false, error: 'daily_fields', message: 'used' }, { ok: false, status: 429 }) });
  assert.deepEqual([used.fields, used.stored, used.reason, used.error, used.message], ['', false, 'limit', 'daily_fields', 'used']);
});

test('listStoredCvPages returns the signed links, or none', async () => {
  const m = load();
  const fetchImpl = reply({ ok: true, pages: ['https://resume.mystudentclub.com/page?x'] });
  const r = await m.listStoredCvPages('t1', { fetchImpl });
  assert.deepEqual(r.pages, ['https://resume.mystudentclub.com/page?x']);
  assert.equal(fetchImpl.calls[0].opts.method, 'GET');
  assert.equal((await m.listStoredCvPages('', { fetchImpl })).status, 401);
});

test('no PDF: the pages alone are sent (the pages are what hire.msc needs)', async () => {
  const m = load();
  const fetchImpl = reply({ ok: true, uploaded: true });
  await m.sendCvToStorage({ token: 't1', images: ['AAA'] }, { fetchImpl });
  assert.equal('pdf' in JSON.parse(fetchImpl.calls[0].opts.body), false);
});

test('text read but storage failed is a failure, with the server\'s reason kept for the console', async () => {
  const m = load();
  const r = await m.sendCvToStorage(cv, { fetchImpl: reply({ ok: true, ocr_text: 'x', uploaded: false, error: 'server_error' }) });
  assert.equal(r.stored, false);
  assert.equal(r.reason, 'server');
  assert.equal(r.detail, 'server_error');
  assert.equal(r.ocrText, 'x');
});

test('a 500 without uploading is a failure, not a silent success', async () => {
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
  assert.equal((await m.sendCvToStorage({ token: 't1', images: [] }, { fetchImpl })).reason, 'no-pages');
  assert.equal(fetchImpl.calls.length, 0);
});

test('every failure has a plain message for the student', () => {
  const m = load();
  for (const reason of ['timeout', 'network', 'server', 'signed-out', 'no-pages', 'limit', 'too-large', 'bad-file', 'anything-else']) {
    const text = m.cvUploadFailureMessage(reason);
    assert.ok(text.length > 20 && !/undefined|null/.test(text), reason);
  }
  assert.match(m.cvUploadFailureMessage('network'), /mobile data or another Wi-Fi/);
});

test('profile.js stores and reads the CV in one call right after it is picked, with the pages kept in memory', () => {
  const upload = profile.slice(profile.indexOf('images = await convertPdfToImages(pdf);'), profile.indexOf('const storerText = '));
  assert.match(upload, /rememberCv\(images, base64Pdf, textContent\);\s*showLoading\(true, 'Uploading and reading your resume\.\.\.'\);\s*const extractResult = await extractProfileData\(\);/);
  assert.doesNotMatch(upload, /await storeCvNow\(\);/, 'no second upload');
  const extract = profile.slice(profile.indexOf('async function extractProfileData()'), profile.indexOf('function parseGeminiJson('));
  assert.match(extract, /await readAndStoreCv\(''\)/);
  assert.doesNotMatch(upload, /Resume is too large\. Please reupload/, 'a full localStorage no longer stops the upload');
});

test('Save no longer needs the localStorage copy or the consent box to send the CV, and does not send it twice', () => {
  const save = profile.slice(profile.indexOf('async function handleSave('), profile.indexOf('let currentlySynced = isCloudSynced();'));
  assert.doesNotMatch(save, /consentCheckbox\.checked && localStorage\.getItem\('userCVImages'\)/);
  assert.doesNotMatch(save, /storer\.bhansalimanan55/);
  assert.match(save, /const cvCopy = currentCvCopy\(\);[\s\S]*syncSuccess = await storeCvNow\(\);/);
  const store = profile.slice(profile.indexOf('function storeCvNow()'), profile.indexOf('function renderCvNotice('));
  assert.match(store, /if \(cv\.stored\) return Promise\.resolve\(true\);/);
  assert.match(store, /if \(cvSendingFor === cv\) return cvSending;/);
});

test('the wizard uses the same one call, and profile.js talks to the Worker only through cv-upload.js', () => {
  const wizard = profile.slice(profile.indexOf('function fireStorerAndProfill()'), profile.indexOf('const parsed = parseGeminiJson(result.fields);'));
  assert.match(wizard, /readAndStoreCv\(st\.programType \|\| 'fresher_fresher'\)/);
  assert.doesNotMatch(profile, /storer\.bhansalimanan55|profile\.mystudentclub\.com|user_id: userId/);
  assert.match(profile, /import \{ sendCvToStorage, readCvForProfile, listStoredCvPages, cvUploadFailureMessage, newUploadId, checkCvUpload, removeStoredCv, UPLOAD_ID_RETRY_MS \} from '\.\/cv-upload\.js\?v=\d+_\d+';/);
});

test('the banner offers a way out: upload the copy this tab has, or choose the file again', () => {
  const notice = profile.slice(profile.indexOf('function renderCvNotice('));
  assert.match(notice, /'Upload it now' : 'Choose your resume'/);
  assert.match(notice, /input\.value = '';[^\n]*\n\s*input\.click\(\);/);
  assert.match(profile, /window\.addEventListener\('beforeunload'[\s\S]{0,80}if \(!cvSending\) return;/);
});

test('removing the CV forgets the copy in memory, so it is never uploaded afterwards', () => {
  const hide = profile.slice(profile.indexOf('function hideFileDisplay('), profile.indexOf('// =================== RESUME VIEWER'));
  assert.match(hide, /cvInMemory = null;/);
  assert.match(profile, /if \(cvInMemory !== cv\) \{[\s\S]{0,160}return false;/);
  const wizardRemove = profile.slice(profile.indexOf("removeBtn.addEventListener('click'"), profile.indexOf('if (skipUpload)'));
  assert.match(wizardRemove, /window\._wzCVImages = null;[\s\S]*cvInMemory = null;/);
});

test('profile.html loads the new profile.js (cache bump), so returning students get the fix', () => {
  const html = fs.readFileSync(path.join(root, 'profile.html'), 'utf8');
  assert.match(html, /scripts\/profile\.js\?v=20261231_1/);
});

// ---- profile.js's own upload functions, run in a browser-like page with a fake storer ----
const { JSDOM } = require('jsdom');
function page({ known = null, cachedPages = null } = {}) {
  const dom = new JSDOM('<section id="sec-resume"><p class="p2-card-sub">Resume</p></section><input type="file" id="resume">',
    { url: 'https://www.mystudentclub.com/profile.html', runScripts: 'outside-only' });
  const w = dom.window;
  if (cachedPages) w.localStorage.setItem('userCVImages', JSON.stringify(cachedPages));
  const sends = [];
  const log = { synced: 0, unsynced: 0, marked: [], toasts: [] };
  w.sendCvToStorage = (cv) => new Promise(resolve => sends.push({ cv, resolve }));
  const reads = [];
  w.readCvForProfile = (cv) => new Promise(resolve => reads.push({ cv, resolve }));
  w.supabaseClient = { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } };
  w.CV_READ_TIMEOUT_MS = 90000;
  w.cvUploadFailureMessage = (reason) => `failed: ${reason}`;
  w.setCloudSyncFlag = () => { log.synced++; };
  w.clearCloudSyncFlag = () => { log.unsynced++; };
  w.markCvOnFile = (uid, yes) => log.marked.push([uid, yes]);
  w.readCvOnFile = () => known;
  w.refreshHeader = () => {};
  w.showToast = (m) => log.toasts.push(m);
  w.CV_BACKUP_TIMEOUT_MS = 60000;
  w.UPLOAD_ID_RETRY_MS = 23 * 60 * 60 * 1000;
  const checks = [];
  w.checkCvUpload = (token, id) => new Promise(resolve => checks.push({ id, resolve }));
  let idSeq = 0;
  w.newUploadId = () => 'id-' + ++idSeq;
  const block = profile.slice(profile.indexOf('function currentCvCopy()'), profile.indexOf('function isCloudSynced()'));
  w.eval('var currentUser = { id: "u1" }, cvInMemory = null, cvSending = null, ocrChangedInTab = false;\n' + block
    + '\nwindow.api = { currentCvCopy, rememberCv, storeCvNow, readAndStoreCv, renderCvNotice, get cv() { return cvInMemory; }, set cv(v) { cvInMemory = v; } };');
  const notice = () => w.document.getElementById('cvOnFileNotice');
  return { w, api: w.api, sends, reads, log, notice, checks };
}
const flush = () => new Promise(r => setTimeout(r, 0));

test('a picked CV is sent once even when asked twice, keeps the storer\'s text, and the notice clears', async () => {
  const { w, api, sends, log, notice } = page();
  api.rememberCv(['P1'], 'PDF', 'pdf text');
  const a = api.storeCvNow(), b = api.storeCvNow();
  await flush();
  assert.equal(sends.length, 1);
  assert.equal(sends[0].cv.token, 'tok');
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
  await flush();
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
  await flush();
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
  await flush();
  sends[0].resolve({ stored: false, reason: 'network', detail: 'Failed to fetch', ocrText: '' });
  assert.equal(await run, false);
  assert.equal(log.unsynced, 1);
  assert.deepEqual(log.marked, [], 'an earlier CV may still be stored, so "no CV" is not recorded');
  assert.match(notice().textContent, /did not upload\. failed: network/);
  assert.equal(log.toasts.length, 1);
  const button = w.document.getElementById('cvOnFileAction');
  assert.equal(button.textContent, 'Upload it now');
  button.click();
  await flush();
  assert.equal(sends.length, 2);
});

test('pages left by an earlier visit: not resent when hire.msc already has the CV, sent once when it does not', async () => {
  const stored = page({ known: { uid: 'u1', state: 'yes' }, cachedPages: ['P1'] });
  assert.equal(await stored.api.storeCvNow(), true);
  assert.equal(stored.sends.length, 0);
  const missing = page({ known: { uid: 'u1', state: 'no' }, cachedPages: ['P1'] });
  missing.api.storeCvNow();
  await flush();
  assert.equal(missing.sends.length, 1);
});

test('auto-fill: one call stores the CV and reads the fields; the CV is not sent again', async () => {
  const { api, sends, reads, log, notice } = page();
  api.rememberCv(['P1'], 'PDF', 'pdf text');
  const run = api.readAndStoreCv('industrial');
  await flush();
  assert.equal(reads.length, 1);
  assert.deepEqual([reads[0].cv.token, reads[0].cv.portalType, reads[0].cv.pdf], ['tok', 'industrial', 'PDF']);
  assert.match(notice().textContent, /Uploading your resume/);
  assert.equal(typeof api.storeCvNow().then, 'function', 'Save joins the upload in progress');
  reads[0].resolve({ fields: '{"name":"A"}', stored: true, ocrText: 'T', reason: '', error: '', message: '' });
  const r = await run;
  assert.deepEqual([r.fields, r.stored], ['{"name":"A"}', true]);
  assert.equal(await api.storeCvNow(), true);
  assert.equal(sends.length, 0, 'no second upload');
  assert.deepEqual(log.marked, [['u1', true]]);
  assert.equal(notice(), null);
});

test('auto-fill used up for today: the CV is still stored by a plain upload', async () => {
  const { api, sends, reads } = page();
  api.rememberCv(['P1'], '', '');
  const run = api.readAndStoreCv('');
  await flush();
  reads[0].resolve({ fields: '', stored: false, ocrText: '', reason: 'limit', error: 'daily_fields', message: 'used' });
  await flush();
  assert.equal(sends.length, 1);
  sends[0].resolve({ stored: true, ocrText: '' });
  const r = await run;
  assert.deepEqual([r.stored, r.reason, r.message], [true, 'limit', 'used']);
});

test('auto-fill on a CV already stored only reads the fields', async () => {
  const { api, sends, reads } = page({ known: { uid: 'u1', state: 'yes' }, cachedPages: ['P1'] });
  const run = api.readAndStoreCv('');
  await flush();
  reads[0].resolve({ fields: '{}', stored: true, ocrText: '', reason: '', error: '', message: '' });
  assert.equal((await run).stored, true);
  assert.equal(sends.length, 0);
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

test('handleFile keeps the storer\'s text over the PDF\'s own (scanned PDFs have none)', () => {
  assert.match(profile, /const storerText = type === 'resume' && cvInMemory\?\.images === images \? cvInMemory\.ocrText : '';\s*localStorage\.setItem\(config\.storageKeyText, storerText \|\| textContent\);/);
});

test('auto-fill on a file that is not a CV: nothing marked stored, no failure notice', async () => {
  const { api, sends, reads, log, notice } = page();
  api.rememberCv(['P1'], '', '');
  const run = api.readAndStoreCv('');
  await flush();
  reads[0].resolve({ fields: '{"is_valid_cv":false}', stored: false, notCv: true, ocrText: '', reason: '', error: '', message: '' });
  const r = await run;
  assert.deepEqual([r.stored, r.reported], [false, false]);
  assert.equal(notice(), null);
  assert.deepEqual([log.marked.length, log.unsynced, log.toasts.length, sends.length], [0, 0, 0, 0]);
});

test('auto-fill that timed out and never arrived: the SAME auto-fill is sent again (never a plain upload)', async () => {
  const { api, sends, reads, log } = page();
  api.rememberCv(['P1'], '', '');
  const run = api.readAndStoreCv('');
  await flush();
  reads[0].resolve({ fields: '', stored: false, ocrText: '', reason: 'timeout', error: '', message: '', uploadState: 'unknown' });
  await flush();
  assert.equal(sends.length, 0, 'no plain upload');
  assert.equal(reads.length, 2, 'the auto-fill again');
  assert.equal(reads[1].cv.uploadId, reads[0].cv.uploadId, 'same id');
  reads[1].resolve({ fields: '{"name":"A"}', stored: true, ocrText: '', reason: '', error: '', message: '', uploadState: 'current' });
  const r = await run;
  assert.deepEqual([r.stored, r.reported, r.fields], [true, false, '{"name":"A"}']);
  assert.equal(log.toasts.length, 0);
});

// ---- 12 Dec 2026: every upload has an id; an unsure answer is checked by that id, never sent as a new upload ----
// A fake Worker answering in turn ({ status, body } or an Error to throw).
function worker(...answers) {
  const calls = [];
  const f = async (url, opts) => {
    calls.push({ url, opts });
    const a = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (a instanceof Error) throw a;
    return { ok: a.status < 400, status: a.status, json: async () => a.body };
  };
  f.calls = calls;
  return f;
}
const aborted = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
const stateIs = (upload_state) => ({ status: 200, body: { ok: true, pages: [], upload_state } });

test('upload id: sent with the upload; a "pending" answer is checked by its id, not sent again', async () => {
  const m = load();
  const f = worker({ status: 202, body: { ok: true, uploaded: 'pending', upload_id: 'u1' } }, stateIs('pending'), stateIs('current'));
  const r = await m.sendCvToStorage({ ...cv, uploadId: 'u1' }, { fetchImpl: f, waitsMs: [0, 0, 0] });
  assert.equal(JSON.parse(f.calls[0].opts.body).upload_id, 'u1');
  assert.equal(f.calls[1].url, 'https://resume.mystudentclub.com/cv?upload_id=u1');
  assert.equal(f.calls[1].opts.method, 'GET');
  assert.deepEqual([r.stored, r.uploadState], [true, 'current']);
  assert.equal(f.calls.filter((c) => c.opts.method === 'POST').length, 1, 'no fresh upload');
});

test('upload id: after a timeout the page asks; replaced counts as on file, failed and unknown do not', async () => {
  const m = load();
  const replaced = await m.sendCvToStorage({ ...cv, uploadId: 'u1' }, { fetchImpl: worker(aborted(), stateIs('replaced')), waitsMs: [0] });
  assert.deepEqual([replaced.stored, replaced.uploadState], [true, 'replaced'], 'a newer CV is on file: nothing to send');
  const failed = await m.sendCvToStorage({ ...cv, uploadId: 'u1' }, { fetchImpl: worker(aborted(), stateIs('failed')), waitsMs: [0] });
  assert.deepEqual([failed.stored, failed.reason, failed.uploadState], [false, 'timeout', 'failed']);
  const unknown = await m.sendCvToStorage({ ...cv, uploadId: 'u1' }, { fetchImpl: worker(aborted(), stateIs('unknown')), waitsMs: [0] });
  assert.deepEqual([unknown.stored, unknown.uploadState], [false, 'unknown'], 'never arrived: the same id may be sent again');
  const noId = worker(aborted());
  const old = await m.sendCvToStorage(cv, { fetchImpl: noId, waitsMs: [0] });
  assert.deepEqual([old.stored, old.reason, noId.calls.length], [false, 'timeout', 1], 'without an id nothing can be asked');
});

test('upload id: an id the Worker already has is answered, never stored twice', async () => {
  const m = load();
  const replaced = await m.sendCvToStorage({ ...cv, uploadId: 'u1' }, { fetchImpl: worker({ status: 409, body: { ok: false, error: 'upload_replaced', uploaded: false } }) });
  assert.equal(replaced.stored, true);
  const failed = await m.sendCvToStorage({ ...cv, uploadId: 'u1' }, { fetchImpl: worker({ status: 409, body: { ok: false, error: 'upload_failed', uploaded: false, message: 'm' } }) });
  assert.deepEqual([failed.stored, failed.uploadState], [false, 'failed']);
});

test('upload id: the auto-fill keeps the fields of a "pending" answer and checks the upload', async () => {
  const m = load();
  const f = worker({ status: 202, body: { ok: true, response: '{"name":"A"}', uploaded: 'pending', upload_id: 'u9', ocr_text: 'T' } }, stateIs('current'));
  const r = await m.readCvForProfile({ ...cv, uploadId: 'u9' }, { fetchImpl: f, waitsMs: [0] });
  assert.equal(JSON.parse(f.calls[0].opts.body).upload_id, 'u9');
  assert.deepEqual([r.fields, r.stored, r.uploadState], ['{"name":"A"}', true, 'current']);
  const noStore = worker({ status: 200, body: { ok: true, response: '{}', uploaded: false } });
  await m.readCvForProfile({ ...cv, uploadId: 'u9', store: false }, { fetchImpl: noStore });
  assert.equal(JSON.parse(noStore.calls[0].opts.body).upload_id, undefined, 'nothing stored: no id');
});

test('profile: an unresolved auto-fill is checked by its id, never sent as a plain upload; a refused one is not sent again', async () => {
  // Still pending after the page's own checks: asked once more, then the student is told. No plain upload.
  const { api, sends, reads, checks, log } = page();
  api.rememberCv(['P1'], '', '');
  const id = api.cv.uploadId;
  const run = api.readAndStoreCv('');
  await flush();
  assert.equal(reads[0].cv.uploadId, id);
  reads[0].resolve({ fields: '', stored: false, ocrText: '', reason: 'timeout', error: '', message: '', uploadState: 'pending' });
  await new Promise(r => setTimeout(r, 20050));
  assert.equal(checks.length, 1, 'asked about this upload');
  assert.equal(checks[0].id, id);
  checks[0].resolve('current');
  const r = await run;
  assert.equal(r.stored, true);
  assert.equal(sends.length, 0, 'never a plain upload');
  assert.equal(log.toasts.length, 0);

  const second = page();
  second.api.rememberCv(['P2'], '', '');
  const run2 = second.api.readAndStoreCv('');
  await flush();
  second.reads[0].resolve({ fields: '', stored: false, ocrText: '', reason: 'timeout', error: '', message: '', uploadState: 'failed' });
  const r2 = await run2;
  assert.equal(second.sends.length, 0, 'the Worker refused it for good (e.g. not a CV): no automatic upload');
  assert.equal(second.reads.length, 1);
  assert.equal(r2.stored, false);
  assert.equal(second.log.toasts.length, 1, 'the student is told');
  assert.notEqual(second.api.cv.uploadId, second.reads[0].cv.uploadId, '"Upload it now" will be a new upload');
});

test('profile: "Upload it now" for an auto-fill upload that was not decided keeps the auto-fill mode and its id', async () => {
  const { api, sends, reads } = page();
  api.rememberCv(['P1'], '', '');
  const run = api.readAndStoreCv('industrial');
  await flush();
  reads[0].resolve({ fields: '', stored: false, ocrText: '', reason: 'network', error: '', message: '', uploadState: '' });
  await run;
  const retry = api.storeCvNow();
  await flush();
  assert.equal(sends.length, 0, 'not a plain upload');
  assert.equal(reads.length, 2);
  assert.equal(reads[1].cv.uploadId, reads[0].cv.uploadId);
  assert.equal(reads[1].cv.portalType, 'industrial');
  reads[1].resolve({ fields: '{}', stored: true, ocrText: '', reason: '', error: '', message: '', uploadState: 'current' });
  assert.equal(await retry, true);
});

test('profile: an upload id is sent again for at most UPLOAD_ID_RETRY_MS; an older one (or "expired") starts a new upload', async () => {
  const { api, sends } = page();
  api.rememberCv(['P1'], '', '');
  const first = api.cv.uploadId;
  api.cv.uploadIdAt = Date.now() - 24 * 60 * 60 * 1000;
  const run = api.storeCvNow();
  await flush();
  assert.notEqual(sends[0].cv.uploadId, first, 'a new id after the lifetime');
  sends[0].resolve({ stored: false, reason: 'server', detail: 'upload_expired', message: '', ocrText: '', uploadState: 'expired' });
  await run;
  assert.notEqual(api.cv.uploadId, sends[0].cv.uploadId, 'expired: the next try is a new upload');
});

test('profile: today\'s auto-fills used up: the plain upload carries the same id (nothing was stored)', async () => {
  const { api, sends, reads } = page();
  api.rememberCv(['P1'], '', '');
  const run = api.readAndStoreCv('');
  await flush();
  reads[0].resolve({ fields: '', stored: false, ocrText: '', reason: 'limit', error: 'daily_fields', message: 'used' });
  await flush();
  assert.equal(sends[0].cv.uploadId, reads[0].cv.uploadId);
  sends[0].resolve({ stored: true, ocrText: '' });
  await run;
});

test('profile: the page never writes ocr_cv, not even to clear it: removing the CV goes through the Worker (DELETE /cv)', () => {
  assert.doesNotMatch(profile, /record\.ocr_cv\s*=/);
  const save = profile.slice(profile.indexOf('async function writeProfileRecord('), profile.indexOf('async function writeProfileRecord(') + 2500);
  assert.match(save, /removeStoredCv\(await accessToken\(\)\)/);
  assert.match(save, /if \(!out\.removed\) \{\s*removingResume = false;/, 'a failed removal keeps the CV on file and retries on the next save');
});

// ---- 12 Dec 2026, round 3 ----
test('round 3: a 200 or 202 whose body cannot be read is checked by its upload id', async () => {
  const m = load();
  const cut = (status) => async (url, opts) => {
    cut.calls = (cut.calls || 0) + 1;
    if (opts.method === 'GET') return { ok: true, status: 200, json: async () => ({ ok: true, pages: [], upload_state: 'current' }) };
    return { ok: true, status, json: async () => { throw new TypeError('body cut off'); } };
  };
  for (const status of [200, 202]) {
    const r = await m.sendCvToStorage({ ...cv, uploadId: 'u1' }, { fetchImpl: cut(status), waitsMs: [0] });
    assert.deepEqual([r.stored, r.uploadState], [true, 'current'], `sendCvToStorage ${status}`);
    const f = await m.readCvForProfile({ ...cv, uploadId: 'u1' }, { fetchImpl: cut(status), waitsMs: [0] });
    assert.deepEqual([f.stored, f.uploadState], [true, 'current'], `readCvForProfile ${status}`);
  }
  const errorPage = await m.sendCvToStorage({ ...cv, uploadId: 'u1' }, { fetchImpl: async () => ({ ok: false, status: 500, json: async () => { throw new Error('html'); } }), waitsMs: [0] });
  assert.deepEqual([errorPage.stored, errorPage.reason], [false, 'server'], 'an error page is still a plain failure');
});

test('round 3: "expired" is a state of its own; removeStoredCv sends DELETE /cv with the token', async () => {
  const m = load();
  assert.ok(m.UPLOAD_ID_RETRY_MS < 24 * 60 * 60 * 1000, 'under the Worker\'s 24 hours');
  assert.equal(await m.checkCvUpload('t1', 'u1', { fetchImpl: worker(stateIs('expired')) }), 'expired');
  const ex = await m.sendCvToStorage({ ...cv, uploadId: 'u1' }, { fetchImpl: worker({ status: 409, body: { ok: false, error: 'upload_expired', upload_state: 'expired' } }) });
  assert.deepEqual([ex.stored, ex.uploadState], [false, 'expired']);
  const del = worker({ status: 200, body: { ok: true, removed: true, text_cleared: true } });
  const removed = await m.removeStoredCv('t1', { fetchImpl: del });
  assert.deepEqual([removed.removed, removed.textCleared, removed.reason], [true, true, '']);
  assert.equal(del.calls[0].url, 'https://resume.mystudentclub.com/cv');
  assert.equal(del.calls[0].opts.method, 'DELETE');
  assert.equal(del.calls[0].opts.headers.Authorization, 'Bearer t1');
  const down = await m.removeStoredCv('t1', { fetchImpl: worker({ status: 503, body: { ok: false, error: 'quota_unavailable' } }) });
  assert.deepEqual([down.removed, down.reason], [false, 'server']);
  assert.equal((await m.removeStoredCv('')).reason, 'signed-out');
});
