/**
 * MSC CA Fresher Program: Automail install page (/msc-ca-fresher-program/automail/).
 *
 * The page's words come from automail.json beside it (generated); this file draws the page from them and does three
 * jobs, all testable in node (tests/fresher-automail.test.cjs):
 *   1. config: turn the master Sheet's link in config.js into the "Make my copy" href, or keep the button disabled while
 *      it is the placeholder (a console line for the team, nothing on screen);
 *   2. device: phone mode on a touch-only device, laptop mode otherwise, however narrow the window;
 *   3. sharing: "Send this link to myself" (Web Share, else a mailto:) and "Copy link".
 *
 * Browser: window.MSCFresherAutomail.start(window). Node: require('./scripts/fresher-automail.js').
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MSCFresherAutomail = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DATA_URL = '/msc-ca-fresher-program/automail/automail.json';
  var PLACEHOLDER = 'PASTE-THE-COPY-LINK-HERE';
  var ID_RE = /^[A-Za-z0-9_-]{25,80}$/;
  var SHEET_URL_RE = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{25,80})(?:\/[A-Za-z]*)?(?:[?#][^\s"'<>]*)?$/;

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ------------------------------------------------------------------ config */

  function sheetIdFrom(value) {
    if (typeof value !== 'string') return '';
    var v = value.trim();
    if (ID_RE.test(v)) return v;
    var m = v.match(SHEET_URL_RE);
    return m ? m[1] : '';
  }
  function copyLinkFrom(value) {
    var id = sheetIdFrom(value);
    return id ? 'https://docs.google.com/spreadsheets/d/' + id + '/copy' : '';
  }
  function readConfig(cfg) {
    var raw = cfg && typeof cfg.copyLink === 'string' ? cfg.copyLink : '';
    if (!raw.trim() || raw.trim() === PLACEHOLDER) return { ready: false, href: '', reason: 'placeholder' };
    var href = copyLinkFrom(raw);
    return href ? { ready: true, href: href, reason: '' } : { ready: false, href: '', reason: 'invalid' };
  }
  function applyConfig(el, cfg, consoleLike) {
    var state = readConfig(cfg);
    if (!el) return state;
    if (state.ready) {
      el.setAttribute('href', state.href);
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener');
      el.removeAttribute('aria-disabled');
      el.removeAttribute('role');
    } else {
      el.removeAttribute('href');
      el.setAttribute('role', 'link');
      el.setAttribute('aria-disabled', 'true');
      if (consoleLike && typeof consoleLike.warn === 'function') {
        consoleLike.warn(state.reason === 'invalid'
          ? '[Automail] config.js copyLink is not a Google Sheets link or file ID, so "Make my copy" stays disabled.'
          : '[Automail] config.js has no master Sheet link yet, so "Make my copy" stays disabled.');
      }
    }
    return state;
  }

  /* ------------------------------------------------------------------ device */

  var TOUCH_ONLY = '(hover: none) and (pointer: coarse)';
  function detectMode(matches) {
    if (typeof matches !== 'function') return 'laptop';
    try { return matches(TOUCH_ONLY) ? 'phone' : 'laptop'; } catch (e) { return 'laptop'; }
  }

  /* ------------------------------------------------------------------ sharing */

  function pageUrl(canonicalHref, loc) {
    if (typeof canonicalHref === 'string' && /^https:\/\/[^\s]+$/.test(canonicalHref.trim())) return canonicalHref.trim();
    if (loc && loc.origin && loc.origin !== 'null' && typeof loc.pathname === 'string') return loc.origin + loc.pathname;
    return loc && typeof loc.href === 'string' ? loc.href.split('#')[0].split('?')[0] : '';
  }
  function mailEncode(s) { return encodeURIComponent(s).replace(/%0A/g, '%0D%0A'); }
  function mailtoHref(url, subject) { return 'mailto:?subject=' + mailEncode(subject) + '&body=' + mailEncode(url); }
  function sendToSelf(env) {
    var nav = env && env.nav;
    var fallback = function () { if (typeof env.openMailto === 'function') env.openMailto(mailtoHref(env.url, env.subject)); return 'mailto'; };
    var data = { title: 'Automail', url: env.url };
    var ok = nav && typeof nav.share === 'function';
    if (ok && typeof nav.canShare === 'function') { try { ok = nav.canShare(data); } catch (e) { ok = false; } }
    if (!ok) return Promise.resolve(fallback());
    var p;
    try { p = nav.share(data); } catch (e) { return Promise.resolve(fallback()); }
    return Promise.resolve(p).then(function () { return 'shared'; }, function (err) { return err && err.name === 'AbortError' ? 'cancelled' : fallback(); });
  }
  function copyLink(env) {
    var nav = env && env.nav;
    var legacy = function () { try { return typeof env.legacyCopy === 'function' && env.legacyCopy(env.url) ? 'copied' : 'failed'; } catch (e) { return 'failed'; } };
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      var p;
      try { p = nav.clipboard.writeText(env.url); } catch (e) { return Promise.resolve(legacy()); }
      return Promise.resolve(p).then(function () { return 'copied'; }, legacy);
    }
    return Promise.resolve(legacy());
  }

  /* ------------------------------------------------------------------ the page */

  function list(items) { return '<ul class="ticks">' + items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'; }

  function drawBoard(d) {
    var cls = { 'Replied': 'st-reply', 'Follow-up 1 sent': 'st-fu', 'Sent': 'st-applied', 'Queued': 'st-drafted' };
    return '<div class="mock m-board" role="img" aria-label="' + esc(d.label) + '"><div class="mb-head">' +
      '<img src="/articleship-program/shared/msc-symbol.svg" alt="" width="20" height="20"><span class="hand">' + esc(d.title) + '</span></div>' +
      '<div class="mb-tip">' + esc(d.tip) + '</div><table class="mb-table"><thead><tr>' + d.head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + d.rows.map(function (r) {
        return '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td><td><span class="st ' + (cls[r[2]] || '') + '">' + esc(r[2]) + '</span></td><td>' + esc(r[3]) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function drawCopy(d) {
    return '<div class="mock m-browser" role="img" aria-label="' + esc(d.label) + '"><div class="m-chrome"><span class="m-dots"><i></i><i></i><i></i></span>' +
      '<span class="m-url">' + esc(d.url) + '</span></div><div class="m-copy"><span class="m-file-ico" aria-hidden="true"></span>' +
      '<p>' + esc(d.q) + ' <b>' + esc(d.name) + '</b>?</p><span class="m-btn g-blue ring">' + esc(d.btn) + '</span></div></div>';
  }
  function drawAuth(a, c) {
    return '<div class="am-trio">' +
      '<figure class="am-pic"><div class="mock m-google" role="img" aria-label="' + esc(a.label) + '"><b class="mg-h">' + esc(a.h) + '</b>' +
      '<span class="m-bars"><i style="width:96%"></i><i style="width:70%"></i></span><span class="mg-link ring" data-n="1">' + esc(a.a) + '</span>' +
      '<span class="m-bars"><i style="width:88%"></i></span><span class="mg-link ring" data-n="2">' + esc(a.b) + '</span></div>' +
      '<figcaption><span class="pn">a</span>' + esc(a.cap) + '</figcaption></figure>' +
      '<figure class="am-pic"><div class="mock m-consent" role="img" aria-label="' + esc(c.label) + '"><b class="mc-h">' + esc(c.h) + '</b>' +
      '<span class="mc-pill"><span class="m-avatar tiny">D</span>' + esc(c.who) + '</span>' +
      '<span class="mc-row"><span class="m-box on"></span><span class="m-bars"><i style="width:84%"></i></span></span>' +
      '<span class="mc-row"><span class="m-box on"></span><span class="m-bars"><i style="width:72%"></i></span></span>' +
      '<span class="mc-row"><span class="m-box on"></span><span class="m-bars"><i style="width:78%"></i></span></span>' +
      '<span class="m-actions"><span class="m-btn g-blue ring">' + esc(c.btn) + '</span></span></div>' +
      '<figcaption><span class="pn">b</span>' + esc(c.cap) + '</figcaption></figure></div>';
  }
  function drawWeek(d) {
    var head = '<span class="wk wk-head"><span></span>' + d.days.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</span>';
    var row = '<span class="wk"><span class="wk-lab">' + esc(d.row) + '</span>' + d.days.map(function (x, i) { return '<i class="' + (i < 5 ? 'on' : 'off') + '"></i>'; }).join('') + '</span>';
    return '<div class="mock m-week" role="img" aria-label="' + esc(d.label) + '">' + head + row +
      '<span class="wk-day"><span class="wk-dots" aria-hidden="true"></span><span class="wk-times">' + d.times.map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('') + '</span></span></div>';
  }

  /** The page's HTML from automail.json. */
  function render(data) {
    var p = data.page;
    var D = p.drawings;
    var does = p.does.slice();
    var h = '<section class="am-hero" aria-labelledby="am-title"><div class="am-wrap am-hero-grid"><div class="am-hero-text">' +
      '<span class="tag">' + esc(p.tag) + '</span><h1 id="am-title">Auto<span class="u">mail</span></h1><p class="lead">' + esc(p.lead) + '</p>' +
      list(does) +
      '<div class="am-laptop-only am-cta"><a class="btn accent am-copy" id="make-copy" role="link" aria-disabled="true">' + esc(p.button) +
      '<span class="visually-hidden"> (opens in a new tab)</span></a></div>' +
      '<div class="am-phone-only am-phone card" id="phone-card"><h2 class="am-phone-h">' + esc(p.phone.h) + '</h2><p>' + esc(p.phone.p) + '</p>' +
      '<a class="btn accent block" id="send-link">' + esc(p.phone.send) + '</a><button class="link-btn am-copy-link" id="copy-link" type="button">' + esc(p.phone.copy) + '</button>' +
      '<p class="am-link-status" id="link-status" role="status" aria-live="polite"></p></div></div>' +
      '<figure class="am-pic am-hero-pic">' + drawBoard(D.board) + '</figure></div></section>';
    h += '<div class="am-wrap"><section class="am-sec am-before" aria-labelledby="h-before"><h2 id="h-before">' + esc(p.before.h) + '</h2>' + list(p.before.items) + '</section>';
    h += '<section class="am-sec" aria-labelledby="h-setup"><h2 id="h-setup">Set it up</h2><ol class="am-steps">';
    p.steps.forEach(function (s, i) {
      var extra = '';
      var pic = '';
      if (i === 0) pic = '<figure class="am-pic">' + drawCopy(D.copy) + '</figure>';
      if (i === 2) {
        extra = '<p class="muted">' + esc(s.muted) + '</p><dl class="am-perms">' + p.permissions.map(function (x) {
          return '<div class="am-perm"><dt>' + (x.google ? '“' + esc(x.see) + '”' : esc(x.see)) + '</dt><dd>' + esc(x.why) + '</dd></div>';
        }).join('') + '</dl>';
        pic = drawAuth(D.auth, D.consent);
      }
      if (i === 4) extra = [p.importLine, p.generatorLine].filter(Boolean).map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('');
      if (i !== 2 && s.muted) extra = '<p class="muted">' + esc(s.muted) + '</p>' + extra;
      h += '<li class="am-step' + (i === 2 ? ' am-step-wide' : '') + '" id="step-' + (i + 1) + '"><div class="am-step-text"><h3><span class="n" aria-hidden="true">' + (i + 1) +
        '</span> ' + esc(s.h) + '</h3><p>' + esc(s.p) + '</p>' + extra + '</div>' + pic + '</li>';
    });
    h += '</ol></section>';
    h += '<section class="am-sec am-week-sec" aria-labelledby="h-week"><h2 id="h-week">' + esc(p.week.h) + '</h2><div class="am-week-grid"><ul class="am-lines">' +
      p.week.items.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul><figure class="am-pic">' + drawWeek(D.week) + '</figure></div></section>';
    h += '<section class="am-sec" aria-labelledby="h-daily"><h2 id="h-daily">' + esc(p.daily.h) + '</h2>' + p.daily.items.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('') + '</section>';
    h += '<section class="am-sec" aria-labelledby="h-remove"><h2 id="h-remove">' + esc(p.remove.h) + '</h2><ol class="am-remove">' +
      p.remove.items.map(function (x, i) {
        return '<li>' + (i === 1 ? esc(x).replace('linked apps page', '<a href="' + esc(p.remove.link) + '" target="_blank" rel="noopener">linked apps page<span class="visually-hidden"> (opens in a new tab)</span></a>') : esc(x)) + '</li>';
      }).join('') + '</ol></section>';
    h += '<section class="am-sec sticky pink am-rule" aria-labelledby="h-rule"><h2 id="h-rule" class="label">' + esc(p.rule.h) + '</h2><p>' + esc(p.rule.p) + '</p></section></div>';
    return h;
  }

  function legacyCopyIn(doc) {
    return function (text) {
      var ta = doc.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px';
      doc.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = doc.execCommand('copy'); } catch (e) { ok = false; }
      doc.body.removeChild(ta);
      return ok;
    };
  }

  /** Draws the page into #am-app and wires it. Returns {mode, url}. */
  function mount(win, data) {
    var doc = win.document;
    var html = doc.documentElement;
    var app = doc.getElementById('am-app');
    app.innerHTML = render(data);
    html.classList.remove('no-js');
    html.classList.add('js');
    applyConfig(doc.getElementById('make-copy'), win.MSC_AUTOMAIL_CONFIG, win.console);
    var mm = typeof win.matchMedia === 'function' ? function (q) { return win.matchMedia(q).matches; } : null;
    html.setAttribute('data-mode', detectMode(mm));
    var canonical = doc.querySelector('link[rel="canonical"]');
    var url = pageUrl(canonical ? canonical.getAttribute('href') : '', win.location);
    var p = data.page.phone;
    var send = doc.getElementById('send-link');
    send.setAttribute('href', mailtoHref(url, p.subject));
    send.addEventListener('click', function (ev) {
      if (!(win.navigator && typeof win.navigator.share === 'function')) return;
      ev.preventDefault();
      sendToSelf({ nav: win.navigator, url: url, subject: p.subject, openMailto: function (href) { win.location.href = href; } });
    });
    var status = doc.getElementById('link-status');
    doc.getElementById('copy-link').addEventListener('click', function () {
      copyLink({ nav: win.navigator, url: url, legacyCopy: legacyCopyIn(doc) }).then(function (r) {
        status.textContent = r === 'copied' ? p.copied : url;
      });
    });
    return { mode: html.getAttribute('data-mode'), url: url };
  }

  function start(win) {
    var doc = win.document;
    var go = function () {
      return win.fetch(DATA_URL, { cache: 'no-cache' }).then(function (r) {
        if (!r.ok) throw new Error('automail.json ' + r.status);
        return r.json();
      }).then(function (data) { return mount(win, data); }).catch(function () {
        var app = doc.getElementById('am-app');
        if (app) app.innerHTML = '<div class="am-wrap"><p class="am-noscript">The page did not load. Check your connection and reload.</p></div>';
      });
    };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', go); else go();
  }

  return { DATA_URL: DATA_URL, PLACEHOLDER: PLACEHOLDER, TOUCH_ONLY: TOUCH_ONLY, sheetIdFrom: sheetIdFrom, copyLinkFrom: copyLinkFrom,
    readConfig: readConfig, applyConfig: applyConfig, detectMode: detectMode, pageUrl: pageUrl, mailtoHref: mailtoHref,
    sendToSelf: sendToSelf, copyLink: copyLink, render: render, mount: mount, start: start };
}));
