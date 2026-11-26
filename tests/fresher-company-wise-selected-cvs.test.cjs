const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { JSDOM } = require('jsdom');

const S = require('../scripts/fresher-company-wise-selected-cvs.js');
// A made-up fixture (three fictional CVs, no real note text or image id): the real data lives in the private bucket.
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/fresher-company-wise-selected-cvs.sample.json'), 'utf8'));
const PAGE_DIR = path.join(__dirname, '../msc-ca-fresher-program/company-wise-selected-cvs');
const HTML = fs.readFileSync(path.join(PAGE_DIR, 'index.html'), 'utf8');
const PREFIX = 'fresher-program-v1/day-2/company-wise-selected-cvs/';
const tick = () => new Promise(r => setTimeout(r, 0));

function fakeClient({ fail = false, json = DATA } = {}) {
    const calls = [];
    return {
        calls,
        storage: {
            from(bucket) {
                return {
                    async createSignedUrls(objects, seconds) {
                        calls.push({ kind: 'batch', bucket, objects, seconds });
                        if (fail) return { data: null, error: { message: 'no' } };
                        return { data: objects.map(o => ({ path: o, signedUrl: `https://izsggdtdiacxdsjjncdq.supabase.co/storage/v1/object/sign/${bucket}/${o}?token=t` })), error: null };
                    },
                    async createSignedUrl() { throw new Error('the gallery signs in batches only'); },
                    async download(object) {
                        calls.push({ kind: 'download', bucket, object });
                        if (fail) return { data: null, error: { message: 'no' } };
                        return { data: { text: async () => JSON.stringify(json) }, error: null };
                    }
                };
            }
        }
    };
}

function page(url) {
    const dom = new JSDOM('<!doctype html><body><div id="scv-app"></div></body>', { url: url || 'https://www.mystudentclub.com/msc-ca-fresher-program/company-wise-selected-cvs/', pretendToBeVisual: true });
    return dom;
}

async function mount(url, client, extra) {
    const dom = page(url);
    const opened = [];
    dom.window.open = () => { const tab = { location: { href: '' }, close() { tab.closed = true; } }; opened.push(tab); return tab; };
    const ctl = await S.start(Object.assign({ document: dom.window.document, window: dom.window, location: dom.window.location, client: client || fakeClient(), bucket: 'fresher-program-resources', prefix: PREFIX, dataFile: 'company-wise-selected-cvs.json' }, extra || {}));
    return { dom, doc: dom.window.document, ctl, opened };
}

// ---------------------------------------------------------------- pure functions

test('filters: company, domain and employer type combine; "others" is every unnamed employer', () => {
    assert.equal(S.filterCvs(DATA, { company: '', domain: '', type: '' }).length, 3);
    assert.equal(S.filterCvs(DATA, { company: 'example-bank-india', domain: '', type: '' }).length, 2);
    assert.deepEqual(S.filterCvs(DATA, { company: 'example-bank-india', domain: 'fr', type: '' }).map(c => c.n), [1]);
    const others = S.filterCvs(DATA, { company: S.OTHER, domain: '', type: '' });
    assert.deepEqual(others.map(c => c.n), [3]);
    assert.equal(S.filterCvs(DATA, { company: 'example-bank-india', domain: '', type: 'corporate' }).length, 0);
});

test('domain filter: matches the job\'s domain, or the domain the CV is built on when the job states none', () => {
    assert.deepEqual(S.filterCvs(DATA, { company: '', domain: 'sa', type: '' }).map(c => c.n), [2]);
    assert.deepEqual(S.filterCvs(DATA, { company: '', domain: 'gst', type: '' }).map(c => c.n), [3]);
    assert.equal(S.inDomain(DATA.cvs[0], 'sa'), false);
    const counts = Object.fromEntries(S.optionsFor(DATA, { company: '', domain: '', type: '' }, 'domain').map(o => [o.key, o.count]));
    assert.deepEqual(counts, { sa: 1, dt: 1, gst: 1, fr: 1 });
});

test('person line: articleship, what the CV is built on, a firm change, attempts, kept on', () => {
    assert.equal(S.personLine(DATA.cvs[1], DATA.labels), 'Articleship: Next-tier firm · CV built on: Statutory Audit · Changed firm during articleship · Final in 2 attempts');
    assert.equal(S.personLine(DATA.cvs[2], DATA.labels), 'Articleship: Mid-size or small CA firm · CV built on: Direct Tax, GST and Indirect Tax · Final in 3 or more attempts · Kept on by the same firm');
    assert.equal(S.tagLine(DATA.cvs[1], DATA.labels), 'Senior Analyst · Global banks and funds, India centres · Joined 2026', 'no domain on the job line when the job states none');
});

