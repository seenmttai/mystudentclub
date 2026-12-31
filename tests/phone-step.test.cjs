const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

// Padam, 29 Dec 2026: "how can the contact number be not in portal fix it". One in three people applying had no mobile
// number on their profile. Apply now asks once (scripts/phone-step.js), saves it to the profile and carries on.
// Every name and number here is made up.
const source = fs.readFileSync(path.resolve(__dirname, '..', 'scripts', 'phone-step.js'), 'utf8').replace(/^export /gm, '');

const USER = { id: 'student-1', email: 'asha@example.com', user_metadata: { full_name: 'Asha Example' } };
const PHONE = '9812345670';
const SAVED = '+919812345670'; // the same number as the step saves it

// A `profiles` table with one row, answering the way Supabase does. An update lands only on the row it names, and
// every write changes updated_at (the on_profile_update trigger).
function fakeSupabase({ row = null, signedIn = true } = {}) {
  let clock = 0;
  const db = {
    row: row && { uuid: USER.id, updated_at: 't0', mobile_number: null, whatsapp: null, ...row },
    signedIn,
    writes: [],
    down: false,        // every request fails
    failWrites: 0,      // the next n writes fail
    hang: false,        // requests never answer
    beforeWrite: null,  // runs once, just before a write: someone else saving at the same moment
  };
  const run = async (query) => {
    if (db.hang) return new Promise(() => {});
    if (db.down) return { data: null, error: { message: 'Failed to fetch' } };
    if (query.op === 'select') {
      if (!db.row || !db.signedIn) return { data: null, error: null };
      if (query.columns === 'profile, updated_at') return { data: structuredClone({ profile: db.row.profile, updated_at: db.row.updated_at }), error: null };
      assert.equal(query.columns, 'contact_number:profile->>contact_number, mobile_number, whatsapp');
      return { data: { contact_number: db.row.profile?.contact_number ?? null, mobile_number: db.row.mobile_number, whatsapp: db.row.whatsapp }, error: null };
    }
    const race = db.beforeWrite;
    db.beforeWrite = null;
    race?.();
    if (db.failWrites > 0) { db.failWrites -= 1; return { data: null, error: { message: 'Failed to fetch' } }; }
    if (query.op === 'insert') {
      if (db.row) return { data: null, error: { code: '23505', message: 'duplicate key' } };
      db.row = { mobile_number: null, whatsapp: null, ...structuredClone(query.record) };
    } else {
      assert.equal(query.where.uuid, USER.id, 'only ever writes the signed-in person\'s own row');
      if (!db.row || query.where.updated_at !== db.row.updated_at) return { data: [], error: null };
      Object.assign(db.row, structuredClone(query.record));
    }
    clock += 1;
    db.row.updated_at = `t${clock}`;
    db.writes.push(structuredClone(query.record));
    return { data: [{ uuid: USER.id }], error: null };
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: db.signedIn ? { user: USER } : null } }) },
    from(table) {
      assert.equal(table, 'profiles');
      const query = { op: 'select', where: {} };
      const api = {
        select: (columns) => { query.columns ??= columns; return api; },
        update: (record) => { query.op = 'update'; query.record = record; return api; },
        insert: (record) => { query.op = 'insert'; query.record = record; return api; },
        eq: (column, value) => { query.where[column] = value ?? 'null'; return api; }, // in the database nothing equals null
        filter: (column, operator, value) => { query.where[column] = operator === 'is' || value !== null ? value : 'null'; return api; },
        maybeSingle: () => run(query),
        then: (resolve, reject) => run(query).then(resolve, reject),
      };
      return api;
    },
  };
  return { db, client };
}

