// The mobile number in the sign-up popup (scripts/career-profile.js) and submit_signup_career_intake() saving it.
// Needs jsdom and @electric-sql/pglite.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { PGlite } = require('@electric-sql/pglite');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const popupSource = read('scripts/career-profile.js');
const stepSource = read('scripts/phone-step.js');
const settle = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve)); };

const functionFrom = (source, name) => {
  const text = new RegExp(`function ${name}\\(raw\\) \\{\\n[\\s\\S]*?\\n( *)\\}\\n`).exec(source)[0];
  return new Function(`${text}; return ${name};`)();
};
// ---- The rules are the ones asked before an application ----
test('the popup and the step before an application accept and refuse the same numbers', () => {
  const popup = functionFrom(popupSource.replace(/^ {2}/gm, ''), 'normalizeMobile');
  const step = functionFrom(stepSource, 'normalizeMobile');
  const expected = {
    '9812345670': '+919812345670', '98123 45670': '+919812345670', '+91-98123-45670': '+919812345670', '09812345670': '+919812345670',
    '९८१२३४५६७०': '+919812345670', '+971 50 123 4567': '+971501234567', '+44 (0)20 7946 0958': '+442079460958', '+6591234567': '+6591234567',
    '': '', '12345': '', '5812345670': '', '9999999999': '', '9000000000': '', '9876543210': '', '+9812345670': '', 'abc': '',
  };
  for (const [typed, saved] of Object.entries(expected)) {
    assert.equal(step(typed), saved, `phone-step.js: ${typed}`);
    assert.equal(popup(typed), saved, `popup: ${typed}`);
  }
  const rules = source => /function normalizeMobile[\s\S]*?\n *\}\n/.exec(source)[0].match(/\/\^?[^\n]*?\/g?(?=[,.])/g);
  assert.deepEqual(rules(popupSource), rules(stepSource).filter(rule => !rule.startsWith('// ')), 'the same patterns');
  for (const message of ['Enter your mobile number.', 'Type the country code and the full number. For India, that is +91 and 10 digits.', 'Enter a valid 10-digit mobile number. Outside India, start with + and your country code.']) {
    assert.ok(popupSource.includes(message) && stepSource.includes(message), message);
  }
});

// ---- The popup ----
function harness({ meta = {}, createdAt = '2026-12-31T00:00:00Z', provider = 'email', fail = false } = {}) {
  const dom = new JSDOM('<!doctype html><head></head><body></body>', { url: 'https://mystudentclub.com/', runScripts: 'outside-only' });
  const user = { id: 'u-1', email: 'new@example.test', created_at: createdAt, app_metadata: { provider }, identities: [],
    user_metadata: { msc_onboarding_seen: true, msc_signup_consent: { promotional: true, version: '2026-11-07' }, msc_signup_consent_recorded: true, ...meta } };
  const state = { rpc: [], fail };
  const query = { select: () => query, eq: () => query, order: () => query, limit: async () => ({ data: [] }), maybeSingle: async () => ({ data: null }) };
  dom.window.supabaseClient = {
    auth: { getSession: async () => ({ data: { session: { user } } }), onAuthStateChange() {}, updateUser: async ({ data }) => { Object.assign(user.user_metadata, data); return {}; } },
    from: () => query,
    rpc: async (name, args) => { state.rpc.push({ name, args }); return state.fail ? { error: { message: 'down' } } : { data: { saved: true } }; },
  };
  dom.window.eval(popupSource);
  const doc = dom.window.document;
  const event = (el, type) => el.dispatchEvent(new dom.window.Event(type, { bubbles: true, cancelable: true }));
  const field = name => doc.querySelector(`.msc-career-form [name="${name}"]`);
  const type = (name, value) => { const el = field(name); el.value = value; event(el, 'input'); event(el, 'change'); };
  return {
    dom, doc, user, state, field, type,
    open: async () => { dom.window.MSCCareerProfile.initOnboarding(); await settle(); },
    pick: () => { const card = doc.querySelector('input[value="ca-fresher"]'); card.checked = true; event(card, 'change'); type('status', 'Qualified'); type('attempt_month', 'May'); type('attempt_year', '2026'); },
    submit: async () => { event(doc.querySelector('.msc-career-form'), 'submit'); await settle(); },
    note: () => JSON.parse(dom.window.localStorage.getItem('msc_phone_pending')),
  };
}

