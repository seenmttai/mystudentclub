const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '..');
const pageDir = path.join(root, 'msc-ca-fresher-program');
const html = fs.readFileSync(path.join(pageDir, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(pageDir, 'sections.css'), 'utf8');
const scriptJs = fs.readFileSync(path.join(pageDir, 'script.js'), 'utf8');
const waitlistHelperSrc = fs.readFileSync(path.join(root, 'scripts', 'notify-waitlist.js'), 'utf8');
const waitlistControllerSrc = fs.readFileSync(path.join(pageDir, 'waitlist-controller.js'), 'utf8');
const enrolledSrc = fs.readFileSync(path.join(root, 'scripts', 'program-enrolled.js'), 'utf8');
const waitlistController = require(path.join(pageDir, 'waitlist-controller.js'));
const calc = require(path.join(root, 'scripts', 'fresher-ctc-calculator.js'));

function createHarness({
  session = null,
  getSessionImpl = null,
  insertImpl = async () => ({ error: null }),
  rpcImpl = async (name) => ({ data: name === 'is_on_waitlist' ? false : null, error: null }),
  enrollmentRows = [],
  enrollmentForUser = null,
  deferEnrolledScript = false,
  omitEmailDeps = false,
  notificationPermission = 'default',
  requestPermission = async () => 'denied',
  swRegistered = true,
  pushSubActive = true,
  storage = {},
  disableStorage = false,
  disableCrypto = false,
  authTimeoutMs = undefined,
  fetchImpl = async () => ({ ok: true, json: async () => ({ success: true }) }),
  reload = null,
  firebase = null,
  loadScript = null
} = {}) {
  const dom = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
  const { window } = dom;
  const { document } = window;

  if (!disableStorage) {
    Object.entries(storage).forEach(([k, v]) => window.localStorage.setItem(k, v));
  } else {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new Error('SecurityError: storage denied'); }
    });
  }

  let cryptoCalls = 0;
  if (disableCrypto) {
    Object.defineProperty(window, 'crypto', { configurable: true, value: undefined });
  } else {
    const nodeCrypto = require('node:crypto');
    Object.defineProperty(window, 'crypto', {
      configurable: true,
      value: {
        getRandomValues: (arr) => {
          cryptoCalls++;
          return nodeCrypto.randomFillSync(arr);
        }
      }
    });
  }

  window.Notification = { permission: notificationPermission, requestPermission };
  Object.defineProperty(window.navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: async () => ({ scope: '/', pushManager: { getSubscription: async () => (pushSubActive ? { endpoint: 'https://fcm' } : null) } }),
      getRegistration: async () => (swRegistered ? { scope: '/', pushManager: { getSubscription: async () => (pushSubActive ? { endpoint: 'https://fcm' } : null) } } : undefined)
    }
  });
  window.HTMLElement.prototype.scrollIntoView = () => {};

  const authListeners = [];
  let unsubscribed = false;
  let currentSession = session;
  let getSessionCalls = 0;
  const abortSignals = [];

  function wrapSignalAware(promiseFactory) {
    let sig = null;
    const p = {
      abortSignal(s) {
        sig = s;
        if (s) abortSignals.push(s);
        return p;
      },
      then(res, rej) {
        return Promise.resolve(promiseFactory(sig)).then(res, rej);
      },
      catch(rej) {
        return Promise.resolve(promiseFactory(sig)).catch(rej);
      }
    };
    return p;
  }

  const client = {
    auth: {
      getSession: async () => {
        getSessionCalls++;
        if (getSessionImpl) return await getSessionImpl();
        return { data: { session: currentSession } };
      },
      onAuthStateChange: (cb) => {
        authListeners.push(cb);
        return { data: { subscription: { unsubscribe: () => { unsubscribed = true; } } } };
      }
    },
    rpc: (name, args) => wrapSignalAware((sig) => rpcImpl(name, args, sig)),
    from: (table) => {
      if (table === 'enrollment') {
        return {
          select: () => ({
            eq: (_col, uid) => wrapSignalAware(async (sig) => ({
              data: enrollmentForUser ? await enrollmentForUser(uid, sig) : enrollmentRows,
              error: null
            }))
          })
        };
      }
      return { insert: (row) => wrapSignalAware((sig) => insertImpl(row, sig)) };
    }
  };

  if (!omitEmailDeps) {
    window.supabaseClient = client;
    window.getSupabaseClient = () => client;
    vm.runInContext(waitlistHelperSrc, dom.getInternalVMContext());
  }

  // Mirror production order: waitlist-controller.js runs first and claims ownership synchronously before program-enrolled.js executes
  const ctrl = waitlistController.init(document, {
    win: window,
    supabaseClient: omitEmailDeps ? null : client,
    waitlistHelper: omitEmailDeps ? null : window.MSCWaitlist,
    storage: disableStorage ? undefined : window.localStorage,
    authTimeoutMs,
    fetch: fetchImpl,
    reload: reload || undefined,
    firebase,
    loadScript
  });

  if (!deferEnrolledScript) {
    vm.runInContext(enrolledSrc, dom.getInternalVMContext());
  }

  const snapshotStorage = () => {
    const out = {};
    if (disableStorage) return out;
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      out[k] = window.localStorage.getItem(k);
    }
    return out;
  };

  return {
    dom, window, document, ctrl, client, snapshotStorage,
    injectEnrolledScript: () => vm.runInContext(enrolledSrc, dom.getInternalVMContext()),
    getCryptoCalls: () => cryptoCalls,
    getSessionCalls: () => getSessionCalls,
    getAbortSignals: () => abortSignals,
    setSession: (s) => { currentSession = s || null; },
    emitAuth: (ev, s) => {
      currentSession = s || null;
      authListeners.forEach((cb) => cb(ev, s));
    },
    wasUnsubscribed: () => unsubscribed
  };
}