// One page load. Pass an earlier `window` to load the next page in the same browser.
function openPage(t, { db, client }, { user = USER, window = new JSDOM('<!doctype html><body><button id="apply">Apply Now</button></body>', { url: 'https://www.mystudentclub.com/', pretendToBeVisual: true }).window } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const { document, localStorage } = window;
  document.querySelectorAll('.msc-phone-step').forEach((el) => el.remove());
  document.elementFromPoint = () => page.inTheMiddle; // jsdom has no layout
  const api = new Function('window', 'document', 'localStorage', 'console',
    `${source}\nreturn { normalizeMobile, primePhoneStep, needsPhone, withPhone, holdLink, askPhoneOnce };`)(window, document, localStorage, { warn() {} });
  const page = {
    ...api, db, window, document, localStorage, sent: 0, shown: [], inTheMiddle: document.body,
    prime: (extra) => api.primePhoneStep({ session: user && { user }, supabaseClient: client, onSaved: (phone) => page.shown.push(phone), ...extra }),
    apply: () => api.withPhone(() => { page.sent += 1; }),
    step: () => document.querySelector('.msc-phone-step:not([data-gone])'),
    settle: async (ms = 0) => { for (let i = 0; i < 4; i += 1) await new Promise((done) => setImmediate(done)); if (ms) { t.mock.timers.tick(ms); await page.settle(); } },
    type: (value) => { const input = page.step().querySelector('input'); input.value = value; input.dispatchEvent(new window.Event('input', { bubbles: true })); },
    press: (label) => [...page.step().querySelectorAll('button')].find((b) => b.textContent === label).click(),
    error: () => page.step().querySelector('[role="alert"]').textContent,
    note: (key) => JSON.parse(localStorage.getItem(key) || 'null'),
  };
  return page;
}
const nextPage = (t, page, table, options) => { t.mock.timers.reset(); return openPage(t, table, { window: page.window, ...options }); };

const noPhone = () => fakeSupabase({ row: { profile: { name: 'Asha Example', email: 'asha@example.com', looking_for: 'CA Freshers' } } });

test('a mobile number is read the way people type it, and saved with its country code', (t) => {
  const { normalizeMobile } = openPage(t, noPhone());
  for (const typed of ['9812345670', '98123 45670', '98123-45670', ' 9812345670 ', '09812345670', '919812345670', '+919812345670', '+91 98123 45670',
    '+91-98123-45670', '(+91) 98123 45670', '+91 098123 45670', '0091 98123 45670', '091 98123 45670', '+91 (0) 98123 45670', '\u202a+91 98123 45670\u202c', '९८१२३४५६७०']) {
    assert.equal(normalizeMobile(typed), SAVED, JSON.stringify(typed));
  }
  assert.equal(normalizeMobile('9198123456'), '+919198123456', 'a 10-digit number that happens to start with 91');
  assert.equal(normalizeMobile('6000123456'), '+916000123456');
});

test('a number outside India needs its country code', (t) => {
  const { normalizeMobile } = openPage(t, noPhone());
  assert.equal(normalizeMobile('+971 50 123 4567'), '+971501234567');
  assert.equal(normalizeMobile('00971501234567'), '+971501234567');
  assert.equal(normalizeMobile('+1 (415) 555-2671'), '+14155552671');
  assert.equal(normalizeMobile('+44 (0)7911 123456'), '+447911123456', 'the (0) is only dialled inside the country');
  assert.equal(normalizeMobile('971501234567'), '');
  // These have 10 digits with their country code, like an Indian mobile number.
  for (const typed of ['+65 9123 4567', '+64 21 123 456', '+673 712 3456', '+679 701 2345', '+95 9 512 3456', '+960 771 2345', '+961 3 123 456']) {
    const digits = typed.replace(/\D/g, '');
    assert.equal(normalizeMobile(typed), `+${digits}`, typed);
    assert.equal(normalizeMobile(`00${digits}`), `+${digits}`, `00${digits}`);
  }
});

test('a + with 10 digits is asked again, not guessed: it could be a stranger\'s number', (t) => {
  const { normalizeMobile } = openPage(t, noPhone());
  // An Emirates and an Australian number with digits missing, and an Indian one without its 91.
  for (const typed of ['+971 50 123 45', '+61 412 345 67', '+9812345670', '+0 98123 45670']) {
    assert.equal(normalizeMobile(typed), '', typed);
    assert.equal(normalizeMobile(typed.replace('+', '00')), '', typed.replace('+', '00'));
  }
});

test('a neat number is still someone\'s number: refusing it would stop them applying', (t) => {
  const { normalizeMobile } = openPage(t, noPhone());
  for (const typed of ['9888888888', '9999999990', '9999988888', '9000000001', '8888888889', '9123456789', '9876543211']) {
    assert.equal(normalizeMobile(typed), `+91${typed}`, typed);
  }
  assert.equal(normalizeMobile('+971 55 555 5555'), '+971555555555');
});

