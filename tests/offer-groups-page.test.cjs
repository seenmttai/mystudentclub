// /offer-groups and /admin-offer-groups in jsdom: status screens, the form, the one-time warning, the request sent to
// the offer-verify Worker, and that only WhatsApp links reach the page.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const jsdom = require('jsdom');

const doms = [];
class JSDOM extends jsdom.JSDOM { constructor(...a) { super(...a); doms.push(this); } }
after(() => doms.forEach((d) => d.window.close())); // stops their timers

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const pageJs = read('scripts/offer-ui.js') + read('scripts/offer-groups.js');
const adminJs = pageJs + read('scripts/admin-offer-groups.js'); // the admin page loads all three
const companies = JSON.parse(fs.readFileSync(path.join(root, 'assets/data/offer-companies.json'), 'utf8'));
const categories = JSON.parse(fs.readFileSync(path.join(root, 'categories.json'), 'utf8'));
const core = require(path.join(root, 'scripts/offer-groups.js'));
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 2000) { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out'); await wait(5); } }

const USER = { id: 'u1', user_metadata: { full_name: 'Asha Verma' } };
const OPEN = { signed_in: true, banned: false, claim: null, groups: [], has_company_group: false, rejected_today: 0, rejected_total: 0 };
const GROUPS = [
  { kind: 'company_city', title: 'Deloitte Gurgaon IT', url: 'https://chat.whatsapp.com/AbCdEf1234567890', company: 'Deloitte', city: 'Gurgaon' },
  { kind: 'general', title: 'Bad link', url: 'javascript:alert(1)' },
  { kind: 'general', title: 'MSCIT <b>students</b>', url: 'https://chat.whatsapp.com/Zyxwvu0987654321?mode=gi_t' },
];

function page({ session = { access_token: 'tok', user: USER }, status = OPEN, verify, profileName = 'Asha Verma', insights = null, saveError = null, firms = [] } = {}) {
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'offer-groups.html'), 'utf8'), { url: 'https://www.mystudentclub.com/offer-groups', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const sent = [];
  const saved = [];
  w.MSC_OFFER_GROUPS_MANUAL = true;
  w.eval(pageJs);
  const client = {
    auth: { getSession: async () => ({ data: { session } }) },
    rpc: async (fn, args) => {
      if (fn === 'my_offer_status') return { data: status, error: null };
      if (fn === 'search_firms') return { data: firms, error: null };
      if (fn === 'my_offer_insights') return { data: insights, error: null };
      if (fn === 'save_offer_insights') { saved.push(args); return saveError ? { data: null, error: { message: saveError } } : { data: { ok: true }, error: null }; }
      return { data: null, error: { message: 'nope' } };
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { profile: { name: profileName } } }) }) }) }),
  };
  const fetch = async (url, init) => {
    if (url === '/assets/data/offer-companies.json') return { ok: true, json: async () => companies };
    if (url === '/assets/data/offer-domains.json') return { ok: true, json: async () => categories };
    sent.push({ url, init, body: JSON.parse(init.body) });
    const r = typeof verify === 'function' ? verify(JSON.parse(init.body)) : verify;
    return { ok: true, json: async () => r };
  };
  const prepareFile = async (file, password) => {
    if (/docx$/.test(file.name)) throw new Error('Word files: save as PDF first.');
    if (file.name === 'locked.pdf' && password !== 'PAN123') throw new w.MSCOfferGroups.PasswordNeeded(!!password);
    return { pages: ['QUFB'.repeat(400)], text: 'Dear Asha', totalPages: 2, encrypted: !!password, original: { name: file.name, type: 'application/pdf', data: 'JVBERg==' } };
  };
  const app = w.MSCOfferGroups.init({ root: w.document.getElementById('offer-app'), client, fetch, prepareFile, verifyUrl: 'https://offer.test/verify', now: () => new Date('2026-10-31T10:00:00Z'), focus: false });
  return { dom, w, doc: w.document, sent, saved, app };
}

