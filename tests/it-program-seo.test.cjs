// SEO and share-card checks for /ca-industrial-training-program/ (WhatsApp, LinkedIn, X previews and Google).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'ca-industrial-training-program/index.html'), 'utf8');
const head = html.slice(0, html.indexOf('</head>'));
const PAGE = 'https://www.mystudentclub.com/ca-industrial-training-program/';

const meta = (attr, key) => {
  const m = head.match(new RegExp(`<meta\\s+${attr}="${key.replace(/[:]/g, '\\$&')}"\\s+content="([^"]*)"`));
  return m && m[1];
};

// Width and height of a baseline or progressive JPEG, read from its SOF marker.
function jpegSize(buf) {
  assert.equal(buf.readUInt16BE(0), 0xffd8, 'not a JPEG');
  let i = 2;
  while (i < buf.length) {
    const marker = buf.readUInt16BE(i);
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  throw new Error('no SOF marker');
}

test('IT page: one canonical, pointing at the www URL', () => {
  const canon = head.match(/<link rel="canonical" href="([^"]+)">/g) || [];
  assert.equal(canon.length, 1);
  assert.ok(canon[0].includes(`href="${PAGE}"`));
  assert.equal(meta('property', 'og:url'), PAGE);
});

test('IT page: title and description fit in Google results', () => {
  const title = head.match(/<title>([^<]+)<\/title>/)[1];
  assert.ok(title.length <= 60, `title is ${title.length} chars`);
  const desc = head.match(/<meta name="description"\s+content="([^"]+)"/)[1];
  assert.ok(desc.length >= 120 && desc.length <= 160, `description is ${desc.length} chars`);
});

test('IT page: share card is a real 1200x630 JPEG under 300 KB, with matching tags', () => {
  const img = meta('property', 'og:image');
  assert.equal(img, 'https://www.mystudentclub.com/assets/og-industrial-training-program.jpg');
  assert.equal(meta('name', 'twitter:image'), img);
  assert.equal(meta('name', 'twitter:card'), 'summary_large_image');
  const file = path.join(root, new URL(img).pathname);
  const buf = fs.readFileSync(file);
  assert.ok(buf.length < 300 * 1024, `card is ${Math.round(buf.length / 1024)} KB; WhatsApp skips big images`);
  assert.deepEqual(jpegSize(buf), { width: 1200, height: 630 });
  assert.equal(meta('property', 'og:image:width'), '1200');
  assert.equal(meta('property', 'og:image:height'), '630');
  for (const key of ['og:title', 'og:description', 'og:image:alt', 'og:site_name']) assert.ok(meta('property', key), key);
});

test('IT page: structured data parses and its price matches the pricing card', () => {
  const block = head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(block, 'JSON-LD block');
  const graph = JSON.parse(block[1])['@graph'];
  const course = graph.find((n) => n['@type'] === 'Course');
  assert.equal(course.url, PAGE);
  assert.equal(course.offers.priceCurrency, 'INR');
  const shown = html.match(/<span class="price-discounted">\s*([\d,]+)\s*<\/span>/);
  assert.ok(shown, 'pricing card price');
  assert.equal(course.offers.price, shown[1].replace(/,/g, ''), 'update "price" in the JSON-LD when the page price changes');
  const bar = html.match(/<span class="discounted">\s*₹?\s*([\d,]+)\s*<\/span>/);
  assert.ok(bar, 'sticky bar price');
  assert.equal(course.offers.price, bar[1].replace(/,/g, ''), 'sticky bar price differs from the JSON-LD price');
  // Every bare {"@id": …} reference points at a node defined in the graph.
  const defined = new Set();
  const refs = [];
  (function walk(v) {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v && typeof v === 'object') {
      if (v['@id'] && Object.keys(v).length === 1) refs.push(v['@id']);
      else if (v['@id']) defined.add(v['@id']);
      Object.values(v).forEach(walk);
    }
  })(graph);
  for (const id of refs) assert.ok(defined.has(id), `dangling @id ${id}`);
});

test('main sitemap lists only final URLs (no .html redirects, no dead programme pages)', () => {
  const xml = fs.readFileSync(path.join(root, 'main-sitemap.xml'), 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(locs.includes(PAGE));
  for (const loc of locs) {
    assert.ok(!loc.endsWith('.html'), `${loc} redirects (308) to its extensionless URL`);
    assert.ok(!loc.includes('Articleship-Masterclass'), `${loc} is a 404`);
  }
});