test('1. Production defer script order (interactive readyState), ownership claim & fallback, global [hidden], CSPRNG wk_ key, and session-only anon email', async () => {
  const waitlistIdx = html.indexOf('<script src="waitlist-controller.js');
  const enrolledIdx = html.indexOf('<script src="/scripts/program-enrolled.js');
  assert.ok(waitlistIdx >= 0 && enrolledIdx >= 0 && waitlistIdx < enrolledIdx, 'waitlist-controller.js precedes program-enrolled.js in production HTML');
  assert.match(html, /<script src="script\.js[^"]*"[^>]*onerror="[^"]*ui-failed/);
  assert.match(html, /<script src="waitlist-controller\.js[^"]*"[^>]*onerror="[^"]*wl-failed/);
  assert.match(css, /^\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/m);
  assert.match(html, /wl-pending.*ui-pending/);
  assert.match(enrolledSrc, /name:\s*'MSC CA Fresher Program'/);

  // Real browser-wrapper production test with readyState='interactive' and NO pre-assigned enrolledOwner
  {
    const domProd = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
    const w = domProd.window;
    Object.defineProperty(w.document, 'readyState', { configurable: true, value: 'interactive' });
    let sessCount = 0;
    let enrollCount = 0;
    const prodClient = {
      auth: {
        getSession: async () => { sessCount++; return { data: { session: { user: { id: 'uProd', email: 'prod@example.com' } } } }; },
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
      },
      rpc: async () => ({ data: false, error: null }),
      from: () => ({ select: () => ({ eq: async () => { enrollCount++; return { data: [{ course: 'msc-ca-freshers-program' }], error: null }; } }) })
    };
    w.supabaseClient = prodClient;
    w.getSupabaseClient = () => prodClient;
    vm.runInContext(waitlistHelperSrc, domProd.getInternalVMContext());
    vm.runInContext(waitlistControllerSrc, domProd.getInternalVMContext());
    vm.runInContext(enrolledSrc, domProd.getInternalVMContext());
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(sessCount, 1, 'exactly 1 session call when waitlist-controller precedes program-enrolled in interactive readyState');
    assert.equal(enrollCount, 1, 'exactly 1 enrollment query (program-enrolled autoStart skipped cleanly)');
    assert.equal(w.document.documentElement.classList.contains('msc-enrolled'), true);
    assert.equal(w.document.getElementById('faqItemNextBatch').hidden, true);
    assert.equal(w.document.querySelector('#faq .pk-item:not([hidden]) .day-eyebrow').textContent.trim(), 'Question 01 of 05');
  }

  // Controller-omitted fallback test with readyState='interactive': program-enrolled auto-runs AND cleans up FAQ #5
  {
    const domFallback = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
    const w = domFallback.window;
    Object.defineProperty(w.document, 'readyState', { configurable: true, value: 'interactive' });
    let sessCount = 0;
    let enrollCount = 0;
    const fbClient = {
      auth: {
        getSession: async () => { sessCount++; return { data: { session: { user: { id: 'uFb', email: 'fb@example.com' } } } }; }
      },
      from: () => ({ select: () => ({ eq: async () => { enrollCount++; return { data: [{ course: 'msc-ca-freshers-program' }], error: null }; } }) })
    };
    w.supabaseClient = fbClient;
    w.getSupabaseClient = () => fbClient;
    vm.runInContext(enrolledSrc, domFallback.getInternalVMContext());
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(sessCount, 1, 'fallback program-enrolled queries session once when controller is absent');
    assert.equal(enrollCount, 1, 'fallback program-enrolled queries enrollment once when controller is absent');
    assert.equal(w.document.documentElement.classList.contains('msc-enrolled'), true);
    assert.equal(w.document.getElementById('faqItemNextBatch').hidden, true, 'fallback hides next-batch FAQ');
    assert.equal(w.document.querySelector('#faq .pk-item:not([hidden]) .day-eyebrow').textContent.trim(), 'Question 01 of 05', 'fallback renumbers remaining 5 FAQs');
  }

  const inserts = [];
  const h1 = createHarness({
    storage: {
      'msc_waitlist_v3_fresher-program-notify_anon': JSON.stringify({ emailConfirmed: true, email: 'stale@example.com', verifiedAt: Date.now() })
    },
    insertImpl: async (row) => { inserts.push(row); return { error: null }; }
  });
  await h1.ctrl.authReady;
  assert.equal(h1.getSessionCalls(), 1);
  assert.equal(h1.document.documentElement.dataset.emailReady, '1');
  assert.equal(h1.document.getElementById('waitlistEmailForm').hidden, false);
  assert.equal(h1.document.getElementById('heroFallbackWaitlistLink').hidden, true);
  assert.equal(h1.document.getElementById('footerFallbackWaitlistLink').hidden, true);
  assert.equal(h1.window.localStorage.getItem('msc_waitlist_v3_fresher-program-notify_anon'), null);

  h1.document.getElementById('waitlistEmailInput').value = '  Alice@Example.COM ';
  h1.document.getElementById('waitlistEmailForm').dispatchEvent(new h1.window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 25));

  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].email, 'alice@example.com');
  assert.match(inserts[0].key, /^wk_[0-9a-f]{32}$/);
  assert.ok(h1.getCryptoCalls() >= 1);
  assert.equal(h1.document.getElementById('mscWaitlistToast'), null);
  assert.equal(h1.document.getElementById('notifyStatusToast').classList.contains('show'), true);

  const sharedStorage = h1.snapshotStorage();
  h1.ctrl.destroy();

  const h2 = createHarness({ storage: sharedStorage });
  await h2.ctrl.authReady;
  assert.equal(h2.document.getElementById('heroNotifyBtn').classList.contains('is-confirmed'), false);
  assert.doesNotMatch(h2.document.getElementById('notifyStatus').textContent, /alice@example\.com/);
  h2.ctrl.destroy();
});

test('2. Returning anonymous email hitting 23505 uses uniform non-enumerating wording; missing CSPRNG fails cleanly', async () => {
  const h1 = createHarness({
    insertImpl: async () => ({ error: { code: '23505', message: 'duplicate email' } })
  });
  await h1.ctrl.authReady;
  h1.document.getElementById('waitlistEmailInput').value = 'returning@example.com';
  await h1.ctrl.handleEmailSubmit();
  assert.equal(h1.document.getElementById('heroNotifyBtn').classList.contains('is-confirmed'), true);
  // Uniform wording for anonymous visitor (never reveals whether a third-party address existed previously)
  assert.equal(h1.document.getElementById('notifyStatus').textContent, 'Saved. We’ll email returning@example.com when registration opens.');
  h1.ctrl.destroy();

  let insertCalled = false;
  const hNoCrypto = createHarness({
    disableCrypto: true,
    insertImpl: async () => { insertCalled = true; return { error: null }; }
  });
  await hNoCrypto.ctrl.authReady;
  const noCryptoRes = await hNoCrypto.window.MSCWaitlist.joinEmail(hNoCrypto.client, 'ca-fresher', 'nocrypto@example.com');
  assert.doesNotMatch(waitlistHelperSrc, /createWaitlistKey[\s\S]*Math\.random/);
  assert.equal(noCryptoRes.ok, false);
  assert.equal(noCryptoRes.status, 'no-crypto');
  assert.equal(insertCalled, false);
  hNoCrypto.ctrl.destroy();
});

test('3. Missing Supabase/waitlist deps preserve live mailto fallbacks and route push denial/errors to mailto link', async () => {
  const h = createHarness({ omitEmailDeps: true, notificationPermission: 'default', requestPermission: async () => 'denied' });
  await h.ctrl.authReady;
  assert.equal(h.document.documentElement.dataset.emailReady, undefined);
  assert.equal(h.document.getElementById('waitlistEmailForm').hidden, true);
  assert.equal(h.document.getElementById('heroFallbackWaitlistLink').hidden, false);
  assert.equal(h.document.getElementById('footerFallbackWaitlistLink').hidden, false);
  assert.equal(h.document.getElementById('waitlistFallbackNote').hidden, false);
  assert.equal(h.document.getElementById('enableBrowserAlertsBtn').hidden, false, 'browser alerts remain available independently');

  // Permission denial when email deps are missing updates status and directs focus to mailto link
  await h.ctrl.handlePushClick();
  assert.match(h.document.getElementById('notifyStatus').textContent, /email link/i);
  assert.equal(h.document.activeElement, h.document.querySelector('#waitlistFallbackNote a[href^="mailto:"]'));
  h.ctrl.destroy();

  // Firebase error when email deps are missing updates status (no stale "Requesting..."!) and focuses mailto link
  const hErr = createHarness({
    omitEmailDeps: true,
    notificationPermission: 'granted',
    requestPermission: async () => 'granted',
    loadScript: async () => { throw new Error('firebase down'); }
  });
  await hErr.ctrl.authReady;
  await hErr.ctrl.handlePushClick();
  assert.match(hErr.document.getElementById('notifyStatus').textContent, /email link|couldn’t turn on/i);
  assert.doesNotMatch(hErr.document.getElementById('notifyStatus').textContent, /Requesting browser alert/i);
  assert.equal(hErr.document.activeElement, hErr.document.querySelector('#waitlistFallbackNote a[href^="mailto:"]'));
  hErr.ctrl.destroy();
});