function pick(t, name = 'offer.pdf') {
  const input = t.doc.getElementById('og-file');
  const file = new t.w.File(['%PDF'], name, { type: 'application/pdf' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new t.w.Event('change', { bubbles: true }));
}
function fill(t, v = {}) {
  const d = t.doc;
  d.getElementById('og-cat-' + (v.category || 'industrial-training')).click();
  const set = (id, val) => { const e = d.getElementById(id); e.value = val; e.dispatchEvent(new t.w.Event('change', { bubbles: true })); };
  set('og-company', v.company ?? 'deloitte haskins & sells llp');
  d.getElementById('og-company').dispatchEvent(new t.w.Event('blur'));
  set('og-city', v.city ?? 'gurugram');
  set('og-domain', v.domain ?? 'Internal Audit');
  set('og-date', v.date ?? '2026-12-01');
}
const submit = (t) => t.doc.querySelector('.og-form button[type=submit]').click();
const INTERVIEW = 'Deloitte round 1: Ind AS 115 five steps, deferred tax, how to vouch expenses. HR round: why Deloitte, notice period.';
// The "help the next student" steps, one screen each: interview → HR on WhatsApp → vacancy tick.
const next = (t) => t.doc.querySelector('.og-questions button[type=submit]').click();
async function answer(t, { interview = INTERVIEW, pledge = true, shareHr = false } = {}) {
  const d = t.doc;
  await until(() => d.getElementById('og-interview'));
  const ta = d.getElementById('og-interview');
  ta.value = interview; ta.dispatchEvent(new t.w.Event('input', { bubbles: true }));
  next(t);
  if (!d.querySelector('.og-questions[data-step="1"]')) return;
  if (shareHr) d.querySelector('.og-questions .og-btn-wa').addEventListener('click', (e) => e.preventDefault(), { once: true }), d.querySelector('.og-questions .og-btn-wa').click();
  next(t);
  await until(() => d.getElementById('og-pledge'));
  if (pledge && !d.getElementById('og-pledge').checked) d.getElementById('og-pledge').click();
  next(t);
}
const confirmAndAnswer = async (t, opts) => { submit(t); t.doc.getElementById('og-confirm').click(); t.doc.querySelector('.og-modal .og-btn-primary').click(); await answer(t, opts); };

test('signed out → sign in link back to the page', async () => {
  const t = page({ session: null });
  await until(() => t.doc.querySelector('.og-card a'));
  assert.equal(t.doc.querySelector('.og-card a').getAttribute('href'), '/login.html?redirect=%2Foffer-groups');
});

test('verified students see Hogaya, Padam’s message and only safe WhatsApp links, as text', async () => {
  const t = page({ status: { ...OPEN, claim: { status: 'verified', name: 'ASHA R. VERMA', category: 'industrial-training', company: 'Deloitte', city: 'Gurgaon' }, groups: GROUPS, has_company_group: true } });
  await until(() => t.doc.querySelector('.og-hogaya'));
  assert.match(t.doc.querySelector('.og-hogaya').textContent, /Hogaya!/);
  const text = t.doc.querySelector('.og-message').textContent;
  assert.match(text, /Congratulations Asha! All your efforts paid off well/);
  assert.match(text, /two-letter prefix as a CA Fresher/);
  assert.match(text, /Looking forward to like, comment and repost your joining post/);
  const links = [...t.doc.querySelectorAll('.og-group a')].map((a) => a.getAttribute('href'));
  assert.deepEqual(links, ['https://chat.whatsapp.com/AbCdEf1234567890', 'https://chat.whatsapp.com/Zyxwvu0987654321?mode=gi_t']);
  assert.ok([...t.doc.querySelectorAll('.og-group a')].every((a) => a.target === '_blank' && /noopener/.test(a.rel)));
  assert.equal(t.doc.querySelectorAll('.og-group strong')[1].textContent, 'MSCIT <b>students</b>');
  assert.equal(t.doc.querySelector('.og-group b'), null);
  assert.equal(t.doc.querySelector('.og-note'), null);
});

test('CA Freshers get the message without the prefix line; no company group yet shows a note', async () => {
  assert.doesNotMatch(core.successMessage('Ravi', 'ca-fresher').join(' '), /prefix/);
  assert.match(core.successMessage('Ravi', 'semi-qualified').join(' '), /prefix/);
  const t = page({ status: { ...OPEN, claim: { status: 'verified', name: 'Ravi', category: 'ca-fresher', company: 'KPMG', city: 'Pune' }, groups: [GROUPS[2]], has_company_group: false } });
  await until(() => t.doc.querySelector('.og-note'));
  assert.match(t.doc.querySelector('.og-note').textContent, /We will email you when your KPMG group is ready/);
});

test('review, banned and withdrawn claims each get their own screen', async () => {
  const review = page({ status: { ...OPEN, claim: { status: 'review', name: 'Asha Verma', company: 'EY', reasons: ['name_mismatch'] } } });
  await until(() => review.doc.querySelector('.og-review'));
  assert.match(review.doc.querySelector('.og-review').textContent, /Almost there, Asha!.*name on the letter is different/s);
  const fake = page({ status: { ...OPEN, claim: { status: 'review', name: 'Asha Verma', company: 'EY', reasons: ['suspected_fake'] } } });
  await until(() => fake.doc.querySelector('.og-review'));
  assert.doesNotMatch(fake.doc.querySelector('.og-review').textContent, /fake|edit/i);
  const banned = page({ status: { ...OPEN, banned: true } });
  await until(() => banned.doc.querySelector('.og-card h2'));
  assert.match(banned.doc.querySelector('.og-card h2').textContent, /cannot share/);
  const revoked = page({ status: { ...OPEN, claim: { status: 'revoked', name: 'A' } } });
  await until(() => revoked.doc.querySelector('.og-card h2'));
  assert.match(revoked.doc.querySelector('.og-card h2').textContent, /withdrawn/);
});

test('form: required fields, domain list per category, MSC spellings, name prefilled from the profile', async () => {
  const t = page({ profileName: 'Asha Verma' });
  await until(() => t.doc.getElementById('og-company'));
  assert.equal(t.doc.getElementById('og-name').value, 'Asha Verma');
  assert.equal(t.doc.getElementById('og-domain').disabled, true);
  assert.equal(t.doc.getElementById('og-company').getAttribute('role'), 'combobox');
  assert.ok(t.doc.getElementById('og-company-list').hidden, 'the list opens as they type');
  submit(t);
  const errors = [...t.doc.querySelectorAll('.og-field-error')].map((e) => e.textContent).filter(Boolean);
  assert.deepEqual(errors, ['Choose what you are joining as.', 'Enter the company or firm name.', 'Enter the city you will work in.', 'Choose your domain.', 'Enter your joining date.', 'Upload your offer letter.']);
  assert.equal(t.doc.querySelector('.og-modal'), null);
  t.doc.getElementById('og-cat-articleship').click();
  assert.ok([...t.doc.getElementById('og-domain').options].some((o) => o.value === 'Statutory Audit'));
  fill(t);
  assert.equal(t.doc.getElementById('og-company').value, 'Deloitte');
  t.doc.getElementById('og-date').value = '2030-01-01';
  pick(t);
  await until(() => t.app.state.prepared);
  submit(t);
  assert.match(t.doc.querySelector('[data-field=joining_date] .og-field-error').textContent, /looks wrong/);
});

test('the one-time warning must be ticked before anything is sent; the request carries the token and pages', async () => {
  const t = page({ verify: { ok: true, status: 'verified', name: 'Asha Verma', category: 'industrial-training', company: 'Deloitte', city: 'Gurgaon', groups: GROUPS, has_company_group: true } });
  await until(() => t.doc.getElementById('og-company'));
  fill(t);
  pick(t);
  await until(() => t.app.state.prepared);
  submit(t);
  const modal = t.doc.querySelector('.og-modal');
  assert.ok(modal);
  assert.match(modal.textContent, /You can do this only once\./);
  assert.match(modal.textContent, /permanently ban your MSC account/);
  assert.match(modal.textContent, /I am joining Deloitte\./);
  const yes = modal.querySelector('.og-btn-primary');
  assert.equal(yes.disabled, true);
  modal.querySelector('.og-btn-ghost').click();
  assert.equal(t.doc.querySelector('.og-modal'), null);
  assert.equal(t.sent.length, 0);
  submit(t);
  t.doc.getElementById('og-confirm').click();
  t.doc.querySelector('.og-modal .og-btn-primary').click();
  await until(() => t.doc.getElementById('og-interview'));
  assert.equal(t.sent.length, 0, 'nothing is sent before the questions are answered');
  await answer(t);
  await until(() => t.doc.querySelector('.og-hogaya'));
  assert.equal(t.saved.length, 1);
  assert.equal(t.sent.length, 1);
  const { url, init, body } = t.sent[0];
  assert.equal(url, 'https://offer.test/verify');
  assert.equal(init.headers.Authorization, 'Bearer tok');
  assert.equal(init.credentials, 'omit');
  assert.deepEqual({ ...body, pages: body.pages.length }, {
    category: 'industrial-training', company: 'Deloitte', city: 'Gurgaon', domain: 'Internal Audit', joining_date: '2026-12-01', name: 'Asha Verma',
    confirm: true, pages: 1, text: 'Dear Asha', file: { name: 'offer.pdf', type: 'application/pdf', data: 'JVBERg==' }, encrypted: false,
  });
});

test('locked PDFs ask for the password; a wrong one asks again', async () => {
  const t = page();
  await until(() => t.doc.getElementById('og-company'));
  pick(t, 'locked.pdf');
  await until(() => !t.doc.querySelector('.og-password').hidden);
  assert.match(t.doc.querySelector('.og-password label').textContent, /locked/);
  const pw = () => t.doc.getElementById('og-pdf-password');
  pw().value = 'nope';
  t.doc.querySelector('.og-password button').click();
  await until(() => /did not open/.test(t.doc.querySelector('.og-password label')?.textContent || ''));
  pw().value = 'PAN123';
  t.doc.querySelector('.og-password button').click();
  await until(() => t.app.state.prepared);
  assert.equal(t.app.state.prepared.encrypted, true);
  assert.match(t.doc.querySelector('.og-file-box').textContent, /Unlocked/);
});

test('rejections show the reason and tries left; a wrong company keeps the file, other reasons clear it', async () => {
  let reply = { ok: true, status: 'rejected', code: 'company_mismatch', message: 'This letter is from KPMG, not Deloitte.', tries_left_today: 4 };
  const t = page({ verify: () => reply });
  await until(() => t.doc.getElementById('og-company'));
  fill(t);
  pick(t);
  await until(() => t.app.state.prepared);
  const send = async () => { await confirmAndAnswer(t); await until(() => t.doc.querySelector('.og-form:not(.og-questions) .og-alert')); };
  await send();
  assert.equal(t.doc.querySelector('.og-alert').textContent, 'This letter is from KPMG, not Deloitte. (4 more tries today.)');
  assert.equal(t.saved.length, 1);
  assert.ok(t.app.state.prepared, 'file kept');
  assert.equal(t.doc.getElementById('og-company').value, 'Deloitte');
  reply = { ok: true, status: 'rejected', code: 'form_mismatch', fields: ['domain', 'city'], message: "Your form doesn't match your letter.", tries_left_today: 3 };
  await send();
  assert.ok(t.app.state.prepared, 'file kept: only the form was wrong');
  assert.deepEqual([...t.doc.querySelectorAll('.og-field-error')].filter((e) => e.textContent).map((e) => e.closest('[data-field]').dataset.field).sort(), ['city', 'domain']);
  reply = { ok: true, status: 'rejected', code: 'not_offer_letter', message: 'Not an offer letter.', tries_left_today: 0 };
  await send();
  assert.match(t.doc.querySelector('.og-alert').textContent, /You can try again tomorrow/);
  assert.equal(t.app.state.prepared, null, 'file cleared');
});

test('the LinkedIn post sits under the badge once verified, and nowhere else', async () => {
  const t = page({ verify: { ok: true, status: 'verified', name: 'Asha Verma', category: 'industrial-training', company: 'Deloitte', city: 'Gurgaon', groups: [], has_company_group: false } });
  await until(() => t.doc.getElementById('og-company'));
  assert.equal(t.doc.querySelector('.og-share'), null);
  fill(t);
  pick(t);
  await until(() => t.app.state.prepared);
  await confirmAndAnswer(t);
  await until(() => t.doc.querySelector('.og-success'));
  const share = t.doc.querySelector('.og-share');
  assert.equal(t.doc.getElementById('og-badge').nextElementSibling, share);
  assert.match(decodeURIComponent(share.querySelector('.og-share-btn').href), /linkedin\.com\/feed.*joining Deloitte, Gurgaon/);
  assert.equal(t.doc.querySelector('.og-success .og-share'), null, 'not in the message any more');
});

test('worker errors: busy keeps the form and the file', async () => {
  const t = page({ verify: { ok: false, error: 'busy', message: 'Our letter checker is busy right now.' } });
  await until(() => t.doc.getElementById('og-company'));
  fill(t);
  pick(t);
  await until(() => t.app.state.prepared);
  await confirmAndAnswer(t);
  await until(() => t.doc.querySelector('.og-form:not(.og-questions) .og-alert'));
  assert.match(t.doc.querySelector('.og-alert').textContent, /busy/);
  assert.ok(t.app.state.prepared);
});

test('the domains are the website’s job categories (the mobile site keeps an older categories.json)', () => {
  assert.deepEqual(JSON.parse(read('assets/data/offer-domains.json')), categories);
});

test('company and city snapping', () => {
  assert.equal(core.snapCompany('S.R. Batliboi & Co. LLP', companies), 'EY');
  assert.equal(core.snapCompany('Walker Chandiok & Co LLP', companies), 'Grant Thornton Bharat');
  assert.equal(core.snapCompany('New Startup Pvt Ltd', companies), 'New Startup Pvt Ltd');
  assert.equal(core.snapCity('Bengaluru', companies), 'Bangalore');
  assert.equal(core.firstName('ASHA R VERMA'), 'Asha');
  assert.equal(core.firstName('Md. Iqbal'), 'Md.');
});

test('admin: only super admins get in; review card shows the AI reasons as text; group links are checked', async () => {
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'admin-offer-groups.html'), 'utf8'), { url: 'https://www.mystudentclub.com/admin-offer-groups', runScripts: 'outside-only' });
  const w = dom.window;
  w.MSC_ADMIN_OFFER_GROUPS_MANUAL = w.MSC_OFFER_GROUPS_MANUAL = true;
  w.eval(adminJs);
  const calls = [];
  let admin = false;
  const claim = { id: 'c1', user_id: 'u2', email: 'x@example.test', name: 'Rohan <img src=x onerror=alert(1)>', category: 'industrial-training', company: 'Deutsche Bank', city: 'Mumbai', joining_date: '2026-11-16', status: 'review', reasons: ['suspected_fake'], notes: [], ai: { summary: 'Name pasted', tamper_signs: ['different font'] }, page_paths: ['p1.jpg'], created_at: '2026-10-31T10:00:00Z', banned: false, attempts: 1 };
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }) },
    rpc: async (fn, args) => { calls.push([fn, args]); return { data: { is_super_admin: admin, admin_offer_claims: [claim], admin_offer_missing_groups: [], admin_offer_ban: { auth_banned: true }, admin_offer_groups: [] }[fn] ?? null, error: null }; },
    storage: { from: () => ({ createSignedUrl: async (p) => ({ data: { signedUrl: 'https://signed.test/' + p }, error: null }) }) },
  };
  const rootEl = w.document.getElementById('aog-app');
  w.MSCAdminOfferGroups.init({ root: rootEl, client, prompt: () => 'Edited letter', confirm: () => true });
  await until(() => /only for MSC super admins/.test(rootEl.textContent));
  admin = true;
  w.MSCAdminOfferGroups.init({ root: rootEl, client, prompt: () => 'Edited letter', confirm: () => true });
  await until(() => rootEl.querySelector('.aog-card'));
  assert.equal(rootEl.querySelector('img[src="x"]'), null, 'the name is shown as text');
  assert.match(rootEl.querySelector('.aog-card h2').textContent, /Rohan <img/);
  assert.match(rootEl.querySelector('.aog-card').textContent, /Looks fake/);
  assert.match(rootEl.querySelector('.aog-tamper').textContent, /different font/);
  await until(() => rootEl.querySelector('.aog-letter img')); // the letter opens by itself, next to what was typed
  assert.equal(rootEl.querySelector('.aog-letter img').src, 'https://signed.test/p1.jpg');
  assert.equal(rootEl.querySelector('.aog-letter a').href, 'https://signed.test/p1.jpg');
  [...rootEl.querySelectorAll('.aog-btn')].find((b) => b.textContent === 'Ban account').click();
  await until(() => calls.some((c) => c[0] === 'admin_offer_ban'));
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find((c) => c[0] === 'admin_offer_ban')[1])), { p_claim_id: 'c1', p_reason: 'Edited letter' });
  [...rootEl.querySelectorAll('.aog-tab')].find((b) => b.textContent.startsWith('Group links')).click();
  await until(() => rootEl.querySelector('.aog-toolbar .aog-btn-ok'));
  rootEl.querySelector('.aog-toolbar .aog-btn-ok').click();
  const form = rootEl.querySelector('.aog-form');
  form.querySelector('#aog-g-title').value = 'MSC · Deutsche Bank Mumbai';
  form.querySelector('#aog-g-url').value = 'https://example.com/x';
  form.dispatchEvent(new w.Event('submit', { cancelable: true }));
  await wait(5);
  assert.match(form.querySelector('.aog-bad').textContent, /WhatsApp invite link/);
  assert.ok(!calls.some((c) => c[0] === 'admin_offer_group_save'));
  form.querySelector('#aog-g-url').value = 'https://chat.whatsapp.com/AbCdEf1234567890/';
  form.dispatchEvent(new w.Event('submit', { cancelable: true }));
  await until(() => calls.some((c) => c[0] === 'admin_offer_group_save'));
  assert.equal(calls.find((c) => c[0] === 'admin_offer_group_save')[1].p_url, 'https://chat.whatsapp.com/AbCdEf1234567890');
  assert.match(w.MSCAdminOfferGroups.csv([{ name: 'A, "B"', reasons: ['x', 'y'] }]), /"A, ""B"""/);
});