test('options: each option counts what it would show beside the other two filters', () => {
    const state = { company: '', domain: 'sa', type: '' };
    const types = S.optionsFor(DATA, state, 'type');
    for (const o of types) assert.equal(o.count, DATA.cvs.filter(c => S.inDomain(c, 'sa') && c.type === o.key).length);
    const companies = S.optionsFor(DATA, state, 'company');
    assert.equal(companies[companies.length - 1].key, S.OTHER);
});

test('URL state: known values kept, unknown dropped, and written back', () => {
    const st = S.stateFromSearch('?company=example-bank-india&domain=nope&type=global-bank', DATA);
    assert.deepEqual(st, { company: 'example-bank-india', domain: '', type: 'global-bank' });
    assert.equal(S.searchFromState(st), '?company=example-bank-india&type=global-bank');
    assert.equal(S.searchFromState({ company: '', domain: '', type: '' }), '');
});

test('rendering escapes every string from the data', () => {
    const evil = JSON.parse(JSON.stringify(DATA));
    evil.cvs[0].company = '<img src=x onerror=alert(1)>';
    evil.cvs[0].notes.s = '"><script>bad()</script>';
    const grid = S.renderGrid(evil, evil.cvs.slice(0, 1));
    const viewer = S.renderViewer(evil, evil.cvs[0], evil.cvs);
    for (const h of [grid, viewer]) { assert.doesNotMatch(h, /<script|<img src=x/); }
});