test('the sign-up popup asks for a mobile number, below the portal cards and above Continue', async () => {
  const h = harness(); await h.open();
  const phone = h.field('phone');
  assert.ok(phone.required);
  assert.equal(phone.type, 'tel');
  assert.equal(phone.value, '', 'nothing filled in when the account has no number');
  assert.match(phone.closest('label').textContent, /Mobile Number/);
  assert.match(h.doc.getElementById(phone.getAttribute('aria-describedby')).textContent, /Recruiters and the MSC team use it to reach you/);
  const names = [...h.doc.querySelectorAll('.msc-career-form input, .msc-career-form button')].map(el => el.name || el.type);
  assert.equal(names.at(-2), 'phone'); assert.equal(names.at(-1), 'submit');
  assert.equal(h.doc.activeElement.name, 'career_stage', 'the popup still opens on the portal cards');
  for (const name of ['name', 'email', 'sharing_consent']) assert.equal(h.field(name), null, `still no ${name}`);
});

test('without a number, or with one nobody could be reached on, nothing is saved and the field says why', async () => {
  const h = harness(); await h.open(); h.pick();
  await h.submit();
  assert.equal(h.field('phone').validationMessage, 'Enter your mobile number.');
  for (const [typed, message] of [['12345', /valid 10-digit/], ['9999999999', /valid 10-digit/], ['+97150', /country code and the full number/]]) {
    h.type('phone', typed);
    assert.equal(h.field('phone').validationMessage, '', 'typing clears the message');
    await h.submit();
    assert.match(h.field('phone').validationMessage, message, typed);
  }
  assert.equal(h.state.rpc.length, 0);
  h.type('phone', '98123 45670'); await h.submit();
  assert.equal(h.state.rpc.length, 1, 'and a real number then goes through');
});

test('the number is sent with its country code, and the pages after it do not ask again', async () => {
  const h = harness(); await h.open(); h.pick(); h.type('phone', '098123-45670'); await h.submit();
  const [{ name, args }] = h.state.rpc;
  assert.equal(name, 'submit_signup_career_intake');
  assert.equal(args.p_details.phone, '+919812345670');
  assert.equal(args.p_details.sharing_consent, undefined);
  assert.equal(h.doc.querySelector('.msc-career-form'), null, 'the popup closes');
  assert.deepEqual(h.note(), { phone: '+919812345670', uid: 'u-1' });
  assert.match(stepSource, /PENDING_KEY = 'msc_phone_pending'/, 'the note phone-step.js reads');
});

test('a number given on the sign-up page is filled in; one that is not usable is not', async () => {
  const given = harness({ meta: { phone: '9812345670' } }); await given.open();
  assert.equal(given.field('phone').value, '+919812345670');
  given.pick(); await given.submit();
  assert.equal(given.state.rpc[0].args.p_details.phone, '+919812345670');
  const bad = harness({ meta: { phone: '12345' } }); await bad.open();
  assert.equal(bad.field('phone').value, '');
});

test('a failed save keeps the popup open with the number, and leaves no note', async () => {
  const h = harness({ fail: true }); await h.open(); h.pick(); h.type('phone', '9812345670'); await h.submit();
  assert.equal(h.field('phone').value, '9812345670');
  assert.equal(h.doc.querySelector('.msc-career-form [role="alert"]').hidden, false);
  assert.equal(h.note(), null);
  h.state.fail = false; await h.submit();
  assert.equal(h.doc.querySelector('.msc-career-form'), null, 'a second try works');
});

test('a brand-new Google account gives its number too, and consent waits for a usable number', async () => {
  const h = harness({ provider: 'google', meta: { msc_signup_consent: undefined, msc_signup_consent_recorded: undefined } }); await h.open(); h.pick();
  const age = h.field('msc_consent_age'); age.checked = true; age.dispatchEvent(new h.dom.window.Event('change', { bubbles: true }));
  await h.submit();
  assert.equal(h.state.rpc.length, 0);
  h.type('phone', '9812345670'); await h.submit();
  assert.deepEqual(h.state.rpc.map(call => call.name), ['record_signup_consent', 'submit_signup_career_intake']);
  assert.equal(h.state.rpc[1].args.p_details.phone, '+919812345670');
});

test('resource forms are as they were, and every page loads the new script', () => {
  assert.match(popupSource, /input\('phone','Phone Number','tel',meta\.phone \|\| '', 'autocomplete="tel" pattern="\[\+\]\?\[0-9\]\{10,15\}" maxlength="16"'\)/);
  for (const page of ['index.html', 'login.html', 'sign-up.html', 'ca-fresher-jobs.html', 'ca-articleship-opportunities.html', 'semi-qualified-ca-jobs.html', 'experienced-ca-jobs.html', 'scripts/site-navigation.js']) {
    assert.match(read(page), /career-profile\.js\?v=20261231\.1/, page);
  }
});