test('profile "Got placed?" card opens /offer-groups', () => {
  const html = fs.readFileSync(path.join(root, 'profile.html'), 'utf8');
  const card = html.slice(html.indexOf('id="sec-placed"'), html.indexOf('<form id="profile-form"'));
  assert.match(card, /href="\/offer-groups"/);
  assert.doesNotMatch(html, /placed-card\.js/);
});

test('inside the app the hire address is plain text, so a tap cannot close the form', async () => {
  const t = page({ verify: { ok: true, status: 'verified', name: 'Asha Verma', category: 'industrial-training', company: 'Deloitte', city: 'Gurgaon', groups: GROUPS, has_company_group: true } });
  t.w.flutter_inappwebview = {}; // what the app puts on every page it loads
  await until(() => t.doc.getElementById('og-company'));
  fill(t);
  pick(t);
  await until(() => t.app.state.prepared);
  submit(t); t.doc.getElementById('og-confirm').click(); t.doc.querySelector('.og-modal .og-btn-primary').click();
  const d = t.doc;
  // 1 of 3: interview questions only.
  await until(() => d.getElementById('og-interview'));
  assert.match(d.querySelector('.og-questions').textContent, /1 of 3.*What were you asked in your interviews\?/s);
  assert.match(d.querySelector('.og-questions').textContent, /be detailed/);
  assert.equal(d.getElementById('og-pledge'), null);
  d.getElementById('og-interview').value = 'Basic.'; next(t);
  assert.match(d.getElementById('og-interview-error').textContent, /a few lines/);
  d.getElementById('og-interview').value = INTERVIEW; d.getElementById('og-interview').dispatchEvent(new t.w.Event('input')); next(t);
  // 2 of 3: one WhatsApp button, no fields to fill.
  await until(() => d.querySelector('.og-questions[data-step="1"]'));
  const q2 = d.querySelector('.og-questions');
  assert.equal(q2.querySelectorAll('input, textarea').length, 0);
  const wa = q2.querySelector('.og-btn-wa');
  assert.equal(wa.textContent, 'Share HR contacts on WhatsApp');
  assert.match(decodeURIComponent(wa.href), /^https:\/\/wa\.me\/918104135784\?text=Hi MSC, sharing HR contacts \(I am joining Deloitte\)/);
  assert.match(q2.textContent, /Contact, and pick the HR/);
  assert.match(q2.querySelector('button[type=submit]').textContent, /don't have any/);
  wa.addEventListener('click', (e) => e.preventDefault(), { once: true });
  wa.click();
  assert.equal(q2.querySelector('button[type=submit]').textContent, 'Done, next');
  // Back keeps the answer.
  q2.querySelector('.og-btn-ghost').click();
  assert.equal(d.getElementById('og-interview').value, INTERVIEW);
  next(t);
  await until(() => d.querySelector('.og-questions[data-step="1"]'));
  next(t);
  // 3 of 3: the vacancy tick.
  await until(() => d.getElementById('og-pledge'));
  const q3 = d.querySelector('.og-questions');
  assert.match(q3.textContent, /hire\.mystudentclub\.com/);
  assert.equal([...q3.querySelectorAll('a')].some((a) => a.href.startsWith('https://hire.')), false);
});

test('help the next student: one question per screen; interview and tick required; HR goes over WhatsApp', async () => {
  const t = page({ verify: { ok: true, status: 'verified', name: 'Asha Verma', category: 'industrial-training', company: 'Deloitte', city: 'Gurgaon', groups: GROUPS, has_company_group: true } });
  await until(() => t.doc.getElementById('og-company'));
  fill(t);
  pick(t);
  await until(() => t.app.state.prepared);
  submit(t); t.doc.getElementById('og-confirm').click(); t.doc.querySelector('.og-modal .og-btn-primary').click();
  const d = t.doc;
  // 1 of 3: interview questions only.
  await until(() => d.getElementById('og-interview'));
  assert.match(d.querySelector('.og-questions').textContent, /1 of 3.*What were you asked in your interviews\?/s);
  assert.match(d.querySelector('.og-questions').textContent, /be detailed/);
  assert.equal(d.getElementById('og-pledge'), null);
  d.getElementById('og-interview').value = 'Basic.'; next(t);
  assert.match(d.getElementById('og-interview-error').textContent, /a few lines/);
  d.getElementById('og-interview').value = INTERVIEW; d.getElementById('og-interview').dispatchEvent(new t.w.Event('input')); next(t);
  // 2 of 3: one WhatsApp button, no fields to fill.
  await until(() => d.querySelector('.og-questions[data-step="1"]'));
  const q2 = d.querySelector('.og-questions');
  assert.equal(q2.querySelectorAll('input, textarea').length, 0);
  const wa = q2.querySelector('.og-btn-wa');
  assert.equal(wa.textContent, 'Share HR contacts on WhatsApp');
  assert.match(decodeURIComponent(wa.href), /^https:\/\/wa\.me\/918104135784\?text=Hi MSC, sharing HR contacts \(I am joining Deloitte\)/);
  assert.match(q2.textContent, /Contact, and pick the HR/);
  assert.match(q2.querySelector('button[type=submit]').textContent, /don't have any/);
  wa.addEventListener('click', (e) => e.preventDefault(), { once: true });
  wa.click();
  assert.equal(q2.querySelector('button[type=submit]').textContent, 'Done, next');
  // Back keeps the answer.
  q2.querySelector('.og-btn-ghost').click();
  assert.equal(d.getElementById('og-interview').value, INTERVIEW);
  next(t);
  await until(() => d.querySelector('.og-questions[data-step="1"]'));
  next(t);
  // 3 of 3: the vacancy tick.
  await until(() => d.getElementById('og-pledge'));
  const q3 = d.querySelector('.og-questions');
  assert.match(q3.textContent, /81041 35784/);
  assert.ok([...q3.querySelectorAll('a')].some((a) => a.href === 'https://hire.mystudentclub.com/'));
  next(t);
  assert.match(d.getElementById('og-pledge-error').textContent, /tick/);
  assert.equal(t.saved.length + t.sent.length, 0);
  d.getElementById('og-pledge').click();
  next(t);
  await until(() => d.querySelector('.og-hogaya'));
  assert.deepEqual(JSON.parse(JSON.stringify(t.saved[0])), {
    p_name: 'Asha Verma', p_category: 'industrial-training', p_company: 'Deloitte', p_city: 'Gurgaon', p_interview: INTERVIEW, p_hr: [], p_pledge: true, p_hr_whatsapp: true,
  });
  assert.equal(t.sent.length, 1);
});

test('help the next student: a failed save shows the error and sends nothing; earlier answers are filled in', async () => {
  const t = page({ saveError: 'Please tick the box about sharing vacancies', insights: { interview_questions: 'Earlier: ' + INTERVIEW, vacancy_pledge: true, hr_shared_whatsapp: true } });
  await until(() => t.doc.getElementById('og-company'));
  fill(t);
  pick(t);
  await until(() => t.app.state.prepared);
  submit(t); t.doc.getElementById('og-confirm').click(); t.doc.querySelector('.og-modal .og-btn-primary').click();
  await until(() => t.doc.getElementById('og-interview'));
  assert.match(t.doc.getElementById('og-interview').value, /^Earlier: /);
  next(t);
  await until(() => t.doc.querySelector('.og-questions[data-step="1"]'));
  assert.equal(t.doc.querySelector('.og-questions button[type=submit]').textContent, 'Done, next');
  next(t);
  await until(() => t.doc.getElementById('og-pledge'));
  assert.equal(t.doc.getElementById('og-pledge').checked, true);
  next(t);
  await until(() => !t.doc.querySelector('.og-questions .og-alert').hidden);
  assert.equal(t.doc.querySelector('.og-questions .og-alert').textContent, 'Please tick the box about sharing vacancies.');
  assert.equal(t.sent.length, 0);
});

test('admin: interview answers show as text; HR contacts get a WhatsApp intro and can be marked messaged', async () => {
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'admin-offer-groups.html'), 'utf8'), { url: 'https://www.mystudentclub.com/admin-offer-groups', runScripts: 'outside-only' });
  const w = dom.window;
  w.MSC_ADMIN_OFFER_GROUPS_MANUAL = w.MSC_OFFER_GROUPS_MANUAL = true;
  w.eval(adminJs);
  const calls = [];
  const answers = [{ user_id: 'u2', name: 'Rohan', email: 'r@example.test', category: 'industrial-training', company: 'Deloitte', city: 'Gurgaon', interview_questions: 'Round 1 <img src=x onerror=alert(1)>\nRound 2', vacancy_pledge: true, claim_status: 'verified', hr_count: 1, updated_at: '2026-11-17T10:00:00Z' }];
  const hr = [{ id: 'h1', name: 'Priya Sharma', company: 'Deloitte', phone: '919876543210', email: 'priya@deloitte.com', intro_status: 'new', created_at: '2026-11-17T10:00:00Z', student_name: 'Rohan', shared_by_others: 0, already_messaged: false }];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }) },
    rpc: async (fn, args) => { calls.push([fn, args]); return { data: { is_super_admin: true, admin_offer_claims: [], admin_offer_missing_groups: [], admin_offer_insights: answers, admin_offer_hr_contacts: hr }[fn] ?? null, error: null }; },
  };
  const rootEl = w.document.getElementById('aog-app');
  w.MSCAdminOfferGroups.init({ root: rootEl, client, prompt: () => '', confirm: () => true });
  await until(() => rootEl.querySelector('.aog-tab'));
  [...rootEl.querySelectorAll('.aog-tab')].find((b) => b.textContent.startsWith('Interview answers')).click();
  await until(() => rootEl.querySelector('.aog-pre'));
  assert.equal(rootEl.querySelector('img[src="x"]'), null);
  assert.match(rootEl.querySelector('.aog-pre').textContent, /Round 1 <img/);
  [...rootEl.querySelectorAll('.aog-tab')].find((b) => b.textContent.startsWith('HR contacts')).click();
  await until(() => [...rootEl.querySelectorAll('a')].some((a) => a.textContent === 'WhatsApp intro'));
  const wa = [...rootEl.querySelectorAll('a')].find((a) => a.textContent === 'WhatsApp intro');
  assert.match(wa.href, /^https:\/\/wa\.me\/919876543210\?text=Hi%20Priya%2C%20this%20is%20Team%20My%20Student%20Club/);
  assert.ok(!/Rohan/.test(decodeURIComponent(wa.href)), 'intro never names the student');
  [...rootEl.querySelectorAll('.aog-btn')].find((b) => b.textContent === 'Mark messaged').click();
  await until(() => calls.some((c) => c[0] === 'admin_offer_hr_mark'));
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find((c) => c[0] === 'admin_offer_hr_mark')[1])), { p_id: 'h1', p_status: 'sent' });
  assert.match(w.MSCAdminOfferGroups.hrIntro('Priya Sharma'), /industrial training anytime soon/);
});