test('4. Slow-network enrollment resolving AFTER authTimeoutMs AND delayed MSCProgramEnrolled injection still enroll cleanly', async () => {
  let resolveSlowEnroll;
  const h = createHarness({
    session: { user: { id: 'uSlow', email: 'slow@example.com' } },
    authTimeoutMs: 25,
    deferEnrolledScript: true,
    enrollmentForUser: async () => {
      await new Promise((r) => { resolveSlowEnroll = r; });
      return [{ course: 'msc-ca-freshers-program' }];
    }
  });
  await h.ctrl.authReady;
  assert.equal(h.document.documentElement.classList.contains('msc-enrolled'), false, 'shows waitlist temporarily on slow enrollment');

  // Inject MSCProgramEnrolled late, then resolve the original slow query -> enrolled UI activates safely!
  h.injectEnrolledScript();
  resolveSlowEnroll();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(h.document.documentElement.classList.contains('msc-enrolled'), true, 'late enrollment response applies showEnrolled()');
  assert.equal(h.document.getElementById('faqItemNextBatch').hidden, true);
  h.ctrl.destroy();
});

test('5. Pre-boot auth events preserve memory-only drafts (zero account PII leak), cancel pre-session SIGNED_OUT, wait on boot enrollment, and preserve enrolled identity', async () => {
  // Parameterized across all 3 startup event types: pre-boot email stays in memory and NEVER leaks into account localStorage
  for (const evType of ['INITIAL_SESSION', 'SIGNED_IN', 'TOKEN_REFRESHED']) {
    let resolveSession;
    const sessP = new Promise((r) => { resolveSession = r; });
    let releaseInsert;
    const h = createHarness({
      getSessionImpl: () => sessP,
      insertImpl: async () => {
        await new Promise((r) => { releaseInsert = r; });
        return { error: null };
      }
    });
    const input = h.document.getElementById('waitlistEmailInput');
    const preEmail = `pre-${evType.toLowerCase()}@example.com`;
    input.value = preEmail;
    input.dispatchEvent(new h.window.Event('input', { bubbles: true }));
    const submitP = h.ctrl.handleEmailSubmit();
    await new Promise((r) => setTimeout(r, 10));

    const sess = { user: { id: `u-${evType}`, email: `acct-${evType}@example.com` } };
    h.emitAuth(evType, sess);
    resolveSession({ data: { session: sess } });
    await h.ctrl.authReady;
    releaseInsert();
    await submitP;
    assert.equal(h.ctrl.getState().confirmedEmail, preEmail, `preserved in memory across ${evType}`);
    const snap = JSON.stringify(h.snapshotStorage());
    assert.equal(snap.includes(preEmail), false, `pre-boot anonymous email NEVER promoted into account localStorage on ${evType}`);
    h.ctrl.destroy();
  }

  // SIGNED_OUT arriving while initial getSession() itself is still pending MUST invalidate older session result
  {
    let resolvePendingSess;
    const hPreOut = createHarness({
      getSessionImpl: () => new Promise((r) => { resolvePendingSess = r; }),
      enrollmentForUser: async () => [{ course: 'msc-ca-freshers-program' }]
    });
    await new Promise((r) => setTimeout(r, 10));
    hPreOut.emitAuth('SIGNED_OUT', null);
    resolvePendingSess({ data: { session: { user: { id: 'uOld', email: 'old@example.com' } } } });
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(hPreOut.ctrl.getState().activeScope, 'anon', 'pre-session SIGNED_OUT prevents older session from restoring');
    assert.equal(hPreOut.document.documentElement.classList.contains('msc-enrolled'), false);
    hPreOut.ctrl.destroy();
  }

  // Email submit during pending boot enrollment check waits before writing to DB, avoiding waitlist write for enrolled user
  {
    let resolveBootEnr;
    let writes = 0;
    const hBootEnr = createHarness({
      session: { user: { id: 'uEnrBoot', email: 'enr@example.com' } },
      enrollmentForUser: async () => {
        await new Promise((r) => { resolveBootEnr = r; });
        return [{ course: 'msc-ca-freshers-program' }];
      },
      insertImpl: async () => { writes++; return { error: null }; },
      rpcImpl: async (name) => { if (name === 'join_waitlist') writes++; return { data: false, error: null }; }
    });
    await new Promise((r) => setTimeout(r, 15));
    const inp = hBootEnr.document.getElementById('waitlistEmailInput');
    inp.value = 'draft-during-boot@example.com';
    inp.dispatchEvent(new hBootEnr.window.Event('input', { bubbles: true }));
    const subP = hBootEnr.ctrl.handleEmailSubmit();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(writes, 0, 'waitlist DB write waited while initial enrollment check was in flight');
    resolveBootEnr();
    await subP;
    await hBootEnr.ctrl.authReady;
    assert.equal(writes, 0, 'enrolled student never inserted into waitlist');
    assert.equal(hBootEnr.document.documentElement.classList.contains('msc-enrolled'), true);
    hBootEnr.ctrl.destroy();
  }

  // Initial enrollment commits activeScope so same-user SIGNED_IN & TOKEN_REFRESHED do NOT reload, while SIGNED_OUT DOES reload
  {
    let reloads = 0;
    const hEnrId = createHarness({
      session: { user: { id: 'uEnrId', email: 'paid@example.com' } },
      enrollmentForUser: async () => [{ course: 'msc-ca-freshers-program' }],
      reload: () => { reloads++; }
    });
    await hEnrId.ctrl.authReady;
    assert.equal(hEnrId.document.documentElement.classList.contains('msc-enrolled'), true);
    assert.equal(hEnrId.ctrl.getState().activeScope, 'uEnrId', 'activeScope committed upon initial enrollment');
    hEnrId.emitAuth('SIGNED_IN', { user: { id: 'uEnrId', email: 'paid@example.com' } });
    hEnrId.emitAuth('TOKEN_REFRESHED', { user: { id: 'uEnrId', email: 'paid@example.com' } });
    assert.equal(reloads, 0, 'same-user SIGNED_IN / TOKEN_REFRESHED do not reload enrolled page');
    hEnrId.emitAuth('SIGNED_OUT', null);
    assert.equal(reloads, 1, 'SIGNED_OUT reloads enrolled page');
    hEnrId.ctrl.destroy();
  }

  // SIGNED_OUT during initial enrollment lookup MUST cancel A's pending enrollment/email
  let resolveEnrollA;
  const hOut = createHarness({
    session: { user: { id: 'uA', email: 'a@example.com' } },
    enrollmentForUser: async () => {
      await new Promise((r) => { resolveEnrollA = r; });
      return [{ course: 'msc-ca-freshers-program' }];
    }
  });
  await new Promise((r) => setTimeout(r, 15));
  hOut.emitAuth('SIGNED_OUT', null);
  resolveEnrollA();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(hOut.ctrl.getState().activeScope, 'anon');
  assert.equal(hOut.document.documentElement.classList.contains('msc-enrolled'), false, 'SIGNED_OUT during boot cancelled stale enrollment');
  hOut.ctrl.destroy();

  // Same-user SIGNED_IN (tab focus) during boot enrollment check MUST NOT wipe dirty draft
  let resolveEnrollSame;
  const hSame = createHarness({
    session: { user: { id: 'uSame', email: 'same@example.com' } },
    enrollmentForUser: async () => {
      await new Promise((r) => { resolveEnrollSame = r; });
      return [];
    }
  });
  await new Promise((r) => setTimeout(r, 15));
  const inputSame = hSame.document.getElementById('waitlistEmailInput');
  inputSame.value = 'my-draft@example.com';
  inputSame.dispatchEvent(new hSame.window.Event('input', { bubbles: true }));
  hSame.emitAuth('SIGNED_IN', { user: { id: 'uSame', email: 'same@example.com' } });
  resolveEnrollSame();
  await hSame.ctrl.authReady;
  assert.equal(inputSame.value, 'my-draft@example.com', 'same-user tab-focus SIGNED_IN did not wipe dirty draft');
  hSame.ctrl.destroy();
});