test('what is not a reachable number is refused', (t) => {
  const { normalizeMobile } = openPage(t, noPhone());
  for (const typed of ['', '   ', null, undefined, '12345', '981234567', '98123456701', '5812345670', '1234567890', '022 2345 6789', '9999999999', '7777777777', '9000000000', '8000000000', '9876543210',
    '+91 9876543210', '+91 12345 67890', 'asha@example.com', '98123 45670 ext 2', '+91 98123456', '+91 981234567', '0091 98123456', '9812345670 / 9812345671', '9812345670, 9812345671', '+', '+123', '+1234567890123456', '00000000000']) {
    assert.equal(normalizeMobile(typed), '', JSON.stringify(typed));
  }
});

test('signed out: Apply carries on at once and nothing is looked up', async (t) => {
  const table = noPhone();
  table.db.down = true;
  const page = openPage(t, table, { user: null });
  page.prime();
  assert.equal(page.needsPhone(), false);
  page.apply();
  assert.equal(page.sent, 1);
  assert.equal(page.step(), null);
});

test('a page that has not read the session yet never blocks Apply', (t) => {
  const page = openPage(t, noPhone());
  page.apply();
  assert.equal(page.sent, 1);
});

test('someone whose number is on the profile is never asked, and Apply never waits', async (t) => {
  const table = fakeSupabase({ row: { profile: { contact_number: '+91 98123 45670' } } });
  const page = openPage(t, table);
  page.prime();
  await page.settle();
  page.apply();
  assert.equal(page.sent, 1, 'inside the same click');
  await page.askPhoneOnce();
  assert.equal(page.step(), null);
  assert.equal(table.db.writes.length, 0);

  // The next page knows it at once, before its own check has answered.
  table.db.hang = true;
  const next = nextPage(t, page, table);
  next.prime();
  next.apply();
  assert.equal(next.sent, 1);
});

// The number can also sit in one of two columns of the profile row.
for (const column of ['mobile_number', 'whatsapp']) {
  test(`a number in the ${column} column counts as on file: never asked, nothing rewritten`, async (t) => {
    const table = fakeSupabase({ row: { profile: {}, [column]: '+91 98123 45670' } });
    const page = openPage(t, table);
    page.prime();
    await page.askPhoneOnce();
    page.apply();
    await page.settle();
    assert.equal(page.sent, 1);
    assert.equal(page.step(), null);
    assert.equal(table.db.writes.length, 0);
  });
}

// Sign-up keeps a number only on the login record: it is filled in to confirm, never put on the profile unseen.
const signedUpWith = (phone) => ({ user: { ...USER, user_metadata: { ...USER.user_metadata, phone } } });

for (const [who, row] of [
  ['with a profile', { profile: { looking_for: 'CA Freshers' } }],
  ['with no profile yet', null],
  ['who took their number off the profile', { profile: { contact_number: '' } }],
]) {
  test(`a number typed at sign-up is filled in and one tap confirms it: someone ${who}`, async (t) => {
    const table = fakeSupabase({ row });
    const page = openPage(t, table, signedUpWith('+91 98123 45670'));
    page.prime();
    await page.settle();
    page.apply();
    assert.equal(page.step().querySelector('input').value, SAVED);
    assert.match(page.step().querySelector('h3').textContent, /^Confirm /);
    page.step().click();
    await page.settle(300);
    assert.equal(page.step(), null, 'nothing typed, so a tap outside closes it');
    assert.equal(page.sent, 0);
    assert.equal(table.db.writes.length, 0, 'nothing saved that they did not confirm');

    page.apply();
    page.press('Save and apply');
    assert.equal(page.sent, 1);
    await page.settle();
    assert.equal(table.db.row.profile.contact_number, SAVED);
    assert.equal(table.db.row.profile.looking_for, row?.profile?.looking_for);
  });
}

test('the number filled in from sign-up can be corrected first', async (t) => {
  const table = noPhone();
  const page = openPage(t, table, signedUpWith(PHONE));
  page.prime();
  await page.askPhoneOnce();
  assert.equal(page.step().querySelector('input').value, SAVED);
  page.type('981234567');
  page.step().click();
  assert.equal(page.step().querySelector('input').value, '981234567', 'a stray tap outside keeps the correction');
  page.type('9812345679');
  page.press('Save number');
  await page.settle();
  assert.equal(table.db.row.profile.contact_number, '+919812345679');
  assert.deepEqual(page.shown, ['+919812345679']);
});