test('with no group at all the student is told we will email their address', async () => {
  const t = page({ session: { access_token: 'tok', user: { ...USER, email: 'asha@example.test' } }, status: { ...OPEN, claim: { status: 'verified', name: 'Asha', category: 'articleship', company: 'Sharma & Co', city: 'Hubli' }, groups: [], has_company_group: false } });
  await until(() => t.doc.querySelector('.og-note'));
  assert.equal(t.doc.querySelector('.og-note').textContent, 'You are verified. We will email you at asha@example.test when your Sharma & Co group is ready.');
  assert.equal(t.doc.querySelector('.og-groups-title').textContent, 'Your group is on the way');
  assert.equal(t.doc.querySelector('.og-group'), null);
});

test('admin: missing groups shows one row per company and opens a company-wide group form', async () => {
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'admin-offer-groups.html'), 'utf8'), { url: 'https://www.mystudentclub.com/admin-offer-groups', runScripts: 'outside-only' });
  const w = dom.window;
  w.MSC_ADMIN_OFFER_GROUPS_MANUAL = w.MSC_OFFER_GROUPS_MANUAL = true;
  w.fetch = async () => ({ ok: true, json: async () => companies });
  w.eval(adminJs);
  const missing = [{ company: 'Deloitte', students: 6, latest: '2026-12-20T10:00:00Z', categories: [{ category: 'industrial-training', students: 4 }, { category: 'articleship', students: 2 }] }];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }) },
    rpc: async (fn) => ({ data: { is_super_admin: true, admin_offer_claims: [], admin_offer_missing_groups: missing, admin_offer_groups: [] }[fn] ?? null, error: null }),
  };
  const rootEl = w.document.getElementById('aog-app');
  w.MSCAdminOfferGroups.init({ root: rootEl, client });
  await until(() => rootEl.querySelector('.aog-tab'));
  [...rootEl.querySelectorAll('.aog-tab')].find((b) => b.textContent.startsWith('Missing groups')).click();
  await until(() => rootEl.querySelector('.aog-table tbody tr'));
  assert.match(rootEl.querySelector('.aog-table tbody tr').textContent, /Deloitte6Industrial Training 4, Articleship 2/);
  rootEl.querySelector('.aog-table tbody button').click();
  await until(() => rootEl.querySelector('.aog-form'));
  assert.equal(rootEl.querySelector('#aog-g-cat').value, 'all');
  assert.equal(rootEl.querySelector('#aog-g-company').value, 'Deloitte');
  assert.equal(rootEl.querySelector('#aog-g-city').value, '');
});