test('6. Deliberately emptied draft stays open during delayed confirmed lookup AND concurrent push completion NEVER overwrites #waitlistEmailError', async () => {
  // Part A: cleared empty draft stays open
  let resolveLookup;
  const hEmpty = createHarness({
    session: { user: { id: 'u-empty', email: 'saved@example.com' } },
    rpcImpl: async (name) => {
      if (name === 'is_on_waitlist') return await new Promise((r) => { resolveLookup = r; });
      return { data: null, error: null };
    }
  });
  await new Promise((r) => setTimeout(r, 15));
  const inputEmpty = hEmpty.document.getElementById('waitlistEmailInput');
  inputEmpty.value = '';
  inputEmpty.dispatchEvent(new hEmpty.window.Event('input', { bubbles: true }));
  resolveLookup({ data: true, error: null });
  await hEmpty.ctrl.authReady;
  assert.equal(hEmpty.document.getElementById('waitlistEmailForm').hidden, false, 'deliberately emptied draft keeps form open');
  hEmpty.ctrl.destroy();

  // Part B: concurrent push resolution leaves #waitlistEmailError intact
  let resolvePerm;
  const hBoth = createHarness({
    notificationPermission: 'default',
    requestPermission: () => new Promise((r) => { resolvePerm = r; }),
    firebase: { apps: [{}], initializeApp() {}, messaging: () => ({ getToken: async () => 'tok_ok' }) }
  });
  await hBoth.ctrl.authReady;
  const pushP = hBoth.ctrl.handlePushClick();
  hBoth.document.getElementById('waitlistEmailInput').value = 'bad..email';
  await hBoth.ctrl.handleEmailSubmit();
  assert.equal(hBoth.document.getElementById('waitlistEmailError').hidden, false);
  assert.match(hBoth.document.getElementById('waitlistEmailError').textContent, /valid email/i);

  resolvePerm('granted');
  await pushP;
  assert.equal(hBoth.document.getElementById('waitlistEmailInput').getAttribute('aria-invalid'), 'true');
  assert.equal(hBoth.document.getElementById('waitlistEmailError').hidden, false, 'push completion never hides or overwrites email validation error');
  assert.match(hBoth.document.getElementById('waitlistEmailError').textContent, /valid email/i);
  hBoth.ctrl.destroy();

  // Part C: Concurrent email failure + push success retains BOTH messages in #notifyStatus
  {
    let resolvePermC;
    const hCol = createHarness({
      notificationPermission: 'default',
      requestPermission: () => new Promise((r) => { resolvePermC = r; }),
      insertImpl: async () => ({ error: { message: 'db unavailable' } }),
      firebase: { apps: [{}], initializeApp() {}, messaging: () => ({ getToken: async () => 'tok_ok2' }) }
    });
    await hCol.ctrl.authReady;
    const pPush = hCol.ctrl.handlePushClick();
    hCol.document.getElementById('waitlistEmailInput').value = 'fail-email@example.com';
    await hCol.ctrl.handleEmailSubmit();
    assert.match(hCol.document.getElementById('notifyStatus').textContent, /couldn’t save/i);
    resolvePermC('granted');
    await pPush;
    const combined = hCol.document.getElementById('notifyStatus').textContent;
    assert.match(combined, /couldn’t save/i, 'push success did not overwrite email failure');
    assert.match(combined, /browser alerts enabled/i, 'push success also shown alongside email failure');
    hCol.ctrl.destroy();
  }

  // Part D: Keyless custom-email 23505 for signed-in user stays session-only and never reconciles against account null-key lookup
  {
    const hCustom = createHarness({
      session: { user: { id: 'uCustom', email: 'account@example.com' } },
      insertImpl: async () => ({ error: { code: '23505', message: 'duplicate' } }),
      rpcImpl: async (name) => ({ data: name === 'is_on_waitlist' ? true : null, error: null })
    });
    await hCustom.ctrl.authReady;
    hCustom.document.getElementById('waitlistEmailInput').value = 'custom-other@example.com';
    await hCustom.ctrl.handleEmailSubmit();
    assert.equal(hCustom.ctrl.getState().confirmedEmail, 'custom-other@example.com');
    const cachedRaw = hCustom.window.localStorage.getItem('msc_waitlist_v4_fresher-program-notify_uCustom');
    assert.equal(cachedRaw && cachedRaw.includes('custom-other@example.com'), false, 'keyless custom email is NOT cached in account localStorage');
    hCustom.ctrl.destroy();
  }
});

