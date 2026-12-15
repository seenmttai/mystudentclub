const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// 15 Dec 2026 (Padam): Apply Now on an ordinary vacancy said "Application submitted to the hirer dashboard."
// That message is only true for Easy Apply vacancies (posted on hire.msc or by MSC's own team account).
// Every other vacancy, exclusive or not, must open its application link or email, with no dashboard message.
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const PAGES = ['scripts/portal3.js', 'scripts/portal-email.js'];

// The source of one top-level function, from its declaration to its closing brace.
function functionSource(source, declaration) {
  const start = source.indexOf(declaration);
  assert.ok(start >= 0, `missing ${declaration}`);
  const end = source.indexOf('\n}\n', start);
  assert.ok(end > start, `unterminated ${declaration}`);
  return source.slice(start, end + 2);
}

// Runs the page's real recordApplication and isRecruiterPostedJob with everything around them stubbed.
function harness(file, { insertError = null, assessmentPasses = true, profileComplete = true } = {}) {
  const source = read(file);
  const code = [
    functionSource(source, 'function isRecruiterPostedJob(job) {'),
    functionSource(source, 'async function recordApplication(job, btnElement) {'),
    'return { recordApplication, isRecruiterPostedJob };',
  ].join('\n');
  const calls = { toasts: [], inserts: [], marked: [], popups: [] };
  const env = {
    currentSession: { user: { id: 'student-1' } },
    currentTable: 'Industrial Training Job Portal',
    state: { portalType: 'Industrial Training Job Portal' },
    window: { location: { href: 'https://www.mystudentclub.com/' } },
    appliedJobIds: new Set(),
    pendingRecruiterApplications: new Set(),
    completedRecruiterApplications: new Set(),
    markJobAsApplied: (job) => calls.marked.push(job.id),
    confirmCvOnFile: async () => {},
    isProfileComplete: () => profileComplete,
    calculateProfileCompletion: () => 80,
    showRecruiterProfileWarningPopup: () => calls.popups.push('profile'),
    pendingAssessmentAfterApply: async () => 'none',
    assessmentGate: async () => assessmentPasses,
    stoppedByCriteria: () => false,
    getExclusiveKind: () => null,
    isEnrolledSync: () => false,
    showExclusiveAppliedPopup: () => calls.popups.push('exclusive'),
    showToast: (message, type) => calls.toasts.push({ message, type }),
    supabaseClient: {
      from: (table) => ({
        insert: async (row) => {
          calls.inserts.push({ table, row });
          return { error: insertError };
        },
      }),
    },
  };
  const names = Object.keys(env);
  const fns = new Function(...names, code)(...names.map((name) => env[name]));
  return { ...fns, calls, env, source };
}

function button() {
  return { innerHTML: 'Apply Now', disabled: false, style: { pointerEvents: '' }, classList: { added: [], add(c) { this.added.push(c); } } };
}

// MSC's own Easy Apply address, read from the page so the test follows whatever the site uses.
const teamAddress = (source) => source.match(/applicationId === '([^']+)'/)[1];

const DASHBOARD = /hirer dashboard/i;