test('view only: no download link, no direct image link, pictures not draggable', () => {
    const html = S.renderShell(DATA) + S.renderGrid(DATA, DATA.cvs) + DATA.cvs.map(c => S.renderViewer(DATA, c, DATA.cvs)).join('');
    assert.doesNotMatch(html, /\bdownload\b/i);
    assert.doesNotMatch(html, /<a [^>]*href=[^>]*\.(jpg|png|pdf)/i);
    const imgs = html.match(/<img [^>]*>/g);
    assert.ok(imgs.length > 3);
    for (const i of imgs) { assert.match(i, /draggable="false"/); assert.match(i, /data-src="images\//); assert.doesNotMatch(i, / src=/); }
    assert.equal(S.readerUrl('https://izsggdtdiacxdsjjncdq.supabase.co/storage/v1/object/sign/x.pdf?token=t', 'T'), '/ca-resource/?pdf=https%3A%2F%2Fizsggdtdiacxdsjjncdq.supabase.co%2Fstorage%2Fv1%2Fobject%2Fsign%2Fx.pdf%3Ftoken%3Dt&title=T');
    assert.doesNotMatch(S.readerUrl('u', 't'), /dl=/);
});

test('viewer: three notes with their labels, the tags, previous and next', () => {
    const list = DATA.cvs;
    const v = S.renderViewer(DATA, list[1], list);
    for (const lab of [DATA.labels.s, DATA.labels.f, DATA.labels.c]) assert.ok(v.includes(S.esc(lab)));
    assert.ok(v.includes(S.esc(list[1].notes.f)));
    assert.match(v, new RegExp(`data-cv="${list[0].id}"`));
    assert.match(v, new RegExp(`data-cv="${list[2].id}"`));
    assert.ok(v.includes('2 / 3'));
    const first = S.renderViewer(DATA, list[0], list);
    assert.doesNotMatch(first, new RegExp(S.esc(DATA.labels.prev)));
});

test('signing: one batch per screen, under the course folder, 300 seconds, cached', async () => {
    const client = fakeClient();
    let t = 0;
    const src = S.makeSource({ bucket: 'fresher-program-resources', prefix: PREFIX, client, now: () => t });
    const urls = await src.urls(['images/a.jpg', 'images/b.jpg', '../secret', '/abs']);
    assert.deepEqual(Object.keys(urls).sort(), ['images/a.jpg', 'images/b.jpg']);
    assert.equal(client.calls.length, 1);
    assert.deepEqual(client.calls[0].objects, [PREFIX + 'images/a.jpg', PREFIX + 'images/b.jpg']);
    assert.equal(client.calls[0].seconds, 300);
    await src.urls(['images/a.jpg']);
    assert.equal(client.calls.length, 1, 'still fresh: no new call');
    t = 250 * 1000;
    await src.urls(['images/a.jpg']);
    assert.equal(client.calls.length, 2, 're-signed before the link runs out');
});

test('local mode: a filter keeps ?files= in the URL so a reload still finds the local data; never on the live host', async () => {
    const { dom, doc } = await mount('http://localhost:8713/msc-ca-fresher-program/company-wise-selected-cvs/?files=/scratch/scv/', fakeClient(), { location: null, source: S.makeSource({ base: '/scratch/scv/', fetch: async () => ({ ok: true, json: async () => DATA }) }) });
    const sel = doc.querySelector('select[data-filter="company"]');
    sel.value = 'example-bank-india';
    sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    await tick();
    assert.match(dom.window.location.search, /files=%2Fscratch%2Fscv%2F/);
    assert.match(dom.window.location.search, /company=example-bank-india/);
    const live = await mount();
    const sel2 = live.doc.querySelector('select[data-filter="company"]');
    sel2.value = 'example-bank-india';
    sel2.dispatchEvent(new live.dom.window.Event('change', { bubbles: true }));
    await tick();
    assert.doesNotMatch(live.dom.window.location.search, /files=/);
});

test('person line: no "Articleship:" part when the firm type is not printed', () => {
    const cv = Object.assign({}, DATA.cvs[0], { firm: '' });
    assert.equal(S.personLine(cv, DATA.labels), 'Final in the 1st attempt');
});

test('local mode only on localhost with a safe path', () => {
    assert.equal(S.localBase(new URL('http://localhost:8711/x/?files=/scratch/scv')), '/scratch/scv/');
    assert.equal(S.localBase(new URL('https://www.mystudentclub.com/x/?files=/scratch/scv')), null);
    assert.equal(S.localBase(new URL('http://localhost:8711/x/?files=//evil.com/a')), null);
    assert.equal(S.localBase(new URL('http://localhost:8711/x/?files=/a/../b')), null);
});

// ---------------------------------------------------------------- the mounted page

test('page: loads the data from the bucket, draws every card with signed thumbnails and the person line', async () => {
    const client = fakeClient();
    const { doc, ctl } = await mount(null, client);
    assert.ok(ctl);
    assert.equal(client.calls[0].kind, 'download');
    assert.equal(client.calls[0].object, PREFIX + 'company-wise-selected-cvs.json');
    assert.equal(doc.querySelectorAll('.scv-card').length, 3);
    assert.equal(doc.querySelectorAll('.scv-thumb img[src^="https://izsggdtdiacxdsjjncdq.supabase.co/"]').length, 3);
    assert.equal(doc.querySelectorAll('select[data-filter]').length, 3);
    assert.match(doc.querySelector('.scv-count').textContent, /^3 CVs$/);
    assert.equal(doc.querySelectorAll('.scv-card .scv-person').length, 3);
    assert.match(doc.querySelectorAll('.scv-person')[1].textContent, /CV built on: Statutory Audit · Changed firm during articleship · Final in 2 attempts/);
    assert.equal(doc.title, 'Company-wise Selected CVs | My Student Club');
});

test('page: a filter narrows the cards and the URL; clear brings all back', async () => {
    const { dom, doc } = await mount();
    const sel = doc.querySelector('select[data-filter="company"]');
    sel.value = 'example-bank-india';
    sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    await tick();
    assert.equal(doc.querySelectorAll('.scv-card').length, 2);
    assert.match(dom.window.location.search, /company=example-bank-india/);
    assert.equal(doc.querySelector('.scv-clear').hidden, false);
    doc.querySelector('.scv-clear').click();
    await tick(); await tick();
    assert.equal(doc.querySelectorAll('.scv-card').length, 3);
});

test('page: a filter mix with no CV says so', async () => {
    const { doc } = await mount('https://www.mystudentclub.com/msc-ca-fresher-program/company-wise-selected-cvs/?company=example-bank-india&type=corporate');
    assert.equal(doc.querySelectorAll('.scv-card').length, 0);
    assert.ok(doc.querySelector('.scv-none').textContent.includes('Clear one filter'));
});

test('page: tapping a card opens the reader with notes and signed pages; Back closes it', async () => {
    const client = fakeClient();
    const { dom, doc } = await mount(null, client);
    doc.querySelectorAll('.scv-open')[1].click();
    await tick(); await tick();
    const viewer = doc.querySelector('.scv-viewer');
    assert.equal(viewer.hidden, false);
    assert.equal(viewer.querySelectorAll('.scv-note').length, 3);
    const cv = DATA.cvs[1];
    assert.equal(viewer.querySelectorAll('.scv-page img[src]').length, cv.pages.length);
    assert.match(dom.window.location.hash, new RegExp(cv.id));
    viewer.querySelector('.scv-back').click();
    await new Promise(r => setTimeout(r, 60));   // history.back() fires popstate after the click
    assert.equal(doc.querySelector('.scv-viewer').hidden, true);
});

test('reader: tapping a CV page zooms it to 2.5x in its own frame, tapping again fits it back', async () => {
    const { dom, doc } = await mount();
    doc.querySelectorAll('.scv-open')[1].click();
    await tick(); await tick();
    const fig = doc.querySelector('.scv-page');
    const shield = fig.querySelector('.scv-shield');
    assert.ok(doc.querySelector('.scv-zoom-hint').textContent.includes('Tap a page to zoom'));
    assert.equal(shield.tagName, 'BUTTON');
    shield.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, clientX: 10, clientY: 10 }));
    await tick();
    assert.equal(fig.classList.contains('is-zoomed'), true);
    assert.equal(shield.getAttribute('aria-pressed'), 'true');
    assert.equal(doc.querySelector('.scv-viewer').hidden, false, 'zooming does not close or change the CV');
    shield.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    await tick();
    assert.equal(fig.classList.contains('is-zoomed'), false);
    const css = fs.readFileSync(path.join(PAGE_DIR, 'selected-cvs.css'), 'utf8');
    assert.match(css, /\.scv-page\.is-zoomed \.scv-zoom \{ width: 250%; \}/);
    assert.match(css, /\.scv-page\.is-zoomed \{ overflow: auto;/);
});