test('7. WCAG 2.4.3/2.4.7 keyboard focus preservation across direct, delayed hydration, cached push, AND enrollment replacement paths', async () => {
  // Path A: In-form submit moves focus cleanly to #changeWaitlistEmailBtn
  const hForm = createHarness({ insertImpl: async () => ({ error: null }) });
  await hForm.ctrl.authReady;
  const input = hForm.document.getElementById('waitlistEmailInput');
  input.value = 'form-focus@example.com';
  input.focus();
  await hForm.ctrl.handleEmailSubmit();
  assert.equal(hForm.document.activeElement, hForm.document.getElementById('changeWaitlistEmailBtn'));
  hForm.ctrl.destroy();

  // Path B: Remote hero CTA keeps focus ON #heroNotifyBtn via aria-disabled="true"
  const hHero = createHarness({
    session: { user: { id: 'uHero', email: 'hero@example.com' } },
    rpcImpl: async (name) => (name === 'join_waitlist' ? { data: null, error: null } : { data: false, error: null })
  });
  await hHero.ctrl.authReady;
  const heroBtn = hHero.document.getElementById('heroNotifyBtn');
  heroBtn.focus();
  await hHero.ctrl.handleTriggerClick(heroBtn);
  assert.equal(heroBtn.classList.contains('is-confirmed'), true);
  assert.equal(heroBtn.getAttribute('aria-disabled'), 'true');
  assert.equal(heroBtn.disabled, false, 'confirmed hero trigger stays keyboard-focusable');
  assert.equal(hHero.document.activeElement, heroBtn, 'focus remains on hero trigger instead of jumping off-screen');
  hHero.ctrl.destroy();

  // Path C: Browser-alert push button completion moves focus cleanly when pushBtn hides
  const hPush = createHarness({
    notificationPermission: 'default',
    requestPermission: async () => 'granted',
    firebase: { apps: [{}], initializeApp() {}, messaging: () => ({ getToken: async () => 'tok_focus' }) }
  });
  await hPush.ctrl.authReady;
  const pushBtn = hPush.document.getElementById('enableBrowserAlertsBtn');
  pushBtn.focus();
  await hPush.ctrl.handlePushClick();
  assert.equal(pushBtn.hidden, true);
  assert.notEqual(hPush.document.activeElement, hPush.document.body, 'focus never drops to <body> when push button hides');
  assert.equal(hPush.document.activeElement, hPush.document.getElementById('waitlistEmailInput'));
  hPush.ctrl.destroy();

  // Path D: Delayed returning-user confirmation hiding a focused email form recovers focus to #changeWaitlistEmailBtn
  {
    let resolveDelayedLookup;
    const hDelay = createHarness({
      session: { user: { id: 'uDelayFocus', email: 'delay@example.com' } },
      rpcImpl: async (name) => (name === 'is_on_waitlist' ? await new Promise((r) => { resolveDelayedLookup = r; }) : { data: null, error: null })
    });
    await new Promise((r) => setTimeout(r, 15));
    const inp = hDelay.document.getElementById('waitlistEmailInput');
    inp.focus();
    resolveDelayedLookup({ data: true, error: null });
    await hDelay.ctrl.authReady;
    assert.equal(hDelay.document.getElementById('waitlistEmailForm').hidden, true);
    assert.equal(hDelay.document.activeElement, hDelay.document.getElementById('changeWaitlistEmailBtn'), 'delayed hydration recovers focus from hidden email form');
    hDelay.ctrl.destroy();
  }

  // Path E: Cached push verification hiding a focused browser-alert button recovers focus off <body>
  {
    let resolveToken;
    const hCachedPush = createHarness({
      notificationPermission: 'granted',
      storage: { 'msc_waitlist_push_v4_fresher-program-notify': JSON.stringify({ pushConfirmed: true, pushTokenHash: '00000000', savedAt: Date.now() }) },
      firebase: { apps: [{}], initializeApp() {}, messaging: () => ({ getToken: () => new Promise((r) => { resolveToken = r; }) }) }
    });
    await new Promise((r) => setTimeout(r, 15));
    const pBtn = hCachedPush.document.getElementById('enableBrowserAlertsBtn');
    pBtn.focus();
    resolveToken('tok_verified_cached');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(pBtn.hidden, true);
    assert.notEqual(hCachedPush.document.activeElement, hCachedPush.document.body, 'cached push verification recovers focus when pushBtn hides');
    hCachedPush.ctrl.destroy();
  }

  // Path F: Enrollment replacement preserves focus on replaced #heroNotifyBtn link AND on enrolled panel link when form was focused
  {
    const hEnrF1 = createHarness();
    await hEnrF1.ctrl.authReady;
    const heroB = hEnrF1.document.getElementById('heroNotifyBtn');
    heroB.focus();
    hEnrF1.window.MSCProgramEnrolled.showEnrolled(hEnrF1.document, 'fresher');
    const replacedHero = hEnrF1.document.getElementById('heroNotifyBtn');
    assert.equal(replacedHero.tagName, 'A');
    assert.equal(hEnrF1.document.activeElement, replacedHero, 'focus moves to replaced hero course link');
    hEnrF1.ctrl.destroy();

    const hEnrF2 = createHarness();
    await hEnrF2.ctrl.authReady;
    hEnrF2.document.getElementById('waitlistEmailInput').focus();
    hEnrF2.window.MSCProgramEnrolled.showEnrolled(hEnrF2.document, 'fresher');
    assert.equal(hEnrF2.document.activeElement, hEnrF2.document.querySelector('section.notify-section .msc-open-course-btn'), 'focus moves to enrolled panel course link when form is removed');
    hEnrF2.ctrl.destroy();
  }
});

