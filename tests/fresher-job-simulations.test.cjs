// MSC CA Fresher Program: Job Simulations (/msc-ca-fresher-program/job-simulations/), the qualified-CA edition of the
// Work Simulation engine. The engine's own suites (articleship-work-simulation-*.test.cjs) keep the Articleship edition
// as it was; this file checks the fresher edition: its catalogue and world, the level line, its own keys and account
// row, the CV Builder's queue, the completion record (SQL, issue, public page) and the page itself.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { PGlite } = require('@electric-sql/pglite');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'msc-ca-fresher-program', 'job-simulations');
const WS = path.join(ROOT, 'articleship-program', 'work-simulation');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = rel => JSON.parse(read(rel));
const E = require('../articleship-program/work-simulation/js/ws-engine.js');
const S = require('../articleship-program/work-simulation/js/ws-store.js');
const L = require('./articleship-work-simulation-lib.cjs');
const J = require('../scripts/fresher-job-simulations.js');
const V = require('../scripts/fresher-job-simulations-verify.js');
const PROGRAMME = require('../scripts/fresher-programme.js');
const CAT = readJson('msc-ca-fresher-program/job-simulations/data/catalogue.json');
const WORLD = readJson('msc-ca-fresher-program/job-simulations/data/world.json');
const ACAT = readJson('articleship-program/work-simulation/data/catalogue.json');
const DEMO = readJson('tests/fixtures/fresher-demo-level.json');
const plain = value => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const LEVEL_DIR = path.join(APP, 'data', 'levels');
const levelFiles = fs.existsSync(LEVEL_DIR) ? fs.readdirSync(LEVEL_DIR).filter(f => f.endsWith('.json')).sort() : [];

/** A state with sa-1 (and, when asked, sa-2) passed, as the page saves it. */
function passedState(opts) {
    const o = opts || {};
    const s = E.emptyState();
    s.updatedAt = 5;
    s.levels['sa-1'] = { updatedAt: 2, attempts: 1, best: { n: 1, accuracy: 0.92, stars: 3, passed: true, hints: 0, at: Date.UTC(2026, 10, 20, 6), month: 'Nov 2026',
        counts: { inv: 25 }, clause: 'tested 25 sales invoices for occurrence, accuracy and cut-off in a simulated audit; identified 3 cut-off errors of ₹14.2 lakh' } };
    if (o.two) s.levels['sa-2'] = { updatedAt: 4, attempts: 1, best: { n: 1, accuracy: 0.8, stars: 2, passed: true, hints: 0, at: Date.UTC(2026, 11, 2, 6), month: 'Dec 2026',
        counts: {}, clause: 'reconciled the receivables ageing to the trial balance in a simulated audit; computed expected credit loss' } };
    return s;
}
/** The catalogue with sa-1 and sa-2 published (as level builders will publish them). */
function publishedCat(ids) {
    const c = JSON.parse(JSON.stringify(CAT));
    c.levels.forEach(l => { l.published = (ids || ['sa-1', 'sa-2']).includes(l.id); });
    return c;
}

// ---------- catalogue, world, levels ----------

test('catalogue: the programme\'s 18 domains in order with their exact names, Level 1 in all and Level 2 in ten, every word clean', () => {
    assert.deepEqual(L.validateFresherCatalogue(CAT, PROGRAMME.domains), []);
    assert.deepEqual(CAT.domains.map(d => d.id), PROGRAMME.domains.map(d => d.slug));
    assert.equal(CAT.levels.filter(l => l.number === 1).length, 18);
    assert.equal(CAT.levels.filter(l => l.number === 2).length, 10);
    // nothing a student could open before a level builder publishes it
    CAT.levels.filter(l => l.published).forEach(l => assert.ok(levelFiles.includes(l.id + '.json'), l.id + ' is published but has no level file'));
    // every icon is one of the engine's doodles, copied beside the page
    CAT.domains.forEach(d => assert.ok(fs.existsSync(path.join(APP, 'img', 'doodles', d.icon + '.svg')), d.icon));
    fs.readdirSync(path.join(WS, 'img', 'doodles')).forEach(f => assert.deepEqual(fs.readFileSync(path.join(APP, 'img', 'doodles', f)), fs.readFileSync(path.join(WS, 'img', 'doodles', f)), f));
});

test('catalogue: the validator catches a wrong domain order, a missing Level 1, a straight quote and a time out of band', () => {
    const bad = JSON.parse(JSON.stringify(CAT));
    bad.domains.reverse();
    bad.levels[0].minutes = 30;
    bad.levels[1].title = "It's wrong";
    bad.levels = bad.levels.filter(l => l.id !== 'erp-1');
    const errs = L.validateFresherCatalogue(bad, PROGRAMME.domains).join('\n');
    assert.match(errs, /domains must be/);
    assert.match(errs, /minutes out of 60–75/);
    assert.match(errs, /straight quote/);
    assert.match(errs, /erp has no Level 1/);
});