for (const file of PAGES) {
  test(`${file}: a link or email vacancy is only noted as applied, never "sent to the hirer dashboard"`, async () => {
    for (const job of [
      { id: 101, Company: 'Normal link', 'Application ID': 'https://careers.example.com/job/1' },
      { id: 102, Company: 'Normal email', 'Application ID': 'hr@example.com' },
      { id: 103, Company: 'Exclusive link', is_exclusive: true, 'Application ID': 'https://careers.example.com/job/2' },
      { id: 104, Company: 'Exclusive email', is_exclusive: true, 'Application ID': 'hr@example.com' },
      { id: 105, Company: 'Link not loaded yet' },
    ]) {
      const h = harness(file);
      assert.equal(h.isRecruiterPostedJob(job), false, job.Company);
      const btn = button();
      assert.equal(await h.recordApplication(job, btn), true, job.Company);
      assert.deepEqual(h.calls.marked, [job.id], `${job.Company}: noted as applied once`);
      assert.equal(h.calls.toasts.length, 0, `${job.Company}: no message at all (the link or mail opening is the feedback)`);
      assert.equal(h.calls.inserts.length, 0, `${job.Company}: the Easy Apply save is not used`);
      assert.equal(btn.innerHTML, 'Apply Now', `${job.Company}: the button keeps its text`);
    }
  });

  test(`${file}: an Easy Apply vacancy still goes to the hirer dashboard`, async () => {
    const probe = harness(file);
    for (const job of [
      { id: 201, Company: 'hire.msc recruiter', posted_by: 'user-9', hirer_email: 'hr@example.com', 'Application ID': 'hr@example.com' },
      { id: 202, Company: 'MSC exclusive Easy Apply', is_exclusive: true, hirer_email: teamAddress(probe.source), 'Application ID': teamAddress(probe.source) },
      { id: 203, Company: 'MSC address only', 'Application ID': ` ${teamAddress(probe.source).toUpperCase()} ` },
    ]) {
      const h = harness(file);
      assert.equal(h.isRecruiterPostedJob(job), true, job.Company);
      const btn = button();
      assert.equal(await h.recordApplication(job, btn), true, job.Company);
      assert.equal(h.calls.inserts.length, 1, `${job.Company}: saved once`);
      assert.equal(h.calls.inserts[0].table, 'job_applications');
      assert.equal(h.calls.marked.length, 0);
      assert.match(h.calls.toasts.at(-1).message, DASHBOARD, job.Company);
      assert.match(btn.innerHTML, /Applied/);
      assert.equal(btn.disabled, false, 'clickable again, so a second click explains it is already applied');
      assert.equal(btn.style.pointerEvents, '');
    }
  });

  test(`${file}: Easy Apply when already applied (unique key) still counts as sent`, async () => {
    const h = harness(file, { insertError: { code: '23505' } });
    const btn = button();
    assert.equal(await h.recordApplication({ id: 301, posted_by: 'u', hirer_email: 'hr@example.com' }, btn), true);
    assert.match(h.calls.toasts.at(-1).message, DASHBOARD);
  });

  test(`${file}: Easy Apply that fails to save says so and gives the button back`, async () => {
    const h = harness(file, { insertError: { code: '500', message: 'down' } });
    const btn = button();
    const quiet = console.error;
    console.error = () => {};
    try {
      assert.equal(await h.recordApplication({ id: 302, posted_by: 'u', hirer_email: 'hr@example.com' }, btn), false);
    } finally {
      console.error = quiet;
    }
    assert.equal(h.calls.toasts.length, 1);
    assert.doesNotMatch(h.calls.toasts[0].message, DASHBOARD);
    assert.equal(h.calls.toasts[0].type, 'error');
    assert.equal(btn.innerHTML, 'Apply Now');
    assert.equal(btn.disabled, false);
    assert.equal(btn.style.pointerEvents, '');
    assert.equal(h.env.pendingRecruiterApplications.size, 0, 'a retry is allowed');
  });

  test(`${file}: Easy Apply with the assessment left open does not save and gives the button back`, async () => {
    const h = harness(file, { assessmentPasses: false });
    const btn = button();
    assert.equal(await h.recordApplication({ id: 303, posted_by: 'u', hirer_email: 'hr@example.com' }, btn), false);
    assert.equal(h.calls.inserts.length, 0);
    assert.doesNotMatch(h.calls.toasts.at(-1).message, DASHBOARD);
    assert.equal(btn.innerHTML, 'Apply Now');
    assert.equal(btn.disabled, false);
    assert.equal(h.env.pendingRecruiterApplications.size, 0);
  });

  test(`${file}: in the job popup, the link or mail opens before the application is noted`, () => {
    const source = read(file);
    for (const [label, opener] of [['modalExternalApplyBtn', /openApplyLinks\(/], ['modalSimpleApplyBtn', /window\.open\(applyLink, '_blank'\)/]]) {
      const start = source.indexOf(`${label}.addEventListener('click'`);
      assert.ok(start >= 0, `${file}: ${label} handler`);
      const handler = source.slice(start, source.indexOf('\n            });', start));
      const linkBranch = handler.slice(handler.indexOf('} else {'));
      const open = linkBranch.search(opener);
      const note = linkBranch.indexOf('recordApplication(');
      assert.ok(open > 0 && note > open, `${file} ${label}: open first, then note the application`);
      assert.doesNotMatch(linkBranch, /await recordApplication\(/, `${file} ${label}: nothing is awaited before or after opening`);
    }
  });
}

test('portal3.js: Apply Now pressed while the link loads opens a link before noting, saves before a mail, and an Easy Apply address never opens a mail', () => {
  const source = read('scripts/portal3.js');
  const start = source.indexOf('const handleUnlockAndApply = async');
  const body = source.slice(start, source.indexOf('friendlyApplicationLoadError(error)', start));
  const easyCheck = body.indexOf('if (isRecruiterPostedJob(unlockedJob)) {');
  const mailSave = body.indexOf('await recordApplication(unlockedJob,', easyCheck + 1);
  const mailOpen = body.indexOf('window.location.href = targetApplyLink');
  const linkOpen = body.indexOf('openApplyLinks(details.applicationId,');
  const lastNote = body.lastIndexOf('recordApplication(unlockedJob,');
  assert.ok(easyCheck > 0, 'checks for Easy Apply once the Application ID is known');
  assert.ok(easyCheck < mailOpen && easyCheck < linkOpen, 'the Easy Apply check comes before anything opens');
  assert.match(body.slice(easyCheck, mailOpen), /return;/, 'Easy Apply stops before the mail/link opener');
  // A mailto navigation can cancel a save in flight: the save finishes first (a mail needs no click to open).
  assert.ok(mailSave > easyCheck && mailSave < mailOpen, 'the application is saved before the mail opens');
  // A new tab needs the click: the link opens first, then the application is noted.
  assert.ok(linkOpen < lastNote, 'the link opens before the application is noted');
  assert.doesNotMatch(body.slice(linkOpen), /await recordApplication\(/);
});

test('portal-email.js: a job is saved under its own portal, and an id from another portal does not block the save', () => {
  const source = read('scripts/portal-email.js');
  const body = functionSource(source, 'async function markJobAsApplied(job) {');
  assert.doesNotMatch(body, /currentTable/, 'the UUID piggyback uses the job\'s own portal, not the page default');
  assert.doesNotMatch(body, /if \(!currentSession \|\| appliedJobIds\.has\(job\.id\)\) return;/, 'the cross-portal id set alone must not skip the save');
});