test('8. Rapid A -> B -> A account switch clears toast & outgoing email immediately and rejects stale enrollment', async () => {
  let resolveEnrollB;
  const h = createHarness({
    session: { user: { id: 'uA', email: 'a@example.com' } },
    enrollmentForUser: async (uid) => {
      if (uid === 'uB') {
        await new Promise((r) => { resolveEnrollB = r; });
        return [{ course: 'msc-ca-freshers-program' }];
      }
      return [];
    },
    rpcImpl: async (name) => (name === 'join_waitlist' ? { data: null, error: null } : { data: false, error: null })
  });
  await h.ctrl.authReady;
  await h.ctrl.handleTriggerClick(h.document.getElementById('heroNotifyBtn'));
  assert.match(h.document.getElementById('notifyStatusToast').textContent, /a@example\.com/);

  h.emitAuth('SIGNED_IN', { user: { id: 'uB', email: 'b@example.com' } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(h.ctrl.getState().activeScope, 'uB');
  assert.equal(h.document.getElementById('notifyStatusToast').textContent, '');
  assert.equal(h.document.getElementById('heroNotifyBtn').disabled, true);

  h.emitAuth('SIGNED_IN', { user: { id: 'uA', email: 'a@example.com' } });
  assert.ok(h.getAbortSignals().some((s) => s.aborted), 'account switch immediately aborts stale enrollment request');
  resolveEnrollB();
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(h.document.documentElement.classList.contains('msc-enrolled'), false);
  h.ctrl.destroy();
  assert.equal(h.wasUnsubscribed(), true);
});

test('9. bfcache lifecycle: restoreLock blocks stale A CTA, enrolled pages reload on pageshow, and non-persisted pagehide aborts deferred ops', async () => {
  // Part A: Persisted hide clears activeScope/sessionEmail, restoreLock blocks interaction during deferred restore, and A->B has zero leak
  let resolveRestoreSession;
  let useDeferredRestore = false;
  let joinCalls = 0;
  const h = createHarness({
    session: { user: { id: 'uA', email: 'a@example.com' } },
    getSessionImpl: () => (useDeferredRestore ? new Promise((r) => { resolveRestoreSession = r; }) : Promise.resolve({ data: { session: { user: { id: 'uA', email: 'a@example.com' } } } })),
    rpcImpl: async (name) => {
      if (name === 'join_waitlist') { joinCalls++; return { data: null, error: null }; }
      return { data: false, error: null };
    }
  });
  await h.ctrl.authReady;
  await h.ctrl.handleTriggerClick(h.document.getElementById('heroNotifyBtn'));
  assert.equal(joinCalls, 1);

  const hideEv = new h.window.Event('pagehide');
  Object.defineProperty(hideEv, 'persisted', { value: true });
  h.window.dispatchEvent(hideEv);
  assert.equal(h.ctrl.getState().activeScope, 'anon', 'persisted pagehide clears activeScope');
  assert.equal(h.ctrl.getState().sessionEmail, null, 'persisted pagehide clears sessionEmail');

  useDeferredRestore = true;
  const callsBeforeShow = h.getSessionCalls();
  const showEv = new h.window.Event('pageshow');
  Object.defineProperty(showEv, 'persisted', { value: true });
  h.window.dispatchEvent(showEv);
  assert.equal(h.ctrl.getState().restoreLock, true, 'restoreLock blocks interactions while session reconciles');

  // Attempting to click hero CTA during pending restore MUST be ignored (no stale A join!)
  await h.ctrl.handleTriggerClick(h.document.getElementById('heroNotifyBtn'));
  assert.equal(joinCalls, 1);

  resolveRestoreSession({ data: { session: { user: { id: 'uB', email: 'b@example.com' } } } });
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(h.getSessionCalls(), callsBeforeShow + 1);
  assert.equal(h.ctrl.getState().restoreLock, false);
  assert.equal(h.ctrl.getState().activeScope, 'uB');
  assert.equal(h.window.localStorage.getItem('msc_waitlist_v4_fresher-program-notify_uB'), null);
  h.ctrl.destroy();

  // Part B: Already-enrolled page reloads on persisted pageshow
  let reloaded = false;
  const hEnr = createHarness({
    session: { user: { id: 'uPaid', email: 'paid@example.com' } },
    enrollmentForUser: async () => [{ course: 'msc-ca-freshers-program' }],
    reload: () => { reloaded = true; }
  });
  await hEnr.ctrl.authReady;
  assert.equal(hEnr.document.documentElement.classList.contains('msc-enrolled'), true);
  const showEnr = new hEnr.window.Event('pageshow');
  Object.defineProperty(showEnr, 'persisted', { value: true });
  hEnr.window.dispatchEvent(showEnr);
  assert.equal(reloaded, true, 'already-enrolled page reloads cleanly on bfcache restore');
  hEnr.ctrl.destroy();

  // Part C: Non-persisted pagehide aborts deferred Supabase operation and suppresses DOM/cache mutation
  let releaseDeferredInsert;
  const hNonPersisted = createHarness({
    insertImpl: async () => {
      await new Promise((r) => { releaseDeferredInsert = r; });
      return { error: null };
    }
  });
  await hNonPersisted.ctrl.authReady;
  hNonPersisted.document.getElementById('waitlistEmailInput').value = 'inflight-hide@example.com';
  const inflightP = hNonPersisted.ctrl.handleEmailSubmit();
  await new Promise((r) => setTimeout(r, 15));

  const npHide = new hNonPersisted.window.Event('pagehide');
  Object.defineProperty(npHide, 'persisted', { value: false });
  hNonPersisted.window.dispatchEvent(npHide);
  assert.ok(hNonPersisted.getAbortSignals().some((s) => s.aborted), 'pagehide aborted active AbortSignal');
  releaseDeferredInsert();
  await inflightP;
  assert.equal(hNonPersisted.ctrl.getState().confirmedEmail, null, 'resolved op after pagehide does not mutate state');
  hNonPersisted.ctrl.destroy();

  // Part D: bfcache restore timeout keeps restoreLock=true and reconciles when original session promise later resolves
  {
    let resolveSlowRestore;
    let slowMode = false;
    const hSlowBf = createHarness({
      authTimeoutMs: 25,
      session: { user: { id: 'uA', email: 'a@example.com' } },
      getSessionImpl: () => (slowMode ? new Promise((r) => { resolveSlowRestore = r; }) : Promise.resolve({ data: { session: { user: { id: 'uA', email: 'a@example.com' } } } }))
    });
    await hSlowBf.ctrl.authReady;
    const hEv = new hSlowBf.window.Event('pagehide');
    Object.defineProperty(hEv, 'persisted', { value: true });
    hSlowBf.window.dispatchEvent(hEv);

    slowMode = true;
    const sEv = new hSlowBf.window.Event('pageshow');
    Object.defineProperty(sEv, 'persisted', { value: true });
    hSlowBf.window.dispatchEvent(sEv);
    await new Promise((r) => setTimeout(r, 45));
    assert.equal(hSlowBf.ctrl.getState().restoreLock, true, 'restoreLock stays engaged when bfcache getSession times out');
    assert.equal(hSlowBf.document.getElementById('waitlistFallbackNote').hidden, false, 'mailto fallback exposed during bfcache timeout');

    resolveSlowRestore({ data: { session: { user: { id: 'uLate', email: 'late@example.com' } } } });
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(hSlowBf.ctrl.getState().restoreLock, false, 'late session resolution unlocks restored page');
    assert.equal(hSlowBf.ctrl.getState().activeScope, 'uLate');
    hSlowBf.ctrl.destroy();
  }
});

test('10. Independent email & push channels + real rotated push token resubscription + destroy() AbortSignal teardown', async () => {
  // Part A: Seed cached push token hash, return rotated token -> resubscribes and updates stored hash
  {
    const fetchBodies = [];
    const hRot = createHarness({
      notificationPermission: 'granted',
      storage: { 'msc_waitlist_push_v4_fresher-program-notify': JSON.stringify({ pushConfirmed: true, pushTokenHash: 'oldhash0', savedAt: Date.now() }) },
      firebase: { apps: [{}], initializeApp() {}, messaging: () => ({ getToken: async () => 'rotated_token_new' }) },
      fetchImpl: async (_url, opts) => {
        fetchBodies.push(JSON.parse(opts.body));
        return { ok: true, json: async () => ({ success: true }) };
      }
    });
    await hRot.ctrl.authReady;
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(fetchBodies.length, 1, 'rotated token triggered backend resubscription POST');
    assert.equal(fetchBodies[0].token, 'rotated_token_new');
    const updated = JSON.parse(hRot.window.localStorage.getItem('msc_waitlist_push_v4_fresher-program-notify'));
    assert.notEqual(updated.pushTokenHash, 'oldhash0', 'stored push token hash updated after rotation');
    assert.equal(hRot.ctrl.getState().confirmedPush, true);
    hRot.ctrl.destroy();
  }

  // Part B: destroy() immediately aborts active Supabase AbortSignal and tears down modal/UI cleanly
  let resolvePerm;
  let releaseInsert;
  let permFetchCalled = false;
  const h = createHarness({
    notificationPermission: 'default',
    requestPermission: () => new Promise((r) => { resolvePerm = r; }),
    insertImpl: async () => {
      await new Promise((r) => { releaseInsert = r; });
      return { error: null };
    },
    fetchImpl: async () => { permFetchCalled = true; return { ok: true, json: async () => ({ success: true }) }; }
  });
  await h.ctrl.authReady;
  h.document.getElementById('waitlistEmailInput').value = 'destroy-test@example.com';
  const emailP = h.ctrl.handleEmailSubmit();
  const pushP = h.ctrl.handlePushClick();
  h.document.getElementById('menuButton').click();
  await new Promise((r) => setTimeout(r, 15));

  const activeSignalsBeforeDestroy = h.getAbortSignals().slice();
  assert.ok(activeSignalsBeforeDestroy.length >= 1, 'active Supabase operation received AbortSignal');
  h.ctrl.destroy();
  assert.ok(activeSignalsBeforeDestroy.some((s) => s.aborted), 'destroy() immediately aborted active Supabase AbortSignal');
  releaseInsert();
  resolvePerm('granted');
  await Promise.all([emailP, pushP]);

  assert.equal(permFetchCalled, false);
  assert.equal(h.document.getElementById('mainContent').hasAttribute('inert'), false);
  assert.equal(h.document.body.style.overflow, '');
  assert.equal(h.document.getElementById('notifyStatusToast').classList.contains('show'), false);
  assert.equal(h.document.getElementById('enableBrowserAlertsBtn').hidden, true);
  assert.equal(h.document.getElementById('changeWaitlistEmailBtn').hidden, true);
  assert.equal(h.document.getElementById('waitlistEmailInput').value, '');
  assert.equal(h.document.documentElement.dataset.enrolledOwner, undefined);
});

test('11. Storage-denied browser initializes cleanly; partial Firebase load recovers; permission prompt has no timeout', async () => {
  assert.doesNotMatch(waitlistControllerSrc, /withTimeout\([^)]*requestPermission/);

  const hRestricted = createHarness({ disableStorage: true });
  await hRestricted.ctrl.authReady;
  assert.equal(hRestricted.document.getElementById('waitlistEmailForm').hidden, false);
  hRestricted.ctrl.destroy();

  let msgAttempts = 0;
  const hFb = createHarness({
    notificationPermission: 'granted',
    requestPermission: async () => 'granted',
    loadScript: async (src) => {
      if (src.includes('firebase-app-compat')) {
        hFb.window.firebase = { apps: [], initializeApp() { this.apps.push({}); } };
        return;
      }
      if (src.includes('firebase-messaging-compat')) {
        msgAttempts++;
        if (msgAttempts === 1) throw new Error('messaging cdn failed');
        hFb.window.firebase.messaging = () => ({ getToken: async () => 'tok_abc' });
      }
    }
  });
  await hFb.ctrl.authReady;
  await hFb.ctrl.handlePushClick();
  assert.equal(hFb.ctrl.getState().confirmedPush, false);
  await hFb.ctrl.handlePushClick();
  assert.equal(hFb.ctrl.getState().confirmedPush, true);
  hFb.ctrl.destroy();
});

test('12. Every CTC preset ID maps to exact engine output, fixed pay, and plain-English wording', () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(pageDir, 'ctc-to-in-hand-calculator', 'ctc-presets.json'), 'utf8'));
  const expected = {
    'big4-india': { monthly: 68981, fixed: '₹9.84L (82%)' },
    'corporate-fpa': { monthly: 82248, fixed: '₹11.70L (90%)' },
    'gcc-r2r': { monthly: 71278, fixed: '₹9.68L (88%)' },
    'global-bank': { monthly: 104026, fixed: '₹15.84L (88%)' }
  };
  for (const [id, want] of Object.entries(expected)) {
    const preset = catalog.presets.find((p) => p.id === id);
    assert.ok(preset);
    const out = calc.calculate(preset);
    assert.equal(out.monthlyFixedInHand, want.monthly);
    const match = scriptJs.match(new RegExp(`"${id}":\\s*\\{([\\s\\S]*?)\\n\\s*\\}`));
    assert.ok(match);
    assert.ok(match[1].includes(`${calc.inr(want.monthly)} / mo`));
    assert.ok(match[1].includes(want.fixed));
  }
  assert.doesNotMatch(scriptJs, /nil slab tax|lifting monthly fixed cash by|retiral lines/i);
  assert.match(scriptJs, /employer PF and gratuity included in CTC/);
});