test('world: the fresher world loads and every person, GSTIN and PAN in it is valid', () => {
    assert.equal(WORLD.edition, 'fresher');
    assert.deepEqual(L.validateWorld(WORLD), []);
});

levelFiles.forEach(f => {
    test('level ' + f + ' passes every content check of the fresher edition', () => {
        const level = readJson('msc-ca-fresher-program/job-simulations/data/levels/' + f);
        assert.equal(level.id + '.json', f);
        const r = L.validateLevel(level, { catalogue: CAT, world: WORLD, filesDir: path.join(APP, 'files') });
        assert.deepEqual(r.errors, []);
    });
});

test('the fresher demo level passes the fresher checks and is never in the catalogue; the validator holds a level to the fresher rules', () => {
    assert.deepEqual(L.validateLevel(DEMO, { world: WORLD, fixture: true, edition: 'fresher' }).errors, []);
    assert.ok(!CAT.levels.find(l => l.id === DEMO.id));
    const bad = JSON.parse(JSON.stringify(DEMO));
    bad.minutes = 30;
    bad.earned.clause = 'audited {bills} bills and managed the closing';
    bad.earned.fallback = 'vouched {bills} bills';
    const errs = L.validateLevel(bad, { world: WORLD, fixture: true, edition: 'fresher' }).errors.join('\n');
    assert.match(errs, /Level 1 shows 60–75 minutes/);
    assert.match(errs, /clause must start with prepared, tested, reconciled, computed, drafted, identified or documented/);
    assert.match(errs, /clause uses “managed”/);
    // the same level read as an Articleship level is held to that edition's rules, as before
    assert.match(L.validateLevel(DEMO, { world: WORLD, fixture: true }).errors.join('\n'), /unknown domain sa|minutes/);
});

// ---------- the line ----------

test('line: "<Domain> Job Simulation, Level N | My Student Club | <Mon YYYY>: …" from the student\'s own clause', () => {
    const s = passedState();
    const meta = E.levelMeta(CAT, 'sa-1');
    const line = E.levelLine(CAT, meta, s.levels['sa-1'].best);
    assert.equal(line, 'Statutory Audit Job Simulation, Level 1 | My Student Club | Nov 2026: Tested 25 sales invoices for occurrence, accuracy and cut-off in a simulated audit; identified 3 cut-off errors of ₹14.2 lakh');
    assert.match(line, /simulation/i);
    // the domain's line is its highest level passed; nothing to pick
    const c = publishedCat();
    assert.equal(E.domainLine(c, s, 'sa', false), line);
    const s2 = passedState({ two: true });
    assert.deepEqual(E.cvPicks(c, s2, 'sa', false), ['sa-2']);
    assert.match(E.domainLine(c, s2, 'sa', false), /^Statutory Audit Job Simulation, Level 2 \| My Student Club \| Dec 2026: Reconciled the receivables ageing/);
    // an unpublished level gives no line
    assert.equal(E.domainLine(publishedCat([]), s, 'sa', false), null);
    // the Articleship line is unchanged
    assert.equal(E.buildLine('Statutory Audit Work Simulation', 'Nov 2026', 'vouched 20 bills'), 'Statutory Audit Work Simulation, MSC Articleship Program | Nov 2026: Vouched 20 bills');
    assert.equal(E.editionOf(ACAT), null);
    assert.equal(E.levelLines(ACAT), false);
    assert.equal(E.linePrefix('X'), 'X, MSC Articleship Program');
});

test('state: completion records are kept and merged (newest wins); a state without them is as before', () => {
    const a = passedState();
    assert.equal('records' in E.normalizeState(a), false);
    a.records = { 'sa-1': { id: 'a1b2c3d4e5f6', name: 'Mrunal Kher', on: '2026-11-20', at: 10 }, 'bad': { id: 'X!' } };
    const n = E.normalizeState(a);
    assert.deepEqual(Object.keys(n.records), ['sa-1']);
    const b = passedState();
    b.records = { 'sa-1': { id: 'a1b2c3d4e5f6', name: 'Mrunal S Kher', on: '2026-11-20', at: 20 } };
    assert.equal(E.mergeStates(a, b).records['sa-1'].name, 'Mrunal S Kher');
    assert.equal(E.mergeStates(b, a).records['sa-1'].name, 'Mrunal S Kher');
});

// ---------- the store: its own keys ----------

