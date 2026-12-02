/**
 * Network fallback for the Supabase endpoint.
 *
 * Some Indian ISPs (Airtel, Jio, ACT) filter *.supabase.co. auth.mystudentclub.com is a CNAME to
 * izsggdtdiacxdsjjncdq.supabase.co, so on those networks every login, job list and upload times out.
 * api.mystudentclub.com is a Cloudflare Worker that proxies the same Supabase project on our own domain.
 *
 * This script wraps window.fetch. Requests to https://auth.mystudentclub.com/... go there as before. If the
 * browser cannot reach that host, they are sent to https://api.mystudentclub.com/... instead. The client URL
 * and the session storage key do not change, so nobody is logged out and no page needs to know about it.
 *
 * How it decides (remembered in localStorage under msc_net_route, refreshed in the background every 10 min):
 *   1. First ever visit: one quick check of the primary host (4 s at most). Requests wait for that answer.
 *   2. After that: use the remembered route at once. Re-check in the background when it is older than 10 min.
 *   3. If a request fails to connect (TypeError), retry it once on the other host and remember that route.
 * Only connection failures are retried. HTTP errors (4xx/5xx) and aborted requests are never retried.
 *
 * Not covered: top-level redirects (Google sign-in on the web returns through the primary host), WebSockets.
 * Load this script BEFORE the Supabase library on every page.
 */
(function (global) {
  'use strict';
  if (!global || typeof global.fetch !== 'function' || global.__mscNetworkFallback) return;

  var PRIMARY = 'https://auth.mystudentclub.com';
  var BACKUP = 'https://api.mystudentclub.com';
  var PROBE_URL = PRIMARY + '/auth/v1/health';
  var PROBE_TIMEOUT_MS = 4000;
  var STALE_AFTER_MS = 10 * 60 * 1000;
  var STORAGE_KEY = 'msc_net_route';

  var realFetch = global.fetch.bind(global);
  var memory = null; // used when localStorage is blocked
  var probing = null;

  function readRoute() {
    var raw = null;
    try { raw = global.localStorage.getItem(STORAGE_KEY); } catch (_) { /* storage blocked */ }
    if (raw == null && memory) return memory;
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (parsed && (parsed.route === 'direct' || parsed.route === 'backup') && typeof parsed.at === 'number') return parsed;
    } catch (_) { /* corrupt value: treat as unknown */ }
    return null;
  }

  function writeRoute(route) {
    var value = { route: route, at: Date.now() };
    memory = value;
    try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch (_) { /* storage blocked */ }
  }

  // Any HTTP reply, even 401, proves the host is reachable. no-cors keeps this from depending on CORS headers.
  function probe() {
    if (probing) return probing;
    probing = new Promise(function (resolve) {
      var done = false;
      var ctl = typeof global.AbortController === 'function' ? new global.AbortController() : null;
      var timer = setTimeout(function () { finish('backup'); if (ctl) ctl.abort(); }, PROBE_TIMEOUT_MS);
      function finish(route) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(route);
      }
      realFetch(PROBE_URL, { method: 'GET', mode: 'no-cors', cache: 'no-store', signal: ctl ? ctl.signal : undefined })
        .then(function () { finish('direct'); }, function () { finish('backup'); });
    }).then(function (route) {
      writeRoute(route);
      probing = null;
      return route;
    });
    return probing;
  }

  function urlOf(input) {
    if (typeof input === 'string') return input;
    if (input && typeof input.href === 'string') return input.href; // URL object
    if (input && typeof input.url === 'string') return input.url; // Request
    return '';
  }

  function swapHost(url, from, to) {
    return to + url.slice(from.length);
  }

  function isRequest(input) {
    return typeof global.Request === 'function' && input instanceof global.Request;
  }

  function hasStreamBody(input, init) {
    var body = init && init.body;
    return typeof global.ReadableStream === 'function' && body instanceof global.ReadableStream;
  }

  // Send the request to one host. The incoming URL always starts with PRIMARY. A Request is cloned for every
  // attempt so its body can be sent twice.
  function attempt(host, input, init) {
    if (host === PRIMARY) return realFetch(isRequest(input) ? input.clone() : input, init);
    var url = swapHost(urlOf(input), PRIMARY, host);
    if (isRequest(input)) return realFetch(new global.Request(url, input.clone()), init);
    return realFetch(url, init);
  }

  // A fetch that cannot reach the server rejects with a TypeError. Aborts and HTTP errors are not retried.
  function isNetworkFailure(err) {
    return !!err && err.name === 'TypeError';
  }

  function viaRoute(route, input, init) {
    var order = route === 'backup' ? [BACKUP, PRIMARY] : [PRIMARY, BACKUP];
    return attempt(order[0], input, init).catch(function (err) {
      if (hasStreamBody(input, init) || !isNetworkFailure(err)) throw err;
      return attempt(order[1], input, init).then(function (res) {
        writeRoute(order[1] === BACKUP ? 'backup' : 'direct');
        return res;
      });
    });
  }

  global.fetch = function (input, init) {
    var url = urlOf(input);
    if (url.indexOf(PRIMARY + '/') !== 0) return realFetch(input, init);

    var saved = readRoute();
    if (!saved) {
      return probe().then(function (route) { return viaRoute(route, input, init); });
    }
    if (Date.now() - saved.at > STALE_AFTER_MS) probe(); // refresh in the background, use what we know now
    return viaRoute(saved.route, input, init);
  };

  global.__mscNetworkFallback = {
    primary: PRIMARY,
    backup: BACKUP,
    route: function () { var r = readRoute(); return r ? r.route : null; },
    recheck: probe
  };
})(typeof window !== 'undefined' ? window : globalThis);
