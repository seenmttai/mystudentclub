// Job digest: a few times a day, ONE push per topic that says how many jobs were added since the last digest.
// It replaces the per-job pushes the admin page and hiremsc used to send (those are removed when this goes live).
// Runs from the Cloudflare cron in wrangler.toml. Nothing here runs when a job is posted.
//
// How it counts: every job table has Created_At (timestamptz, default now()). job_digest_state keeps, per table, the
// moment up to which jobs were already announced. A run announces the jobs created after that moment and up to one
// minute ago, then moves the marker to that cut-off. Consequences:
//   - A job saved with a back-dated Created_At (the admin form allows it) is not "new", so it is not announced.
//   - A job dated in the future is announced when its date arrives.
//   - Editing a job keeps its Created_At, so an edit never re-announces it.
// The one-minute gap means a job whose insert is still committing is not skipped for good: the next run gets it.
//
// Who gets what (topics are the ones the website subscribes students to, scripts/portal3.js):
//   {Type}-all    "N new Industrial Training jobs"            portal total, once per run
//   {city}-{type} "N new Industrial Training jobs in Mumbai"  only the jobs that name that city
//   all           "N new jobs posted"                         every portal together
// A student who follows a portal and a city gets both messages (at most 2 per portal per run).

import alertsLib from '../../scripts/fresher-vacancy-alerts.js';
import alertsConfig from '../../msc-ca-fresher-program/vacancy-alerts/vacancy-alerts.json' with { type: 'json' };

const SITE = 'https://www.mystudentclub.com';

// table: the Supabase table. type: the topic suffix. topic: the portal-wide topic as students subscribe to it
// ("Industrial-all" is capitalised where the others are not - that is how it is subscribed, do not "fix" it).
// Optional: key = its own job_digest_state row (default: table); filter = [column, PostgREST condition] narrowing the
// table; inAllTotal: false = these jobs are already counted by another entry, so they don't add to the "all" total.
export const PORTALS = [
  { table: 'Industrial Training Job Portal', type: 'industrial', name: 'Industrial Training', topic: 'Industrial-all', link: `${SITE}/` },
  { table: 'Fresher Jobs', type: 'fresher', name: 'Fresher', topic: 'fresher-all', link: `${SITE}/ca-fresher-jobs` },
  // Experienced CA (19 Nov 2026): the Experienced rows of Fresher Jobs, for students who follow "Experienced CA" in the
  // bell. They still count in the Fresher push too, as before; the "all" total counts them once.
  { key: 'Fresher Jobs:experienced', table: 'Fresher Jobs', filter: ['Experience', 'eq.Experienced'], inAllTotal: false, type: 'experienced', name: 'Experienced CA', topic: 'experienced-all', link: `${SITE}/experienced-ca-jobs` },
  { table: 'Semi Qualified Jobs', type: 'semi', name: 'Semi Qualified', topic: 'semi-all', link: `${SITE}/semi-qualified-ca-jobs` },
  { table: 'Articleship Jobs', type: 'articleship', name: 'Articleship', topic: 'articleship-all', link: `${SITE}/ca-articleship-opportunities` },
];

// The cities a student can follow (LOCATIONS_NOTIF in scripts/portal3.js) and the other spellings job posts use.
export const CITY_ALIASES = {
  mumbai: ['mumbai'],
  bangalore: ['bangalore', 'bengaluru'],
  gurgaon: ['gurgaon', 'gurugram'],
  pune: ['pune'],
  kolkata: ['kolkata'],
  delhi: ['delhi'],
  noida: ['noida'],
  hyderabad: ['hyderabad'],
  ahmedabad: ['ahmedabad'],
  chennai: ['chennai'],
  jaipur: ['jaipur'],
};

const PAGE_SIZE = 1000; // PostgREST returns at most 1000 rows per request
const MAX_PAGES = 10; // a run reads at most 10,000 new jobs; a run with more is announced in full by the next runs
const SETTLE_MS = 60 * 1000; // only jobs at least this old are counted (see the note at the top)