test('a letter the team turned down: the form says why', async () => {
  const t = page({ status: { ...OPEN, rejection: { company: 'Deloitte', note: 'Name does not match.' } } });
  await until(() => t.doc.querySelector('.og-alert'));
  assert.equal(t.doc.querySelector('.og-alert').textContent, 'The MSC team could not accept your Deloitte offer letter. Reason: Name does not match. Please upload it again.');
  assert.ok(t.doc.querySelector('.og-form'));
});

test('company spelling: a dangling "and" does not hide a known name', () => {
  assert.equal(core.snapCompany('Walker Chandiok and Co LLP', companies), 'Grant Thornton Bharat');
});

test('admin: the company is saved in the MSC spelling and the "Saved" message stays on screen', async () => {
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'admin-offer-groups.html'), 'utf8'), { url: 'https://www.mystudentclub.com/admin-offer-groups', runScripts: 'outside-only' });
  const w = dom.window;
  w.MSC_ADMIN_OFFER_GROUPS_MANUAL = w.MSC_OFFER_GROUPS_MANUAL = true;
  w.fetch = async () => ({ ok: true, json: async () => companies });
  w.eval(adminJs);
  const calls = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }) },
    rpc: async (fn, args) => { calls.push([fn, args]); return { data: { is_super_admin: true, admin_offer_claims: [], admin_offer_missing_groups: [], admin_offer_groups: [] }[fn] ?? null, error: null }; },
  };
  const rootEl = w.document.getElementById('aog-app');
  w.MSCAdminOfferGroups.init({ root: rootEl, client, prompt: () => '', confirm: () => true });
  await until(() => rootEl.querySelector('.aog-tab'));
  [...rootEl.querySelectorAll('.aog-tab')].find((b) => b.textContent.startsWith('Group links')).click();
  await until(() => rootEl.querySelector('.aog-toolbar .aog-btn-ok'));
  w.HTMLElement.prototype.scrollIntoView = () => {};
  rootEl.querySelector('.aog-toolbar .aog-btn-ok').click();
  const form = rootEl.querySelector('.aog-form');
  form.querySelector('#aog-g-company').value = 'Grant Thornton';
  form.querySelector('#aog-g-title').value = 'MSC · Grant Thornton';
  form.querySelector('#aog-g-url').value = 'https://chat.whatsapp.com/AbCdEf1234567890';
  form.dispatchEvent(new w.Event('submit', { cancelable: true }));
  await until(() => calls.some((c) => c[0] === 'admin_offer_group_save'));
  assert.equal(calls.find((c) => c[0] === 'admin_offer_group_save')[1].p_company, 'Grant Thornton Bharat');
  await until(() => calls.filter((c) => c[0] === 'admin_offer_groups').length === 2);
  await wait(20);
  assert.match(rootEl.querySelector('.aog-status').textContent, /^Saved\./);
});