function memoryStorage(init) {
    const m = new Map(Object.entries(init || {}));
    return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
const ED = J.edition({ programme: PROGRAMME, location: { hostname: 'www.mystudentclub.com', origin: 'https://www.mystudentclub.com' } });

test('store: the fresher edition keeps its own keys and tool, and never touches the Articleship page\'s', async () => {
    const storage = memoryStorage({ 'msc-articleship:work-simulation': '{"v":1,"levels":{"sa-1":{}}}', 'msc-articleship:my-domain': 'gst' });
    const store = S.createStore({ storage, global: {}, edition: ED.store, now: () => 7 });
    assert.equal(store.TOOL, 'job-simulations');
    assert.deepEqual(plain(store.KEYS), { state: 'msc-fresher:job-simulations', domain: 'msc-fresher:my-domain', cv: 'cv_maker_data', queue: 'msc-fresher:cv-import' });
    store.save(passedState());
    assert.ok(storage.getItem('msc-fresher:job-simulations'));
    assert.equal(storage.getItem('msc-articleship:work-simulation'), '{"v":1,"levels":{"sa-1":{}}}');
    assert.equal(await store.setDomain('statutory-audit'), null, 'an Articleship domain id is not a programme domain');
    assert.equal(await store.setDomain('fpa'), 'fpa');
    assert.equal(storage.getItem('msc-articleship:my-domain'), 'gst');
    // the Articleship store as before
    const a = S.createStore({ storage, global: {} });
    assert.equal(a.TOOL, 'work-simulation');
    assert.equal(a.KEYS.state, 'msc-articleship:work-simulation');
});

test('Add to my CV: the queue item is the CV Builder\'s { domain, title, line, month, at }, one per domain, and cv_maker_data is never written', async () => {
    const storage = memoryStorage({ cv_maker_data: '{"name":"x"}' });
    const store = S.createStore({ storage, global: {}, edition: ED.store, now: () => 11 });
    const res = await store.addCvLine({ domain: 'sa', cvName: 'Statutory Audit Job Simulation', line: 'Tested 25 sales invoices in a simulated audit.',
        extra: { title: 'Statutory Audit Job Simulation, Level 1', month: 'Nov 2026', full: 'Statutory Audit Job Simulation, Level 1 | My Student Club | Nov 2026: Tested 25 sales invoices in a simulated audit', level: 'sa-1' } });
    assert.equal(res.cv, 'added');
    const q = JSON.parse(storage.getItem('msc-fresher:cv-import'));
    assert.equal(q.length, 1);
    assert.deepEqual(plain(q[0]), { source: 'job-simulations', domain: 'sa', line: 'Tested 25 sales invoices in a simulated audit.', at: 11,
        title: 'Statutory Audit Job Simulation, Level 1', month: 'Nov 2026',
        full: 'Statutory Audit Job Simulation, Level 1 | My Student Club | Nov 2026: Tested 25 sales invoices in a simulated audit', level: 'sa-1' });
    await store.addCvLine({ domain: 'sa', cvName: 'Statutory Audit Job Simulation', line: 'Reconciled the ageing in a simulated audit.', extra: { title: 'Statutory Audit Job Simulation, Level 2', month: 'Dec 2026' } });
    assert.deepEqual(JSON.parse(storage.getItem('msc-fresher:cv-import')).map(x => x.title), ['Statutory Audit Job Simulation, Level 2'], 'Level 2 replaces Level 1');
    assert.equal(storage.getItem('cv_maker_data'), '{"name":"x"}');
});

test('the CV Builder\'s import contract: a queued item becomes one project titled with the level, the clause as its first line, "simulation" in both', () => {
    // The fresher CV Builder (row 2.1, scripts/fresher-cv-builder.js importSimulationLines) reads { domain, title, line, month }:
    // title → project title, line → first bullet (a line without "simulation" gets "(simulation)"), domain → the domain check.
    const item = J.cvItem(E, publishedCat(), passedState(), 'sa', 3);
    assert.deepEqual(plain(item), { domain: 'sa', title: 'Statutory Audit Job Simulation, Level 1',
        line: 'Tested 25 sales invoices for occurrence, accuracy and cut-off in a simulated audit; identified 3 cut-off errors of ₹14.2 lakh.',
        month: 'Nov 2026', at: 3, full: E.domainLine(publishedCat(), passedState(), 'sa', false), level: 'sa-1' });
    assert.match(item.title, /simulation/i);
    assert.match(item.line, /simulat/i);
    assert.match(item.line, /^(Prepared|Tested|Reconciled|Computed|Drafted|Identified|Documented) /);
    const withRec = passedState(); withRec.records = { 'sa-1': { id: 'a1b2c3d4e5f6', name: 'Mrunal Kher', on: '2026-11-20', at: 1 } };
    assert.equal(J.cvItem(E, publishedCat(), withRec, 'sa', 3).verify, 'https://www.mystudentclub.com/msc-ca-fresher-program/job-simulations/verify/?r=a1b2c3d4e5f6');
});

// ---------- MSCProgress over the shared progress engine (account row "fresher-job-simulations") ----------

function bridgePage(options) {
    const opts = options || {};
    const dom = new JSDOM('<!doctype html><html data-programme="fresher"><body></body></html>', { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/job-simulations/', runScripts: 'outside-only' });
    const win = dom.window;
    win.fetch = url => {
        const file = path.join(APP, new URL(url, win.location.href).pathname.replace('/msc-ca-fresher-program/job-simulations/', ''));
        return Promise.resolve(fs.existsSync(file) ? { ok: true, json: () => Promise.resolve(JSON.parse(fs.readFileSync(file, 'utf8'))) } : { ok: false });
    };
    if (opts.catalogue) win.__cat = opts.catalogue;
    for (const file of ['scripts/fresher-programme.js', 'scripts/articleship-progress.js', 'scripts/fresher-job-simulations.js', 'articleship-program/work-simulation/js/ws-engine.js']) {
        win.eval(read(file));
    }
    return win;
}

test('MSCProgress: the page saves as tool "job-simulations" (account row fresher-job-simulations), with the earned lines and the CV queue', async () => {
    const win = bridgePage();
    assert.equal(win.MSCWSEdition.id, 'fresher');
    assert.equal(win.MSCWSEdition.store.domainIds.length, 18);
    const P = win.MSCArticleshipProgress;
    assert.equal(P.storageKey('job-simulations'), 'msc.fresher.job-simulations');
    const bridge = J.create({ progress: P, engine: () => E, catalogue: () => Promise.resolve(publishedCat()) });
    assert.equal(await bridge.load('job-simulations'), null);
    const s = passedState();
    const line = E.domainLine(publishedCat(), s, 'sa', false);
    s.cv.sa = { picks: [], addedLine: line, addedAt: 4, updatedAt: 4 };
    assert.equal(await bridge.save('job-simulations', s), true);
    const saved = JSON.parse(win.localStorage.getItem('msc.fresher.job-simulations'));
    assert.deepEqual(plain(saved.data.earned), [{ domain: 'sa', line }]);
    assert.deepEqual(saved.data.cvQueue.map(x => [x.domain, x.title, x.month]), [['sa', 'Statutory Audit Job Simulation, Level 1', 'Nov 2026']]);
    assert.deepEqual(plain(E.normalizeState(await bridge.load('job-simulations'))), plain(E.normalizeState(s)));
    assert.equal(win.localStorage.getItem('msc.articleship.work-simulation'), null, 'the Articleship row is not touched');
    // the CV Builder's stage reads exactly this shape from the account row (progress.open('job-simulations').get().cvQueue)
    const q = P.open('job-simulations', { defaults: {} }).get().cvQueue;
    q.forEach(item => ['domain', 'title', 'line', 'month', 'at'].forEach(k => assert.ok(k in item, k)));
    // a line sent with Add to my CV arrives before the next save; a later save keeps it
    assert.equal(bridge.addCvLine({ domain: 'gst', title: 'GST and Indirect Tax Job Simulation, Level 1', line: 'Reconciled 2B in a simulation.', month: 'Dec 2026', at: 9 }), true);
    await bridge.save('job-simulations', s);
    assert.deepEqual(plain(P.open('job-simulations', { defaults: {} }).get().cvQueue.map(x => x.domain)), ['sa', 'gst']);
});

test('record: issue sends the progress first, then calls the issue function; the link is on www; a failure rejects', async () => {
    const calls = [];
    const fakeClient = { rpc: (fn, args) => { calls.push(['rpc', fn, args]); return Promise.resolve({ data: [{ id: 'a1b2c3d4e5f6', passed_on: '2026-11-20' }], error: null }); } };
    const g = globalThis;
    const had = g.MSCProgress;
    g.MSCProgress = { flush: () => { calls.push(['flush']); return Promise.resolve(true); } };
    try {
        const ed = J.edition({ programme: PROGRAMME, client: () => fakeClient, location: { hostname: 'mobile.mystudentclub.com', origin: 'https://mobile.mystudentclub.com' } });
        assert.deepEqual(await ed.issueRecord('sa-1', 'Mrunal Kher'), { id: 'a1b2c3d4e5f6', on: '2026-11-20' });
        assert.deepEqual(calls, [['flush'], ['rpc', 'fresher_simulation_record_issue', { p_level: 'sa-1', p_name: 'Mrunal Kher' }]]);
        assert.equal(ed.recordUrl('a1b2c3d4e5f6'), 'https://www.mystudentclub.com/msc-ca-fresher-program/job-simulations/verify/?r=a1b2c3d4e5f6');
        const local = J.edition({ programme: PROGRAMME, location: { hostname: '127.0.0.1', origin: 'http://127.0.0.1:8765' } });
        assert.match(local.recordUrl('a1b2c3d4e5f6'), /^http:\/\/127\.0\.0\.1:8765\//);
        const failing = J.edition({ programme: PROGRAMME, client: () => ({ rpc: () => Promise.resolve({ data: null, error: { message: 'not passed' } }) }) });
        await assert.rejects(failing.issueRecord('sa-1', 'Mrunal Kher'));
        const none = J.edition({ programme: PROGRAMME, client: () => null });
        await assert.rejects(none.issueRecord('sa-1', 'Mrunal Kher'));
        const named = J.edition({ client: () => ({ rpc() {}, auth: { getSession: () => Promise.resolve({ data: { session: { user: { user_metadata: { full_name: ' Mrunal Kher ' } } } } }) } }) });
        assert.equal(await named.profileName(), 'Mrunal Kher');
    } finally { g.MSCProgress = had; }
});

// ---------- the public record page ----------

test('record page: shows the name, the simulation and level, the date and what the level involved, and nothing else', () => {
    const html = V.render(CAT, { name: 'Mrunal <b>Kher</b>', level_id: 'sa-1', passed_on: '2026-11-20' }, 'ok');
    const dom = new JSDOM('<div id="r">' + html + '</div>');
    const rows = [...dom.window.document.querySelectorAll('.cf-row')].map(r => [r.querySelector('dt').textContent, r.querySelector('dd').textContent]);
    assert.deepEqual(rows, [
        ['Name', 'Mrunal <b>Kher</b>'],
        ['Simulation', 'Statutory Audit Job Simulation, Level 1: Revenue: test of details and cut-off'],
        ['Passed on', '20 November 2026'],
        ['What the level involved', CAT.levels.find(l => l.id === 'sa-1').involved]
    ]);
    const text = dom.window.document.body.textContent;
    assert.ok(!/%|star|score|hint|attempt/i.test(text), 'no score, stars, hints or attempts');
    assert.equal(dom.window.document.querySelectorAll('b').length, 0, 'a name is text, never markup');
    assert.match(V.render(CAT, null, 'missing'), /This record is not here/);
    assert.match(V.render(CAT, null, 'error'), /did not open/);
    assert.match(V.render(CAT, { name: 'X Y', level_id: 'zz-9', passed_on: '2026-11-20' }, 'ok'), /This record is not here/);
    assert.equal(V.parseId('?r=A1B2C3D4E5F6'), 'a1b2c3d4e5f6');
    assert.equal(V.parseId('?r=a1b2'), null);
    assert.equal(V.parseId('?r=a1b2c3d4e5f6x'), null);
    assert.equal(V.formatDate('2026-03-01'), '1 March 2026');
});

test('record page: open to anyone (no gate, no sign-in), noindex, the site\'s own scripts only; run() asks for one id', async () => {
    const html = read('msc-ca-fresher-program/job-simulations/verify/index.html');
    assert.ok(!/articleship-gate|protect\(/.test(html), 'no gate');
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
    const srcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(srcs, ['/scripts/supabase.js', '/scripts/supabase-init.js', '/scripts/fresher-job-simulations-verify.js']);
    srcs.forEach(src => assert.ok(fs.existsSync(path.join(ROOT, src)), src));
    assert.ok(!/(src|href)="(https?:)?\/\/(?!www\.mystudentclub\.com)/.test(html), 'no other host');
    const dom = new JSDOM('<div id="record"></div>');
    const asked = [];
    const client = { rpc: (fn, args) => { asked.push([fn, args]); return Promise.resolve({ data: [{ name: 'Mrunal Kher', level_id: 'gst-1', passed_on: '2026-12-01' }], error: null }); } };
    const state = await V.run({ document: dom.window.document, search: '?r=a1b2c3d4e5f6', client, fetchJson: () => Promise.resolve(CAT) });
    assert.equal(state, 'ok');
    assert.deepEqual(asked, [['fresher_simulation_record', { p_id: 'a1b2c3d4e5f6' }]]);
    assert.match(dom.window.document.body.textContent, /GST and Indirect Tax Job Simulation, Level 1/);
    const dom2 = new JSDOM('<div id="record"></div>');
    assert.equal(await V.run({ document: dom2.window.document, search: '?r=bad', client, fetchJson: () => Promise.resolve(CAT) }), 'missing');
    assert.equal(asked.length, 1, 'a bad id never reaches the database');
});

// ---------- the SQL (PGlite) ----------

let db;
after(async () => { if (db) await db.close(); });
const UA = '30000000-0000-4000-8000-00000000000a';
const UB = '30000000-0000-4000-8000-00000000000b';
async function as(role, user = '') {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
    await db.exec(`set role ${role}`);
}

test('SQL: runs twice; a record is issued only to an enrolled student with a pass; the public read gives name, level and date only', async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create schema auth;
        create table auth.users(id uuid primary key, email text);
        create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
        grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
        grant usage on schema public to anon, authenticated;
        create table public.enrollment(uuid text, course text);
        insert into auth.users values ('${UA}', 'a@example.test'), ('${UB}', 'b@example.test');
        insert into public.enrollment values ('${UA}', 'msc-ca-freshers-program'), ('${UB}', 'msc-articleship-program');`);
    await db.exec(read('supabase/migrations/202610200001_articleship_tool_progress.sql'));
    const mig = read('supabase/migrations/202611260001_fresher_job_simulation_records.sql');
    await db.exec(mig);
    await db.exec(mig);
    const issue = (level, name) => db.query('select * from public.fresher_simulation_record_issue($1, $2)', [level, name]);
    // a student saves progress with a pass of sa-1 (the page's own row)
    const at = Date.UTC(2026, 10, 20, 20, 0);   // 21 Nov 2026, 1:30 am in India
    const data = JSON.stringify({ levels: { 'sa-1': { best: { passed: true, at, stars: 3 } }, 'gst-1': { best: { passed: false, at } } } });
    await as('authenticated', UA);
    await db.query("insert into public.articleship_tool_progress(tool, data) values ('fresher-job-simulations', $1::jsonb)", [data]);
    await assert.rejects(issue('gst-1', 'Mrunal Kher'), /not passed/);
    await assert.rejects(issue('dt-1', 'Mrunal Kher'), /not passed/);
    await assert.rejects(issue('sa-1', 'R'), /name/);
    await assert.rejects(issue('sa-1', 'Mrunal <script>'), /name/);
    await assert.rejects(issue('../x', 'Mrunal Kher'), /Unknown level/);
    const first = (await issue('sa-1', '  Mrunal   Kher ')).rows[0];
    assert.match(first.id, /^[a-f0-9]{12}$/);
    assert.equal(first.passed_on.toISOString().slice(0, 10), '2026-11-21', 'the pass date in India');
    const again = (await issue('sa-1', 'Mrunal S. Kher')).rows[0];
    assert.equal(again.id, first.id, 'one record per student and level; a new name keeps the link');
    assert.equal((await db.query('select count(*)::int as n from public.fresher_simulation_records')).rows[0].n, 1, 'own row readable');
    await assert.rejects(db.query("insert into public.fresher_simulation_records values ('aaaaaaaaaaaa', '" + UA + "', 'sa-2', 'Mrunal Kher', '2026-11-21')"), /permission denied/);
    // not enrolled in the fresher programme (an Articleship enrolment does not count)
    await as('authenticated', UB);
    await db.query("insert into public.articleship_tool_progress(tool, data) values ('fresher-job-simulations', $1::jsonb)", [data]);
    await assert.rejects(issue('sa-1', 'Devraj Rao'), /Not enrolled/);
    assert.equal((await db.query('select count(*)::int as n from public.fresher_simulation_records')).rows[0].n, 0, 'another student\'s record is not readable');
    // anyone reads one record by its id: three fields, no list
    await as('anon');
    const pub = await db.query('select * from public.fresher_simulation_record($1)', [first.id]);
    assert.deepEqual(pub.fields.map(f => f.name), ['name', 'level_id', 'passed_on']);
    assert.equal(pub.rows[0].name, 'Mrunal S. Kher');
    assert.equal(pub.rows[0].level_id, 'sa-1');
    assert.equal((await db.query('select * from public.fresher_simulation_record($1)', ['%'])).rows.length, 0);
    await assert.rejects(db.query('select * from public.fresher_simulation_records'), /permission denied/);
    await assert.rejects(issue('sa-1', 'Mrunal Kher'), /permission denied|Sign in/);
    await db.exec('reset role');
});

// ---------- the page ----------

test('page: the fresher gate and the shared engine, its own data, nothing from another host, the CV Builder\'s fresher stage', () => {
    const html = read('msc-ca-fresher-program/job-simulations/index.html');
    const srcs = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(srcs, ['/scripts/supabase.js', '/scripts/supabase-init.js', '/scripts/fresher-programme.js', '/scripts/articleship-gate.js',
        '/scripts/articleship-progress.js', '/scripts/fresher-job-simulations.js', '/articleship-program/work-simulation/js/ws-engine.js',
        '/articleship-program/work-simulation/js/ws-docs.js', '/articleship-program/work-simulation/js/ws-store.js', '/articleship-program/work-simulation/js/ws-ui.js']);
    srcs.forEach(src => assert.ok(fs.existsSync(path.join(ROOT, src)), src));
    [...html.matchAll(/<link[^>]+href="([^"?]+)/g)].map(m => m[1]).forEach(href => assert.ok(fs.existsSync(href.startsWith('/') ? path.join(ROOT, href) : path.join(APP, href)), href));
    assert.match(html, /<html[^>]* class="ap-gated"[^>]* data-programme="fresher"/);
    assert.match(html, /MSCArticleshipGate\.protect\(\{ programme: 'fresher' \}\)/);
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
    assert.equal(html.match(/data-cv-builder="([^"]+)"/)[1], '/cv-builder/?stage=fresher');
    assert.ok(!/(src|href)="(https?:)?\/\//.test(html), 'no other host');
    const G = require('../scripts/articleship-gate.js');
    assert.equal(G.decide({ user: { id: 'u' }, courses: ['msc-ca-freshers-program'] }, G.PROGRAMMES.fresher), 'allow');
    assert.equal(G.decide({ user: { id: 'u' }, courses: ['msc-articleship-program'] }, G.PROGRAMMES.fresher), 'enrol');
});

/** Boots the real page in JSDOM: the site scripts (signed out, localhost), the engine, data served from the repo. */
async function bootPage(options) {
    const opts = options || {};
    const vc = new VirtualConsole();
    const errors = [];
    vc.on('jsdomError', e => errors.push(String(e && e.message)));
    vc.on('error', e => errors.push(String(e)));
    const html = read('msc-ca-fresher-program/job-simulations/index.html').replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, '').replace(/<script>[^<]*<\/script>/g, '');
    const dom = new JSDOM(html, { url: 'http://127.0.0.1:8713/msc-ca-fresher-program/job-simulations/' + (opts.search || '') + (opts.hash || ''), runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
    const win = dom.window;
    Object.entries(opts.storage || {}).forEach(([k, v]) => win.localStorage.setItem(k, v));
    win.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
    win.scrollTo = () => {};
    if (!win.CSS) win.CSS = { escape: s => String(s) };
    win.HTMLElement.prototype.scrollIntoView = function () {};
    const cat = opts.catalogue || CAT;
    win.fetch = url => {
        const u = new URL(url, win.location.href);
        let body = null;
        if (u.pathname.endsWith('/data/catalogue.json')) body = JSON.stringify(cat);
        else if (opts.levels && /\/data\/levels\/([\w-]+)\.json$/.test(u.pathname)) { const id = RegExp.$1; if (opts.levels[id]) body = JSON.stringify(opts.levels[id]); }
        else {
            const f = u.pathname.startsWith('/articleship-program/') ? path.join(ROOT, u.pathname) : path.join(APP, u.pathname.replace('/msc-ca-fresher-program/job-simulations/', ''));
            if (fs.existsSync(f) && fs.statSync(f).isFile()) body = fs.readFileSync(f, 'utf8');
        }
        return Promise.resolve(body === null ? { ok: false, status: 404, json: () => Promise.reject(new Error('404')), text: () => Promise.resolve('') }
            : { ok: true, status: 200, json: () => Promise.resolve(JSON.parse(body)), text: () => Promise.resolve(body) });
    };
    if (opts.edition) win.MSCWSEdition = opts.edition(win);
    for (const file of ['scripts/fresher-programme.js', 'scripts/articleship-progress.js', 'scripts/fresher-job-simulations.js',
        'articleship-program/work-simulation/js/ws-engine.js', 'articleship-program/work-simulation/js/ws-docs.js',
        'articleship-program/work-simulation/js/ws-store.js', 'articleship-program/work-simulation/js/ws-ui.js']) {
        win.eval(read(file));
    }
    for (let i = 0; i < 40 && !win.document.querySelector('.page'); i++) await sleep(25);
    await sleep(60);
    return { win, doc: win.document, errors };
}
const go = async (win, hash) => { win.location.hash = hash; await sleep(120); };
const INTERNAL = /\b(sa|ia|ra|fo|dt|tp|mt|gst|fr|fpa|cr|fdd|val|ib|er|fa|mc|erp)-[12]\b|\bS\.\d\d\b|demo-fresher|coming soon|preview/i;

test('page: the hub lists only published levels, the programme\'s domains in order with my domain first, each level with its time and stars', async () => {
    const { win, doc, errors } = await bootPage({ catalogue: publishedCat(['sa-1', 'sa-2', 'gst-1']),
        storage: { 'msc-fresher:job-simulations': JSON.stringify(passedState()), 'msc-fresher:my-domain': 'gst' } });
    assert.equal(doc.title, 'Job Simulations | MSC CA Fresher Program');
    const cards = [...doc.querySelectorAll('.dcard')];
    assert.deepEqual(cards.map(c => c.querySelector('.d-name').textContent), ['GST and Indirect Tax', 'Statutory Audit'], 'two domains, my domain first');
    const sa = cards[1];
    assert.deepEqual([...sa.querySelectorAll('.lv-n')].map(x => x.textContent), ['Level 1', 'Level 2']);
    assert.match(sa.textContent, /70 min.*Passed/);
    assert.match(sa.textContent, /105 min/);
    assert.ok(sa.querySelector('.stars'), 'the stars earned');
    assert.match(doc.querySelector('.hero .quote').textContent, /first-year work of a domain/);
    assert.ok(!INTERNAL.test(doc.querySelector('main').textContent), doc.querySelector('main').textContent.match(INTERNAL));
    // a level that is not published does not open, even by its address
    await go(win, '#/l/dt-1');
    assert.match(doc.querySelector('main').textContent, /This page is not here/);
    await go(win, '#/d/sa');
    assert.deepEqual([...doc.querySelectorAll('.level-list .lrow .t')].map(t => t.textContent), ['Level 1: Revenue: test of details and cut-off', 'Level 2: Receivables, confirmations, expected credit loss and the report']);
    assert.ok(!doc.querySelector('.stage-map'), 'no engagement map in this edition');
    assert.deepEqual(errors, []);
    win.close();
});

test('page: My CV lines shows the level line with Add to my CV; Add queues the CV Builder\'s item; the done screen offers the completion record', async () => {
    const issued = [];
    const levels = { 'sa-1': Object.assign(JSON.parse(JSON.stringify(DEMO)), { id: 'sa-1', title: 'Revenue: test of details and cut-off' }) };
    const s = passedState();
    // the review needs the passed attempt's answers: the key, as a student who got everything right
    s.levels['sa-1'].best.answers = L.keyAnswers(levels['sa-1']);
    s.levels['sa-1'].attempt = { n: 1, answers: s.levels['sa-1'].best.answers, hints: {}, startedAt: 1, submittedAt: 2, result: { accuracy: 0.92, stars: 3, passed: true, hints: 0, tasks: {} } };
    const { win, doc, errors } = await bootPage({ catalogue: publishedCat(['sa-1']), levels, storage: { 'msc-fresher:job-simulations': JSON.stringify(s) },
        edition: w => Object.assign(J.edition({ programme: PROGRAMME, location: w.location }), {
            issueRecord: (id, name) => { issued.push([id, name]); return Promise.resolve({ id: 'a1b2c3d4e5f6', on: '2026-11-20' }); },
            profileName: () => Promise.resolve('Mrunal Kher')
        }) });
    await go(win, '#/cv');
    const line = doc.querySelector('.cvcard .line-text').textContent;
    assert.match(line, /^Statutory Audit Job Simulation, Level 1 \| My Student Club \| Nov 2026: Tested 25 sales invoices/);
    assert.match(doc.querySelector('.lead').textContent, /Projects and Job Simulations, never under Work Experience/);
    assert.ok(!doc.querySelector('.cv-picks'), 'nothing to pick');
    doc.querySelector('[data-act="add-cv"]').click();
    await sleep(150);
    const q = JSON.parse(win.localStorage.getItem('msc-fresher:cv-import'));
    assert.equal(q.length, 1);
    assert.equal(q[0].domain, 'sa');
    assert.equal(q[0].title, 'Statutory Audit Job Simulation, Level 1');
    assert.match(q[0].line, /^Tested 25 sales invoices .*\.$/);
    assert.equal(q[0].month, 'Nov 2026');
    assert.equal(q[0].full, line);
    assert.equal(win.localStorage.getItem('cv_maker_data'), null);
    // the done screen: the line, the record, the two interview questions
    await go(win, '#/l/sa-1/done');
    for (let i = 0; i < 20 && !doc.querySelector('#record'); i++) await sleep(50);
    const rec = doc.querySelector('#record');
    assert.ok(rec, 'the completion record card');
    assert.equal(doc.querySelector('#rec-name').value, 'Mrunal Kher', 'the account\'s name, to change if needed');
    rec.querySelector('[data-act="make-record"]').click();
    await sleep(200);
    assert.deepEqual(issued, [['sa-1', 'Mrunal Kher']]);
    assert.match(doc.querySelector('#record').textContent, /127\.0\.0\.1:8713\/msc-ca-fresher-program\/job-simulations\/verify\/\?r=a1b2c3d4e5f6/);
    assert.equal(JSON.parse(win.localStorage.getItem('msc-fresher:job-simulations')).records['sa-1'].id, 'a1b2c3d4e5f6');
    assert.equal(doc.querySelectorAll('.qa').length, 2, 'two interview questions');
    // the work sample carries the programme, the line and the record
    await go(win, '#/l/sa-1/sample');
    const sheet = doc.querySelector('#sheet').textContent;
    assert.match(sheet, /MSC CA Fresher Program \| Job Simulation work sample/);
    assert.match(sheet, /Completion record.*verify\/\?r=a1b2c3d4e5f6/);
    assert.ok(!/Articleship/.test(doc.querySelector('main').textContent));
    assert.deepEqual(errors, []);
    win.close();
});

test('page: ?preview=1 opens an unpublished level only on a test host', () => {
    const src = read('articleship-program/work-simulation/js/ws-ui.js');
    const line = src.slice(src.indexOf('var PREVIEW'), src.indexOf(';', src.indexOf('var PREVIEW')));
    assert.ok(line.includes('!window.MSCWSEdition ||'), 'the Articleship edition keeps its preview');
    const host = /\/(\^[^/]+)\/\.test\(location\.hostname\)/.exec(line);
    assert.ok(host, line);
    const re = new RegExp(host[1].replace(/\\\\/g, '\\'));
    ['localhost', '127.0.0.1', 'feature-x.mystudentclub.pages.dev'].forEach(h => assert.ok(re.test(h), h));
    ['www.mystudentclub.com', 'mobile.mystudentclub.com', 'pages.dev.evil.com'].forEach(h => assert.ok(!re.test(h), h));
});