test('no number: Apply asks, saves it to the profile and sends the application in the same click', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  page.localStorage.setItem('userProfileData', JSON.stringify({ name: 'Asha Example', key_skills: 'GST' }));
  page.prime();
  await page.settle();
  assert.equal(page.needsPhone(), true);

  page.apply();
  const step = page.step();
  assert.ok(step, 'asked straight away');
  assert.equal(page.sent, 0, 'nothing is sent before the number');
  assert.equal(step.querySelector('[role="dialog"]').getAttribute('aria-modal'), 'true');
  assert.equal(page.document.activeElement, step.querySelector('input'), 'ready to type');

  page.type('+91 98123-45670');
  page.press('Save and apply');
  assert.equal(page.sent, 1, 'sent inside the click, so the browser lets the link open');
  await page.settle(300);
  assert.equal(page.step(), null);
  assert.deepEqual(table.db.row.profile, { name: 'Asha Example', email: 'asha@example.com', looking_for: 'CA Freshers', contact_number: SAVED }, 'added to the profile, nothing else changed');
  assert.deepEqual(Object.keys(table.db.writes[0]).sort(), ['profile', 'updated_at']);
  assert.deepEqual(page.shown, [SAVED]);
  assert.deepEqual(JSON.parse(page.localStorage.getItem('userProfileData')), { name: 'Asha Example', key_skills: 'GST', contact_number: SAVED });

  page.apply();
  assert.equal(page.sent, 2);
  assert.equal(page.step(), null, 'never asked again');
  assert.equal(table.db.writes.length, 1);
});

test('a bad number says so and nothing goes out; the corrected one does', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  page.prime();
  await page.settle();
  page.apply();
  page.press('Save and apply');
  assert.match(page.error(), /Enter your mobile number/);
  page.type('12345');
  assert.equal(page.error(), '', 'the message clears while typing');
  page.press('Save and apply');
  assert.match(page.error(), /valid 10-digit mobile number/);
  assert.equal(page.step().querySelector('input').getAttribute('aria-invalid'), 'true');
  assert.equal(page.step().querySelector('input').value, '12345', 'what was typed stays');
  // A + without 91 gets told about the country code; with +91 the number itself is wrong (short, a landline, a bad digit).
  for (const [typed, message] of [['+98123 45670', /For India, that is \+91/], ['(+971) 50 123 45', /For India, that is \+91/], ['0098123 45670', /For India, that is \+91/],
    ['+91 98123 456', /valid 10-digit mobile/], ['+91 22 2345 6789', /valid 10-digit mobile/], ['(+91) 58123 45670', /valid 10-digit mobile/], ['0091 22 2345 6789', /valid 10-digit mobile/]]) {
    page.type(typed);
    page.press('Save and apply');
    assert.match(page.error(), message, typed);
  }
  await page.settle();
  assert.equal(page.sent, 0);
  assert.equal(table.db.writes.length, 0);

  page.type(PHONE);
  page.press('Save and apply');
  await page.settle();
  assert.equal(page.sent, 1);
  assert.equal(table.db.row.profile.contact_number, SAVED);
});

test('closing the step sends nothing, and Apply asks again', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  let pageSawEscape = 0;
  page.document.addEventListener('keydown', () => { pageSawEscape += 1; });
  page.prime();
  await page.settle();
  const ways = {
    'Cancel': () => page.press('Cancel'),
    Escape: () => page.document.body.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    'a tap outside': () => page.step().click(),
  };
  for (const [name, close] of Object.entries(ways)) {
    page.document.getElementById('apply').focus();
    page.apply();
    assert.ok(page.step(), name);
    close();
    await page.settle(300);
    assert.equal(page.step(), null, name);
    assert.equal(page.document.activeElement.id, 'apply', `${name}: back on the button`);
  }
  assert.equal(pageSawEscape, 0, 'Escape does not also close the job behind the step');
  assert.equal(page.sent, 0);
  assert.equal(table.db.writes.length, 0);

  page.apply();
  page.type('98123');
  page.step().click();
  assert.ok(page.step().isConnected && page.document.activeElement.value === '98123', 'a stray tap outside keeps a half-typed number');
});

test('two quick taps ask once and send once', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  page.prime();
  await page.settle();
  page.apply();
  page.apply();
  assert.equal(page.document.querySelectorAll('.msc-phone-step').length, 1);
  page.type(PHONE);
  const submit = page.step().querySelector('[type="submit"]');
  submit.click();
  submit.click(); // while the step fades out
  await page.settle();
  assert.equal(page.sent, 1);
  assert.equal(table.db.writes.length, 1);
});