test('the company list: names, old names, legal names and CA firms; one row per company', () => {
  assert.deepEqual(core.matchCompanies('walker chan', companies, []), ['Grant Thornton Bharat']);
  assert.equal(core.matchCompanies('delo', companies, [])[0], 'Deloitte');
  assert.deepEqual(core.matchCompanies('mehta', companies, ['K.C. Mehta & Co LLP', 'S S Kothari Mehta & Co. LLP', 'S.S. Kothari Mehta & Co LLP']), ['K.C. Mehta & Co LLP', 'S S Kothari Mehta & Co. LLP']);
  assert.equal(core.listedCompany('mehta associates', companies, ['Mehta & Associates']), 'Mehta & Associates');
  assert.equal(core.listedCompany('Mehta Assocates', companies, ['Mehta & Associates']), '');
  assert.deepEqual(core.matchCompanies('d', companies, []), [], 'two letters first');
});

const type = (t, value) => {
  const input = t.doc.getElementById('og-company');
  input.focus();
  input.value = value;
  input.dispatchEvent(new t.w.Event('input', { bubbles: true }));
};
const options = (t) => [...t.doc.querySelectorAll('#og-company-list [role=option]')].map((li) => li.textContent);

test('company dropdown: pick from the list, or add a company that is not there', async () => {
  const t = page({ verify: { ok: true, status: 'review' } });
  await until(() => t.doc.getElementById('og-company'));
  type(t, 'walker');
  assert.deepEqual(options(t), ['Grant Thornton Bharat', '+ Add "walker" as my company']);
  t.doc.querySelector('#og-company-list [role=option]').click();
  assert.equal(t.doc.getElementById('og-company').value, 'Grant Thornton Bharat');
  assert.ok(t.doc.getElementById('og-company-list').hidden);

  type(t, 'Zenith Advisors');
  t.doc.getElementById('og-company').blur();
  fill(t, { company: 'Zenith Advisors' });
  pick(t);
  await until(() => t.doc.querySelector('.og-thumb'));
  submit(t);
  assert.equal(t.doc.querySelector('[data-field="company"] .og-field-error').textContent, 'Pick your company from the list, or tap "+ Add" under it.');
  assert.ok(!t.doc.querySelector('.og-modal'));

  type(t, 'Zenith Advisors');
  t.doc.querySelector('#og-company-list .og-suggest-add').click();
  assert.equal(t.doc.querySelector('.og-new-company').hidden, false);
  submit(t);
  assert.match(t.doc.querySelector('.og-modal .og-summary').textContent, /Zenith Advisors/);
});

test('company dropdown: CA firms from the review portal search join the list; arrows and Enter pick', async () => {
  const t = page({ firms: [{ id: '1', name: 'K.C. Mehta & Co LLP' }] });
  await until(() => t.doc.getElementById('og-company'));
  type(t, 'k.c. meh');
  await until(() => options(t).includes('K.C. Mehta & Co LLP'));
  const input = t.doc.getElementById('og-company');
  const key = (k) => input.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('ArrowDown');
  key('Enter');
  assert.equal(input.value, 'K.C. Mehta & Co LLP');
});

test('admin: a company a student added is marked New, and can be approved or merged into a listed one', async () => {
  const dom = new JSDOM(fs.readFileSync(path.join(root, 'admin-offer-groups.html'), 'utf8'), { url: 'https://www.mystudentclub.com/admin-offer-groups', runScripts: 'outside-only' });
  const w = dom.window;
  w.MSC_ADMIN_OFFER_GROUPS_MANUAL = w.MSC_OFFER_GROUPS_MANUAL = true;
  w.fetch = async () => ({ ok: true, json: async () => companies });
  w.eval(adminJs);
  const asked = [];
  const calls = [];
  const row = (company) => ({ company, students: 1, latest: '2026-12-27T10:00:00Z', categories: [{ category: 'articleship', students: 1 }] });
  const data = { is_super_admin: true, admin_offer_claims: [], admin_offer_missing_groups: [row('Mehta Assocates'), row('Wipro')], offer_company_list: ['Mehta & Associates'], admin_list_firms: [], admin_offer_company_merge: 1 };
  const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }) }, rpc: async (fn, args) => { calls.push([fn, args]); return { data: data[fn] ?? null, error: null }; } };
  const rootEl = w.document.getElementById('aog-app');
  w.MSCAdminOfferGroups.init({ root: rootEl, client, prompt: () => 'Mehta Associates LLP', confirm: (q) => asked.push(q) > 1 }); // says no the first time
  await until(() => rootEl.querySelector('.aog-tab'));
  [...rootEl.querySelectorAll('.aog-tab')].find((b) => b.textContent.startsWith('Missing groups')).click();
  await until(() => rootEl.querySelector('.aog-table tbody tr'));
  const rows = () => [...rootEl.querySelectorAll('.aog-table tbody tr')];
  const button = (tr, label) => [...tr.querySelectorAll('button')].find((b) => b.textContent === label);
  assert.match(rows()[0].textContent, /New/);
  assert.ok(button(rows()[0], 'Approve'));
  assert.doesNotMatch(rows()[1].textContent, /New/);
  assert.ok(!button(rows()[1], 'Approve'));

  button(rows()[0], 'Merge').click();
  const form = rootEl.querySelector('.aog-form');
  const to = form.querySelector('#aog-m-to');
  to.value = 'Mehta Asso';
  form.dispatchEvent(new w.Event('submit', { cancelable: true }));
  assert.equal(form.querySelector('.aog-bad').textContent, 'Pick a company from the list.');
  to.value = 'mehta and associates';
  form.dispatchEvent(new w.Event('submit', { cancelable: true }));
  await wait(5);
  assert.deepEqual(asked, ['Move "Mehta Assocates" into "Mehta & Associates"?']);
  assert.ok(!calls.some((c) => c[0] === 'admin_offer_company_merge'), 'nothing moves until they say yes');
  form.dispatchEvent(new w.Event('submit', { cancelable: true }));
  await until(() => calls.some((c) => c[0] === 'admin_offer_company_merge'));
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find((c) => c[0] === 'admin_offer_company_merge')[1])), { p_from: 'Mehta Assocates', p_to: 'Mehta & Associates' });
  await until(() => /^Moved 1 student to "Mehta & Associates"/.test(rootEl.querySelector('.aog-status').textContent));

  await until(() => rows().length === 2);
  button(rows()[0], 'Approve').click();
  await until(() => calls.some((c) => c[0] === 'admin_offer_company_approve'));
  assert.deepEqual(JSON.parse(JSON.stringify(calls.find((c) => c[0] === 'admin_offer_company_approve')[1])), { p_company: 'Mehta Assocates', p_name: 'Mehta Associates LLP' });
});