test('13. Authoritative catalogue counts and exact 35 unique tool names match repo truth', () => {
  const templates = JSON.parse(fs.readFileSync(path.join(pageDir, 'cv-templates', 'cv-templates.json'), 'utf8'));
  const companies = JSON.parse(fs.readFileSync(path.join(pageDir, 'companies-that-hire-ca-freshers', 'companies-that-hire-ca-freshers.json'), 'utf8'));
  assert.equal(templates.items.length, 52);
  assert.equal(templates.items.filter((t) => /ats-safe/i.test(String(t.tag || ''))).length, 6);
  assert.equal(companies.companies.length, 644);

  const expectedTools = [
    'Role Fit Quiz', '18-Domain Job Simulations', 'Domain Explorer', 'Job Hunt Tracker',
    'Placement Doubt Solver', 'Peer Batch Groups', 'AI Prompt Pack',
    '52 One-Page CV Templates (6 ATS-Safe)', 'ATS CV Builder', 'Company-Wise Selected CVs',
    'AI CV Reviewer', '24-Point CV Checklist', 'JD Keyword Match', 'Cover Letter Templates',
    '644 CA-Hiring Employers (Campus & Off-Campus)', 'Cold Mail Generator', 'Daily Vacancy Alerts',
    'LinkedIn Profile Optimiser', 'AI LinkedIn Connection Note Writer', 'Hire MSC Recruiter Profile',
    'AI Interview Bot', 'Technical Case Simulator', 'Company Interview Intelligence',
    '10 Domain Technical Booklets', 'Interview Syllabus Tracker', 'Aptitude & English Practice',
    'Spoken English Drills', 'Psychometric Test Practice', 'Domain Technical MCQs',
    'Peer Mock GD Rounds', 'Marathon Revision Flashcards',
    'ICAI Campus Shortlisting Predictor', 'Campus Consent Planner',
    'CTC-to-In-Hand Calculator', 'Offer Comparer'
  ];

  const doc = new JSDOM(html).window.document;
  const domTools = [...doc.querySelectorAll('#tryAll li')].map((li) => li.textContent.trim());
  assert.equal(new Set(domTools).size, 35);
  assert.deepEqual(domTools, expectedTools);
  assert.doesNotMatch(html, /Automail|52\s+ATS|52\s+one-page\s+ATS/i);
});