const capitalize = word => word.charAt(0).toUpperCase() + word.slice(1);
const jobs = n => (n === 1 ? 'job' : 'jobs');

// Every distinct followable city a job's Location text names ("Mumbai / Pune" -> both, "Gurugram, Haryana" -> gurgaon).
export function citiesIn(location) {
  const text = String(location || '').toLowerCase();
  return Object.entries(CITY_ALIASES)
    .filter(([, aliases]) => aliases.some(alias => new RegExp(`\\b${alias}\\b`).test(text)))
    .map(([city]) => city);
}

// The pushes for one portal's new jobs: the portal total first (it decides whether the marker moves), then each city.
export function messagesFor(portal, rows) {
  const perCity = new Map();
  for (const row of rows) for (const city of citiesIn(row.Location)) perCity.set(city, (perCity.get(city) || 0) + 1);
  const messages = [{
    topic: portal.topic,
    title: `${rows.length} new ${portal.name} ${jobs(rows.length)}`,
    description: `Tap to see the latest ${portal.name} openings on My Student Club.`,
    link: portal.link,
  }];
  for (const [city, count] of [...perCity].sort(([a], [b]) => a.localeCompare(b))) {
    messages.push({
      topic: `${city}-${portal.type}`,
      title: `${count} new ${portal.name} ${jobs(count)} in ${capitalize(city)}`,
      description: `Tap to see the latest ${portal.name} openings in ${capitalize(city)}.`,
      link: portal.link,
    });
  }
  return messages;
}

export const allMessage = total => ({
  topic: 'all',
  title: `${total} new ${jobs(total)} posted`,
  description: 'Tap to see the latest openings on My Student Club.',
  link: `${SITE}/`,
});

// The legacy service_role key is a JWT, so it goes in both headers. The newer sb_secret_ keys are not JWTs: they go in
// the apikey header only.
function rest(env, path, init = {}) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      ...(String(key).startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }),
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
}

async function readMarkers(env) {
  const res = await rest(env, 'job_digest_state?select=table_name,announced_through');
  if (!res.ok) throw new Error(`job_digest_state read failed: ${res.status}`);
  return Object.fromEntries((await res.json()).map(row => [row.table_name, new Date(row.announced_through)]));
}

// Jobs created after `from` and up to `through`, oldest first, as {Location, Created_At}. Ties on Created_At are ordered
// by id so the pages never overlap. `capped` is true when MAX_PAGES was reached with more still waiting.
async function readNewJobs(env, table, from, through, filter = null) {
  const rows = [];
  let capped = false;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ select: 'Location,Created_At', order: 'Created_At.asc,id.asc', limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE) });
    query.append('Created_At', `gt.${from.toISOString()}`);
    query.append('Created_At', `lte.${through.toISOString()}`);
    if (filter) query.append(filter[0], filter[1]);
    const res = await rest(env, `${encodeURIComponent(table)}?${query}`);
    if (!res.ok) throw new Error(`${table} read failed: ${res.status}`);
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
    capped = page === MAX_PAGES - 1;
  }
  return { rows, capped };
}

async function writeMarker(env, table, announcedThrough) {
  const res = await rest(env, 'job_digest_state?on_conflict=table_name', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ table_name: table, announced_through: announcedThrough.toISOString(), updated_at: new Date().toISOString() }),
  });
  if (!res.ok) throw new Error(`job_digest_state write failed for ${table}: ${res.status}`);
}

// The push Worker accepts a superadmin login or this shared key (X-API-Key), so a cron needs no login.
async function send(env, message) {
  try {
    const res = await fetch(env.PUSH_WORKER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': env.SECURE_API_KEY },
      body: JSON.stringify(message),
    });
    const body = await res.json().catch(() => null);
    const ok = res.ok && body?.success !== false;
    if (!ok) console.error(`push rejected for topic ${message.topic}: ${res.status} ${body?.error || ''}`);
    return ok;
  } catch (error) {
    console.error(`push failed for topic ${message.topic}`, error);
    return false;
  }
}

