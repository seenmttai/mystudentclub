// Contract checks for the mobile MSC Industrial Training Program next-batch banner and eligibility window.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'ca-industrial-training-program/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'ca-industrial-training-program/sections.css'), 'utf8');
const stripTags = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

test('Mobile IT page hero top banner announces 1st January batch and 1st December to 31st March window above closed pill', () => {
  const bannerMatch = html.match(/<p class="hero-next-batch hero-next-batch--top">([\s\S]*?)<\/p>/);
  assert.ok(bannerMatch, 'missing .hero-next-batch--top banner');
  const bannerIdx = html.indexOf(bannerMatch[0]);
  const statusIdx = html.indexOf('<div class="hero-status-row">');
  assert.ok(statusIdx > bannerIdx, 'next-batch banner must appear above .hero-status-row');
  assert.equal(
    stripTags(bannerMatch[1]),
    'Next batch starts 1st January for students completing 1st year between 1st December to 31st March'
  );
  assert.match(bannerMatch[1], /<strong>1st January<\/strong>/);
});

test('Mobile IT page hero subtitle and enrollment card stay aligned on 1st January and 1st December to 31st March', () => {
  const descMatch = html.match(/<p class="hero-description">([\s\S]*?)<\/p>/);
  assert.ok(descMatch, 'missing .hero-description');
  assert.equal(
    stripTags(descMatch[1]),
    'For Students Completing 1st Year Between 1st December to 31st March'
  );

  const badgeMatch = html.match(/<div class="limited-seats-badge">([\s\S]*?)<\/div>/);
  assert.ok(badgeMatch, 'missing .limited-seats-badge');
  assert.equal(stripTags(badgeMatch[1]), 'NEXT BATCH STARTS 1ST JANUARY');

  const statusMatch = html.match(/<p id="notifyStatus"[^>]*>([\s\S]*?)<\/p>/);
  assert.ok(statusMatch, 'missing #notifyStatus');
  assert.match(stripTags(statusMatch[1]), /1st January/);
});

test('Mobile IT page keeps closed waitlist state with no stale batch dates or PayU links', () => {
  const body = html.slice(html.indexOf('<body'));
  assert.doesNotMatch(body, /1st Nov|28th Feb|Dec 1st|31st January|NEXT BATCH COMING SOON/i);
  assert.doesNotMatch(body, /payu\.in/i);
  assert.match(body, /REGISTRATION CLOSED/);
  assert.match(body, /js-notify-btn/);
});

test('Mobile IT page styles define hero-next-batch, dark theme rules, and nowrap helper', () => {
  assert.match(css, /\.hero-next-batch\s*\{/);
  assert.match(css, /\.hero-next-batch--top\s*\{/);
  assert.match(css, /:root\[data-theme="dark"\]\s*\.hero-next-batch\s*\{/);
  assert.match(css, /\.nowrap\s*\{\s*white-space:\s*nowrap;\s*\}/);
  assert.match(html, /sections\.css\?v=20261211\.jan-batch/);
});
