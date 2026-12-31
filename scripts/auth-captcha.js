// Cloudflare Turnstile tokens for the Supabase email forms (sign-up, log in, resend, password reset).
//
// SITE_KEY empty = off: nothing loads and the auth calls are exactly what they were. With a key, each auth call first
// asks for a fresh token (a token works once and for five minutes, so none is kept). Cloudflare's script loads only then.
// Most visitors see nothing; when Cloudflare wants a click, a small dialog opens over the page. If Turnstile is blocked or fails, the call goes out
// without a token and Supabase decides: it ignores tokens while its CAPTCHA switch is off, and refuses a missing one
// once it is on. The rule is enforced by Supabase, not by this file.
//
// The site key is public. The secret key goes only in Supabase (Authentication > Attack Protection), never here.
// Keep the copy on the other branch (master / mobile) the same, and the one in hiremsc's hirer-common.js.
(function (win, doc) {
  'use strict';
  const SITE_KEY = '';
  const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  const TIMEOUT_MS = 12000; // Loading plus the silent check. An interactive check waits for the visitor instead.
  const FAILED = 'We could not confirm that you are not a bot. Turn off any ad blocker or VPN for this site, refresh the page and try again.';
  const CLOSED = 'The security check was closed. Please try again.';

  let loading = null;
  function load() {
    if (win.turnstile) return Promise.resolve(win.turnstile);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const script = doc.createElement('script');
        script.src = SCRIPT_URL;
        script.async = true;
        script.onload = () => (win.turnstile ? resolve(win.turnstile) : reject(new Error('turnstile missing')));
        script.onerror = () => { script.remove(); reject(new Error('turnstile blocked')); };
        doc.head.appendChild(script);
      });
      loading.catch(() => { loading = null; }); // The next attempt loads it again.
    }
    return loading;
  }

  // The dialog is laid out but invisible until Cloudflare asks for a click, so the page looks the same for most people.
  function createDialog(onClose) {
    const overlay = doc.createElement('div');
    overlay.className = 'msc-captcha';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:8px;background:rgba(15,23,42,.55);visibility:hidden;pointer-events:none';
    const card = doc.createElement('div');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', 'Security check');
    card.tabIndex = -1;
    card.style.cssText = 'box-sizing:border-box;max-width:100%;padding:18px 10px 10px;border-radius:14px;background:#fff;color:#0f172a;text-align:center;font-family:inherit;font-size:15px;line-height:1.4;box-shadow:0 20px 50px rgba(15,23,42,.3);outline:none';
    const title = doc.createElement('p');
    title.textContent = 'One quick security check';
    title.style.cssText = 'margin:0 0 12px;color:#0f172a;font-size:15px;font-weight:600';
    const mount = doc.createElement('div');
    mount.style.cssText = 'display:flex;justify-content:center;min-height:65px';
    const close = doc.createElement('button');
    close.type = 'button';
    close.textContent = 'Cancel';
    close.style.cssText = 'margin-top:6px;padding:10px 18px;border:0;background:none;color:#475569;font:inherit;font-size:14px;cursor:pointer';
    close.addEventListener('click', onClose);
    // While it is shown the keyboard belongs to the dialog: first on window, so no menu or sheet behind it acts on a key.
    const onKey = (event) => {
      if (!shown) return;
      event.stopPropagation();
      if (event.key === 'Escape') onClose();
    };
    win.addEventListener('keydown', onKey, true);
    card.append(title, mount, close);
    overlay.append(card);
    doc.body.appendChild(overlay);
    const before = doc.activeElement;
    let shown = false;
    let behind = [];
    return {
      mount,
      show() {
        shown = true;
        overlay.style.visibility = 'visible';
        overlay.style.pointerEvents = 'auto';
        behind = [...doc.body.children].filter((el) => el !== overlay && !el.inert);
        behind.forEach((el) => { el.inert = true; }); // Tab stays in the dialog.
        card.focus({ preventScroll: true });
      },
      remove() {
        win.removeEventListener('keydown', onKey, true);
        behind.forEach((el) => { el.inert = false; });
        overlay.remove();
        if (shown && before && before.focus) before.focus({ preventScroll: true });
      },
    };
  }

  // Resolves a token, or undefined when Turnstile cannot give one. Rejects only when the visitor closes the dialog.
  function getToken(action) {
    if (!SITE_KEY) return Promise.resolve(undefined);
    return new Promise((resolve, reject) => {
      let done = false;
      let api = null;
      let widget;
      let dialog = null;
      const finish = (settle, value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { if (api && widget !== undefined) api.remove(widget); } catch (_) { /* Already gone. */ }
        if (dialog) dialog.remove();
        settle(value);
      };
      const giveUp = () => finish(resolve, undefined);
      const timer = setTimeout(giveUp, TIMEOUT_MS);
      load().then((turnstile) => {
        if (done) return;
        api = turnstile;
        dialog = createDialog(() => finish(reject, Object.assign(new Error(CLOSED), { code: 'captcha_closed' })));
        widget = turnstile.render(dialog.mount, {
          sitekey: SITE_KEY,
          action,
          theme: 'light',
          appearance: 'interaction-only',
          size: win.innerWidth < 340 ? 'compact' : 'normal',
          retry: 'never',
          'response-field': false,
          callback: (token) => finish(resolve, token),
          'error-callback': () => { giveUp(); return true; },
          'unsupported-callback': giveUp,
          'before-interactive-callback': () => { clearTimeout(timer); if (!done) dialog.show(); },
        });
      }).catch(giveUp);
    });
  }

  win.MSCAuthCaptcha = {
    enabled: Boolean(SITE_KEY),
    getToken,
    // Spread into the Supabase call's options: {} when there is no token, so the request is unchanged.
    async options(action) {
      const captchaToken = await getToken(action);
      return captchaToken ? { captchaToken } : {};
    },
    // The text to show for an auth error: Supabase's own CAPTCHA wording is not meant for visitors.
    message(error) {
      const text = String((error && error.message) || '');
      return (error && error.code === 'captcha_failed') || /captcha/i.test(text) ? FAILED : text;
    },
  };
})(window, document);
