const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const { JSDOM } = require('jsdom');

// The events API refuses a registration without a Cloudflare Turnstile token while the check is on, and names the site
// key in its list (turnstile_site_key). The page has to read it from there: it once ignored it, and every sign-up failed.
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'sessions', 'index.html'), 'utf8');
const KEY = '0xTESTKEY';
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };

async function open({ key }) {
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'msc-signup-')), 'sessions.mjs');
  fs.copyFileSync(path.join(root, 'sessions', 'sessions.js'), copy);
  const mod = await import(pathToFileURL(copy).href);
  const { window: win } = new JSDOM(html, { url: 'https://www.mystudentclub.com/sessions/' });
  const doc = win.document;
  const posts = [];
  const widgets = [];
  const json = (status, body) => ({ ok: status < 400, status, headers: { get: () => 'application/json' }, json: async () => body, text: async () => JSON.stringify(body) });
  const session = { id: '00000000-0000-4000-8000-000000000001', slug: 'it-live', title: 'IT live', audience: 'industrial-training', starts_at: new Date(Date.now() + 2 * 86400000).toISOString(), duration_min: 90 };
  const fetchImpl = async (url, init = {}) => {
    if (init.method !== 'POST') return json(200, { ok: true, sessions: [session], series: [], turnstile_site_key: key });
    const body = JSON.parse(init.body);
    posts.push({ url: String(url), body });
    return key && (!body.turnstile_token || body.turnstile_token === 'bad') ? json(403, { ok: false, error: 'turnstile_failed', message: 'The security check did not pass. Please refresh the page and try again.' }) : json(201, { ok: true });
  };
  const ts = {
    token: '',
    render: (box, opts) => { widgets.push({ box, opts }); return `w${widgets.length}`; },
    getResponse: () => ts.token,
    reset() {},
    remove() {},
  };
  win.turnstile = ts;
  await mod.init(win, doc, { fetch: fetchImpl });
  await settle();
  const submit = async () => {
    const form = doc.querySelector('form.reg');
    for (const [name, value] of Object.entries({ name: 'Riya Shah', email: 'riya@example.com', phone: '9876543210', audience: 'industrial-training' })) {
      const el = form.querySelector(`[name="${name}"]`);
      if (el) el.value = value;
    }
    form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await settle();
  };
  return { doc, posts, widgets, ts, submit };
}

test('check on: the widget uses the key from the events API, and its token goes with the sign-up', async () => {
  const p = await open({ key: KEY });
  assert.equal(p.widgets.length, 1);
  assert.equal(p.widgets[0].opts.sitekey, KEY);
  assert.ok(p.doc.querySelector('form.reg .turnstile'));
  await p.submit();
  assert.equal(p.posts.length, 0, 'nothing is posted before the check is done');
  p.ts.token = 'tok-1';
  await p.submit();
  assert.equal(p.posts.length, 1);
  assert.equal(p.posts[0].body.turnstile_token, 'tok-1');
  assert.match(p.posts[0].url, /^https:\/\/notify\.mystudentclub\.com\/api\/sessions\/.+\/register$/);
  assert.ok(p.doc.querySelector('.success'));
});

test('check off: no widget, and the sign-up goes through without a token', async () => {
  const p = await open({ key: null });
  assert.equal(p.widgets.length, 0);
  assert.equal(p.doc.querySelectorAll('.turnstile').length, 0);
  await p.submit();
  assert.equal(p.posts.length, 1);
  assert.equal('turnstile_token' in p.posts[0].body, false);
  assert.ok(p.doc.querySelector('.success'));
});

test('a refused token: keep what was typed and ask for Register again, not a page refresh', async () => {
  const p = await open({ key: KEY });
  p.ts.token = 'bad';
  await p.submit();
  const form = p.doc.querySelector('form.reg');
  assert.match(form.textContent, /did not pass\. Please press Register again/);
  assert.doesNotMatch(form.textContent, /refresh the page/i);
  assert.equal(form.querySelector('[name="email"]').value, 'riya@example.com');
  p.ts.token = 'tok-2';
  await p.submit();
  assert.equal(p.posts.length, 2);
  assert.ok(p.doc.querySelector('.success'));
});
