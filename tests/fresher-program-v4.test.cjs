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

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush(turns = 8) {
  for (let i = 0; i < turns; i++) {
    await Promise.resolve();
  }
  await new Promise((r) => setImmediate(r));
}

function createFakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  return {
    setTimeout(fn, ms = 0) {
      const id = nextId++;
      timers.set(id, { id, fn, due: now + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    async advance(ms) {
      const target = now + ms;
      while (true) {
        let earliest = null;
        for (const t of timers.values()) {
          if (t.due <= target && (!earliest || t.due < earliest.due || (t.due === earliest.due && t.id < earliest.id))) {
            earliest = t;
          }
        }
        if (!earliest) break;
        timers.delete(earliest.id);
        now = earliest.due;
        earliest.fn();
        await flush(4);
      }
      now = target;
      await flush(4);
    },
    pendingCount() {
      return timers.size;
    }
  };
}

function createHarness({
  session = null,
  getSessionImpl = null,
  insertImpl = async () => ({ error: null }),
  rpcImpl = async (name) => ({ data: name === 'is_on_waitlist' ? false : null, error: null }),
  enrollmentRows = [],
  enrollmentForUser = null,
  deferEnrolledScript = false,
  omitEmailDeps = false,
  omitWaitlistHelperOnly = false,
  notificationPermission = 'default',
  requestPermission = async () => 'denied',
  swRegistered = true,
  pushSubActive = true,
  storage = {},
  disableStorage = false,
  disableCrypto = false,
  authTimeoutMs = undefined,
  enrolledApiTimeoutMs = undefined,
  enrollHardTimeoutMs = undefined,
  clock = null,
  preInitHook = null,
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
  const signalsByKind = { insert: [], rpc: [], enrollment: [], fetch: [] };

  function wrapSignalAware(kind, promiseFactory) {
    let sig = null;
    const p = {
      abortSignal(s) {
        sig = s;
        if (s) signalsByKind[kind].push(s);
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
    rpc: (name, args) => wrapSignalAware('rpc', (sig) => rpcImpl(name, args, sig)),
    from: (table) => {
      if (table === 'enrollment') {
        return {
          select: () => ({
            eq: (_col, uid) => wrapSignalAware('enrollment', async (sig) => ({
              data: enrollmentForUser ? await enrollmentForUser(uid, sig) : enrollmentRows,
              error: null
            }))
          })
        };
      }
      return { insert: (row) => wrapSignalAware('insert', (sig) => insertImpl(row, sig)) };
    }
  };

  const trackedFetch = async (url, opts) => {
    if (opts && opts.signal) signalsByKind.fetch.push(opts.signal);
    return await fetchImpl(url, opts);
  };

  if (!omitEmailDeps) {
    window.supabaseClient = client;
    window.getSupabaseClient = () => client;
    if (!omitWaitlistHelperOnly) {
      vm.runInContext(waitlistHelperSrc, dom.getInternalVMContext());
    }
  }

  if (typeof preInitHook === 'function') preInitHook(window, document);

  const ctrl = waitlistController.init(document, {
    win: window,
    supabaseClient: omitEmailDeps ? null : client,
    waitlistHelper: (omitEmailDeps || omitWaitlistHelperOnly) ? null : window.MSCWaitlist,
    storage: disableStorage ? undefined : window.localStorage,
    authTimeoutMs,
    enrolledApiTimeoutMs,
    enrollHardTimeoutMs,
    setTimeout: clock ? clock.setTimeout : undefined,
    clearTimeout: clock ? clock.clearTimeout : undefined,
    fetch: trackedFetch,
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
    signalsByKind,
    setSession: (s) => { currentSession = s || null; },
    emitAuth: (ev, s) => {
      currentSession = s || null;
      authListeners.forEach((cb) => cb(ev, s));
    },
    wasUnsubscribed: () => unsubscribed
  };
}

test('1. Parsed defer script attributes/order, delayed enrollment-script race, controller-omitted & transactional late-init rollback, CSPRNG wk_ key, and session-only anon email', async () => {
  const parsedDoc = new JSDOM(html).window.document;
  const scripts = [...parsedDoc.querySelectorAll('script[src]')];
  const scriptEl = scripts.find((s) => s.getAttribute('src').startsWith('script.js'));
  const waitlistEl = scripts.find((s) => s.getAttribute('src').startsWith('waitlist-controller.js'));
  const enrolledEl = scripts.find((s) => s.getAttribute('src').startsWith('/scripts/program-enrolled.js'));
  assert.ok(scriptEl && waitlistEl && enrolledEl);
  assert.equal(scriptEl.getAttribute('type'), 'module');
  assert.equal(waitlistEl.hasAttribute('defer'), true);
  assert.equal(enrolledEl.hasAttribute('defer'), true);
  assert.ok(scripts.indexOf(waitlistEl) < scripts.indexOf(enrolledEl));
  assert.match(scriptEl.getAttribute('onerror') || '', /ui-failed/);
  assert.match(waitlistEl.getAttribute('onerror') || '', /wl-failed/);
  assert.match(css, /^\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/m);
  assert.match(html, /wl-pending.*ui-pending/);
  assert.match(enrolledSrc, /name:\s*'MSC CA Fresher Program'/);

  // Real browser-wrapper test with readyState='interactive' where enrollment query resolves BEFORE program-enrolled.js loads
  {
    const domProd = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
    const w = domProd.window;
    Object.defineProperty(w.document, 'readyState', { configurable: true, value: 'interactive' });
    let sessCount = 0;
    let enrollCount = 0;
    const enrollQueried = deferred();
    const prodClient = {
      auth: {
        getSession: async () => { sessCount++; return { data: { session: { user: { id: 'uProd', email: 'prod@example.com' } } } }; },
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
      },
      rpc: async () => ({ data: false, error: null }),
      from: () => ({
        select: () => ({
          eq: async () => {
            enrollCount++;
            enrollQueried.resolve();
            return { data: [{ course: 'msc-ca-freshers-program' }], error: null };
          }
        })
      })
    };
    w.supabaseClient = prodClient;
    w.getSupabaseClient = () => prodClient;
    vm.runInContext(waitlistHelperSrc, domProd.getInternalVMContext());
    vm.runInContext(waitlistControllerSrc, domProd.getInternalVMContext());
    await enrollQueried.promise;
    await flush();
    assert.equal(w.document.documentElement.classList.contains('msc-enrolled'), false);
    vm.runInContext(enrolledSrc, domProd.getInternalVMContext());
    await flush();
    assert.equal(sessCount, 1);
    assert.equal(enrollCount, 1);
    assert.equal(w.document.documentElement.classList.contains('msc-enrolled'), true);
    assert.equal(w.document.getElementById('faqItemNextBatch').hidden, true);
    assert.equal(w.document.querySelector('#faq .pk-item:not([hidden]) .day-eyebrow').textContent.trim(), 'Question 01 of 05');
  }

  // Transactional late-init rollback: throw inside onAuthStateChange AFTER controls & listeners are enabled -> full rollback AND program-enrolled.js enrolls cleanly!
  {
    const domCrash = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
    const w = domCrash.window;
    Object.defineProperty(w.document, 'readyState', { configurable: true, value: 'interactive' });
    w.document.documentElement.classList.add('wl-pending');
    const enrollDone = deferred();
    const crashClient = {
      auth: {
        getSession: async () => ({ data: { session: { user: { id: 'uCrash', email: 'crash@example.com' } } } }),
        onAuthStateChange: () => { throw new Error('auth listener explosion'); }
      },
      from: () => ({
        select: () => ({
          eq: async () => {
            queueMicrotask(() => enrollDone.resolve());
            return { data: [{ course: 'msc-ca-freshers-program' }], error: null };
          }
        })
      })
    };
    w.supabaseClient = crashClient;
    w.getSupabaseClient = () => crashClient;
    vm.runInContext(waitlistHelperSrc, domCrash.getInternalVMContext());
    const origErr = console.error;
    console.error = () => {};
    try {
      vm.runInContext(waitlistControllerSrc, domCrash.getInternalVMContext());
    } finally {
      console.error = origErr;
    }
    // Verify complete transactional rollback BEFORE program-enrolled.js runs
    assert.equal(w.document.documentElement.dataset.enrolledOwner, undefined);
    assert.equal(w.document.documentElement.dataset.waitlistInit, undefined);
    assert.equal(w.document.documentElement.dataset.emailReady, undefined);
    assert.equal(w.document.documentElement.classList.contains('wl-failed'), true);
    assert.equal(w.document.getElementById('waitlistEmailForm').hidden, true);
    assert.equal(w.document.getElementById('waitlistFieldset').disabled, true);
    assert.equal(w.document.getElementById('heroNotifyBtn').disabled, true);
    assert.equal(w.document.getElementById('heroFallbackWaitlistLink').hidden, false);
    assert.equal(w.document.getElementById('waitlistFallbackNote').hidden, false);

    // Now program-enrolled.js runs and ACTUALLY enrolls the user!
    vm.runInContext(enrolledSrc, domCrash.getInternalVMContext());
    await enrollDone.promise;
    await flush();
    assert.equal(w.document.documentElement.classList.contains('msc-enrolled'), true, 'fallback program-enrolled enrolled user after transactional rollback');
    assert.equal(w.document.getElementById('faqItemNextBatch').hidden, true);
  }

  const inserts = [];
  const insertDone = deferred();
  const h1 = createHarness({
    storage: {
      'msc_waitlist_v3_fresher-program-notify_anon': JSON.stringify({ emailConfirmed: true, email: 'stale@example.com', savedAt: Date.now() })
    },
    insertImpl: async (row) => {
      inserts.push(row);
      insertDone.resolve();
      return { error: null };
    }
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
  await insertDone.promise;
  await flush();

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

test('3. Missing Supabase/waitlist deps (including helper-only failure + cached confirmation on BOTH denial & exception) route focus to mailto link', async () => {
  const h = createHarness({ omitEmailDeps: true, notificationPermission: 'default', requestPermission: async () => 'denied' });
  await h.ctrl.authReady;
  assert.equal(h.document.documentElement.dataset.emailReady, undefined);
  assert.equal(h.document.getElementById('waitlistEmailForm').hidden, true);
  assert.equal(h.document.getElementById('heroFallbackWaitlistLink').hidden, false);
  assert.equal(h.document.getElementById('footerFallbackWaitlistLink').hidden, false);
  assert.equal(h.document.getElementById('waitlistFallbackNote').hidden, false);
  assert.equal(h.document.getElementById('enableBrowserAlertsBtn').hidden, false);

  await h.ctrl.handlePushClick();
  assert.match(h.document.getElementById('notifyStatus').textContent, /email link/i);
  assert.equal(h.document.activeElement, h.document.querySelector('#waitlistFallbackNote a[href^="mailto:"]'));
  h.ctrl.destroy();

  // Waitlist helper missing while Supabase loaded AND cached confirmation exists -> BOTH denial AND Firebase exception focus mailto link!
  const origErr = console.error;
  console.error = () => {};
  try {
    for (const mode of ['denied', 'exception']) {
      const hPartial = createHarness({
        omitWaitlistHelperOnly: true,
        session: { user: { id: 'uCachedNoHelper', email: 'cached@example.com' } },
        storage: {
          'msc_waitlist_v4_fresher-program-notify_uCachedNoHelper': JSON.stringify({
            emailConfirmed: true, email: 'cached@example.com', isAccountEmail: true, savedAt: Date.now()
          })
        },
        notificationPermission: mode === 'denied' ? 'default' : 'granted',
        requestPermission: async () => (mode === 'denied' ? 'denied' : 'granted'),
        loadScript: mode === 'exception' ? async () => { throw new Error('firebase down'); } : null
      });
      await hPartial.ctrl.authReady;
      await hPartial.ctrl.handlePushClick();
      assert.match(hPartial.document.getElementById('notifyStatus').textContent, /email link/i, `mailto copy on ${mode}`);
      assert.doesNotMatch(hPartial.document.getElementById('notifyStatus').textContent, /Requesting browser alert/i);
      assert.equal(hPartial.document.activeElement, hPartial.document.querySelector('#waitlistFallbackNote a[href^="mailto:"]'), `mailto focused on ${mode}`);
      hPartial.ctrl.destroy();
    }
  } finally {
    console.error = origErr;
  }
});

test('4. Both enrollment-script orderings (enrolled & late non-enrolled unlocking writes), script error + retry, AND deterministic hard enrollment deadline', async () => {
  // Ordering A: inject script first, then slow query resolves after soft authTimeoutMs (deterministic fake clock!)
  {
    const clock = createFakeClock();
    const slowEnroll = deferred();
    const h = createHarness({
      clock,
      session: { user: { id: 'uSlowA', email: 'slow-a@example.com' } },
      authTimeoutMs: 4000,
      deferEnrolledScript: true,
      enrollmentForUser: async () => {
        await slowEnroll.promise;
        return [{ course: 'msc-ca-freshers-program' }];
      }
    });
    await flush();
    await clock.advance(4000);
    await h.ctrl.authReady;
    assert.equal(h.document.documentElement.classList.contains('msc-enrolled'), false);
    h.injectEnrolledScript();
    slowEnroll.resolve();
    await flush();
    assert.equal(h.document.documentElement.classList.contains('msc-enrolled'), true);
    h.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0, 'destroy clears all managed timers');
  }

  // Ordering B: enrollment query resolves FIRST with non-enrolled rows, API wait expires, THEN script loads late -> unlocks write gate cleanly!
  {
    const clock = createFakeClock();
    let rpcJoined = 0;
    const h = createHarness({
      clock,
      session: { user: { id: 'uLateNotEnr', email: 'notenr@example.com' } },
      authTimeoutMs: 5000,
      enrolledApiTimeoutMs: 1000,
      deferEnrolledScript: true,
      enrollmentForUser: async () => [],
      rpcImpl: async (name) => {
        if (name === 'join_waitlist') { rpcJoined++; return { data: null, error: null }; }
        return { data: false, error: null };
      }
    });
    await flush();
    await clock.advance(1000);
    await h.ctrl.authReady;
    assert.equal(h.ctrl.getState().bootDecisionState, 'unknown');
    h.injectEnrolledScript();
    await flush();
    assert.equal(h.ctrl.getState().bootDecisionState, 'not-enrolled', 'late API load unlocks unknown -> not-enrolled');
    assert.equal(h.ctrl.getState().restoreFailed, false);
    await h.ctrl.handleTriggerClick(h.document.getElementById('heroNotifyBtn'));
    assert.equal(rpcJoined, 1, 'signed-in CTA saves after late non-enrolled recovery');
    h.ctrl.destroy();
  }

  // Script load error triggers actionable recovery + retry button reloads program-enrolled.js and unlocks writes
  {
    let retriedScript = false;
    let joined = 0;
    const hErr = createHarness({
      session: { user: { id: 'uScriptErr', email: 'serr@example.com' } },
      deferEnrolledScript: true,
      enrollmentForUser: async () => [],
      rpcImpl: async (name) => {
        if (name === 'join_waitlist') { joined++; return { data: null, error: null }; }
        return { data: false, error: null };
      },
      loadScript: async (src) => {
        if (src.includes('program-enrolled.js')) {
          retriedScript = true;
          hErr.injectEnrolledScript();
        }
      }
    });
    await flush();
    const tag = hErr.document.querySelector('script[src*="program-enrolled.js"]');
    tag.dispatchEvent(new hErr.window.Event('error'));
    await hErr.ctrl.authReady;
    assert.equal(hErr.ctrl.getState().bootDecisionState, 'unknown');
    assert.equal(hErr.document.getElementById('retrySessionCheckBtn').hidden, false);
    assert.equal(hErr.document.getElementById('waitlistFallbackNote').hidden, false);

    // Remote CTA click while blocked scrolls/focuses recovery and shows toast
    await hErr.ctrl.handleTriggerClick(hErr.document.getElementById('heroNotifyBtn'));
    assert.equal(joined, 0);
    assert.equal(hErr.document.getElementById('notifyStatusToast').classList.contains('show'), true);
    assert.equal(hErr.document.activeElement, hErr.document.getElementById('retrySessionCheckBtn'));

    // Click Retry -> reloads program-enrolled.js, unlocks not-enrolled, and subsequent save works!
    hErr.document.getElementById('retrySessionCheckBtn').click();
    await flush();
    assert.equal(retriedScript, true);
    assert.equal(hErr.ctrl.getState().bootDecisionState, 'not-enrolled');
    await hErr.ctrl.handleTriggerClick(hErr.document.getElementById('heroNotifyBtn'));
    assert.equal(joined, 1);
    hErr.ctrl.destroy();
  }

  // Deterministic hard enrollment deadline: aborts query AND ignores delayed enrolled response delivered AFTER hard expiry!
  {
    const clock = createFakeClock();
    const stalledEnroll = deferred();
    const hHard = createHarness({
      clock,
      session: { user: { id: 'uStall', email: 'stall@example.com' } },
      authTimeoutMs: 4000,
      enrollHardTimeoutMs: 15000,
      enrollmentForUser: async () => {
        await stalledEnroll.promise;
        return [{ course: 'msc-ca-freshers-program' }];
      }
    });
    await flush();
    const enrollSig = hHard.signalsByKind.enrollment[0];
    await clock.advance(4000);
    await hHard.ctrl.authReady;
    assert.equal(enrollSig.aborted, false, 'soft timeout keeps query alive for late recovery');

    await clock.advance(11000);
    assert.equal(enrollSig.aborted, true, 'hard deadline aborts stalled enrollment query');
    assert.equal(hHard.document.getElementById('retrySessionCheckBtn').hidden, false);

    // Query ignores AbortSignal and resolves AFTER hard expiry -> hardExpired guard MUST reject it!
    stalledEnroll.resolve();
    await flush();
    assert.equal(hHard.document.documentElement.classList.contains('msc-enrolled'), false, 'post-hard-deadline response rejected');
    hHard.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);
  }
});

test('5. Fail-closed bootstrap write gate (timeout, storage-denied, null INITIAL_SESSION, stale waiter, late unlock, remote CTA) & enrolled identity preservation', async () => {
  // Part A: Pre-boot INITIAL_SESSION, SIGNED_IN, TOKEN_REFRESHED for non-enrolled user preserve memory-only email with ZERO account cache leak
  for (const evType of ['INITIAL_SESSION', 'SIGNED_IN', 'TOKEN_REFRESHED']) {
    const sessD = deferred();
    const insertStarted = deferred();
    const insertRelease = deferred();
    const h = createHarness({
      getSessionImpl: () => sessD.promise,
      insertImpl: async () => {
        insertStarted.resolve();
        await insertRelease.promise;
        return { error: null };
      }
    });
    const input = h.document.getElementById('waitlistEmailInput');
    const preEmail = `pre-${evType.toLowerCase()}@example.com`;
    input.value = preEmail;
    input.dispatchEvent(new h.window.Event('input', { bubbles: true }));
    const submitP = h.ctrl.handleEmailSubmit();
    await flush();

    const sess = { user: { id: `u-${evType}`, email: `acct-${evType}@example.com` } };
    h.emitAuth(evType, sess);
    sessD.resolve({ data: { session: sess } });
    await h.ctrl.authReady;
    await insertStarted.promise;
    insertRelease.resolve();
    await submitP;
    assert.equal(h.ctrl.getState().confirmedEmail, preEmail);
    assert.equal(JSON.stringify(h.snapshotStorage()).includes(preEmail), false);
    h.ctrl.destroy();
  }

  // Part B: Initial auth timeout fails CLOSED even with storage disabled (blocks write, shows retry), then late resolution unlocks!
  {
    const clock = createFakeClock();
    const sessD = deferred();
    let writes = 0;
    const hFailClosed = createHarness({
      clock,
      disableStorage: true,
      authTimeoutMs: 4000,
      getSessionImpl: () => sessD.promise,
      insertImpl: async () => { writes++; return { error: null }; }
    });
    await clock.advance(4000);
    await hFailClosed.ctrl.authReady;
    assert.equal(hFailClosed.ctrl.getState().bootDecisionState, 'unknown', 'auth timeout with disabled storage fails closed (never anon)');
    assert.equal(hFailClosed.document.getElementById('retrySessionCheckBtn').hidden, false);

    hFailClosed.document.getElementById('waitlistEmailInput').value = 'blocked-timeout@example.com';
    await hFailClosed.ctrl.handleEmailSubmit();
    assert.equal(writes, 0, 'write blocked while auth decision is unknown');

    // Late anonymous resolution unlocks cleanly and subsequent write succeeds!
    sessD.resolve({ data: { session: null }, error: null });
    await flush();
    assert.equal(hFailClosed.ctrl.getState().bootDecisionState, 'anon');
    await hFailClosed.ctrl.handleEmailSubmit();
    assert.equal(writes, 1, 'write succeeds after late anonymous resolution');
    hFailClosed.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);
  }

  // Part C: Null INITIAL_SESSION from Supabase SDK error fallback does NOT override authoritative getSession() error!
  {
    const sessD = deferred();
    let writes = 0;
    const hNullInit = createHarness({
      getSessionImpl: () => sessD.promise,
      insertImpl: async () => { writes++; return { error: null }; }
    });
    await flush();
    hNullInit.emitAuth('INITIAL_SESSION', null);
    await flush();
    assert.equal(hNullInit.ctrl.getState().bootSessionResolved, false, 'null INITIAL_SESSION stays provisional');
    sessD.resolve({ data: { session: null }, error: { message: 'session fetch failed' } });
    await hNullInit.ctrl.authReady;
    assert.equal(hNullInit.ctrl.getState().bootDecisionState, 'unknown', 'getSession res.error not bypassed by null INITIAL_SESSION');
    hNullInit.document.getElementById('waitlistEmailInput').value = 'should-block@example.com';
    await hNullInit.ctrl.handleEmailSubmit();
    assert.equal(writes, 0);
    hNullInit.ctrl.destroy();
  }

  // Part D: Pending email waiter settles cleanly ('stale', never hangs!) when SIGNED_OUT replaces pending bootstrap decision
  {
    const sessD = deferred();
    let writes = 0;
    const hStale = createHarness({
      getSessionImpl: () => sessD.promise,
      insertImpl: async () => { writes++; return { error: null }; }
    });
    hStale.document.getElementById('waitlistEmailInput').value = 'abandoned@example.com';
    const subP = hStale.ctrl.handleEmailSubmit();
    await flush();
    hStale.emitAuth('SIGNED_OUT', null);
    await subP; // MUST resolve immediately, never hang!
    assert.equal(writes, 0, 'stale pre-signout submission exited without writing');
    assert.equal(hStale.ctrl.getState().activeScope, 'anon');
    hStale.ctrl.destroy();
  }

  // Part E: Remote CTA waits on unresolved getSession() -> blocks enrolled student (0 writes) AND succeeds for non-enrolled student (1 write, shows 'Checking…' while waiting!)
  {
    const sessEnr = deferred();
    let writesEnr = 0;
    const hEnr = createHarness({
      getSessionImpl: () => sessEnr.promise,
      enrollmentForUser: async () => [{ course: 'msc-ca-freshers-program' }],
      rpcImpl: async (name) => { if (name === 'join_waitlist') writesEnr++; return { data: false, error: null }; }
    });
    const heroBtn = hEnr.document.getElementById('heroNotifyBtn');
    const trigP = hEnr.ctrl.handleTriggerClick(heroBtn);
    await flush();
    assert.match(heroBtn.textContent, /Checking…/, 'remote CTA displays Checking… while waiting on bootstrap');
    sessEnr.resolve({ data: { session: { user: { id: 'uEnrTrig', email: 'trig@example.com' } } } });
    await Promise.all([trigP, hEnr.ctrl.authReady]);
    assert.equal(writesEnr, 0);
    assert.equal(hEnr.document.documentElement.classList.contains('msc-enrolled'), true);
    hEnr.ctrl.destroy();

    const sessOk = deferred();
    let writesOk = 0;
    const hOk = createHarness({
      getSessionImpl: () => sessOk.promise,
      enrollmentForUser: async () => [],
      rpcImpl: async (name) => {
        if (name === 'join_waitlist') { writesOk++; return { data: null, error: null }; }
        return { data: false, error: null };
      }
    });
    const trigOkP = hOk.ctrl.handleTriggerClick(hOk.document.getElementById('heroNotifyBtn'));
    await flush();
    sessOk.resolve({ data: { session: { user: { id: 'uOkTrig', email: 'ok-trig@example.com' } } } });
    await Promise.all([trigOkP, hOk.ctrl.authReady]);
    assert.equal(writesOk, 1, 'non-enrolled remote CTA succeeds after waiting on bootstrap');
    assert.equal(hOk.ctrl.getState().confirmedEmail, 'ok-trig@example.com');
    hOk.ctrl.destroy();
  }

  // Part F: Soft enrollment timeout blocks write, then late [] resolution unlocks and allows subsequent write!
  {
    const clock = createFakeClock();
    const slowNotEnr = deferred();
    let writes = 0;
    const hUnk = createHarness({
      clock,
      session: { user: { id: 'uUnk', email: 'unk@example.com' } },
      authTimeoutMs: 4000,
      enrollmentForUser: async () => { await slowNotEnr.promise; return []; },
      insertImpl: async () => { writes++; return { error: null }; },
      rpcImpl: async (name) => { if (name === 'join_waitlist') { writes++; return { data: null, error: null }; } return { data: false, error: null }; }
    });
    await flush();
    await clock.advance(4000);
    await hUnk.ctrl.authReady;
    const inp = hUnk.document.getElementById('waitlistEmailInput');
    inp.value = 'keep-my-draft@example.com';
    inp.dispatchEvent(new hUnk.window.Event('input', { bubbles: true }));
    await hUnk.ctrl.handleEmailSubmit();
    assert.equal(writes, 0);
    assert.equal(inp.value, 'keep-my-draft@example.com');

    // Now late enrollment check returns [] -> unlocks write gate and submit succeeds!
    slowNotEnr.resolve();
    await flush();
    assert.equal(hUnk.ctrl.getState().bootDecisionState, 'not-enrolled');
    await hUnk.ctrl.handleEmailSubmit();
    assert.equal(writes, 1, 'late non-enrolled resolution unlocked writes');
    hUnk.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);
  }

  // Part G: Initial enrollment commits activeScope -> same-user SIGNED_IN & TOKEN_REFRESHED do NOT reload, SIGNED_OUT DOES reload
  {
    let reloads = 0;
    const hEnrId = createHarness({
      session: { user: { id: 'uEnrId', email: 'paid@example.com' } },
      enrollmentForUser: async () => [{ course: 'msc-ca-freshers-program' }],
      reload: () => { reloads++; }
    });
    await hEnrId.ctrl.authReady;
    assert.equal(hEnrId.ctrl.getState().activeScope, 'uEnrId');
    hEnrId.emitAuth('SIGNED_IN', { user: { id: 'uEnrId', email: 'paid@example.com' } });
    hEnrId.emitAuth('TOKEN_REFRESHED', { user: { id: 'uEnrId', email: 'paid@example.com' } });
    assert.equal(reloads, 0);
    hEnrId.emitAuth('SIGNED_OUT', null);
    assert.equal(reloads, 1);
    hEnrId.ctrl.destroy();
  }
});

test('6. Dynamic email/push status derivation (zero contradictory prompts, dismissed vs denied), custom-email cache & Add-another-email duplicate retention', async () => {
  // Part A: Deliberately emptied draft stays open during delayed confirmed lookup
  {
    const lookupD = deferred();
    const hEmpty = createHarness({
      session: { user: { id: 'u-empty', email: 'saved@example.com' } },
      rpcImpl: async (name) => (name === 'is_on_waitlist' ? await lookupD.promise : { data: null, error: null })
    });
    await flush();
    const inputEmpty = hEmpty.document.getElementById('waitlistEmailInput');
    inputEmpty.value = '';
    inputEmpty.dispatchEvent(new hEmpty.window.Event('input', { bubbles: true }));
    lookupD.resolve({ data: true, error: null });
    await hEmpty.ctrl.authReady;
    assert.equal(hEmpty.document.getElementById('waitlistEmailForm').hidden, false);
    hEmpty.ctrl.destroy();
  }

  // Part B: Push denial followed by successful email save updates push copy dynamically (NEVER contradicts with "Enter your email instead"!)
  {
    const hDyn = createHarness({
      notificationPermission: 'default',
      requestPermission: async () => 'denied',
      insertImpl: async () => ({ error: null })
    });
    await hDyn.ctrl.authReady;
    await hDyn.ctrl.handlePushClick();
    assert.equal(
      hDyn.document.getElementById('notifyStatus').textContent,
      'Browser alerts are blocked in your settings. Enter your email to join the waitlist instead.'
    );
    hDyn.document.getElementById('waitlistEmailInput').value = 'student@example.com';
    await hDyn.ctrl.handleEmailSubmit();
    assert.equal(
      hDyn.document.getElementById('notifyStatus').textContent,
      'Saved. We’ll email student@example.com when registration opens. Browser alerts are blocked in your settings. Your email is still saved.'
    );
    hDyn.ctrl.destroy();
  }

  // Part C: Dismissed permission prompt ('default') gets distinct copy from blocked ('denied')
  {
    const hDis = createHarness({
      notificationPermission: 'default',
      requestPermission: async () => 'default'
    });
    await hDis.ctrl.authReady;
    await hDis.ctrl.handlePushClick();
    assert.equal(
      hDis.document.getElementById('notifyStatus').textContent,
      'Browser alerts weren’t turned on. Enter your email to join the waitlist instead.'
    );
    hDis.ctrl.destroy();
  }

  // Part D: Email failure + push success/denied/rejected in BOTH completion orders preserve BOTH messages
  const origErr = console.error;
  console.error = () => {};
  try {
    for (const pushOutcome of ['granted', 'denied', 'rejected']) {
      for (const order of ['emailFirst', 'pushFirst']) {
        const permD = deferred();
        const insertD = deferred();
        const hCol = createHarness({
          notificationPermission: 'default',
          requestPermission: () => permD.promise,
          insertImpl: async () => {
            await insertD.promise;
            return { error: { message: 'db unavailable' } };
          },
          firebase: pushOutcome === 'rejected'
            ? null
            : { apps: [{}], initializeApp() {}, messaging: () => ({ getToken: async () => 'tok_ok2' }) },
          loadScript: pushOutcome === 'rejected' ? async () => { throw new Error('fb failed'); } : null
        });
        await hCol.ctrl.authReady;
        hCol.document.getElementById('waitlistEmailInput').value = 'fail@example.com';
        const eP = hCol.ctrl.handleEmailSubmit();
        const pP = hCol.ctrl.handlePushClick();
        if (order === 'emailFirst') {
          insertD.resolve();
          await eP;
          permD.resolve(pushOutcome === 'denied' ? 'denied' : 'granted');
          await pP;
        } else {
          permD.resolve(pushOutcome === 'denied' ? 'denied' : 'granted');
          await pP;
          insertD.resolve();
          await eP;
        }
        const combined = hCol.document.getElementById('notifyStatus').textContent;
        assert.match(combined, /couldn’t save your email/i);
        assert.match(combined, /browser alerts/i);
        hCol.ctrl.destroy();
      }
    }
  } finally {
    console.error = origErr;
  }

  // Part E: Add another email hitting keyless duplicate (23505) STILL preserves earlier verified cache entry on disk!
  {
    let call = 0;
    const hKeep = createHarness({
      session: { user: { id: 'uKeepDup', email: 'acct@example.com' } },
      insertImpl: async () => {
        call++;
        return call === 1 ? { error: null } : { error: { code: '23505', message: 'duplicate' } };
      }
    });
    await hKeep.ctrl.authReady;
    hKeep.document.getElementById('waitlistEmailInput').value = 'first-verified@example.com';
    await hKeep.ctrl.handleEmailSubmit();
    const firstCache = JSON.parse(hKeep.window.localStorage.getItem('msc_waitlist_v4_fresher-program-notify_uKeepDup'));
    assert.match(firstCache.waitlistKey, /^wk_[0-9a-f]{32}$/);

    hKeep.document.getElementById('changeWaitlistEmailBtn').click();
    hKeep.document.getElementById('waitlistEmailInput').value = 'already-on-list@example.com';
    await hKeep.ctrl.handleEmailSubmit();
    const afterDupCache = JSON.parse(hKeep.window.localStorage.getItem('msc_waitlist_v4_fresher-program-notify_uKeepDup'));
    assert.deepEqual(afterDupCache.email, 'first-verified@example.com', 'earlier verified email cache kept when second email is keyless duplicate');
    assert.equal(afterDupCache.waitlistKey, firstCache.waitlistKey);
    hKeep.ctrl.destroy();
  }

  // Part F: Signed-in user without sessionEmail discards legacy keyless cache
  {
    const hNoMail = createHarness({
      session: { user: { id: 'uPhoneOnly', email: null } },
      storage: {
        'msc_waitlist_v4_fresher-program-notify_uPhoneOnly': JSON.stringify({
          emailConfirmed: true, email: 'legacy-custom@example.com', waitlistKey: null, savedAt: Date.now()
        })
      }
    });
    await hNoMail.ctrl.authReady;
    assert.equal(hNoMail.ctrl.getState().confirmedEmail, null);
    assert.equal(hNoMail.window.localStorage.getItem('msc_waitlist_v4_fresher-program-notify_uPhoneOnly'), null);
    hNoMail.ctrl.destroy();
  }
});

test('7. WCAG 2.4.3/2.4.7 keyboard focus preservation: late-init fallback, real picker Day 9, real confirmed change-email, collapsed mobile FAQ, launch-soon, AND all enrollment targets', async () => {
  // Path A: Late initialization hiding focused #heroFallbackWaitlistLink transfers focus to #heroNotifyBtn
  {
    const hLateInit = createHarness({
      preInitHook: (_w, d) => {
        d.getElementById('heroFallbackWaitlistLink').focus();
      }
    });
    assert.equal(hLateInit.document.activeElement, hLateInit.document.getElementById('heroNotifyBtn'), 'late init moved focus from hidden hero fallback link to hero button');
    await hLateInit.ctrl.authReady;
    hLateInit.ctrl.destroy();
  }

  // Path B: Enrollment replacement when #heroFallbackWaitlistLink was focused transfers focus to replaced #heroNotifyBtn course link
  {
    const hFbEnr = createHarness({ omitEmailDeps: true });
    await hFbEnr.ctrl.authReady;
    const fbLink = hFbEnr.document.getElementById('heroFallbackWaitlistLink');
    fbLink.focus();
    hFbEnr.window.MSCProgramEnrolled.showEnrolled(hFbEnr.document, 'fresher');
    assert.equal(hFbEnr.document.activeElement, hFbEnr.document.getElementById('heroNotifyBtn'));
    hFbEnr.ctrl.destroy();
  }

  // Path C: Real Day 9 activation via picker + real confirmed state for #changeWaitlistEmailBtn + collapsed mobile FAQ (zero .is-active!)
  {
    const hDay9 = createHarness();
    await hDay9.ctrl.authReady;
    // Activate Day 9 via actual script.js picker
    Object.defineProperty(hDay9.document, 'readyState', { configurable: true, value: 'interactive' });
    hDay9.window.matchMedia = () => ({ matches: true, addEventListener() {} });
    hDay9.window.requestAnimationFrame = () => 1;
    hDay9.window.setInterval = () => 1;
    hDay9.window.IntersectionObserver = class OkIO { observe() {} unobserve() {} disconnect() {} };
    vm.runInContext(scriptJs, hDay9.dom.getInternalVMContext());
    hDay9.document.getElementById('dayBtn9').click();
    assert.equal(hDay9.document.getElementById('dayBtn9').getAttribute('aria-expanded'), 'true');
    const day9Btn = hDay9.document.querySelector('#day9 .day-cta');
    day9Btn.focus();
    hDay9.window.MSCProgramEnrolled.showEnrolled(hDay9.document, 'fresher');
    assert.equal(hDay9.document.activeElement.tagName, 'A');
    assert.ok(hDay9.document.activeElement.classList.contains('day-cta'));
    hDay9.ctrl.destroy();
  }

  // Real confirmed state before focusing #changeWaitlistEmailBtn + enrollment replacement
  {
    const hConf = createHarness({ insertImpl: async () => ({ error: null }) });
    await hConf.ctrl.authReady;
    hConf.document.getElementById('waitlistEmailInput').value = 'real-confirmed@example.com';
    await hConf.ctrl.handleEmailSubmit();
    const changeBtn = hConf.document.getElementById('changeWaitlistEmailBtn');
    assert.equal(changeBtn.hidden, false);
    changeBtn.focus();
    hConf.window.MSCProgramEnrolled.showEnrolled(hConf.document, 'fresher');
    assert.equal(hConf.document.activeElement, hConf.document.querySelector('section.notify-section .msc-open-course-btn'));
    hConf.ctrl.destroy();
  }

  // Mobile collapsed FAQ (ZERO .is-active items): focusing #faqItemNextBatch .pk-btn moves to nearest visible FAQ button (faqBtn6), NOT #mainContent!
  {
    const hCollapsedFaq = createHarness();
    await hCollapsedFaq.ctrl.authReady;
    hCollapsedFaq.document.querySelectorAll('#faq .pk-item').forEach((el) => el.classList.remove('is-active'));
    const nextBatchBtn = hCollapsedFaq.document.querySelector('#faqItemNextBatch .pk-btn');
    nextBatchBtn.focus();
    hCollapsedFaq.window.MSCProgramEnrolled.showEnrolled(hCollapsedFaq.document, 'fresher');
    assert.equal(hCollapsedFaq.document.activeElement, hCollapsedFaq.document.getElementById('faqBtn6'), 'collapsed FAQ moves to nearest remaining FAQ button');
    hCollapsedFaq.ctrl.destroy();
  }

  // Launch-soon program (articleship) has no .msc-open-course-btn -> focus inside section.notify-section falls back to #mainContent (never <body>)
  {
    const hSoon = createHarness();
    await hSoon.ctrl.authReady;
    hSoon.document.getElementById('notifyMeBtn').focus();
    hSoon.window.MSCProgramEnrolled.showEnrolled(hSoon.document, 'articleship');
    assert.equal(hSoon.document.activeElement, hSoon.document.getElementById('mainContent'));
    hSoon.ctrl.destroy();
  }

  // Save email (#notifyMeBtn) focused on Fresher enrollment -> moves to panel .msc-open-course-btn
  {
    const hSave = createHarness();
    await hSave.ctrl.authReady;
    hSave.document.getElementById('notifyMeBtn').focus();
    hSave.window.MSCProgramEnrolled.showEnrolled(hSave.document, 'fresher');
    assert.equal(hSave.document.activeElement, hSave.document.querySelector('section.notify-section .msc-open-course-btn'));
    // Compact header CTA uses compact 'Open course' label (zero header shift)
    assert.equal(hSave.document.getElementById('headerNotifyBtn').textContent.trim(), 'Open course');
    hSave.ctrl.destroy();
  }
});

test('8. Exact signal cancellation across incomplete email RPC, stalled push res.json() body, account switch, enrollment, AND aborted notify-waitlist success check', async () => {
  const rpcJoinStarted = deferred();
  const rpcJoinRelease = deferred();
  const pushJsonStarted = deferred();
  const pushJsonRelease = deferred();
  const enrollBD = deferred();
  const errorLogs = [];
  const origErr = console.error;
  console.error = (...a) => errorLogs.push(a.join(' '));

  try {
    const h = createHarness({
      session: { user: { id: 'uA', email: 'a@example.com' } },
      notificationPermission: 'granted',
      firebase: { apps: [{}], initializeApp() {}, messaging: () => ({ getToken: async () => 'tok_body_stall' }) },
      fetchImpl: async () => ({
        ok: true,
        json: async () => {
          pushJsonStarted.resolve();
          await pushJsonRelease.promise;
          return { success: true };
        }
      }),
      enrollmentForUser: async (uid) => {
        if (uid === 'uB') {
          await enrollBD.promise;
          return [{ course: 'msc-ca-freshers-program' }];
        }
        return [];
      },
      rpcImpl: async (name) => {
        if (name === 'join_waitlist') {
          rpcJoinStarted.resolve();
          await rpcJoinRelease.promise;
          return { data: null, error: null };
        }
        return { data: false, error: null };
      }
    });
    await h.ctrl.authReady;

    // Start BOTH an incomplete signed-in email RPC AND a push fetch whose res.json() body stalls!
    const emailP = h.ctrl.handleTriggerClick(h.document.getElementById('heroNotifyBtn'));
    const pushP = h.ctrl.handlePushClick();
    await Promise.all([rpcJoinStarted.promise, pushJsonStarted.promise]);

    const exactEmailRpcSig = h.signalsByKind.rpc[h.signalsByKind.rpc.length - 1];
    const exactPushBodySig = h.signalsByKind.fetch[h.signalsByKind.fetch.length - 1];
    assert.equal(exactEmailRpcSig.aborted, false);
    assert.equal(exactPushBodySig.aborted, false);

    // Switch account A -> B -> BOTH incomplete email RPC signal AND stalled push body signal abort immediately!
    h.emitAuth('SIGNED_IN', { user: { id: 'uB', email: 'b@example.com' } });
    await flush();
    assert.equal(exactEmailRpcSig.aborted, true, 'account switch aborted exact incomplete email RPC signal');
    assert.equal(exactPushBodySig.aborted, true, 'account switch aborted push signal still active during res.json() body read');

    // Now test enrollment-triggered push cancellation when uB enrolls while push is in flight!
    const enrollPushStarted = deferred();
    const enrollPushRelease = deferred();
    const hEnrPush = createHarness({
      session: { user: { id: 'uEP', email: 'ep@example.com' } },
      notificationPermission: 'granted',
      firebase: { apps: [{}], initializeApp() {}, messaging: () => ({ getToken: async () => 'tok_enr_abort' }) },
      fetchImpl: async () => {
        enrollPushStarted.resolve();
        await enrollPushRelease.promise;
        return { ok: true, json: async () => ({ success: true }) };
      },
      enrollmentForUser: async () => []
    });
    await hEnrPush.ctrl.authReady;
    const epP = hEnrPush.ctrl.handlePushClick();
    await enrollPushStarted.promise;
    const epSig = hEnrPush.signalsByKind.fetch[hEnrPush.signalsByKind.fetch.length - 1];
    assert.equal(epSig.aborted, false);
    hEnrPush.window.MSCProgramEnrolled.showEnrolled(hEnrPush.document, 'fresher');
    await flush();
    assert.equal(epSig.aborted, true, 'enrollment transition aborted exact in-flight push signal');
    enrollPushRelease.resolve();
    await epP;
    hEnrPush.ctrl.destroy();

    // Verify notify-waitlist.js returns 'cancelled' even when aborted BEFORE or AFTER a DB success response (zero console.error!)
    const ac = new AbortController();
    ac.abort();
    const preAborted = await h.window.MSCWaitlist.joinEmail(
      { from: () => ({ insert: () => ({ abortSignal: () => Promise.resolve({ error: null }) }) }) },
      'ca-fresher',
      'aborted-ok@example.com',
      undefined,
      ac.signal
    );
    assert.equal(preAborted.ok, false);
    assert.equal(preAborted.status, 'cancelled');
    assert.equal(errorLogs.length, 0);

    rpcJoinRelease.resolve();
    pushJsonRelease.resolve();
    enrollBD.resolve();
    await Promise.all([emailP, pushP]);
    h.ctrl.destroy();
  } finally {
    console.error = origErr;
  }
});

test('9. Deterministic bfcache lifecycle: timeout + late non-enrolled resolution unlocks ACTUAL write, late res.error recovery, rejection + retry', async () => {
  // Part A: bfcache timeout + late non-enrolled resolution unlocks bootDecisionState='not-enrolled' AND subsequent save writes 1 row!
  {
    const clock = createFakeClock();
    const lateD = deferred();
    let slowMode = false;
    let writes = 0;
    const hSlow = createHarness({
      clock,
      authTimeoutMs: 4000,
      session: { user: { id: 'uA', email: 'a@example.com' } },
      getSessionImpl: () => (slowMode ? lateD.promise : Promise.resolve({ data: { session: { user: { id: 'uA', email: 'a@example.com' } } } })),
      rpcImpl: async (name) => {
        if (name === 'join_waitlist') { writes++; return { data: null, error: null }; }
        return { data: false, error: null };
      }
    });
    await hSlow.ctrl.authReady;
    const hEv = new hSlow.window.Event('pagehide');
    Object.defineProperty(hEv, 'persisted', { value: true });
    hSlow.window.dispatchEvent(hEv);

    slowMode = true;
    const sEv = new hSlow.window.Event('pageshow');
    Object.defineProperty(sEv, 'persisted', { value: true });
    hSlow.window.dispatchEvent(sEv);
    await clock.advance(4000);
    assert.equal(hSlow.ctrl.getState().restoreLock, true);
    assert.equal(hSlow.ctrl.getState().bootDecisionState, 'unknown');
    assert.equal(hSlow.document.getElementById('waitlistFallbackNote').hidden, false);
    const mailtoLink = hSlow.document.querySelector('#waitlistFallbackNote a[href^="mailto:"]');
    mailtoLink.focus();

    lateD.resolve({ data: { session: { user: { id: 'uLate', email: 'late@example.com' } } }, error: null });
    await flush();
    assert.equal(hSlow.ctrl.getState().restoreLock, false);
    assert.equal(hSlow.ctrl.getState().bootDecisionState, 'not-enrolled', 'late recovery updated bootDecisionState from unknown to not-enrolled');
    assert.equal(hSlow.ctrl.getState().activeScope, 'uLate');
    assert.notEqual(hSlow.document.activeElement, hSlow.document.body);

    // CRITICAL: verify a real waitlist save succeeds after late bfcache recovery!
    await hSlow.ctrl.handleEmailSubmit();
    assert.equal(writes, 1, 'waitlist write succeeds after late bfcache recovery');
    hSlow.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);
  }

  // Part B: bfcache timeout followed by LATE res.error stays locked in error recovery with retry button!
  {
    const clock = createFakeClock();
    const lateErrD = deferred();
    let inRestore = false;
    const hLateErr = createHarness({
      clock,
      authTimeoutMs: 4000,
      session: { user: { id: 'uA', email: 'a@example.com' } },
      getSessionImpl: () => (inRestore ? lateErrD.promise : Promise.resolve({ data: { session: { user: { id: 'uA', email: 'a@example.com' } } } }))
    });
    await hLateErr.ctrl.authReady;
    const hEv = new hLateErr.window.Event('pagehide');
    Object.defineProperty(hEv, 'persisted', { value: true });
    hLateErr.window.dispatchEvent(hEv);
    inRestore = true;
    const sEv = new hLateErr.window.Event('pageshow');
    Object.defineProperty(sEv, 'persisted', { value: true });
    hLateErr.window.dispatchEvent(sEv);
    await clock.advance(4000);

    lateErrD.resolve({ data: { session: null }, error: { message: 'late 503' } });
    await flush();
    assert.equal(hLateErr.ctrl.getState().restoreLock, true);
    assert.equal(hLateErr.ctrl.getState().bootDecisionState, 'unknown');
    assert.equal(hLateErr.document.getElementById('notifyStatus').dataset.state, 'error');
    hLateErr.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);
  }

  // Part C: Immediate res.error AND rejection keep restoreLock, show honest copy (never "Still checking"), and retry unlocks actual write!
  for (const failMode of ['resError', 'reject']) {
    let restoreAttempt = 0;
    let inRestore = false;
    let writes = 0;
    const hErr = createHarness({
      session: { user: { id: 'uA', email: 'a@example.com' } },
      getSessionImpl: async () => {
        if (!inRestore) return { data: { session: { user: { id: 'uA', email: 'a@example.com' } } } };
        restoreAttempt++;
        if (restoreAttempt === 1) {
          if (failMode === 'resError') return { data: { session: null }, error: { message: 'token endpoint 500' } };
          throw new Error('offline');
        }
        return { data: { session: { user: { id: 'uRecovered', email: 'rec@example.com' } } } };
      },
      rpcImpl: async (name) => {
        if (name === 'join_waitlist') { writes++; return { data: null, error: null }; }
        return { data: false, error: null };
      }
    });
    await hErr.ctrl.authReady;
    const hEv = new hErr.window.Event('pagehide');
    Object.defineProperty(hEv, 'persisted', { value: true });
    hErr.window.dispatchEvent(hEv);

    inRestore = true;
    const sEv = new hErr.window.Event('pageshow');
    Object.defineProperty(sEv, 'persisted', { value: true });
    hErr.window.dispatchEvent(sEv);
    await flush();
    assert.equal(hErr.ctrl.getState().restoreLock, true);
    assert.doesNotMatch(hErr.document.getElementById('notifyStatus').textContent, /Still checking/i);

    hErr.document.getElementById('retrySessionCheckBtn').click();
    await flush();
    assert.equal(hErr.ctrl.getState().restoreLock, false);
    assert.equal(hErr.ctrl.getState().bootDecisionState, 'not-enrolled');
    await hErr.ctrl.handleEmailSubmit();
    assert.equal(writes, 1);
    hErr.ctrl.destroy();
  }
});

test('10. Real rotated push token resubscription (exact hash, topic, action) + exact destroy() AbortSignal + status & validation DOM PII scrub', async () => {
  // Part A: Rotated push token resubscribes with exact topic/action and updates stored hash to hashToken('rotated_token_new')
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
    await Promise.all([hRot.ctrl.authReady, hRot.ctrl.pushReady]);
    assert.equal(fetchBodies.length, 1);
    assert.equal(fetchBodies[0].token, 'rotated_token_new');
    assert.equal(fetchBodies[0].topic, 'fresher-program-notify');
    assert.equal(fetchBodies[0].action, 'subscribe');
    const updated = JSON.parse(hRot.window.localStorage.getItem('msc_waitlist_push_v4_fresher-program-notify'));
    assert.equal(updated.pushTokenHash, waitlistController.hashToken('rotated_token_new'));
    assert.equal(hRot.ctrl.getState().pushState, 'confirmed');
    hRot.ctrl.destroy();
  }

  // Part B: destroy() immediately aborts exact active insert signal AND scrubs BOTH #notifyStatus AND #waitlistEmailError DOM!
  {
    const insertStarted = deferred();
    const insertRelease = deferred();
    const h = createHarness({
      insertImpl: async () => {
        insertStarted.resolve();
        await insertRelease.promise;
        return { error: null };
      }
    });
    await h.ctrl.authReady;
    h.document.getElementById('waitlistEmailInput').value = 'destroy-test@example.com';
    const emailP = h.ctrl.handleEmailSubmit();
    await insertStarted.promise;
    const exactSignal = h.signalsByKind.insert[0];
    assert.equal(exactSignal.aborted, false);
    h.ctrl.destroy();
    assert.equal(exactSignal.aborted, true);
    insertRelease.resolve();
    await emailP;
  }

  {
    const hDone = createHarness({ insertImpl: async () => ({ error: null }) });
    await hDone.ctrl.authReady;
    hDone.document.getElementById('waitlistEmailInput').value = 'bad..email';
    await hDone.ctrl.handleEmailSubmit();
    assert.equal(hDone.document.getElementById('waitlistEmailError').hidden, false);
    hDone.document.getElementById('waitlistEmailInput').value = 'private-student@example.com';
    await hDone.ctrl.handleEmailSubmit();
    assert.match(hDone.document.getElementById('notifyStatus').textContent, /private-student@example\.com/);
    // Also put text in emailErrEl to verify direct scrub
    hDone.document.getElementById('waitlistEmailError').textContent = 'residual error';
    hDone.document.getElementById('waitlistEmailError').hidden = false;
    hDone.ctrl.destroy();
    assert.equal(hDone.document.getElementById('notifyStatus').textContent, '');
    assert.equal(hDone.document.getElementById('notifyStatus').dataset.state, undefined);
    assert.equal(hDone.document.getElementById('waitlistEmailError').textContent, '');
    assert.equal(hDone.document.getElementById('waitlistEmailError').hidden, true);
    assert.doesNotMatch(hDone.document.body.textContent, /private-student@example\.com/);
  }
});

test('11. Storage-denied browser initializes cleanly; partial Firebase load recovers; permission prompt has no timeout', async () => {
  assert.doesNotMatch(waitlistControllerSrc, /withTimeout\([^)]*requestPermission/);

  const hRestricted = createHarness({ disableStorage: true });
  await hRestricted.ctrl.authReady;
  assert.equal(hRestricted.document.getElementById('waitlistEmailForm').hidden, false);
  hRestricted.ctrl.destroy();

  const origErr = console.error;
  console.error = () => {};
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
  assert.equal(hFb.ctrl.getState().pushState, 'absent');
  await hFb.ctrl.handlePushClick();
  console.error = origErr;
  assert.equal(hFb.ctrl.getState().pushState, 'confirmed');
  hFb.ctrl.destroy();
});

test('12. Every CTC preset ID maps to exact engine output, hydrated output, and plain-English wording', async () => {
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
  assert.match(scriptJs, /and a discretionary year-end bonus\./);

  // Runtime hydrated CTC output verification in JSDOM
  const domCtc = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
  const w = domCtc.window;
  Object.defineProperty(w.document, 'readyState', { configurable: true, value: 'interactive' });
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.requestAnimationFrame = () => 1;
  w.setInterval = () => 1;
  w.IntersectionObserver = class OkIO { observe() {} unobserve() {} disconnect() {} };
  w.MSCFresherCTCCalculator = calc;
  w.fetch = async () => ({ ok: true, json: async () => catalog });
  vm.runInContext(scriptJs, domCtc.getInternalVMContext());
  w.document.getElementById('tabCtc').click();
  await flush();
  w.document.querySelector('.ctc-pill[data-preset="global-bank"]').click();
  await flush();
  const ctcText = w.document.getElementById('ctcResult').textContent;
  assert.match(ctcText, /₹1,04,026 \/ mo/);
  assert.match(ctcText, /and a discretionary year-end bonus\./);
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

test('14. Strict 7-step CSS scale, component readiness/failure behavior, AND carousel keyboard accessibility across 150ms remeasurement, resize, reverse drag & reduced motion', async () => {
  const allFontSizes = [...css.matchAll(/font-size\s*:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(allFontSizes.length > 50);
  assert.deepEqual(allFontSizes.filter((v) => !/^var\(--fs-[1-7]\)$/.test(v)), []);
  assert.match(css, /\.student-card\s*\{\s*position:\s*relative;/);
  assert.match(css, /\.pk-item:not\(\[hidden\]\)/);
  assert.match(css, /:root\.wl-pending \.auth-buttons-container,[\s\S]*?flex:\s*0 0 40px;/);
  assert.match(css, /@media \(max-width: 359px\)[\s\S]*?\.auth-buttons-container[\s\S]*?flex-basis:\s*36px;/);
  assert.match(css, /:root:not\(\.ui-pending\):not\(\[data-li-ready="1"\]\) \.hero-grid\s*\{\s*align-items:\s*start;/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?:root\[data-li-ready="1"\] \.li-card[\s\S]*?transition:\s*none !important;/);
  assert.doesNotMatch(scriptJs, /beforeunload|cloneNode/);

  const doc = new JSDOM(html).window.document;
  const pkPanels = [...doc.querySelectorAll('.pk-panel')];
  assert.equal(pkPanels.length, 16);
  pkPanels.forEach((panel) => {
    assert.equal(panel.getAttribute('role'), 'region');
  });

  // Case A: Non-zero geometry carousel + reduced motion + 150ms delayed measureGeometry + resize + reverse drag!
  {
    const clock = createFakeClock();
    const domOk = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
    const wOk = domOk.window;
    Object.defineProperty(wOk.document, 'readyState', { configurable: true, value: 'interactive' });
    wOk.document.documentElement.classList.add('js', 'ui-pending');
    wOk.matchMedia = (q) => ({ matches: q.includes('prefers-reduced-motion'), addEventListener() {} });
    wOk.requestAnimationFrame = () => 1;
    wOk.setInterval = () => 1;
    wOk.setTimeout = clock.setTimeout;
    wOk.clearTimeout = clock.clearTimeout;
    wOk.IntersectionObserver = class OkIO { observe() {} unobserve() {} disconnect() {} };

    const container = wOk.document.getElementById('studentCarouselContainer');
    Object.defineProperty(container, 'clientWidth', { configurable: true, get: () => 920 });
    Object.defineProperty(wOk.HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() { return this.classList?.contains('student-card') ? 212 : (this.classList?.contains('linkedin-pill-btn') ? 90 : 0); }
    });
    Object.defineProperty(wOk.HTMLElement.prototype, 'offsetLeft', {
      configurable: true,
      get() {
        if (this.classList?.contains('student-card') && this.parentNode) {
          const idx = [...this.parentNode.children].indexOf(this);
          return idx * 228;
        }
        return this.classList?.contains('linkedin-pill-btn') ? 61 : 0;
      }
    });
    wOk.HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.classList?.contains('student-card')) return { left: 0, width: 212, top: 0, height: 220, right: 212, bottom: 220 };
      if (this.classList?.contains('linkedin-pill-btn')) return { left: 61, width: 90, top: 0, height: 32, right: 151, bottom: 32 };
      return { left: 0, width: 0, top: 0, height: 0, right: 0, bottom: 0 };
    };

    vm.runInContext(scriptJs, domOk.getInternalVMContext());
    const countTabbable = () => [...wOk.document.querySelectorAll('.student-card a.linkedin-pill-btn')].filter((a) => a.tabIndex === 0).length;

    assert.equal(wOk.document.documentElement.dataset.liReady, '1');
    assert.equal(wOk.document.documentElement.dataset.carouselReady, '1');
    assert.equal(wOk.document.documentElement.dataset.portalReady, '1');
    assert.equal(wOk.document.documentElement.dataset.pickersReady, '1');
    assert.equal(wOk.document.documentElement.dataset.themeReady, '1');
    assert.equal(countTabbable(), 4, '4 visible student links tabbable initially under reduced motion');

    // Trigger the 150ms delayed measureGeometry() — MUST NOT wipe tabindex to 0! (Guards R11-12!)
    await clock.advance(150);
    assert.equal(countTabbable(), 4, '4 visible student links STAY tabbable after 150ms delayed remeasurement');

    // Trigger window resize -> STILL 4 tabbable links!
    wOk.dispatchEvent(new wOk.Event('resize'));
    assert.equal(countTabbable(), 4, '4 visible student links STAY tabbable after resize');

    // Large reverse pointer drag across 3 cards -> exact 4 visible links tabbable (zero stale off-screen links!)
    const carousel = wOk.document.getElementById('studentCarousel');
    const mkPtr = (type, x) => {
      const ev = new wOk.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'pointerType', { value: 'mouse' });
      Object.defineProperty(ev, 'button', { value: 0 });
      Object.defineProperty(ev, 'pointerId', { value: 1 });
      Object.defineProperty(ev, 'clientX', { value: x });
      Object.defineProperty(ev, 'clientY', { value: 100 });
      return ev;
    };
    carousel.dispatchEvent(mkPtr('pointerdown', 100));
    carousel.dispatchEvent(mkPtr('pointermove', 800));
    carousel.dispatchEvent(mkPtr('pointerup', 800));
    assert.equal(countTabbable(), 4, 'large reverse drag leaves exact 4 visible links tabbable (zero stale off-screen tabbable links)');
  }

  // Case B: Missing #liViewport (no-op) + throwing IntersectionObserver keeps failed components unready and forces reveal visible
  {
    const domUi = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
    const w = domUi.window;
    Object.defineProperty(w.document, 'readyState', { configurable: true, value: 'interactive' });
    w.document.documentElement.classList.add('js', 'ui-pending');
    w.document.getElementById('liViewport').remove();
    w.matchMedia = () => ({ matches: false, addEventListener() {} });
    w.requestAnimationFrame = () => 1;
    w.setInterval = () => 1;
    w.IntersectionObserver = class BrokenIO {
      constructor() { throw new Error('broken observer'); }
    };
    const origErr = console.error;
    console.error = () => {};
    try {
      vm.runInContext(scriptJs, domUi.getInternalVMContext());
    } finally {
      console.error = origErr;
    }
    const ds = w.document.documentElement.dataset;
    assert.equal(ds.liReady, undefined);
    assert.equal(ds.carouselReady, undefined);
    assert.equal(ds.portalReady, '1');
    assert.equal(ds.pickersReady, '1');
    assert.equal(ds.themeReady, '1');
    assert.equal(w.document.documentElement.classList.contains('js'), false);
    assert.ok([...w.document.querySelectorAll('[data-reveal]')].every((el) => el.classList.contains('is-in')));
  }
});

test('15. FAQ HTML & JSON-LD 100% verbatim match, Course schema valid, all 3 meta descriptions & Day 5 copy match, and sitemap has 1 canonical <loc>', () => {
  const doc = new JSDOM(html).window.document;
  const ld = JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent);
  const course = ld['@graph'].find((g) => g['@type'] === 'Course');
  const faq = ld['@graph'].find((g) => g['@type'] === 'FAQPage');

  const expectedDesc = 'A 10-day placement program for CA Final candidates and freshers by CA Padam Bhansali. Use 35 placement tools to build your CV, find jobs, and practise interviews.';
  assert.equal(doc.querySelector('meta[name="description"]').getAttribute('content'), expectedDesc);
  assert.equal(doc.querySelector('meta[property="og:description"]').getAttribute('content'), expectedDesc);
  assert.equal(doc.querySelector('meta[name="twitter:description"]').getAttribute('content'), expectedDesc);
  assert.match(doc.getElementById('day5').textContent, /completed practice tests and prepared for a mock group discussion with your batchmates\./);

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

test('16. Every referenced HTML, CSS, JS, and lazy-loaded calculator asset exists on disk and zero orphan page assets remain', () => {
  const htmlAssets = [...html.matchAll(/(?:src|href|data-dark-src|data-light-src)="([^"#?:]+\.(?:png|jpg|jpeg|webp|svg|css|js))(?:\?[^"]*)?"/g)]
    .map((m) => m[1])
    .filter((p) => !/^(https?:)?\/\//.test(p));
  const cssAssets = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)]
    .map((m) => m[1].split('?')[0])
    .filter((p) => !/^(data:|https?:|\/\/)/.test(p));
  const canonicalMetaAssets = [...html.matchAll(/https:\/\/www\.mystudentclub\.com(\/[^"'\s<>]+\.(?:png|jpg|jpeg|webp|svg|ico))/g)]
    .map((m) => m[1]);
  const srcsetAssets = [...html.matchAll(/srcset="([^"]+)"/g)]
    .flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+/)[0]))
    .filter((p) => !/^(https?:)?\/\//.test(p));
  const studentThumbs = [...scriptJs.matchAll(/thumbBase \+ "([^"]+)"/g)].map((m) => 'assets/students/' + m[1]);
  const logoRefs = [...scriptJs.matchAll(/src:\s*"(\/assets\/company-logos\/[^"]+)"/g)].map((m) => m[1]);
  const lazyScripts = [...scriptJs.matchAll(/loadScriptOnce\(["']([^"']+)["']\)/g)].map((m) => m[1]);
  const jsRuntimeAssets = [
    ...[...scriptJs.matchAll(/['"](\/assets\/[^'"]+\.(?:png|jpg|jpeg|webp|svg))['"]/g)].map((m) => m[1]),
    ...[...waitlistControllerSrc.matchAll(/['"](\/firebase-messaging-sw\.js)['"]/g)].map((m) => m[1]),
    ...lazyScripts,
    calc.DATA_URL
  ];

  assert.ok(lazyScripts.includes('/scripts/fresher-ctc-calculator.js'));
  assert.ok(calc.DATA_URL && calc.DATA_URL.endsWith('ctc-presets.json'));
  assert.ok(jsRuntimeAssets.includes('/assets/icon-70x70.png') && jsRuntimeAssets.includes('/firebase-messaging-sw.js'));

  const allRefs = [...new Set([...htmlAssets, ...cssAssets, ...canonicalMetaAssets, ...srcsetAssets, ...studentThumbs, ...logoRefs, ...jsRuntimeAssets])];
  assert.ok(canonicalMetaAssets.some((p) => p.includes('og-fresher-program.jpg')));
  const referencedFullPaths = new Set();
  for (const ref of allRefs) {
    const full = ref.startsWith('/') ? path.join(root, ref.slice(1)) : path.join(pageDir, ref);
    assert.ok(fs.existsSync(full), `Missing referenced asset: ${ref}`);
    referencedFullPaths.add(path.resolve(full));
  }
  assert.equal(studentThumbs.length, 61);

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