// One digest run. Returns what happened so tests (and the log) can see it.
export async function runDigest(env, now = new Date()) {
  const dryRun = String(env.DRY_RUN).toLowerCase() === 'true';
  const through = new Date(now.getTime() - SETTLE_MS);
  const markers = await readMarkers(env);
  const summary = { dryRun, sent: [], failed: [], announced: 0 };

  for (const portal of PORTALS) {
    const key = portal.key || portal.table;
    try {
      const marker = markers[key];
      // The marker row is created (at the moment the migration ran) by the migration. Without one we would announce
      // the whole backlog, so skip and say so.
      if (!marker || Number.isNaN(marker.getTime())) { console.error(`no usable job_digest_state row for "${key}", skipping`); continue; }
      const { rows, capped } = await readNewJobs(env, portal.table, marker, through, portal.filter);
      if (!rows.length) continue;
      // Normally everything up to `through` was read. If the page cap cut the read short, only move as far as the last
      // job actually read, so the rest is announced by the next run instead of being lost.
      const announcedThrough = capped ? new Date(rows[rows.length - 1].Created_At) : through;

      const [portalMessage, ...cityMessages] = messagesFor(portal, rows);
      if (dryRun) {
        console.log(`[dry run] ${key}: ${rows.length} new, would send`, [portalMessage, ...cityMessages].map(m => `${m.topic}: ${m.title}`));
        continue;
      }
      // The portal push decides the marker: if it fails the marker stays, and the next run tries the same jobs again.
      if (!(await send(env, portalMessage))) { summary.failed.push(portalMessage.topic); continue; }
      summary.sent.push(portalMessage.topic);
      for (const message of cityMessages) (await send(env, message) ? summary.sent : summary.failed).push(message.topic);
      await writeMarker(env, key, announcedThrough);
      if (portal.inAllTotal !== false) summary.announced += rows.length;
    } catch (error) {
      console.error(`digest failed for ${key}`, error);
      summary.failed.push(key);
    }
  }

  if (summary.announced > 0) (await send(env, allMessage(summary.announced)) ? summary.sent : summary.failed).push('all');
  console.log('digest', JSON.stringify(summary));
  return summary;
}

// ---------------------------------------------------------------------------------------------------------------
// MSC CA Fresher Program: Vacancy Alerts, the daily listed digest.
// Each morning, for every student who turned alerts on (table fresher_vacancy_alerts): the new "Fresher Jobs" posts of
// the last day that match their domains, cities and employer types, newest first, ten at most. A student with a match
// gets ONE push on their own topic (fva-<their alert key>, which the alerts page subscribes their devices to) and,
// when mail is on, ONE mail through the msc-mail outbox. A student with no match gets nothing.
// The matching rules live in scripts/fresher-vacancy-alerts.js (shared with the alerts page); the data in
// msc-ca-fresher-program/vacancy-alerts/vacancy-alerts.json. Both are generated or reviewed outside this file.
//
// The day: posts created in (yesterday 07:59 IST, today 07:59 IST]. The tick at 8:00 IST covers every due student
// until it has sent FRESHER_ALERTS_MAX pushes (850); anyone left is covered by the next tick the same day, with the same
// window, so nobody gets two digests for one day and nobody is skipped. A student who saved their setting after
// 07:59 IST is first due the next morning (the database sets covered_through when they turn alerts on).
// covered_through moves only after the student's push went through (and their mail was queued, when mail is on);
// a rejected push or a failed queue leaves them due, and the next tick tries again.
//
// Switches (wrangler.toml [vars]). This pass has its own: DRY_RUN stays the switch of the count pushes above.
//   FRESHER_ALERTS        "on" sends; "dry" reads, matches and logs what it would send, and sends, queues and marks
//                         nothing; anything else skips the pass (the default until the go). DRY_RUN = "true" also
//                         keeps this pass dry.
//   FRESHER_ALERTS_MAIL   "on" also queues the mail (msc-mail's "fresher_vacancy_alert" job sends it).
//   FRESHER_ALERTS_MAX    pushes per tick (default 850, at most 880). The paid plan allows 1,000 requests per run, and
//                         this pass shares the run with runDigest above (about 75 on a busy tick: 5 portals × read,
//                         portal push, up to 11 city pushes, marker write) and its own reads, queue and marks (about
//                         12). 880 + 75 + 12 stays under 1,000. Students with no match cost nothing.