test('a useless number typed at sign-up is not filled in', async (t) => {
  const page = openPage(t, noPhone(), signedUpWith('9999999999'));
  page.prime();
  await page.settle();
  page.apply();
  assert.equal(page.step().querySelector('input').value, '');
  assert.match(page.step().querySelector('h3').textContent, /^Add /);
});

test('a number added elsewhere since the page opened is noticed before asking', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  page.prime();
  await page.settle();
  table.db.row.profile.contact_number = PHONE; // in the app, and then they come back to this page
  page.document.dispatchEvent(new page.window.Event('visibilitychange'));
  await page.settle();
  page.apply();
  assert.equal(page.step(), null);
  assert.equal(page.sent, 1);
});

test('a check that fails or is slow never holds the application back', async (t) => {
  const table = noPhone();
  table.db.down = true;
  const page = openPage(t, table);
  page.prime();
  await page.settle();
  page.apply();
  assert.equal(page.sent, 1, 'inside the same click');
  await page.settle();
  assert.equal(page.step(), null);

  // Not answered yet: the application goes, and the step follows once it is over and we know there is no number.
  const slow = noPhone();
  const second = nextPage(t, page, slow);
  second.prime();
  let assessmentOver;
  second.withPhone(() => { second.sent += 1; return new Promise((done) => { assessmentOver = done; }); });
  assert.equal(second.sent, 1, 'inside the same click');
  await second.settle();
  assert.equal(second.step(), null, 'not over an assessment that is still open');
  assessmentOver();
  await second.settle();
  second.type(PHONE);
  second.press('Save number');
  await second.settle();
  assert.equal(slow.db.row.profile.contact_number, SAVED);
  assert.equal(second.sent, 1, 'the application is not sent again');
});

// A job card's Apply is a plain link, which the browser opens by itself when nothing cancels the click.
function applyLink(page) {
  const link = page.document.createElement('a');
  link.href = 'https://careers.example.com/job/1';
  page.document.body.append(link);
  const seen = { opened: 0, noted: 0 };
  link.addEventListener('click', (event) => { if (!page.holdLink(event)) seen.noted += 1; });
  page.document.addEventListener('click', (event) => { if (event.target === link && !event.defaultPrevented) { seen.opened += 1; event.preventDefault(); } });
  return { link, seen };
}

test('a plain link opens by itself when the number is on file, and signed out', async (t) => {
  const page = openPage(t, fakeSupabase({ row: { profile: { contact_number: PHONE } } }));
  const { link, seen } = applyLink(page);
  link.click();
  assert.deepEqual(seen, { opened: 1, noted: 1 }, 'session not read yet, or signed out');
  page.prime();
  await page.settle();
  link.click();
  assert.deepEqual(seen, { opened: 2, noted: 2 });
});

test('a plain link waits for the number, then opens once as the page wrote it', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  const { link, seen } = applyLink(page);
  page.prime();
  await page.settle();
  link.click();
  page.press('Cancel');
  assert.deepEqual(seen, { opened: 0, noted: 0 }, 'cancelled: nothing opens or is noted');
  link.click();
  link.click();
  page.type(PHONE);
  page.press('Save and apply');
  assert.deepEqual(seen, { opened: 1, noted: 1 }, 'inside the click on "Save and apply"');
  await page.settle();
  assert.equal(table.db.row.profile.contact_number, SAVED);
  link.click();
  assert.deepEqual(seen, { opened: 2, noted: 2 });
});

test('a plain link opens by itself while we do not know yet, and the step follows', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  const { link, seen } = applyLink(page);
  table.db.down = true;
  page.prime();
  await page.settle();
  link.click();
  assert.deepEqual(seen, { opened: 1, noted: 1 });
  await page.settle();
  assert.equal(page.step(), null);

  table.db.down = false; // the connection is back
  link.click();
  assert.deepEqual(seen, { opened: 2, noted: 2 });
  await page.settle();
  page.type(PHONE);
  page.press('Save number');
  await page.settle();
  assert.equal(table.db.row.profile.contact_number, SAVED);
  assert.deepEqual(seen, { opened: 2, noted: 2 }, 'the link is not opened again');
});

