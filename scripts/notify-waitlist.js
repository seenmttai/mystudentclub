/**
 * Shared Notify Me waitlist helper for the program pages.
 *
 * Uses the live join_waitlist() and is_on_waitlist() Supabase RPC functions:
 * - join_waitlist() records the student without duplicates (taking the authenticated email from the JWT on the server).
 * - is_on_waitlist() returns yes/no because public.notifiable is not directly readable from the browser.
 * - A fallback direct insert is retained for backwards compatibility and tests when the RPC is absent.
 *
 * Privacy contract: new signups via joinEmail() / joinSignedIn() require cryptographically random 128-bit
 * waitlist keys from crypto.getRandomValues() (no deterministic email hashes and no Math.random() fallback).
 */
(function (global) {
  function readDeviceKey() {
    try { return localStorage.getItem('msc_device_key'); } catch (_) { return null; }
  }

  function deviceKey() {
    let key = readDeviceKey();
    if (!key) {
      key = 'dk_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
      try { localStorage.setItem('msc_device_key', key); } catch (_) { }
    }
    return key;
  }

  // Strictly requires Web Crypto CSPRNG (128-bit random key); returns null if secure randomness is unavailable.
  function createWaitlistKey() {
    try {
      const cryptoApi = global && global.crypto;
      if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') return null;
      const bytes = new Uint8Array(16);
      cryptoApi.getRandomValues(bytes);
      let hex = '';
      for (let i = 0; i < bytes.length; i++) {
        hex += bytes[i].toString(16).padStart(2, '0');
      }
      return 'wk_' + hex;
    } catch (_) {
      return null;
    }
  }

  function isAborted(signal) {
    return Boolean(signal && signal.aborted);
  }

  function isMissingFunction(error) {
    return error && (error.code === 'PGRST202' || error.status === 404 || /could not find the function/i.test(error.message || ''));
  }

  function attachSignal(query, signal) {
    if (signal && query && typeof query.abortSignal === 'function') {
      return query.abortSignal(signal);
    }
    return query;
  }

  // Three-state lookup: 'confirmed' | 'absent' | 'unknown' (network/RLS/missing RPC never masquerades as 'absent').
  async function lookupState(db, topic, keyOverride, signal) {
    if (!db || typeof db.rpc !== 'function' || isAborted(signal)) return 'unknown';
    try {
      const lookupKey = keyOverride !== undefined ? keyOverride : readDeviceKey();
      const { data, error } = await attachSignal(
        db.rpc('is_on_waitlist', { p_topic: topic, p_key: lookupKey }),
        signal
      );
      if (isAborted(signal)) return 'unknown';
      if (error) return 'unknown';
      if (data === true) return 'confirmed';
      if (data === false) return 'absent';
      return 'unknown';
    } catch (_) {
      return 'unknown';
    }
  }

  // Backwards-compatible shared helper for articleship / IT pages.
  async function join(db, topic, email) {
    if (!db) return false;
    try {
      const key = deviceKey();
      const { error } = await db.rpc('join_waitlist', { p_topic: topic, p_key: key });
      if (!error) return true;
      if (!isMissingFunction(error)) {
        console.error('Waitlist join:', error);
        return false;
      }
      const { error: insertError } = await db.from('notifiable').insert({ key, email: email || null, topic });
      if (!insertError) return true;
      if (insertError.code === '23505') return false;
      console.error('Waitlist join:', insertError);
      return false;
    } catch (err) {
      console.error('Waitlist join:', err);
      return false;
    }
  }

  // Email signup with a cryptographically random key.
  // - Without keyOverride: a fresh 128-bit key cannot collide, so 23505 indicates the email is already saved.
  // - With keyOverride (reused cached key): requires explicit lookupState() verification for that key.
  async function joinEmail(db, topic, rawEmail, keyOverride, signal) {
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!db || !email) return { ok: false, status: 'invalid', email: null };
    if (isAborted(signal)) return { ok: false, status: 'cancelled', email };
    const key = keyOverride || createWaitlistKey();
    if (!key) return { ok: false, status: 'no-crypto', email };
    try {
      const { error } = await attachSignal(
        db.from('notifiable').insert({ key, email, topic }),
        signal
      );
      if (isAborted(signal)) return { ok: false, status: 'cancelled', email };
      if (!error) return { ok: true, status: 'saved', email, key };
      if (error.code === '23505') {
        if (!keyOverride) {
          return { ok: true, status: 'already-saved', email, key: null };
        }
        const verified = await lookupState(db, topic, keyOverride, signal);
        if (isAborted(signal)) return { ok: false, status: 'cancelled', email };
        if (verified === 'confirmed') return { ok: true, status: 'already-saved', email, key: keyOverride };
        return { ok: false, status: 'unverified-duplicate', email };
      }
      console.error('Waitlist email join:', error);
      return { ok: false, status: 'error', email };
    } catch (err) {
      if (isAborted(signal)) return { ok: false, status: 'cancelled', email };
      console.error('Waitlist email join:', err);
      return { ok: false, status: 'error', email };
    }
  }

  // Signed-in waitlist join using a private cryptographically random key (never the shared browser device key).
  async function joinSignedIn(db, topic, rawEmail, keyOverride, signal) {
    const email = rawEmail ? String(rawEmail).trim().toLowerCase() : null;
    if (!db || !email) return { ok: false, status: 'no-client', email };
    if (isAborted(signal)) return { ok: false, status: 'cancelled', email };
    const key = keyOverride || createWaitlistKey();
    if (!key) return { ok: false, status: 'no-crypto', email };
    try {
      const { error } = await attachSignal(
        db.rpc('join_waitlist', { p_topic: topic, p_key: key }),
        signal
      );
      if (isAborted(signal)) return { ok: false, status: 'cancelled', email };
      if (!error) return { ok: true, status: 'saved', email, key };
      if (isMissingFunction(error)) {
        const fallbackResult = await joinEmail(db, topic, email, keyOverride, signal);
        if (isAborted(signal)) return { ok: false, status: 'cancelled', email };
        return fallbackResult;
      }
      console.error('Waitlist signed-in join:', error);
      return { ok: false, status: 'error', email };
    } catch (err) {
      if (isAborted(signal)) return { ok: false, status: 'cancelled', email };
      console.error('Waitlist signed-in join:', err);
      return { ok: false, status: 'error', email };
    }
  }

  async function isOn(db, topic) {
    return (await lookupState(db, topic)) === 'confirmed';
  }

  global.MSCWaitlist = { join, joinEmail, joinSignedIn, isOn, lookupState, createWaitlistKey, readDeviceKey };
})(window);
