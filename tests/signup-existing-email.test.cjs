// Signing up with an email that already has an account says so, instead of "check your email" for a mail that never
// comes. The same file runs on www (branch master) and the phone site (branch mobile). Needs jsdom.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

async function signUp(file, answer) {
  const dom = new JSDOM(fs.readFileSync(path.join(root, file), 'utf8'), { url: `https://mystudentclub.com/${file}`, runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom, doc = window.document;
  let calls = 0;
  window.requestAnimationFrame = () => {};
  window.console.error = () => {};
  const client = { auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signUp: async () => { calls++; return answer; } } };
  window.supabaseClient = client;
  window.supabase = { createClient: () => client };
  if (/career-profile\.js/.test(doc.documentElement.innerHTML)) window.eval(fs.readFileSync(path.join(root, 'scripts/career-profile.js'), 'utf8'));
  for (const script of doc.querySelectorAll('script:not([src]):not([type="application/ld+json"])')) window.eval(script.textContent);
  await tick();
  const fill = { 'signup-firstname': 'Test', 'signup-lastname': 'Member', 'signup-name': 'Test Member', 'signup-email': 'member@example.test', email: 'member@example.test', 'signup-password': 'password123', password: 'password123', 'confirm-password': 'password123' };
  for (const [id, value] of Object.entries(fill)) if (doc.getElementById(id)) doc.getElementById(id).value = value;
  const age = doc.getElementById('signup-age-declaration');
  if (age) { age.checked = true; age.dispatchEvent(new window.Event('change', { bubbles: true })); }
  doc.getElementById('signup-form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await tick(); await tick();
  const shown = [...doc.querySelectorAll('.message.show, .error-message.show, .success-message.show')].map(el => el.textContent.trim());
  const result = { calls, shown, email: doc.querySelector('#signup-form [type="email"]').value, newUser: window.localStorage.getItem('newUserSignup') };
  window.close();
  return result;
}

for (const file of ['login.html', 'sign-up.html']) {
  const existing = 'This email already has an account. Log in, or continue with Google.';

  test(`${file}: an email that already has an account is told so, and the form keeps what was typed`, async () => {
    const r = await signUp(file, { data: { user: { id: 'made-up', identities: [] }, session: null }, error: null });
    assert.equal(r.calls, 1);
    assert.deepEqual(r.shown, [existing]);
    assert.equal(r.email, 'member@example.test');
    assert.equal(r.newUser, null, 'not marked as a new sign-up');
  });

  test(`${file}: Supabase's own "already registered" error reads the same`, async () => {
    const r = await signUp(file, { data: { user: null, session: null }, error: new Error('User already registered') });
    assert.deepEqual(r.shown, [existing]);
  });

  test(`${file}: a new email, or one not confirmed yet, is still told to check its mail`, async () => {
    for (const user of [{ id: 'new', identities: [{ provider: 'email' }] }, { id: 'new' }]) {
      const r = await signUp(file, { data: { user, session: null }, error: null });
      assert.deepEqual(r.shown, ['Sign up successful! Please check your email to confirm your account.']);
    }
  });
}