test('14. Strict 7-step CSS scale, ARIA 1.2 regions, hidden-safe fallback selectors, zero clones, and bfcache cleanliness', () => {
  const allFontSizes = [...css.matchAll(/font-size\s*:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(allFontSizes.length > 50);
  assert.deepEqual(allFontSizes.filter((v) => !/^var\(--fs-[1-7]\)$/.test(v)), []);
  assert.match(css, /\.student-card\s*\{\s*position:\s*relative;/);
  assert.match(css, /\.pk-item:not\(\[hidden\]\)/, 'fallback selector respects hidden enrolled FAQ #5');
  assert.match(css, /:root\.wl-pending #heroFallbackWaitlistLink/);
  assert.match(css, /\.notify-status-msg\[data-state="success"\]/);
  assert.match(css, /\.notify-status-msg\[data-state="error"\]/);
  assert.doesNotMatch(scriptJs, /beforeunload|cloneNode/);

  const doc = new JSDOM(html).window.document;
  const pkPanels = [...doc.querySelectorAll('.pk-panel')];
  assert.equal(pkPanels.length, 16);
  pkPanels.forEach((panel) => {
    assert.equal(panel.getAttribute('role'), 'region', `${panel.id} has valid ARIA 1.2 role="region" for aria-labelledby`);
  });
});

test('15. FAQ HTML & JSON-LD 100% verbatim match, Course schema valid, and sitemap has exactly one exact canonical <loc>', () => {
  const doc = new JSDOM(html).window.document;
  const ld = JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent);
  const course = ld['@graph'].find((g) => g['@type'] === 'Course');
  const faq = ld['@graph'].find((g) => g['@type'] === 'FAQPage');

  assert.equal(course.offers.availability, 'https://schema.org/SoldOut');
  assert.equal(course.offers.category, 'Paid');
  assert.equal(course.hasCourseInstance.courseMode, 'online');
  assert.ok(course.url && course.image);

  const domQuestions = [...doc.querySelectorAll('#faq .pk-label')].map((el) => el.textContent.trim());
  const domAnswers = [...doc.querySelectorAll('#faq .faq-answer')].map((el) => el.textContent.trim());
  assert.equal(faq.mainEntity.length, 6);
  faq.mainEntity.forEach((entry, i) => {
    assert.equal(entry.name, domQuestions[i]);
    assert.equal(entry.acceptedAnswer.text, domAnswers[i]);
  });

  const sitemap = fs.readFileSync(path.join(root, 'main-sitemap.xml'), 'utf8');
  const locs = [...sitemap.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => m[1].trim());
  assert.equal(locs.filter((u) => u === 'https://www.mystudentclub.com/msc-ca-fresher-program/').length, 1);
});

test('16. Every referenced asset exists on disk and every file in msc-ca-fresher-program/assets/ is referenced', () => {
  const htmlAssets = [...html.matchAll(/(?:src|href|data-dark-src|data-light-src)="([^"#?:]+\.(?:png|jpg|jpeg|webp|svg|css|js))(?:\?[^"]*)?"/g)]
    .map((m) => m[1])
    .filter((p) => !/^(https?:)?\/\//.test(p));
  const canonicalMetaAssets = [...html.matchAll(/https:\/\/www\.mystudentclub\.com(\/[^"'\s<>]+\.(?:png|jpg|jpeg|webp|svg|ico))/g)]
    .map((m) => m[1]);
  const srcsetAssets = [...html.matchAll(/srcset="([^"]+)"/g)]
    .flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+/)[0]))
    .filter((p) => !/^(https?:)?\/\//.test(p));
  const studentThumbs = [...scriptJs.matchAll(/thumbBase \+ "([^"]+)"/g)].map((m) => 'assets/students/' + m[1]);
  const logoRefs = [...scriptJs.matchAll(/src:\s*"(\/assets\/company-logos\/[^"]+)"/g)].map((m) => m[1]);
  const jsRuntimeAssets = [
    ...[...scriptJs.matchAll(/['"](\/assets\/[^'"]+\.(?:png|jpg|jpeg|webp|svg))['"]/g)].map((m) => m[1]),
    ...[...waitlistControllerSrc.matchAll(/['"](\/firebase-messaging-sw\.js)['"]/g)].map((m) => m[1])
  ];

  const allRefs = [...new Set([...htmlAssets, ...canonicalMetaAssets, ...srcsetAssets, ...studentThumbs, ...logoRefs, ...jsRuntimeAssets])];
  assert.ok(jsRuntimeAssets.includes('/assets/icon-70x70.png') && jsRuntimeAssets.includes('/firebase-messaging-sw.js'), 'JS runtime assets checked on disk');
  assert.ok(canonicalMetaAssets.some((p) => p.includes('og-fresher-program.jpg')));
  const referencedFullPaths = new Set();
  for (const ref of allRefs) {
    const full = ref.startsWith('/') ? path.join(root, ref.slice(1)) : path.join(pageDir, ref);
    assert.ok(fs.existsSync(full), `Missing referenced asset: ${ref}`);
    referencedFullPaths.add(path.resolve(full));
  }
  assert.equal(studentThumbs.length, 61);

  // Dynamically verify root process_svg.py still references destinationdreamjob_animated.svg before exempting it
  const externalRefs = new Set();
  const procSvgPath = path.join(root, 'process_svg.py');
  if (fs.existsSync(procSvgPath) && fs.readFileSync(procSvgPath, 'utf8').includes('destinationdreamjob_animated.svg')) {
    externalRefs.add(path.resolve(pageDir, 'assets', 'destinationdreamjob_animated.svg'));
  }

  const walk = (dir) => {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) out.push(...walk(full));
      else out.push(path.resolve(full));
    }
    return out;
  };
  const orphans = walk(path.join(pageDir, 'assets')).filter((f) => !referencedFullPaths.has(f) && !externalRefs.has(f));
  assert.deepEqual(orphans, [], `Unreferenced assets remain: ${orphans.join(', ')}`);
});

test('17. WCAG 2.5.3 Label in Name, single adaptive logo, consistent Indian/British copy, and landmark integrity', () => {
  const doc = new JSDOM(html).window.document;
  const metaContents = [...doc.querySelectorAll('meta[content]')].map((m) => m.getAttribute('content')).join(' ');
  assert.equal((metaContents.match(/—/g) || []).length, 0);

  const liLinks = [...doc.querySelectorAll('.li-card .li-link')];
  assert.equal(liLinks.length, 6);
  liLinks.forEach((a) => {
    assert.ok((a.getAttribute('aria-label') || '').startsWith(a.textContent.trim()));
  });

  assert.equal(doc.querySelectorAll('header img.brand-logo').length, 1);
  assert.equal(doc.querySelectorAll('footer img.footer-logo-img').length, 1);
  assert.equal(doc.getElementById('ctcResult').hasAttribute('aria-live'), false);
  assert.ok(doc.getElementById('ctcLiveAnnounce'));

  const bodyClone = doc.body.cloneNode(true);
  bodyClone.querySelectorAll('script, style, [data-li-name="Surbhi Priya"]').forEach((n) => n.remove());
  const bodyText = bodyClone.textContent;
  assert.equal((bodyText.match(/—/g) || []).length, 0);
  assert.equal((bodyText.match(/Hojayega/g) || []).length, 1);
  assert.doesNotMatch(bodyText, /Aug–Sep 2025|smoothly|\borganization\b|You’ll use:|18 finance roles|next-30-days/);
  assert.equal(Boolean(doc.querySelector('main footer')), false);
  assert.ok(doc.querySelector('a.skip-link[href="#mainContent"]'));
  assert.equal(doc.querySelectorAll('footer h2.footer-col-title').length, 3);
  assert.equal(doc.querySelectorAll('.li-card').length, 6);
});