// ---- The database function ----
const migration = read('supabase/migrations/202612310001_signup_popup_phone.sql');
// The function's first version is kept out of git: where the file exists, the change is tested on top of it.
const before = 'supabase/migrations/202611070001_signup_consent_and_portal.sql';
const firstVersion = fs.existsSync(path.join(__dirname, '..', before)) ? read(before) : '';
const NEW = '30000000-0000-4000-8000-000000000001', HAS = '30000000-0000-4000-8000-000000000002';
const answers = { name: 'New Member', status: 'Qualified', attempt_month: 'May', attempt_year: '2026' };
let db;
after(async () => { await db?.close(); });
async function fresh(first = firstVersion) {
  await db?.close();
  db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create schema auth;
  create table auth.users(id uuid primary key,email text);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;
  create table public.profiles(uuid uuid primary key,profile jsonb,looking_for text,updated_at timestamptz,articleship_1yr_end_date date,ca_inter_attempt text,ca_final_attempt text,years_of_experience numeric,earliest_joining_date text,email_id text,mobile_number text);
  create table public.consentform(user_id uuid primary key,cv_sharing_consent boolean,consent_text text,consented_at timestamptz,withdrawn_at timestamptz,updated_at timestamptz,user_agent text);
  create table public.resource_access_logs(id uuid default gen_random_uuid() primary key,name text,email text,phone text,program_type text,program_display text,resource_title text,resource_url text,accessed_at timestamptz);
  insert into auth.users values('${NEW}','new@example.test'),('${HAS}','has@example.test');
  insert into profiles(uuid,profile,mobile_number) values('${HAS}','{"cv_filename":"CV.pdf","contact_number":"98111 22233"}','98111 22233');`);
  await db.exec(read('supabase/migrations/202609270001_career_intake.sql'));
  if (first) await db.exec(first);
}
const save = async (user, details) => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec('set role authenticated');
  try { return (await db.query('select public.submit_signup_career_intake($1,$2::jsonb) as r', ['ca-fresher', JSON.stringify(details)])).rows[0].r; } finally { await db.exec('reset role'); }
};
const row = async user => (await db.query('select * from profiles where uuid=$1', [user])).rows[0];

test('SQL: a new account\'s number is saved where the profile form and recruiter views keep it', async () => {
  await fresh(); await db.exec(migration); await db.exec(migration); // safe to run twice
  assert.equal((await save(NEW, { ...answers, phone: '+919812345670' })).saved, true);
  const saved = await row(NEW);
  assert.equal(saved.profile.contact_number, '+919812345670');
  assert.equal(saved.mobile_number, '+919812345670');
  assert.equal(saved.profile.portal_type, 'fresher_fresher', 'the portal answers save as before');
  assert.equal(saved.ca_final_attempt, 'May 2026');
  const intake = (await db.query('select details from career_intakes where user_id=$1', [NEW])).rows[0].details;
  assert.equal(intake.phone, undefined, 'the number is kept in the profile only');
  assert.equal(saved.profile.career_intake.phone, undefined);
});

test('SQL: a number already in the profile stays, with the rest of the profile', async () => {
  await fresh(); await db.exec(migration);
  await save(HAS, { ...answers, phone: '+919812345670' });
  const saved = await row(HAS);
  assert.equal(saved.profile.contact_number, '98111 22233');
  assert.equal(saved.mobile_number, '98111 22233');
  assert.equal(saved.profile.cv_filename, 'CV.pdf');
});

test('SQL: the app and older open pages, which send no number, still save; a bad number is ignored', async () => {
  await fresh(); await db.exec(migration);
  for (const phone of [undefined, null, '', '12345', '9812345670', '+91981234567012345', '+91 98123 45670', { a: 1 }]) {
    assert.equal((await save(NEW, { ...answers, phone })).saved, true, String(phone));
    assert.equal('contact_number' in (await row(NEW)).profile, false, String(phone));
    assert.equal((await row(NEW)).mobile_number, null);
  }
});

test('SQL: signed-out visitors still cannot call it', async () => {
  await fresh(); await db.exec(migration);
  await db.exec('set role anon');
  await assert.rejects(db.query('select public.submit_signup_career_intake($1,$2::jsonb)', ['ca-fresher', JSON.stringify(answers)]), /permission denied/);
  await db.exec('reset role');
});

test('SQL: it changes nothing when the database holds another version of the function', async () => {
  await fresh('');
  await db.exec("create function public.submit_signup_career_intake(p_stage text,p_details jsonb,p_source jsonb default '{}') returns jsonb language plpgsql as $$begin return '\"other\"'; end$$");
  await assert.rejects(db.exec(migration), /not the expected version, so nothing was changed/);
  await db.exec('rollback');
  assert.equal((await db.query("select public.submit_signup_career_intake('x','{}') as r")).rows[0].r, 'other');
});
