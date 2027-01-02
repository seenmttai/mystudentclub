/**
 * MSC CA Fresher Program — Drawer, Auth & Honest Waitlist Controller (V14).
 * - Transactional init() with complete rollback on exception (DOM, listeners, ownership, fallback restoration)
 * - Fail-closed revision-bound bootstrap decision gate (only confirmed 'anon' or 'not-enrolled' unlocks DB writes;
 *   null/malformed INITIAL_SESSION & startup auth events are rejected; outgoing pending gates settle 'stale';
 *   'unknown' recovers cleanly on late resolution and clears stale recovery toasts/messages)
 * - Event-driven enrollment API readiness + terminal-failure pending-row invalidation + pre-reload revision fence
 *   + explicit cancellation settlement of soft-timeout race promise + hard abort deadline with non-redundant recovery
 * - Complete per-channel AbortController cancellation including fetch response body (.json()) + bfcache script-loader inFlight cleanup
 * - Dynamic push status derivation & confirmation-aware fallback note copy so email+push+fallback copy is never contradictory
 * - Same-account recovery preserves student drafts; WCAG 2.4.3/2.4.7 focus preserved across all controls & fallbacks
 * - Preserved prior verified cache key on "Add another email" (even on duplicate or failure) + direct DOM PII scrub on destroy()
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.MSCFresherWaitlistController = api;
    if (typeof window !== 'undefined' && window === root && root.document) {
      const de = root.document.documentElement;
      // Claim ownership synchronously BEFORE deferred program-enrolled.js runs in interactive state
      de.dataset.enrolledOwner = 'controller';
      const boot = () => {
        try {
          api.init(root.document);
        } catch (err) {
          delete de.dataset.enrolledOwner;
          delete de.dataset.waitlistInit;
          delete de.dataset.emailReady;
          de.classList.remove('wl-pending');
          de.classList.add('wl-failed');
          console.error('Waitlist controller init failed:', err);
        }
      };
      if (root.document.readyState === 'loading') {
        root.document.addEventListener('DOMContentLoaded', boot);
      } else {
        boot();
      }
    }
  }
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  const FIREBASE_CONFIG = {
    apiKey: 'AIzaSyBTIXRJbaZy_3ulG0C8zSI_irZI7Ht2Y-8',
    authDomain: 'msc-notif.firebaseapp.com',
    projectId: 'msc-notif',
    storageBucket: 'msc-notif.appspot.com',
    messagingSenderId: '228639798414',
    appId: '1:228639798414:web:b8b3c96b15da5b770a45df',
    measurementId: 'G-X4M23TB936'
  };
  const VAPID_KEY = 'BGlNz4fQGzftJPr2U860MsoIo0dgNcqb2y2jAEbwJzjmj8CbDwJy_kD4eRAcruV6kNRs6Kz-mh9rdC37tVgeI5I';
  const MANAGE_TOPIC_URL = 'https://us-central1-msc-notif.cloudfunctions.net/manageTopicSubscription';
  const FB_APP_URL = 'https://www.gstatic.com/firebasejs/9.15.0/firebase-app-compat.js';
  const FB_MSG_URL = 'https://www.gstatic.com/firebasejs/9.15.0/firebase-messaging-compat.js';
  const ENROLLED_SCRIPT_URL = '/scripts/program-enrolled.js?v=20261221-owner5';
  const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const AUTH_TIMEOUT_MS = 4000;
  const ENROLLED_API_TIMEOUT_MS = 4000;
  const ENROLL_HARD_TIMEOUT_MS = 15000;
  const LOOKUP_TIMEOUT_MS = 5000;
  const FETCH_TIMEOUT_MS = 10000;
  const SCRIPT_TIMEOUT_MS = 10000;
  const PUSH_VERIFY_TIMEOUT_MS = 4000;

  const FOCUSABLE_SEL = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function hashToken(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  }

  function validateEmail(input, raw) {
    const email = String(raw || '').trim().toLowerCase();
    if (!email || email.length > 254) return null;
    const at = email.indexOf('@');
    if (at <= 0 || at !== email.lastIndexOf('@')) return null;
    const local = email.slice(0, at);
    const domain = email.slice(at + 1);
    if (local.length > 64 || domain.length < 3 || domain.length > 253) return null;
    if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
    if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..') || !domain.includes('.')) return null;
    if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(local)) return null;
    const labels = domain.split('.');
    if (labels.length < 2) return null;
    const tld = labels[labels.length - 1];
    if (!/^[a-z]{2,63}$/i.test(tld)) return null;
    for (const label of labels) {
      if (!label || label.length > 63 || label.startsWith('-') || label.endsWith('-') || !/^[a-z0-9-]+$/i.test(label)) {
        return null;
      }
    }
    if (input && typeof input.checkValidity === 'function') {
      const prev = input.value;
      input.value = email;
      const valid = input.checkValidity();
      input.value = prev;
      if (!valid) return null;
    }
    return email;
  }

  function createScriptLoader(doc, setTimer, clearTimer) {
    const inFlight = new Map();
    function loadScript(src, { forceReload = false } = {}) {
      if (!forceReload && inFlight.has(src)) return inFlight.get(src).promise;
      if (forceReload && inFlight.has(src)) {
        const prevEntry = inFlight.get(src);
        inFlight.delete(src);
        prevEntry.abort?.('Script force-reloaded: ' + src);
      }
      let existing = doc.querySelector(`script[src="${src}"]`);
      if (existing && (forceReload || existing.dataset.failed === '1')) {
        if (existing.parentNode) existing.remove();
        existing = null;
      }
      if (existing && existing.dataset.loaded === '1') return Promise.resolve();

      const entry = { promise: null, abort: null };
      const p = new Promise((resolve, reject) => {
        const s = existing || doc.createElement('script');
        let done = false;

        const cleanup = () => {
          clearTimer(timer);
          if (inFlight.get(src) === entry) inFlight.delete(src);
        };

        const fail = (msg) => {
          if (done) return;
          done = true;
          s.dataset.failed = '1';
          cleanup();
          if (s.parentNode) s.remove();
          reject(new Error(msg));
        };

        const timer = setTimer(() => {
          fail('Script timed out: ' + src);
        }, SCRIPT_TIMEOUT_MS);

        entry.abort = (reason) => {
          fail(reason || ('Script load aborted: ' + src));
        };

        s.addEventListener('load', () => {
          if (done) return;
          done = true;
          s.dataset.loaded = '1';
          cleanup();
          resolve();
        }, { once: true });

        s.addEventListener('error', () => {
          fail('Failed to load ' + src);
        }, { once: true });

        if (!existing) {
          s.src = src;
          s.async = true;
          doc.head.appendChild(s);
        }
      });

      entry.promise = p;
      inFlight.set(src, entry);
      return p;
    }

    loadScript.clearInFlight = () => {
      const entries = [...inFlight.values()];
      inFlight.clear();
      for (const entry of entries) {
        entry.abort?.('Script load suspended');
      }
    };

    return loadScript;
  }

  function createDrawer(doc) {
    const menuButton = doc.getElementById('menuButton');
    const expandedMenu = doc.getElementById('expandedMenu');
    const menuCloseBtn = doc.getElementById('menuCloseBtn');
    const menuBackdrop = doc.getElementById('menuBackdrop');
    const dropdownBtn = doc.getElementById('freeResourcesDropdownBtn');
    const dropdownContent = doc.getElementById('freeResourcesDropdownContent');
    const backgroundRegions = [
      doc.getElementById('siteHeader'),
      doc.getElementById('mainContent'),
      doc.getElementById('siteFooter'),
      doc.getElementById('cta-footer')
    ].filter(Boolean);

    let lastFocused = null;
    let isOpen = false;

    const getFocusable = () => (expandedMenu ? [...expandedMenu.querySelectorAll(FOCUSABLE_SEL)] : []);

    const setBackgroundInert = (on) => {
      backgroundRegions.forEach((el) => {
        if (on) {
          el.setAttribute('inert', '');
          el.setAttribute('aria-hidden', 'true');
        } else {
          el.removeAttribute('inert');
          el.removeAttribute('aria-hidden');
        }
      });
    };

    const openMenu = () => {
      if (!expandedMenu || isOpen) return;
      isOpen = true;
      lastFocused = doc.activeElement;
      expandedMenu.removeAttribute('inert');
      expandedMenu.classList.add('active');
      menuBackdrop?.classList.add('active');
      menuButton?.setAttribute('aria-expanded', 'true');
      doc.body.style.overflow = 'hidden';
      setBackgroundInert(true);
      (menuCloseBtn || getFocusable()[0])?.focus();
    };

    const closeMenu = (restoreFocus = true) => {
      if (!expandedMenu) return;
      const wasOpen = isOpen;
      isOpen = false;
      expandedMenu.classList.remove('active');
      expandedMenu.setAttribute('inert', '');
      menuBackdrop?.classList.remove('active');
      menuButton?.setAttribute('aria-expanded', 'false');
      doc.body.style.overflow = '';
      setBackgroundInert(false);
      if (wasOpen && restoreFocus) (lastFocused || menuButton)?.focus();
    };

    const onMenuBtn = () => (isOpen ? closeMenu(true) : openMenu());
    const onCloseBtn = () => closeMenu(true);
    const onBackdrop = () => closeMenu(true);
    const onDropdownBtn = (e) => {
      e.stopPropagation();
      if (!dropdownContent) return;
      const open = dropdownContent.hidden;
      dropdownContent.hidden = !open;
      dropdownBtn?.setAttribute('aria-expanded', String(open));
    };
    const onKeyDown = (e) => {
      if (!isOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu(true);
        return;
      }
      if (e.key === 'Tab') {
        const nodes = getFocusable();
        if (!nodes.length) return;
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (e.shiftKey && doc.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && doc.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    const cleanups = [];
    const on = (el, type, fn) => {
      if (!el) return;
      el.addEventListener(type, fn);
      cleanups.push(() => el.removeEventListener(type, fn));
    };
    const cleanupDrawer = () => {
      closeMenu(false);
      while (cleanups.length) {
        try { cleanups.pop()(); } catch (_) { /* ignore */ }
      }
    };
    try {
      on(menuButton, 'click', onMenuBtn);
      on(menuCloseBtn, 'click', onCloseBtn);
      on(menuBackdrop, 'click', onBackdrop);
      on(dropdownBtn, 'click', onDropdownBtn);
      on(doc, 'keydown', onKeyDown);
    } catch (err) {
      cleanupDrawer();
      throw err;
    }

    return {
      openMenu,
      closeMenu,
      destroy: cleanupDrawer
    };
  }

  function applyEnrolledFaqCleanup(doc) {
    const nextBatchFaq = doc.getElementById('faqItemNextBatch');
    if (nextBatchFaq) {
      const wasActive = nextBatchFaq.classList.contains('is-active');
      nextBatchFaq.hidden = true;
      nextBatchFaq.classList.remove('is-active');
      nextBatchFaq.querySelector('.pk-btn')?.setAttribute('aria-expanded', 'false');
      if (wasActive) {
        const firstVisible = [...doc.querySelectorAll('#faq .pk-item')].find((el) => !el.hidden);
        if (firstVisible) {
          firstVisible.classList.add('is-active');
          firstVisible.querySelector('.pk-btn')?.setAttribute('aria-expanded', 'true');
        }
      }
    }
    const visibleFaqs = [...doc.querySelectorAll('#faq .pk-item')].filter((el) => !el.hidden);
    const totalStr = String(visibleFaqs.length).padStart(2, '0');
    visibleFaqs.forEach((item, idx) => {
      const numStr = String(idx + 1).padStart(2, '0');
      const numEl = item.querySelector('.pk-num');
      const eyeEl = item.querySelector('.day-eyebrow');
      if (numEl) numEl.textContent = numStr;
      if (eyeEl) eyeEl.textContent = `Question ${numStr} of ${totalStr}`;
    });
    const faqRoot = doc.querySelector('#faq .pk');
    if (faqRoot && visibleFaqs.length) faqRoot.style.setProperty('--n', String(visibleFaqs.length));
  }

  function init(doc, deps = {}) {
    const win = deps.win || doc.defaultView || root;
    if (!doc || !doc.body) return null;
    if (doc.documentElement.dataset.waitlistInit === '1') return null;

    const setTimer = deps.setTimeout || ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = deps.clearTimeout || ((id) => clearTimeout(id));
    const managedTimers = new Set();

    function trackTimeout(fn, ms) {
      let id;
      id = setTimer(() => {
        managedTimers.delete(id);
        fn();
      }, ms);
      managedTimers.add(id);
      return id;
    }

    function cancelTimeout(id) {
      if (id == null) return;
      managedTimers.delete(id);
      clearTimer(id);
    }

    function clearAllManagedTimers() {
      for (const id of [...managedTimers]) {
        clearTimer(id);
      }
      managedTimers.clear();
    }

    function withTimeout(promise, ms, label) {
      let timer;
      const timeout = new Promise((_, reject) => {
        timer = trackTimeout(() => {
          const err = new Error(label + ' timed out');
          err.isTimeout = true;
          reject(err);
        }, ms);
      });
      return Promise.race([promise, timeout]).finally(() => cancelTimeout(timer));
    }

    const topic = doc.body.getAttribute('data-notify-topic') || 'fresher-program-notify';
    const programKey = doc.body.getAttribute('data-program') || 'fresher';
    const dbTopic = 'ca-fresher';
    const emailCachePrefix = `msc_waitlist_v4_${topic}_`;
    const pushCacheKey = `msc_waitlist_push_v4_${topic}`;
    const authTimeoutMs = typeof deps.authTimeoutMs === 'number' ? deps.authTimeoutMs : AUTH_TIMEOUT_MS;
    const enrolledApiTimeoutMs = typeof deps.enrolledApiTimeoutMs === 'number' ? deps.enrolledApiTimeoutMs : ENROLLED_API_TIMEOUT_MS;
    const enrollHardTimeoutMs = typeof deps.enrollHardTimeoutMs === 'number' ? deps.enrollHardTimeoutMs : ENROLL_HARD_TIMEOUT_MS;

    let storage = null;
    try {
      storage = deps.storage !== undefined ? deps.storage : win.localStorage;
    } catch (_) {
      storage = null;
    }

    const fetchImpl = deps.fetch || (typeof win.fetch === 'function' ? win.fetch.bind(win) : null);
    const reloadPage = deps.reload || (() => { if (typeof win.location?.reload === 'function') win.location.reload(); });
    const loadScript = deps.loadScript || createScriptLoader(doc, trackTimeout, cancelTimeout);

    const statusEl = doc.getElementById('notifyStatus');
    const emailErrEl = doc.getElementById('waitlistEmailError');
    const toastEl = doc.getElementById('notifyStatusToast');
    const fallbackNote = doc.getElementById('waitlistFallbackNote');
    const heroFallbackLink = doc.getElementById('heroFallbackWaitlistLink');
    const footerFallbackLink = doc.getElementById('footerFallbackWaitlistLink');
    const emailForm = doc.getElementById('waitlistEmailForm');
    const emailFieldset = doc.getElementById('waitlistFieldset');
    const emailInput = doc.getElementById('waitlistEmailInput');
    const emailSubmitBtn = doc.getElementById('notifyMeBtn');
    const retrySessionBtn = doc.getElementById('retrySessionCheckBtn');
    const pushBtn = doc.getElementById('enableBrowserAlertsBtn');
    const changeEmailBtn = doc.getElementById('changeWaitlistEmailBtn');

    // Declare teardown resources upfront so transactional rollback can clean up ANY partial initialization
    let drawer = null;
    let allTriggers = [];
    const triggerHandlers = [];
    let authSub = null;
    let enrollObs = null;
    let toastTimer = null;
    let toastKind = 'none'; // 'none' | 'user' | 'recovery'
    const fallbackNoteOrigHtml = fallbackNote ? fallbackNote.innerHTML : '';
    let fallbackNoteMode = 'join'; // 'join' | 'help'
    let prevOnReadyHook;
    let onEnrolledHook = null;
    let onEnrolledEvent = null;
    let enrolledScriptTag = null;
    let onEnrolledScriptError = null;
    let onInputChange = null;
    let onPushBtn = null;
    let onChangeEmail = null;
    let onRetrySession = null;
    let onPageHide = null;
    let onPageShow = null;

    // Lifecycle & operation state
    let destroyed = false;
    let suspended = false;
    let restoreLock = false;
    let restoreFailed = false;
    let recoveryReason = 'none'; // 'none' | 'auth' | 'enrollment'
    let enrollmentChecking = false;
    let authRevision = 0;
    let bootRevision = 0;
    let bootSessionResolved = false;
    let scopeGen = 0;
    let emailOpGen = 0;
    let pushOpGen = 0;
    let opCounter = 0;
    let activeEmailOpId = 0;
    let activePushOpId = 0;
    let activeScope = 'anon';
    let sessionEmail = null;
    let pendingAuthScope = null;
    let pendingAuthEmail = null;
    let confirmedEmail = null;
    let confirmedWaitlistKey = null;
    let editingAnotherEmail = false;
    let emailDirty = false;
    let userActedEmail = false;
    let pushState = 'unknown'; // 'unknown' | 'confirmed' | 'absent'
    let enrolledScriptFailed = false;
    let pendingEnrollmentEvaluation = null;
    let cancelActiveEnrollment = null;
    let rollbackFocusEl = null;
    const enrolledApiWaiters = new Set();

    // Separate status channels so email & push outcomes never overwrite or contradict each other
    let emailStatus = { msg: '', state: 'info', userInitiated: false, kind: 'none' }; // kind: 'none' | 'user' | 'recovery' | 'restored'
    let pushStatus = { kind: 'none', userInitiated: false }; // 'none' | 'pending' | 'confirmed' | 'denied' | 'dismissed' | 'failed'

    // Separate AbortController buckets for targeted per-channel cancellation
    const emailControllers = new Set();
    const enrollControllers = new Set();
    const pushControllers = new Set();

    // Revision-bound fail-closed bootstrap decision gate
    let bootDecision = { rev: 0, state: 'pending', promise: Promise.resolve('anon'), resolve: () => {}, settledPromise: true };

    function beginBootDecision(rev) {
      // Settle any outgoing pending decision as 'stale' so waiting operations never hang indefinitely
      if (bootDecision && !bootDecision.settledPromise) {
        bootDecision.state = 'stale';
        bootDecision.settledPromise = true;
        bootDecision.resolve('stale');
      }
      let resFn;
      const promise = new Promise((resolve) => { resFn = resolve; });
      bootDecision = { rev, state: 'pending', promise, resolve: resFn, settledPromise: false };
      return bootDecision;
    }

    function settleBootDecision(rev, nextState) {
      if (bootDecision.rev !== rev) return false;
      // Allow definitive recovery from 'unknown' -> 'anon' | 'not-enrolled' | 'enrolled' for the same revision
      if (bootDecision.state !== 'pending' && bootDecision.state !== 'unknown') return false;
      bootDecision.state = nextState;
      if (!bootDecision.settledPromise) {
        bootDecision.settledPromise = true;
        bootDecision.resolve(nextState);
      }
      return true;
    }

    const isEnrolled = () => doc.documentElement.classList.contains('msc-enrolled');
    const prefersReducedMotion = () => Boolean(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const getClient = () => ('supabaseClient' in deps ? deps.supabaseClient : (win.supabaseClient || (typeof win.getSupabaseClient === 'function' ? win.getSupabaseClient() : null)));
    const getWaitlistHelper = () => ('waitlistHelper' in deps ? deps.waitlistHelper : (win.MSCWaitlist || null));
    const hasAuthSessionApi = (client) => Boolean(client && client.auth && typeof client.auth.getSession === 'function');
    const hasEnrolledApi = () => Boolean(win.MSCProgramEnrolled && typeof win.MSCProgramEnrolled.isEnrolled === 'function');
    const isEmailBusy = () => activeEmailOpId !== 0;
    const isPushBusy = () => activePushOpId !== 0;
    const emailDepsAvailable = Boolean(hasAuthSessionApi(getClient()) && getWaitlistHelper());

    function isValidSessionObject(sess) {
      return Boolean(sess && typeof sess === 'object' && sess.user && typeof sess.user.id === 'string' && sess.user.id.length > 0);
    }

    function extractAuthoritativeSession(res) {
      if (!res || typeof res !== 'object' || res.error) return { ok: false };
      if (!res.data || typeof res.data !== 'object' || !('session' in res.data)) return { ok: false };
      const sess = res.data.session;
      if (sess === null) return { ok: true, session: null };
      if (isValidSessionObject(sess)) {
        return { ok: true, session: sess };
      }
      return { ok: false };
    }

    function cancelActiveEnrollmentCheck() {
      if (typeof cancelActiveEnrollment === 'function') {
        const fn = cancelActiveEnrollment;
        cancelActiveEnrollment = null;
        fn();
      }
    }

    function createAbortController(bucket) {
      const AC = win.AbortController || (typeof AbortController !== 'undefined' ? AbortController : null);
      if (!AC) return null;
      const c = new AC();
      bucket.add(c);
      return c;
    }

    function releaseAbortController(bucket, controller) {
      if (controller) bucket.delete(controller);
    }

    function abortBucket(bucket) {
      for (const c of bucket) {
        try { c.abort(); } catch (_) { /* ignore */ }
      }
      bucket.clear();
    }

    function cancelPushOperations(clearNonConfirmedStatus = false) {
      pushOpGen++;
      activePushOpId = 0;
      abortBucket(pushControllers);
      if (clearNonConfirmedStatus && pushState !== 'confirmed') {
        setPushStatus('none', false);
      }
    }

    function abortAllFetches() {
      abortBucket(emailControllers);
      abortBucket(enrollControllers);
      abortBucket(pushControllers);
    }

    async function runWithCancellableTimeout(bucket, fn, ms, label) {
      const controller = createAbortController(bucket);
      let timer = null;
      const timeoutP = new Promise((_, reject) => {
        timer = trackTimeout(() => {
          try { controller?.abort(); } catch (_) { /* ignore */ }
          const err = new Error(label + ' timed out');
          err.isTimeout = true;
          reject(err);
        }, ms);
      });
      try {
        return await Promise.race([
          Promise.resolve().then(() => fn(controller?.signal)),
          timeoutP
        ]);
      } finally {
        cancelTimeout(timer);
        releaseAbortController(bucket, controller);
      }
    }

    function readUserEmailCache(scope) {
      if (!scope || scope === 'anon' || !storage) return null;
      try {
        const raw = storage.getItem(emailCachePrefix + scope);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        if (!parsed.savedAt || Date.now() - parsed.savedAt > CACHE_TTL_MS) {
          storage.removeItem(emailCachePrefix + scope);
          return null;
        }
        return parsed;
      } catch (_) {
        return null;
      }
    }

    function writeUserEmailCache(scope, payload) {
      if (!scope || scope === 'anon' || !storage) return;
      try {
        storage.setItem(emailCachePrefix + scope, JSON.stringify({ ...payload, savedAt: Date.now() }));
      } catch (_) { /* ignore */ }
    }

    function clearUserEmailCache(scope) {
      if (!scope || scope === 'anon' || !storage) return;
      try {
        storage.removeItem(emailCachePrefix + scope);
      } catch (_) { /* ignore */ }
    }

    function readPushCache() {
      if (!storage) return null;
      try {
        const raw = storage.getItem(pushCacheKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        if (!parsed.savedAt || Date.now() - parsed.savedAt > CACHE_TTL_MS) {
          storage.removeItem(pushCacheKey);
          return null;
        }
        return parsed;
      } catch (_) {
        return null;
      }
    }

    function writePushCache(payload) {
      if (!storage) return;
      try {
        storage.setItem(pushCacheKey, JSON.stringify({ ...payload, savedAt: Date.now() }));
      } catch (_) { /* ignore */ }
    }

    function clearPushCache() {
      if (!storage) return;
      try {
        storage.removeItem(pushCacheKey);
      } catch (_) { /* ignore */ }
    }

    function paintAuthUI(session) {
      if (destroyed) return;
      const authContainer = doc.querySelector('.auth-buttons-container');
      const lmsLink = doc.getElementById('lms-nav-link');
      if (session) {
        if (lmsLink) lmsLink.style.display = 'flex';
        if (authContainer) {
          authContainer.innerHTML = `<a href="/profile.html" class="auth-icon-btn" title="Your profile" aria-label="Your profile"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></a>`;
        }
      } else {
        if (lmsLink) lmsLink.style.display = 'none';
        if (authContainer) {
          authContainer.innerHTML = `<a href="/login.html" class="auth-icon-btn" title="Log in" aria-label="Log in"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" x2="3" y1="12" y2="12"/></svg></a>`;
        }
      }
    }

    function buildEmailConfirmedMessage(alreadySaved = false) {
      if (!confirmedEmail) return '';
      const isSignedInOwnEmail = Boolean(sessionEmail && confirmedEmail === sessionEmail);
      if (alreadySaved && isSignedInOwnEmail) {
        return `This email (${confirmedEmail}) is already on the waitlist. We’ll email you when registration opens.`;
      }
      return `Saved. We’ll email ${confirmedEmail} when registration opens.`;
    }

    function derivePushStatusMessage(kind) {
      if (kind === 'none') return '';
      if (kind === 'pending') return 'Requesting browser alert permission…';
      if (kind === 'confirmed') {
        return confirmedEmail
          ? 'Browser alerts are also on.'
          : 'Browser alerts enabled. Leave your email too if you’d like an email reminder.';
      }
      if (kind === 'denied') {
        if (!emailDepsAvailable) {
          return confirmedEmail
            ? 'Browser alerts are blocked in your settings. Your email is still saved. Use the email link below if you need help.'
            : 'Browser alerts are blocked in your settings. Use the email link below to join the waitlist.';
        }
        if (confirmedEmail) return 'Browser alerts are blocked in your settings. Your email is still saved.';
        return 'Browser alerts are blocked in your settings. Enter your email to join the waitlist instead.';
      }
      if (kind === 'dismissed') {
        if (!emailDepsAvailable) {
          return confirmedEmail
            ? 'Browser alerts weren’t turned on. Your email is still saved. Use the email link below if you need help.'
            : 'Browser alerts weren’t turned on. Use the email link below to join the waitlist.';
        }
        if (confirmedEmail) return 'Browser alerts weren’t turned on. Your email is still saved.';
        return 'Browser alerts weren’t turned on. Enter your email to join the waitlist instead.';
      }
      if (!emailDepsAvailable) {
        return confirmedEmail
          ? 'Browser alerts could not start here. Your email is still saved. Use the email link below if you need help.'
          : 'Browser alerts could not start here. Use the email link below to join the waitlist.';
      }
      if (confirmedEmail) return 'Browser alerts could not start here. Your email is still saved.';
      return 'Browser alerts could not start here. Enter your email to join the waitlist instead.';
    }

    function renderStatus() {
      if (destroyed || !statusEl || isEnrolled()) return;
      const parts = [];
      if (emailStatus.msg) parts.push(emailStatus.msg);
      const effectivePushMsg = derivePushStatusMessage(pushStatus.kind);
      if (effectivePushMsg && effectivePushMsg !== emailStatus.msg) parts.push(effectivePushMsg);
      statusEl.textContent = parts.join(' ');
      if (emailStatus.state === 'error') {
        statusEl.dataset.state = 'error';
      } else if (emailStatus.state === 'success' || pushStatus.kind === 'confirmed') {
        statusEl.dataset.state = 'success';
      } else {
        statusEl.dataset.state = 'info';
      }
    }

    function setEmailStatus(msg, state = 'info', userInitiated = false, kind = 'user') {
      emailStatus = { msg, state, userInitiated, kind: msg ? kind : 'none' };
      renderStatus();
    }

    function setPushStatus(kind, userInitiated = false) {
      pushStatus = { kind, userInitiated };
      renderStatus();
    }

    function clearAllStatuses() {
      emailStatus = { msg: '', state: 'info', userInitiated: false, kind: 'none' };
      pushStatus = { kind: 'none', userInitiated: false };
      renderStatus();
    }

    function setEmailValidationError(msg) {
      if (destroyed || isEnrolled()) return;
      if (emailInput) emailInput.setAttribute('aria-invalid', 'true');
      if (emailErrEl) {
        emailErrEl.textContent = msg;
        emailErrEl.hidden = false;
      } else {
        setEmailStatus(msg, 'error', true);
      }
    }

    function clearEmailValidationError() {
      if (emailInput) emailInput.removeAttribute('aria-invalid');
      if (emailErrEl) {
        emailErrEl.textContent = '';
        emailErrEl.hidden = true;
      }
    }

    function clearToast() {
      cancelTimeout(toastTimer);
      toastTimer = null;
      toastKind = 'none';
      if (toastEl) {
        toastEl.className = 'notify-status';
        toastEl.textContent = '';
      }
    }

    function showToast(msg, type = 'info', kind = 'user') {
      if (destroyed || suspended || isEnrolled() || !toastEl) return;
      toastKind = kind;
      toastEl.textContent = msg;
      toastEl.className = `notify-status notify-status--${type} show`;
      cancelTimeout(toastTimer);
      toastTimer = trackTimeout(() => {
        clearToast();
      }, 4500);
    }

    function hasActiveDraftDifferentFromConfirmed() {
      if (!emailDirty || !emailInput) return false;
      const draft = String(emailInput.value || '').trim().toLowerCase();
      return draft !== (confirmedEmail || '');
    }

    function recoverFocusToVisibleControl() {
      if (destroyed || isEnrolled()) return;
      if (emailForm && !emailForm.hidden && emailInput && !emailInput.disabled) {
        emailInput.focus({ preventScroll: true });
      } else if (changeEmailBtn && !changeEmailBtn.hidden && !changeEmailBtn.disabled) {
        changeEmailBtn.focus({ preventScroll: true });
      } else if (retrySessionBtn && !retrySessionBtn.hidden && !retrySessionBtn.disabled) {
        retrySessionBtn.focus({ preventScroll: true });
      } else if (fallbackNote && !fallbackNote.hidden) {
        const mailtoLink = fallbackNote.querySelector('a[href^="mailto:"]');
        (mailtoLink || statusEl)?.focus({ preventScroll: true });
      } else if (pushBtn && !pushBtn.hidden && !pushBtn.disabled) {
        pushBtn.focus({ preventScroll: true });
      } else if (statusEl) {
        statusEl.focus({ preventScroll: true });
      }
    }

    function syncFallbackNoteCopy() {
      if (destroyed || !fallbackNote || isEnrolled()) return;
      const wantMode = confirmedEmail ? 'help' : 'join';
      if (fallbackNoteMode === wantMode) return;
      fallbackNoteMode = wantMode;
      const link = fallbackNote.querySelector('a[href^="mailto:"]');
      if (!link) return;
      const hadLinkFocus = doc.activeElement === link;
      // Preserve the exact <a> element instance so active keyboard focus is never dropped
      while (fallbackNote.firstChild && fallbackNote.firstChild !== link) {
        fallbackNote.removeChild(fallbackNote.firstChild);
      }
      while (link.nextSibling) {
        fallbackNote.removeChild(link.nextSibling);
      }
      if (wantMode === 'help') {
        fallbackNote.insertBefore(doc.createTextNode('Need help with your waitlist entry? Email '), link);
        fallbackNote.appendChild(doc.createTextNode('.'));
      } else {
        fallbackNote.insertBefore(doc.createTextNode('Want to join the waitlist? Email '), link);
        fallbackNote.appendChild(doc.createTextNode(' and we’ll add you.'));
      }
      if (hadLinkFocus && doc.activeElement !== link) {
        link.focus({ preventScroll: true });
      }
    }

    function setFallbackNoteVisible(show) {
      if (!fallbackNote) return;
      syncFallbackNoteCopy();
      const wasVisible = !fallbackNote.hidden;
      const hadFocus = Boolean(doc.activeElement && fallbackNote.contains(doc.activeElement));
      fallbackNote.hidden = !show;
      if (wasVisible && !show && hadFocus) {
        recoverFocusToVisibleControl();
      }
    }

    function paintWaitlistState() {
      if (destroyed || isEnrolled()) return;
      syncFallbackNoteCopy();
      const focusedEl = doc.activeElement;
      const wasFormVisible = Boolean(emailForm && !emailForm.hidden);
      const hadFormFocus = Boolean(focusedEl && emailForm?.contains(focusedEl));
      const wasPushVisible = Boolean(pushBtn && !pushBtn.hidden);
      const hadPushFocus = Boolean(focusedEl && focusedEl === pushBtn);
      const wasChangeVisible = Boolean(changeEmailBtn && !changeEmailBtn.hidden);
      const hadChangeFocus = Boolean(focusedEl && focusedEl === changeEmailBtn);
      const wasRetryVisible = Boolean(retrySessionBtn && !retrySessionBtn.hidden);
      const hadRetryFocus = Boolean(focusedEl && focusedEl === retrySessionBtn);

      const emailSaved = Boolean(confirmedEmail);
      const pushSaved = pushState === 'confirmed';
      const emailLocked = !emailDepsAvailable || isEmailBusy() || enrollmentChecking || restoreLock;
      const pushLocked = isPushBusy() || enrollmentChecking || restoreLock;
      const keepFormForDraft = editingAnotherEmail || hasActiveDraftDifferentFromConfirmed();

      allTriggers.forEach((btn) => {
        if (btn === emailSubmitBtn) {
          btn.disabled = !emailDepsAvailable;
          if (emailLocked) btn.setAttribute('aria-disabled', 'true');
          else btn.removeAttribute('aria-disabled');
          btn.classList.toggle('is-confirmed', emailSaved && !keepFormForDraft);
          if (!isEmailBusy()) btn.innerHTML = btn.dataset.origHtml;
          return;
        }
        const isCompact = btn.id === 'headerNotifyBtn' || btn.id === 'notifyMeFooterBtn';
        btn.classList.toggle('is-confirmed', emailSaved && !editingAnotherEmail);
        btn.disabled = !emailDepsAvailable || (emailLocked && !restoreFailed && btn !== focusedEl);
        if (emailLocked || (emailSaved && !editingAnotherEmail)) btn.setAttribute('aria-disabled', 'true');
        else btn.removeAttribute('aria-disabled');
        if (emailSaved && !editingAnotherEmail) {
          btn.innerHTML = isCompact
            ? '<span class="notify-footer-text">On waitlist ✓</span>'
            : '<span>You’re on the waitlist ✓</span>';
        } else if (!isEmailBusy()) {
          btn.innerHTML = btn.dataset.origHtml;
        }
      });

      if (emailInput) {
        emailInput.readOnly = emailLocked;
      }

      const hideFormNow = !emailDepsAvailable || (emailSaved && !keepFormForDraft);
      if (emailForm) emailForm.hidden = hideFormNow;

      const hideChangeNow = !emailDepsAvailable || !emailSaved || keepFormForDraft;
      if (changeEmailBtn) {
        changeEmailBtn.hidden = hideChangeNow;
        changeEmailBtn.disabled = emailLocked;
      }

      const hideRetryNow = !restoreFailed;
      if (retrySessionBtn) {
        retrySessionBtn.hidden = hideRetryNow;
        retrySessionBtn.disabled = false;
      }

      const supportsPush = typeof win.Notification !== 'undefined' && Boolean(win.navigator && 'serviceWorker' in win.navigator);
      const hidePushNow = !supportsPush || pushSaved;
      if (pushBtn) {
        pushBtn.hidden = hidePushNow;
        pushBtn.disabled = false;
        if (pushLocked) pushBtn.setAttribute('aria-disabled', 'true');
        else pushBtn.removeAttribute('aria-disabled');
        if (!isPushBusy()) {
          pushBtn.textContent = emailSaved ? 'Also enable browser alerts' : 'Or get a browser alert instead';
        }
      }

      // Unconditional WCAG 2.4.3/2.4.7 focus recovery whenever ANY actively focused control hides
      if (
        (wasFormVisible && hideFormNow && hadFormFocus) ||
        (wasPushVisible && hidePushNow && hadPushFocus) ||
        (wasChangeVisible && hideChangeNow && hadChangeFocus) ||
        (wasRetryVisible && hideRetryNow && hadRetryFocus)
      ) {
        recoverFocusToVisibleControl();
      }
    }

    function setTriggerBusyLabel(btn, label) {
      if (!btn) return;
      const isCompact = btn.id === 'headerNotifyBtn' || btn.id === 'notifyMeFooterBtn';
      btn.innerHTML = isCompact ? `<span class="notify-footer-text">${label}</span>` : `<span>${label}</span>`;
    }

    function beginEmailOp(activeBtn, label = 'Saving…') {
      const id = ++opCounter;
      activeEmailOpId = id;
      allTriggers.forEach((btn) => {
        if (btn === activeBtn) {
          btn.disabled = false;
          btn.setAttribute('aria-disabled', 'true');
          setTriggerBusyLabel(btn, label);
        } else {
          btn.disabled = true;
          btn.setAttribute('aria-disabled', 'true');
        }
      });
      if (emailInput) emailInput.readOnly = true;
      if (changeEmailBtn) changeEmailBtn.disabled = true;
      return id;
    }

    function releaseEmailOp(id) {
      if (destroyed) return;
      if (activeEmailOpId !== id) return;
      activeEmailOpId = 0;
      paintWaitlistState();
    }

    function beginPushOp() {
      const id = ++opCounter;
      activePushOpId = id;
      if (pushBtn) {
        pushBtn.disabled = false;
        pushBtn.setAttribute('aria-disabled', 'true');
        pushBtn.textContent = 'Enabling browser alerts…';
      }
      return id;
    }

    function releasePushOp(id) {
      if (destroyed) return;
      if (activePushOpId !== id) return;
      activePushOpId = 0;
      paintWaitlistState();
    }

    // Focus-only helper: NEVER mutates emailStatus or pushStatus
    function focusEmailTarget() {
      if (destroyed || isEnrolled()) return;
      const scrollOpts = { behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' };
      if (!emailDepsAvailable) {
        const mailtoLink = fallbackNote?.querySelector('a[href^="mailto:"]');
        if (mailtoLink) {
          mailtoLink.scrollIntoView(scrollOpts);
          mailtoLink.focus({ preventScroll: true });
        } else if (statusEl) {
          statusEl.focus({ preventScroll: true });
        }
        return;
      }
      if (emailForm) emailForm.hidden = false;
      if (changeEmailBtn) changeEmailBtn.hidden = true;
      if (emailInput) {
        emailInput.scrollIntoView(scrollOpts);
        emailInput.focus({ preventScroll: true });
      }
    }

    function focusRecoveryControl() {
      if (destroyed || isEnrolled()) return;
      const scrollOpts = { behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' };
      const target = (retrySessionBtn && !retrySessionBtn.hidden && !retrySessionBtn.disabled)
        ? retrySessionBtn
        : (fallbackNote && !fallbackNote.hidden ? fallbackNote.querySelector('a[href^="mailto:"]') : null) || statusEl;
      if (target) {
        target.scrollIntoView?.(scrollOpts);
        target.focus?.({ preventScroll: true });
      }
    }

    function focusEmailForm(note, state = 'info', userInitiated = false) {
      if (destroyed || isEnrolled()) return;
      if (note) setEmailStatus(note, state, userInitiated);
      focusEmailTarget();
    }

    function enterRecovery(reason, state, lockControls) {
      recoveryReason = reason;
      restoreFailed = true;
      if (lockControls) restoreLock = true;
      setFallbackNoteVisible(true);
      paintWaitlistState();
      const msg = reason === 'enrollment'
        ? 'We couldn’t confirm your enrolment yet. Select “Try checking sign-in again”, or email padam@mystudentclub.com.'
        : 'We couldn’t confirm your sign-in. Select “Try checking sign-in again”, refresh the page, or email padam@mystudentclub.com to join.';
      setEmailStatus(msg, state, false, 'recovery');
    }

    function buildBlockedWriteMessage() {
      return recoveryReason === 'enrollment'
        ? 'We couldn’t confirm your enrolment yet. Select “Try checking sign-in again”, or email padam@mystudentclub.com.'
        : 'We couldn’t confirm your sign-in yet. Select “Try checking sign-in again”, or email padam@mystudentclub.com.';
    }

    function applyEnrollmentSuccess(userId, email) {
      cancelActiveEnrollmentCheck();
      activeScope = userId;
      sessionEmail = email || sessionEmail;
      pendingAuthScope = null;
      pendingAuthEmail = null;
      enrollmentChecking = false;
      restoreLock = false;
      restoreFailed = false;
      recoveryReason = 'none';
      editingAnotherEmail = false;
      pendingEnrollmentEvaluation = null;
      abortBucket(emailControllers);
      cancelPushOperations(false);
      clearToast();
      win.MSCProgramEnrolled?.showEnrolled?.(doc, programKey);
    }

    async function applyNonEnrolledResolution(rev, session, isInitialBoot) {
      if (destroyed || suspended || rev !== authRevision || isEnrolled()) return;
      const nextId = session?.user?.id || 'anon';
      const nextMail = session?.user?.email ? String(session.user.email).trim().toLowerCase() : null;
      activeScope = nextId;
      sessionEmail = nextMail;
      pendingAuthScope = null;
      pendingAuthEmail = null;
      enrollmentChecking = false;
      restoreLock = false;
      restoreFailed = false;
      recoveryReason = 'none';
      if (emailDepsAvailable) setFallbackNoteVisible(false);
      if (emailStatus.kind === 'recovery') {
        setEmailStatus('', 'info', false, 'none');
      }
      if (toastKind === 'recovery') {
        clearToast();
      }
      // Commit identity & unlock controls BEFORE releasing the write gate so waiting CTAs see real sessionEmail!
      settleBootDecision(rev, session?.user?.id ? 'not-enrolled' : 'anon');
      paintWaitlistState();
      await hydrateEmailForScope(session, isInitialBoot);
    }

    function onEnrolledApiAvailable(api) {
      const resolvedApi = api || win.MSCProgramEnrolled || null;
      for (const fn of [...enrolledApiWaiters]) {
        enrolledApiWaiters.delete(fn);
        fn(resolvedApi);
      }
      if (!resolvedApi || typeof resolvedApi.isEnrolled !== 'function') return;
      const pending = pendingEnrollmentEvaluation;
      if (!pending || pending.inFlightWait) return;
      pendingEnrollmentEvaluation = null;
      if (destroyed || suspended || pending.rev !== authRevision || isEnrolled() || pending.isInvalidated?.()) {
        pending.cleanup?.();
        return;
      }
      const curUser = pendingAuthScope ?? activeScope;
      if (curUser !== pending.userId) {
        pending.cleanup?.();
        return;
      }
      pending.cleanup?.();
      if (resolvedApi.isEnrolled(pending.rows, programKey)) {
        settleBootDecision(pending.rev, 'enrolled');
        applyEnrollmentSuccess(pending.userId, pending.email);
      } else {
        applyNonEnrolledResolution(pending.rev, pending.session, pending.isInitialBoot);
      }
    }

    function waitForEnrolledApi(myRev, onRegisterCancel) {
      if (hasEnrolledApi()) return Promise.resolve(win.MSCProgramEnrolled);
      if (enrolledScriptFailed || destroyed || suspended || myRev !== authRevision) return Promise.resolve(null);
      return new Promise((resolve) => {
        let done = false;
        const finish = (api) => {
          if (done) return;
          done = true;
          cancelTimeout(timer);
          enrolledApiWaiters.delete(finish);
          resolve(api || (hasEnrolledApi() ? win.MSCProgramEnrolled : null));
        };
        const timer = trackTimeout(() => finish(null), enrolledApiTimeoutMs);
        enrolledApiWaiters.add(finish);
        if (typeof onRegisterCancel === 'function') {
          onRegisterCancel(() => finish(null));
        }
      });
    }

    async function ensureFirebase() {
      if (deps.firebase) return deps.firebase;
      if (typeof win.firebase === 'undefined' || typeof win.firebase.initializeApp !== 'function') {
        await loadScript(FB_APP_URL);
      }
      if (!win.firebase || typeof win.firebase.initializeApp !== 'function') {
        throw new Error('Firebase app unavailable');
      }
      if (typeof win.firebase.messaging !== 'function') {
        await loadScript(FB_MSG_URL);
      }
      if (typeof win.firebase.messaging !== 'function') {
        throw new Error('Firebase messaging unavailable');
      }
      return win.firebase;
    }

    async function subscribeTopicToken(token, isStillValid) {
      if (!fetchImpl || !token) return { ok: false, reason: 'unavailable' };
      if (!isStillValid()) return { ok: false, reason: 'stale' };
      // Keep AbortController & timeout active through BOTH fetch() AND res.json() body read!
      const outcome = await runWithCancellableTimeout(
        pushControllers,
        async (signal) => {
          if (signal?.aborted) return { ok: false, reason: 'stale' };
          const res = await fetchImpl(MANAGE_TOPIC_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token, topic, action: 'subscribe' }),
            signal
          });
          if (signal?.aborted || !isStillValid()) return { ok: false, reason: 'stale' };
          if (!res || !res.ok) return { ok: false, reason: 'http-error' };
          const data = await res.json();
          if (signal?.aborted || !isStillValid()) return { ok: false, reason: 'stale' };
          if (!data || !data.success) return { ok: false, reason: 'server-error' };
          return { ok: true, tokenHash: hashToken(token) };
        },
        FETCH_TIMEOUT_MS,
        'Topic subscribe'
      );
      if (!isStillValid()) return { ok: false, reason: 'stale' };
      return outcome;
    }

    async function subscribeBrowserPush(isStillValid) {
      if (typeof win.Notification === 'undefined' || !win.navigator || !('serviceWorker' in win.navigator)) {
        return { ok: false, reason: 'unsupported' };
      }
      if (win.Notification.permission === 'denied') return { ok: false, reason: 'denied' };
      let perm = win.Notification.permission;
      if (perm !== 'granted') {
        try {
          perm = await win.Notification.requestPermission();
        } catch (_) {
          return {
            ok: false,
            reason: win.Notification.permission === 'denied' ? 'denied' : 'failed'
          };
        }
      }
      if (!isStillValid()) return { ok: false, reason: 'stale' };
      if (perm === 'denied') return { ok: false, reason: 'denied' };
      if (perm !== 'granted') return { ok: false, reason: 'dismissed' };

      const fb = await ensureFirebase();
      if (!isStillValid()) return { ok: false, reason: 'stale' };
      if (!fb.apps.length) fb.initializeApp(FIREBASE_CONFIG);
      const messaging = fb.messaging();
      const swReg = await withTimeout(
        win.navigator.serviceWorker.register('/firebase-messaging-sw.js'),
        FETCH_TIMEOUT_MS,
        'Service worker'
      );
      if (!isStillValid()) return { ok: false, reason: 'stale' };
      const token = await withTimeout(
        messaging.getToken({ vapidKey: VAPID_KEY, serviceWorkerRegistration: swReg }),
        FETCH_TIMEOUT_MS,
        'FCM token'
      );
      if (!isStillValid()) return { ok: false, reason: 'stale' };
      if (!token) return { ok: false, reason: 'no-token' };
      return await subscribeTopicToken(token, isStillValid);
    }

    function isWriteGateValid(entryGate, myScopeGen, myEmailGen) {
      return Boolean(
        entryGate &&
        entryGate === bootDecision &&
        entryGate.rev === authRevision &&
        myScopeGen === scopeGen &&
        myEmailGen === emailOpGen &&
        canExecuteWriteNow()
      );
    }

    async function waitForWritePermission(myScopeGen, myEmailGen, entryGate) {
      const gate = entryGate || bootDecision;
      const gateRev = gate.rev;
      if (gate.state === 'pending') {
        await gate.promise;
      }
      if (destroyed || suspended || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || isEnrolled()) {
        return 'stale';
      }
      if (gate !== bootDecision || bootDecision.rev !== gateRev || gate.rev !== authRevision || gate.state === 'stale') {
        return 'stale';
      }
      if (enrollmentChecking || restoreLock) return 'blocked';
      if (bootDecision.state === 'enrolled' || isEnrolled()) return 'enrolled';
      if (bootDecision.state !== 'anon' && bootDecision.state !== 'not-enrolled') return 'unknown';
      return 'allowed';
    }

    function canExecuteWriteNow() {
      return !destroyed && !suspended && !enrollmentChecking && !restoreLock && !isEnrolled() &&
        (bootDecision.state === 'anon' || bootDecision.state === 'not-enrolled');
    }

    async function handleEmailSubmit(ev) {
      ev?.preventDefault?.();
      if (destroyed || suspended || !emailDepsAvailable || isEmailBusy() || enrollmentChecking || restoreLock || isEnrolled()) return;

      const email = validateEmail(emailInput, emailInput?.value);
      if (!email) {
        setEmailValidationError('Please enter a valid email address.');
        emailInput?.focus({ preventScroll: true });
        return;
      }

      clearEmailValidationError();
      userActedEmail = true;
      // Capture initiating gate, scope & settled-auth state BEFORE any await so sign-out/account-switch can never leak writes
      const entryGate = bootDecision;
      const initiatingScope = activeScope;
      const wasSettledAuth = bootSessionResolved && activeScope !== 'anon';
      const myScopeGen = scopeGen;
      const myEmailGen = ++emailOpGen;
      const opId = beginEmailOp(emailSubmitBtn, 'Saving…');
      setEmailStatus('Saving your email…', 'info', true, 'user');

      try {
        const perm = await waitForWritePermission(myScopeGen, myEmailGen, entryGate);
        if (perm === 'stale' || perm === 'enrolled') return;
        if (entryGate !== bootDecision || entryGate.rev !== authRevision || myScopeGen !== scopeGen || myEmailGen !== emailOpGen) {
          return;
        }
        if (perm !== 'allowed' || !isWriteGateValid(entryGate, myScopeGen, myEmailGen)) {
          const msg = buildBlockedWriteMessage();
          restoreFailed = true;
          setFallbackNoteVisible(true);
          paintWaitlistState();
          setEmailStatus(msg, 'info', true, 'recovery');
          return;
        }

        const client = getClient();
        const helper = getWaitlistHelper();
        if (!client || !helper) throw new Error('Waitlist client unavailable');

        const isAuthMatch = Boolean(wasSettledAuth && sessionEmail && sessionEmail.toLowerCase() === email);
        const existingCache = wasSettledAuth ? readUserEmailCache(initiatingScope) : null;
        const reuseKey = (existingCache && existingCache.email === email && existingCache.waitlistKey) ? existingCache.waitlistKey : undefined;
        if (!isWriteGateValid(entryGate, myScopeGen, myEmailGen)) return;
        const result = await runWithCancellableTimeout(
          emailControllers,
          (signal) => {
            if (signal?.aborted || !isWriteGateValid(entryGate, myScopeGen, myEmailGen)) {
              return { ok: false, status: 'cancelled', email };
            }
            return isAuthMatch
              ? helper.joinSignedIn(client, dbTopic, email, reuseKey, signal)
              : helper.joinEmail(client, dbTopic, email, reuseKey, signal);
          },
          FETCH_TIMEOUT_MS,
          'Waitlist signup'
        );

        if (destroyed || suspended || entryGate !== bootDecision || entryGate.rev !== authRevision || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || enrollmentChecking || restoreLock || isEnrolled()) return;
        if (result && result.status === 'cancelled') return;

        if (result && result.ok === true) {
          confirmedEmail = result.email || email;
          confirmedWaitlistKey = result.key !== undefined ? result.key : (reuseKey || null);
          editingAnotherEmail = false;
          emailDirty = false;
          // Persist ONLY when submitted under the same settled signed-in account AND either matches account email or holds a private key.
          // If adding a duplicate keyless custom email, preserve the earlier verified cache entry intact ("Your earlier email stays on the list.").
          const canPersist = wasSettledAuth && initiatingScope === activeScope && activeScope !== 'anon' &&
            (isAuthMatch || Boolean(confirmedWaitlistKey));
          if (canPersist) {
            writeUserEmailCache(activeScope, {
              emailConfirmed: true,
              email: confirmedEmail,
              isAccountEmail: isAuthMatch,
              waitlistKey: confirmedWaitlistKey
            });
          }
          const msg = buildEmailConfirmedMessage(result.status === 'already-saved');
          setEmailStatus(msg, 'success', true, 'user');
          showToast(msg, 'success');
        } else {
          const errMsg = 'Couldn’t save your email. Select “Save email” to try again, or email padam@mystudentclub.com.';
          setEmailStatus(errMsg, 'error', true, 'user');
          showToast('Couldn’t save your email. Select “Save email” to try again.', 'error');
        }
      } catch (err) {
        if (destroyed || suspended || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || enrollmentChecking || restoreLock || isEnrolled()) return;
        console.error('Waitlist email error:', err);
        setEmailStatus('Couldn’t save your email. Select “Save email” to try again, or email padam@mystudentclub.com.', 'error', true, 'user');
        showToast('Couldn’t save your email. Select “Save email” to try again.', 'error');
      } finally {
        releaseEmailOp(opId);
      }
    }

    async function handlePushClick() {
      if (destroyed || suspended || isPushBusy() || enrollmentChecking || restoreLock || isEnrolled() || pushState === 'confirmed') return;

      const myPushGen = ++pushOpGen;
      const isStillValid = () => !destroyed && !suspended && myPushGen === pushOpGen && !isEnrolled();
      const opId = beginPushOp();
      setPushStatus('pending', true);

      try {
        const pushRes = await subscribeBrowserPush(isStillValid);
        if (!isStillValid()) return;

        if (pushRes && pushRes.ok === true) {
          pushState = 'confirmed';
          writePushCache({
            pushConfirmed: true,
            pushTokenHash: pushRes.tokenHash
          });
          setPushStatus('confirmed', true);
          showToast(confirmedEmail ? 'Browser alerts enabled.' : derivePushStatusMessage('confirmed'), 'success');
        } else {
          const failKind = pushRes?.reason === 'denied'
            ? 'denied'
            : (pushRes?.reason === 'dismissed' ? 'dismissed' : 'failed');
          setPushStatus(failKind, true);
          if (!emailDepsAvailable) {
            focusEmailTarget();
          } else if (confirmedEmail) {
            showToast(derivePushStatusMessage(failKind), 'info');
          } else {
            focusEmailTarget();
          }
        }
      } catch (err) {
        if (!isStillValid()) return;
        console.error('Waitlist push error:', err);
        setPushStatus('failed', true);
        if (!emailDepsAvailable || !confirmedEmail) {
          focusEmailTarget();
        } else {
          showToast(derivePushStatusMessage('failed'), 'info');
        }
      } finally {
        releasePushOp(opId);
      }
    }

    async function handleTriggerClick(triggerBtn) {
      if (destroyed || suspended || !emailDepsAvailable || isEmailBusy() || enrollmentChecking || isEnrolled()) return;
      if (restoreFailed) {
        const msg = buildBlockedWriteMessage();
        showToast(msg, 'info', 'recovery');
        focusRecoveryControl();
        return;
      }
      if (restoreLock) return;
      if (confirmedEmail && !editingAnotherEmail) return;

      const entryGate = bootDecision;
      const myScopeGen = scopeGen;
      const myEmailGen = ++emailOpGen;
      const opId = beginEmailOp(triggerBtn, 'Checking…');

      try {
        const perm = await waitForWritePermission(myScopeGen, myEmailGen, entryGate);
        if (perm === 'stale' || perm === 'enrolled') return;
        if (entryGate !== bootDecision || entryGate.rev !== authRevision || myScopeGen !== scopeGen || myEmailGen !== emailOpGen) {
          return;
        }
        if (perm !== 'allowed' || !isWriteGateValid(entryGate, myScopeGen, myEmailGen)) {
          const msg = buildBlockedWriteMessage();
          restoreFailed = true;
          setFallbackNoteVisible(true);
          releaseEmailOp(opId);
          setEmailStatus(msg, 'info', true, 'recovery');
          showToast(msg, 'info', 'recovery');
          focusRecoveryControl();
          return;
        }
        if (confirmedEmail && !editingAnotherEmail) return;

        const inputVal = String(emailInput?.value || '').trim().toLowerCase();
        if (sessionEmail && (!emailDirty || inputVal === sessionEmail)) {
          clearEmailValidationError();
          userActedEmail = true;
          const initiatingScope = activeScope;
          setTriggerBusyLabel(triggerBtn, 'Saving…');
          setEmailStatus('Adding you to the waitlist…', 'info', true, 'user');

          const client = getClient();
          const helper = getWaitlistHelper();
          if (!client || !helper) throw new Error('Waitlist client unavailable');
          const existingCache = readUserEmailCache(initiatingScope);
          const reuseKey = (existingCache && existingCache.email === sessionEmail && existingCache.waitlistKey) ? existingCache.waitlistKey : undefined;
          if (!isWriteGateValid(entryGate, myScopeGen, myEmailGen)) return;
          const res = await runWithCancellableTimeout(
            emailControllers,
            (signal) => {
              if (signal?.aborted || !isWriteGateValid(entryGate, myScopeGen, myEmailGen)) {
                return { ok: false, status: 'cancelled', email: sessionEmail };
              }
              return helper.joinSignedIn(client, dbTopic, sessionEmail, reuseKey, signal);
            },
            FETCH_TIMEOUT_MS,
            'Waitlist signup'
          );
          if (destroyed || suspended || entryGate !== bootDecision || entryGate.rev !== authRevision || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || enrollmentChecking || restoreLock || isEnrolled()) return;
          if (res && res.status === 'cancelled') return;

          if (res && res.ok === true) {
            confirmedEmail = sessionEmail;
            confirmedWaitlistKey = res.key !== undefined ? res.key : (reuseKey || null);
            editingAnotherEmail = false;
            writeUserEmailCache(activeScope, {
              emailConfirmed: true,
              email: confirmedEmail,
              isAccountEmail: true,
              waitlistKey: confirmedWaitlistKey
            });
            const msg = buildEmailConfirmedMessage(res.status === 'already-saved');
            setEmailStatus(msg, 'success', true);
            showToast(msg, 'success');
          } else {
            showToast('Couldn’t save your email. Select “Save email” to try again.', 'error');
            focusEmailForm('Couldn’t save your email. Select “Save email” to try again, or email padam@mystudentclub.com.', 'error', true);
          }
          return;
        }

        // Anonymous or custom-draft visitor: guide to email form after releasing busy op
        releaseEmailOp(opId);
        focusEmailForm('Enter your email and we’ll let you know when registration opens.', 'info', false);
      } catch (err) {
        if (destroyed || suspended || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || enrollmentChecking || restoreLock || isEnrolled()) return;
        console.error('Waitlist signed-in error:', err);
        showToast('Couldn’t save your email. Select “Save email” to try again.', 'error');
        focusEmailForm('Couldn’t save your email. Select “Save email” to try again, or email padam@mystudentclub.com.', 'error', true);
      } finally {
        releaseEmailOp(opId);
      }
    }

    async function verifyPushStillActive(cached, isStillValid) {
      if (!isStillValid()) return 'unknown';
      if (!cached || !cached.pushConfirmed || !cached.pushTokenHash) return 'absent';
      if (typeof win.Notification === 'undefined' || win.Notification.permission !== 'granted') return 'absent';
      if (!win.navigator || !('serviceWorker' in win.navigator)) return 'absent';
      let reg;
      try {
        reg = await withTimeout(
          win.navigator.serviceWorker.getRegistration('/firebase-messaging-sw.js'),
          PUSH_VERIFY_TIMEOUT_MS,
          'SW lookup'
        );
      } catch (_) {
        return 'unknown';
      }
      if (!isStillValid()) return 'unknown';
      if (!reg) return 'absent';
      if (reg.pushManager && typeof reg.pushManager.getSubscription === 'function') {
        try {
          const sub = await withTimeout(reg.pushManager.getSubscription(), PUSH_VERIFY_TIMEOUT_MS, 'Push subscription lookup');
          if (!isStillValid()) return 'unknown';
          if (!sub) return 'absent';
        } catch (_) {
          return 'unknown';
        }
      } else {
        return 'unknown';
      }

      try {
        const fb = await ensureFirebase();
        if (!isStillValid()) return 'unknown';
        if (!fb.apps.length) fb.initializeApp(FIREBASE_CONFIG);
        const messaging = fb.messaging();
        const currentToken = await withTimeout(
          messaging.getToken({ vapidKey: VAPID_KEY, serviceWorkerRegistration: reg }),
          PUSH_VERIFY_TIMEOUT_MS,
          'FCM token check'
        );
        if (!isStillValid()) return 'unknown';
        if (!currentToken) return 'absent';
        const currentHash = hashToken(currentToken);
        if (currentHash === cached.pushTokenHash) return 'confirmed';

        const resub = await subscribeTopicToken(currentToken, isStillValid);
        if (!isStillValid()) return 'unknown';
        if (resub && resub.ok === true) {
          writePushCache({ pushConfirmed: true, pushTokenHash: resub.tokenHash });
          return 'confirmed';
        }
        return 'absent';
      } catch (_) {
        return 'unknown';
      }
    }

    async function hydratePushState() {
      if (destroyed || suspended || isEnrolled()) return;
      const cachedPush = readPushCache();
      if (!cachedPush || !cachedPush.pushConfirmed) {
        pushState = 'absent';
        paintWaitlistState();
        return;
      }
      const myPushGen = ++pushOpGen;
      const isStillValid = () => !destroyed && !suspended && myPushGen === pushOpGen && !isEnrolled();
      pushState = 'unknown';
      const verified = await verifyPushStillActive(cachedPush, isStillValid);
      if (!isStillValid()) return;
      if (verified === 'confirmed') {
        pushState = 'confirmed';
        paintWaitlistState();
        if (!pushStatus.userInitiated) setPushStatus('confirmed', false);
      } else if (verified === 'absent') {
        pushState = 'absent';
        clearPushCache();
        paintWaitlistState();
        if (!pushStatus.userInitiated) setPushStatus('none', false);
      }
    }

    // Slow-network & defer-download resilient enrollment lookup with soft UI timeout + hard AbortController deadline & explicit cancellation
    async function checkUserEnrolled(client, session, myRev, isInitialBoot) {
      cancelActiveEnrollmentCheck();
      const userId = session?.user?.id;
      const expectedEmail = session?.user?.email ? String(session.user.email).trim().toLowerCase() : null;
      if (!client || typeof client.from !== 'function' || !userId) return 'unknown';
      if (!hasEnrolledApi() && enrolledScriptFailed) return 'unknown';
      const controller = createAbortController(enrollControllers);
      let query;
      try {
        let q = client.from('enrollment').select('course').eq('uuid', userId);
        if (controller && q && typeof q.abortSignal === 'function') q = q.abortSignal(controller.signal);
        query = Promise.resolve(q);
      } catch (_) {
        releaseAbortController(enrollControllers, controller);
        return 'unknown';
      }

      let cancelled = false;
      let hardExpired = false;
      let softTimer = null;
      let hardTimer = null;
      let activeWaiterCancel = null;
      let resolveSoftRace = null;

      const isInvalidated = () => (
        cancelled ||
        hardExpired ||
        Boolean(controller?.signal?.aborted) ||
        destroyed ||
        suspended ||
        myRev !== authRevision ||
        isEnrolled()
      );

      const settleRaceCancelled = () => {
        if (resolveSoftRace) {
          const r = resolveSoftRace;
          resolveSoftRace = null;
          r({ __cancelled: true });
        }
      };

      const cleanup = () => {
        cancelTimeout(softTimer);
        softTimer = null;
        cancelTimeout(hardTimer);
        hardTimer = null;
        if (activeWaiterCancel) {
          const cw = activeWaiterCancel;
          activeWaiterCancel = null;
          cw();
        }
        releaseAbortController(enrollControllers, controller);
        if (cancelActiveEnrollment === cancelOp) cancelActiveEnrollment = null;
      };

      const cancelOp = () => {
        if (cancelled) return;
        cancelled = true;
        try { controller?.abort(); } catch (_) { /* ignore */ }
        if (pendingEnrollmentEvaluation && pendingEnrollmentEvaluation.rev === myRev) {
          pendingEnrollmentEvaluation = null;
        }
        cleanup();
        settleRaceCancelled();
      };
      cancelActiveEnrollment = cancelOp;

      hardTimer = trackTimeout(() => {
        hardExpired = true;
        try { controller?.abort(); } catch (_) { /* ignore */ }
        if (pendingEnrollmentEvaluation && pendingEnrollmentEvaluation.rev === myRev) {
          pendingEnrollmentEvaluation = null;
        }
        cleanup();
        settleRaceCancelled();
        if (!destroyed && !suspended && myRev === authRevision && !isEnrolled() && bootDecision.state !== 'not-enrolled') {
          settleBootDecision(myRev, 'unknown');
          if (!(restoreFailed && recoveryReason === 'enrollment')) {
            enterRecovery('enrollment', 'info', false);
          }
        }
      }, enrollHardTimeoutMs);

      const evaluateWithApi = async (res) => {
        if (isInvalidated() || !res || res.error || !Array.isArray(res.data)) {
          cleanup();
          return 'unknown';
        }
        let enrolledApi = hasEnrolledApi() ? win.MSCProgramEnrolled : null;
        if (!enrolledApi) {
          if (enrolledScriptFailed) {
            if (pendingEnrollmentEvaluation && pendingEnrollmentEvaluation.rev === myRev) {
              pendingEnrollmentEvaluation = null;
            }
            cleanup();
            return 'unknown';
          }
          pendingEnrollmentEvaluation = {
            rev: myRev,
            userId,
            email: expectedEmail,
            session,
            isInitialBoot,
            rows: res.data,
            inFlightWait: true,
            isInvalidated,
            cleanup
          };
          enrolledApi = await waitForEnrolledApi(myRev, (cancelFn) => {
            activeWaiterCancel = cancelFn;
          });
          activeWaiterCancel = null;
          if (pendingEnrollmentEvaluation && pendingEnrollmentEvaluation.rev === myRev) {
            pendingEnrollmentEvaluation.inFlightWait = false;
          }
          if (isInvalidated()) {
            if (pendingEnrollmentEvaluation && pendingEnrollmentEvaluation.rev === myRev) {
              pendingEnrollmentEvaluation = null;
            }
            cleanup();
            return 'unknown';
          }
        }
        if (!enrolledApi || typeof enrolledApi.isEnrolled !== 'function') {
          // If script already failed permanently, invalidate pending rows and clear hard timer now;
          // otherwise keep hardTimer alive until hard deadline or late API ready.
          if (enrolledScriptFailed) {
            if (pendingEnrollmentEvaluation && pendingEnrollmentEvaluation.rev === myRev) {
              pendingEnrollmentEvaluation = null;
            }
            cleanup();
          }
          return 'unknown';
        }
        if (pendingEnrollmentEvaluation && pendingEnrollmentEvaluation.rev === myRev && pendingEnrollmentEvaluation.userId === userId) {
          pendingEnrollmentEvaluation = null;
        }
        cleanup();
        return enrolledApi.isEnrolled(res.data, programKey) ? 'enrolled' : 'not-enrolled';
      };

      let settled = false;
      const timeoutP = new Promise((resolve) => {
        if (cancelled) {
          resolve({ __cancelled: true });
          return;
        }
        resolveSoftRace = resolve;
        softTimer = trackTimeout(() => {
          resolveSoftRace = null;
          resolve({ __timedOut: true });
        }, authTimeoutMs);
      });

      query.then(async (res) => {
        releaseAbortController(enrollControllers, controller);
        if (!settled || isInvalidated()) {
          if (isInvalidated()) cleanup();
          return;
        }
        const curUser = pendingAuthScope ?? activeScope;
        if (curUser !== userId) {
          cleanup();
          return;
        }
        const outcome = await evaluateWithApi(res);
        if (isInvalidated()) return;
        if ((pendingAuthScope ?? activeScope) !== userId) return;
        if (outcome === 'enrolled') {
          settleBootDecision(myRev, 'enrolled');
          applyEnrollmentSuccess(userId, expectedEmail);
        } else if (outcome === 'not-enrolled') {
          await applyNonEnrolledResolution(myRev, session, isInitialBoot);
        }
      }).catch(() => {
        cleanup();
      });

      try {
        const winner = await Promise.race([query, timeoutP]);
        settled = true;
        resolveSoftRace = null;
        cancelTimeout(softTimer);
        softTimer = null;
        if (winner && winner.__cancelled) {
          cleanup();
          return 'unknown';
        }
        if (winner && winner.__timedOut) return 'unknown';
        releaseAbortController(enrollControllers, controller);
        if (isInvalidated()) {
          cleanup();
          return 'unknown';
        }
        return await evaluateWithApi(winner);
      } catch (_) {
        settled = true;
        resolveSoftRace = null;
        cleanup();
        return 'unknown';
      }
    }

    async function hydrateEmailForScope(session, isInitialBoot = false) {
      if (destroyed || suspended || isEnrolled()) return;
      const nextScope = session?.user?.id || 'anon';
      const nextEmail = session?.user?.email ? String(session.user.email).trim().toLowerCase() : null;

      // Never clobber an active user submission during initial boot — and NEVER promote pre-boot anon email to account storage
      if (isInitialBoot && (userActedEmail || isEmailBusy())) {
        activeScope = nextScope;
        sessionEmail = nextEmail;
        pendingAuthScope = null;
        pendingAuthEmail = null;
        paintWaitlistState();
        return;
      }

      const myScopeGen = scopeGen;
      const myEmailGen = ++emailOpGen;
      if (!isInitialBoot) {
        activeEmailOpId = 0;
        userActedEmail = false;
      }

      activeScope = nextScope;
      sessionEmail = nextEmail;
      pendingAuthScope = null;
      pendingAuthEmail = null;
      confirmedEmail = null;
      confirmedWaitlistKey = null;
      editingAnotherEmail = false;

      if (!emailDirty && emailInput) {
        emailInput.value = sessionEmail || '';
      }

      const cached = readUserEmailCache(nextScope);
      // Require positive account-email match before accepting any keyless cached confirmation
      const matchesAccount = Boolean(sessionEmail && cached?.email === sessionEmail);
      const canRestore = Boolean(cached?.emailConfirmed && cached.email && (matchesAccount || cached.waitlistKey));
      if (canRestore) {
        confirmedEmail = cached.email;
        confirmedWaitlistKey = cached.waitlistKey || null;
      } else if (cached) {
        clearUserEmailCache(nextScope);
      }

      paintWaitlistState();
      if (!emailStatus.userInitiated) {
        if (confirmedEmail) {
          setEmailStatus(buildEmailConfirmedMessage(false), 'success', false);
        } else {
          setEmailStatus('', 'info', false);
        }
      } else {
        renderStatus();
      }

      if (nextScope === 'anon' || !emailDepsAvailable) return;

      const client = getClient();
      const helper = getWaitlistHelper();
      if (!client || !helper || typeof helper.lookupState !== 'function') return;

      // Never verify a keyless custom email against an account-only (null key) lookup
      const useCustomKey = Boolean(canRestore && !matchesAccount && cached?.waitlistKey);
      const targetEmail = useCustomKey ? cached.email : sessionEmail;
      if (!targetEmail) return;
      const lookupKey = useCustomKey ? cached.waitlistKey : (matchesAccount ? (cached.waitlistKey || null) : null);

      let state = 'unknown';
      try {
        state = await runWithCancellableTimeout(
          emailControllers,
          (signal) => helper.lookupState(client, dbTopic, lookupKey, signal),
          LOOKUP_TIMEOUT_MS,
          'Waitlist lookup'
        );
      } catch (_) {
        state = 'unknown';
      }
      if (destroyed || suspended || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || nextScope !== activeScope || enrollmentChecking || restoreLock || isEnrolled()) return;

      if (state === 'confirmed') {
        confirmedEmail = targetEmail;
        confirmedWaitlistKey = lookupKey;
        editingAnotherEmail = false;
        writeUserEmailCache(nextScope, {
          emailConfirmed: true,
          email: confirmedEmail,
          isAccountEmail: !useCustomKey,
          waitlistKey: confirmedWaitlistKey
        });
        paintWaitlistState();
        if (!emailStatus.userInitiated) setEmailStatus(buildEmailConfirmedMessage(false), 'success', false);
        else renderStatus();
      } else if (state === 'absent') {
        confirmedEmail = null;
        confirmedWaitlistKey = null;
        editingAnotherEmail = false;
        clearUserEmailCache(nextScope);
        paintWaitlistState();
        if (!emailStatus.userInitiated) setEmailStatus('', 'info', false);
        else renderStatus();
      }
    }

    async function settleSessionBoot(session, myRev, isInitialBoot) {
      if (destroyed || suspended || myRev !== authRevision || isEnrolled()) return;
      const client = getClient();
      const nextId = session?.user?.id || 'anon';
      const nextMail = session?.user?.email ? String(session.user.email).trim().toLowerCase() : null;

      pendingAuthScope = nextId;
      pendingAuthEmail = nextMail;
      win.__mscSession = session;
      paintAuthUI(session);

      if (session?.user?.id) {
        const enrollState = await checkUserEnrolled(client, session, myRev, isInitialBoot);
        if (destroyed || suspended || myRev !== authRevision) return;
        if (enrollState === 'enrolled') {
          settleBootDecision(myRev, 'enrolled');
          applyEnrollmentSuccess(nextId, nextMail);
          return;
        }
        if (enrollState === 'unknown') {
          settleBootDecision(myRev, 'unknown');
          activeScope = nextId;
          sessionEmail = nextMail;
          pendingAuthScope = null;
          pendingAuthEmail = null;
          restoreLock = false;
          enterRecovery('enrollment', 'info', false);
          return;
        }
      }

      await applyNonEnrolledResolution(myRev, session, isInitialBoot);
    }

    function runBootstrap({ isRestore = false } = {}) {
      cancelActiveEnrollmentCheck();
      const myBootRev = ++authRevision;
      bootRevision = myBootRev;
      bootSessionResolved = false;
      pendingEnrollmentEvaluation = null;
      beginBootDecision(myBootRev);

      const client = getClient();
      return (async () => {
        if (!hasAuthSessionApi(client)) {
          if (destroyed || suspended || myBootRev !== authRevision) return;
          bootSessionResolved = true;
          settleBootDecision(myBootRev, 'unknown');
          if (emailDepsAvailable) {
            enterRecovery('auth', 'error', isRestore);
          } else {
            restoreLock = false;
            paintWaitlistState();
          }
          return;
        }

        const rawSessionP = Promise.resolve().then(() => client.auth.getSession());
        let timedOut = false;
        let rawSettled = false;
        let rawResult = null;
        let rawErr = null;

        // Keep late session resolution alive so both initial boot & bfcache restore recover if network was slow
        rawSessionP.then((res) => {
          rawSettled = true;
          rawResult = res;
          if (!timedOut) return;
          if (destroyed || suspended || myBootRev !== authRevision || bootSessionResolved) return;
          const parsed = extractAuthoritativeSession(res);
          if (!parsed.ok) {
            settleBootDecision(myBootRev, 'unknown');
            enterRecovery('auth', 'error', isRestore);
            return;
          }
          bootSessionResolved = true;
          settleSessionBoot(parsed.session, myBootRev, !isRestore);
        }).catch((err) => {
          rawSettled = true;
          rawErr = err;
          if (!timedOut) return;
          if (destroyed || suspended || myBootRev !== authRevision || bootSessionResolved) return;
          settleBootDecision(myBootRev, 'unknown');
          enterRecovery('auth', 'error', isRestore);
        });

        try {
          const res = await withTimeout(rawSessionP, authTimeoutMs, 'Auth session');
          if (destroyed || suspended || myBootRev !== authRevision || bootSessionResolved) return;
          const parsed = extractAuthoritativeSession(res);
          if (!parsed.ok) {
            const rawErrObj = res && res.error;
            const err = rawErrObj instanceof Error
              ? rawErrObj
              : new Error(String((rawErrObj && rawErrObj.message) || rawErrObj || 'Invalid auth session response'));
            err.isSessionError = true;
            throw err;
          }
          bootSessionResolved = true;
          await settleSessionBoot(parsed.session, myBootRev, !isRestore);
        } catch (err) {
          const isTimeoutErr = Boolean(err && (err.isTimeout || /timed out/i.test(String(err.message || ''))));
          if (isTimeoutErr) timedOut = true;
          if (destroyed || suspended || myBootRev !== authRevision || bootSessionResolved) return;
          if (isTimeoutErr && rawSettled && !rawErr) {
            const parsedLate = extractAuthoritativeSession(rawResult);
            if (parsedLate.ok) {
              bootSessionResolved = true;
              await settleSessionBoot(parsedLate.session, myBootRev, !isRestore);
              return;
            }
          }
          // Fail closed on EVERY auth timeout/error (both initial boot and bfcache restore): never falsely authorize 'anon'
          settleBootDecision(myBootRev, 'unknown');
          if (!isRestore) {
            pendingAuthScope = null;
            pendingAuthEmail = null;
            win.__mscSession = null;
            paintAuthUI(null);
          }
          enterRecovery('auth', isTimeoutErr ? 'info' : 'error', isRestore);
        }
      })();
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      suspended = false;
      restoreLock = false;
      restoreFailed = false;
      recoveryReason = 'none';
      authRevision++;
      scopeGen++;
      emailOpGen++;
      activeEmailOpId = 0;
      enrollmentChecking = false;
      activeScope = 'anon';
      sessionEmail = null;
      pendingAuthScope = null;
      pendingAuthEmail = null;
      pendingEnrollmentEvaluation = null;
      confirmedEmail = null;
      confirmedWaitlistKey = null;
      editingAnotherEmail = false;
      emailDirty = false;
      userActedEmail = false;
      cancelActiveEnrollmentCheck();
      loadScript.clearInFlight?.();
      clearAllManagedTimers();
      settleBootDecision(bootDecision.rev, 'stale');
      for (const fn of [...enrolledApiWaiters]) {
        enrolledApiWaiters.delete(fn);
        fn(null);
      }
      if (onEnrolledHook && win.__mscOnProgramEnrolledReady === onEnrolledHook) {
        if (prevOnReadyHook !== undefined) win.__mscOnProgramEnrolledReady = prevOnReadyHook;
        else delete win.__mscOnProgramEnrolledReady;
      }
      if (onEnrolledEvent) win.removeEventListener?.('msc:program-enrolled-ready', onEnrolledEvent);
      if (enrolledScriptTag && onEnrolledScriptError) enrolledScriptTag.removeEventListener('error', onEnrolledScriptError);
      cancelPushOperations(false);
      abortAllFetches();
      clearToast();
      clearEmailValidationError();
      emailStatus = { msg: '', state: 'info', userInitiated: false, kind: 'none' };
      pushStatus = { kind: 'none', userInitiated: false };
      // Directly scrub status & validation DOM on teardown so no personal email remains visible
      if (statusEl) {
        statusEl.textContent = '';
        delete statusEl.dataset.state;
      }
      if (emailErrEl) {
        emailErrEl.textContent = '';
        emailErrEl.hidden = true;
      }
      drawer?.destroy?.();
      triggerHandlers.forEach(([btn, fn]) => btn.removeEventListener('click', fn));
      triggerHandlers.length = 0;
      if (onInputChange) emailInput?.removeEventListener('input', onInputChange);
      emailForm?.removeEventListener('submit', handleEmailSubmit);
      if (onPushBtn) pushBtn?.removeEventListener('click', onPushBtn);
      if (onChangeEmail) changeEmailBtn?.removeEventListener('click', onChangeEmail);
      if (onRetrySession) retrySessionBtn?.removeEventListener('click', onRetrySession);
      if (onPageHide) win.removeEventListener?.('pagehide', onPageHide);
      if (onPageShow) win.removeEventListener?.('pageshow', onPageShow);
      authSub?.unsubscribe?.();
      enrollObs?.disconnect?.();

      allTriggers.forEach((btn) => {
        if (btn.dataset.origHtml) btn.innerHTML = btn.dataset.origHtml;
        btn.classList.remove('is-confirmed');
        btn.disabled = true;
        btn.removeAttribute('aria-disabled');
      });
      if (pushBtn) {
        pushBtn.hidden = true;
        pushBtn.disabled = false;
        pushBtn.removeAttribute('aria-disabled');
        pushBtn.textContent = 'Or get a browser alert instead';
      }
      if (changeEmailBtn) {
        changeEmailBtn.hidden = true;
        changeEmailBtn.disabled = false;
      }
      if (retrySessionBtn) {
        retrySessionBtn.hidden = true;
        retrySessionBtn.disabled = false;
      }
      if (emailInput) {
        emailInput.value = '';
        emailInput.readOnly = false;
      }
      if (emailFieldset) emailFieldset.disabled = true;
      if (emailForm) emailForm.hidden = true;
      if (fallbackNote) {
        if (fallbackNoteMode !== 'join' && fallbackNoteOrigHtml) {
          fallbackNote.innerHTML = fallbackNoteOrigHtml;
        }
        fallbackNoteMode = 'join';
        fallbackNote.hidden = false;
      }
      if (heroFallbackLink) heroFallbackLink.hidden = false;
      if (footerFallbackLink) footerFallbackLink.hidden = false;
      delete doc.documentElement.dataset.waitlistInit;
      delete doc.documentElement.dataset.emailReady;
      delete doc.documentElement.dataset.enrolledOwner;
    }

    // Transactional initialization: any failure rolls back ALL DOM mutations, listeners & ownership cleanly
    try {
      doc.documentElement.dataset.waitlistInit = '1';
      doc.documentElement.dataset.enrolledOwner = 'controller';
      doc.documentElement.classList.remove('wl-pending', 'wl-failed');

      drawer = createDrawer(doc);
      allTriggers = [...doc.querySelectorAll('.js-notify-btn')];

      // Capture fallback focus BEFORE late initialization hides fallback links (e.g. after 8s wl-failed)
      const preInitFocused = doc.activeElement;
      const hadHeroFallbackFocus = Boolean(preInitFocused && preInitFocused === heroFallbackLink);
      const hadFooterFallbackFocus = Boolean(preInitFocused && preInitFocused === footerFallbackLink);
      const hadNoteFallbackFocus = Boolean(preInitFocused && fallbackNote?.contains(preInitFocused));
      if (hadHeroFallbackFocus) rollbackFocusEl = heroFallbackLink;
      else if (hadFooterFallbackFocus) rollbackFocusEl = footerFallbackLink;
      else if (hadNoteFallbackFocus) rollbackFocusEl = preInitFocused;

      if (emailDepsAvailable) {
        doc.documentElement.dataset.emailReady = '1';
        if (emailForm) emailForm.hidden = false;
        if (emailFieldset) emailFieldset.disabled = false;
        if (fallbackNote) fallbackNote.hidden = true;
        if (heroFallbackLink) heroFallbackLink.hidden = true;
        if (footerFallbackLink) footerFallbackLink.hidden = true;
        allTriggers.forEach((btn) => {
          if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
          btn.disabled = false;
          btn.removeAttribute('aria-disabled');
        });
        if (hadHeroFallbackFocus) doc.getElementById('heroNotifyBtn')?.focus({ preventScroll: true });
        else if (hadFooterFallbackFocus) doc.getElementById('notifyMeFooterBtn')?.focus({ preventScroll: true });
        else if (hadNoteFallbackFocus) emailInput?.focus({ preventScroll: true });
      } else {
        delete doc.documentElement.dataset.emailReady;
        if (emailForm) emailForm.hidden = true;
        if (emailFieldset) emailFieldset.disabled = true;
        if (fallbackNote) fallbackNote.hidden = false;
        if (heroFallbackLink) heroFallbackLink.hidden = false;
        if (footerFallbackLink) footerFallbackLink.hidden = false;
        allTriggers.forEach((btn) => {
          if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
          btn.disabled = true;
        });
      }

      try {
        storage?.removeItem(`msc_waitlist_v3_${topic}_anon`);
        storage?.removeItem(`msc_waitlist_v2_${topic}_anon`);
      } catch (_) { /* ignore */ }

      prevOnReadyHook = win.__mscOnProgramEnrolledReady;
      onEnrolledHook = (api) => {
        if (typeof prevOnReadyHook === 'function') {
          try { prevOnReadyHook(api); } catch (_) { /* ignore */ }
        }
        onEnrolledApiAvailable(api);
      };
      win.__mscOnProgramEnrolledReady = onEnrolledHook;
      onEnrolledEvent = () => onEnrolledApiAvailable(win.MSCProgramEnrolled);
      win.addEventListener?.('msc:program-enrolled-ready', onEnrolledEvent);

      enrolledScriptTag = doc.querySelector('script[src*="program-enrolled.js"]');
      onEnrolledScriptError = () => {
        enrolledScriptFailed = true;
        if (enrolledScriptTag) enrolledScriptTag.dataset.failed = '1';
        if (pendingEnrollmentEvaluation) {
          const stalePending = pendingEnrollmentEvaluation;
          pendingEnrollmentEvaluation = null;
          if (!stalePending.inFlightWait) {
            stalePending.cleanup?.();
          }
        }
        for (const fn of [...enrolledApiWaiters]) {
          enrolledApiWaiters.delete(fn);
          fn(null);
        }
      };
      enrolledScriptTag?.addEventListener('error', onEnrolledScriptError, { once: true });

      allTriggers.forEach((btn) => {
        if (btn === emailSubmitBtn) return;
        btn.removeAttribute('onclick');
        const fn = (e) => {
          e.preventDefault();
          e.stopPropagation();
          handleTriggerClick(btn);
        };
        btn.addEventListener('click', fn);
        triggerHandlers.push([btn, fn]);
      });

      onInputChange = () => {
        emailDirty = true;
        clearEmailValidationError();
      };
      emailInput?.addEventListener('input', onInputChange);
      emailForm?.addEventListener('submit', handleEmailSubmit);

      onPushBtn = (e) => {
        e.preventDefault();
        handlePushClick();
      };
      pushBtn?.addEventListener('click', onPushBtn);

      onChangeEmail = () => {
        if (destroyed || suspended || !emailDepsAvailable || isEmailBusy() || enrollmentChecking || restoreLock || isEnrolled()) return;
        userActedEmail = true;
        clearEmailValidationError();
        emailOpGen++;
        const hadDraft = hasActiveDraftDifferentFromConfirmed();
        editingAnotherEmail = true;
        emailDirty = true;
        if (emailInput && !hadDraft) emailInput.value = '';
        paintWaitlistState();
        focusEmailForm('Enter another email address to add to the waitlist. Your earlier email stays on the list.', 'info', true);
      };
      changeEmailBtn?.addEventListener('click', onChangeEmail);

      onRetrySession = async (e) => {
        e.preventDefault();
        if (destroyed || suspended || isEnrolled()) return;
        cancelActiveEnrollmentCheck();
        pendingEnrollmentEvaluation = null;
        const retryRev = ++authRevision;
        beginBootDecision(retryRev);
        restoreFailed = false;
        recoveryReason = 'none';
        restoreLock = true;
        if (toastKind === 'recovery') clearToast();
        setEmailStatus('Checking your sign-in status…', 'info', false, 'recovery');
        paintWaitlistState();
        if (!hasEnrolledApi()) {
          enrolledScriptFailed = false;
          if (enrolledScriptTag) {
            if (onEnrolledScriptError) enrolledScriptTag.removeEventListener('error', onEnrolledScriptError);
            if (enrolledScriptTag.getAttribute('src') !== ENROLLED_SCRIPT_URL && enrolledScriptTag.parentNode) {
              enrolledScriptTag.remove();
            }
            enrolledScriptTag = null;
          }
          try {
            await loadScript(ENROLLED_SCRIPT_URL, { forceReload: true });
            if (destroyed || suspended || isEnrolled() || retryRev !== authRevision) return;
            if (!hasEnrolledApi()) {
              enrolledScriptFailed = true;
            }
          } catch (_) {
            if (destroyed || suspended || isEnrolled() || retryRev !== authRevision) return;
            enrolledScriptFailed = true;
          }
          if (destroyed || suspended || isEnrolled() || retryRev !== authRevision) return;
        }
        runBootstrap({ isRestore: true });
      };
      retrySessionBtn?.addEventListener('click', onRetrySession);

      const MO = win.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      const syncEnrolledDom = () => {
        if (destroyed || !isEnrolled()) return;
        cancelActiveEnrollmentCheck();
        scopeGen++;
        emailOpGen++;
        activeEmailOpId = 0;
        enrollmentChecking = false;
        restoreLock = false;
        restoreFailed = false;
        recoveryReason = 'none';
        editingAnotherEmail = false;
        pendingEnrollmentEvaluation = null;
        abortBucket(emailControllers);
        cancelPushOperations(false);
        clearToast();
        clearEmailValidationError();
        if (emailInput) emailInput.readOnly = false;
        doc.querySelectorAll('a.msc-open-course.is-confirmed').forEach((a) => a.classList.remove('is-confirmed'));
        applyEnrolledFaqCleanup(doc);
      };
      if (MO) {
        enrollObs = new MO(syncEnrolledDom);
        enrollObs.observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });
      }
      syncEnrolledDom();

      paintWaitlistState();

      const sb = getClient();
      if (sb && sb.auth && typeof sb.auth.onAuthStateChange === 'function') {
        const subRes = sb.auth.onAuthStateChange((event, nextSession) => {
          if (destroyed || suspended) return;

          const hasValidSession = isValidSessionObject(nextSession);

          // Treat null or malformed INITIAL_SESSION / startup events as provisional so SDK error fallbacks
          // or malformed session payloads lacking user.id never bypass authoritative getSession() validation.
          if (event === 'INITIAL_SESSION' && !hasValidSession) return;

          // Pre-boot startup events with a validated session settle once via initial boot
          if (!bootSessionResolved && authRevision === bootRevision && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')) {
            if (!hasValidSession) return;
            bootSessionResolved = true;
            settleSessionBoot(nextSession, bootRevision, true);
            return;
          }
          if (event === 'INITIAL_SESSION') return;

          // Reject malformed non-SIGNED_OUT payloads so they never downgrade state to 'anon' or authorize writes
          if (event !== 'SIGNED_OUT' && !hasValidSession) return;

          const normalizedSession = event === 'SIGNED_OUT' ? null : nextSession;
          const nextId = normalizedSession?.user?.id || 'anon';
          const nextMail = normalizedSession?.user?.email ? String(normalizedSession.user.email).trim().toLowerCase() : null;
          const effectiveScope = pendingAuthScope !== null ? pendingAuthScope : activeScope;
          const effectiveMail = pendingAuthScope !== null ? pendingAuthEmail : sessionEmail;

          if (event !== 'SIGNED_OUT' && !restoreFailed && nextId === effectiveScope && nextMail === effectiveMail) return;
          if (event === 'SIGNED_OUT' && bootSessionResolved && !restoreFailed && effectiveScope === 'anon' && !pendingAuthScope) return;

          const isSameAccountRecovery = Boolean(
            event !== 'SIGNED_OUT' &&
            restoreFailed &&
            nextId !== 'anon' &&
            nextId === effectiveScope
          );

          // Genuine identity change, sign-out, or same-account recovery: abort outgoing requests immediately;
          // preserve the student's unsaved email draft during same-account recovery.
          cancelActiveEnrollmentCheck();
          const myRev = ++authRevision;
          beginBootDecision(myRev);
          bootSessionResolved = true;
          restoreLock = false;
          restoreFailed = false;
          recoveryReason = 'none';
          if (emailDepsAvailable) setFallbackNoteVisible(false);
          scopeGen++;
          emailOpGen++;
          activeEmailOpId = 0;
          userActedEmail = false;
          if (!isSameAccountRecovery) {
            emailDirty = false;
            editingAnotherEmail = false;
          }
          pendingAuthScope = null;
          pendingAuthEmail = null;
          pendingEnrollmentEvaluation = null;
          activeScope = nextId;
          sessionEmail = nextMail;
          confirmedEmail = null;
          confirmedWaitlistKey = null;
          win.__mscSession = normalizedSession;
          abortBucket(emailControllers);
          abortBucket(enrollControllers);
          cancelPushOperations(true);
          clearToast();
          clearEmailValidationError();
          setEmailStatus('', 'info', false);
          if (emailInput && (!isSameAccountRecovery || !emailDirty)) {
            emailInput.value = nextMail || '';
          }

          if (isEnrolled()) {
            reloadPage();
            return;
          }

          enrollmentChecking = Boolean(normalizedSession?.user?.id);
          paintAuthUI(normalizedSession);
          paintWaitlistState();

          (async () => {
            if (normalizedSession?.user?.id) {
              const enrollState = await checkUserEnrolled(sb, normalizedSession, myRev, false);
              if (destroyed || suspended || myRev !== authRevision || activeScope !== nextId) return;
              enrollmentChecking = false;
              if (enrollState === 'enrolled') {
                settleBootDecision(myRev, 'enrolled');
                applyEnrollmentSuccess(nextId, nextMail);
                return;
              }
              if (enrollState === 'unknown') {
                settleBootDecision(myRev, 'unknown');
                enterRecovery('enrollment', 'info', false);
                return;
              }
            }
            if (destroyed || suspended || myRev !== authRevision || activeScope !== nextId || isEnrolled()) return;
            await applyNonEnrolledResolution(myRev, normalizedSession, false);
          })();
        });
        authSub = subRes?.data?.subscription || null;
      }

      onPageHide = (e) => {
        if (destroyed) return;
        suspended = true;
        authRevision++;
        scopeGen++;
        emailOpGen++;
        activeEmailOpId = 0;
        enrollmentChecking = false;
        pendingAuthScope = null;
        pendingAuthEmail = null;
        pendingEnrollmentEvaluation = null;
        cancelActiveEnrollmentCheck();
        settleBootDecision(bootDecision.rev, 'stale');
        cancelPushOperations(false);
        loadScript.clearInFlight?.();
        clearAllManagedTimers();
        abortAllFetches();
        clearToast();

        if (e?.persisted) {
          restoreLock = true;
          restoreFailed = false;
          recoveryReason = 'none';
          activeScope = 'anon';
          sessionEmail = null;
          userActedEmail = false;
          emailDirty = false;
          editingAnotherEmail = false;
          confirmedEmail = null;
          confirmedWaitlistKey = null;
          clearEmailValidationError();
          clearAllStatuses();
          if (emailInput) {
            emailInput.value = '';
            emailInput.readOnly = true;
          }
          paintWaitlistState();
        }
      };

      onPageShow = (e) => {
        if (destroyed || !e?.persisted) return;
        if (isEnrolled()) {
          reloadPage();
          return;
        }
        suspended = false;
        restoreLock = true;
        restoreFailed = false;
        recoveryReason = 'none';
        clearToast();
        paintWaitlistState();
        hydratePushState();
        runBootstrap({ isRestore: true });
      };

      win.addEventListener?.('pagehide', onPageHide);
      win.addEventListener?.('pageshow', onPageShow);

      const pushReady = hydratePushState();
      const authReady = runBootstrap({ isRestore: false });

      return {
        authReady,
        pushReady,
        handleTriggerClick,
        handleEmailSubmit,
        handlePushClick,
        hydrateForScope: hydrateEmailForScope,
        verifyPushStillActive,
        validateEmail,
        destroy,
        getState: () => ({
          activeScope,
          sessionEmail,
          pendingAuthScope,
          confirmedEmail,
          confirmedWaitlistKey,
          editingAnotherEmail,
          pushState,
          emailDepsAvailable,
          enrollmentChecking,
          restoreLock,
          restoreFailed,
          recoveryReason,
          bootDecisionState: bootDecision.state,
          bootSessionResolved,
          destroyed,
          suspended
        })
      };
    } catch (err) {
      destroy();
      doc.documentElement.classList.add('wl-failed');
      if (rollbackFocusEl && rollbackFocusEl.isConnected && !rollbackFocusEl.hidden && typeof rollbackFocusEl.focus === 'function') {
        rollbackFocusEl.focus({ preventScroll: true });
      }
      throw err;
    }
  }

  return { init, validateEmail, hashToken, applyEnrolledFaqCleanup, ENROLLED_SCRIPT_URL };
});
