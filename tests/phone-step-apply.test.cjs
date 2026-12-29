const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// Every Apply button on the phone site goes through the phone step (scripts/phone-step.js) before anything opens, is
// written by AI or is noted as applied. These run the pages' real click handlers, with the step held open until the
// test answers it.
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// The function the page passes to addEventListener right after `opening`.
function clickHandler(file, opening, names) {
  const source = read(file);
  const start = source.indexOf(opening);
  assert.ok(start > 0, `${file}: ${opening} has a click handler`);
  assert.equal(source.indexOf(opening, start + 1), -1, `${file}: ${opening} has one click handler`);
  const from = start + opening.length;
  const line = source.slice(source.lastIndexOf('\n', from) + 1, from);
  const indent = line.match(/^\s*/)[0];
  const end = source.indexOf(`\n${indent}});`, from);
  return new Function(...names, `return (${source.slice(from, end + indent.length + 2)});`);
}

const PORTAL = (id) => `.getElementById("${id}")\n        ?.addEventListener("click", `;
const LISTED = (name) => `${name}.addEventListener('click', `;
const LINK = 'https://careers.example.com/job/1';
const MAIL = 'mailto:hr@example.com';

async function click(file, opening, { needsPhone = true, link = LINK, recorded = true } = {}) {
  const log = [];
  const button = { id: 'btn' };
  const shown = {}; // what the page looks like by the time the number is given
  let proceed = null;
  const env = {
    job: { id: 7, 'Application ID': link },
    unlockedJob: { id: 7, 'Application ID': link },
    applyLink: link,
    effectiveApplicationId: link,
    currentTable: 'Fresher Jobs',
    jdApplyNowLockedBtn: button,
    document: { getElementById: (id) => shown[id] ?? null },
    withPhone: (go) => { if (needsPhone) proceed = go; else return go(); },
    holdLink: (clicked) => { if (needsPhone) clicked.preventDefault(); return needsPhone; },
    window: { open: (url) => log.push(`open ${url}`) },
    openMailtoLink: (url) => log.push(`open ${url}`),
    openApplyLinks: (id, url, from) => log.push(`open ${url} from ${from?.id}`),
    openQueuedApplyLink: () => false,
    recordApplication: async (job, from) => { log.push(`note ${job.id} on ${from?.id}`); return recorded; },
    markJobAsApplied: (job) => log.push(`note ${job.id}`),
    handleUnlockAndApply: async (from) => { log.push(`unlock and apply on ${from.id}`); },
    handleAiApplyClick: async (job, from) => { log.push(`AI apply ${job.id} on ${from?.id}`); },
    setTimeout: (run) => run(),
  };
  const event = { currentTarget: button, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {} };
  clickHandler(file, opening, Object.keys(env))(...Object.values(env))(event);
  event.currentTarget = null; // browsers clear it as soon as the handler returns
  const settle = () => new Promise((done) => setImmediate(done));
  await settle();
  return { log, event, shown, asked: Boolean(proceed), proceed, answer: async () => { proceed(); await settle(); } };
}

const APPLY_BUTTONS = [
  ['scripts/portal3.js link', 'scripts/portal3.js', PORTAL('jdExternalApplyBtn'), LINK, ['note 7 on btn', `open ${LINK} from btn`]],
  ['scripts/portal3.js email', 'scripts/portal3.js', PORTAL('jdSimpleApplyBtn'), MAIL, ['note 7 on btn', `open ${MAIL}`]],
  ['scripts/portal3.js AI Apply', 'scripts/portal3.js', PORTAL('jdAiApplyBtn'), MAIL, ['AI apply 7 on btn']],
  ['scripts/portal3.js link still loading', 'scripts/portal3.js', 'jdApplyNowLockedBtn.addEventListener("click", ', LINK, ['unlock and apply on btn']],
  ['scripts/portal-email.js link', 'scripts/portal-email.js', LISTED('modalExternalApplyBtn'), LINK, ['note 7 on btn', `open ${LINK} from btn`]],
  ['scripts/portal-email.js email', 'scripts/portal-email.js', LISTED('modalSimpleApplyBtn'), MAIL, ['note 7 on btn', `open ${MAIL}`]],
  ['scripts/portal-email.js AI Apply', 'scripts/portal-email.js', LISTED('modalAiApplyBtn'), MAIL, ['AI apply 7 on btn']],
];
for (const [name, file, opening, link, expected] of APPLY_BUTTONS) {
  test(`${name}: no number on file, so nothing opens or is noted until it is given`, async () => {
    const c = await click(file, opening, { link });
    assert.equal(c.asked, true);
    assert.deepEqual(c.log, []);
    await c.answer();
    assert.deepEqual(c.log, expected, 'then the same application carries on');
  });

  test(`${name}: with a number on file it works as before`, async () => {
    assert.deepEqual((await click(file, opening, { link, needsPhone: false })).log, expected);
  });
}

