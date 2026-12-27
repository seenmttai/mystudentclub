// scripts/auth-captcha.js: off without a key, one fresh token per call with one, never a dead end when Turnstile fails.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'scripts/auth-captcha.js'), 'utf8');

function page({ key = '', turnstile } = {}) {
  const dom = new JSDOM('<!doctype html><body><button id="go">Go</button></body>', { runScripts: 'outside-only' });
  if (turnstile) dom.window.turnstile = turnstile;
  dom.window.eval(source.replace("const SITE_KEY = '';", `const SITE_KEY = '${key}';`));
  return { win: dom.window, doc: dom.window.document, captcha: dom.window.MSCAuthCaptcha };
}
// Answers each render with `answer(options, number)`.
function fakeTurnstile(answer) {
  const seen = { rendered: 0, removed: 0 };
  return { seen, render(_el, options) { const n = ++seen.rendered; setTimeout(() => answer(options, n)); return `w${n}`; }, remove() { seen.removed += 1; } };
}

test('the committed file has no site key, so nothing loads and no option is added', async () => {
  const { doc, captcha } = page();
  assert.equal(captcha.enabled, false);
  assert.deepEqual({ ...(await captcha.options('signup')) }, {});
  assert.equal(doc.querySelectorAll('script, .msc-captcha').length, 0);
});

test('each call gets a new token and leaves nothing on the page', async () => {
  const turnstile = fakeTurnstile((o, n) => o.callback(`token-${n}`));
  const { doc, captcha } = page({ key: 'k', turnstile });
  assert.equal((await captcha.options('login')).captchaToken, 'token-1');
  assert.equal((await captcha.options('login')).captchaToken, 'token-2');
  assert.deepEqual(turnstile.seen, { rendered: 2, removed: 2 });
  assert.equal(doc.querySelectorAll('.msc-captcha').length, 0);
});

test('a widget error or a blocked script gives no token instead of blocking the form', async () => {
  const failing = page({ key: 'k', turnstile: fakeTurnstile((o) => o['error-callback']('110200')) });
  assert.deepEqual({ ...(await failing.captcha.options('signup')) }, {});

  const blocked = page({ key: 'k' });
  const pending = blocked.captcha.options('signup');
  blocked.doc.querySelector('script[src*="turnstile"]').onerror();
  assert.deepEqual({ ...(await pending) }, {});
});

test('an interactive check shows the dialog, and Cancel stops the call with a clear error', async () => {
  const { doc, captcha } = page({ key: 'k', turnstile: fakeTurnstile((o) => o['before-interactive-callback']()) });
  const pending = captcha.options('signup');
  const closed = assert.rejects(pending, /security check was closed/);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(doc.querySelector('.msc-captcha').style.visibility, 'visible');
  assert.equal(doc.getElementById('go').inert, true, 'the page behind cannot be tabbed into');
  doc.querySelector('.msc-captcha button').click();
  await closed;
  assert.equal(doc.querySelectorAll('.msc-captcha').length, 0);
  assert.equal(doc.getElementById('go').inert, false);
});

test("Supabase's CAPTCHA refusal is reworded and other errors are left alone", () => {
  const { captcha } = page();
  assert.match(captcha.message({ code: 'captcha_failed', message: 'x' }), /not a bot/);
  assert.match(captcha.message({ message: 'captcha protection: request disallowed (no captcha_token found)' }), /not a bot/);
  assert.equal(captcha.message({ message: 'Invalid login credentials' }), 'Invalid login credentials');
});

test('every page that calls a CAPTCHA-checked auth method loads the helper and asks it for a token', () => {
  // testing.html is a developer page that nothing links to.
  const pages = fs.readdirSync(root).filter((name) => name.endsWith('.html') && name !== 'testing.html');
  let calls = 0;
  for (const name of pages) {
    const html = fs.readFileSync(path.join(root, name), 'utf8');
    const found = [...html.matchAll(/\.auth\.(signUp|signInWithPassword|resend|resetPasswordForEmail|signInWithOtp)\(/g)];
    if (!found.length) continue;
    assert.match(html, /<script src="\/scripts\/auth-captcha\.js/, name);
    for (const call of found) {
      calls += 1;
      assert.match(html.slice(call.index, call.index + 1200), /MSCAuthCaptcha\?\.options\(/, `${name}: ${call[1]}`);
    }
  }
  assert.ok(calls >= 5, `only ${calls} auth calls found`);
});
