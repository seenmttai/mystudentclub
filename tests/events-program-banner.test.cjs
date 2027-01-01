const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'sessions', 'index.html'), 'utf8');

// program-banner.js is an ES module, but this package is "type": "commonjs", so import a .mjs copy.
async function load() {
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'msc-banner-')), 'program-banner.mjs');
  fs.copyFileSync(path.join(root, 'sessions', 'program-banner.js'), copy);
  return import(pathToFileURL(copy).href);
}

// The rows as they are in public."Banners" while registrations are open.
const PROGRAM = {
  Image: 'https://www.mystudentclub.com/assets/banners/it-program-registration-2026-11.webp',
  Hyperlink: 'https://www.mystudentclub.com/ca-industrial-training-program/',
  Type: 'Industrial', visible_to_unenrolled: true, web_only: false,
};
const GROUP = { Image: 'https://www.mystudentclub.com/assets/banners/industrial-group-2026-11.webp', Hyperlink: '/links/?tab=industrial', Type: 'Industrial', visible_to_unenrolled: null, web_only: false };

function page(rows, { enrolled = null, ok = true, fail = false } = {}) {
  const dom = new JSDOM(html, { url: 'https://www.mystudentclub.com/sessions/' });
  const { window: win } = dom;
  const calls = [];
  win.__MSC_SUPABASE_URL = 'https://db.example.test';
  win.__MSC_SUPABASE_KEY = 'public-key';
  win.fetch = async (url) => {
    calls.push(url);
    if (fail) throw new Error('offline');
    return { ok, json: async () => rows };
  };
  const query = { select: () => query, eq: () => query, limit: async () => ({ data: enrolled ? [{ course: enrolled }] : [], error: null }) };
  win.MSCProgramEnrolled = {
    getClient: async () => (enrolled === null ? null : { auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) }, from: () => query }),
  };
  return { win, doc: win.document, calls };
}

test('the Events page shows the home page banner for the Industrial Training Program, before the events', async () => {
  const { init } = await load();
  const { win, doc, calls } = page([GROUP, PROGRAM]);
  await init(win, doc);
  const banners = doc.querySelectorAll('.program-banner');
  assert.equal(banners.length, 1);
  assert.equal(banners[0].getAttribute('href'), '/ca-industrial-training-program/');
  assert.equal(banners[0].querySelector('img').src, PROGRAM.Image);
  assert.ok(banners[0].querySelector('img').alt);
  assert.equal(banners[0].nextElementSibling, doc.querySelector('[data-msc-sessions]'));
  assert.equal(calls.length, 1);
});

test('no banner once registrations close: the row is hidden on home, so it is hidden here', async () => {
  const { init } = await load();
  const { win, doc } = page([{ ...PROGRAM, Type: 'Industrial-hidden' }, GROUP]);
  await init(win, doc);
  assert.equal(doc.querySelector('.program-banner'), null);
});

test('a student with a course does not see it, a signed-in student without one does (same rule as home)', async () => {
  const { init } = await load();
  const has = page([PROGRAM], { enrolled: 'industrial-training-mastery' });
  await init(has.win, has.doc);
  assert.equal(has.doc.querySelector('.program-banner'), null);
  const none = page([PROGRAM], { enrolled: '' });
  await init(none.win, none.doc);
  assert.ok(none.doc.querySelector('.program-banner'));
});

test('web_only banners stay out of the phone apps', async () => {
  const { pickBanner } = await load();
  const webOnly = { ...PROGRAM, web_only: true };
  assert.equal(pickBanner([webOnly], { app: true }), null);
  assert.equal(pickBanner([webOnly], { app: false }), webOnly);
});

test('bad rows, a failed request or a broken image never break the page', async () => {
  const { init, pickBanner } = await load();
  for (const rows of [null, {}, [null], [{ ...PROGRAM, Image: '' , Hyperlink: null }], [{ ...PROGRAM, Hyperlink: 'javascript:alert(1)' }], [{ ...PROGRAM, Image: 'http://x.test/a.png' }]]) {
    assert.equal(pickBanner(rows), null, JSON.stringify(rows));
  }
  for (const options of [{ fail: true }, { ok: false }]) {
    const { win, doc } = page([PROGRAM], options);
    await init(win, doc);
    assert.equal(doc.querySelector('.program-banner'), null);
  }
  const { win, doc } = page([PROGRAM]);
  const banner = await init(win, doc);
  banner.querySelector('img').dispatchEvent(new win.Event('error'));
  assert.equal(doc.querySelector('.program-banner'), null);
});

test('the page loads what the banner needs, in order', () => {
  const at = (s) => html.indexOf(s);
  assert.ok(at('/scripts/supabase-init.js') > 0);
  assert.ok(at('/scripts/supabase-init.js') < at('/scripts/program-enrolled.js'));
  assert.ok(at('/scripts/program-enrolled.js') < at('src="/sessions/program-banner.js"'));
  assert.match(html, /<div class="events-list" data-msc-program-banner="(?:web|app)">/);
});

test('only the loading list hides the banner, not a form that is being sent', () => {
  const rule = html.match(/([^\n{}]*aria-busy[^{]*)\.program-banner \{ display: none; \}/);
  assert.ok(rule, 'the rule that hides the banner while events load');
  const inner = rule[1].match(/:has\(> (.*)\)\s*$/)[1];
  const { document: doc } = new JSDOM(html).window;
  const list = doc.querySelector('.events-list > [data-msc-sessions]');
  assert.ok(list.matches(inner), 'hidden while the list loads');
  list.setAttribute('aria-busy', 'false');
  list.innerHTML = '<form class="reg" aria-busy="true"></form>'; // sessions.js marks a form this way while it posts
  assert.equal([...doc.querySelectorAll('.events-list > *')].some((el) => el.matches(inner)), false);
});
