const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'ca-result-simulator', 'index.html'), 'utf8');

test('CA Final Mock Result Simulator has canonical URL, OG tags, disclaimer, and MSC next-step links', () => {
  const doc = new JSDOM(html).window.document;
  assert.equal(doc.querySelector('link[rel="canonical"]').getAttribute('href'), 'https://www.mystudentclub.com/ca-result-simulator/');
  assert.match(doc.body.textContent, /Mock Result Simulator/i);
  assert.match(doc.body.textContent, /not affiliated with or an official scorecard of ICAI/i);
  assert.ok(doc.querySelector('a[href="/domain-interest-test/"]'));
  assert.ok(doc.querySelector('a[href="/cv-builder/"]'));
  assert.ok(doc.querySelector('a[href="/msc-ca-fresher-program/"]'));
});

test('CA Final Mock Result Simulator renders SUCCESSFUL scorecard with CA prefix on submit', async () => {
  const dom = new JSDOM(html, { url: 'https://www.mystudentclub.com/ca-result-simulator/', runScripts: 'dangerously' });
  const win = dom.window;
  const doc = win.document;
  win.scrollTo = () => {};
  win.requestAnimationFrame = () => 0;
  win.HTMLCanvasElement.prototype.getContext = () => ({
    clearRect() {}, save() {}, translate() {}, rotate() {}, fillRect() {}, restore() {},
  });

  doc.getElementById('cand-name').value = 'riya sharma';
  doc.getElementById('cand-roll').value = '451908';
  doc.querySelector('[data-vibe="exemption"]').click();
  doc.getElementById('sim-form').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));

  await new Promise((r) => setTimeout(r, 1200));

  assert.equal(doc.getElementById('res-ca-name').textContent, 'CA Riya Sharma');
  assert.equal(doc.getElementById('meta-roll').textContent, '451908');
  assert.match(doc.getElementById('gs-score').textContent, /^\d{3} \/ 600$/);
  assert.match(doc.getElementById('btn-whatsapp').getAttribute('href'), /^https:\/\/wa\.me\/\?text=/);
  dom.window.close();
});