const click = (e) => e.dispatchEvent(new (e.ownerDocument.defaultView.MouseEvent)('click', { bubbles: true, cancelable: true }));
const press = (e, key) => e.dispatchEvent(new (e.ownerDocument.defaultView.KeyboardEvent)('keydown', { key, bubbles: true, cancelable: true }));

test('the domain dropdown and the calendar fill the real fields, and the badge follows', async () => {
  const t = page();
  await until(() => t.doc.getElementById('og-company'));
  const d = t.doc;
  const badge = () => d.querySelector('.og-badge').textContent;
  assert.match(badge(), /Asha Verma.*Your company.*Offer letter not added yet/s);
  assert.equal(d.getElementById('og-domain-button').disabled, true);
  d.getElementById('og-cat-ca-fresher').click();
  await until(() => !d.getElementById('og-domain-button').disabled);
  click(d.getElementById('og-domain-button'));
  const names = () => [...d.querySelectorAll('.ou-option')].map((o) => o.textContent);
  assert.ok([...d.querySelectorAll('.ou-heading')].some((h) => h.textContent === 'Audit, Risk & Compliance'), 'CA Fresher domains keep their headings');
  const search = d.querySelector('.ou-search');
  search.value = 'internal'; search.dispatchEvent(new t.w.Event('input', { bubbles: true }));
  assert.ok(names().length && names().every((n) => /internal/i.test(n)));
  press(search, 'Enter');
  assert.equal(d.getElementById('og-domain').value, names()[0] || 'Internal Audit');
  assert.equal(d.querySelector('.ou-pop'), null, 'closes after a pick');
  assert.equal(d.getElementById('og-domain-value').textContent, 'Internal Audit');

  click(d.getElementById('og-date-button'));
  assert.equal(d.querySelector('.ou-cal-title').textContent, 'October 2026');
  click(d.querySelector('[aria-label="Next month"]'));
  click(d.querySelector('[data-date="2026-11-16"]'));
  assert.equal(d.getElementById('og-date').value, '2026-11-16');
  assert.match(badge(), /CA Fresher.*Internal Audit.*16 November 2026/s);
  pick(t);
  await until(() => /Offer letter added/.test(badge()));
});

test('the calendar: arrow keys, months, and nothing outside the allowed dates', async () => {
  const t = page();
  await until(() => t.doc.getElementById('og-date-button'));
  const d = t.doc;
  const date = d.getElementById('og-date');
  click(d.getElementById('og-date-button'));
  assert.equal(d.activeElement.getAttribute('data-date'), '2026-10-31');
  press(d.activeElement, 'ArrowRight');
  assert.equal(d.activeElement.getAttribute('data-date'), '2026-11-01');
  press(d.activeElement, 'ArrowDown');
  assert.equal(d.activeElement.getAttribute('data-date'), '2026-11-08');
  press(d.activeElement, 'Escape');
  assert.equal(d.querySelector('.ou-pop'), null);
  assert.equal(date.value, '');
  date.value = date.max; date.dispatchEvent(new t.w.Event('change', { bubbles: true }));
  click(d.getElementById('og-date-button'));
  assert.equal(d.querySelector('[aria-label="Next month"]').disabled, true);
  press(d.activeElement, 'ArrowDown');
  assert.equal(d.activeElement.getAttribute('data-date'), date.max, 'stops at the last allowed day');
  click(d.querySelector('.ou-cal-title'));
  click(d.querySelector('[aria-label^="January"]'));
  assert.equal(d.activeElement.getAttribute('data-date'), date.max.slice(0, 4) + '-01-01');
});

test('company and city: a tap shows the common ones; old city names find the new one', async () => {
  const t = page();
  await until(() => t.doc.getElementById('og-company'));
  const d = t.doc;
  d.getElementById('og-company').focus();
  assert.deepEqual(options(t), ['Deloitte', 'EY', 'KPMG', 'PwC', 'Grant Thornton Bharat', 'BDO India']);
  options(t).forEach((n) => assert.equal(core.listedCompany(n, companies, []), n));
  click(d.querySelector('#og-company-list [role=option]'));
  assert.equal(d.getElementById('og-company').value, 'Deloitte');
  const city = d.getElementById('og-city');
  city.focus();
  city.value = 'bomb'; city.dispatchEvent(new t.w.Event('input', { bubbles: true }));
  assert.deepEqual([...d.querySelectorAll('#og-city-list [role=option]')].map((o) => o.textContent), ['Mumbai']);
  city.value = 'Hubli'; city.dispatchEvent(new t.w.Event('input', { bubbles: true })); city.blur();
  assert.equal(city.value, 'Hubli', 'a city that is not listed is fine');
  assert.deepEqual(core.matchCompanies('del', companies, []).slice(0, 2), ['Deloitte', 'Deloitte USI']);
  assert.ok(!core.matchCompanies('del', companies, []).includes('BPCL'));
});

test('admin: differences are marked, and reject and ban ask in our own dialog', async () => {
  const dom = new JSDOM(read('admin-offer-groups.html'), { url: 'https://www.mystudentclub.com/admin-offer-groups', runScripts: 'outside-only' });
  const w = dom.window;
  w.MSC_ADMIN_OFFER_GROUPS_MANUAL = w.MSC_OFFER_GROUPS_MANUAL = true;
  w.fetch = async () => ({ ok: true, json: async () => companies });
  w.eval(adminJs);
  const calls = [];
  const claim = (id, o) => ({ id, user_id: 'u', email: id + '@example.test', name: id, category: 'articleship', company: 'EY', city: 'Pune', joining_date: '2026-11-16', status: 'review', reasons: [], notes: [], ai: {}, page_paths: [], created_at: '2026-10-31T10:00:00Z', attempts: 1, ...o });
  let queue = [claim('Asha', { reasons: ['name_mismatch'], notes: ['joining_date_differs'], ai: { candidate_name: 'Neha', joining_date: '2026-12-01' } }), claim('Ravi'), claim('Zoya')];
  const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }) }, rpc: async (fn, args) => {
    calls.push([fn, JSON.parse(JSON.stringify(args || {}))]);
    if (fn === 'admin_offer_claim_decide' || fn === 'admin_offer_ban') queue = queue.filter((c) => c.id !== (args.p_id || args.p_claim_id));
    return { data: { is_super_admin: true, admin_offer_claims: queue, admin_offer_missing_groups: [], admin_offer_ban: { auth_banned: true } }[fn] ?? null, error: null };
  } };
  const rootEl = w.document.getElementById('aog-app');
  w.MSCAdminOfferGroups.init({ root: rootEl, client });
  await until(() => rootEl.querySelector('.aog-card'));
  assert.deepEqual([...rootEl.querySelectorAll('.aog-differs th')].map((x) => x.textContent), ['Name', 'Joining']);
  assert.match(rootEl.querySelector('.aog-letter').textContent, /No file was saved/);
  const press1 = (label) => [...rootEl.querySelectorAll('.aog-card .aog-btn')].find((b) => b.textContent === label).click();
  const dialog = () => w.document.querySelector('.ou-dialog');
  const last = (fn) => calls.filter((c) => c[0] === fn).pop();

  press1('Reject (can retry)');
  await until(dialog);
  [...dialog().querySelectorAll('button')].find((b) => b.textContent === 'Cancel').click();
  await wait(5);
  assert.equal(last('admin_offer_claim_decide'), undefined, 'Cancel does nothing');
  press1('Reject (can retry)');
  await until(dialog);
  dialog().querySelector('.ou-choice').click();
  dialog().querySelector('[type=submit]').click();
  await until(() => last('admin_offer_claim_decide'));
  assert.deepEqual(last('admin_offer_claim_decide')[1], { p_id: 'Asha', p_decision: 'reject', p_note: 'The name on the letter is different from your MSC name' });
  await until(() => rootEl.querySelector('.aog-card h2').textContent === 'Ravi'); // the next one opens
  assert.match(rootEl.querySelector('.aog-status').textContent, /Rejected\. Asha can upload again/);

  press1('Ban account');
  await until(dialog);
  assert.match(dialog().textContent, /blocks sign-in on the site, the app and hire\.msc for Ravi@example\.test/);
  dialog().querySelector('[type=submit]').click();
  await until(() => last('admin_offer_ban'));
  assert.deepEqual(last('admin_offer_ban')[1], { p_claim_id: 'Ravi', p_reason: 'Fake / edited offer letter' });
  await until(() => rootEl.querySelector('.aog-card h2').textContent === 'Zoya');
  press1('Approve'); // a stray second click, just after the next letter opened in the same place
  await wait(20);
  assert.equal(last('admin_offer_claim_decide')[1].p_id, 'Asha', 'the next student is not approved by it');
  await wait(850);
  press1('Approve');
  press1('Approve');
  await until(() => rootEl.querySelector('.aog-empty:not([hidden])'));
  assert.match(rootEl.querySelector('.aog-empty').textContent, /Nothing to review/);
  assert.equal(calls.filter((c) => c[0] === 'admin_offer_claim_decide' && c[1].p_id === 'Zoya').length, 1);
  await until(() => rootEl.querySelector('.aog-status-x'));
  rootEl.querySelector('.aog-status-x').click();
  assert.equal(rootEl.querySelector('.aog-status').textContent, '', 'the message can be closed');
});

