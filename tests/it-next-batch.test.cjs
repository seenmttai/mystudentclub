// Contract checks for the MSC Industrial Training Program open state and eligibility window.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const closedHtml = fs.readFileSync(path.join(root, 'ca-industrial-training-program/index.html'), 'utf8');
const html = fs.readFileSync(path.join(root, 'ca-industrial-training-program/open.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'ca-industrial-training-program/sections.css'), 'utf8');
const stripTags = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

test('IT page hero shows registrations live for the 1st December to 31st March window', () => {
  assert.doesNotMatch(html, /class="hero-next-batch/, 'the "Next batch starts" note is only for the closed state');
  const statusMatch = html.match(/<div class="hero-status-row">([\s\S]*?)<\/div>/);
  assert.ok(statusMatch, 'missing .hero-status-row');
  assert.match(stripTags(statusMatch[1]), /REGISTRATION LIVE/);
  const descMatch = html.match(/<p class="hero-description">([\s\S]*?)<\/p>/);
  assert.ok(descMatch, 'missing .hero-description');
  assert.equal(
    stripTags(descMatch[1]),
    'For Students Completing 1st Year Between 1st December to 31st March'
  );
});

test('IT page is open: every register button goes to the PayU page, no waitlist or closed wording left', () => {
  const body = html.slice(html.indexOf('<body'));
  const payu = body.match(/href="https:\/\/payu\.in\/web\/7E80331D7E5F8BB45DA0DE0AA870BB70"/g) || [];
  assert.equal(payu.length, 3, 'hero, pricing card and bottom bar');
  assert.doesNotMatch(body, /REGISTRATION CLOSED|NEXT BATCH STARTS|NEXT BATCH COMING SOON|js-notify-btn|notifyStatus|waitlist\.js/i);
  assert.doesNotMatch(body, /1st Nov|28th Feb|Dec 1st|31st January/i);
});

test('IT page styles define hero-next-batch, top modifier, and nowrap helper', () => {
  assert.match(css, /\.hero-next-batch\s*\{/);
  assert.match(css, /\.hero-next-batch--top\s*\{/);
  assert.match(css, /\.nowrap\s*\{\s*white-space:\s*nowrap;\s*\}/);
  assert.match(html, /sections\.css\?v=20261211\.jan-batch/);
});

test('Paid students get one batch WhatsApp group: success page and /it-community point to the same link', () => {
  const links = (s) => [...new Set(s.match(/https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]+/g) || [])];
  const success = links(fs.readFileSync(path.join(root, 'payment-success.html'), 'utf8'));
  const redirect = links(fs.readFileSync(path.join(root, '_redirects'), 'utf8').split('\n').filter((l) => l.startsWith('/it-community')).join('\n'));
  assert.equal(success.length, 1);
  assert.deepEqual(redirect, success);
});

// Registrations open by themselves at 31 Dec 2026, 11:55 PM IST: index.html (closed) hands over to open.html.
const vm = require('node:vm');
const OPEN_AT = Date.UTC(2026, 11, 31, 18, 25, 0);
function runGate(source, now) {
  const script = source.match(/<script>\s*\/\/ (?:Registrations open|Not before)[\s\S]*?<\/script>/)[0].replace(/<\/?script>/g, '');
  const out = { to: null, timers: [], shown: null };
  let clock = now;
  class FakeDate extends Date { static now() { return clock; } }
  const ctx = {
    Date: FakeDate, Math,
    location: { search: '?utm=x', hash: '', replace: (u) => { out.to = u; } },
    history: { state: null, replaceState: (_s, _t, u) => { out.shown = u; } },
    document: { hidden: false, addEventListener() {} },
    window: { addEventListener: (_e, fn) => fn() },
    setTimeout: (fn, ms) => out.timers.push([fn, ms]),
  };
  vm.runInNewContext(script, ctx);
  out.advance = () => { const [fn, ms] = out.timers.shift(); clock += ms; fn(); return clock; };
  return out;
}

test('Before 11:55 PM the page is closed, with Notify Me and no payment link', () => {
  const body = closedHtml.slice(closedHtml.indexOf('<body'));
  assert.match(body, /REGISTRATION CLOSED/);
  assert.match(body, /js-notify-btn/);
  assert.doesNotMatch(body, /payu\.in/);
  assert.equal(runGate(closedHtml, OPEN_AT - 1).to, null);
  assert.equal(runGate(html, OPEN_AT - 1).to, '/ca-industrial-training-program/?utm=x');
});

test('At 11:55:00 PM sharp the closed page hands over, also for someone already on it', () => {
  assert.equal(runGate(closedHtml, OPEN_AT).to, '/ca-industrial-training-program/open?utm=x');
  const waiting = runGate(closedHtml, OPEN_AT - 95_000);
  let at = 0;
  for (let i = 0; i < 10 && !waiting.to; i++) at = waiting.advance();
  assert.equal(waiting.to, '/ca-industrial-training-program/open?utm=x');
  assert.equal(at, OPEN_AT);
  const open = runGate(html, OPEN_AT);
  assert.equal(open.to, null, 'no loop back');
  assert.equal(open.shown, '/ca-industrial-training-program/?utm=x');
});