test('the step knows when each application is over, so it never opens over an assessment', async () => {
  for (const [name, file, opening, link] of APPLY_BUTTONS) {
    const { proceed } = await click(file, opening, { link });
    assert.equal(typeof proceed()?.then, 'function', name);
  }
});

test('the link arrived while they typed: the Apply button they now see is pressed, as if they had tapped it', async () => {
  for (const id of ['jdExternalApplyBtn', 'jdSimpleApplyBtn']) {
    const c = await click('scripts/portal3.js', 'jdApplyNowLockedBtn.addEventListener("click", ');
    c.shown[id] = { click: () => { c.log.push(`press ${id}`); } };
    await c.answer();
    assert.deepEqual(c.log, [`press ${id}`]);
  }
});

test('the Apply link on a job card is noted only once the step lets it open', async () => {
  const held = await click('scripts/portal-email.js', LISTED('applyBtn'));
  assert.equal(held.event.prevented, true);
  assert.deepEqual(held.log, []);
  const open = await click('scripts/portal-email.js', LISTED('applyBtn'), { needsPhone: false });
  assert.equal(open.event.prevented, false, 'the browser opens the link itself');
  assert.deepEqual(open.log, ['note 7']);
});

test('an unfinished mandatory assessment still opens nothing after the number is given', async () => {
  for (const [file, opening, link] of [['scripts/portal3.js', PORTAL('jdExternalApplyBtn'), LINK], ['scripts/portal3.js', PORTAL('jdSimpleApplyBtn'), MAIL],
    ['scripts/portal-email.js', LISTED('modalExternalApplyBtn'), LINK], ['scripts/portal-email.js', LISTED('modalSimpleApplyBtn'), MAIL]]) {
    const c = await click(file, opening, { link, recorded: false });
    await c.answer();
    assert.deepEqual(c.log, ['note 7 on btn'], opening);
  }
});

test('each page tells the step who is signed in', () => {
  for (const file of ['scripts/portal3.js', 'scripts/portal-email.js']) {
    assert.match(read(file), /currentSession = session;\n\s*primePhoneStep\(\{ session, supabaseClient \}\);/, file);
  }
});

test('the profile page asks once, and leaves the profile alone while the wizard is open', () => {
  const source = read('scripts/profile.js');
  const start = source.indexOf('if (!document.getElementById("profile-wizard")?.classList.contains("wz-visible")) {');
  assert.ok(start > source.indexOf('window.WZ.init(d, currentLookingFor'), 'after the wizard has decided whether to open');
  assert.match(source.slice(start, start + 320), /primePhoneStep\(\{ session: \{ user: currentUser \}, supabaseClient, onSaved: showSavedPhone \}\);\n\s*askPhoneOnce\(\);\n\s*\}/);
  assert.equal(source.split('primePhoneStep(').length, 2, 'the wizard\'s save writes the whole profile back, so nothing is saved behind it');
});

test('every page asks for the same copy of the step', () => {
  const versions = ['scripts/portal3.js', 'scripts/portal-email.js', 'scripts/profile.js'].map((file) => read(file).match(/phone-step\.js\?v=([\w.]+)/)[1]);
  assert.equal(new Set(versions).size, 1);
});

