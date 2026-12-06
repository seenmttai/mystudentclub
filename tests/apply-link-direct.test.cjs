const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

// The "View Application Details & Link to Apply" tap is gone: a signed-in student gets the
// application link as soon as a job opens. The link still goes through BrowserGuard (challenge,
// proof-of-work, device key), which exists to keep bots and job scrapers out, so it must never be
// read straight from the database by the page. When the Worker cannot be reached (office firewall,
// blocker, patchy data, preview link) the student sees plain words and a Try again button.
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'scripts', 'portal3.js'), 'utf8');

function loaderSource() {
  const start = source.indexOf('const applicationDetailsCache = new Map();');
  const fnStart = source.indexOf('function friendlyApplicationLoadError(');
  assert.ok(start >= 0 && fnStart > start, 'portal3.js should define the application link loader');
  const end = source.indexOf('}', source.indexOf('return message;', fnStart)) + 1;
  return source.slice(start, end);
}

function loadHelpers({ guardResult, guardThrows } = {}) {
  const calls = { guard: 0, tables: [] };
  const ctx = {
    console: { warn() {}, error() {}, log() {} },
    setTimeout,
    currentTable: 'Articleship Jobs',
    currentSession: { user: { id: 'u1' }, access_token: 't' },
    BROWSER_GUARD_WORKER_URL: 'https://guard.example',
    getCachedUnlockedJob: () => null,
    unlockJobDetails: async (job, tableName, session, options) => {
      calls.guard += 1;
      calls.tables.push(tableName);
      calls.endpoint = options?.endpoint;
      await new Promise((r) => setTimeout(r, 5));
      if (guardThrows) throw guardThrows;
      return guardResult;
    }
  };
  vm.runInNewContext(`${loaderSource()}
    this.load = loadApplicationDetails; this.cached = getCachedApplicationDetails; this.friendly = friendlyApplicationLoadError;`, ctx);
  return { ...ctx, calls };
}

test('the reveal button is gone; signed-in students get the link without a tap', () => {
  assert.doesNotMatch(source, /btnRevealAppId/);
  assert.doesNotMatch(source, /View Application Details & Link to Apply/);
  assert.match(source, /Loading application link/);
});

test('the link comes through BrowserGuard, and the page never reads it from the database itself', async () => {
  const h = loadHelpers({ guardResult: { applicationId: 'https://jobs.example/apply', description: 'Full JD' } });
  const details = await h.load({ id: 7 });
  assert.equal(details.applicationId, 'https://jobs.example/apply');
  assert.equal(details.description, 'Full JD');
  assert.equal(h.calls.guard, 1);
  assert.equal(h.calls.endpoint, 'https://guard.example');
  // No database read of the link column anywhere in the loader: that would walk round the bot guard.
  assert.doesNotMatch(loaderSource(), /supabaseClient|\.from\(|Application ID/);
});

test('opening the same job twice, or twice at once, unlocks it once', async () => {
  const h = loadHelpers({ guardResult: { applicationId: 'hr@example.com', description: null } });
  const [a, b] = await Promise.all([h.load({ id: 9 }), h.load({ id: 9 })]);
  assert.equal(a, b);
  await h.load({ id: 9 });
  assert.equal(h.calls.guard, 1, 'one challenge per job opened');
  assert.equal(h.cached({ id: 9 }).applicationId, 'hr@example.com');
  await h.load({ id: 10 });
  assert.equal(h.calls.guard, 2, 'another job is another unlock');
});

test('when the Worker cannot be reached the error is shown in plain words, and Try again unlocks again', async () => {
  const h = loadHelpers({ guardThrows: new TypeError('Failed to fetch') });
  await assert.rejects(h.load({ id: 5 }), (err) => {
    assert.equal(h.friendly(err), "Couldn't load the application link. Check your internet and try again.");
    return true;
  });
  await assert.rejects(h.load({ id: 5 }));
  assert.equal(h.calls.guard, 2, 'a failed load is not cached');
});

test('server messages from BrowserGuard are kept; browser network errors are reworded', () => {
  const h = loadHelpers();
  assert.equal(h.friendly(new Error('Verify your account before viewing application details')), 'Verify your account before viewing application details');
  assert.match(h.friendly(new TypeError('Load failed')), /Check your internet/);
  assert.match(h.friendly(new Error('NetworkError when attempting to fetch resource.')), /Check your internet/);
  assert.match(h.friendly(null), /Check your internet/);
});

test('a late description fetch never puts the masked text back on a loaded job', () => {
  // www fetches the description separately; if it lands after the link loaded, it must not re-mask.
  const at = source.search(/select\(['"]Description['"]\)/);
  if (at < 0) return; // mobile has no separate description fetch
  const callback = source.slice(at, at + 1500);
  assert.match(callback, /getCachedApplicationDetails\(job\)/);
  assert.match(callback, /isShowingThisJob\(\)/);
});

test('Apply Now never opens a blank "#" tab when a job has no link', () => {
  // The opener is master's openApplyLinks (several links, queued tabs); the "#" guard stays in front of it.
  assert.match(source, /applyLink && applyLink !== ['"]#['"]\) openApplyLinks\(/);
  assert.match(source, /targetApplyLink && targetApplyLink !== ['"]#['"]/);
});

test('an expired session sends the student to sign in instead of retrying forever', () => {
  assert.match(source, /error\?\.status === 401/);
  assert.match(source, /Sign in again/);
});
