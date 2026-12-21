/**
 * MSC CA Fresher Program — Drawer, Auth & Honest Waitlist Controller (V10).
 * - Synchronous enrollment ownership claim before program-enrolled.js executes (defer order: controller -> enrolled)
 * - Session-only anonymous & keyless-custom confirmations (zero PII promotion or account-vs-custom conflation)
 * - Per-channel AbortController cancellation on auth switch, enrollment, timeout, pagehide, and destroy
 * - Unconditional keyboard focus preservation whenever focused controls hide across all flows
 * - Separate emailStatus & pushStatus rendering + persistent #waitlistEmailError alert
 * - Strict bfcache restore lock & late getSession() recovery + already-enrolled reload
 */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.MSCFresherWaitlistController = api;
    if (typeof window !== 'undefined' && window === root && root.document) {
      // Claim ownership synchronously BEFORE deferred program-enrolled.js runs in interactive state
      root.document.documentElement.dataset.enrolledOwner = 'controller';
      const boot = () => api.init(root.document);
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
  const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  const AUTH_TIMEOUT_MS = 4000;
  const LOOKUP_TIMEOUT_MS = 5000;
  const FETCH_TIMEOUT_MS = 10000;
  const SCRIPT_TIMEOUT_MS = 10000;
  const PUSH_VERIFY_TIMEOUT_MS = 4000;

  const FOCUSABLE_SEL = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function withTimeout(promise, ms, label) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label + ' timed out')), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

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
    if (labels.some((lbl) => !lbl || lbl.length > 63 || lbl.startsWith('-') || lbl.endsWith('-') || !/^[a-z0-9-]+$/i.test(lbl))) return null;
    if (labels[labels.length - 1].length < 2) return null;
    if (input && typeof input.checkValidity === 'function') {
      input.value = email;
      if (!input.checkValidity()) return null;
    }
    return email;
  }

  function createScriptLoader(doc) {
    const inFlight = new Map();
    return function loadScript(src) {
      const existing = doc.querySelector(`script[src="${src}"][data-loaded="1"]`);
      if (existing) return Promise.resolve();
      if (inFlight.has(src)) return inFlight.get(src);

      const p = new Promise((resolve, reject) => {
        const stale = doc.querySelector(`script[src="${src}"]`);
        if (stale) stale.remove();

        const s = doc.createElement('script');
        s.src = src;
        let done = false;
        const finish = (err) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          inFlight.delete(src);
          if (err) {
            s.remove();
            reject(err);
          } else {
            s.dataset.loaded = '1';
            resolve();
          }
        };
        const timer = setTimeout(() => finish(new Error('Script load timeout: ' + src)), SCRIPT_TIMEOUT_MS);
        s.onload = () => finish(null);
        s.onerror = () => finish(new Error('Failed to load ' + src));
        doc.head.appendChild(s);
      });
      inFlight.set(src, p);
      return p;
    };
  }

  function createDrawer(doc) {
    const menuBtn = doc.getElementById('menuButton');
    const expandedMenu = doc.getElementById('expandedMenu');
    const menuCloseBtn = doc.getElementById('menuCloseBtn');
    const menuBackdrop = doc.getElementById('menuBackdrop');
    const dropdownBtn = doc.getElementById('freeResourcesDropdownBtn');
    const dropdownContent = doc.getElementById('freeResourcesDropdownContent');
    const bgRegions = [
      doc.querySelector('.skip-link'),
      doc.getElementById('siteHeader'),
      doc.getElementById('mainContent'),
      doc.getElementById('siteFooter'),
      doc.getElementById('cta-footer')
    ].filter(Boolean);
    const savedInert = new WeakMap();

    const openMenu = () => {
      if (expandedMenu) {
        expandedMenu.removeAttribute('inert');
        expandedMenu.classList.add('active');
      }
      bgRegions.forEach((el) => {
        savedInert.set(el, el.hasAttribute('inert'));
        el.setAttribute('inert', '');
      });
      if (menuBtn) menuBtn.setAttribute('aria-expanded', 'true');
      if (menuBackdrop) menuBackdrop.classList.add('active');
      doc.body.style.overflow = 'hidden';
      menuCloseBtn?.focus();
    };

    const closeMenu = (restoreFocus = true) => {
      if (expandedMenu) {
        expandedMenu.classList.remove('active');
        expandedMenu.setAttribute('inert', '');
      }
      bgRegions.forEach((el) => {
        if (!savedInert.get(el)) el.removeAttribute('inert');
      });
      if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
      if (menuBackdrop) menuBackdrop.classList.remove('active');
      doc.body.style.overflow = '';
      if (restoreFocus) menuBtn?.focus();
    };

    const onCloseClick = () => closeMenu(true);
    const onKeyDown = (e) => {
      if (!expandedMenu?.classList.contains('active')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu(true);
        return;
      }
      if (e.key === 'Tab') {
        const focusables = [...expandedMenu.querySelectorAll(FOCUSABLE_SEL)].filter(
          (el) => !el.closest('[hidden]') && el.offsetParent !== null
        );
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && doc.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && doc.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    const onDropdown = (e) => {
      e.preventDefault();
      const willOpen = dropdownContent.hidden;
      dropdownContent.hidden = !willOpen;
      dropdownBtn.setAttribute('aria-expanded', String(willOpen));
    };

    menuBtn?.addEventListener('click', openMenu);
    menuCloseBtn?.addEventListener('click', onCloseClick);
    menuBackdrop?.addEventListener('click', onCloseClick);
    doc.addEventListener('keydown', onKeyDown);
    if (dropdownBtn && dropdownContent) dropdownBtn.addEventListener('click', onDropdown);

    return {
      openMenu,
      closeMenu,
      destroy: () => {
        if (expandedMenu?.classList.contains('active')) closeMenu(false);
        menuBtn?.removeEventListener('click', openMenu);
        menuCloseBtn?.removeEventListener('click', onCloseClick);
        menuBackdrop?.removeEventListener('click', onCloseClick);
        doc.removeEventListener('keydown', onKeyDown);
        dropdownBtn?.removeEventListener('click', onDropdown);
      }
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
    if (faqRoot) faqRoot.style.setProperty('--n', String(visibleFaqs.length));
  }

  function init(doc, deps = {}) {
    const win = deps.win || doc.defaultView || root;
    if (!doc || !doc.body) return null;
    if (doc.documentElement.dataset.waitlistInit === '1') return null;

    doc.documentElement.dataset.waitlistInit = '1';
    doc.documentElement.dataset.enrolledOwner = 'controller';
    doc.documentElement.classList.remove('wl-pending', 'wl-failed');

    const drawer = createDrawer(doc);

    const topic = doc.body.getAttribute('data-notify-topic') || 'fresher-program-notify';
    const programKey = doc.body.getAttribute('data-program') || 'fresher';
    const dbTopic = 'ca-fresher';
    const emailCachePrefix = `msc_waitlist_v4_${topic}_`;
    const pushCacheKey = `msc_waitlist_push_v4_${topic}`;
    const authTimeoutMs = typeof deps.authTimeoutMs === 'number' ? deps.authTimeoutMs : AUTH_TIMEOUT_MS;

    let storage = null;
    try {
      storage = deps.storage !== undefined ? deps.storage : win.localStorage;
    } catch (_) {
      storage = null;
    }

    const fetchImpl = deps.fetch || (typeof win.fetch === 'function' ? win.fetch.bind(win) : null);
    const reloadPage = deps.reload || (() => { if (typeof win.location?.reload === 'function') win.location.reload(); });
    const loadScript = deps.loadScript || createScriptLoader(doc);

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
    const pushBtn = doc.getElementById('enableBrowserAlertsBtn');
    const changeEmailBtn = doc.getElementById('changeWaitlistEmailBtn');
    const allTriggers = [...doc.querySelectorAll('.js-notify-btn')];

    const isEnrolled = () => doc.documentElement.classList.contains('msc-enrolled');
    const prefersReducedMotion = () => Boolean(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const getClient = () => ('supabaseClient' in deps ? deps.supabaseClient : (win.supabaseClient || (typeof win.getSupabaseClient === 'function' ? win.getSupabaseClient() : null)));
    const getWaitlistHelper = () => ('waitlistHelper' in deps ? deps.waitlistHelper : (win.MSCWaitlist || null));

    const emailDepsAvailable = Boolean(getClient() && getWaitlistHelper());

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

    let destroyed = false;
    let suspended = false;
    let restoreLock = false;
    let authRevision = 0;
    let bootRevision = 0;
    let bootSessionResolved = false;
    let scopeGen = 0;
    let emailOpGen = 0;
    let pushOpGen = 0;
    let opCounter = 0;
    let activeEmailOpId = 0;
    let activePushOpId = 0;
    let enrollmentChecking = false;
    let pendingBootEnrollPromise = null;
    let activeScope = 'anon';
    let sessionEmail = null;
    let pendingAuthScope = null;
    let pendingAuthEmail = null;
    let confirmedEmail = null;
    let confirmedWaitlistKey = null;
    let pushState = 'absent';
    let emailDirty = false;
    let userActedEmail = false;
    let authSub = null;
    let enrollObs = null;
    let toastTimer = null;

    // Separate channel status models so email & push outcomes never overwrite each other
    let emailStatus = { msg: '', state: 'info', userInitiated: false };
    let pushStatus = { msg: '', state: 'info', userInitiated: false };

    // Per-channel AbortControllers for targeted cancellation on auth switch, enrollment, pagehide, and destroy
    const emailControllers = new Set();
    const enrollControllers = new Set();
    const pushControllers = new Set();

    const isEmailBusy = () => activeEmailOpId !== 0;
    const isPushBusy = () => activePushOpId !== 0;
    const isBusy = () => isEmailBusy() || isPushBusy() || enrollmentChecking || restoreLock;

    function createAbortController(bucket) {
      const AC = win.AbortController || (typeof AbortController !== 'undefined' ? AbortController : null);
      if (!AC) return null;
      const ctrl = new AC();
      bucket.add(ctrl);
      return ctrl;
    }

    function releaseAbortController(bucket, ctrl) {
      if (ctrl) bucket.delete(ctrl);
    }

    function abortBucket(bucket) {
      bucket.forEach((ctrl) => {
        try { ctrl.abort(); } catch (_) {}
      });
      bucket.clear();
    }

    function abortAllFetches() {
      abortBucket(emailControllers);
      abortBucket(enrollControllers);
      abortBucket(pushControllers);
    }

    function runWithCancellableTimeout(bucket, fn, ms, label) {
      const ctrl = createAbortController(bucket);
      let timer = null;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
          try { ctrl?.abort(); } catch (_) {}
          reject(new Error(label + ' timed out'));
        }, ms);
      });
      return Promise.race([Promise.resolve().then(() => fn(ctrl?.signal)), timeout]).finally(() => {
        clearTimeout(timer);
        releaseAbortController(bucket, ctrl);
      });
    }

    function paintAuthUI(session) {
      if (destroyed) return;
      const authContainer = doc.querySelector('.auth-buttons-container');
      const lmsNavLink = doc.getElementById('lms-nav-link');
      if (session?.user) {
        if (lmsNavLink) lmsNavLink.style.display = 'flex';
        if (authContainer) {
          authContainer.innerHTML = `<a href="/profile.html" class="auth-icon-btn" title="Profile" aria-label="Profile"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></a>`;
        }
      } else {
        if (lmsNavLink) lmsNavLink.style.display = 'none';
        if (authContainer) {
          authContainer.innerHTML = `<a href="/login.html" class="auth-icon-btn" title="Log in" aria-label="Log in"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" x2="3" y1="12" y2="12"/></svg></a>`;
        }
      }
    }

    function renderStatus() {
      if (destroyed || !statusEl || isEnrolled()) return;
      const parts = [];
      if (emailStatus.msg) parts.push(emailStatus.msg);
      if (pushStatus.msg && pushStatus.msg !== emailStatus.msg) parts.push(pushStatus.msg);
      statusEl.textContent = parts.join(' ');
      if (emailStatus.state === 'error' || pushStatus.state === 'error') {
        statusEl.dataset.state = 'error';
      } else if (emailStatus.state === 'success' || pushStatus.state === 'success') {
        statusEl.dataset.state = 'success';
      } else {
        statusEl.dataset.state = 'info';
      }
    }

    function setEmailStatus(msg, state = 'info', userInitiated = false) {
      emailStatus = { msg, state, userInitiated };
      renderStatus();
    }

    function setPushStatus(msg, state = 'info', userInitiated = false) {
      pushStatus = { msg, state, userInitiated };
      renderStatus();
    }

    function clearAllStatuses() {
      emailStatus = { msg: '', state: 'info', userInitiated: false };
      pushStatus = { msg: '', state: 'info', userInitiated: false };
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
      clearTimeout(toastTimer);
      toastTimer = null;
      if (toastEl) {
        toastEl.className = 'notify-status';
        toastEl.textContent = '';
      }
    }

    function showToast(msg, type = 'info') {
      if (destroyed || suspended || isEnrolled() || !toastEl) return;
      toastEl.textContent = msg;
      toastEl.className = `notify-status notify-status--${type} show`;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        clearToast();
      }, 4500);
    }

    function hasActiveDraftDifferentFromConfirmed() {
      if (!emailDirty || !emailInput) return false;
      const draft = String(emailInput.value || '').trim().toLowerCase();
      return draft !== (confirmedEmail || '');
    }

    function paintWaitlistState() {
      if (destroyed || isEnrolled()) return;
      const focusedEl = doc.activeElement;
      const wasFormVisible = Boolean(emailForm && !emailForm.hidden);
      const hadFormFocus = Boolean(focusedEl && emailForm?.contains(focusedEl));
      const wasPushVisible = Boolean(pushBtn && !pushBtn.hidden);
      const hadPushFocus = Boolean(focusedEl && focusedEl === pushBtn);

      const emailSaved = Boolean(confirmedEmail);
      const pushSaved = pushState === 'confirmed';
      const emailLocked = !emailDepsAvailable || isEmailBusy() || enrollmentChecking || restoreLock;
      const pushLocked = isPushBusy() || enrollmentChecking || restoreLock;
      const keepFormForDraft = hasActiveDraftDifferentFromConfirmed();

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
        btn.classList.toggle('is-confirmed', emailSaved);
        btn.disabled = !emailDepsAvailable || (emailLocked && btn !== focusedEl);
        if (emailLocked || emailSaved) btn.setAttribute('aria-disabled', 'true');
        else btn.removeAttribute('aria-disabled');
        if (emailSaved) {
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
      if (changeEmailBtn) {
        changeEmailBtn.hidden = !emailDepsAvailable || !emailSaved || keepFormForDraft;
        changeEmailBtn.disabled = emailLocked;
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

      // Unconditional WCAG 2.4.3/2.4.7 focus recovery whenever an actively focused control transitions to hidden
      if (wasFormVisible && hideFormNow && hadFormFocus) {
        if (changeEmailBtn && !changeEmailBtn.hidden && !changeEmailBtn.disabled) {
          changeEmailBtn.focus({ preventScroll: true });
        } else if (statusEl) {
          statusEl.focus({ preventScroll: true });
        }
      } else if (wasPushVisible && hidePushNow && hadPushFocus) {
        if (changeEmailBtn && !changeEmailBtn.hidden && !changeEmailBtn.disabled) {
          changeEmailBtn.focus({ preventScroll: true });
        } else if (emailInput && emailForm && !emailForm.hidden) {
          emailInput.focus({ preventScroll: true });
        } else if (statusEl) {
          statusEl.focus({ preventScroll: true });
        }
      }
    }

    function beginEmailOp(activeBtn) {
      const id = ++opCounter;
      activeEmailOpId = id;
      allTriggers.forEach((btn) => {
        if (btn === activeBtn) {
          btn.disabled = false;
          btn.setAttribute('aria-disabled', 'true');
          const isCompact = btn.id === 'headerNotifyBtn' || btn.id === 'notifyMeFooterBtn';
          btn.innerHTML = isCompact ? '<span class="notify-footer-text">Saving…</span>' : '<span>Saving…</span>';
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

    function buildEmailConfirmedMessage(alreadySaved = false) {
      if (!confirmedEmail) return '';
      const isSignedInOwnEmail = Boolean(sessionEmail && confirmedEmail === sessionEmail);
      if (alreadySaved && isSignedInOwnEmail) {
        return `This email (${confirmedEmail}) is already on the waitlist. We’ll email you when registration opens.`;
      }
      return `Saved. We’ll email ${confirmedEmail} when registration opens.`;
    }

    function buildPushConfirmedMessage() {
      return confirmedEmail
        ? 'Browser alerts are also on.'
        : 'Browser alerts enabled. Leave your email too if you’d like an email reminder.';
    }

    function focusEmailForm(note, state = 'info', userInitiated = false) {
      if (destroyed || isEnrolled()) return;
      if (!emailDepsAvailable) {
        const mailtoLink = fallbackNote?.querySelector('a[href^="mailto:"]');
        if (note) setPushStatus(note, state, userInitiated);
        if (mailtoLink) {
          mailtoLink.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
          mailtoLink.focus({ preventScroll: true });
        }
        return;
      }
      if (emailForm) emailForm.hidden = false;
      if (changeEmailBtn) changeEmailBtn.hidden = true;
      if (note) setEmailStatus(note, state, userInitiated);
      if (emailInput) {
        emailInput.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
        emailInput.focus({ preventScroll: true });
      }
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

    async function subscribeTopicToken(fcmToken, isStillValid) {
      if (!isStillValid()) return { ok: false, reason: 'cancelled' };
      if (!fetchImpl) return { ok: false, reason: 'no-fetch' };
      const controller = createAbortController(pushControllers);
      const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null;
      try {
        const res = await fetchImpl(MANAGE_TOPIC_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: fcmToken, topic, action: 'subscribe' }),
          signal: controller ? controller.signal : undefined
        });
        if (!isStillValid()) return { ok: false, reason: 'cancelled' };
        const body = await res.json().catch(() => null);
        if (!isStillValid()) return { ok: false, reason: 'cancelled' };
        if (res.ok && body && body.success === true) {
          return { ok: true, tokenHash: hashToken(fcmToken) };
        }
        return { ok: false, reason: 'server-rejected' };
      } finally {
        if (timer) clearTimeout(timer);
        releaseAbortController(pushControllers, controller);
      }
    }

    async function subscribeBrowserPush(isStillValid) {
      if (!isStillValid()) return { ok: false, reason: 'cancelled' };
      if (typeof win.Notification === 'undefined' || !win.navigator || !('serviceWorker' in win.navigator)) {
        return { ok: false, reason: 'unsupported' };
      }
      const permission = await Promise.resolve(win.Notification.requestPermission());
      if (!isStillValid()) return { ok: false, reason: 'cancelled' };
      if (permission !== 'granted') return { ok: false, reason: permission };

      const fb = await ensureFirebase();
      if (!isStillValid()) return { ok: false, reason: 'cancelled' };
      if (!fb.apps.length) fb.initializeApp(FIREBASE_CONFIG);
      const swReg = await withTimeout(win.navigator.serviceWorker.register('/firebase-messaging-sw.js'), FETCH_TIMEOUT_MS, 'Service worker registration');
      if (!isStillValid()) return { ok: false, reason: 'cancelled' };
      const messaging = fb.messaging();
      const fcmToken = await withTimeout(
        messaging.getToken({ vapidKey: VAPID_KEY, serviceWorkerRegistration: swReg }),
        FETCH_TIMEOUT_MS,
        'FCM token'
      );
      if (!isStillValid()) return { ok: false, reason: 'cancelled' };
      if (!fcmToken) return { ok: false, reason: 'no-token' };
      return await subscribeTopicToken(fcmToken, isStillValid);
    }

    async function handleEmailSubmit(e) {
      if (e) e.preventDefault();
      if (destroyed || suspended || !emailDepsAvailable || isEmailBusy() || enrollmentChecking || restoreLock || isEnrolled()) return;

      const email = validateEmail(emailInput, emailInput?.value);
      if (!email) {
        setEmailValidationError('Please enter a valid email address.');
        emailInput?.focus({ preventScroll: true });
        return;
      }

      clearEmailValidationError();
      userActedEmail = true;
      const initiatingScope = activeScope;
      const wasSettledAuth = bootSessionResolved && activeScope !== 'anon';
      const myScopeGen = scopeGen;
      const myEmailGen = ++emailOpGen;
      const opId = beginEmailOp(emailSubmitBtn);
      setEmailStatus('Saving your email…', 'info', true);

      try {
        // Wait for an active signed-in boot enrollment check before writing to DB (preserves draft; prevents enrolled user joining waitlist)
        if (pendingBootEnrollPromise && pendingAuthScope && pendingAuthScope !== 'anon') {
          await pendingBootEnrollPromise;
          if (destroyed || suspended || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || isEnrolled()) return;
        }

        const client = getClient();
        const helper = getWaitlistHelper();
        if (!client || !helper) throw new Error('Waitlist client unavailable');

        const isAuthMatch = Boolean(sessionEmail && sessionEmail.toLowerCase() === email);
        const existingCache = wasSettledAuth ? readUserEmailCache(initiatingScope) : null;
        const reuseKey = (existingCache && existingCache.email === email && existingCache.waitlistKey) ? existingCache.waitlistKey : undefined;
        const result = await runWithCancellableTimeout(
          emailControllers,
          (signal) => (isAuthMatch
            ? helper.joinSignedIn(client, dbTopic, email, reuseKey, signal)
            : helper.joinEmail(client, dbTopic, email, reuseKey, signal)),
          FETCH_TIMEOUT_MS,
          'Waitlist signup'
        );

        if (destroyed || suspended || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || enrollmentChecking || restoreLock || isEnrolled()) return;

        if (result && result.ok === true) {
          confirmedEmail = result.email || email;
          confirmedWaitlistKey = result.key !== undefined ? result.key : (reuseKey || null);
          emailDirty = false;
          // Persist ONLY when submitted under the same settled signed-in account AND either matches account email or holds a private key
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
          setEmailStatus(msg, 'success', true);
          if (pushState === 'confirmed') setPushStatus(buildPushConfirmedMessage(), 'success', false);
          showToast(msg, 'success');
        } else {
          const errMsg = 'Couldn’t save your email. Select “Save email” to try again, or email padam@mystudentclub.com.';
          setEmailStatus(errMsg, 'error', true);
          showToast('Couldn’t save your email. Select “Save email” to try again.', 'error');
        }
      } catch (err) {
        if (destroyed || suspended || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || enrollmentChecking || restoreLock || isEnrolled()) return;
        console.error('Waitlist email error:', err);
        setEmailStatus('Couldn’t save your email. Select “Save email” to try again, or email padam@mystudentclub.com.', 'error', true);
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
      setPushStatus('Requesting browser alert permission…', 'info', true);

      try {
        const pushRes = await subscribeBrowserPush(isStillValid);
        if (!isStillValid()) return;

        if (pushRes && pushRes.ok === true) {
          pushState = 'confirmed';
          writePushCache({
            pushConfirmed: true,
            pushTokenHash: pushRes.tokenHash
          });
          const msg = buildPushConfirmedMessage();
          setPushStatus(msg, 'success', true);
          showToast(confirmedEmail ? 'Browser alerts enabled.' : msg, 'success');
        } else if (confirmedEmail) {
          setPushStatus('Browser alerts could not start here.', 'info', true);
          showToast('Browser alerts could not start. Your email is still saved.', 'info');
        } else if (emailDepsAvailable) {
          const reasonMsg = pushRes.reason === 'denied'
            ? 'Browser alerts are blocked in your settings. Enter your email to join the waitlist instead.'
            : 'Browser alerts could not start here. Enter your email to join the waitlist instead.';
          setPushStatus('', 'info', false);
          focusEmailForm(reasonMsg, 'info', true);
        } else {
          const fallbackMsg = pushRes.reason === 'denied'
            ? 'Browser alerts are blocked in your settings. Use the email link below to join the waitlist.'
            : 'Browser alerts could not start here. Use the email link below to join the waitlist.';
          focusEmailForm(fallbackMsg, 'info', true);
        }
      } catch (err) {
        if (!isStillValid()) return;
        console.error('Waitlist push error:', err);
        if (confirmedEmail) {
          setPushStatus('Browser alerts could not start here.', 'info', true);
        } else if (emailDepsAvailable) {
          setPushStatus('', 'info', false);
          focusEmailForm('Browser alerts could not start here. Enter your email to join the waitlist instead.', 'info', true);
        } else {
          focusEmailForm('Browser alerts could not start here. Use the email link below to join the waitlist.', 'info', true);
        }
      } finally {
        releasePushOp(opId);
      }
    }

    async function handleTriggerClick(triggerBtn) {
      if (destroyed || suspended || !emailDepsAvailable || isEmailBusy() || enrollmentChecking || restoreLock || isEnrolled() || confirmedEmail) return;

      const inputVal = String(emailInput?.value || '').trim().toLowerCase();
      if (sessionEmail && (!emailDirty || inputVal === sessionEmail)) {
        clearEmailValidationError();
        userActedEmail = true;
        const initiatingScope = activeScope;
        const myScopeGen = scopeGen;
        const myEmailGen = ++emailOpGen;
        const opId = beginEmailOp(triggerBtn);
        setEmailStatus('Adding you to the waitlist…', 'info', true);
        try {
          if (pendingBootEnrollPromise && pendingAuthScope && pendingAuthScope !== 'anon') {
            await pendingBootEnrollPromise;
            if (destroyed || suspended || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || isEnrolled()) return;
          }
          const client = getClient();
          const helper = getWaitlistHelper();
          if (!client || !helper) throw new Error('Waitlist client unavailable');
          const existingCache = readUserEmailCache(initiatingScope);
          const reuseKey = (existingCache && existingCache.email === sessionEmail && existingCache.waitlistKey) ? existingCache.waitlistKey : undefined;
          const res = await runWithCancellableTimeout(
            emailControllers,
            (signal) => helper.joinSignedIn(client, dbTopic, sessionEmail, reuseKey, signal),
            FETCH_TIMEOUT_MS,
            'Waitlist signup'
          );
          if (destroyed || suspended || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || enrollmentChecking || restoreLock || isEnrolled()) return;
          if (res && res.ok === true) {
            confirmedEmail = sessionEmail;
            confirmedWaitlistKey = res.key !== undefined ? res.key : (reuseKey || null);
            writeUserEmailCache(activeScope, {
              emailConfirmed: true,
              email: confirmedEmail,
              isAccountEmail: true,
              waitlistKey: confirmedWaitlistKey
            });
            const msg = buildEmailConfirmedMessage(res.status === 'already-saved');
            setEmailStatus(msg, 'success', true);
            if (pushState === 'confirmed') setPushStatus(buildPushConfirmedMessage(), 'success', false);
            showToast(msg, 'success');
          } else {
            showToast('Couldn’t save your email. Select “Save email” to try again.', 'error');
            focusEmailForm('Couldn’t save your email. Select “Save email” to try again, or email padam@mystudentclub.com.', 'error', true);
          }
        } catch (err) {
          if (destroyed || suspended || myScopeGen !== scopeGen || myEmailGen !== emailOpGen || enrollmentChecking || restoreLock || isEnrolled()) return;
          console.error('Waitlist signed-in error:', err);
          showToast('Couldn’t save your email. Select “Save email” to try again.', 'error');
          focusEmailForm('Couldn’t save your email. Select “Save email” to try again, or email padam@mystudentclub.com.', 'error', true);
        } finally {
          releaseEmailOp(opId);
        }
        return;
      }

      focusEmailForm('Enter your email and we’ll let you know when registration opens.', 'info', false);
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
        if (!pushStatus.userInitiated) setPushStatus(buildPushConfirmedMessage(), 'success', false);
      } else if (verified === 'absent') {
        pushState = 'absent';
        clearPushCache();
        paintWaitlistState();
        if (!pushStatus.userInitiated) setPushStatus('', 'info', false);
      }
    }

    // Slow-network resilient enrollment lookup with clean timeout handle disposal & late enrollment recovery
    async function checkUserEnrolled(client, userId, myRev, expectedEmail) {
      if (!client || !userId) return 'not-enrolled';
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

      const waitForEnrolledApi = () => {
        if (win.MSCProgramEnrolled) return Promise.resolve(win.MSCProgramEnrolled);
        return new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(t);
            doc.removeEventListener('DOMContentLoaded', finish);
            resolve(win.MSCProgramEnrolled || null);
          };
          const t = setTimeout(finish, 0);
          if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', finish, { once: true });
        });
      };

      const evaluate = (res) => {
        const enrolledApi = win.MSCProgramEnrolled;
        if (!enrolledApi || typeof enrolledApi.isEnrolled !== 'function') return 'unknown';
        if (!res || res.error) return 'unknown';
        return enrolledApi.isEnrolled(res.data, programKey) ? 'enrolled' : 'not-enrolled';
      };

      let settled = false;
      let timer = null;
      const timeoutP = new Promise((resolve) => {
        timer = setTimeout(() => resolve({ __timedOut: true }), authTimeoutMs);
      });

      query.then(async (res) => {
        releaseAbortController(enrollControllers, controller);
        if (!settled) return;
        if (destroyed || suspended || myRev !== authRevision || isEnrolled()) return;
        const curUser = pendingAuthScope ?? activeScope;
        if (curUser !== userId) return;
        if (!win.MSCProgramEnrolled) await waitForEnrolledApi();
        if (destroyed || suspended || myRev !== authRevision || isEnrolled()) return;
        if ((pendingAuthScope ?? activeScope) !== userId) return;
        if (evaluate(res) === 'enrolled') {
          activeScope = userId;
          sessionEmail = expectedEmail || sessionEmail;
          pendingAuthScope = null;
          pendingAuthEmail = null;
          restoreLock = false;
          abortBucket(emailControllers);
          win.MSCProgramEnrolled?.showEnrolled?.(doc, programKey);
        }
      }).catch(() => {
        releaseAbortController(enrollControllers, controller);
      });

      try {
        const winner = await Promise.race([query, timeoutP]);
        settled = true;
        clearTimeout(timer);
        if (winner && winner.__timedOut) return 'unknown';
        if (!win.MSCProgramEnrolled) await waitForEnrolledApi();
        if (destroyed || suspended || myRev !== authRevision || isEnrolled()) return 'unknown';
        return evaluate(winner);
      } catch (_) {
        settled = true;
        clearTimeout(timer);
        releaseAbortController(enrollControllers, controller);
        return 'unknown';
      }
    }

    async function hydrateEmailForScope(session, isInitialBoot = false) {
      if (destroyed || suspended || isEnrolled()) return;
      const nextScope = session?.user?.id || 'anon';
      const nextEmail = session?.user?.email ? String(session.user.email).trim().toLowerCase() : null;

      // Never clobber an active user submission during initial boot — and NEVER promote a pre-boot anonymous email into account localStorage!
      if (isInitialBoot && (userActedEmail || isEmailBusy())) {
        activeScope = nextScope;
        sessionEmail = nextEmail;
        pendingAuthScope = null;
        pendingAuthEmail = null;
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

      if (!emailDirty && emailInput) {
        emailInput.value = sessionEmail || '';
      }

      const cached = readUserEmailCache(nextScope);
      const cachedIsCustom = Boolean(cached && cached.email && sessionEmail && cached.email !== sessionEmail);
      // Only restore custom-email cache when it carries a verifiable private key (never keyless custom cache)
      if (cached && cached.emailConfirmed && cached.email && (!cachedIsCustom || cached.waitlistKey)) {
        confirmedEmail = cached.email;
        confirmedWaitlistKey = cached.waitlistKey || null;
      }

      paintWaitlistState();
      if (!emailStatus.userInitiated) {
        if (confirmedEmail) {
          setEmailStatus(buildEmailConfirmedMessage(false), 'success', false);
        } else {
          setEmailStatus('', 'info', false);
        }
      }

      if (nextScope === 'anon' || !emailDepsAvailable) return;

      const client = getClient();
      const helper = getWaitlistHelper();
      if (!client || !helper || typeof helper.lookupState !== 'function') return;

      // Never verify a keyless custom email against an account-only (null key) lookup
      const useCustomKey = Boolean(cachedIsCustom && cached?.waitlistKey);
      const targetEmail = useCustomKey ? cached.email : sessionEmail;
      if (!targetEmail) return;
      const lookupKey = useCustomKey ? cached.waitlistKey : (cached && !cachedIsCustom ? (cached.waitlistKey || null) : null);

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
        writeUserEmailCache(nextScope, {
          emailConfirmed: true,
          email: confirmedEmail,
          isAccountEmail: !useCustomKey,
          waitlistKey: confirmedWaitlistKey
        });
        paintWaitlistState();
        if (!emailStatus.userInitiated) setEmailStatus(buildEmailConfirmedMessage(false), 'success', false);
      } else if (state === 'absent') {
        confirmedEmail = null;
        confirmedWaitlistKey = null;
        clearUserEmailCache(nextScope);
        paintWaitlistState();
        if (!emailStatus.userInitiated) setEmailStatus('', 'info', false);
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
        const enrollP = checkUserEnrolled(client, session.user.id, myRev, nextMail);
        pendingBootEnrollPromise = enrollP;
        const enrollState = await enrollP;
        if (pendingBootEnrollPromise === enrollP) pendingBootEnrollPromise = null;
        if (destroyed || suspended || myRev !== authRevision) return;
        if (enrollState === 'enrolled') {
          // Commit resolved identity BEFORE showEnrolled() so later SIGNED_OUT reloads & same-user SIGNED_IN does NOT!
          activeScope = nextId;
          sessionEmail = nextMail;
          pendingAuthScope = null;
          pendingAuthEmail = null;
          restoreLock = false;
          abortBucket(emailControllers);
          win.MSCProgramEnrolled?.showEnrolled?.(doc, programKey);
          return;
        }
      }

      if (destroyed || suspended || myRev !== authRevision || isEnrolled()) return;
      restoreLock = false;
      if (fallbackNote && emailDepsAvailable) fallbackNote.hidden = true;
      await hydrateEmailForScope(session, isInitialBoot);
    }

    const triggerHandlers = [];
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

    const onInputChange = () => {
      emailDirty = true;
      clearEmailValidationError();
    };
    emailInput?.addEventListener('input', onInputChange);
    emailForm?.addEventListener('submit', handleEmailSubmit);

    const onPushBtn = (e) => {
      e.preventDefault();
      handlePushClick();
    };
    pushBtn?.addEventListener('click', onPushBtn);

    const onChangeEmail = () => {
      if (destroyed || suspended || !emailDepsAvailable || isEmailBusy() || enrollmentChecking || restoreLock || isEnrolled()) return;
      userActedEmail = true;
      clearEmailValidationError();
      emailOpGen++;
      const hadDraft = hasActiveDraftDifferentFromConfirmed();
      confirmedEmail = null;
      confirmedWaitlistKey = null;
      emailDirty = true;
      clearUserEmailCache(activeScope);
      if (emailInput && !hadDraft) emailInput.value = '';
      paintWaitlistState();
      focusEmailForm('Enter another email address to add to the waitlist. Your earlier email stays on the list.', 'info', true);
    };
    changeEmailBtn?.addEventListener('click', onChangeEmail);

    const MO = win.MutationObserver || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
    const syncEnrolledDom = () => {
      if (destroyed || !isEnrolled()) return;
      scopeGen++;
      emailOpGen++;
      activeEmailOpId = 0;
      enrollmentChecking = false;
      restoreLock = false;
      abortBucket(emailControllers);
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

        // Pre-boot startup events settle once via initial boot
        if (!bootSessionResolved && authRevision === bootRevision && (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')) {
          bootSessionResolved = true;
          settleSessionBoot(nextSession || null, bootRevision, true);
          return;
        }
        if (event === 'INITIAL_SESSION') return;

        const nextId = nextSession?.user?.id || 'anon';
        const nextMail = nextSession?.user?.email ? String(nextSession.user.email).trim().toLowerCase() : null;
        const effectiveScope = pendingAuthScope !== null ? pendingAuthScope : activeScope;
        const effectiveMail = pendingAuthScope !== null ? pendingAuthEmail : sessionEmail;

        if (event !== 'SIGNED_OUT' && nextId === effectiveScope && nextMail === effectiveMail) return;
        // Ignore redundant anonymous sign-outs ONLY after bootstrap has definitively settled
        if (event === 'SIGNED_OUT' && bootSessionResolved && effectiveScope === 'anon' && !pendingAuthScope) return;

        // Genuine identity change or sign-out: abort outgoing email/enrollment requests immediately & scrub PII
        const myRev = ++authRevision;
        bootSessionResolved = true;
        restoreLock = false;
        if (fallbackNote && emailDepsAvailable) fallbackNote.hidden = true;
        scopeGen++;
        emailOpGen++;
        activeEmailOpId = 0;
        pendingBootEnrollPromise = null;
        userActedEmail = false;
        emailDirty = false;
        pendingAuthScope = null;
        pendingAuthEmail = null;
        activeScope = nextId;
        sessionEmail = nextMail;
        confirmedEmail = null;
        confirmedWaitlistKey = null;
        win.__mscSession = nextSession || null;
        abortBucket(emailControllers);
        abortBucket(enrollControllers);
        clearToast();
        clearEmailValidationError();
        setEmailStatus('', 'info', false);
        if (emailInput) {
          emailInput.value = nextMail || '';
        }

        if (isEnrolled()) {
          reloadPage();
          return;
        }

        enrollmentChecking = Boolean(nextSession?.user?.id);
        paintAuthUI(nextSession || null);
        paintWaitlistState();

        (async () => {
          if (nextSession?.user?.id) {
            const enrollState = await checkUserEnrolled(sb, nextSession.user.id, myRev, nextMail);
            if (destroyed || suspended || myRev !== authRevision || activeScope !== nextId) return;
            enrollmentChecking = false;
            if (enrollState === 'enrolled') {
              abortBucket(emailControllers);
              win.MSCProgramEnrolled?.showEnrolled?.(doc, programKey);
              return;
            }
          }
          if (destroyed || suspended || myRev !== authRevision || activeScope !== nextId || isEnrolled()) return;
          await hydrateEmailForScope(nextSession || null, false);
        })();
      });
      authSub = subRes?.data?.subscription || null;
    }

    function runBootstrap({ isRestore = false } = {}) {
      const myBootRev = ++authRevision;
      bootRevision = myBootRev;
      bootSessionResolved = false;

      const client = getClient();
      return (async () => {
        if (!client || !client.auth || typeof client.auth.getSession !== 'function') {
          if (destroyed || suspended || myBootRev !== authRevision) return;
          bootSessionResolved = true;
          restoreLock = false;
          await hydrateEmailForScope(null, !isRestore);
          return;
        }

        const rawSessionP = Promise.resolve().then(() => client.auth.getSession());
        let timedOut = false;

        // Keep late session resolution alive so both initial boot & bfcache restore recover if network was slow
        rawSessionP.then((res) => {
          if (!timedOut) return;
          if (destroyed || suspended || myBootRev !== authRevision || bootSessionResolved) return;
          bootSessionResolved = true;
          settleSessionBoot(res?.data?.session || null, myBootRev, !isRestore);
        }).catch(() => { /* handled via timeout/catch fallback */ });

        try {
          const res = await withTimeout(rawSessionP, authTimeoutMs, 'Auth session');
          if (destroyed || suspended || myBootRev !== authRevision || bootSessionResolved) return;
          bootSessionResolved = true;
          await settleSessionBoot(res?.data?.session || null, myBootRev, !isRestore);
        } catch (_) {
          timedOut = true;
          if (destroyed || suspended || myBootRev !== authRevision || bootSessionResolved) return;
          if (isRestore) {
            // Keep restoreLock active until session reconciles or user refreshes/emails
            restoreLock = true;
            if (fallbackNote) fallbackNote.hidden = false;
            paintWaitlistState();
            setEmailStatus('Still checking your sign-in status. Refresh the page or email padam@mystudentclub.com to join.', 'info', false);
            return;
          }
          pendingAuthScope = null;
          pendingAuthEmail = null;
          win.__mscSession = null;
          paintAuthUI(null);
          await hydrateEmailForScope(null, true);
        }
      })();
    }

    const onPageHide = (e) => {
      if (destroyed) return;
      suspended = true;
      authRevision++;
      scopeGen++;
      emailOpGen++;
      pushOpGen++;
      activeEmailOpId = 0;
      activePushOpId = 0;
      enrollmentChecking = false;
      pendingBootEnrollPromise = null;
      pendingAuthScope = null;
      pendingAuthEmail = null;
      abortAllFetches();
      clearToast();

      if (e?.persisted) {
        restoreLock = true;
        activeScope = 'anon';
        sessionEmail = null;
        userActedEmail = false;
        emailDirty = false;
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

    const onPageShow = (e) => {
      if (destroyed || !e?.persisted) return;
      if (isEnrolled()) {
        reloadPage();
        return;
      }
      suspended = false;
      restoreLock = true;
      clearToast();
      paintWaitlistState();
      hydratePushState();
      runBootstrap({ isRestore: true });
    };

    win.addEventListener?.('pagehide', onPageHide);
    win.addEventListener?.('pageshow', onPageShow);

    const pushReady = hydratePushState();
    const authReady = runBootstrap({ isRestore: false });

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      suspended = false;
      restoreLock = false;
      authRevision++;
      scopeGen++;
      emailOpGen++;
      pushOpGen++;
      activeEmailOpId = 0;
      activePushOpId = 0;
      enrollmentChecking = false;
      pendingBootEnrollPromise = null;
      activeScope = 'anon';
      sessionEmail = null;
      pendingAuthScope = null;
      pendingAuthEmail = null;
      confirmedEmail = null;
      confirmedWaitlistKey = null;
      emailDirty = false;
      userActedEmail = false;
      abortAllFetches();
      clearToast();
      clearEmailValidationError();
      clearAllStatuses();
      if (statusEl) delete statusEl.dataset.state;
      drawer.destroy();
      triggerHandlers.forEach(([btn, fn]) => btn.removeEventListener('click', fn));
      emailInput?.removeEventListener('input', onInputChange);
      emailForm?.removeEventListener('submit', handleEmailSubmit);
      pushBtn?.removeEventListener('click', onPushBtn);
      changeEmailBtn?.removeEventListener('click', onChangeEmail);
      win.removeEventListener?.('pagehide', onPageHide);
      win.removeEventListener?.('pageshow', onPageShow);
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
      if (emailInput) {
        emailInput.value = '';
        emailInput.readOnly = false;
      }
      if (emailFieldset) emailFieldset.disabled = true;
      if (emailForm) emailForm.hidden = true;
      if (fallbackNote) fallbackNote.hidden = false;
      if (heroFallbackLink) heroFallbackLink.hidden = false;
      if (footerFallbackLink) footerFallbackLink.hidden = false;
      delete doc.documentElement.dataset.waitlistInit;
      delete doc.documentElement.dataset.emailReady;
      delete doc.documentElement.dataset.enrolledOwner;
    }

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
        destroyed,
        suspended,
        restoreLock,
        emailDepsAvailable,
        busy: isBusy(),
        emailBusy: isEmailBusy(),
        pushBusy: isPushBusy(),
        enrollmentChecking,
        activeScope,
        sessionEmail,
        confirmedEmail,
        confirmedWaitlistKey,
        confirmedPush: pushState === 'confirmed',
        pushState
      })
    };
  }

  return Object.freeze({ init, validateEmail, hashToken, applyEnrolledFaqCleanup });
});