test('admin: letter links are renewed while the letter stays open', async () => {
  const dom = new JSDOM(read('admin-offer-groups.html'), { url: 'https://www.mystudentclub.com/admin-offer-groups', runScripts: 'outside-only' });
  const w = dom.window;
  w.MSC_ADMIN_OFFER_GROUPS_MANUAL = w.MSC_OFFER_GROUPS_MANUAL = true;
  w.fetch = async () => ({ ok: true, json: async () => companies });
  let renew = null; const later = w.setTimeout.bind(w);
  w.setTimeout = (fn, ms) => (ms === 540000 ? ((renew = fn), 0) : later(fn, ms));
  w.eval(adminJs);
  let n = 0;
  const claim = { id: 'c', user_id: 'u', email: 'a@example.test', name: 'Asha', category: 'articleship', company: 'EY', city: 'Pune', status: 'review', reasons: [], notes: [], ai: {}, page_paths: ['p1.jpg'], file_path: 'letter.pdf', created_at: '2026-10-31T10:00:00Z', attempts: 1 };
  const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }) }, storage: { from: () => ({ createSignedUrl: async (p) => ({ data: { signedUrl: `https://signed.test/${p}?n=${++n}` }, error: null }) }) },
    rpc: async (fn) => ({ data: { is_super_admin: true, admin_offer_claims: [claim], admin_offer_missing_groups: [] }[fn] ?? null, error: null }) };
  const rootEl = w.document.getElementById('aog-app');
  w.MSCAdminOfferGroups.init({ root: rootEl, client });
  await until(() => renew);
  const links = () => [rootEl.querySelector('.aog-sheet').href, rootEl.querySelector('.aog-letter-head a').href];
  assert.deepEqual(links(), ['https://signed.test/p1.jpg?n=1', 'https://signed.test/letter.pdf?n=2']);
  await renew();
  assert.deepEqual(links(), ['https://signed.test/p1.jpg?n=3', 'https://signed.test/letter.pdf?n=4']);
});

test('admin: the group name follows the company until someone types their own', async () => {
  const dom = new JSDOM(read('admin-offer-groups.html'), { url: 'https://www.mystudentclub.com/admin-offer-groups', runScripts: 'outside-only' });
  const w = dom.window;
  w.MSC_ADMIN_OFFER_GROUPS_MANUAL = w.MSC_OFFER_GROUPS_MANUAL = true;
  w.fetch = async () => ({ ok: true, json: async () => companies });
  w.eval(adminJs);
  const client = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }) }, rpc: async (fn) => ({ data: { is_super_admin: true, admin_offer_claims: [], admin_offer_missing_groups: [], admin_offer_groups: [] }[fn] ?? null, error: null }) };
  const rootEl = w.document.getElementById('aog-app');
  w.MSCAdminOfferGroups.init({ root: rootEl, client });
  await until(() => rootEl.querySelector('.aog-tab'));
  [...rootEl.querySelectorAll('.aog-tab')].find((b) => b.textContent.startsWith('Group links')).click();
  await until(() => rootEl.querySelector('.aog-toolbar .aog-btn-ok'));
  rootEl.querySelector('.aog-toolbar .aog-btn-ok').click();
  const field = (id) => rootEl.querySelector('#aog-g-' + id);
  const typeIn = (id, v) => { field(id).focus(); field(id).value = v; field(id).dispatchEvent(new w.Event('input', { bubbles: true })); };
  typeIn('company', 'kpmg');
  rootEl.querySelector('#aog-g-company-list [role=option]').click();
  assert.equal(field('title').value, 'MSC · KPMG');
  assert.match(rootEl.querySelector('.aog-preview').textContent, /MSC · KPMG/);
  typeIn('title', 'KPMG 2027 batch');
  typeIn('company', 'deloitte');
  rootEl.querySelector('#aog-g-company-list [role=option]').click();
  assert.equal(field('title').value, 'KPMG 2027 batch');
  typeIn('title', '');
  assert.equal(field('title').value, '', 'the name can be emptied to type a new one');
  press(field('url'), 'Escape');
  assert.equal(rootEl.querySelector('.aog-form'), null, 'Escape closes the panel');
});

test('a file we cannot read: the reason stays on screen, and goes once a good file is picked', async () => {
  const t = page();
  await until(() => t.doc.getElementById('og-company'));
  t.app.state.prepared = null;
  const d = t.doc;
  const input = d.getElementById('og-file');
  Object.defineProperty(input, 'value', { get: () => 'C:\\fakepath\\locked.pdf', set() {}, configurable: true }); // jsdom leaves it empty
  submit(t);
  assert.equal(d.getElementById('og-file-error').textContent, 'Upload your offer letter.');
  pick(t, 'bad.docx');
  await wait(20);
  assert.match(d.getElementById('og-file-error').textContent, /save as PDF first/);
  pick(t);
  await until(() => d.querySelector('.og-thumb'));
  assert.equal(d.getElementById('og-file-error').textContent, '');
});

test('admin: a name that looks like a formula stays text in the downloaded CSV', () => {
  const { csv } = require(path.join(root, 'scripts/admin-offer-groups.js'));
  const line = csv([{ name: '=HYPERLINK("http://x")', company: '+Sum', city: 'Pune', email: '@a', reasons: ['name_mismatch'] }]).split('\n')[1];
  assert.equal(line, ',,"\'=HYPERLINK(""http://x"")",\'@a,,\'+Sum,Pune,,,name_mismatch,');
});
