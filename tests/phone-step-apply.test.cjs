const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// Every Apply button that opens a company link or email and records the application goes through the phone step
// (scripts/phone-step.js) first. Easy Apply does not need it: it already asks for a 100% profile, number included.
// These run the pages' real click handlers, with the step held open until the test answers it.
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// The function a page passes to addEventListener, e.g. `modalSimpleApplyBtn.addEventListener('click', <this>)`.
function clickHandler(file, button, names) {
  const source = read(file);
  const opening = `${button}.addEventListener('click', `;
  const start = source.indexOf(opening);
  assert.ok(start > 0, `${file}: ${button} has a click handler`);
  assert.equal(source.indexOf(opening, start + 1), -1, `${file}: ${button} has one click handler`);
  const indent = source.slice(source.lastIndexOf('\n', start) + 1, start);
  const end = source.indexOf(`\n${indent}});`, start);
  return new Function(...names, `return (${source.slice(start + opening.length, end + indent.length + 2)});`);
}

function click(file, button, { recruiterPosted = false, signedIn = true, needsPhone = true, link = 'https://careers.example.com/job/1' } = {}) {
  const log = [];
  const applyButton = { id: button };
  let proceed = null;
  const env = {
    job: { id: 7, 'Application ID': link },
    applyLink: link,
    effectiveApplicationId: link,
    recruiterPosted,
    isLocked: false,
    table: 'Fresher Jobs',
    currentSession: signedIn ? { user: { id: 'student-1' } } : null,
    applyBtn: applyButton,
    modalApplyNowLockedBtn: applyButton,
    withPhone: (go) => { if (needsPhone) proceed = go; else go(); },
    holdLink: (clicked) => { if (needsPhone) clicked.preventDefault(); return needsPhone; },
    window: { open: (url) => log.push(`open ${url}`) },
    openApplyLinks: (id, url, from) => log.push(`open ${url}${from ? ` from ${from.id}` : ''}`),
    openQueuedApplyLink: () => false,
    recordApplication: async (job, from) => { log.push(`note ${job.id} on ${from?.id}`); return true; },
    markJobAsApplied: (job) => log.push(`note ${job.id}`),
    handleUnlockAndApply: (from) => { log.push(`unlock and apply on ${from.id}`); return 'under way'; },
    handleApplyClick: () => log.push('easy apply'),
    showLockedForTable: () => log.push('locked'),
    setTimeout: (run) => run(),
  };
  const event = { currentTarget: applyButton, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {} };
  clickHandler(file, button, Object.keys(env))(...Object.values(env))(event);
  event.currentTarget = null; // browsers clear it as soon as the handler returns
  return { log, event, answer: () => proceed(), asked: () => Boolean(proceed) };
}

const LINK = 'https://careers.example.com/job/1';
const MAIL = 'mailto:hr@example.com';
for (const [file, button, link, expected] of [
  ['scripts/portal3.js', 'modalExternalApplyBtn', LINK, [`open ${LINK} from modalExternalApplyBtn`, 'note 7 on modalExternalApplyBtn']],
  ['scripts/portal3.js', 'modalSimpleApplyBtn', MAIL, [`open ${MAIL}`, 'note 7 on modalSimpleApplyBtn']],
  ['scripts/portal3.js', 'modalApplyNowLockedBtn', LINK, ['unlock and apply on modalApplyNowLockedBtn']],
  ['scripts/portal-email.js', 'modalExternalApplyBtn', LINK, [`open ${LINK} from modalExternalApplyBtn`, 'note 7 on modalExternalApplyBtn']],
  ['scripts/portal-email.js', 'modalSimpleApplyBtn', MAIL, [`open ${MAIL}`, 'note 7 on modalSimpleApplyBtn']],
]) {
  test(`${file} ${button}: no number on file, so nothing opens or is noted until it is given`, () => {
    const c = click(file, button, { link });
    assert.equal(c.asked(), true);
    assert.deepEqual(c.log, []);
    c.answer();
    assert.deepEqual(c.log, expected, 'then the same application carries on');
  });

  test(`${file} ${button}: with a number on file it works as before, inside the click`, () => {
    assert.deepEqual(click(file, button, { link, needsPhone: false }).log, expected);
  });
}

test('Apply while the link is loading: the step knows when it is over, so it never opens over an assessment', () => {
  assert.equal(click('scripts/portal3.js', 'modalApplyNowLockedBtn').answer(), 'under way');
});

test('the Apply link on a job card is noted only once the step lets it open', () => {
  const held = click('scripts/portal-email.js', 'applyBtn');
  assert.equal(held.event.prevented, true);
  assert.deepEqual(held.log, []);
  const open = click('scripts/portal-email.js', 'applyBtn', { needsPhone: false });
  assert.equal(open.event.prevented, false, 'the browser opens the link itself');
  assert.deepEqual(open.log, ['note 7']);
});

