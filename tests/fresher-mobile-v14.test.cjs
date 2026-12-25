const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const root = path.resolve(__dirname, '..');
const pageDir = path.join(root, 'msc-ca-fresher-program');
const html = fs.readFileSync(path.join(pageDir, 'index.html'), 'utf8');
const scriptJs = fs.readFileSync(path.join(pageDir, 'script.js'), 'utf8');
const waitlistHelperSrc = fs.readFileSync(path.join(root, 'scripts', 'notify-waitlist.js'), 'utf8');
const enrolledSrc = fs.readFileSync(path.join(root, 'scripts', 'program-enrolled.js'), 'utf8');

async function flush(turns = 8) {
  for (let i = 0; i < turns; i++) await Promise.resolve();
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
    }
  };
}

test('mobile V14 carousel: exact 4-state visible student identities & R13-07 resize focus preservation', async () => {
  const clock = createFakeClock();
  const dom = new JSDOM(html, { url: 'https://mobilemsc.pages.dev/msc-ca-fresher-program/', runScripts: 'outside-only' });
  const w = dom.window;
  Object.defineProperty(w.document, 'readyState', { configurable: true, value: 'interactive' });
  w.document.documentElement.classList.add('js', 'ui-pending');
  w.matchMedia = (q) => ({ matches: q.includes('prefers-reduced-motion'), addEventListener() {} });
  w.requestAnimationFrame = () => 1;
  w.setInterval = () => 1;
  w.setTimeout = clock.setTimeout;
  w.clearTimeout = clock.clearTimeout;
  w.IntersectionObserver = class OkIO { observe() {} unobserve() {} disconnect() {} };

  let containerWidth = 920;
  const container = w.document.getElementById('studentCarouselContainer');
  Object.defineProperty(container, 'clientWidth', { configurable: true, get: () => containerWidth });
  Object.defineProperty(w.HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() { return this.classList?.contains('student-card') ? 212 : (this.classList?.contains('linkedin-pill-btn') ? 90 : 0); }
  });
  Object.defineProperty(w.HTMLElement.prototype, 'offsetLeft', {
    configurable: true,
    get() {
      if (this.classList?.contains('student-card') && this.parentNode) {
        return [...this.parentNode.children].indexOf(this) * 228;
      }
      return this.classList?.contains('linkedin-pill-btn') ? 61 : 0;
    }
  });
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.classList?.contains('student-card')) return { left: 0, width: 212, top: 0, height: 220, right: 212, bottom: 220 };
    if (this.classList?.contains('linkedin-pill-btn')) return { left: 61, width: 90, top: 0, height: 32, right: 151, bottom: 32 };
    return { left: 0, width: 0, top: 0, height: 0, right: 0, bottom: 0 };
  };

  vm.runInContext(scriptJs, dom.getInternalVMContext());

  const getTabbableHrefs = () => [...w.document.querySelectorAll('.student-card a.linkedin-pill-btn')].filter((a) => a.tabIndex === 0).map((a) => a.getAttribute('href'));
  const expectedInitial = [
    'https://www.linkedin.com/in/vedangsawant/',
    'https://www.linkedin.com/in/gauravjaat/',
    'https://www.linkedin.com/in/kanchankulhria/',
    'https://www.linkedin.com/in/khushi-gandhi-40a37a242/'
  ];
  const expectedNarrow = [
    'https://www.linkedin.com/in/vedangsawant/',
    'https://www.linkedin.com/in/gauravjaat/'
  ];
  const expectedDragged = [
    'https://www.linkedin.com/in/sanjanasivakali/',
    'https://www.linkedin.com/in/shiv-pratap-singh-52b721222/',
    'https://www.linkedin.com/in/aditi-tagalpallewar/',
    'https://www.linkedin.com/in/vedangsawant/'
  ];

  assert.deepStrictEqual(getTabbableHrefs(), expectedInitial);
  await clock.advance(150);
  assert.deepStrictEqual(getTabbableHrefs(), expectedInitial);

  // R13-07: Focus 4th visible link (Khushi), then narrow to 500px -> focus moves cleanly to visible Gaurav
  const fourthLink = w.document.querySelector(`.student-card a.linkedin-pill-btn[href="${expectedInitial[3]}"]`);
  fourthLink.focus();
  assert.equal(w.document.activeElement, fourthLink);

  containerWidth = 500;
  w.dispatchEvent(new w.Event('resize'));
  assert.deepStrictEqual(getTabbableHrefs(), expectedNarrow);
  assert.equal(fourthLink.tabIndex, -1);
  assert.equal(w.document.activeElement.getAttribute('href'), expectedNarrow[1]);
  assert.equal(w.document.activeElement.tabIndex, 0);

  // Narrow to 100px (0 links fit) -> focus moves cleanly to carousel prev control
  containerWidth = 100;
  w.dispatchEvent(new w.Event('resize'));
  assert.equal(getTabbableHrefs().length, 0);
  assert.equal(w.document.activeElement, w.document.getElementById('studentCarouselPrev'));

  // Restore to 920px & verify reverse drag shifts to exact expected 4 students
  containerWidth = 920;
  w.dispatchEvent(new w.Event('resize'));
  assert.deepStrictEqual(getTabbableHrefs(), expectedInitial);

  const carousel = w.document.getElementById('studentCarousel');
  const mkPtr = (type, x) => {
    const ev = new w.Event(type, { bubbles: true, cancelable: true });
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
  assert.deepStrictEqual(getTabbableHrefs(), expectedDragged);
});

