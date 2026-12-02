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
 * How it decides (remembered in localStorage under msc_net_route):
 *   1. First ever visit: one quick check of the primary host (4 s at most). Requests wait for that answer.
 *   2. After that: use the remembered route at once. Re-check in the background when it is older than 10 min,
 *      when the browser reports a network change, or when a call on the direct route is still waiting after 10 s.
 *   3. Only the check sets the route. A call that fails to connect (TypeError) is handled like this:
 *      - GET/HEAD: retried once on the other host at once, then the route is re-checked.
 *      - Anything else (a write may have reached the server): never replayed blindly. A fresh check runs first,
 *        and the write is retried on the other host only if that check shows the first host cannot be reached.
 * HTTP errors (4xx/5xx) and aborted requests are never retried.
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
  var SLOW_AFTER_MS = 10 * 1000;
  var STORAGE_KEY = 'msc_net_route';

  var realFetch = global.fetch.bind(global);
  var memory = null; // used when no storage is available
  var probing = null;

  function stores() {
    var list = [];
    try { if (global.localStorage) list.push(global.localStorage); } catch (_) { /* storage blocked */ }
    try { if (global.sessionStorage) list.push(global.sessionStorage); } catch (_) { /* storage blocked */ }
    return list;
  }

  function parseRoute(raw) {
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (parsed && (parsed.route === 'direct' || parsed.route === 'backup') && typeof parsed.at === 'number') return parsed;
    } catch (_) { /* corrupt value: treat as unknown */ }
    return null;
  }

  function readRoute() {
    var list = stores();
    for (var i = 0; i < list.length; i += 1) {
      try {
        var found = parseRoute(list[i].getItem(STORAGE_KEY));
        if (found) return found;
      } catch (_) { /* try the next store */ }
    }
    return memory;
  }

  function writeRoute(route) {
    var value = { route: route, at: Date.now() };
    memory = value;
    var list = stores();
    for (var i = 0; i < list.length; i += 1) {
      try { list[i].setItem(STORAGE_KEY, JSON.stringify(value)); return; } catch (_) { /* try the next store */ }
    }
  }

  // A saved time in the future (device clock changed) counts as stale, so it is re-checked.
  function isStale(saved) {
    var age = Date.now() - saved.at;
    return age < 0 || age > STALE_AFTER_MS;
  }

  // Any HTTP reply, even 401, proves the host is reachable. no-cors keeps this from depending on CORS headers.
  // One check at a time: callers share the answer. It never rejects.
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

  function isRequest(input) {
    return typeof global.Request === 'function' && input instanceof global.Request;
  }

  function methodOf(input, init) {
    var m = (init && init.method) || (isRequest(input) && input.method) || 'GET';
    return String(m).toUpperCase();
  }

  function hasStreamBody(init) {
    var body = init && init.body;
    return typeof global.ReadableStream === 'function' && body instanceof global.ReadableStream;
  }

  // A Request is rebuilt from its parts: passing a Request as the init argument turns its body into a stream,
  // which some browsers refuse. The original is cloned so it can be sent twice.
  function rebuildRequest(url, input) {
    var clone = input.clone();
    var method = input.method.toUpperCase();
    var read = method === 'GET' || method === 'HEAD' ? Promise.resolve(undefined) : clone.arrayBuffer();
    return read.then(function (body) {
      return new global.Request(url, {
        method: input.method,
        headers: input.headers,
        body: body,
        credentials: input.credentials,
        cache: input.cache,
        redirect: input.redirect,
        referrerPolicy: input.referrerPolicy,
        signal: input.signal
      });
    });
  }

  // Send the request to one host. The incoming URL always starts with PRIMARY.
  function attempt(host, input, init) {
    if (host === PRIMARY) return realFetch(isRequest(input) ? input.clone() : input, init);
    var url = host + urlOf(input).slice(PRIMARY.length);
    if (isRequest(input)) return rebuildRequest(url, input).then(function (req) { return realFetch(req, init); });
    return realFetch(url, init);
  }

  // A fetch that cannot reach the server rejects with a TypeError. Aborts and HTTP errors are not retried.
  function isNetworkFailure(err) {
    return !!err && err.name === 'TypeError';
  }

  function viaRoute(route, input, init) {
    var order = route === 'backup' ? [BACKUP, PRIMARY] : [PRIMARY, BACKUP];
    var safeToRepeat = methodOf(input, init) === 'GET' || methodOf(input, init) === 'HEAD';

    // The direct host may have stopped working since the route was saved (new network). Re-check, don't cut the call.
    var slowTimer = route === 'direct' ? setTimeout(function () { probe(); }, SLOW_AFTER_MS) : null;
    function settled() { if (slowTimer) clearTimeout(slowTimer); }

    var first = attempt(order[0], input, init);
    first.then(settled, settled);
    return first.catch(function (err) {
      if (hasStreamBody(init) || !isNetworkFailure(err)) throw err;
      if (safeToRepeat) {
        return attempt(order[1], input, init).then(function (res) {
          probe(); // settle the route with a real check, not with one lucky retry
          return res;
        });
      }
      // A write may have reached the server. Retry it only if a fresh check shows the first host is unreachable.
      return probe().then(function (fresh) {
        var primaryUnreachable = fresh === 'backup';
        var firstWasPrimary = order[0] === PRIMARY;
        if (firstWasPrimary === primaryUnreachable) return attempt(order[1], input, init);
        throw err;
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
    if (isStale(saved)) probe(); // refresh in the background, use what we know now
    return viaRoute(saved.route, input, init);
  };

  // A new network (wifi to mobile data, say) can change the answer.
  function recheck() { probe(); }
  if (typeof global.addEventListener === 'function') global.addEventListener('online', recheck);
  var connection = global.navigator && global.navigator.connection;
  if (connection && typeof connection.addEventListener === 'function') connection.addEventListener('change', recheck);

  global.__mscNetworkFallback = {
    primary: PRIMARY,
    backup: BACKUP,
    route: function () { var r = readRoute(); return r ? r.route : null; },
    recheck: probe
  };
})(typeof window !== 'undefined' ? window : globalThis);