for (const [file, button] of [['scripts/portal3.js', 'modalExternalApplyBtn'], ['scripts/portal3.js', 'modalSimpleApplyBtn'],
  ['scripts/portal-email.js', 'modalExternalApplyBtn'], ['scripts/portal-email.js', 'modalSimpleApplyBtn'], ['scripts/portal-email.js', 'applyBtn']]) {
  test(`${file} ${button}: Easy Apply keeps its own 100% profile check and is not asked twice`, () => {
    const c = click(file, button, { recruiterPosted: true });
    assert.equal(c.asked(), false);
    assert.equal(c.log.length, 1);
  });
}

test('each page tells the step who is signed in, after its own profile load', () => {
  for (const file of ['scripts/portal3.js', 'scripts/portal-email.js']) {
    assert.match(read(file), /profileHydrationPromise = fetchAndCacheProfileData\(\);\n\s*primePhoneStep\(\{\s*session, supabaseClient, after: profileHydrationPromise,/, file);
  }
  assert.match(read('scripts/history.js'), /primePhoneStep\(\{ session, supabaseClient \}\)/);
  assert.match(read('scripts/history.js'), /applyNowBtn\.addEventListener\('click', \(\) => withPhone\(applyFromSaved\)\)/);
});

test('the profile page asks once, but never over the wizard or a section opened from a link', () => {
  const source = read('scripts/profile.js');
  const start = source.indexOf('primePhoneStep({ session: { user: currentUser }');
  assert.ok(start > source.indexOf('WZ.init(d, currentLookingFor)'), 'after the wizard has decided whether to open');
  assert.match(source.slice(start, start + 400), /if \(!wizardOpen && !deepLinkSection\) askPhoneOnce\(\);/);
});

test('every page asks for the same copy of the step', () => {
  const versions = ['scripts/portal3.js', 'scripts/portal-email.js', 'scripts/history.js', 'scripts/profile.js'].map((file) => read(file).match(/phone-step\.js\?v=([\w.]+)/)[1]);
  assert.equal(new Set(versions).size, 1);
});

// Runs the real save of the profile page on a one-row `profiles` table. The page sends the same reading of the form
// twice: before and after the CV upload.
test('a profile save under way keeps the number the step has just saved, and never one still being typed', async () => {
  const source = read('scripts/profile.js');
  const code = ['showSavedPhone', 'persistProfileRecord', 'writeProfileRecord'].map((name) => source.match(new RegExp(`^(async )?function ${name}\\([\\s\\S]*?\\n}`, 'm'))[0]).join('\n');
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
  const supabaseClient = { from: () => ({ ...query(), update: query }) };
  const field = { value: '' };
  const window = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  new Function('window', read('scripts/profile-state.js'))(window);
  const page = new Function('supabaseClient', 'window', 'profileForm', `
    const currentUser = { id: 'student-1' }, cacheOwnProfile = () => {}, refreshHeader = () => {}, populateForm = () => {};
    let profileWriteChain = Promise.resolve(), resumeRemovedInTab = false, ocrChangedInTab = false;
    let profileSaveBaseline = { name: 'Asha Example', contact_number: '' }, profileInSave = null;
    ${code}
    return { showSavedPhone, persistProfileRecord };`)(supabaseClient, window, { elements: { contact_number: field } });

  const form = { name: 'Asha New', contact_number: '' };
  await page.persistProfileRecord(form, '');
  row.profile.contact_number = '9812345670'; // the step saves it while the CV uploads
  page.showSavedPhone('9812345670');
  assert.equal(field.value, '9812345670', 'shown on the page');
  await page.persistProfileRecord(form, '');
  assert.deepEqual(row.profile, { name: 'Asha New', contact_number: '9812345670' });

  field.value = ''; // the student clears it and saves
  await page.persistProfileRecord({ name: 'Asha New', contact_number: '' }, '');
  assert.equal(row.profile.contact_number, '', 'removing it on purpose still works');

  const next = { name: 'Asha New', contact_number: '' };
  field.value = '98123'; // typed while the save runs
  await page.persistProfileRecord(next, '');
  assert.equal(row.profile.contact_number, '', 'a number still being typed is not saved');
  row.profile.contact_number = '9812345670';
  page.showSavedPhone('9812345670');
  await page.persistProfileRecord(next, '');
  assert.equal(row.profile.contact_number, '9812345670');
  assert.equal(field.value, '98123', 'and the field being typed in is left alone');

  row.profile.contact_number = field.value = '98123'; // an old number that reaches nobody
  const last = { name: 'Asha New', contact_number: '98123' };
  await page.persistProfileRecord(last, '');
  row.profile.contact_number = '9812345670';
  page.showSavedPhone('9812345670');
  await page.persistProfileRecord(last, '');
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
      window, localStorage: storage, supabaseClient: { auth: { signOut: async () => {} } }, appliedJobIds: new Set(), updateHeaderAuth() {}, state: {},
      document: { querySelectorAll: () => [], getElementById: () => null }, userEnrollmentsCache: null, enrollmentStatusCache: null, currentSession: null,
    };
    new Function(...Object.keys(env), source.slice(start, source.indexOf('\n};', start) + 3))(...Object.values(env));
    await window.handleLogout();
    assert.equal(window.location.href, '/', file);
    assert.deepEqual(Object.keys(kept), ['theme'], file);
  }
});