// Runs the profile page's real Save on a one-row `profiles` table. Save reads the form, then uploads the CV, then writes.
test('a profile save under way keeps the number the step has just saved, and never one still being typed', async () => {
  const source = read('scripts/profile.js');
  const code = ['mergeProfileForSave', 'sameProfileValue', 'showSavedPhone', 'handleSave'].map((name) => source.match(new RegExp(`^(async )?function ${name}\\([\\s\\S]*?\\n}`, 'm'))[0]).join('\n');
  const row = { profile: { name: 'Asha Example', contact_number: '' }, updated_at: 't0' };
  const query = (record) => {
    const api = {
      select: () => api,
      eq: () => api,
      maybeSingle: async () => ({ data: structuredClone(row), error: null }),
      then: (done) => { Object.assign(row, structuredClone(record)); done({ data: [{}], error: null }); },
    };
    return api;
  };
  const form = { name: { value: 'Asha New' }, contact_number: { value: '' } };
  const part = { textContent: 'Save', style: {} };
  const env = {
    supabaseClient: { from: () => ({ ...query(), update: query }) },
    profileForm: { elements: form },
    FormData: class { entries() { return Object.entries(form).map(([name, field]) => [name, field.value]); } },
    document: { getElementById: () => null },
    localStorage: { getItem: (key) => (key === 'userCVFileName' ? 'cv.pdf' : null), setItem() {} },
    window: { location: { search: '' } },
    saveBtn: { querySelector: () => part },
    whileUploading: { run: null },
    failed: [],
  };
  const page = new Function(...Object.keys(env), `
    const currentUser = { id: 'student-1' }, ocrChangedInTab = false;
    const refreshHeader = () => {}, populateForm = () => {}, setCloudSyncFlag = () => {}, clearCloudSyncFlag = () => {};
    const showToast = (text, kind) => { if (kind !== 'success') failed.push(text); };
    const currentCvCopy = () => ({ stored: false }), storeCvNow = async () => { whileUploading.run?.(); return false; };
    let resumeRemovedInTab = false, lastUpdatedISO = null, profileInSave = null, profileSaveBaseline = { name: 'Asha Example', contact_number: '' };
    ${code}
    return { showSavedPhone, save: () => handleSave({ preventDefault() {} }) };`)(...Object.values(env));

  env.whileUploading.run = () => { row.profile.contact_number = '9812345670'; page.showSavedPhone('9812345670'); };
  await page.save();
  assert.deepEqual(env.failed, []);
  assert.equal(form.contact_number.value, '9812345670', 'shown on the page');
  assert.equal(row.profile.name, 'Asha New');
  assert.equal(row.profile.contact_number, '9812345670');

  env.whileUploading.run = null;
  form.contact_number.value = ''; // the student clears it and saves
  await page.save();
  assert.equal(row.profile.contact_number, '', 'removing it on purpose still works');

  env.whileUploading.run = () => { form.contact_number.value = '98123'; };
  await page.save();
  assert.equal(row.profile.contact_number, '', 'a number still being typed is not saved');
  form.contact_number.value = '';
  env.whileUploading.run = () => { form.contact_number.value = '98123'; row.profile.contact_number = '9812345670'; page.showSavedPhone('9812345670'); };
  await page.save();
  assert.equal(row.profile.contact_number, '9812345670');
  assert.equal(form.contact_number.value, '98123', 'and the field being typed in is left alone');

  env.whileUploading.run = null; // an old number that reaches nobody
  await page.save();
  assert.equal(row.profile.contact_number, '98123');
  env.whileUploading.run = () => { row.profile.contact_number = '9812345670'; page.showSavedPhone('9812345670'); };
  await page.save();
  assert.equal(row.profile.contact_number, '9812345670', 'the save does not put the old one back');
});

test('signing out forgets the number kept in this browser', async () => {
  const browser = () => {
    const kept = { msc_phone_on_file: '{}', msc_phone_pending: '{}', theme: 'dark' };
    return { kept, storage: { get length() { return Object.keys(kept).length; }, key: (at) => Object.keys(kept)[at], getItem: (key) => kept[key] ?? null, removeItem: (key) => { delete kept[key]; } } };
  };
  const shared = browser();
  let authChanged;
  const supabase = { createClient: () => ({ auth: { onAuthStateChange: (run) => { authChanged = run; } } }) };
  new Function('window', 'localStorage', 'sessionStorage', 'document', read('scripts/supabase-init.js'))({ supabase }, shared.storage, {}, {});
  authChanged('SIGNED_OUT', null);
  assert.deepEqual(Object.keys(shared.kept), ['theme'], 'scripts/supabase-init.js');

  // Pages without that script clear the browser in their own log-out.
  for (const file of ['reviews.html', 'access-check.html']) {
    const list = read(file).match(/auth\.signOut\(\);([\s\S]*?)const keysToRemove/)[1];
    const { kept, storage } = browser();
    new Function('localStorage', list)(storage);
    assert.deepEqual(Object.keys(kept), ['theme'], file);
  }
  for (const file of ['scripts/portal3.js', 'scripts/portal-email.js']) {
    const source = read(file);
    const start = source.indexOf('window.handleLogout = async () => {');
    const { kept, storage } = browser();
    const window = { location: {} };
    const env = {
      window, localStorage: storage, sessionStorage: storage, supabaseClient: { auth: { signOut: async () => {} } }, appliedJobIds: new Set(), updateHeaderAuth() {}, state: {},
      document: { querySelectorAll: () => [], getElementById: () => null }, currentSession: null,
    };
    new Function(...Object.keys(env), source.slice(start, source.indexOf('\n};', start) + 3))(...Object.values(env));
    await window.handleLogout();
    assert.ok(window.location.href, file);
    assert.deepEqual(Object.keys(kept), ['theme'], file);
  }
});
