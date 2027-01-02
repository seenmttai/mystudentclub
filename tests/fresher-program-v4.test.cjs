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
  assert.equal(enrolledEl.getAttribute('src'), waitlistController.ENROLLED_SCRIPT_URL, 'index.html program-enrolled.js URL matches waitlist-controller ENROLLED_SCRIPT_URL');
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

  // Partial createDrawer() listener failure rolls back earlier menuButton listener, adds wl-failed, AND restores pre-init focus!
  {
    const domDrawerCrash = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
    const w = domDrawerCrash.window;
    const d = w.document;
    const heroFb = d.getElementById('heroFallbackWaitlistLink');
    heroFb.focus();
    const closeBtn = d.getElementById('menuCloseBtn');
    const origAdd = closeBtn.addEventListener.bind(closeBtn);
    closeBtn.addEventListener = () => { throw new Error('drawer listener boom'); };
    assert.throws(() => {
      waitlistController.init(d, {
        win: w,
        supabaseClient: { auth: { getSession: async () => ({ data: { session: null } }) } },
        waitlistHelper: { joinEmail: async () => ({ ok: true }) }
      });
    }, /drawer listener boom/);
    closeBtn.addEventListener = origAdd;
    assert.equal(d.documentElement.classList.contains('wl-failed'), true);
    assert.equal(d.documentElement.dataset.waitlistInit, undefined);
    // Clicking menuButton MUST NOT open drawer because createDrawer rolled back its earlier click listener!
    d.getElementById('menuButton').click();
    assert.equal(d.getElementById('expandedMenu').classList.contains('active'), false, 'rolled-back menuButton listener did not leak');
    // Rollback preserves visible fallback focus if it was moved during init (here createDrawer threw before hiding fallback)
    assert.equal(d.activeElement, heroFb);
  }

  // Late failure AFTER init hid #heroFallbackWaitlistLink restores focus back to #heroFallbackWaitlistLink!
  {
    const domFocusRb = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
    const w = domFocusRb.window;
    const d = w.document;
    const heroFb = d.getElementById('heroFallbackWaitlistLink');
    heroFb.focus();
    assert.throws(() => {
      waitlistController.init(d, {
        win: w,
        supabaseClient: {
          auth: {
            getSession: async () => ({ data: { session: null } }),
            onAuthStateChange: () => { throw new Error('late rollback boom'); }
          }
        },
        waitlistHelper: { joinEmail: async () => ({ ok: true }) }
      });
    }, /late rollback boom/);
    assert.equal(d.documentElement.classList.contains('wl-failed'), true);
    assert.equal(heroFb.hidden, false);
    assert.equal(d.activeElement, heroFb, 'rollback restored focus to visible hero fallback link');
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
  assert.match(h.document.getElementById('waitlistFallbackNote').textContent, /Want to join the waitlist\?/i, 'unconfirmed fallback keeps join wording');
  assert.equal(h.document.activeElement, h.document.querySelector('#waitlistFallbackNote a[href^="mailto:"]'));
  h.ctrl.destroy();

  // Waitlist helper missing while Supabase loaded AND cached confirmation exists -> BOTH denial AND Firebase exception focus mailto link AND switch #waitlistFallbackNote to help-oriented wording (R13-06)!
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
      const partialStatus = hPartial.document.getElementById('notifyStatus').textContent;
      const fallbackNoteText = hPartial.document.getElementById('waitlistFallbackNote').textContent;
      assert.match(partialStatus, /Your email is still saved\. Use the email link below if you need help\./, `non-contradictory mailto help copy on ${mode}`);
      assert.doesNotMatch(partialStatus, /to join the waitlist/i, `no contradictory join prompt when cached email confirmed on ${mode}`);
      assert.doesNotMatch(partialStatus, /Requesting browser alert/i);
      assert.equal(fallbackNoteText, 'Need help with your waitlist entry? Email padam@mystudentclub.com.', `R13-06: visible fallback switches to help-oriented wording when confirmation exists (${mode})`);
      assert.doesNotMatch(fallbackNoteText, /Want to join the waitlist|we’ll add you/i, `R13-06: no join prompt in fallback note when confirmed (${mode})`);
      assert.equal(hPartial.document.activeElement, hPartial.document.querySelector('#waitlistFallbackNote a[href^="mailto:"]'), `mailto focused on ${mode}`);
      hPartial.ctrl.destroy();
      assert.match(hPartial.document.getElementById('waitlistFallbackNote').textContent, /Want to join the waitlist\?/i, 'destroy restores original fallback note wording');
    }
  } finally {
    console.error = origErr;
  }

  // Permission request exception while Notification.permission === 'default' is classified as 'failed' (NOT 'denied') & toast matches status line!
  {
    const hPermThrow = createHarness({
      notificationPermission: 'default',
      requestPermission: async () => { throw new Error('permission dialog aborted'); },
      insertImpl: async () => ({ error: null })
    });
    await hPermThrow.ctrl.authReady;
    hPermThrow.document.getElementById('waitlistEmailInput').value = 'perm-err@example.com';
    await hPermThrow.ctrl.handleEmailSubmit();
    await hPermThrow.ctrl.handlePushClick();
    const expectedPushCopy = 'Browser alerts could not start here. Your email is still saved.';
    assert.match(hPermThrow.document.getElementById('notifyStatus').textContent, new RegExp(expectedPushCopy.replace('.', '\\.')));
    assert.doesNotMatch(hPermThrow.document.getElementById('notifyStatus').textContent, /blocked in your settings/i);
    assert.equal(hPermThrow.document.getElementById('notifyStatusToast').textContent, expectedPushCopy, 'toast copy matches derived push status copy');
    hPermThrow.ctrl.destroy();
  }

  // Missing client.auth.getSession fails CLOSED (emailDepsAvailable=false, bootDecisionState='unknown', mailto fallback shown)
  {
    const domBrokenAuth = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
    const w = domBrokenAuth.window;
    vm.runInContext(waitlistHelperSrc, domBrokenAuth.getInternalVMContext());
    const ctrlBroken = waitlistController.init(w.document, {
      win: w,
      supabaseClient: { auth: {}, from: () => ({}), rpc: () => ({}) },
      waitlistHelper: w.MSCWaitlist
    });
    await ctrlBroken.authReady;
    assert.equal(ctrlBroken.getState().emailDepsAvailable, false);
    assert.equal(ctrlBroken.getState().bootDecisionState, 'unknown');
    assert.equal(w.document.getElementById('waitlistEmailForm').hidden, true);
    assert.equal(w.document.getElementById('waitlistFallbackNote').hidden, false);
    ctrlBroken.destroy();
  }

  // Malformed non-array enrollment data fails CLOSED into recovery (never passes undefined into isEnrolled)
  {
    let writes = 0;
    const hBadEnr = createHarness({
      session: { user: { id: 'uBadEnr', email: 'bad-enr@example.com' } },
      enrollmentForUser: async () => null,
      insertImpl: async () => { writes++; return { error: null }; }
    });
    await hBadEnr.ctrl.authReady;
    assert.equal(hBadEnr.ctrl.getState().bootDecisionState, 'unknown');
    assert.equal(hBadEnr.document.getElementById('retrySessionCheckBtn').hidden, false);
    hBadEnr.document.getElementById('waitlistEmailInput').value = 'blocked@example.com';
    await hBadEnr.ctrl.handleEmailSubmit();
    assert.equal(writes, 0);
    hBadEnr.ctrl.destroy();
  }

  // Malformed getSession() response shapes (no res.error, missing session key or missing/empty user.id) MUST fail CLOSED!
  for (const [label, badRes] of [
    ['missing-session-key', { data: {} }],
    ['session-without-user-id', { data: { session: { user: {} } } }],
    ['session-empty-user-id', { data: { session: { user: { id: '', email: 'x@example.com' } } } }]
  ]) {
    let writes = 0;
    const hBadSess = createHarness({
      getSessionImpl: async () => badRes,
      insertImpl: async () => { writes++; return { error: null }; }
    });
    await hBadSess.ctrl.authReady;
    assert.equal(hBadSess.ctrl.getState().bootDecisionState, 'unknown', `malformed getSession (${label}) fails closed`);
    assert.equal(hBadSess.document.getElementById('retrySessionCheckBtn').hidden, false, `malformed getSession (${label}) exposes retry`);
    hBadSess.document.getElementById('waitlistEmailInput').value = 'blocked-malformed@example.com';
    await hBadSess.ctrl.handleEmailSubmit();
    assert.equal(writes, 0, `malformed getSession (${label}) blocks DB writes`);
    hBadSess.ctrl.destroy();
  }

  // R13-03: Malformed startup onAuthStateChange events (missing/empty user.id) MUST NOT commit bootSessionResolved or authorize anon writes!
  {
    const sessD = deferred();
    let writes = 0;
    const hBadAuthEv = createHarness({
      getSessionImpl: () => sessD.promise,
      enrollmentForUser: async () => [{ course: 'msc-ca-freshers-program' }],
      insertImpl: async () => { writes++; return { error: null }; }
    });
    await flush();
    hBadAuthEv.emitAuth('INITIAL_SESSION', { user: {} });
    hBadAuthEv.emitAuth('SIGNED_IN', { user: { id: '' } });
    hBadAuthEv.emitAuth('TOKEN_REFRESHED', {});
    await flush();
    assert.equal(hBadAuthEv.ctrl.getState().bootSessionResolved, false, 'R13-03: malformed startup auth events do not commit bootSessionResolved');
    assert.equal(hBadAuthEv.ctrl.getState().bootDecisionState, 'pending', 'R13-03: malformed startup auth events leave gate pending');
    // Subsequent authoritative getSession() response MUST govern (enrolled student gets enrolled, zero anon writes)
    sessD.resolve({ data: { session: { user: { id: 'uRealAuth', email: 'real@example.com' } } }, error: null });
    await hBadAuthEv.ctrl.authReady;
    assert.equal(hBadAuthEv.document.documentElement.classList.contains('msc-enrolled'), true, 'authoritative getSession succeeded after malformed startup events');
    assert.equal(writes, 0);
    hBadAuthEv.ctrl.destroy();

    // Also verify malformed INITIAL_SESSION followed by getSession error stays fail-closed (never anon)
    const sessErrD = deferred();
    let writes2 = 0;
    const hBadAuthErr = createHarness({
      getSessionImpl: () => sessErrD.promise,
      insertImpl: async () => { writes2++; return { error: null }; }
    });
    await flush();
    hBadAuthErr.emitAuth('INITIAL_SESSION', { user: {} });
    await flush();
    assert.equal(hBadAuthErr.ctrl.getState().bootSessionResolved, false);
    sessErrD.resolve({ data: { session: null }, error: { message: 'auth outage' } });
    await hBadAuthErr.ctrl.authReady;
    assert.equal(hBadAuthErr.ctrl.getState().bootDecisionState, 'unknown');
    hBadAuthErr.document.getElementById('waitlistEmailInput').value = 'no-anon-leak@example.com';
    await hBadAuthErr.ctrl.handleEmailSubmit();
    assert.equal(writes2, 0);
    hBadAuthErr.ctrl.destroy();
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

  // Script load error triggers actionable recovery + retry button uses REAL production script loader to replace dead <script>, reload program-enrolled.js, clear retry UI, and unlock writes!
  {
    const clock = createFakeClock();
    let joined = 0;
    const hErr = createHarness({
      clock,
      session: { user: { id: 'uScriptErr', email: 'serr@example.com' } },
      deferEnrolledScript: true,
      enrollmentForUser: async () => [],
      rpcImpl: async (name) => {
        if (name === 'join_waitlist') { joined++; return { data: null, error: null }; }
        return { data: false, error: null };
      }
    });
    await flush();
    const origTag = hErr.document.querySelector('script[src*="program-enrolled.js"]');
    assert.ok(origTag, 'original static program-enrolled.js script tag present');
    origTag.dispatchEvent(new hErr.window.Event('error'));
    await hErr.ctrl.authReady;
    assert.equal(origTag.dataset.failed, '1');
    assert.equal(hErr.ctrl.getState().bootDecisionState, 'unknown');
    assert.equal(hErr.document.getElementById('retrySessionCheckBtn').hidden, false);
    assert.equal(hErr.document.getElementById('waitlistFallbackNote').hidden, false);

    // Remote CTA click while blocked scrolls/focuses recovery and shows toast
    await hErr.ctrl.handleTriggerClick(hErr.document.getElementById('heroNotifyBtn'));
    assert.equal(joined, 0);
    assert.equal(hErr.document.getElementById('notifyStatusToast').classList.contains('show'), true);
    assert.equal(hErr.document.activeElement, hErr.document.getElementById('retrySessionCheckBtn'));

    // Click Retry -> REAL createScriptLoader removes failed static tag and appends a FRESH <script> tag to <head>!
    hErr.document.getElementById('retrySessionCheckBtn').click();
    await flush();
    assert.equal(origTag.isConnected, false, 'createScriptLoader removed failed static script tag before retry');
    const freshTag = hErr.document.head.querySelector(`script[src="${waitlistController.ENROLLED_SCRIPT_URL}"]`);
    assert.ok(freshTag && freshTag !== origTag, 'fresh program-enrolled.js script element appended to <head>');
    // Simulate browser executing fresh script and firing its load event
    hErr.injectEnrolledScript();
    freshTag.dispatchEvent(new hErr.window.Event('load'));
    await flush();
    assert.equal(hErr.ctrl.getState().bootDecisionState, 'not-enrolled');
    assert.equal(hErr.document.getElementById('retrySessionCheckBtn').hidden, true, 'retry button cleared after recovery');
    assert.equal(hErr.document.getElementById('notifyStatus').textContent, '', 'stale recovery status cleared after recovery');
    assert.equal(hErr.document.getElementById('notifyStatusToast').classList.contains('show'), false, 'R13-05: recovery toast cleared after recovery');
    assert.equal(hErr.document.getElementById('notifyStatusToast').textContent, '', 'R13-05: recovery toast text cleared after recovery');
    await hErr.ctrl.handleTriggerClick(hErr.document.getElementById('heroNotifyBtn'));
    assert.equal(joined, 1);
    hErr.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);
  }

  // R13-01: Expired pre-failure enrollment rows MUST NOT survive terminal script error & retry (fresh enrollment query governs!)
  {
    const clock = createFakeClock();
    let enrollQueries = 0;
    let currentRows = [{ course: 'msc-ca-freshers-program' }];
    const hR1301 = createHarness({
      clock,
      session: { user: { id: 'uR1301', email: 'r1301@example.com' } },
      deferEnrolledScript: true,
      enrollmentForUser: async () => {
        enrollQueries++;
        return currentRows;
      }
    });
    await flush();
    assert.equal(enrollQueries, 1, 'initial enrollment query returned enrolled rows before script arrived');
    const origTag = hR1301.document.querySelector('script[src*="program-enrolled.js"]');
    origTag.dispatchEvent(new hR1301.window.Event('error'));
    await hR1301.ctrl.authReady;
    assert.equal(hR1301.ctrl.getState().bootDecisionState, 'unknown');
    assert.equal(hR1301.document.documentElement.classList.contains('msc-enrolled'), false);

    // Server enrollment status is now non-enrolled before the student retries (e.g. >15s later)
    currentRows = [];
    hR1301.document.getElementById('retrySessionCheckBtn').click();
    await flush();
    const freshTag = hR1301.document.head.querySelector(`script[src="${waitlistController.ENROLLED_SCRIPT_URL}"]`);
    assert.ok(freshTag && freshTag !== origTag);
    // Fresh script executes readiness hook BEFORE its load event fires -> MUST NOT evaluate stale pre-failure enrolled rows!
    hR1301.injectEnrolledScript();
    await flush();
    assert.equal(hR1301.document.documentElement.classList.contains('msc-enrolled'), false, 'R13-01: stale pre-failure enrolled rows were invalidated and NOT applied on script readiness');
    freshTag.dispatchEvent(new hR1301.window.Event('load'));
    await flush();
    assert.equal(enrollQueries, 2, 'R13-01: retry performed a fresh enrollment query after reload');
    assert.equal(hR1301.document.documentElement.classList.contains('msc-enrolled'), false);
    assert.equal(hR1301.ctrl.getState().bootDecisionState, 'not-enrolled');
    hR1301.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);
  }

  // Claude P3 #3: Failed retry (loader error branch, loader timeout branch, and load-without-API branch) returns cleanly to recovery and later retry succeeds!
  {
    const clock = createFakeClock();
    const hRetryFail = createHarness({
      clock,
      session: { user: { id: 'uRetryFail', email: 'retryfail@example.com' } },
      deferEnrolledScript: true,
      enrollmentForUser: async () => []
    });
    await flush();
    hRetryFail.document.querySelector('script[src*="program-enrolled.js"]').dispatchEvent(new hRetryFail.window.Event('error'));
    await hRetryFail.ctrl.authReady;
    assert.equal(hRetryFail.document.getElementById('retrySessionCheckBtn').hidden, false);

    // Failure 1: fresh retry script dispatches 'error' -> removed from head & returns to recovery
    hRetryFail.document.getElementById('retrySessionCheckBtn').click();
    await flush();
    const tagErr = hRetryFail.document.head.querySelector(`script[src="${waitlistController.ENROLLED_SCRIPT_URL}"]`);
    assert.ok(tagErr);
    tagErr.dispatchEvent(new hRetryFail.window.Event('error'));
    await flush();
    assert.equal(tagErr.isConnected, false, 'loader error branch removes failed retry script element');
    assert.equal(hRetryFail.ctrl.getState().bootDecisionState, 'unknown');
    assert.equal(hRetryFail.document.getElementById('retrySessionCheckBtn').hidden, false);

    // Failure 2: fresh retry script times out after SCRIPT_TIMEOUT_MS (10000ms) -> removed from head & returns to recovery
    hRetryFail.document.getElementById('retrySessionCheckBtn').click();
    await flush();
    const tagTimeout = hRetryFail.document.head.querySelector(`script[src="${waitlistController.ENROLLED_SCRIPT_URL}"]`);
    assert.ok(tagTimeout);
    await clock.advance(10000);
    assert.equal(tagTimeout.isConnected, false, 'loader timeout branch removes stalled retry script element');
    assert.equal(hRetryFail.ctrl.getState().bootDecisionState, 'unknown');
    assert.equal(hRetryFail.document.getElementById('retrySessionCheckBtn').hidden, false);

    // Failure 3: fresh retry script fires 'load' WITHOUT defining MSCProgramEnrolled -> returns to recovery
    hRetryFail.document.getElementById('retrySessionCheckBtn').click();
    await flush();
    const tagEmpty = hRetryFail.document.head.querySelector(`script[src="${waitlistController.ENROLLED_SCRIPT_URL}"]`);
    assert.ok(tagEmpty);
    tagEmpty.dispatchEvent(new hRetryFail.window.Event('load'));
    await flush();
    assert.equal(hRetryFail.ctrl.getState().bootDecisionState, 'unknown');
    assert.equal(hRetryFail.document.getElementById('retrySessionCheckBtn').hidden, false);

    // Finally: 4th retry loads MSCProgramEnrolled cleanly -> recovers to 'not-enrolled'!
    hRetryFail.document.getElementById('retrySessionCheckBtn').click();
    await flush();
    const tagGood = hRetryFail.document.head.querySelector(`script[src="${waitlistController.ENROLLED_SCRIPT_URL}"]`);
    assert.ok(tagGood && tagGood !== tagEmpty);
    hRetryFail.injectEnrolledScript();
    tagGood.dispatchEvent(new hRetryFail.window.Event('load'));
    await flush();
    assert.equal(hRetryFail.ctrl.getState().bootDecisionState, 'not-enrolled');
    assert.equal(hRetryFail.document.getElementById('retrySessionCheckBtn').hidden, true);
    hRetryFail.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);
  }

  // Hard deadline covers stalled API evaluation AFTER rows arrive + account switch cancels enrollment timers immediately!
  {
    const clock = createFakeClock();
    const hApiHard = createHarness({
      clock,
      session: { user: { id: 'uApiHard', email: 'apihard@example.com' } },
      authTimeoutMs: 4000,
      enrolledApiTimeoutMs: 2000,
      enrollHardTimeoutMs: 15000,
      deferEnrolledScript: true,
      enrollmentForUser: async () => [{ course: 'msc-ca-freshers-program' }]
    });
    await flush();
    await clock.advance(2000);
    await hApiHard.ctrl.authReady;
    assert.equal(hApiHard.ctrl.getState().bootDecisionState, 'unknown');
    // Advance past hard enrollment deadline (15000ms total) BEFORE script loads
    await clock.advance(13000);
    // Late script load AFTER hard deadline MUST NOT apply expired rows!
    hApiHard.injectEnrolledScript();
    await flush();
    assert.equal(hApiHard.document.documentElement.classList.contains('msc-enrolled'), false, 'hard deadline expired pending API evaluation');
    hApiHard.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);

    // Account switch during stalled enrollment query (that ignores AbortSignal) cancels BOTH soft & hard timers AND explicitly settles authReady (R13-02)!
    const clockSw = createFakeClock();
    const neverResolving = deferred();
    const hSwitch = createHarness({
      clock: clockSw,
      session: { user: { id: 'uSw1', email: 'sw1@example.com' } },
      authTimeoutMs: 4000,
      enrollHardTimeoutMs: 15000,
      enrollmentForUser: async () => { await neverResolving.promise; return []; }
    });
    await flush();
    assert.ok(clockSw.pendingCount() >= 2, 'soft and hard enrollment timers active before switch');
    let authReadySettled = false;
    hSwitch.ctrl.authReady.then(() => { authReadySettled = true; });
    hSwitch.emitAuth('SIGNED_OUT', null);
    await hSwitch.ctrl.authReady;
    assert.equal(authReadySettled, true, 'R13-02: original authReady completed promptly on enrollment cancellation despite query ignoring AbortSignal');
    await flush();
    assert.equal(clockSw.pendingCount(), 0, 'account switch immediately cancelled enrollment soft & hard timers');
    hSwitch.ctrl.destroy();
  }

  // Deterministic hard enrollment deadline: aborts query, does NOT redundantly rewrite status when already in enrollment recovery, AND ignores delayed enrolled response delivered AFTER hard expiry!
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

    // Track mutations to #notifyStatus across hard deadline (already in enrollment recovery -> must NOT rewrite status line)
    let statusMutations = 0;
    const statusEl = hHard.document.getElementById('notifyStatus');
    const statusObs = new hHard.window.MutationObserver(() => { statusMutations++; });
    statusObs.observe(statusEl, { childList: true, characterData: true, subtree: true });

    await clock.advance(11000);
    statusObs.disconnect();
    assert.equal(enrollSig.aborted, true, 'hard deadline aborts stalled enrollment query');
    assert.equal(hHard.document.getElementById('retrySessionCheckBtn').hidden, false);
    assert.equal(statusMutations, 0, 'hard deadline skips redundant enterRecovery() status rewrite when already in enrollment recovery');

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

    // Late anonymous resolution unlocks cleanly, clears stale retry button & status BEFORE next submit, and subsequent write succeeds!
    sessD.resolve({ data: { session: null }, error: null });
    await flush();
    assert.equal(hFailClosed.ctrl.getState().bootDecisionState, 'anon');
    assert.equal(hFailClosed.document.getElementById('retrySessionCheckBtn').hidden, true, 'stale retry button hidden on late recovery');
    assert.equal(hFailClosed.document.getElementById('waitlistFallbackNote').hidden, true, 'stale fallback note hidden on late recovery');
    assert.equal(hFailClosed.document.getElementById('notifyStatus').textContent, '', 'stale blocked status cleared on late recovery');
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
    // Remote CTA while blocked displays recovery toast
    await hUnk.ctrl.handleTriggerClick(hUnk.document.getElementById('heroNotifyBtn'));
    assert.equal(hUnk.document.getElementById('notifyStatusToast').classList.contains('show'), true);

    // Now late enrollment check returns [] -> clears stale retry UI & recovery toast (R13-05), preserves draft, unlocks write gate, and submit succeeds!
    slowNotEnr.resolve();
    await flush();
    assert.equal(hUnk.ctrl.getState().bootDecisionState, 'not-enrolled');
    assert.equal(hUnk.document.getElementById('retrySessionCheckBtn').hidden, true, 'retry button hidden after late non-enrolled recovery');
    assert.equal(hUnk.document.getElementById('notifyStatus').textContent, '', 'stale recovery message cleared after late non-enrolled recovery');
    assert.equal(hUnk.document.getElementById('notifyStatusToast').classList.contains('show'), false, 'R13-05: recovery toast cleared after late non-enrolled recovery');
    assert.equal(inp.value, 'keep-my-draft@example.com', 'student draft preserved');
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

  // Part H: Already-settled gate replacement (R12-02) — BOTH SIGNED_OUT AND isolated gate swap WITHOUT bumping scopeGen/emailOpGen (pageshow) block stale writes!
  {
    let writes = 0;
    const hSettledRace = createHarness({
      session: { user: { id: 'uRaceA', email: 'race-a@example.com' } },
      enrollmentForUser: async () => [],
      insertImpl: async () => { writes++; return { error: null }; },
      rpcImpl: async (name) => { if (name === 'join_waitlist') { writes++; return { data: null, error: null }; } return { data: false, error: null }; }
    });
    await hSettledRace.ctrl.authReady;
    assert.equal(hSettledRace.ctrl.getState().bootDecisionState, 'not-enrolled');
    hSettledRace.document.getElementById('waitlistEmailInput').value = 'other@example.com';
    const subP = hSettledRace.ctrl.handleEmailSubmit();
    // Immediately emit SIGNED_OUT before the async continuation reaches joinEmail()!
    hSettledRace.emitAuth('SIGNED_OUT', null);
    await subP;
    assert.equal(writes, 0, 'stale email submission did NOT write after SIGNED_OUT replaced settled gate');

    // Same race for handleTriggerClick on a settled account!
    hSettledRace.emitAuth('SIGNED_IN', { user: { id: 'uRaceB', email: 'race-b@example.com' } });
    await flush();
    assert.equal(hSettledRace.ctrl.getState().bootDecisionState, 'not-enrolled');
    const trigP = hSettledRace.ctrl.handleTriggerClick(hSettledRace.document.getElementById('heroNotifyBtn'));
    hSettledRace.emitAuth('SIGNED_OUT', null);
    await trigP;
    assert.equal(writes, 0, 'stale trigger click did NOT write after SIGNED_OUT replaced settled gate');
    hSettledRace.ctrl.destroy();

    // Claude P3 #1: Isolated gate swap WITHOUT bumping scopeGen or emailOpGen (pageshow replaces bootDecision while handleEmailSubmit awaits)!
    // 1) Swap before waitForWritePermission resumes -> hits gate !== bootDecision ('stale') rather than entering recovery (restoreFailed stays false)
    const pendingRestore = deferred();
    let isoWrites = 0;
    let inRestoreSwap = false;
    const hIso = createHarness({
      session: { user: { id: 'uIsoA', email: 'iso-a@example.com' } },
      getSessionImpl: () => (inRestoreSwap ? pendingRestore.promise : Promise.resolve({ data: { session: { user: { id: 'uIsoA', email: 'iso-a@example.com' } } } })),
      enrollmentForUser: async () => [],
      insertImpl: async () => { isoWrites++; return { error: null }; }
    });
    await hIso.ctrl.authReady;
    hIso.document.getElementById('waitlistEmailInput').value = 'iso-stale@example.com';
    inRestoreSwap = true;
    const isoSubP = hIso.ctrl.handleEmailSubmit();
    // Dispatch persisted pageshow directly (calls runBootstrap -> replaces bootDecision & bumps authRevision WITHOUT bumping scopeGen/emailOpGen!)
    const psEv = new hIso.window.Event('pageshow');
    Object.defineProperty(psEv, 'persisted', { value: true });
    hIso.window.dispatchEvent(psEv);
    await isoSubP;
    assert.equal(isoWrites, 0, 'isolated gate swap without counter bump blocked stale write');
    assert.equal(hIso.ctrl.getState().restoreFailed, false, 'gate !== bootDecision returned stale (did NOT fall through into blocked/recovery)');
    assert.equal(hIso.document.getElementById('retrySessionCheckBtn').hidden, true);
    pendingRestore.resolve({ data: { session: { user: { id: 'uIsoA', email: 'iso-a@example.com' } } }, error: null });
    await flush();

    // 2) Swap AFTER waitForWritePermission returns 'allowed' (inside microtask before runWithCancellableTimeout callback) -> caught by isWriteGateValid() inside callback!
    const pendingRestore2 = deferred();
    const domIso2 = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
    const wIso2 = domIso2.window;
    const nodeCryptoIso = require('node:crypto');
    Object.defineProperty(wIso2, 'crypto', {
      configurable: true,
      value: { getRandomValues: (arr) => nodeCryptoIso.randomFillSync(arr) }
    });
    wIso2.HTMLElement.prototype.scrollIntoView = () => {};
    vm.runInContext(waitlistHelperSrc, domIso2.getInternalVMContext());
    vm.runInContext(enrolledSrc, domIso2.getInternalVMContext());
    let armedMicrotaskSwap = false;
    const storageSpy = {
      getItem(k) {
        if (armedMicrotaskSwap && String(k).includes('uIsoA')) {
          armedMicrotaskSwap = false;
          Promise.resolve().then(() => {
            const ev2 = new wIso2.Event('pageshow');
            Object.defineProperty(ev2, 'persisted', { value: true });
            wIso2.dispatchEvent(ev2);
          });
        }
        return wIso2.localStorage.getItem(k);
      },
      setItem: (k, v) => wIso2.localStorage.setItem(k, v),
      removeItem: (k) => wIso2.localStorage.removeItem(k)
    };
    let iso2Writes = 0;
    let restorePhase2 = false;
    const iso2Client = {
      auth: {
        getSession: () => (restorePhase2 ? pendingRestore2.promise : Promise.resolve({ data: { session: { user: { id: 'uIsoA', email: 'iso-a@example.com' } } } })),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
      },
      rpc: async () => ({ data: false, error: null }),
      from: (table) => table === 'enrollment'
        ? { select: () => ({ eq: async () => ({ data: [], error: null }) }) }
        : { insert: async () => { iso2Writes++; return { error: null }; } }
    };
    const ctrlIso2 = waitlistController.init(wIso2.document, {
      win: wIso2,
      supabaseClient: iso2Client,
      waitlistHelper: wIso2.MSCWaitlist,
      storage: storageSpy
    });
    await ctrlIso2.authReady;
    wIso2.document.getElementById('waitlistEmailInput').value = 'iso2-stale@example.com';
    restorePhase2 = true;
    armedMicrotaskSwap = true;
    await ctrlIso2.handleEmailSubmit();
    assert.equal(iso2Writes, 0, 'isWriteGateValid() inside runWithCancellableTimeout blocked write after isolated mid-flight gate swap');
    pendingRestore2.resolve({ data: { session: null }, error: null });
    await flush();
    ctrlIso2.destroy();
    hIso.ctrl.destroy();
  }

  // Part I: Same-tick rawSessionP resolution right at authTimeoutMs boundary recovers cleanly to 'not-enrolled'
  {
    const clock = createFakeClock();
    const sessD = deferred();
    const hSameTick = createHarness({
      clock,
      authTimeoutMs: 4000,
      getSessionImpl: () => sessD.promise,
      enrollmentForUser: async () => []
    });
    await flush();
    sessD.resolve({ data: { session: { user: { id: 'uSameTick', email: 'sametick@example.com' } } }, error: null });
    await clock.advance(4000);
    await hSameTick.ctrl.authReady;
    assert.equal(hSameTick.ctrl.getState().bootDecisionState, 'not-enrolled');
    assert.equal(hSameTick.ctrl.getState().activeScope, 'uSameTick');
    hSameTick.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);
  }

  // Part J (R13-04): Same-account recovery via repeated SIGNED_IN or TOKEN_REFRESHED while restoreFailed===true preserves the student's draft!
  for (const evType of ['SIGNED_IN', 'TOKEN_REFRESHED']) {
    const clock = createFakeClock();
    const slowFirst = deferred();
    let callNum = 0;
    const insertedEmails = [];
    const hDraft = createHarness({
      clock,
      session: { user: { id: 'uDraft', email: 'account-owner@example.com' } },
      authTimeoutMs: 4000,
      enrollmentForUser: async () => {
        callNum++;
        if (callNum === 1) {
          await slowFirst.promise;
          return [];
        }
        return [];
      },
      insertImpl: async (row) => {
        insertedEmails.push(row.email);
        return { error: null };
      }
    });
    await flush();
    await clock.advance(4000);
    await hDraft.ctrl.authReady;
    assert.equal(hDraft.ctrl.getState().restoreFailed, true);

    const inp = hDraft.document.getElementById('waitlistEmailInput');
    inp.value = 'my-custom-draft@example.com';
    inp.dispatchEvent(new hDraft.window.Event('input', { bubbles: true }));

    // Repeated same-account auth event arrives while restoreFailed===true
    hDraft.emitAuth(evType, { user: { id: 'uDraft', email: 'account-owner@example.com' } });
    await flush();
    assert.equal(hDraft.ctrl.getState().bootDecisionState, 'not-enrolled', `R13-04: same-account ${evType} recovered cleanly`);
    assert.equal(hDraft.ctrl.getState().restoreFailed, false);
    assert.equal(inp.value, 'my-custom-draft@example.com', `R13-04: same-account ${evType} recovery preserved student draft`);
    assert.equal(hDraft.document.getElementById('waitlistEmailForm').hidden, false);

    await hDraft.ctrl.handleEmailSubmit();
    assert.deepStrictEqual(insertedEmails, ['my-custom-draft@example.com'], `R13-04: student submitted preserved draft after ${evType} recovery`);
    slowFirst.resolve();
    hDraft.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);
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

  // Part E: Add another email hitting BOTH failed insert AND keyless duplicate (23505) preserves the ENTIRE earlier verified cache object intact!
  {
    const origErrE = console.error;
    console.error = () => {};
    try {
      let call = 0;
      const attemptedEmails = [];
      const hKeep = createHarness({
        session: { user: { id: 'uKeepDup', email: 'acct@example.com' } },
        insertImpl: async (row) => {
          call++;
          attemptedEmails.push(row.email);
          if (call === 1) return { error: null };
          if (call === 2) return { error: { message: 'db temporary error' } };
          return { error: { code: '23505', message: 'duplicate' } };
        }
      });
      await hKeep.ctrl.authReady;
      hKeep.document.getElementById('waitlistEmailInput').value = 'first-verified@example.com';
      await hKeep.ctrl.handleEmailSubmit();
      assert.equal(call, 1, 'first custom email insert executed');
      const firstCache = JSON.parse(hKeep.window.localStorage.getItem('msc_waitlist_v4_fresher-program-notify_uKeepDup'));
      assert.match(firstCache.waitlistKey, /^wk_[0-9a-f]{32}$/);

      // Failed custom-email replacement preserves entire cache object
      hKeep.document.getElementById('changeWaitlistEmailBtn').click();
      hKeep.document.getElementById('waitlistEmailInput').value = 'failed-second@example.com';
      await hKeep.ctrl.handleEmailSubmit();
      assert.equal(call, 2, 'second (failed) custom email insert actually executed');
      const afterFailCache = JSON.parse(hKeep.window.localStorage.getItem('msc_waitlist_v4_fresher-program-notify_uKeepDup'));
      assert.deepStrictEqual(afterFailCache, firstCache, 'failed replacement keeps entire earlier cache object intact');

      // Keyless duplicate custom-email replacement ALSO preserves entire cache object
      hKeep.document.getElementById('waitlistEmailInput').value = 'already-on-list@example.com';
      await hKeep.ctrl.handleEmailSubmit();
      assert.equal(call, 3, 'third (duplicate) custom email insert actually executed');
      assert.deepStrictEqual(attemptedEmails, ['first-verified@example.com', 'failed-second@example.com', 'already-on-list@example.com']);
      const afterDupCache = JSON.parse(hKeep.window.localStorage.getItem('msc_waitlist_v4_fresher-program-notify_uKeepDup'));
      assert.deepStrictEqual(afterDupCache, firstCache, 'keyless duplicate keeps entire earlier cache object intact');
      hKeep.ctrl.destroy();
    } finally {
      console.error = origErrE;
    }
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
  // Path A: Late initialization hiding focused fallback links (hero, footer, AND note) transfers focus to corresponding live control!
  for (const [sel, expectedId] of [
    ['#heroFallbackWaitlistLink', 'heroNotifyBtn'],
    ['#footerFallbackWaitlistLink', 'notifyMeFooterBtn'],
    ['#waitlistFallbackNote a[href^="mailto:"]', 'waitlistEmailInput']
  ]) {
    const hLateInit = createHarness({
      preInitHook: (_w, d) => {
        d.querySelector(sel).focus();
      }
    });
    assert.equal(hLateInit.document.activeElement, hLateInit.document.getElementById(expectedId), `late init moved focus from ${sel} to #${expectedId}`);
    await hLateInit.ctrl.authReady;
    hLateInit.ctrl.destroy();
  }

  // Path B: Enrollment replacement when hero, footer, OR note fallback was focused transfers focus cleanly
  for (const [sel, getExpected] of [
    ['#heroFallbackWaitlistLink', (d) => d.getElementById('heroNotifyBtn')],
    ['#footerFallbackWaitlistLink', (d) => d.getElementById('notifyMeFooterBtn')],
    ['#waitlistFallbackNote a[href^="mailto:"]', (d) => d.querySelector('section.notify-section .msc-open-course-btn')]
  ]) {
    const hFbEnr = createHarness({ omitEmailDeps: true });
    await hFbEnr.ctrl.authReady;
    const fbLink = hFbEnr.document.querySelector(sel);
    fbLink.focus();
    hFbEnr.window.MSCProgramEnrolled.showEnrolled(hFbEnr.document, 'fresher');
    assert.equal(hFbEnr.document.activeElement, getExpected(hFbEnr.document), `enrollment moved focus cleanly from ${sel}`);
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

  // Actual articleship-program/index.html markup (plain <main> without #mainContent or tabindex!) -> showEnrolled focuses <main> with tabindex="-1"!
  {
    const articleshipHtml = fs.readFileSync(path.join(root, 'articleship-program', 'index.html'), 'utf8');
    const domArt = new JSDOM(articleshipHtml, { url: 'https://www.mystudentclub.com/articleship-program/', runScripts: 'outside-only' });
    const wArt = domArt.window;
    const dArt = wArt.document;
    assert.equal(dArt.getElementById('mainContent'), null, 'actual Articleship markup has plain <main> without #mainContent');
    vm.runInContext(enrolledSrc, domArt.getInternalVMContext());
    const artBtn = dArt.getElementById('notifyMeBtn');
    assert.ok(artBtn && artBtn.closest('section.notify-section'));
    artBtn.focus();
    wArt.MSCProgramEnrolled.showEnrolled(dArt, 'articleship');
    const mainEl = dArt.querySelector('main');
    assert.equal(mainEl.getAttribute('tabindex'), '-1');
    assert.equal(dArt.activeElement, mainEl, 'launch-soon enrollment on actual Articleship markup moves focus to <main>');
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

    // Verify notify-waitlist.js returns 'cancelled' when aborted IN-FLIGHT during joinEmail AND during joinSignedIn PGRST202 fallback (zero console.error!)
    {
      const acEmail = new AbortController();
      const pendingInsert = deferred();
      const emailAbortedP = h.window.MSCWaitlist.joinEmail(
        {
          from: () => ({
            insert: () => ({
              abortSignal: () => pendingInsert.promise
            })
          })
        },
        'ca-fresher',
        'inflight-email@example.com',
        undefined,
        acEmail.signal
      );
      await flush();
      acEmail.abort();
      pendingInsert.resolve({ error: null });
      const resEmail = await emailAbortedP;
      assert.equal(resEmail.ok, false);
      assert.equal(resEmail.status, 'cancelled');

      const acSignedFallback = new AbortController();
      const pendingFallbackInsert = deferred();
      const signedAbortedP = h.window.MSCWaitlist.joinSignedIn(
        {
          rpc: () => ({ abortSignal: () => Promise.resolve({ error: { code: 'PGRST202', message: 'missing fn' } }) }),
          from: () => ({
            insert: () => ({
              abortSignal: () => pendingFallbackInsert.promise
            })
          })
        },
        'ca-fresher',
        'inflight-fallback@example.com',
        undefined,
        acSignedFallback.signal
      );
      await flush();
      acSignedFallback.abort();
      pendingFallbackInsert.resolve({ error: null });
      const resSigned = await signedAbortedP;
      assert.equal(resSigned.ok, false);
      assert.equal(resSigned.status, 'cancelled');

      // Isolated outer abort guard check (scripts/notify-waitlist.js:149):
      // Use a same-realm window.Promise so joinEmail's await resumes BEFORE the second .then() aborts,
      // ensuring inner joinEmail() observes aborted===false and returns { ok: true }, and ONLY line 149 catches the abort!
      const acOuterOnly = new AbortController();
      let resolveOuterInsert;
      const outerInsertPromise = new h.window.Promise((res) => { resolveOuterInsert = res; });
      const outerAbortedP = h.window.MSCWaitlist.joinSignedIn(
        {
          rpc: () => ({ abortSignal: () => h.window.Promise.resolve({ error: { code: 'PGRST202', message: 'missing fn' } }) }),
          from: () => ({
            insert: () => ({
              abortSignal: () => outerInsertPromise
            })
          })
        },
        'ca-fresher',
        'outer-abort-guard@example.com',
        undefined,
        acOuterOnly.signal
      );
      await flush();
      // Attach abort AFTER joinEmail's own await continuation on outerInsertPromise so joinEmail returns { ok: true } first!
      outerInsertPromise.then(() => { acOuterOnly.abort(); });
      resolveOuterInsert({ error: null });
      const resOuter = await outerAbortedP;
      assert.equal(resOuter.ok, false, 'outer abort guard at notify-waitlist.js:149 rejects post-fallback abort');
      assert.equal(resOuter.status, 'cancelled', 'outer abort guard returns cancelled even when inner joinEmail already returned ok:true');
      assert.equal(errorLogs.length, 0);
    }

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

  // Part D (Claude P3 #5): pagehide clears inFlight script-loader entries & removes stalled Firebase <script> so push clicks recover cleanly after bfcache pageshow!
  {
    const clock = createFakeClock();
    const hBfScript = createHarness({
      clock,
      notificationPermission: 'granted',
      requestPermission: async () => 'granted',
      loadScript: null // REAL createScriptLoader!
    });
    await hBfScript.ctrl.authReady;

    // Start push click -> real loader appends firebase-app-compat.js and waits
    const firstPushP = hBfScript.ctrl.handlePushClick();
    await flush();
    const fbAppUrl = 'https://www.gstatic.com/firebasejs/9.15.0/firebase-app-compat.js';
    const fbMsgUrl = 'https://www.gstatic.com/firebasejs/9.15.0/firebase-messaging-compat.js';
    const firstScriptTag = hBfScript.document.head.querySelector(`script[src="${fbAppUrl}"]`);
    assert.ok(firstScriptTag, 'first push click appended firebase-app-compat.js via real loader');

    // Suspend page into bfcache before script ever loads or errors
    const hideEv = new hBfScript.window.Event('pagehide');
    Object.defineProperty(hideEv, 'persisted', { value: true });
    hBfScript.window.dispatchEvent(hideEv);
    await firstPushP; // MUST settle cleanly (not hang!)
    assert.equal(firstScriptTag.isConnected, false, 'pagehide removed stalled in-flight Firebase script tag');
    assert.equal(clock.pendingCount(), 0, 'pagehide left zero pending timers');

    // Return from bfcache -> auth recovers -> click push again -> fresh script element appended & push succeeds!
    const showEv = new hBfScript.window.Event('pageshow');
    Object.defineProperty(showEv, 'persisted', { value: true });
    hBfScript.window.dispatchEvent(showEv);
    await flush();

    const secondPushP = hBfScript.ctrl.handlePushClick();
    await flush();
    const secondAppTag = hBfScript.document.head.querySelector(`script[src="${fbAppUrl}"]`);
    assert.ok(secondAppTag && secondAppTag !== firstScriptTag, 'post-pageshow push click created a fresh Firebase app script (did not hang on stale inFlight cache)');
    hBfScript.window.firebase = { apps: [], initializeApp() { this.apps.push({}); } };
    secondAppTag.dispatchEvent(new hBfScript.window.Event('load'));
    await flush();
    const secondMsgTag = hBfScript.document.head.querySelector(`script[src="${fbMsgUrl}"]`);
    assert.ok(secondMsgTag, 'post-pageshow push click appended Firebase messaging script');
    hBfScript.window.firebase.messaging = () => ({ getToken: async () => 'tok_bfcache_ok' });
    secondMsgTag.dispatchEvent(new hBfScript.window.Event('load'));
    await secondPushP;
    assert.equal(hBfScript.ctrl.getState().pushState, 'confirmed', 'post-bfcache push succeeded cleanly');
    hBfScript.ctrl.destroy();
    assert.equal(clock.pendingCount(), 0);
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

  // Runtime hydrated CTC output verification in JSDOM: inject distinguishable offset (+111) to PROVE hydrated calculator replaces static fallback for ALL 4 presets!
  const domCtc = new JSDOM(html, { url: 'https://www.mystudentclub.com/msc-ca-fresher-program/', runScripts: 'outside-only' });
  const w = domCtc.window;
  Object.defineProperty(w.document, 'readyState', { configurable: true, value: 'interactive' });
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.requestAnimationFrame = () => 1;
  w.setInterval = () => 1;
  w.IntersectionObserver = class OkIO { observe() {} unobserve() {} disconnect() {} };
  w.MSCFresherCTCCalculator = {
    ...calc,
    calculate: (p) => {
      const base = calc.calculate(p);
      return { ...base, monthlyFixedInHand: base.monthlyFixedInHand + 111 };
    }
  };
  w.fetch = async () => ({ ok: true, json: async () => catalog });
  vm.runInContext(scriptJs, domCtc.getInternalVMContext());
  w.document.getElementById('tabCtc').click();
  await flush();
  for (const [id, want] of Object.entries(expected)) {
    w.document.querySelector(`.ctc-pill[data-preset="${id}"]`).click();
    await flush();
    const ctcText = w.document.getElementById('ctcResult').textContent;
    const hydratedVal = `${calc.inr(want.monthly + 111)} / mo`;
    assert.ok(ctcText.includes(hydratedVal), `preset ${id} rendered hydrated value ${hydratedVal} (not static fallback)`);
    if (id === 'global-bank') {
      assert.match(ctcText, /and a discretionary year-end bonus\./);
    }
  }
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

    let containerWidth = 920;
    const container = wOk.document.getElementById('studentCarouselContainer');
    Object.defineProperty(container, 'clientWidth', { configurable: true, get: () => containerWidth });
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
    const getTabbableHrefs = () => [...wOk.document.querySelectorAll('.student-card a.linkedin-pill-btn')].filter((a) => a.tabIndex === 0).map((a) => a.getAttribute('href'));
    const getOffscreenCount = () => [...wOk.document.querySelectorAll('.student-card a.linkedin-pill-btn')].filter((a) => a.tabIndex === -1).length;
    const totalStudentLinks = wOk.document.querySelectorAll('.student-card a.linkedin-pill-btn').length;

    assert.equal(wOk.document.documentElement.dataset.liReady, '1');
    assert.equal(wOk.document.documentElement.dataset.carouselReady, '1');
    assert.equal(wOk.document.documentElement.dataset.portalReady, '1');
    assert.equal(wOk.document.documentElement.dataset.pickersReady, '1');
    assert.equal(wOk.document.documentElement.dataset.themeReady, '1');
    const expectedInitialHrefs = [
      'https://www.linkedin.com/in/vedangsawant/',
      'https://www.linkedin.com/in/gauravjaat/',
      'https://www.linkedin.com/in/kanchankulhria/',
      'https://www.linkedin.com/in/khushi-gandhi-40a37a242/'
    ];
    const expectedNarrowHrefs = [
      'https://www.linkedin.com/in/vedangsawant/',
      'https://www.linkedin.com/in/gauravjaat/'
    ];
    const expectedDraggedHrefs = [
      'https://www.linkedin.com/in/sanjanasivakali/',
      'https://www.linkedin.com/in/shiv-pratap-singh-52b721222/',
      'https://www.linkedin.com/in/aditi-tagalpallewar/',
      'https://www.linkedin.com/in/vedangsawant/'
    ];

    const initialHrefs = getTabbableHrefs();
    assert.deepStrictEqual(initialHrefs, expectedInitialHrefs, 'exact 4 expected initial students tabbable at 920px');
    assert.equal(getOffscreenCount(), totalStudentLinks - 4, 'every off-screen student link has tabindex=-1');

    // Trigger the 150ms delayed measureGeometry() — MUST NOT wipe tabindex to 0! (Guards R11-12!)
    await clock.advance(150);
    assert.deepStrictEqual(getTabbableHrefs(), expectedInitialHrefs, 'exact same 4 visible student identities stay tabbable after 150ms delayed remeasurement');
    assert.equal(getOffscreenCount(), totalStudentLinks - 4);

    // R13-07: Focus the 4th visible student link (Khushi), then narrow container 920 -> 500 -> focus MUST NOT strand off-screen!
    const fourthLink = wOk.document.querySelector(`.student-card a.linkedin-pill-btn[href="${expectedInitialHrefs[3]}"]`);
    fourthLink.focus();
    assert.equal(wOk.document.activeElement, fourthLink);

    // Resize container width 920 -> 500 -> exact 2 visible links tabbable & 59 off-screen links at -1, and focus moves cleanly to visible Gaurav!
    containerWidth = 500;
    wOk.dispatchEvent(new wOk.Event('resize'));
    const narrowHrefs = getTabbableHrefs();
    assert.deepStrictEqual(narrowHrefs, expectedNarrowHrefs, 'narrowed container keeps exact 2 expected visible student identities');
    assert.equal(getOffscreenCount(), totalStudentLinks - 2, 'every off-screen link after narrow resize has tabindex=-1');
    assert.equal(fourthLink.tabIndex, -1, 'off-screen 4th student link marked tabindex=-1');
    assert.equal(wOk.document.activeElement.getAttribute('href'), expectedNarrowHrefs[1], 'R13-07: focus moved cleanly from off-screen 4th card to nearest visible student link (Gaurav)');
    assert.equal(wOk.document.activeElement.tabIndex, 0, 'R13-07: newly focused student link is visible and tabbable');

    // Extreme narrow resize (100px, 0 visible student links) -> focus moves cleanly to visible carousel control (prevBtn), never stranded off-screen!
    containerWidth = 100;
    wOk.dispatchEvent(new wOk.Event('resize'));
    assert.equal(getTabbableHrefs().length, 0);
    assert.equal(wOk.document.activeElement, wOk.document.getElementById('studentCarouselPrev'), 'R13-07: 0-card narrow resize moves focus cleanly to carousel prev control');

    // Restore container width to 920
    containerWidth = 920;
    wOk.dispatchEvent(new wOk.Event('resize'));
    assert.deepStrictEqual(getTabbableHrefs(), expectedInitialHrefs, 'restored width restores exact 4 expected visible student identities');

    // Large reverse pointer drag across 3 cards -> exact 4 expected student identities (Sanjana, Shiv, Aditi, Vedang) become tabbable!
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
    const draggedHrefs = getTabbableHrefs();
    assert.deepStrictEqual(draggedHrefs, expectedDraggedHrefs, 'reverse drag shifts to exact expected visible student identities (Sanjana, Shiv, Aditi, Vedang)');
    assert.equal(getOffscreenCount(), totalStudentLinks - 4, 'every off-screen link after reverse drag has tabindex=-1');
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
