// Contract checks for the mobile MSC Industrial Training Program open state and eligibility window.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'ca-industrial-training-program/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'ca-industrial-training-program/sections.css'), 'utf8');
const stripTags = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

test('Mobile IT page hero shows registrations live for the 1st December to 31st March window', () => {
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

test('Mobile IT page is open: every register button goes to the PayU page, no waitlist or closed wording left', () => {
  // Markup only: the page keeps its (idle) waitlist script for the next close, as on 1 Dec 2026.
  const body = html.slice(html.indexOf('<body')).replace(/<script[\s\S]*?<\/script>/g, '');
  const payu = body.match(/href="https:\/\/payu\.in\/web\/7E80331D7E5F8BB45DA0DE0AA870BB70"/g) || [];
  assert.equal(payu.length, 3, 'hero, pricing card and bottom bar');
  assert.doesNotMatch(body, /REGISTRATION CLOSED|NEXT BATCH STARTS|NEXT BATCH COMING SOON|js-notify-btn|notifyStatus|waitlist\.js/i);
  assert.doesNotMatch(body, /1st Nov|28th Feb|Dec 1st|31st January/i);
});

test('Mobile IT page styles define hero-next-batch, dark theme rules, and nowrap helper', () => {
  assert.match(css, /\.hero-next-batch\s*\{/);
  assert.match(css, /\.hero-next-batch--top\s*\{/);
  assert.match(css, /:root\[data-theme="dark"\]\s*\.hero-next-batch\s*\{/);
  assert.match(css, /\.nowrap\s*\{\s*white-space:\s*nowrap;\s*\}/);
  assert.match(html, /sections\.css\?v=20261211\.jan-batch/);
});