test('mobile V14 notify-waitlist.js isolated outer abort check after fallback joinEmail return', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://mobilemsc.pages.dev/msc-ca-fresher-program/', runScripts: 'outside-only' });
  const w = dom.window;
  Object.defineProperty(w, 'crypto', {
    configurable: true,
    value: { getRandomValues: (arr) => crypto.randomFillSync(arr) }
  });
  vm.runInContext(waitlistHelperSrc, dom.getInternalVMContext());

  const acOuter = new AbortController();
  let resolveOuterInsert;
  const outerInsertPromise = new w.Promise((res) => { resolveOuterInsert = res; });
  const p = w.MSCWaitlist.joinSignedIn(
    {
      rpc: () => ({ abortSignal: () => w.Promise.resolve({ error: { code: 'PGRST202', message: 'missing fn' } }) }),
      from: () => ({ insert: () => ({ abortSignal: () => outerInsertPromise }) })
    },
    'ca-fresher',
    'mobile-outer-abort@example.com',
    undefined,
    acOuter.signal
  );
  await flush();
  outerInsertPromise.then(() => { acOuter.abort(); });
  resolveOuterInsert({ error: null });
  const res = await p;
  assert.equal(res.ok, false);
  assert.equal(res.status, 'cancelled');
});

test('mobile V14 program-enrolled.js preserves focus on Fresher & Articleship launch-soon markup and validates auth session shape', () => {
  assert.match(html, /script\.js\?v=20261222\.msg14/);
  assert.match(html, /typeof rawSess\.user\.id === "string" && rawSess\.user\.id\.length > 0/);

  const dom = new JSDOM(html, { url: 'https://mobilemsc.pages.dev/msc-ca-fresher-program/', runScripts: 'outside-only' });
  const w = dom.window;
  const d = w.document;
  vm.runInContext(enrolledSrc, dom.getInternalVMContext());
  d.getElementById('notifyMeBtn').focus();
  w.MSCProgramEnrolled.showEnrolled(d, 'fresher');
  assert.equal(d.documentElement.classList.contains('msc-enrolled'), true);
  assert.equal(d.activeElement, d.querySelector('section.notify-section .msc-open-course-btn'));
  assert.equal(d.getElementById('faqItemNextBatch').hidden, true);
});

test('mobile V14 waitlist unsubscribe, missing Supabase, push rollback on DB fail, and post-unsubscribe reload stay consistent', () => {
  assert.match(html, /const UNSUBSCRIBED_KEY = "msc_fresher_notify_unsubscribed"/);
  assert.match(html, /if \(!sb \|\| !window\.MSCWaitlist\)\s*\{\s*return \{ ok: false, error: "Waitlist service unavailable" \}/);
  assert.match(html, /if \(!res\.ok \|\| !data\.success\)\s*\{\s*throw new Error\(data\.error \|\| "Unsubscribe failed"\)/);
  assert.match(html, /Could not remove from the waitlist\. Please try again\./);
  assert.match(html, /action: "unsubscribe"[\s\S]*localStorage\.setItem\(UNSUBSCRIBED_KEY, "true"\)/);
  assert.match(html, /const dbRes = await saveToNotifiable\(fcmToken\);\s*if \(!dbRes\.ok\)\s*\{[\s\S]*action: "unsubscribe"/);
  assert.doesNotMatch(html, /if \(!sb\) return \{ ok: true \}/);
  assert.doesNotMatch(html, /try\s*\{\s*await saveToNotifiable\(fcmToken\);\s*\}\s*catch\s*\(_\)\s*\{\s*\}/);
});