test('an expired login is not taken for "no number"', async (t) => {
  const table = fakeSupabase({ row: { profile: { contact_number: PHONE } }, signedIn: false });
  const page = openPage(t, table);
  page.prime();
  await page.settle();
  page.apply();
  await page.settle();
  assert.equal(page.step(), null);
  assert.equal(page.sent, 1);
});

test('a save that fails is tried again; the application has already gone', async (t) => {
  const table = noPhone();
  table.db.failWrites = 2;
  const page = openPage(t, table);
  page.prime();
  await page.settle();
  page.apply();
  page.type(PHONE);
  page.press('Save and apply');
  assert.equal(page.sent, 1);
  await page.settle();
  assert.equal(table.db.writes.length, 0);
  await page.settle(1500);
  await page.settle(3000);
  assert.equal(table.db.row.profile.contact_number, SAVED);
  assert.equal(page.note('msc_phone_pending'), null);
});

test('a number that could not be saved is saved by the next page, without asking again', async (t) => {
  const table = noPhone();
  table.db.failWrites = 99;
  const page = openPage(t, table);
  page.prime();
  await page.settle();
  page.apply();
  page.type(PHONE);
  page.press('Save and apply');
  for (const ms of [0, 1500, 3000, 4500]) await page.settle(ms);
  page.apply();
  assert.equal(page.sent, 2, 'not asked again on this page either');
  assert.equal(table.db.writes.length, 0);

  table.db.failWrites = 0;
  const next = nextPage(t, page, table);
  next.prime();
  await next.settle();
  assert.equal(table.db.row.profile.contact_number, SAVED);
  next.apply();
  assert.equal(next.sent, 1);
  assert.equal(next.step(), null);
});

test('an edit saved at the same moment is kept', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  page.prime();
  await page.settle();
  table.db.beforeWrite = () => { table.db.row.profile.key_skills = 'Audit'; table.db.row.updated_at = 'app-save'; };
  page.apply();
  page.type(PHONE);
  page.press('Save and apply');
  await page.settle();
  await page.settle(1500);
  assert.equal(table.db.row.profile.key_skills, 'Audit');
  assert.equal(table.db.row.profile.contact_number, SAVED);
});

test('a late retry never puts back a number they have corrected meanwhile', async (t) => {
  const table = noPhone();
  table.db.failWrites = 1;
  const page = openPage(t, table);
  page.localStorage.setItem('userProfileData', JSON.stringify({ name: 'Asha Example' }));
  page.prime();
  await page.askPhoneOnce();
  page.type('9812345679');
  page.press('Save number');
  await page.settle();
  table.db.row.profile.contact_number = PHONE; // corrected in the profile form and saved
  table.db.row.updated_at = 'form-save';
  await page.settle(1500);
  assert.equal(table.db.row.profile.contact_number, PHONE);
  assert.equal(table.db.writes.length, 0);
  assert.deepEqual(page.shown, [PHONE], 'and the page keeps showing the right one');
  assert.equal(JSON.parse(page.localStorage.getItem('userProfileData')).contact_number, PHONE, 'so does this browser\'s copy');
  assert.equal(page.note('msc_phone_pending'), null);
});

test('a profile that has no updated_at takes the number too', async (t) => {
  const table = fakeSupabase({ row: { profile: { name: 'Asha Example' }, updated_at: null } });
  const page = openPage(t, table);
  page.prime();
  await page.settle();
  page.apply();
  page.type(PHONE);
  page.press('Save and apply');
  await page.settle();
  assert.deepEqual(table.db.row.profile, { name: 'Asha Example', contact_number: SAVED });
});

test('someone with no profile row yet gets one', async (t) => {
  const table = fakeSupabase();
  const page = openPage(t, table);
  page.prime();
  await page.settle();
  page.apply();
  page.type(PHONE);
  page.press('Save and apply');
  await page.settle();
  assert.equal(page.sent, 1);
  assert.equal(table.db.row.uuid, USER.id);
  assert.deepEqual(table.db.row.profile, { email: 'asha@example.com', contact_number: SAVED }, 'no name, or the phone site\'s first-time wizard would never open');
});

test('the check waits for the page\'s own profile load, which writes the profile back', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  page.localStorage.setItem('msc_phone_pending', JSON.stringify({ uid: USER.id, phone: SAVED })); // from the last page
  let loaded;
  page.prime({ after: new Promise((done) => { loaded = done; }) });
  await page.settle();
  assert.equal(table.db.writes.length, 0, 'nothing written while the profile load runs');
  loaded();
  await page.settle();
  assert.equal(table.db.row.profile.contact_number, SAVED);
});

