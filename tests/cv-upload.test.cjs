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

test('profile.js sends the CV right after it is picked and checked, with the pages kept in memory', () => {
  const upload = profile.slice(profile.indexOf('images = await convertPdfToImages(pdf);'), profile.indexOf('localStorage.setItem(config.storageKeyText, textContent);'));
  assert.ok(upload.indexOf('extractProfileData(') < upload.indexOf('rememberCv(images, base64Pdf, textContent);'), 'only a CV that passed the check is sent');
  assert.match(upload, /rememberCv\(images, base64Pdf, textContent\);\s*showLoading\(true, 'Uploading your resume\.\.\.'\);\s*await storeCvNow\(\);/);
  assert.doesNotMatch(upload, /Resume is too large\. Please reupload/, 'a full localStorage no longer stops the upload');
});

test('Save no longer needs the localStorage copy or the consent box to send the CV, and does not send it twice', () => {
  const save = profile.slice(profile.indexOf('async function handleSave('), profile.indexOf('let currentlySynced = isCloudSynced();'));
  assert.doesNotMatch(save, /consentCheckbox\.checked && localStorage\.getItem\('userCVImages'\)/);
  assert.doesNotMatch(save, /storer\.bhansalimanan55/);
  assert.match(save, /const cvCopy = currentCvCopy\(\);[\s\S]*syncSuccess = await storeCvNow\(\);/);
  const store = profile.slice(profile.indexOf('function storeCvNow()'), profile.indexOf('function renderCvNotice('));
  assert.match(store, /if \(cv\.stored\) return Promise\.resolve\(true\);/);
  assert.match(store, /if \(cvSending\) return cvSending;/);
});

test('the wizard uses the same upload, and only profile.js talks to storer through cv-upload.js', () => {
  const wizard = profile.slice(profile.indexOf('function fireStorerAndProfill()'), profile.indexOf('// ── Profill:'));
  assert.match(wizard, /storeCvNow\(\)/);
  assert.doesNotMatch(wizard, /fetch\('https:\/\/storer/);
  assert.match(profile, /import \{ sendCvToStorage, cvUploadFailureMessage \} from '\.\/cv-upload\.js\?v=\d+_\d+';/);
});

test('the banner offers a way out: upload the copy this tab has, or choose the file again', () => {
  const notice = profile.slice(profile.indexOf('function renderCvNotice('));
  assert.match(notice, /'Upload it now' : 'Choose your resume'/);
  assert.match(notice, /document\.getElementById\('resume'\)\?\.click\(\)/);
  assert.match(profile, /window\.addEventListener\('beforeunload'[\s\S]{0,80}if \(!cvSending\) return;/);
});

test('removing the CV forgets the copy in memory, so it is never uploaded afterwards', () => {
  const hide = profile.slice(profile.indexOf('function hideFileDisplay('), profile.indexOf('// =================== RESUME VIEWER'));
  assert.match(hide, /cvInMemory = null;/);
  assert.match(profile, /if \(cvInMemory !== cv\) return false;/);
});

test('profile.html loads the new profile.js (cache bump), so returning students get the fix', () => {
  const html = fs.readFileSync(path.join(root, 'profile.html'), 'utf8');
  assert.match(html, /scripts\/profile\.js\?v=20261207_1/);
});