export const OUTBOX_EVENT = 'fresher_vacancy_alert';
const ALERT_MAX_PAGES = 5;
const ALERT_DEFAULT_MAX = 850;
const ALERT_MAX_CAP = 880;
const ALERT_DUE_PAGE = 1000;
const ALERT_DUE_PAGES = 3;
const ALERT_PUSH_PARALLEL = 6;
// Only the columns the page and the mail show or the matcher reads; never hirer_email or apply details. Description is
// read only so the matcher can find the pay phrase the post states; it is never put in a push or a mail.
export const POST_COLUMNS = [
  'id', 'Company', 'Job_Title', 'Location', 'Created_At', 'Category', '"Primary Domain"', '"Secondary Domain"',
  'Experience', 'yoe', 'pqe_required', 'employer_type', '"Company Type"', 'work_mode', 'is_pan_india',
  'pay_min', 'pay_max', '"CTC Range"', 'Description', 'deadline', 'company_key', 'hidden',
].join(',');

export const lib = alertsLib.create(alertsConfig);

async function rpc(env, name, args) {
  const res = await rest(env, `rpc/${name}`, { method: 'POST', body: JSON.stringify(args) });
  if (!res.ok) throw new Error(`${name} failed: ${res.status}`);
  return res.json();
}

/** Fresher posts created in (from, through], newest first. Experienced rows are never read. */
export async function readPosts(env, from, through) {
  const rows = [];
  for (let page = 0; page < ALERT_MAX_PAGES; page++) {
    const query = new URLSearchParams({ select: POST_COLUMNS, order: 'Created_At.desc,id.desc', limit: String(PAGE_SIZE), offset: String(page * PAGE_SIZE) });
    query.append('Created_At', `gt.${from.toISOString()}`);
    query.append('Created_At', `lte.${through.toISOString()}`);
    query.append('Experience', `eq.${alertsConfig.rules.fresher_experience}`);
    query.append('hidden', 'not.is.true');
    const res = await rest(env, `${encodeURIComponent('Fresher Jobs')}?${query}`);
    if (!res.ok) throw new Error(`Fresher Jobs read failed: ${res.status}`);
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}

/** Queue mails in the msc-mail outbox; one per student per IST day (dedupe_key), so a re-run never mails twice. */
async function queueMails(env, rows) {
  if (!rows.length) return true;
  const res = await rest(env, 'mail_outbox?on_conflict=dedupe_key', {
    method: 'POST',
    headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify(rows),
  });
  if (!res.ok) console.error(`fresher alert mail queue failed: ${res.status}`);
  return res.ok;
}

/** What one student gets today: { push, mail } (either may be null), or null when nothing matched. */
export function planFor(student, posts, window, now) {
  const prefs = lib.normalisePrefs(student);
  const start = student.covered_through && Date.parse(student.covered_through) > window.from.getTime()
    ? new Date(student.covered_through) : window.from;
  const result = lib.digest(prefs, posts, start, window.through);
  if (!result.total) return null;
  return {
    total: result.total,
    ids: result.items.map(p => p.id),
    push: prefs.by_push ? lib.pushMessage(prefs, result, student.alert_key, now) : null,
    mail: prefs.by_mail && student.email ? lib.mailPayload(prefs, result, student.alert_key, now) : null,
  };
}

/** "on" | "dry" | "off" for this pass. */
export function alertsMode(env) {
  const v = String(env.FRESHER_ALERTS ?? '').trim().toLowerCase();
  if (v !== 'on' && v !== 'dry') return 'off';
  return v === 'on' && String(env.DRY_RUN).toLowerCase() === 'true' ? 'dry' : v;
}

export async function runFresherAlerts(env, now = new Date()) {
  const mode = alertsMode(env);
  if (mode === 'off') return { skipped: 'off' };
  const dryRun = mode === 'dry';
  const mailOn = String(env.FRESHER_ALERTS_MAIL).toLowerCase() === 'on';
  const maxPushes = Math.max(1, Math.min(Number(env.FRESHER_ALERTS_MAX) || ALERT_DEFAULT_MAX, ALERT_MAX_CAP));
  const window = lib.windowFor(now);
  const day = lib.istDate(window.through);
  const summary = { dryRun, day, students: 0, matched: 0, pushed: 0, pushFailed: 0, mailed: 0, marked: 0, left: 0 };

  try {
    let posts = null;
    for (let page = 0; page < ALERT_DUE_PAGES; page++) {
      const students = await rpc(env, 'fresher_vacancy_alerts_due', { p_through: window.through.toISOString(), p_limit: ALERT_DUE_PAGE });
      if (!students.length) break;
      summary.students += students.length;
      if (!posts) posts = await readPosts(env, window.from, window.through);

      const plans = [];
      const covered = [];
      let capped = false;
      for (const student of students) {
        const plan = planFor(student, posts, window, now);
        if (!plan) { covered.push(student.user_id); continue; }
        if (plan.push && summary.pushed + summary.pushFailed + plans.filter(x => x.plan.push).length >= maxPushes) { capped = true; summary.left++; continue; }
        summary.matched++;
        plans.push({ student, plan });
      }
      if (dryRun) {
        for (const { student, plan } of plans) console.log(`[dry run] fresher alert ${student.user_id.slice(0, 8)}: ${plan.total} match(es)`, plan.push?.title || '', plan.ids);
        break; // a dry run marks nobody, so the same students would come back: one page is enough to read
      }

      // Pushes, a few at a time. A rejected push leaves the student due for the next tick.
      const pushedOk = new Set();
      for (let i = 0; i < plans.length; i += ALERT_PUSH_PARALLEL) {
        const batch = plans.slice(i, i + ALERT_PUSH_PARALLEL);
        const results = await Promise.all(batch.map(({ plan }) => (plan.push ? send(env, plan.push) : Promise.resolve(true))));
        batch.forEach(({ student, plan }, k) => {
          if (results[k]) { pushedOk.add(student.user_id); if (plan.push) summary.pushed++; } else summary.pushFailed++;
        });
      }
      const mails = plans
        .filter(({ student, plan }) => mailOn && plan.mail && pushedOk.has(student.user_id))
        .map(({ student, plan }) => ({
          event: OUTBOX_EVENT,
          email: student.email,
          payload: { ...plan.mail, user_id: student.user_id, day },
          dedupe_key: `${OUTBOX_EVENT}:${student.user_id}:${day}`,
        }));
      // A failed mail queue keeps those students uncovered, so the next tick tries them again (the push may repeat;
      // the mail cannot, by its dedupe key).
      let mailFailed = new Set();
      if (await queueMails(env, mails)) summary.mailed += mails.length;
      else mailFailed = new Set(mails.map(m => m.payload.user_id));
      const sent = [...pushedOk].filter(id => !mailFailed.has(id));
      covered.push(...sent);
      summary.marked += await rpc(env, 'fresher_vacancy_alerts_mark', { p_users: covered, p_through: window.through.toISOString(), p_sent: sent });
      // Students we could not reach this tick (cap, rejected push, failed queue) are due again: stop paging, or the
      // next page would hand them straight back.
      if (capped || covered.length < students.length || students.length < ALERT_DUE_PAGE) break;
    }
  } catch (error) {
    console.error('fresher alerts failed', error);
    summary.error = String(error?.message || error);
  }
  console.log('fresher alerts', JSON.stringify(summary));
  return summary;
}

export default {
  async scheduled(_event, env, ctx) {
    // The count pushes and the fresher programme's listed digest (runFresherAlerts above, off unless FRESHER_ALERTS is set)
    // run side by side; each logs and swallows its own errors.
    ctx.waitUntil(Promise.all([runDigest(env), runFresherAlerts(env)]));
  },
};