test('notes left by another account in this browser are ignored', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  for (const key of ['msc_phone_on_file', 'msc_phone_pending', 'msc_phone_asked']) page.localStorage.setItem(key, JSON.stringify({ uid: 'someone-else', phone: '9812345679' }));
  page.localStorage.setItem('userProfileDataUserId', 'someone-else');
  page.localStorage.setItem('userProfileData', JSON.stringify({ name: 'Someone Else' }));
  page.prime();
  await page.settle();
  assert.equal(table.db.writes.length, 0);
  page.apply();
  page.type(PHONE);
  page.press('Save and apply');
  await page.settle();
  assert.equal(table.db.row.profile.contact_number, SAVED);
  assert.deepEqual(JSON.parse(page.localStorage.getItem('userProfileData')), { name: 'Someone Else' });
});

test('the profile page asks once; "Later" leaves it to the next Apply', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  page.prime();
  const asked = page.askPhoneOnce();
  await page.settle();
  await asked;
  assert.ok(page.step());
  page.press('Later');
  await page.settle(300);
  await page.askPhoneOnce();
  assert.equal(page.step(), null);

  const next = nextPage(t, page, table);
  next.prime();
  await next.askPhoneOnce();
  await next.settle();
  assert.equal(next.step(), null, 'not on the next visit either');
  next.apply();
  assert.ok(next.step(), 'Apply still needs it');
});

test('with no application waiting, the step never interrupts: Apply asks instead', async (t) => {
  const page = openPage(t, noPhone());
  const { document } = page;
  document.body.insertAdjacentHTML('beforeend', `<input id="city">
    <div style="position: fixed"><div><p id="popup">Your resume</p></div></div>`);
  page.prime();
  page.inTheMiddle = document.getElementById('popup');
  await page.askPhoneOnce();
  assert.equal(page.step(), null, 'not over another popup');
  page.inTheMiddle = document.body;
  document.getElementById('city').focus();
  await page.askPhoneOnce();
  assert.equal(page.step(), null, 'not while they type');
  assert.equal(document.activeElement.id, 'city');
  assert.equal(page.note('msc_phone_asked'), null, 'so the profile page may still ask');

  page.apply();
  page.press('Cancel');
  await page.settle(300);
  document.activeElement.blur();
  await page.askPhoneOnce();
  assert.ok(page.step(), 'nothing in the way: it asks');
});

test('the step that follows an application stays off a popup the application opened', async (t) => {
  const page = openPage(t, noPhone());
  page.prime();
  page.document.body.insertAdjacentHTML('beforeend', '<div style="position: fixed" id="popup">Profile Incomplete</div>');
  page.withPhone(() => { page.inTheMiddle = page.document.getElementById('popup'); });
  await page.settle();
  assert.equal(page.step(), null);
  page.apply();
  assert.ok(page.step(), 'the next Apply asks');
});

for (const id of ['modal', 'jobDetailOverlay']) {
  test(`the step that follows an application opens over the job itself (#${id})`, async (t) => {
    const page = openPage(t, noPhone());
    page.document.body.insertAdjacentHTML('beforeend', `<div style="position: fixed" id="${id}"><p>Industrial Trainee</p></div>`);
    page.inTheMiddle = page.document.querySelector(`#${id} p`);
    page.prime();
    page.apply();
    await page.settle();
    assert.equal(page.sent, 1);
    assert.ok(page.step());
  });
}

test('the profile page saves the number and shows it', async (t) => {
  const table = noPhone();
  const page = openPage(t, table);
  page.prime();
  await page.askPhoneOnce();
  page.type('098123 45670');
  page.press('Save number');
  await page.settle();
  assert.equal(table.db.row.profile.contact_number, SAVED);
  assert.deepEqual(page.shown, [SAVED]);
});

test('Tab stays inside the step', async (t) => {
  const page = openPage(t, noPhone());
  page.prime();
  await page.settle();
  page.apply();
  const [input, save, later] = page.step().querySelectorAll('input, button');
  const tab = (shiftKey) => page.document.activeElement.dispatchEvent(new page.window.KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }));
  tab(true);
  assert.equal(page.document.activeElement, later);
  tab(false);
  assert.equal(page.document.activeElement, input);
  save.focus();
  assert.equal(tab(false), true, 'between two fields the browser moves by itself');
});
