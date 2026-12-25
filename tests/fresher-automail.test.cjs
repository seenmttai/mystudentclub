/* CA Fresher Automail install page (/msc-ca-fresher-program/automail/): the page drawn from automail.json, the
 * "Make my copy" link from config.js, phone and laptop modes, sharing, and what a student must never read.
 * Run from the repo root: node --test */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'msc-ca-fresher-program', 'automail');
const HTML = fs.readFileSync(path.join(DIR, 'index.html'), 'utf8');
const DATA = JSON.parse(fs.readFileSync(path.join(DIR, 'automail.json'), 'utf8'));
const CONFIG = fs.readFileSync(path.join(DIR, 'config.js'), 'utf8');
const A = require('../scripts/fresher-automail.js');

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdef';

function page(opts) {
  opts = opts || {};
  const dom = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''), { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/automail/', pretendToBeVisual: true });
  const win = dom.window;
  win.MSC_AUTOMAIL_CONFIG = opts.config || { copyLink: A.PLACEHOLDER };
  win.matchMedia = q => ({ matches: !!opts.phone && q === A.TOUCH_ONLY, addEventListener() {} });
  const warnings = [];
  win.console = { warn: m => warnings.push(m), log() {}, error() {} };
  const state = A.mount(win, DATA);
  return { win, doc: win.document, state, warnings };
}
const text = doc => doc.getElementById('am-app').textContent.replace(/\s+/g, ' ');

test('fresher-automail.page-draws-from-its-json', () => {
  const { doc, state } = page();
  const t = text(doc);
  assert.match(t, /Your applications, sent from your own Gmail and followed up for you\./);
  DATA.page.steps.forEach((s, i) => assert.ok(doc.getElementById('step-' + (i + 1)).textContent.indexOf(s.h) !== -1, s.h));
  assert.equal(doc.querySelectorAll('.am-steps > li').length, 6);
  assert.equal(state.url, 'https://www.mystudentclub.com/msc-ca-fresher-program/automail/');
  assert.equal(doc.documentElement.getAttribute('data-programme'), 'fresher');
});

test('fresher-automail.make-my-copy-waits-for-the-master-link', () => {
  let p = page();
  const btn = p.doc.getElementById('make-copy');
  assert.equal(btn.getAttribute('aria-disabled'), 'true');
  assert.equal(btn.getAttribute('href'), null);
  assert.equal(p.warnings.length, 1, 'a console line for the team, nothing on screen');
  assert.ok(!/\.md|AUTOMAIL-SETUP/.test(p.warnings[0]), 'no internal file name on a public page');
  assert.ok(text(p.doc).indexOf('PASTE') === -1);
  p = page({ config: { copyLink: 'https://docs.google.com/spreadsheets/d/' + ID + '/edit#gid=0' } });
  assert.equal(p.doc.getElementById('make-copy').getAttribute('href'), 'https://docs.google.com/spreadsheets/d/' + ID + '/copy');
  assert.equal(p.doc.getElementById('make-copy').getAttribute('aria-disabled'), null);
  assert.equal(A.copyLinkFrom(ID), 'https://docs.google.com/spreadsheets/d/' + ID + '/copy');
  assert.equal(A.copyLinkFrom('https://example.com/' + ID), '');
  assert.match(CONFIG, /copyLink: 'PASTE-THE-COPY-LINK-HERE'/);
});

test('fresher-automail.phone-gets-the-link-not-the-sheet', async () => {
  const p = page({ phone: true });
  assert.equal(p.state.mode, 'phone');
  const send = p.doc.getElementById('send-link');
  assert.match(send.getAttribute('href'), /^mailto:\?subject=Automail%3A%20open%20this%20on%20your%20laptop&body=https%3A%2F%2Fwww\.mystudentclub\.com/);
  assert.equal(page().state.mode, 'laptop');
  const copied = await A.copyLink({ nav: { clipboard: { writeText: () => Promise.resolve() } }, url: 'u' });
  assert.equal(copied, 'copied');
  const failed = await A.copyLink({ nav: {}, url: 'u', legacyCopy: () => false });
  assert.equal(failed, 'failed');
  const viaMail = [];
  assert.equal(await A.sendToSelf({ nav: {}, url: 'u', subject: 's', openMailto: h => viaMail.push(h) }), 'mailto');
  assert.equal(viaMail.length, 1);
});

test('fresher-automail.every-permission-is-shown-with-why', () => {
  const { doc } = page();
  const perms = doc.querySelectorAll('.am-perm');
  assert.equal(perms.length, 6, 'one for each of the six permissions the sheet asks for');
  perms.forEach(p => {
    assert.ok(p.querySelector('dt').textContent.length > 5);
    assert.ok(p.querySelector('dd').textContent.length > 15, 'each says why');
  });
  const t = text(doc);
  assert.match(t, /Go to CA Fresher Automail \(unsafe\)/);
  // Google's own words, quoted, where Google publishes them; then what each is for.
  assert.match(t, /“Read, compose, send, and permanently delete all your email from Gmail”/);
  assert.match(t, /“See and download all your Google Drive files”/);
  assert.match(t, /It deletes nothing you wrote\./);
  // HR Mail IDs is not live yet: the Drive line names only the CV.
  assert.match(t, /To attach your CV\. It opens only the CV you pick, and changes nothing in your Drive\./);
  assert.ok(!/MSC’s list/.test(t), 'no pointer to a list the copy does not offer yet');
  const link = doc.querySelector('.am-remove a');
  assert.equal(link.getAttribute('href'), 'https://myaccount.google.com/linkedapps');
});

test('fresher-automail.the-rules-printed-are-the-engines', () => {
  const t = text(page().doc);
  assert.deepEqual(DATA.rules.followupGapsWorkingDays, [4, 6]);
  assert.match(t, /after 4 working days and 6 more/);
  assert.match(t, /10 am to 6 pm/);
  assert.match(t, /not on national holidays/i);
  assert.ok(!/never on a public holiday/i.test(t), "the page says what the engine does, no more");
  assert.match(t, /how a mailbox starts treating you as spam/);
  assert.match(t, /Type one company a row on the Status board\./, 'no bulk import is live yet: the step says only what works');
  assert.equal(DATA.rules.windowStart, '10:00');
  assert.equal(DATA.rules.windowEnd, '18:00');
});

test('fresher-automail.never-shown', () => {
  const t = text(page().doc) + ' ' + JSON.stringify(DATA);
  [/coming soon/i, /\bversion\b/i, /\bbeta\b/i, /guarantee/i, /\bF\.\d\d\b/, /\brows? \d+\.\d+\b/i, /last verified/i, /source:/i,
    /ca ?monk|camonk|\bGIR\b/i, /privacy|stored on/i, /PASTE-THE/].forEach(re => assert.ok(!re.test(t), String(re)));
  assert.ok(!/[\u{1F300}-\u{1FAFF}✅✔→]/u.test(t), 'no emoji, ticks or arrows');
});

test('fresher-automail.the-page-is-gated-to-this-programme-and-noindex', () => {
  assert.match(HTML, /MSCArticleshipGate\.protect\(\{ programme: 'fresher' \}\)/);
  assert.match(HTML, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(HTML, /class="no-js ap-gated"/);
});