test('page: a deep link #cv-… opens that CV', async () => {
    const cv = DATA.cvs[2];
    const { doc } = await mount(`https://www.mystudentclub.com/msc-ca-fresher-program/company-wise-selected-cvs/#${cv.id}`);
    assert.equal(doc.querySelector('.scv-viewer').hidden, false);
    assert.ok(doc.querySelector('.scv-vco').textContent === cv.company);
});

test('page: Open as one file signs the PDF and opens the protected reader, never a download', async () => {
    const client = fakeClient();
    const { doc, opened } = await mount(null, client);
    doc.querySelector('.scv-file').click();
    await tick(); await tick();
    const last = client.calls[client.calls.length - 1];
    assert.deepEqual(last.objects, [PREFIX + 'company-wise-selected-cvs.pdf']);
    assert.equal(opened.length, 1);
    assert.match(opened[0].location.href, /^\/ca-resource\/\?pdf=https%3A%2F%2Fizsggdtdiacxdsjjncdq\.supabase\.co%2F/);
    assert.doesNotMatch(opened[0].location.href, /dl=|download/);
});

test('page: no session or a storage error shows one plain line, nothing internal', async () => {
    const { doc, ctl } = await mount(null, fakeClient({ fail: true }));
    assert.equal(ctl, null);
    assert.match(doc.getElementById('scv-app').textContent, /did not load/);
});

// ---------------------------------------------------------------- wiring and the public repo

test('page wiring: fresher programme gate, noindex, Day 2 back link, bucket folder', () => {
    assert.match(HTML, /<html[^>]*data-programme="fresher"/);
    assert.match(HTML, /name="robots" content="noindex, nofollow"/);
    assert.match(HTML, /course=msc-ca-freshers-program&amp;session=3/);
    assert.ok(HTML.indexOf('fresher-programme.js') < HTML.indexOf('articleship-gate.js'));
    assert.match(HTML, /MSCArticleshipGate\.protect\(\)/);
    assert.match(HTML, /bucket: 'fresher-program-resources', prefix: 'fresher-program-v1\/day-2\/company-wise-selected-cvs\/'/);
});

test('public repo: no CV data, image or PDF of this tool is tracked or staged', () => {
    const root = path.join(__dirname, '..');
    let files = '';
    try { files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'msc-ca-fresher-program/company-wise-selected-cvs', 'scripts'], { cwd: root, encoding: 'utf8' }); } catch (_) { return; }
    const ours = files.split('\n').filter(f => /company-wise-selected-cvs/.test(f));
    assert.deepEqual(ours.sort(), ['msc-ca-fresher-program/company-wise-selected-cvs/index.html', 'msc-ca-fresher-program/company-wise-selected-cvs/selected-cvs.css', 'scripts/fresher-company-wise-selected-cvs.js']);
    for (const f of ours) assert.doesNotMatch(fs.readFileSync(path.join(root, f), 'utf8'), /cv-(?!0{7}\d)[0-9a-f]{8}|What got it shortlisted/);
    // the committed fixture is made up: ids cv-0000000N, no real note text
    const sample = fs.readFileSync(path.join(__dirname, 'fixtures/fresher-company-wise-selected-cvs.sample.json'), 'utf8');
    assert.doesNotMatch(sample, /cv-(?!0{7}\d)[0-9a-f]{8}/);
    assert.match(sample, /Made-up note one/);
});
