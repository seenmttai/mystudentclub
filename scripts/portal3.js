import { getDaysAgo, getPostedLabel, isJobExpired, JOB_EXPIRATION_DAYS } from "./date-utils.js?v=20261227_1";
import {
  ensureCvAvailable,
  generateEmailBody,
  showResumeRedirectModal,
  showToast,
  aiApplyFailMessage,
} from "./ai-helper.js?v=20261213_2";
import { unlockJobDetails, getCachedUnlockedJob } from "./browser-guard.js";
import { openApplyLinks, openQueuedApplyLink } from "./apply-links.js";
import { primePhoneStep, withPhone } from "./phone-step.js?v=20261229_1";
import { jobTitleHtml, plainJobTitle } from "./job-title.js";
import {
  portalFor,
  extraSelectColumns,
  applyJobFilters,
  describeJobFilters,
  withoutFilterValue,
  renderJobFilters,
  syncJobFilters,
  formatPayRange,
  formatDeadline,
} from "./job-filters.js";
import { assessmentGate, stoppedByCriteria } from "./apply-assessment.js";

// config
const supabaseUrl = "https://auth.mystudentclub.com";
const supabaseKey =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml6c2dnZHRkaWFjeGRzampuY2RxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzg1OTEzNjUsImV4cCI6MjA1NDE2NzM2NX0.FVKBJG-TmXiiYzBDjGIRBM2zg-DYxzNP--WM6q2UMt0";
const supabaseClient =
  window._mscSupabaseClient || supabase.createClient(supabaseUrl, supabaseKey, { auth: { storageKey: 'sb-izsggdtdiacxdsjjncdq-auth-token' } });
window._mscSupabaseClient = supabaseClient;
const WORKER_URL = "https://storer.bhansalimanan55.workers.dev";
const BROWSER_GUARD_WORKER_URL =
  (typeof window !== "undefined" && window.BROWSER_GUARD_WORKER_URL) ||
  "https://browser.mystudentclub.com";

// Signed-in students see the application link as soon as a job opens, with no "View Application
// Details" tap. The link still goes through BrowserGuard (challenge, proof-of-work and the device
// key), so bots and scrapers get no easier route than before: only the tap is gone. One unlock per
// job (cached for the session, shared while it is in flight), so a student pays one challenge per
// job they open. When a network, blocker or preview link cannot reach the Worker, the popup shows a
// plain message with a Try again button instead of a bare "Failed to fetch".
const applicationDetailsCache = new Map();
const applicationDetailsInFlight = new Map();

function applicationDetailsKey(job, tableName = currentTable) {
  return `${currentSession?.user?.id || ""}:${tableName}:${job?.id}`;
}

function getCachedApplicationDetails(job) {
  if (!currentSession || !job) return null;
  return (
    applicationDetailsCache.get(applicationDetailsKey(job)) ||
    getCachedUnlockedJob(job.id, currentTable, currentSession)
  );
}

async function loadApplicationDetails(job) {
  const tableName = currentTable;
  const session = currentSession;
  const key = applicationDetailsKey(job, tableName);
  if (applicationDetailsCache.has(key)) return applicationDetailsCache.get(key);
  if (applicationDetailsInFlight.has(key)) return applicationDetailsInFlight.get(key);

  const pending = (async () => {
    const unlocked = await unlockJobDetails(job, tableName, session, { endpoint: BROWSER_GUARD_WORKER_URL });
    const details = { applicationId: unlocked.applicationId || null, description: unlocked.description || null };
    applicationDetailsCache.set(key, details);
    return details;
  })();

  applicationDetailsInFlight.set(key, pending);
  try {
    return await pending;
  } finally {
    applicationDetailsInFlight.delete(key);
  }
}

function friendlyApplicationLoadError(error) {
  const message = String(error?.message || "");
  if (!message || error instanceof TypeError || /failed to fetch|load failed|networkerror|network request failed/i.test(message)) {
    return "Couldn't load the application link. Check your internet and try again.";
  }
  return message;
}



const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBTIXRJbaZy_3ulG0C8zSI_irZI7Ht2Y-8",
  authDomain: "msc-notif.firebaseapp.com",
  projectId: "msc-notif",
  storageBucket: "msc-notif.appspot.com",
  messagingSenderId: "228639798414",
  appId: "1:228639798414:web:b8b3c96b15da5b770a45df",
  measurementId: "G-X4M23TB936",
};
const VAPID_KEY =
  "BGlNz4fQGzftJPr2U860MsoIo0dgNcqb2y2jAEbwJzjmj8CbDwJy_kD4eRAcruV6kNRs6Kz-mh9rdC37tVgeI5I";

const JOB_TYPES_NOTIF = [
  { value: "industrial", label: "Industrial Training" },
  { value: "semi", label: "Semi Qualified" },
  { value: "fresher", label: "Fresher" },
  { value: "articleship", label: "Articleship" },
  { value: "experienced", label: "Experienced CA" },
];

// Type-wide ("All India") topic name for each job type, exactly as formatTopicForDisplay
// expects them. "Industrial-all" is capitalized where the other three aren't — that's an
// existing inconsistency in how these topics were named, not a typo.
function getTypeWideTopicForJobType(jobType) {
  if (jobType === "industrial") return "Industrial-all";
  if (jobType === "fresher") return "fresher-all";
  if (jobType === "semi") return "semi-all";
  if (jobType === "articleship") return "articleship-all";
  if (jobType === "experienced") return "experienced-all";
  return null;
}
const LOCATIONS_NOTIF = [
  "mumbai",
  "bangalore",
  "gurgaon",
  "pune",
  "kolkata",
  "delhi",
  "noida",
  "hyderabad",
  "ahmedabad",
  "chennai",
  "jaipur",
];

const EMAIL_SUBJECT_MAP = {
  "Industrial Training Job Portal": "Application for CA Industrial Training",
  "Fresher Jobs": "Application for CA Fresher Position",
  "Semi Qualified Jobs": "Application for Semi Qualified CA Position",
  "Articleship Jobs": "Application for CA Articleship",
};

//  PORTAL DEFINITIONS
const PORTALS = [
  {
    id: "industrial",
    label: "Industrial Training",
    table: "Industrial Training Job Portal",
    experience: null,
  },
  {
    id: "articleship",
    label: "Articleship",
    table: "Articleship Jobs",
    experience: null,
  },
  {
    id: "fresher",
    label: "CA Fresher",
    table: "Fresher Jobs",
    experience: "Freshers",
  },
  {
    id: "semi",
    label: "Semi Qualified",
    table: "Semi Qualified Jobs",
    experience: null,
  },
];

const PREF_TO_PORTAL = {
  industrial: "industrial",
  "CA Industrial Training Default": "industrial",
  articleship: "articleship",
  "CA Articleship": "articleship",
  fresher: "fresher",
  fresher_fresher: "fresher",
  fresher_experienced: "fresher",
  "CA Fresher": "fresher",
  semi: "semi",
  semi_fresher: "semi",
  semi_experienced: "semi",
  "Semi Qualified CA": "semi",
};

const PORTAL_URLS = {
  industrial: "/",
  articleship: "/ca-articleship-jobs.html",
  fresher: "/ca-fresher-jobs.html",
  semi: "/semi-qualified-ca-jobs.html",
};

//  STATE
let currentPortalId = "industrial";
let currentTable = "Industrial Training Job Portal";
let currentExperience = null;
let currentSession = null;
let appliedJobIds = new Set();
let isFetching = false;
let page = 0;
const limit = 15;
let hasMoreData = true;
let debounceTimeout = null;
let allLocations = [];
let allCategories = {};
let cachedSortedLocations = null;
let cachedSortedCategories = null;
let currentFcmToken = null;
let firebaseMessaging;
let firmReviewsMap = new Map();
// Articleship exclusives pinned on top of page 1; later pages skip them so they don't show twice.
let pinnedExclusiveIds = new Set();

const state = {
  keywords: [],
  locations: [],
  categories: [],
  salary: "",
  sortBy: "popular",
  applicationStatus: "all",
  // Structured filters from scripts/job-filters.js (same module as www), keyed by filter key.
  extra: {},
};

// This site has no Firm/Company Type dropdowns of its own, so the module adds them.
const JOB_FILTER_OPTIONS = { withTypeFilters: true };

// False once the database answers that the filter columns are missing (migration
// 202611060003 on master not run yet): the sheet then shows only the older filters.
let jobFilterColumnsAvailable = true;
let extraBeforeSheet = null;

function currentJobPortal() {
  return portalFor(currentTable, false);
}

function isAnnualPayTable() {
  return currentTable === "Fresher Jobs" || currentTable === "Semi Qualified Jobs";
}

// PostgREST answers a missing column with 42703 / PGRST204 and "column <table>.<name> does not exist".
const FILTER_COLUMN_NAMES = ["pay_min", "pay_max", "apply_methods", "deadline", "company_key", "is_pan_india", "work_mode",
  "immediate_joining", "joining_month", "notice_days", "attempt_from", "attempt_to", "duration_min_months", "duration_max_months",
  "exam_criteria", "employer_type", "inter_requirement", "itt_oc_required", "transfer_accepted", "firm_size", "exposure_areas",
  "client_types", "outstation_audits", "work_types", "shift", "pqe_required", "tools", "working_days", "yoe"];

function isMissingFilterColumnError(error) {
  if (!error) return false;
  const message = String(error.message || "");
  const missing = error.code === "42703" || error.code === "PGRST204" || /does not exist|could not find .* column/i.test(message);
  if (!missing) return false;
  const named = message.match(/'([a-z_]+)' column/i) || message.match(/column\s+(?:[^\n]*\.)?"?([a-z_]+)"?\s+does not exist/i);
  return Boolean(named && FILTER_COLUMN_NAMES.includes(named[1]));
}

function renderStructuredFilters() {
  const sheetBody = document.querySelector("#filterSheet .sheet-body");
  if (!sheetBody) return;
  let el = document.getElementById("jobFiltersMobile");
  if (!el) {
    el = document.createElement("div");
    el.id = "jobFiltersMobile";
    el.className = "jf-container";
    sheetBody.appendChild(el);
  }
  const portal = currentJobPortal();
  if (!jobFilterColumnsAvailable || !portal) {
    el.innerHTML = "";
    el.style.display = "none";
    return;
  }
  el.style.display = "";
  renderJobFilters(el, portal, {
    idPrefix: "jfm",
    payKind: isAnnualPayTable() ? "annual" : "monthly",
    withTypeFilters: true,
    classes: { group: "filter-group-new", label: "filter-label", select: "filter-select", text: "filter-input" },
    getValues: () => state.extra,
    // Applied with the rest of the sheet on "Apply".
    onChange: (next) => {
      state.extra = next;
      syncJobFilters(el, state.extra);
    },
  });
}

const dom = {};

// Company avatar colors + gradient palettes (from prototype)
const COMPANY_COLORS = [
  { bg: "#FFF3C4", fg: "#92600A" },
  { bg: "#DCFCE7", fg: "#166534" },
  { bg: "#DBEAFE", fg: "#1E40AF" },
  { bg: "#FFEDD5", fg: "#9A3412" },
  { bg: "#EDE9FE", fg: "#5B21B6" },
  { bg: "#CFFAFE", fg: "#155E75" },
  { bg: "#FCE7F3", fg: "#9D174D" },
  { bg: "#FEF9C3", fg: "#713F12" },
];

const DPDP_CONSENT_TEXT =
  "I consent to My Student Club sharing my CV and profile details with registered companies and recruiters for job-matching purposes.";

window.flutter_app = { isReady: false, fcmToken: null };
window.setFcmToken = function (token) {
  window.flutter_app.fcmToken = token;
  if (
    dom.topicSelectionArea &&
    dom.topicSelectionArea.style.display !== "flex"
  ) {
    updatePermissionStatusUI();
  }
};


//  UTILITIES
function getCompanyColors(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++)
    h = ((h << 5) - h + name.charCodeAt(i)) | 0;
  return COMPANY_COLORS[Math.abs(h) % COMPANY_COLORS.length];
}
function getInitials(name) {
  const parts = name
    .replace(/&|\.|,|LLP|Ltd|Co\b/gi, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (
    ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() ||
    (name[0] || "?").toUpperCase()
  );
}
function updateFilterCache() {
  cachedSortedLocations = [...allLocations].sort((a, b) => b.length - a.length);
  const cats = allCategories[currentTable] || [];
  cachedSortedCategories = [...cats].sort((a, b) => b.length - a.length);
}


//  PORTAL MANAGEMENT
function getDefaultPortalId() {
  try {
    const profile = JSON.parse(localStorage.getItem("userProfileData") || "{}");
    const onboarding = JSON.parse(
      localStorage.getItem("onboardingSegmentData") || "{}",
    );
    // Check every place the preference may live. PREF_TO_PORTAL maps both the
    // career-form job_preference values and the onboarding looking_for labels.
    const pref =
      localStorage.getItem("userJobPreference") ||
      profile.job_preference ||
      profile.looking_for ||
      onboarding.looking_for;
    return PREF_TO_PORTAL[pref] || "industrial";
  } catch (_) {
    return "industrial";
  }
}

function switchPortal(portalId) {
  if (portalId === currentPortalId) return;
  const url = PORTAL_URLS[portalId];
  if (url) window.location.href = url;
}

// Redirect the home page to the user's preferred portal, once per browser session.
// Returns true if a redirect was triggered (caller should stop further init).
function maybeRedirectToPreferredPortal(pageConfig) {
  const params = new URLSearchParams(window.location.search);
  if (params.has("id")) return false; // Do not redirect if user opened a specific job!
  if (!pageConfig.isHome) return false;
  if (sessionStorage.getItem("msc_portal_redirected")) return false;
  const defaultId = getDefaultPortalId();
  if (defaultId && defaultId !== "industrial" && PORTAL_URLS[defaultId]) {
    sessionStorage.setItem("msc_portal_redirected", "1");
    window.location.href = PORTAL_URLS[defaultId];
    return true;
  }
  return false;
}

function renderPortalChips() {
  if (!dom.portalChips) return;
  const preferred = getDefaultPortalId() || "industrial";
  const sorted = [...PORTALS].sort((a, b) => {
    if (a.id === preferred) return -1;
    if (b.id === preferred) return 1;
    return 0;
  });
  dom.portalChips.innerHTML = sorted
    .map((p) => {
      if (p.id === currentPortalId) {
        return `<span class="portal-chip active">${p.label}</span>`;
      }
      return `<a href="${PORTAL_URLS[p.id]}" class="portal-chip">${p.label}</a>`;
    })
    .join("");
}


// Helper to return public columns (excluding protected Application ID)
// Locations are stored with one name per city (migration 202611060004: Bangalore = Bengaluru, Gurgaon = Gurugram...).
// A student typing the other name still finds them, and older rows that kept the other name still match.
const CITY_ALIASES = [
    ['bengaluru', 'bangalore'], ['gurugram', 'gurgaon'], ['mumbai', 'bombay'], ['kolkata', 'calcutta'],
    ['chennai', 'madras'], ['vadodara', 'baroda'], ['kochi', 'cochin'], ['mysuru', 'mysore'],
    ['mangaluru', 'mangalore'], ['thiruvananthapuram', 'trivandrum'], ['delhi', 'new delhi'],
];

function expandLocationTerms(locations) {
    const terms = [];
    const add = (t) => { if (t && !terms.some(x => x.toLowerCase() === t.toLowerCase())) terms.push(t); };
    for (const loc of locations) {
        add(loc);
        const low = String(loc).trim().toLowerCase();
        for (const group of CITY_ALIASES) {
            if (group.includes(low)) group.forEach(add);
        }
    }
    return terms;
}

function getPublicJobSelectColumns(tableName) {
  let columns =
    'id, Company, Job_Title, Location, Salary, Description, Created_At, Category, application_count, posts_link, "Primary Domain", reposted_at';
  if (tableName === "Fresher Jobs") {
    columns += ', Experience, yoe, "Secondary Domain", Tags, "CTC Range", "Company Type", "Industry Type"';
  } else if (tableName === "Semi Qualified Jobs") {
    columns += ', Experience, "Secondary Domain", Tags, "Company Type", "Industry Type"';
  } else if (tableName === "Industrial Training Job Portal") {
    columns += ', "Stipend Range", "Functional Tags", "Technology Tags", is_exclusive, "Company Type", "Industry Type", joining_label';
  } else if (tableName === "Articleship Jobs") {
    columns += ', "Exposure Tags", "Firm Type", "Client Exposure Tags", "Stipend Range", is_exclusive';
  }
  return columns;
}

// Hidden vacancies (third-party reposts and the like) stay in the table but never show on the site.
// hiddenFilterOff covers the time before the `hidden` column exists (or can't be read): show everything rather
// than nothing.
let hiddenFilterOff = false;

function excludeHidden(query) {
  return hiddenFilterOff ? query : query.not("hidden", "is", true);
}

// Only an error about the `hidden` column itself turns the filter off (missing, or not readable for this visitor).
function isHiddenColumnError(error) {
  const message = (error && error.message) || "";
  return /\bhidden\b/i.test(message) && /does not exist|could not find|permission denied/i.test(message);
}

// If is_exclusive isn't in the database yet (before its migration runs), drop it from a select.
// Same for reposted_at (migration 202611170001, run from master).
// The hidden column: turn the filter off and retry with the same columns (callers wrap their query in excludeHidden).
// Decided on the error, not the flag: another query may have turned the filter off while this one was in flight.
function withoutMissingExclusive(cols, error) {
  const message = (error && error.message) || "";
  if (isHiddenColumnError(error)) {
    hiddenFilterOff = true;
    return cols;
  }
  if (/reposted_at/.test(message) && cols.includes(", reposted_at")) return cols.replace(", reposted_at", "");
  // joining_label (migration 202611060002) missing or not readable: list without the joining pill.
  if (/joining_label/.test(message) && cols.includes(", joining_label")) return cols.replace(", joining_label", "");
  if (/is_exclusive/.test(message) && cols.includes(", is_exclusive")) return cols.replace(", is_exclusive", "");
  return null;
}

// Articleship exclusives are free to apply (ICAI Regulation 47: nothing may be charged to an articled
// assistant for an engagement). On the other portals exclusives stay for enrolled members.
function isExclusiveLocked(job) {
  return !!(job && job.is_exclusive) && currentTable !== "Articleship Jobs" && !isEnrolledSync("Industrial Training Job Portal");
}

//  TRENDING SECTION
async function fetchTrendingJobs() {
  if (!dom.trendingSection || !dom.trendingScroll) return;
  dom.trendingScroll.innerHTML = `<div class="trending-placeholder">${[0, 1, 2].map(() => '<div class="trending-card-skeleton"></div>').join("")}</div>`;
  try {
    const trendingQuery = (cols) => excludeHidden(supabaseClient
      .from(currentTable)
      .select(cols))
      // "Trending Today" is about open vacancies: without this, all-time counts put months-old jobs on top.
      .gte("Created_At", new Date(Date.now() - JOB_EXPIRATION_DAYS * 24 * 60 * 60 * 1000).toISOString())
      .order("application_count", { ascending: false, nullsFirst: false })
      .limit(8);
    const selectCols = getPublicJobSelectColumns(currentTable);
    let { data, error } = await trendingQuery(selectCols);
    const trendingFallback = withoutMissingExclusive(selectCols, error);
    if (trendingFallback) ({ data, error } = await trendingQuery(trendingFallback));
    if (error) throw error;
    const jobs = (data || []).filter((j) => (j.application_count || 0) > 0);
    if (jobs.length === 0) {
      dom.trendingSection.style.display = "none";
      return;
    }
    dom.trendingSection.style.display = "block";
    dom.trendingScroll.innerHTML = jobs
      .map((job, i) => renderTrendingCard(job, i))
      .join("");
    dom.trendingScroll.querySelectorAll(".trending-card").forEach((card, i) => {
      card.addEventListener("click", () => showJobDetail(jobs[i]));
    });
  } catch (_) {
    dom.trendingSection.style.display = "none";
  }
}

// Exclusive articleship vacancies that match the current filters and are under 15 days old.
async function fetchPinnedExclusives(buildQuery, selectCols) {
  try {
    const cutoff = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await buildQuery(selectCols).eq("is_exclusive", true).gte("Created_At", cutoff);
    // buildQuery already orders them by the sort the student picked.
    return error || !Array.isArray(data) ? [] : data;
  } catch (_) {
    return [];
  }
}

function hasReviewRating(info) {
  return Boolean(info && info.count > 0 && typeof info.avgOverall === "number" && !Number.isNaN(info.avgOverall));
}

// One short line of what students reported about a firm, built from review counts (no review text).
// A fact shows only when at least 60% of the answers agree.
function buildReviewFactsHtml(info) {
  if (!info || !(info.count > 0)) return "";
  const facts = [];
  if (info.stipendMedian) facts.push(`Stipend ~₹${Number(info.stipendMedian).toLocaleString("en-IN")}`);
  if (info.stipendAnswers > 0) {
    if (info.stipendOnTime / info.stipendAnswers >= 0.6) facts.push("Stipend paid on time");
    else if (info.stipendDelayed / info.stipendAnswers >= 0.6) facts.push("Stipend delays reported");
  }
  if (info.leaveAnswers > 0) {
    if (info.leaveEasy / info.leaveAnswers >= 0.6) facts.push("Leave easy to get");
    else if (info.leaveDifficult / info.leaveAnswers >= 0.6) facts.push("Leave hard to get");
  }
  if (facts.length === 0) return "";
  const who = `${info.count} student review${info.count > 1 ? "s" : ""}`;
  const safe = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  return `<p class="jc-review-facts"><i class="fa-solid fa-comments" aria-hidden="true"></i> <span>From ${safe(who)}: ${facts.map(safe).join(" · ")}</span></p>`;
}

function toReviewInfo(name, row) {
  if (!row) return { firmName: name, avgOverall: null, count: 0 };
  const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  return {
    firmName: row.firm_name || name,
    avgOverall: num(row.avg_overall),
    count: Number(row.review_count) || 0,
    stipendMedian: num(row.stipend_median),
    stipendAnswers: Number(row.stipend_answers) || 0,
    stipendOnTime: Number(row.stipend_on_time) || 0,
    stipendDelayed: Number(row.stipend_delayed) || 0,
    leaveAnswers: Number(row.leave_answers) || 0,
    leaveEasy: Number(row.leave_easy) || 0,
    leaveDifficult: Number(row.leave_difficult) || 0,
  };
}

// Review summaries for the companies on this page, matching spellings of the same firm
// ("K K & Co." = "K K and Company"; S R Batliboi = EY). Updates the cards already shown.
const reviewSummaryDone = new Set();
// False after get_firm_review_summaries fails once (e.g. before its migration).
let reviewSummaryRpcAvailable = true;
async function fetchReviewSummariesFor(jobs) {
  const names = Array.from(new Set((jobs || []).map((j) => (j.Company || "").trim())
    .filter((n) => n && !reviewSummaryDone.has(n.toLowerCase()))));
  if (names.length === 0 || !reviewSummaryRpcAvailable) return;
  try {
    const { data, error } = await supabaseClient.rpc("get_firm_review_summaries", { p_names: names });
    if (error || !Array.isArray(data)) {
      reviewSummaryRpcAvailable = false; // before the function exists: keep the exact-name ratings
      return;
    }
    const byName = new Map(data.map((r) => [String(r.name || "").trim().toLowerCase(), r]));
    names.forEach((n) => {
      const key = n.toLowerCase();
      reviewSummaryDone.add(key);
      if (byName.has(key)) firmReviewsMap.set(key, toReviewInfo(n, byName.get(key)));
    });
    refreshCardReviews();
  } catch (_) { /* ratings are optional */ }
}

function refreshCardReviews() {
  if (currentTable !== "Articleship Jobs" || !dom.jobsList) return;
  dom.jobsList.querySelectorAll(".job-card-new[data-company]").forEach((card) => {
    const info = firmReviewsMap.get(card.dataset.company);
    if (!info) return;
    const chips = card.querySelector(".jc-chips");
    if (chips && hasReviewRating(info)) {
      // The first render may already show a chip from the exact-name ratings: update it to the matched summary.
      let a = card.querySelector(".jc-chip-rating");
      if (!a) {
        a = document.createElement("a");
        a.className = "jc-chip jc-chip-rating";
        a.style.cssText = "background: #fef9c3; color: #854d0e; border-color: #fde047; font-weight: 700; text-decoration: none;";
        a.addEventListener("click", (e) => e.stopPropagation());
        const exclusive = chips.querySelector(".jc-chip:not(.jc-chip-domain)");
        if (exclusive && /Exclusive/.test(exclusive.textContent)) exclusive.after(a); else chips.prepend(a);
      }
      a.href = `/articleship-firm-review.html?firm=${encodeURIComponent(info.firmName || "")}`;
      a.innerHTML = `<i class="fa-solid fa-star" style="color: #ca8a04; margin-right: 4px;"></i>${info.avgOverall.toFixed(1)} (${info.count})`;
    }
  });
}

async function fetchFirmReviews() {
  try {
    const { data, error } = await supabaseClient
      .from('articleship_firm_reviews_public')
      .select('firm_name, overall_rating');
    if (error) throw error;

    const groups = {};
    (data || []).forEach((r) => {
      if (!r.firm_name) return;
      const key = r.firm_name.trim().toLowerCase();
      if (!groups[key]) {
        groups[key] = {
          firmName: r.firm_name.trim(),
          ratings: [],
          count: 0,
        };
      }
      if (typeof r.overall_rating === 'number') {
        groups[key].ratings.push(r.overall_rating);
      }
      groups[key].count++;
    });

    firmReviewsMap.clear();
    for (const key in groups) {
      const g = groups[key];
      const avg = g.ratings.length
        ? g.ratings.reduce((a, b) => a + b, 0) / g.ratings.length
        : null;
      firmReviewsMap.set(key, {
        firmName: g.firmName,
        avgOverall: avg,
        count: g.count,
      });
    }
  } catch (err) {
    console.warn('Failed to load firm reviews for rating display:', err);
  }
}

function renderTrendingCard(job, _idx) {
  const initials = getInitials(job.Company || "");
  const isStipend =
    currentTable === "Industrial Training Job Portal" ||
    currentTable === "Articleship Jobs";
  const salaryStr = job.Salary ? `₹${job.Salary}${isStipend ? "/mo" : ""}` : "";
  const location = job.Location ? job.Location.split(",")[0] : "";
  const meta = [location, salaryStr].filter(Boolean).join(" · ");
  return `
        <button class="trending-card">
            <div class="tc-deco1"></div>
            <div class="tc-deco2"></div>
            <div class="tc-top">
                <div class="tc-avatar">${initials}</div>
            </div>
            <div class="tc-body">
                <div class="tc-name">${job.Company || "Company"}</div>
                <div class="tc-role">${plainJobTitle(job) ? jobTitleHtml(job, currentTable) : job.Category || ""}</div>
            </div>
            <div class="tc-footer-row">
                ${meta ? `<div class="tc-meta" style="margin-top:0">${meta}</div>` : "<div></div>"}
                <div class="tc-apply">Apply →</div>
            </div>
        </button>`;
}

//  JOB LIST
function renderJobCard(job) {
  const colors = getCompanyColors(job.Company || "");
  const initials = getInitials(job.Company || "");
  const isApplied = appliedJobIds.has(job.id);
  const portalLabel =
    PORTALS.find((p) => p.id === currentPortalId)?.label || "";

  const isStipend = currentTable === "Industrial Training Job Portal" || currentTable === "Articleship Jobs";
  const primaryDomain = job['Primary Domain'] || job.Category || '';
  const secondaryDomain = (currentTable === 'Fresher Jobs' || currentTable === 'Semi Qualified Jobs') ? job['Secondary Domain'] : null;
  const companyType = job['Company Type'];
  const firmType = job['Firm Type'] || (job.firm_size && job.firm_size !== 'Other' ? job.firm_size : '');
  const industryType = job['Industry Type'];
  const postedText = getPostedLabel(job);

  const isExclusive = !!job.is_exclusive;
  const isLocked = isExclusiveLocked(job);

  const companyKey = (job.Company || "").trim().toLowerCase();
  const ratingInfo = currentTable === "Articleship Jobs" ? firmReviewsMap.get(companyKey) : null;

  const card = document.createElement("article");
  card.className = "job-card-new" + (isExclusive ? " job-card-exclusive" : "");
  card.dataset.jobId = job.id;
  card.dataset.company = companyKey;
  card.innerHTML = `
        <div class="jc-top">
            <div class="jc-avatar" style="background:${colors.bg};color:${colors.fg}">${initials}</div>
            <div class="jc-info">
                <div class="jc-role">${job.Company || "N/A"}</div>
                ${plainJobTitle(job) ? `<div class="jc-title">${jobTitleHtml(job, currentTable)}</div>` : ''}
                ${job.Location ? `<div class="jc-company">${job.Location.split(",")[0]}</div>` : ""}
            </div>
            <button class="jc-bookmark${isBookmarked(job.id, currentTable) ? " saved" : ""}" aria-label="Save">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="${isBookmarked(job.id, currentTable) ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M6 4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4z"/>
                </svg>
            </button>
        </div>
        <div class="jc-chips">
            ${isJobExpired(job.Created_At) ? `<span class="jc-chip jc-chip-expired">Expired</span>` : ""}
            ${formatDeadline(job) && !isJobExpired(job.Created_At) ? `<span class="jc-chip jc-chip-deadline">${formatDeadline(job)}</span>` : ""}
            ${isExclusive ? `<span class="jc-chip" style="background: linear-gradient(135deg, #f59e0b, #d97706); color: #fff; border-color: #d97706; font-weight: 700;">⭐ Exclusive</span>` : ""}
            ${hasReviewRating(ratingInfo) ? `<a href="/articleship-firm-review.html?firm=${encodeURIComponent(ratingInfo.firmName || job.Company || '')}" class="jc-chip jc-chip-rating" style="background: #fef9c3; color: #854d0e; border-color: #fde047; font-weight: 700; text-decoration: none;" onclick="event.stopPropagation();"><i class="fa-solid fa-star" style="color: #ca8a04; margin-right: 4px;"></i>${ratingInfo.avgOverall.toFixed(1)} (${ratingInfo.count})</a>` : ""}
            ${primaryDomain ? `<span class="jc-chip jc-chip-domain">${primaryDomain}</span>` : ""}
            ${currentTable === "Industrial Training Job Portal" && job.joining_label ? `<span class="jc-chip jc-chip-joining"><i class="fa-regular fa-calendar-check" style="margin-right: 4px;"></i>${job.joining_label}</span>` : ""}
            ${secondaryDomain ? `<span class="jc-chip jc-chip-domain" style="background-color: #e0f2fe; color: #0369a1; border-color: #bae6fd;">${secondaryDomain}</span>` : ""}
            ${companyType ? `<span class="jc-chip"><i class="fa-solid fa-building" style="margin-right: 4px; color: #94a3b8;"></i>${companyType}</span>` : ""}
            ${firmType ? `<span class="jc-chip"><i class="fa-solid fa-briefcase" style="margin-right: 4px; color: #94a3b8;"></i>${firmType}</span>` : ""}
            ${job.transfer_accepted === true ? `<span class="jc-chip"><i class="fa-solid fa-right-left" style="margin-right: 4px; color: #94a3b8;"></i>Transfer cases welcome</span>` : ""}
            ${industryType ? `<span class="jc-chip"><i class="fa-solid fa-industry" style="margin-right: 4px; color: #94a3b8;"></i>${industryType}</span>` : ""}
            ${job.Experience ? `<span class="jc-chip">${job.Experience}</span>` : ""}
        </div>
        <div class="jc-divider"></div>
        <div class="jc-footer">
            <div class="jc-footer-left">
                ${(() => {
                  if (job.Salary) {
                    const period = isStipend ? '<span class="jc-salary-period">/month</span>' : "";
                    return `<div class="jc-salary">₹${job.Salary}${period}</div>`;
                  } else if (currentTable === "Fresher Jobs" && job["CTC Range"]) {
                    return `<div class="jc-salary">${job["CTC Range"]}</div>`;
                  } else if (isStipend && job["Stipend Range"]) {
                    let range = job["Stipend Range"];
                    if (range && /^\d+/.test(range.trim())) {
                      range = `₹${range}`;
                    }
                    const period = isStipend ? '<span class="jc-salary-period">/month</span>' : "";
                    return `<div class="jc-salary">${range}${period}</div>`;
                  } else if (formatPayRange(job, isAnnualPayTable())) {
                    // Pay read from the vacancy text (pay_min / pay_max).
                    return `<div class="jc-salary">${formatPayRange(job, isAnnualPayTable())}</div>`;
                  } else {
                    return "";
                  }
                })()}
                ${postedText ? `<div class="jc-meta">${postedText}</div>` : ""}
            </div>
            <button class="jc-apply-btn${isApplied ? " applied" : ""}${isLocked ? " exclusive-locked-btn" : ""}" style="${isLocked ? "background: linear-gradient(135deg, #f59e0b, #d97706) !important; color: white !important; border: none !important;" : ""}">${isLocked ? "Exclusive" : isApplied ? "✓ Applied" : "Apply →"}</button>
        </div>`;

  card.addEventListener("click", (e) => {
    if (!e.target.closest(".jc-bookmark")) showJobDetail(job);
  });
  card.querySelector(".jc-bookmark").addEventListener("click", (e) => {
    e.stopPropagation();
    const bm = e.currentTarget;
    const nowSaved = toggleBookmark(job, currentTable);
    bm.classList.toggle("saved", nowSaved);
    bm.querySelector("svg").setAttribute(
      "fill",
      nowSaved ? "currentColor" : "none",
    );
    showToast(nowSaved ? "Job saved!" : "Removed from saved", "info");
  });
  return card;
}

async function fetchJobs() {
  if (isFetching) return;
  isFetching = true;
  if (page === 0 && dom.loader) dom.loader.style.display = "flex";
  const sentinelSpinner = document.querySelector(".sentinel-spinner");
  if (page > 0 && sentinelSpinner) sentinelSpinner.style.display = "block";

  try {
    let selectCols = getPublicJobSelectColumns(currentTable);
    if (jobFilterColumnsAvailable) selectCols += extraSelectColumns(currentTable);
    const buildQuery = (cols, useFilterColumns) => {
    let query = excludeHidden(supabaseClient.from(currentTable).select(cols));

    if (state.keywords.length > 0) {
      const ors = state.keywords.map((k) => {
        const t = k.trim().replace(/\s+/g, "%");
        return `Company.ilike."%${t}%",Job_Title.ilike."%${t}%",Description.ilike."%${t}%",Category.ilike."%${t}%",Location.ilike."%${t}%"`;
      });
      query = query.or(ors.join(","));
    }
    if (state.locations.length > 0) {
      query = query.or(
        expandLocationTerms(state.locations).map((l) => `Location.ilike."%${l}%"`).join(","),
      );
    }
    if (state.categories.length > 0) {
      query = query.or(
        state.categories.map((c) => `Category.ilike."%${c}%"`).join(","),
      );
    }
    // pay_min / pay_max hold the stipend (per month) or salary (per year) read from the vacancy,
    // so a range matches every job whose pay range overlaps it.
    const payLow = useFilterColumns ? "pay_max" : "Salary";
    const payHigh = useFilterColumns ? "pay_min" : "Salary";
    if (state.salary) {
      if (state.salary.endsWith("+")) {
        const min = parseInt(state.salary);
        if (!isNaN(min)) query = query.gte(payLow, min);
      } else if (state.salary.includes("-")) {
        const [min, max] = state.salary.split("-").map(Number);
        if (!isNaN(min) && !isNaN(max))
          query = query.gte(payLow, min).lte(payHigh, max);
      }
    }
    if (currentTable === "Fresher Jobs") {
      query = query.or("yoe.is.null,yoe.lte.1");
      query = query.eq("Experience", currentExperience || "Freshers");
    } else if (currentExperience && currentTable === "Semi Qualified Jobs") {
      query = query.eq("Experience", currentExperience);
    }
    if (
      state.applicationStatus === "not_applied" &&
      currentSession &&
      appliedJobIds.size > 0
    ) {
      query = query.not("id", "in", `(${Array.from(appliedJobIds).join(",")})`);
    }
    if (useFilterColumns) {
      query = applyJobFilters(query, currentJobPortal(), state.extra, new Date(), JOB_FILTER_OPTIONS);
    }

    let sortCol = "Created_At",
      isAsc = false;
    if (state.sortBy === "salary_asc") {
      sortCol = useFilterColumns ? "pay_min" : "Salary";
      isAsc = true;
    } else if (state.sortBy === "salary_desc") {
      sortCol = useFilterColumns ? "pay_max" : "Salary";
      isAsc = false;
    }
    query = query
      .order(sortCol, { ascending: isAsc, nullsFirst: false })
      .order("id", { ascending: false });
    query = query.range(page * limit, (page + 1) * limit - 1);
    return query;
    };

    let { data, error } = await buildQuery(selectCols, jobFilterColumnsAvailable);
    // Failsafes for columns the database does not have yet (filter columns, is_exclusive).
    // Either can come first, so retry until neither applies.
    for (let retry = 0; retry < 3 && error; retry++) {
      const missingColumnFallback = withoutMissingExclusive(selectCols, error);
      if (missingColumnFallback) {
        selectCols = missingColumnFallback;
      } else if (jobFilterColumnsAvailable && isMissingFilterColumnError(error)) {
        console.warn("Structured filter columns are not available yet; using the basic filters.", error.message);
        jobFilterColumnsAvailable = false;
        state.extra = {};
        renderStructuredFilters();
        renderActiveFilters();
        selectCols = selectCols.replace(extraSelectColumns(currentTable), "");
      } else {
        const fallbackCols = withoutMissingExclusive(selectCols, error);
        if (!fallbackCols) break;
        selectCols = fallbackCols;
      }
      ({ data, error } = await buildQuery(selectCols, jobFilterColumnsAvailable));
    }
    if (!error && data && state.sortBy === "popular") {
      data.sort(
        (a, b) => (b.application_count || 0) - (a.application_count || 0),
      );
    }
    if (error) throw error;
    // Rows the database returned for this page, before pinning: decides paging.
    const dbPageLength = Array.isArray(data) ? data.length : 0;

    // Articleship: exclusive vacancies sit on top of page 1; later pages skip them.
    if (data) {
      if (page === 0) pinnedExclusiveIds = new Set();
      if (page === 0 && currentTable === "Articleship Jobs" && selectCols.includes("is_exclusive")) {
        const pinned = await fetchPinnedExclusives((cols) => buildQuery(cols, jobFilterColumnsAvailable), selectCols);
        if (pinned.length > 0) {
          pinned.forEach((job) => pinnedExclusiveIds.add(job.id));
          data = [...pinned, ...data.filter((job) => !pinnedExclusiveIds.has(job.id))];
        }
      } else if (page > 0 && pinnedExclusiveIds.size > 0) {
        data = data.filter((job) => !pinnedExclusiveIds.has(job.id));
      }
    }

    if (data && data.length > 0) {
      const frag = document.createDocumentFragment();
      data.forEach((job) => frag.appendChild(renderJobCard(job)));
      if (dom.jobsList) dom.jobsList.appendChild(frag);
      page++;
      hasMoreData = dbPageLength === limit;
      if (currentTable === "Articleship Jobs") fetchReviewSummariesFor(data);
    } else {
      hasMoreData = false;
      if (page === 0 && dom.jobsList) {
        dom.jobsList.innerHTML = `
                    <div class="no-jobs-state">
                        <div class="no-jobs-icon">🔍</div>
                        <div class="no-jobs-title">No jobs found</div>
                        <div class="no-jobs-sub">Try different filters or search terms</div>
                    </div>`;
      }
    }
  } catch (err) {
    if (page === 0 && dom.jobsList) {
      const isNetwork =
        (err.message || "").toLowerCase().includes("fetch") ||
        (err.message || "").toLowerCase().includes("network");
      dom.jobsList.innerHTML = isNetwork
        ? `<div class="no-jobs-state"><div class="no-jobs-icon">🔧</div><div class="no-jobs-title">Under Maintenance</div><div class="no-jobs-sub">We'll be back in 30 minutes.</div></div>`
        : `<div class="no-jobs-state"><div class="no-jobs-sub" style="color:#DC2626">Error: ${err.message}</div></div>`;
    }
  } finally {
    isFetching = false;
    if (dom.loader) dom.loader.style.display = "none";
    if (sentinelSpinner) sentinelSpinner.style.display = "none";
    renderActiveFilters();
  }
}

function resetAndFetch() {
  clearTimeout(debounceTimeout);
  debounceTimeout = setTimeout(() => {
    page = 0;
    hasMoreData = true;
    if (dom.jobsList) dom.jobsList.innerHTML = "";
    if (dom.jobsCount) dom.jobsCount.textContent = "";
    fetchJobs();
  }, 300);
}

function setupInfiniteScroll() {
  const sentinel = document.getElementById("sentinel");
  if (!sentinel) return;
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && hasMoreData && !isFetching) fetchJobs();
      });
    },
    { rootMargin: "200px", threshold: 0.1 },
  );
  observer.observe(sentinel);
}

//  SEARCH
function processSearch(inputEl) {
  let value = inputEl.value.trim();
  if (!value) return;
  if (!cachedSortedLocations || !cachedSortedCategories) updateFilterCache();

  const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const existingLocations = new Set(
    state.locations.map((l) => l.toLowerCase()),
  );
  const existingCategories = new Set(
    state.categories.map((c) => c.toLowerCase()),
  );
  const existingKeywords = new Set(state.keywords);

  const extract = (list, existingSet, targetArr) => {
    for (const item of list) {
      if (existingSet.has(item.toLowerCase())) continue;
      const regex = new RegExp(
        `(^|[\\s,])${escapeRegExp(item)}(?=$|[\\s,])`,
        "gi",
      );
      if (regex.test(value)) {
        targetArr.push(item);
        existingSet.add(item.toLowerCase());
        value = value.replace(regex, " ");
      }
    }
  };
  extract(cachedSortedLocations || [], existingLocations, state.locations);
  extract(cachedSortedCategories || [], existingCategories, state.categories);

  const rest = value.trim();
  if (rest) {
    rest
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .forEach((term) => {
        const clean = term.replace(/\s+/g, " ");
        if (clean && !existingKeywords.has(clean)) {
          state.keywords.push(clean);
          existingKeywords.add(clean);
        }
      });
  }
  inputEl.value = "";
  renderActiveFilters();
  resetAndFetch();
}

function renderActiveFilters() {
  if (!dom.activeFiltersBar) return;
  const pills = [
    ...state.keywords.map((k) => ({ text: k, type: "keywords", val: k })),
    ...state.locations.map((l) => ({ text: l, type: "locations", val: l })),
    ...state.categories.map((c) => ({ text: c, type: "categories", val: c })),
    ...(state.salary
      ? [{ text: `Stipend: ${state.salary}`, type: "salary", val: "" }]
      : []),
    ...(jobFilterColumnsAvailable
      ? describeJobFilters(currentJobPortal(), state.extra, JOB_FILTER_OPTIONS).map((p) => ({
          text: p.label, type: `extra:${p.key}`, val: Array.isArray(state.extra[p.key]) ? p.value : "",
        }))
      : []),
  ];
  if (pills.length === 0) {
    dom.activeFiltersBar.style.display = "none";
    return;
  }
  dom.activeFiltersBar.style.display = "flex";
  dom.activeFiltersBar.innerHTML = pills
    .map(
      (p) => `
        <span class="active-filter-tag">
            ${p.text}
            <button class="filter-tag-remove" data-type="${p.type}" data-val="${String(p.val).replace(/"/g, "&quot;")}">×</button>
        </span>`,
    )
    .join("");
  dom.activeFiltersBar.querySelectorAll(".filter-tag-remove").forEach((btn) => {
    btn.addEventListener("click", () => {
      const { type, val } = btn.dataset;
      if (type === "salary") state.salary = "";
      else if (type.startsWith("extra:")) state.extra = withoutFilterValue(state.extra, type.slice(6), val || undefined);
      else state[type] = state[type].filter((i) => i !== val);
      renderActiveFilters();
      resetAndFetch();
    });
  });
}

//  FILTER SHEET
function showFilterSheet() {
  const overlay = dom.filterSheetOverlay || document.getElementById("filterSheetOverlay");
  if (overlay) overlay.classList.add("show");
  document.body.style.overflow = "hidden";
  if (dom.sortBySelect) dom.sortBySelect.value = state.sortBy;
  renderLocationPills();
  renderStatusToggles();
  setupLocationDropdown();
  extraBeforeSheet = { ...state.extra };
  syncJobFilters(document.getElementById("jobFiltersMobile"), state.extra);
}

function hideFilterSheet() {
  const overlay = dom.filterSheetOverlay || document.getElementById("filterSheetOverlay");
  if (overlay) overlay.classList.remove("show");
  document.body.style.overflow = "";
  // Closed without "Apply": throw away the structured filter changes made in the sheet.
  if (extraBeforeSheet) {
    state.extra = extraBeforeSheet;
    extraBeforeSheet = null;
    syncJobFilters(document.getElementById("jobFiltersMobile"), state.extra);
  }
}

function renderLocationPills() {
  if (!dom.locationPills) return;
  dom.locationPills.innerHTML = state.locations
    .map(
      (l) => `
        <span class="filter-pill">${l}
            <button data-loc="${l}">×</button>
        </span>`,
    )
    .join("");
  dom.locationPills.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.locations = state.locations.filter((l) => l !== btn.dataset.loc);
      renderLocationPills();
    });
  });
}

function renderStatusToggles() {
  document.querySelectorAll("#filterSheet .pill-toggle").forEach((btn) => {
    btn.classList.toggle(
      "active",
      btn.dataset.value === state.applicationStatus,
    );
  });
}

function setupLocationDropdown() {
  const input = dom.locationInput;
  const dropdown = dom.locationDropdown;
  if (!input || !dropdown) return;

  input.oninput = () => {
    const q = input.value.trim().toLowerCase();
    if (!q) {
      dropdown.classList.remove("show");
      return;
    }
    const matches = (allLocations || [])
      .filter(
        (l) => l.toLowerCase().includes(q) && !state.locations.includes(l),
      )
      .slice(0, 8);
    if (matches.length === 0) {
      dropdown.classList.remove("show");
      return;
    }
    dropdown.innerHTML = matches
      .map((l) => `<div class="filter-dropdown-item">${l}</div>`)
      .join("");
    dropdown.classList.add("show");
    dropdown.querySelectorAll(".filter-dropdown-item").forEach((item, i) => {
      item.addEventListener("click", () => {
        if (!state.locations.includes(matches[i]))
          state.locations.push(matches[i]);
        input.value = "";
        dropdown.classList.remove("show");
        renderLocationPills();
      });
    });
  };
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const val = input.value.trim();
      if (val && !state.locations.includes(val)) state.locations.push(val);
      input.value = "";
      dropdown.classList.remove("show");
      renderLocationPills();
    }
  };
}

function getSalaryMinVal(val) {
  if (!val) return 0;
  if (val.endsWith("+")) return parseInt(val, 10) || 0;
  if (val.includes("-")) return parseInt(val.split("-")[0], 10) || 0;
  return 0;
}

function getSalaryMaxVal(val, maxVal) {
  if (!val) return maxVal;
  if (val.endsWith("+")) return maxVal;
  if (val.includes("-")) return parseInt(val.split("-")[1], 10) || maxVal;
  return maxVal;
}

function formatSalaryTriggerLabel(val, isFresher, isStipend, maxVal) {
  if (!val) return "Any " + (isStipend ? "Stipend" : "Salary");
  const min = getSalaryMinVal(val);
  const max = getSalaryMaxVal(val, maxVal);
  if (min === 0 && max >= maxVal) return "Any " + (isStipend ? "Stipend" : "Salary");
  if (max >= maxVal) {
    return isFresher ? `₹${(min / 100000).toFixed(1)} LPA+` : `₹${min.toLocaleString("en-IN")}+`;
  }
  return isFresher ? `₹${(min / 100000).toFixed(1)} - ₹${(max / 100000).toFixed(1)} LPA` : `₹${min.toLocaleString("en-IN")} - ₹${max.toLocaleString("en-IN")}`;
}

function populateSalaryFilter() {
  if (!dom.salaryFilter) return;

  // Fresher and Semi Qualified pay is stored per year (Semi Qualified median about ₹6 LPA).
  const isFresher = currentTable === "Fresher Jobs" || currentTable === "Semi Qualified Jobs";
  const maxVal = isFresher ? 3000000 : 100000;
  const stepVal = isFresher ? 50000 : 1000;
  const isStipend = currentTable === "Industrial Training Job Portal" || currentTable === "Articleship Jobs";

  const curMin = getSalaryMinVal(state.salary);
  const curMax = getSalaryMaxVal(state.salary, maxVal);

  dom.salaryFilter.className = "custom-select filter-custom-select";
  dom.salaryFilter.style.position = "relative";
  dom.salaryFilter.innerHTML = `
    <button class="custom-select-trigger" type="button" id="portalSalaryTrigger">
      <span class="cs-label" id="portalSalaryLabel">${formatSalaryTriggerLabel(state.salary, isFresher, isStipend, maxVal)}</span>
      <svg class="cs-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>
    </button>
    <div class="cs-dropdown stipend-popover-menu" id="portalSalaryDropdown" style="display: none; padding: 0;">
      <div class="stipend-slider-container">
        <div class="stipend-inputs-row">
          <div class="stipend-input-wrap">
            <span class="currency-symbol">₹</span>
            <input type="number" id="ps-min-input" min="0" max="${maxVal}" step="${stepVal}" placeholder="Min" value="${curMin}">
          </div>
          <span class="stipend-to-label">to</span>
          <div class="stipend-input-wrap">
            <span class="currency-symbol">₹</span>
            <input type="number" id="ps-max-input" min="0" max="${maxVal}" step="${stepVal}" placeholder="Max" value="${curMax}">
          </div>
        </div>

        <div class="dual-range-wrapper">
          <div class="dual-range-track" id="ps-range-track"></div>
          <input type="range" id="ps-range-min" min="0" max="${maxVal}" step="${stepVal}" value="${curMin}">
          <input type="range" id="ps-range-max" min="0" max="${maxVal}" step="${stepVal}" value="${curMax}">
        </div>

        <div class="stipend-slider-labels">
          <span>₹0</span>
          <span>${isFresher ? "30 LPA+" : "1L+"}</span>
        </div>
      </div>
    </div>
  `;

  const trigger = dom.salaryFilter.querySelector("#portalSalaryTrigger");
  const dropdown = dom.salaryFilter.querySelector("#portalSalaryDropdown");

  if (trigger && dropdown) {
    trigger.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const isOpen = dropdown.style.display === "block";
      document.querySelectorAll(".cs-dropdown").forEach(d => d.style.display = "none");
      dropdown.style.display = isOpen ? "none" : "block";
    };
    dropdown.onclick = (e) => e.stopPropagation();
  }

  const minRange = dom.salaryFilter.querySelector("#ps-range-min");
  const maxRange = dom.salaryFilter.querySelector("#ps-range-max");
  const minInput = dom.salaryFilter.querySelector("#ps-min-input");
  const maxInput = dom.salaryFilter.querySelector("#ps-max-input");
  const track = dom.salaryFilter.querySelector("#ps-range-track");
  const label = dom.salaryFilter.querySelector("#portalSalaryLabel");

  if (!minRange || !maxRange || !minInput || !maxInput || !track) return;

  function update() {
    let minVal = parseInt(minRange.value, 10);
    let maxValCurrent = parseInt(maxRange.value, 10);

    if (minVal >= maxValCurrent) {
      minVal = maxValCurrent - stepVal;
      minRange.value = minVal;
    }
    minInput.value = minVal;
    maxInput.value = maxValCurrent;

    const pctMin = (minVal / maxVal) * 100;
    const pctMax = (maxValCurrent / maxVal) * 100;
    const activeColor = "#3b82f6";
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const trackBg = isDark ? "#252836" : "#e2e8f0";
    const gradientCSS = `linear-gradient(to right, ${trackBg} 0%, ${trackBg} ${pctMin}%, ${activeColor} ${pctMin}%, ${activeColor} ${pctMax}%, ${trackBg} ${pctMax}%, ${trackBg} 100%)`;
    track.style.setProperty("background", gradientCSS, "important");

    if (minVal === 0 && maxValCurrent >= maxVal) {
      state.salary = "";
    } else if (maxValCurrent >= maxVal) {
      state.salary = `${minVal}+`;
    } else {
      state.salary = `${minVal}-${maxValCurrent}`;
    }

    if (label) label.textContent = formatSalaryTriggerLabel(state.salary, isFresher, isStipend, maxVal);

    renderActiveFilters();
    resetAndFetch();
  }

  minRange.oninput = () => { minInput.value = minRange.value; update(); };
  maxRange.oninput = () => { maxInput.value = maxRange.value; update(); };
  minInput.onchange = () => {
    let val = Math.min(Math.max(parseInt(minInput.value || 0, 10), 0), parseInt(maxRange.value, 10) - stepVal);
    minRange.value = val;
    update();
  };
  maxInput.onchange = () => {
    let val = Math.min(Math.max(parseInt(maxInput.value || maxVal, 10), parseInt(minRange.value, 10) + stepVal), maxVal);
    maxRange.value = val;
    update();
  };

  const pctMin = (curMin / maxVal) * 100;
  const pctMax = (curMax / maxVal) * 100;
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  const trackBg = isDark ? "#252836" : "#e2e8f0";
  const activeColor = "#3b82f6";
  const initGradientCSS = `linear-gradient(to right, ${trackBg} 0%, ${trackBg} ${pctMin}%, ${activeColor} ${pctMin}%, ${activeColor} ${pctMax}%, ${trackBg} ${pctMax}%, ${trackBg} 100%)`;
  track.style.setProperty("background", initGradientCSS, "important");
}


let enrollmentStatusCache = null;

async function prefetchEnrollmentStatus(userId) {
  if (!userId) return;
  try {
    const { count: anyCount, error: e1 } = await supabaseClient
      .from("enrollment")
      .select("course", { count: "exact", head: true })
      .eq("uuid", userId);
    if (e1) throw e1;
    const hasAny = (anyCount || 0) > 0;
    enrollmentStatusCache = { any: hasAny, industrialTraining: false, freshers: false };
    if (hasAny) {
      const [r1, r2] = await Promise.all([
        supabaseClient
          .from("enrollment")
          .select("course", { count: "exact", head: true })
          .eq("uuid", userId)
          .eq("course", "industrial-training-mastery"),
        supabaseClient
          .from("enrollment")
          .select("course", { count: "exact", head: true })
          .eq("uuid", userId)
          .in("course", ["msc-ca-freshers-program", "msc-ca-freshers-program-legacy"]),
      ]);
      enrollmentStatusCache.industrialTraining = (r1.count || 0) > 0;
      enrollmentStatusCache.freshers = (r2.count || 0) > 0;
    }
  } catch (e) {
    console.error("Failed to prefetch enrollment:", e);
    enrollmentStatusCache = { any: false, industrialTraining: false, freshers: false };
  }
}

function isEnrolledSync(tableName) {
  if (!enrollmentStatusCache) return false;
  if (tableName === "Industrial Training Job Portal")
    return enrollmentStatusCache.industrialTraining;
  return enrollmentStatusCache.any;
}

function showExclusiveLockedModal(job) {
  if (!dom.jobDetailOverlay || !dom.jobDetailContent) return;
  const colors = getCompanyColors(job.Company || "");
  const initials = getInitials(job.Company || "");

  dom.jobDetailContent.innerHTML = `
    <div class="jd-topbar">
        <button class="jd-back-btn" id="jdExclusiveBackBtn">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5m6-6-6 6 6 6"/></svg>
        </button>
        <span class="jd-topbar-title">Exclusive Vacancy</span>
        <div class="jd-topbar-actions"></div>
    </div>
    <div class="jd-body">
        <div class="jd-hero-card">
            <div class="jd-hero-top">
                <div class="jd-hero-avatar" style="background:${colors.bg};color:${colors.fg}">${initials}</div>
                <div class="jd-hero-info">
                    <div class="jd-hero-company">${job.Company || "Company"}</div>
                    ${plainJobTitle(job) ? `<div class="jd-hero-title">${jobTitleHtml(job, currentTable)}</div>` : ''}
                    <div class="jd-hero-location">${job.Location || ""}</div>
                </div>
            </div>
            <div class="jd-meta-pills">
                <span class="jc-chip" style="background:linear-gradient(135deg,#f59e0b,#d97706);color:#fff;border-color:#d97706;font-weight:700;">⭐ Exclusive</span>
                ${job['Primary Domain'] || job.Category ? `<span class="jc-chip jc-chip-domain">${job['Primary Domain'] || job.Category}</span>` : ""}
            </div>
        </div>

        <div style="margin: 1rem 0; border-radius: 18px; overflow: hidden; border: 1.5px solid #fcd34d; background: linear-gradient(160deg, #fffbeb 0%, #fef3c7 100%);">
            <div style="padding: 1.75rem 1.25rem 1.5rem; text-align: center;">
                <div style="width: 64px; height: 64px; border-radius: 50%; background: linear-gradient(135deg, #fef3c7, #fde68a); display: flex; align-items: center; justify-content: center; margin: 0 auto 1rem; font-size: 1.75rem; box-shadow: 0 4px 16px rgba(245,158,11,0.25);">🔒</div>
                <h3 style="color: #78350f; font-size: 1.1rem; font-weight: 700; margin: 0 0 0.5rem; line-height: 1.3;">MSC Program Students Only</h3>
                <p style="color: #92400e; font-size: 0.875rem; line-height: 1.6; margin: 0 0 1.25rem;">
                    This vacancy is exclusively reserved for students enrolled in the <strong>MSC Industrial Training Program</strong>. Enroll to unlock full details and apply.
                </p>
                <div style="display: flex; flex-direction: column; gap: 0.625rem;">
                    <a href="/ca-industrial-training-program/" style="display:flex;align-items:center;justify-content:center;gap:0.5rem;padding:0.875rem 1.25rem;background:linear-gradient(135deg,#f59e0b,#d97706);color:white;border-radius:14px;font-weight:700;font-size:0.9rem;text-decoration:none;box-shadow:0 4px 16px rgba(217,119,6,0.35);letter-spacing:0.01em;">
                        <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clip-rule="evenodd"/></svg>
                        Unlock Access — Explore MSC Program
                    </a>
                    ${!currentSession ? `
                    <a href="/login.html" style="display:flex;align-items:center;justify-content:center;gap:0.4rem;padding:0.75rem 1.25rem;background:transparent;color:#92400e;border:1.5px solid #fbbf24;border-radius:14px;font-weight:600;font-size:0.85rem;text-decoration:none;">
                        Already enrolled? Sign in
                    </a>` : ""}
                </div>
            </div>
            <div style="border-top:1px solid #fde68a;padding:0.75rem 1.25rem;display:flex;align-items:center;gap:0.5rem;background:rgba(251,191,36,0.1);">
                <svg width="15" height="15" viewBox="0 0 20 20" fill="#f59e0b"><path fill-rule="evenodd" d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clip-rule="evenodd"/></svg>
                <span style="color:#78350f;font-size:0.8rem;font-weight:500;">Premium access for enrolled MSC students</span>
            </div>
        </div>

        <div class="jd-section">
            <h3 class="jd-section-title">What's included in MSC Program?</h3>
            <div style="display:flex;flex-direction:column;gap:0.625rem;margin-top:0.75rem;">
                ${[
                  ["🏢", "Exclusive industrial training placements"],
                  ["📄", "AI-powered resume & application assistance"],
                  ["👥", "Connect with industry professionals & peers"],
                  ["🎓", "Structured CA industrial training curriculum"],
                ].map(([icon, text]) => `
                  <div style="display:flex;align-items:center;gap:0.75rem;padding:0.75rem 1rem;background:var(--card,#fff);border:1px solid var(--line,#e2e8f0);border-radius:12px;">
                      <span style="font-size:1.1rem;min-width:24px;text-align:center;">${icon}</span>
                      <span style="font-size:0.85rem;color:var(--text,#1e293b);font-weight:500;">${text}</span>
                  </div>`).join("")}
            </div>
        </div>
    </div>`;

  dom.jobDetailOverlay.classList.add("show");
  document.body.style.overflow = "hidden";

  document.getElementById("jdExclusiveBackBtn")?.addEventListener("click", () => {
    dom.jobDetailOverlay.classList.remove("show");
    document.body.style.overflow = "";
  });
}

//  JOB DETAIL BOTTOM SHEET

function showJobDetail(job) {
  if (isExclusiveLocked(job)) {
    showExclusiveLockedModal(job);
    return;
  }
  if (!dom.jobDetailOverlay || !dom.jobDetailContent) return;

  const colors = getCompanyColors(job.Company || "");
  const initials = getInitials(job.Company || "");
  const isApplied = appliedJobIds.has(job.id);

  // Check BrowserGuard unlock status
  const cachedUnlocked = currentSession ? getCachedApplicationDetails(job) : null;
  const isApplicationUnlocked =
    job.__browserGuardUnlocked === true ||
    Boolean(cachedUnlocked) ||
    Boolean(job["Application ID"]);
  const effectiveApplicationId =
    cachedUnlocked?.applicationId || job["Application ID"] || "";
  const effectiveDescription =
    cachedUnlocked?.description || job.Description || "";
  const needsApplicationLoad = Boolean(currentSession) && !isApplicationUnlocked;
  const applicationJobKey = applicationDetailsKey(job);
  // True while the sheet still shows this job (not closed, not switched to another job).
  const isShowingThisJob = () =>
    dom.jobDetailOverlay?.classList.contains("show") &&
    dom.jobDetailContent?.querySelector(".jd-body")?.dataset.jobKey === applicationJobKey;

  const applyLink = isApplicationUnlocked
    ? getApplicationLink(effectiveApplicationId, job.Company)
    : "#";
  const isMailto = isApplicationUnlocked && applyLink.startsWith("mailto:");
  const industry = job['Industry Type'] || job['Company Type'] || job['Firm Type'] || '';
  const showCompanyTypePill = job['Company Type'] && job['Company Type'] !== industry;
  const showFirmTypePill = job['Firm Type'] && job['Firm Type'] !== industry;
  const ratingInfo = currentTable === "Articleship Jobs" ? firmReviewsMap.get((job.Company || "").trim().toLowerCase()) : null;

  // Build LinkedIn connect link
  const suffixPattern =
    /\b(pvt|private|ltd|limited|llp|llc|co|company|inc|corp|org|foundation|group|holdings|enterprises|solutions|services|consulting|consultancy|associates|partners|international|india|technologies?|tech)\b\.?/gi;
  let cleanedCo = (job.Company || "")
    .replace(suffixPattern, "")
    .replace(/[.,&\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const coWords =
    cleanedCo
      .split(/\s+/)
      .filter((w) => w.length > 1)
      .slice(0, 3)
      .join(" ") || (job.Company || "").split(/\s+/).slice(0, 2).join(" ");
  const encodedCo = encodeURIComponent(`"${coWords}"`);
  let connectLink = `https://www.linkedin.com/search/results/people/?keywords=${encodedCo}%20AND%20(%22CA%22%20OR%20%22Industrial%20Trainee%22)&origin=GLOBAL_SEARCH_HEADER`;
  if (job.connect_link) connectLink = job.connect_link;

  // Primary action buttons depending on lock / login state
  let applyHtml = "";
  if (!isApplicationUnlocked) {
    if (currentSession) {
      applyHtml = `
            <div class="jd-apply-section">
                <button class="jd-btn-primary${isApplied ? " applied" : ""}" id="jdApplyNowLockedBtn">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
                    <span>Apply Now</span>
                </button>
            </div>`;
    } else {
      applyHtml = "";
    }
  } else if (isMailto) {
    applyHtml = `
            <div class="jd-apply-section">
                <button class="jd-btn-secondary" id="jdSimpleApplyBtn">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,12 2,6"/></svg>
                    Simple Apply
                </button>
                <button class="jd-btn-primary${isApplied ? " applied" : ""}" id="jdAiApplyBtn">
                    <svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>
                    <span class="btn-text">AI Apply</span>
                    <i class="fas fa-spinner fa-spin" style="display:none"></i>
                </button>
            </div>`;
  } else {
    applyHtml = `
            <div class="jd-apply-section">
                <a href="${applyLink}" target="_blank" class="jd-btn-primary${isApplied ? " applied" : ""}" id="jdExternalApplyBtn">Apply Now →</a>
            </div>`;
  }

  // Full description; contact details masked until the application is revealed
  const rawDesc = isApplicationUnlocked
    ? effectiveDescription
    : getMaskedDescription(effectiveDescription);

  // Application details section depending on lock / login state
  let applicationDetailsHtml = "";
  if (isApplicationUnlocked) {
    applicationDetailsHtml = generateApplicationLinks(effectiveApplicationId);
  } else if (!currentSession) {
    applicationDetailsHtml = `
      <div class="jd-login-prompt">
          <div class="jd-lock-icon-wrap">
              <i class="fas fa-lock"></i>
          </div>
          <p class="jd-login-prompt-title">Login to view Application Details and Apply</p>
          <p class="jd-login-prompt-sub">Create a free account or sign in to reveal recruiter contact info and apply directly.</p>
          <a href="/login.html" class="jd-btn-primary jd-login-btn">
              <i class="fas fa-arrow-right-to-bracket"></i> Login / Sign Up Free
          </a>
      </div>`;
  } else {
    applicationDetailsHtml = `
      <div class="jd-unlock-prompt" id="jdUnlockPrompt">
          <p style="margin: 0; color: #64748b;">
              <i class="fas fa-spinner fa-spin" style="margin-right: 6px;"></i>Loading application link...
          </p>
      </div>`;
  }

  dom.jobDetailContent.innerHTML = `
        <div class="jd-topbar">
            <button class="jd-back-btn" id="jdBackBtn">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5m6-6-6 6 6 6"/></svg>
            </button>
            <span class="jd-topbar-title">Job Details</span>
            <div class="jd-topbar-actions">
                <button class="jd-action-btn" id="jdShareBtn" title="Share">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8M16 6l-4-4-4 4M12 2v13"/></svg>
                </button>
            </div>
        </div>
        <div class="jd-body" data-job-key="${applicationJobKey.replace(/"/g, "&quot;")}">
            <div class="jd-hero-card">
                <div class="jd-hero-top">
                    <div class="jd-hero-avatar" style="background:${colors.bg};color:${colors.fg}">${initials}</div>
                    <div class="jd-hero-info">
                        <div class="jd-hero-company">
                            ${job.Company || ""}
                            ${hasReviewRating(ratingInfo) ? `<span style="display:inline-flex;align-items:center;gap:3px;font-size:12px;font-weight:700;color:#ca8a04;background:#fef9c3;padding:2px 7px;border-radius:6px;margin-left:6px;border:1px solid #fde047;vertical-align:middle;"><i class="fa-solid fa-star" style="font-size:10px;"></i>${ratingInfo.avgOverall.toFixed(1)}</span>` : ""}
                        </div>
                        ${plainJobTitle(job) ? `<div class="jd-hero-title">${jobTitleHtml(job, currentTable)}</div>` : ''}
                        <div class="jd-hero-location">${job.Location || ""}</div>
                    </div>
                </div>
                ${currentTable === "Articleship Jobs" ? buildReviewFactsHtml(ratingInfo) : ""}
                <div class="jd-meta-pills">
                    ${currentTable === "Industrial Training Job Portal" && job.joining_label ? `<span class="jc-chip jc-chip-joining"><i class="fa-regular fa-calendar-check" style="margin-right:4px;"></i>${job.joining_label}</span>` : ""}
                    ${job['Secondary Domain'] ? `<span class="jc-chip jc-chip-domain" style="background-color:#e0f2fe;color:#0369a1;border-color:#bae6fd;">${job['Secondary Domain']}</span>` : ""}
                    ${showCompanyTypePill ? `<span class="jc-chip"><i class="fa-solid fa-building" style="margin-right:4px;color:#94a3b8;"></i>${job['Company Type']}</span>` : ""}
                    ${showFirmTypePill ? `<span class="jc-chip"><i class="fa-solid fa-briefcase" style="margin-right:4px;color:#94a3b8;"></i>${job['Firm Type']}</span>` : ""}
                    ${job.Experience ? `<span class="jc-chip">${job.Experience}</span>` : ""}
                </div>
                <div class="jd-stats-grid">
                    ${(job['Primary Domain'] || job.Category) ? `<div class="jd-stat jd-stat-role"><span class="jd-stat-label">Role</span><span class="jd-stat-value jd-stat-role-value">${job['Primary Domain'] || job.Category}</span></div>` : ""}
                    ${(() => {
                      const isStipend = currentTable === "Industrial Training Job Portal" || currentTable === "Articleship Jobs";
                      const label = isStipend ? "Stipend" : "Salary";
                      if (job.Salary) {
                        return `<div class="jd-stat"><span class="jd-stat-label">${label}</span><span class="jd-stat-value">₹${job.Salary}${isStipend ? "/mo" : ""}</span></div>`;
                      } else if (currentTable === "Fresher Jobs" && job["CTC Range"]) {
                        return `<div class="jd-stat"><span class="jd-stat-label">CTC Range</span><span class="jd-stat-value">${job["CTC Range"]}</span></div>`;
                      } else if (isStipend && job["Stipend Range"]) {
                        let range = job["Stipend Range"];
                        if (range && /^\d+/.test(range.trim())) range = `₹${range}`;
                        return `<div class="jd-stat"><span class="jd-stat-label">Stipend Range</span><span class="jd-stat-value">${range}/mo</span></div>`;
                      }
                      return "";
                    })()}
                    ${industry ? `<div class="jd-stat"><span class="jd-stat-label">Industry</span><span class="jd-stat-value">${industry}</span></div>` : ""}
                </div>
            </div>
            ${applyHtml}
            <div class="jd-secondary-actions">
                <a href="${connectLink}" target="_blank" class="jd-action-link">
                    <i class="fab fa-linkedin"></i> Connect to Peers
                </a>
                <button class="jd-action-link" id="jdShareInline">
                    <i class="fas fa-share-alt"></i> Share Job
                </button>
                ${currentTable === "Articleship Jobs" ? (
                  ratingInfo && ratingInfo.count > 0 ? `
                    <a href="/articleship-firm-review.html?firm=${encodeURIComponent(ratingInfo.firmName || job.Company || '')}" class="jd-action-link" style="color: #2563eb;">
                        <i class="fas fa-comments"></i> Read Reviews (${ratingInfo.count})
                    </a>` : `
                    <a href="/submit-review.html?firm=${encodeURIComponent(job.Company || '')}&location=${encodeURIComponent(job.Location ? job.Location.split(',')[0].trim() : '')}" class="jd-action-link">
                        <i class="fas fa-pen-to-square"></i> Review Firm
                    </a>`
                ) : ""}
            </div>
            <div class="jd-section">
                <h3 class="jd-section-title">Application Details</h3>
                ${applicationDetailsHtml}
            </div>
            <div class="jd-section">
                <h3 class="jd-section-title">Job Description</h3>
                <div class="jd-description">${renderMarkdown(rawDesc)}</div>
                ${!isApplicationUnlocked ? `
                  <div class="jd-desc-locked-notice">
                      <i class="fas fa-shield-halved"></i>
                      <span>${!currentSession ? 'Login to view complete job description and recruiter contact details.' : 'Recruiter contact details show once the application link loads.'}</span>
                  </div>
                ` : ''}
            </div>
            <div class="jd-report-link">Found an issue? <a href="/contact.html">Report it</a></div>
        </div>`;

  // Wire up top bar & share buttons
  document
    .getElementById("jdBackBtn")
    ?.addEventListener("click", hideJobDetail);
  document
    .getElementById("jdShareBtn")
    ?.addEventListener("click", () =>
      shareJob(job, document.getElementById("jdShareBtn")),
    );
  document
    .getElementById("jdShareInline")
    ?.addEventListener("click", (e) => shareJob(job, e.currentTarget));

  const withApplicationDetails = (details) => ({
    ...job,
    "Application ID": details.applicationId,
    Description: details.description || job.Description,
    __browserGuardUnlocked: true,
  });

  // Re-render this job with its application link, keeping the reader's scroll position.
  const showJobDetailWithApplicationDetails = (details) => {
    const scrollers = () => [dom.jobDetailOverlay, dom.jobDetailContent, dom.jobDetailContent?.querySelector(".jd-body")];
    const scrollTops = scrollers().map((el) => el?.scrollTop || 0);
    showJobDetail(withApplicationDetails(details));
    scrollers().forEach((el, i) => { if (el) el.scrollTop = scrollTops[i]; });
  };

  // Apply Now pressed while the link is still loading: wait for it, record, then open it.
  const handleUnlockAndApply = async (btnElement) => {
    if (!currentSession) {
      window.location.href = "/login.html";
      return;
    }

    const originalHtml = btnElement ? btnElement.innerHTML : "";
    if (btnElement) {
      btnElement.disabled = true;
      btnElement.innerHTML = '<div class="loader-spinner" style="width:18px;height:18px;border-width:2px;border-top-color:#fff;display:inline-block;vertical-align:middle;"></div>';
    }

    try {
      const details = await loadApplicationDetails(job);
      const targetApplyLink = getApplicationLink(details.applicationId, job.Company);
      // false: the vacancy's mandatory assessment was not finished, so nothing opens.
      const proceed = await recordApplication(withApplicationDetails(details), btnElement);
      // Re-render only if the student is still on this job (they may have closed it or opened another).
      if (isShowingThisJob()) showJobDetailWithApplicationDetails(details);

      if (proceed && targetApplyLink && targetApplyLink !== "#") {
        if (targetApplyLink.startsWith("mailto:")) {
          openMailtoLink(targetApplyLink);
        } else {
          // Several comma-separated links: each opens in its own tab.
          openApplyLinks(details.applicationId, targetApplyLink, document.getElementById("jdExternalApplyBtn"));
        }
      }
    } catch (error) {
      console.error("Application link load failed:", error);
      if (error?.status === 401) {
        window.location.href = "/login.html";
        return;
      }
      showToast(friendlyApplicationLoadError(error), "error");
      if (btnElement) {
        btnElement.disabled = false;
        btnElement.innerHTML = originalHtml;
      }
    }
  };

  const jdApplyNowLockedBtn = document.getElementById("jdApplyNowLockedBtn");
  if (jdApplyNowLockedBtn) {
    jdApplyNowLockedBtn.addEventListener("click", () => {
      withPhone(() => {
        // The link can arrive while they type their number, and then the sheet has a new Apply button: press that one.
        const shown = document.getElementById("jdExternalApplyBtn") || document.getElementById("jdSimpleApplyBtn");
        return shown ? shown.click() : handleUnlockAndApply(jdApplyNowLockedBtn);
      });
    });
  }

  // Wire unlocked apply triggers
  if (isApplicationUnlocked) {
    const unlockedJob = {
      ...job,
      "Application ID": effectiveApplicationId,
      Description: effectiveDescription,
      __browserGuardUnlocked: true,
    };
    if (isMailto) {
      document
        .getElementById("jdSimpleApplyBtn")
        ?.addEventListener("click", (e) => {
          const button = e.currentTarget;
          withPhone(async () => {
            if (await recordApplication(unlockedJob, button)) openMailtoLink(applyLink);
          });
        });
      document
        .getElementById("jdAiApplyBtn")
        ?.addEventListener("click", (e) => {
          const button = e.currentTarget;
          withPhone(() => handleAiApplyClick(unlockedJob, button, currentTable, applyLink));
        });
    } else {
      document
        .getElementById("jdExternalApplyBtn")
        ?.addEventListener("click", (e) => {
          e.preventDefault();
          const button = e.currentTarget;
          // A 2nd/3rd link the browser held back: this tap only opens it.
          if (openQueuedApplyLink(button)) return;
          withPhone(async () => {
            // Several links go through the shared opener; a job with no link never opens a blank "#" tab.
            if (await recordApplication(unlockedJob, button) && applyLink && applyLink !== "#") openApplyLinks(effectiveApplicationId, applyLink, button);
          });
        });
    }
  }

  dom.jobDetailContent.querySelectorAll(".modal-copy-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const text = btn.getAttribute("data-copy-text");
      const icon = btn.querySelector("i");
      navigator.clipboard.writeText(text).then(() => {
        const origClass = icon ? icon.className : "";
        if (icon) icon.className = "fas fa-check";
        btn.style.background = "#16a34a";
        showToast("Application link copied to clipboard!", "success");
        setTimeout(() => {
          if (icon) icon.className = origClass;
          btn.style.background = "";
        }, 2000);
      }).catch(() => {
        showToast("Failed to copy.", "error");
      });
    });
  });

  dom.jobDetailOverlay.classList.add("show");
  document.body.style.overflow = "hidden";

  // Signed in: load the application link straight away (no "View Application Details" tap).
  if (needsApplicationLoad) {
    loadApplicationDetails(job)
      .then((details) => {
        if (isShowingThisJob() && document.getElementById("jdUnlockPrompt")) showJobDetailWithApplicationDetails(details);
      })
      .catch((error) => {
        console.error("Application link load failed:", error);
        const box = document.getElementById("jdUnlockPrompt");
        if (!isShowingThisJob() || !box) return;
        if (error?.status === 401) {
          // Expired session: retrying can't work, signing in again does.
          box.innerHTML = `
            <p style="margin: 0 0 0.75rem; color: #b91c1c;">Your session has expired. Please sign in again to see the application link.</p>
            <a href="/login.html" class="jd-btn-primary">Sign in again</a>`;
          return;
        }
        box.innerHTML = `
          <p style="margin: 0 0 0.75rem; color: #b91c1c;"></p>
          <button type="button" class="jd-btn-secondary" id="jdRetryAppLink">
              <i class="fas fa-redo" style="margin-right: 6px;"></i>Try again
          </button>`;
        box.querySelector("p").textContent = friendlyApplicationLoadError(error);
        document.getElementById("jdRetryAppLink")?.addEventListener("click", () => showJobDetail(job));
      });
  }
}

function hideJobDetail() {
  dom.jobDetailOverlay?.classList.remove("show");
  document.body.style.overflow = "";
}


//  APPLICATION UTILITIES (adapted from portal3.js)

function getApplicationLink(id, companyName = "the company") {
  if (!id) return "#";
  let trimmedId = id.trim();
  // Several comma-separated links: the button's own link is the first one
  // (openApplyLinks opens all of them on tap).
  const firstPart = trimmedId.split(/,\s*(?=https?:\/\/)/i)[0].trim();
  if (trimmedId.includes(",") && /^https?:\/\//i.test(firstPart)) trimmedId = firstPart;
  if (trimmedId.startsWith("http")) {
    try {
      new URL(trimmedId);
      return trimmedId;
    } catch (_) {}
  }
  if (trimmedId.includes("@"))
    return constructMailto({
      "Application ID": trimmedId,
      Company: companyName,
    });
  return `https://www.google.com/search?q=${encodeURIComponent(trimmedId + " careers")}`;
}

function constructMailto(job, body = "") {
  const rawLink = job["Application ID"];
  if (!rawLink) return "#";
  const emailMatch = rawLink.match(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/,
  );
  if (!emailMatch) return "#";
  const email = emailMatch[0];
  const subjectBase =
    EMAIL_SUBJECT_MAP[currentTable] || "Application for the role";
  const subject = `${subjectBase} at ${job.Company} (Ref: My Student Club)`;
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function openMailtoLink(mailtoUrl) {
  if (!mailtoUrl || mailtoUrl === "#") return;
  try {
    const link = document.createElement("a");
    link.href = mailtoUrl;
    link.style.display = "none";
    link.setAttribute("target", "_self");
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      if (link.parentNode) document.body.removeChild(link);
    }, 100);
  } catch (_) {
    window.location.href = mailtoUrl;
  }
}

function generateApplicationLinks(applicationId) {
  if (!applicationId)
    return '<p style="color:#647592;font-size:13px">No Application ID Available</p>';
  const links = applicationId
    .split(",")
    .map((l) => l.trim())
    .filter(Boolean);
  if (links.length === 0)
    return '<p style="color:#647592;font-size:13px">No Application ID Available</p>';
  return links
    .map(
      (link, i) => `
        <div class="jd-app-link-row" style="${i > 0 ? "margin-top:8px" : ""}">
            <p class="jd-app-link-text">${link}</p>
            <button class="modal-copy-btn" data-copy-text="${link.replace(/"/g, "&quot;")}" title="Copy">
                <i class="fas fa-copy" style="font-size:14px;"></i>
            </button>
        </div>`,
    )
    .join("");
}

// Full job description with contact details masked, for users who haven't revealed the application yet.
// The whole text is shown (no length cut); only emails, links and phone numbers are hidden.
function getMaskedDescription(desc) {
  if (!desc) return "No description available.";
  return String(desc).trim()
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi, "[email protected]")
    .replace(/https?:\/\/[^\s\)]+/gi, "[link protected]")
    .replace(/(?:\+?91[\s-]?)?[6-9]\d{9}/g, "[phone protected]");
}

function renderMarkdown(text) {
  if (!text) return '<p style="color:#647592">No description available.</p>';
  let html = text
    .replace(/^### (.*$)/gim, "<h3>$1</h3>")
    .replace(/^## (.*$)/gim, "<h2>$1</h2>")
    .replace(/^# (.*$)/gim, "<h1>$1</h1>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__(.+?)__/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>')
    .replace(/\n\n/g, "</p><p>")
    .replace(/\n/g, "<br>");
  return "<p>" + html.replace(/<p><\/p>/g, "") + "</p>";
}

function shareJob(job, btnElement) {
  const jobType = currentPortalId;
  const jobUrl = `${window.location.origin}/job.html?id=${job.id}&type=${jobType}`;
  const shareText = `Check out this job at *${job.Company}* for *${job.Location}*\nURL - ${jobUrl}\n\nDo turn on notifications to stay updated with all such opportunities and ensure joining the whatsapp group below\nhttps://chat.whatsapp.com/D491zsqKmv25S2YLloSUBR`;
  const isMobile =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent,
    );
  if (isMobile && navigator.share) {
    navigator
      .share({ title: `Job at ${job.Company}`, text: shareText }) // link is already in the text; a url field makes apps repeat it
      .catch(() => {});
  } else {
    navigator.clipboard
      .writeText(shareText)
      .then(() => {
        if (btnElement) {
          const orig = btnElement.innerHTML;
          const origBg = btnElement.style.background;
          const origColor = btnElement.style.color;
          const isIconOnly =
            btnElement.classList.contains("jd-action-btn") ||
            btnElement.offsetWidth <= 44;

          if (isIconOnly) {
            btnElement.innerHTML =
              '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
            btnElement.style.background = "#16a34a";
            btnElement.style.color = "#fff";
          } else {
            btnElement.innerHTML = '<i class="fas fa-check"></i> Copied!';
            btnElement.style.background = "#16a34a";
            btnElement.style.color = "#fff";
          }
          setTimeout(() => {
            btnElement.innerHTML = orig;
            btnElement.style.background = origBg;
            btnElement.style.color = origColor;
          }, 2000);
        }
        showToast("Job link copied to clipboard!", "success");
      })
      .catch(() => {
        showToast("Failed to copy link.", "error");
      });
  }
}

// -> false when the vacancy's mandatory assessment (hire.mystudentclub.com) was not finished: nothing is recorded and
// the caller opens nothing. Hire answers at once for the many vacancies without one.
async function recordApplication(job, btnElement) {
  if (!currentSession) return true;
  if (!(await assessmentGate({ table: currentTable, job, supabaseClient, session: currentSession }))) {
    if (!stoppedByCriteria()) showToast("Your application is not sent yet. Complete the assessment to apply.", "info");
    return false;
  }
  const origHtml = btnElement.innerHTML;
  btnElement.innerHTML =
    '<div class="loader-spinner" style="width:18px;height:18px;border-width:2px;display:inline-block"></div>';
  try {
    let dbJobId = job.id,
      dbJobTable = currentTable;
    if (isNaN(job.id)) {
      dbJobId = Date.now() + Math.floor(Math.random() * 1000);
      dbJobTable = `${currentTable}|${job.id}`;
    }
    const { error } = await supabaseClient.from("job_applications").insert({
      user_id: currentSession.user.id,
      job_id: dbJobId,
      job_table: dbJobTable,
      applied_at: new Date().toISOString(),
    });
    if (!error || error.code === "23505") {
      appliedJobIds.add(job.id);
      // Update card in list
      const card = dom.jobsList?.querySelector(`[data-job-id='${job.id}']`);
      if (card) {
        const btn = card.querySelector(".jc-apply-btn");
        if (btn) {
          btn.classList.add("applied");
          btn.textContent = "✓ Applied";
        }
      }
    }
    btnElement.classList.add("applied");
  } catch (_) {}
  btnElement.innerHTML = origHtml;
  return true;
}

async function handleAiApplyClick(
  job,
  btnElement,
  tableName,
  simpleMailtoLink,
) {
  if (!currentSession) {
    window.location.href = "/login.html";
    return;
  }
  if (!(await ensureCvAvailable(supabaseClient, currentSession?.user))) {
    showResumeRedirectModal();
    return;
  }

  const btnText = btnElement.querySelector(".btn-text");
  const spinner = btnElement.querySelector(".fa-spinner");
  const origText = btnText?.textContent;
  if (btnText) btnText.textContent = "Preparing…";
  if (spinner) spinner.style.display = "inline-block";
  btnElement.style.pointerEvents = "none";

  try {
    const emailBody = await generateEmailBody(
      job,
      tableName,
      supabaseClient,
      currentSession?.user,
    );
    const emailMatch = (job["Application ID"] || "").match(
      /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/,
    );
    const email = emailMatch ? emailMatch[0] : "";
    const subject =
      simpleMailtoLink.split("subject=")[1]?.split("&")[0] ||
      `Application for ${job.Category} (Ref: My Student Club)`;
    const aiMailto = `mailto:${email}?subject=${subject}&body=${encodeURIComponent(emailBody)}`;
    if (await recordApplication(job, btnElement)) openMailtoLink(aiMailto);
  } catch (error) {
    showToast(aiApplyFailMessage(error), "error");
    if (await recordApplication(job, btnElement)) setTimeout(() => openMailtoLink(simpleMailtoLink), 3000);
  } finally {
    if (btnText) btnText.textContent = origText;
    if (spinner) spinner.style.display = "none";
    btnElement.style.pointerEvents = "";
  }
}


//  BANNERS

async function loadBanners() {
  const carousel = document.querySelector(".carousel");
  const bannerSection = document.querySelector(".banner-section");
  if (!carousel || !bannerSection) return;
  try {
    // web_only banners (paid programs) never show inside the phone apps.
    let { data, error } = await supabaseClient
      .from("Banners")
      .select("Image, Hyperlink, Type, visible_to_unenrolled, web_only")
      .order("id", { ascending: true });
    if (error && /web_only/.test(error.message || "")) {
      ({ data, error } = await supabaseClient
        .from("Banners")
        .select("Image, Hyperlink, Type, visible_to_unenrolled")
        .order("id", { ascending: true }));
    }
    if (error) throw error;
    data = (data || []).filter((b) => b.web_only !== true);
    const currentType =
      currentTable === "Semi Qualified Jobs"
        ? "Semi-Qualified"
        : currentTable === "Fresher Jobs"
          ? "Freshers"
          : currentTable.split(" ")[0];
    let isEnrolled = false;
    if (currentSession?.user?.id) {
      const { count } = await supabaseClient
        .from("enrollment")
        .select("course", { count: "exact", head: true })
        .eq("uuid", currentSession.user.id);
      if (count > 0) isEnrolled = true;
    }
    const relevant = (data || []).filter((b) => {
      const matchesType = b.Type === "All" || b.Type === currentType;
      const matchesEnroll =
        b.visible_to_unenrolled == null ||
        (b.visible_to_unenrolled === true && !isEnrolled) ||
        (b.visible_to_unenrolled === false && isEnrolled);
      return matchesType && matchesEnroll;
    });
    if (relevant.length === 0) {
      bannerSection.style.display = "none";
      return;
    }
    bannerSection.style.display = "block";
    carousel.innerHTML = "";
    relevant.forEach((banner, i) => {
      const a = document.createElement("a");
      a.href = banner.Hyperlink;
      a.className = `carousel-item ${i === 0 ? "active" : ""}`;
      a.target = "_blank";
      const img = document.createElement("img");
      img.src = banner.Image;
      img.alt = "Banner";
      a.appendChild(img);
      carousel.appendChild(a);
    });
    const slides = carousel.querySelectorAll(".carousel-item");
    if (slides.length > 1) {
      let cur = 0;
      setInterval(() => {
        slides.forEach((s) => s.classList.remove("active"));
        slides[++cur % slides.length].classList.add("active");
        cur %= slides.length;
      }, 5000);
    }
  } catch (_) {
    bannerSection.style.display = "none";
  }
}


//  AUTH

async function checkAuth() {
  const {
    data: { session },
  } = await supabaseClient.auth.getSession();
  currentSession = session;
  primePhoneStep({ session, supabaseClient });
  if (session?.user?.id && !localStorage.getItem("userProfileData"))
    fetchAndCacheProfileData();
  return session;
}

function updateHeaderAuth(session) {
  let container =
    document.querySelector(".auth-buttons-container") ||
    document.getElementById("headerAuthContainer");

  if (!container && session) {
    const headerActions = document.querySelector(".header-actions");
    if (headerActions) {
      container = document.createElement("div");
      container.className = "auth-buttons-container";
      container.id = "headerAuthContainer";
      const menuBtn = document.getElementById("menuButton");
      if (menuBtn) {
        headerActions.insertBefore(container, menuBtn);
      } else {
        headerActions.appendChild(container);
      }
    }
  }

  const greetingText = document.getElementById("greetingText") || dom?.greetingText;
  const greetingName = document.getElementById("greetingName") || dom?.greetingName;
  const notifBtn = document.getElementById("notificationsBtn") || dom?.notificationsBtn;
  const menuFooter = document.querySelector(".menu-footer");

  if (session) {
    let displayName = "User";
    try {
      const p = JSON.parse(localStorage.getItem("userProfileData") || "{}");
      if (p.name?.trim()) {
        displayName = p.name.trim();
      } else {
        const email = session.user?.email || "";
        displayName = email.split("@")[0] || "User";
      }
    } catch (_) {
      const email = session.user?.email || "";
      displayName = email.split("@")[0] || "User";
    }
    const initial = displayName.charAt(0).toUpperCase();

    if (greetingText) greetingText.textContent = "Welcome back,";
    if (greetingName) {
      greetingName.innerHTML = `<a href="/profile.html" class="hdr-user-link" title="View Profile">${displayName}</a>`;
    }

    if (notifBtn) notifBtn.style.display = "flex";

    // Clear user icon from header (user's name links to profile, logout in side menu)
    if (container) {
      container.innerHTML = "";
    }

    if (menuFooter) {
      menuFooter.innerHTML = `
        <button id="logoutMenuBtn" class="menu-item menu-item--danger">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
          <span>Logout</span>
        </button>`;
      document
        .getElementById("logoutMenuBtn")
        ?.addEventListener("click", handleLogout);
    }

    checkUserEnrollment();
  } else {
    // Logged out state:
    // Greeting: "Welcome!\nUser [Login/Signup]"
    if (greetingText) greetingText.textContent = "Welcome!";
    if (greetingName) {
      greetingName.innerHTML = `<span>User</span><a href="/login.html" class="greeting-auth-badge" title="Login / Sign Up">Login/Signup</a>`;
    }

    // Hide notification button when logged out
    if (notifBtn) notifBtn.style.display = "none";

    // Clear any extra auth buttons in header-actions
    if (container) {
      container.innerHTML = "";
    }

    if (menuFooter) {
      menuFooter.innerHTML = `
        <a href="/login.html" class="menu-item menu-item--login-cta">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/>
            <polyline points="10 17 15 12 10 7"/>
            <line x1="15" y1="12" x2="3" y2="12"/>
          </svg>
          <span>Login / Sign Up</span>
        </a>`;
    }
  }
}

window.handleLogout = async () => {
  await supabaseClient.auth.signOut();
  [
    "userJobPreference",
    "userProfileData",
    "userCVFileName",
    "userCVText",
    "userCVImages",
    "subscribedTopics",
    "newUserSignup",
    "newUserEmail",
    "msc_phone_on_file",
    "msc_phone_pending",
  ].forEach((k) => localStorage.removeItem(k));
  const keysToRemove = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && (key.startsWith("sb-") || key.includes("supabase")))
      keysToRemove.push(key);
  }
  keysToRemove.forEach((k) => localStorage.removeItem(k));
  // Reset the one-shot redirect guard so the next login re-evaluates the preferred portal
  sessionStorage.removeItem("msc_portal_redirected");
  currentSession = null;
  appliedJobIds.clear();
  updateHeaderAuth(null);
  document.getElementById("appStatusFilterGroup")?.style &&
    (document.getElementById("appStatusFilterGroup").style.display = "none");
  state.applicationStatus = "all";
  window.location.href = "/";
};

async function checkUserEnrollment() {
  if (!currentSession?.user) return;
  const lms = document.getElementById("lms-nav-link");
  const hist = document.getElementById("history-nav-link");
  if (hist) hist.style.display = "flex";
  if (!lms) return;
  try {
    const { count, error } = await supabaseClient
      .from("enrollment")
      .select("course", { count: "exact", head: true })
      .eq("uuid", currentSession.user.id);
    lms.style.display = !error && count > 0 ? "flex" : "none";
  } catch (_) {
    lms.style.display = "none";
  }
}

async function initializeUserFeatures() {
  if (!currentSession) return;
  document.getElementById("appStatusFilterGroup")?.style &&
    (document.getElementById("appStatusFilterGroup").style.display = "flex");
  try {
    const { data, error } = await supabaseClient
      .from("job_applications")
      .select("job_id, job_table")
      .eq("user_id", currentSession.user.id)
      .like("job_table", `${currentTable}%`);
    if (!error) {
      appliedJobIds = new Set(
        data.map((app) =>
          app.job_table.includes("|")
            ? app.job_table.split("|")[1]
            : app.job_id,
        ),
      );
    }
  } catch (_) {}
  await prefetchEnrollmentStatus(currentSession.user.id);
  checkAndSyncCVBackground();
}


//  PROFILE & PREFERENCES

function getProfileReminderDismissKey() {
  return currentSession?.user?.id
    ? `msc_profile_reminder_dismissed_${currentSession.user.id}`
    : null;
}

function removeProfileCompletionPrompt() {
  document.getElementById("profileCompletionBanner")?.remove();
}

function updateProfileCompletionPrompt(profile) {
  const main = document.querySelector("main.app-main");
  const hasName = Boolean(String(profile?.name || "").trim());
  const hasPortal = Boolean(profile?.looking_for || profile?.job_preference);
  const dismissKey = getProfileReminderDismissKey();
  let dismissed = false;

  try {
    dismissed = Boolean(dismissKey && sessionStorage.getItem(dismissKey));
  } catch (_) {}

  // Portal selection has its own onboarding modal. Show this reminder only
  // after that choice exists, so the two onboarding prompts never compete.
  if (!currentSession || !main || !hasPortal || hasName || dismissed) {
    removeProfileCompletionPrompt();
    return;
  }

  if (document.getElementById("profileCompletionBanner")) return;

  const banner = document.createElement("section");
  banner.id = "profileCompletionBanner";
  banner.className = "profile-completion-banner";
  banner.setAttribute("aria-label", "Complete your profile");
  banner.setAttribute("aria-live", "polite");
  banner.innerHTML = `
    <div class="profile-completion-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M20 21a8 8 0 0 0-16 0"></path>
        <circle cx="12" cy="7" r="4"></circle>
        <path d="m16 11 2 2 4-4"></path>
      </svg>
    </div>
    <div class="profile-completion-copy">
      <h2 class="profile-completion-title">Complete your profile</h2>
      <p class="profile-completion-text">Add your details to improve job matches and recruiter visibility.</p>
    </div>
    <button type="button" class="profile-completion-dismiss" aria-label="Dismiss profile reminder">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
        <path d="M18 6 6 18M6 6l12 12"></path>
      </svg>
    </button>
    <a class="profile-completion-cta" href="/profile.html">
      <span>Complete Profile</span>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M5 12h14M13 6l6 6-6 6"></path>
      </svg>
    </a>
  `;

  banner
    .querySelector(".profile-completion-dismiss")
    ?.addEventListener("click", () => {
      try {
        if (dismissKey) sessionStorage.setItem(dismissKey, "true");
      } catch (_) {}
      banner.classList.remove("is-visible");
      setTimeout(() => banner.remove(), 220);
    });

  main.insertBefore(banner, main.firstChild);
  requestAnimationFrame(() => banner.classList.add("is-visible"));
}

async function fetchAndCacheProfileData() {
  if (!currentSession?.user?.id) return null;
  try {
    const { data } = await supabaseClient
      .from("profiles")
      .select(
        "profile, looking_for, articleship_1yr_end_date, ca_inter_attempt, ca_final_attempt, years_of_experience, ocr_cv",
      )
      .eq("uuid", currentSession.user.id)
      .single();
    if (data) {
      if (data.ocr_cv) {
        localStorage.setItem("userCVText", data.ocr_cv);
        setCloudSyncFlag();
      }
      const profileObj = data.profile || {};
      profileObj.looking_for = data.looking_for;
      profileObj.articleship_1yr_end_date = data.articleship_1yr_end_date;
      profileObj.ca_inter_attempt = data.ca_inter_attempt;
      profileObj.ca_final_attempt = data.ca_final_attempt;
      profileObj.years_of_experience = data.years_of_experience;
      localStorage.setItem("userProfileData", JSON.stringify(profileObj));
      // Restore the portal preference. It may live in the career-form job_preference
      // field or the onboarding looking_for column — PREF_TO_PORTAL maps both forms.
      const prefValue = profileObj.job_preference || profileObj.looking_for;
      if (prefValue) localStorage.setItem("userJobPreference", prefValue);
      if (profileObj.notification_subscriptions?.length) {
        localStorage.setItem(
          "subscribedTopics",
          JSON.stringify(profileObj.notification_subscriptions),
        );
                if (currentFcmToken && !(window.flutter_app && window.flutter_app.isReady)) {
                    mscReconcileTopics(currentFcmToken, profileObj.notification_subscriptions, false).catch(() => {});
                }
        updateNotificationBadge();
      }
      return profileObj;
    }
  } catch (_) {}
  return null;
}

async function saveJobPreference(preference) {
  localStorage.setItem("userJobPreference", preference);
  if (currentSession?.user?.id) {
    try {
      const { data: existing } = await supabaseClient
        .from("profiles")
        .select("profile")
        .eq("uuid", currentSession.user.id)
        .single();
      const profileData = existing?.profile || {};
      profileData.job_preference = preference;
      await supabaseClient
        .from("profiles")
        .upsert({
          uuid: currentSession.user.id,
          profile: profileData,
          updated_at: new Date().toISOString(),
        });
    } catch (_) {}
  }
}

// Auto-subscribe a student to their matching job-category topic ("{Type}-all") the
// first time they set a job preference, so batched job notifications actually reach
// them without requiring them to find the manual subscribe UI first.
//
// "First time" check: call this ONLY from the onboarding segment modal's submit
// handler (see its one call site below). That modal is only ever shown when
// `!profile?.looking_for` (see initializePage), i.e. the student has never completed
// career intake before — so every save reachable from there is a first-time save,
// never a later edit. As a second, independent safeguard against duplicate
// subscribes (e.g. a user who already subscribed manually, or a modal shown twice),
// this also skips subscribing if the topic is already subscribed.
// The modal's submit button click is a real user gesture, so it's a legitimate
// moment to ask for browser notification permission here (same call the manual
// "Enable Notifications" button makes) rather than silently giving up when
// permission hasn't been granted yet. If the student denies it (or this page is
// loaded inside the Flutter WebView, where permission is the native app's job, not
// the browser's), this just skips subscribing — it never blocks or fails the
// job-preference save itself, which has already completed by the time this runs.
async function autoSubscribeToJobCategoryTopic(preference) {
  const jobType = String(preference || "").split("_")[0];
  const topic = getTypeWideTopicForJobType(jobType);
  if (!topic || getSubscribedTopics().includes(topic)) return;
  try {
    if (!window.flutter_app.isReady && Notification.permission === "default") {
      const permission = await Notification.requestPermission();
      updatePermissionStatusUI();
      if (permission === "granted") await initializeFCM();
    }
    await subscribeToTopic(topic);
  } catch (err) {
    console.warn("Auto-subscribe to job category topic failed:", err);
  }
}


//  CV SYNC

function isCloudSynced() {
  return (
    localStorage.getItem("cv_cloud_synced") === "true" ||
    document.cookie
      .split(";")
      .some((c) => c.trim().startsWith("cv_cloud_synced=true"))
  );
}
function setCloudSyncFlag() {
  localStorage.setItem("cv_cloud_synced", "true");
  localStorage.setItem("cv_images_synced", "true");
  document.cookie = "cv_cloud_synced=true; max-age=31536000; path=/";
}
function clearCloudSyncFlag() {
  localStorage.removeItem("cv_cloud_synced");
  localStorage.removeItem("cv_images_synced");
  document.cookie = "cv_cloud_synced=; Max-Age=0; path=/";
}

async function checkAndSyncCVBackground() {
  if (!currentSession) return false;
  const userCVImages = localStorage.getItem("userCVImages");
  const userCVText = localStorage.getItem("userCVText");
  if (userCVImages) {
    if (localStorage.getItem("cv_images_synced") === "true") return true;
  } else {
    return isCloudSynced() ? true : false;
  }
  try {
    const images = JSON.parse(userCVImages);
    const response = await fetch(WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: currentSession.user.id,
        images,
        pdf_text: userCVText || "",
      }),
    });
    if (!response.ok) {
      clearCloudSyncFlag();
      return false;
    }
    const data = await response.json();
    if (data.ok && data.response && data.uploaded) {
      const finalText = data.ocr_text || userCVText || "";
      if (data.ocr_text) localStorage.setItem("userCVText", finalText);
      await supabaseClient
        .from("profiles")
        .upsert({
          uuid: currentSession.user.id,
          ocr_cv: finalText,
          updated_at: new Date().toISOString(),
        });
      setCloudSyncFlag();
      return true;
    }
    clearCloudSyncFlag();
    return false;
  } catch (_) {
    clearCloudSyncFlag();
    return false;
  }
}


//  NOTIFICATIONS

function showNotifStatus(message, type = "info") {
  if (dom.notificationStatusEl) {
    dom.notificationStatusEl.textContent = message;
    dom.notificationStatusEl.className = `notification-status status-${type}`;
    dom.notificationStatusEl.style.display = "block";
    if (type !== "error")
      setTimeout(() => {
        dom.notificationStatusEl.style.display = "none";
      }, 3000);
  }
}
function getSubscribedTopics() {
  return JSON.parse(localStorage.getItem("subscribedTopics") || "[]");
}
async function saveSubscribedTopics(topics) {
  localStorage.setItem("subscribedTopics", JSON.stringify(topics));
  updateNotificationBadge();
  if (currentSession?.user?.id) {
    try {
      const { data: existing } = await supabaseClient
        .from("profiles")
        .select("profile")
        .eq("uuid", currentSession.user.id)
        .single();
      const profileData = existing?.profile || {};
      profileData.notification_subscriptions = topics;
      await supabaseClient
        .from("profiles")
        .upsert({
          uuid: currentSession.user.id,
          profile: profileData,
          updated_at: new Date().toISOString(),
        });
    } catch (_) {}
  }
}
function updateNotificationBadge() {
  if (dom.notifDot)
    dom.notifDot.style.visibility =
      getSubscribedTopics().length > 0 ? "visible" : "hidden";
}

function renderSubscribedTopics() {
  if (!dom.subscribedTopicsListEl) return;
  dom.subscribedTopicsListEl.innerHTML = "";
  const topics = getSubscribedTopics();
  if (topics.length === 0) {
    dom.subscribedTopicsListEl.innerHTML =
      '<p class="no-subscriptions">No active subscriptions.</p>';
  } else {
    topics.forEach((topic) => {
      const { location, jobType } = formatTopicForDisplay(topic);
      const tag = document.createElement("div");
      tag.className = "topic-tag";
      tag.innerHTML = `<span>${location}${jobType ? ` - ${jobType}` : ""}</span><button class="topic-remove" data-topic="${topic}">×</button>`;
      dom.subscribedTopicsListEl.appendChild(tag);
    });
    dom.subscribedTopicsListEl
      .querySelectorAll(".topic-remove")
      .forEach((btn) => {
        btn.addEventListener("click", async (e) => {
          e.stopPropagation();
          const topic = btn.dataset.topic;
          if ((await unsubscribeFromTopic(topic)) && topic === "all") {
            if (dom.topicAllCheckbox) dom.topicAllCheckbox.checked = false;
          }
        });
      });
  }
  if (dom.topicAllCheckbox)
    dom.topicAllCheckbox.checked = topics.includes("all");
  updateSpecificTopicAreaVisibility();
}

function formatTopicForDisplay(topic) {
  if (topic === "all") return { location: "All", jobType: "Notifications" };
  if (topic === "Industrial-all")
    return { location: "All India", jobType: "Industrial Training" };
  if (topic === "fresher-all")
    return { location: "All India", jobType: "Fresher" };
  if (topic === "semi-all")
    return { location: "All India", jobType: "Semi Qualified" };
  if (topic === "articleship-all")
    return { location: "All India", jobType: "Articleship" };
  if (topic === "experienced-all")
    return { location: "All India", jobType: "Experienced CA" };
  const parts = topic.split("-");
  if (parts.length < 2) return { location: topic, jobType: "" };
  const jobTypeVal = parts.pop();
  const location = parts.join("-").replace(/-/g, " ");
  const jobType =
    JOB_TYPES_NOTIF.find((t) => t.value === jobTypeVal)?.label || jobTypeVal;
  return {
    location: location.charAt(0).toUpperCase() + location.slice(1),
    jobType,
  };
}

function updateSpecificTopicAreaVisibility() {
  if (dom.specificSubscriptionForm)
    dom.specificSubscriptionForm.style.display = dom.topicAllCheckbox?.checked
      ? "none"
      : "block";
}

// ---- Per-browser topic sync ------------------------------------------------------------------------------------
// Firebase subscribes a device token, not a person. The header list ('subscribedTopics') is the account's list: it is
// saved on the profile and shared by every browser and the app. So this browser also remembers which topics ITS OWN
// token is really subscribed to ('mscDeviceTopics'), and reconciles the two: a topic turned off on another device is
// unsubscribed here too, and one turned on elsewhere is subscribed. Without this, a browser could keep receiving a
// topic its header no longer shows, with no way to turn it off.
const MSC_TOPIC_URL = 'https://us-central1-msc-notif.cloudfunctions.net/manageTopicSubscription';
const MSC_DEVICE_TOPICS_KEY = 'mscDeviceTopics';
const MSC_TYPE_WIDE_TOPICS = { industrial: 'Industrial-all', fresher: 'fresher-all', semi: 'semi-all', articleship: 'articleship-all' };
// Every job topic a browser can hold: used once per browser token to clear subscriptions made before this sync existed.
const MSC_ALL_JOB_TOPICS = ['all']
    .concat(JOB_TYPES_NOTIF.map(type => MSC_TYPE_WIDE_TOPICS[type.value]).filter(Boolean))
    .concat(LOCATIONS_NOTIF.flatMap(location => JOB_TYPES_NOTIF.map(type => `${location}-${type.value}`)));

function mscReadDeviceTopics() {
    try { return JSON.parse(localStorage.getItem(MSC_DEVICE_TOPICS_KEY) || 'null'); } catch (_) { return null; }
}
function mscWriteDeviceTopics(token, topics) {
    try { localStorage.setItem(MSC_DEVICE_TOPICS_KEY, JSON.stringify({ token, topics })); } catch (_) {}
}
async function mscFcmTopicCall(token, topic, action) {
    const response = await fetch(MSC_TOPIC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, topic, action }),
    });
    if (!response.ok) throw new Error(await response.text());
}
// One subscribe/unsubscribe for this browser's token; keeps this browser's own list in step. Throws on failure.
async function mscTopicRequest(token, topic, action) {
    await mscFcmTopicCall(token, topic, action);
    const saved = mscReadDeviceTopics();
    let topics = saved && saved.token === token ? saved.topics : [];
    topics = action === 'subscribe' ? Array.from(new Set(topics.concat(topic))) : topics.filter(t => t !== topic);
    mscWriteDeviceTopics(token, topics);
}
// Make this browser's token hold exactly the account's topics ([wanted]). resubscribeAll repeats every subscribe
// (the old once-a-day refresh). Returns how many calls failed; failures are retried on the next page load.
async function mscReconcileTopics(token, wanted, resubscribeAll) {
    wanted = Array.isArray(wanted) ? wanted : [];
    const saved = mscReadDeviceTopics();
    let failures = 0;
    const run = async (list, action, call) => {
        for (let i = 0; i < list.length; i += 8) {
            await Promise.all(list.slice(i, i + 8).map(topic => call(topic, action).catch(() => { failures++; })));
        }
    };
    // The browser got a new token: the old one keeps its topics until told otherwise, so release them.
    if (saved && saved.token && saved.token !== token && Array.isArray(saved.topics) && saved.topics.length) {
        await run(saved.topics, 'unsubscribe', (topic, action) => mscFcmTopicCall(saved.token, topic, action));
        failures = 0; // an expired old token cannot be released; never retry that forever
    }
    const known = saved && saved.token === token && Array.isArray(saved.topics) ? saved.topics : null;
    // First time with this token: clear every job topic it might hold from before; afterwards only what it added.
    const toRemove = (known === null ? MSC_ALL_JOB_TOPICS : known).filter(topic => !wanted.includes(topic));
    const toAdd = resubscribeAll || known === null ? wanted : wanted.filter(topic => !known.includes(topic));
    if (known === null) mscWriteDeviceTopics(token, []);
    const call = (topic, action) => mscTopicRequest(token, topic, action);
    await run(toRemove, 'unsubscribe', call);
    await run(toAdd, 'subscribe', call);
    // A first clean-up that did not fully succeed runs again next time.
    if (known === null && failures > 0) { try { localStorage.removeItem(MSC_DEVICE_TOPICS_KEY); } catch (_) {} }
    return failures;
}
// ---- end per-browser topic sync --------------------------------------------------------------------------------

async function manageTopicSubscription(topic, action) {
  if (!currentFcmToken) {
    if (window.flutter_app.fcmToken)
      currentFcmToken = window.flutter_app.fcmToken;
    else if (!window.flutter_app.isReady) {
      if (Notification.permission === "granted") {
        showNotifStatus("Connecting…", "info");
        await requestTokenAndSync();
      } else {
        showNotifStatus("Please enable notifications first.", "error");
        return false;
      }
    }
  }
  currentFcmToken = window.flutter_app.fcmToken || currentFcmToken;
  if (!currentFcmToken) {
    showNotifStatus("Notification service unavailable.", "error");
    return false;
  }
  try {
    await mscTopicRequest(currentFcmToken, topic, action);
    let topics = getSubscribedTopics();
    if (action === "subscribe" && !topics.includes(topic)) topics.push(topic);
    else if (action === "unsubscribe")
      topics = topics.filter((t) => t !== topic);
    saveSubscribedTopics(topics);
    renderSubscribedTopics();
    return true;
  } catch (e) {
    const msg = e?.message?.includes("500")
      ? "Notification server error. Try again later."
      : `Failed to ${action} — check your connection.`;
    showNotifStatus(msg, "error");
    return false;
  }
}
async function subscribeToTopic(topic) {
  return manageTopicSubscription(topic, "subscribe");
}
async function unsubscribeFromTopic(topic) {
  return manageTopicSubscription(topic, "unsubscribe");
}

function updatePermissionStatusUI() {
  if (!dom.permissionStatusDiv) return;
  if (window.flutter_app.isReady) {
    if (dom.enableNotificationsBtn)
      dom.enableNotificationsBtn.style.display = "none";
    if (dom.topicSelectionArea) dom.topicSelectionArea.style.display = "flex";
    dom.permissionStatusDiv.textContent =
      "Notifications are managed by the app.";
    dom.permissionStatusDiv.className = "notification-status status-success";
    dom.permissionStatusDiv.style.display = "block";
    return;
  }
  const permission = Notification.permission;
  if (dom.enableNotificationsBtn)
    dom.enableNotificationsBtn.style.display =
      permission === "default" ? "block" : "none";
  if (dom.topicSelectionArea)
    dom.topicSelectionArea.style.display =
      permission === "granted" ? "flex" : "none";
  if (permission === "granted") {
    dom.permissionStatusDiv.textContent = "Notifications are enabled.";
    dom.permissionStatusDiv.className = "notification-status status-success";
  } else if (permission === "denied") {
    dom.permissionStatusDiv.textContent =
      "Notifications are blocked in browser settings.";
    dom.permissionStatusDiv.className = "notification-status status-error";
  } else {
    dom.permissionStatusDiv.textContent =
      "Enable notifications for job alerts.";
    dom.permissionStatusDiv.className = "notification-status status-info";
  }
  dom.permissionStatusDiv.style.display = "block";
}

// The bell's location / job-type pickers are the custom picker (value in data-value) on most pages, but a plain
// <select> on /experienced-ca-jobs, /experienced-ca, /semi-qualified and /jobs-by-email. Read either.
function notifSelectValue(el) {
  if (!el) return "";
  return el.dataset.value || (el.tagName === "SELECT" ? el.value : "") || "";
}

function updateSubBtn() {
  if (dom.subscribeBtnEl)
    dom.subscribeBtnEl.disabled = !(
      notifSelectValue(dom.locationSelectEl) && notifSelectValue(dom.jobTypeSelectEl)
    );
}

function resetCustomSelect(el, placeholder) {
  if (!el) return;
  if (el.tagName === "SELECT") el.value = "";
  el.dataset.value = "";
  el.classList.remove("has-value");
  const label = el.querySelector(".cs-label");
  if (label) label.textContent = placeholder;
  el.querySelectorAll(".cs-option").forEach((o) => o.classList.remove("selected"));
}

function csCloseAll() {
  document.querySelectorAll(".custom-select.open").forEach((s) => {
    s.classList.remove("open");
    if (s._csDropdown) s._csDropdown.style.display = "none";
  });
}

function initCustomSelect(el, placeholder, options, onChange) {
  if (!el) return;
  const trigger = el.querySelector(".custom-select-trigger");
  const label = el.querySelector(".cs-label");

  if (!trigger) {
    if (el.tagName === "SELECT") {
      const prevVal = el.value || "";
      el.innerHTML = "";
      if (placeholder) {
        const placeholderOpt = document.createElement("option");
        placeholderOpt.value = "";
        placeholderOpt.textContent = placeholder;
        placeholderOpt.disabled = true;
        placeholderOpt.selected = !prevVal;
        el.appendChild(placeholderOpt);
      }
      options.forEach(({ value, label: text }) => {
        const opt = document.createElement("option");
        opt.value = value;
        opt.textContent = text;
        if (value === prevVal) {
          opt.selected = true;
        }
        el.appendChild(opt);
      });
      if (!el._csInit) {
        el._csInit = true;
        el.addEventListener("change", () => {
          onChange?.();
        });
      }
    }
    return;
  }

  // Store for .value setter and re-init
  el._csOptions = options;
  el._csPlaceholder = placeholder;

  // Move dropdown to <body> to escape any transform/overflow ancestor
  // (bottom-sheet uses transform which traps position:fixed children)
  let dropdown = el._csDropdown;
  if (!dropdown) {
    const inPlace = el.querySelector(".cs-dropdown");
    if (inPlace) inPlace.remove();
    dropdown = document.createElement("div");
    dropdown.className = "cs-dropdown";
    dropdown.style.display = "none";
    document.body.appendChild(dropdown);
    el._csDropdown = dropdown;
  }

  dropdown.innerHTML = "";
  options.forEach(({ value, label: text }) => {
    const opt = document.createElement("div");
    opt.className = "cs-option";
    opt.textContent = text;
    opt.dataset.value = value;
    opt.addEventListener("click", (e) => {
      e.stopPropagation();
      el.dataset.value = value;
      label.textContent = text;
      el.classList.add("has-value");
      dropdown.querySelectorAll(".cs-option").forEach((o) =>
        o.classList.toggle("selected", o.dataset.value === value)
      );
      el.classList.remove("open");
      dropdown.style.display = "none";
      onChange?.();
    });
    dropdown.appendChild(opt);
  });

  // One-time setup: trigger listener + .value/.required/.disabled properties
  if (!el._csInit) {
    el._csInit = true;

    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = el.classList.contains("open");
      csCloseAll();
      if (!isOpen) {
        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        dropdown.style.position = "fixed";
        dropdown.style.left = rect.left + "px";
        dropdown.style.width = rect.width + "px";
        dropdown.style.right = "auto";
        if (spaceBelow < 220) {
          dropdown.style.top = "auto";
          dropdown.style.bottom = window.innerHeight - rect.top + 4 + "px";
        } else {
          dropdown.style.top = rect.bottom + 4 + "px";
          dropdown.style.bottom = "auto";
        }
        dropdown.style.display = "block";
        el.classList.add("open");
      }
    });

    // Expose .value getter/setter so existing code works unchanged
    Object.defineProperty(el, "value", {
      get() { return el.dataset.value || ""; },
      set(val) {
        const opt = (el._csOptions || []).find((o) => o.value === val);
        const lbl = el.querySelector(".cs-label");
        if (opt) {
          el.dataset.value = val;
          if (lbl) lbl.textContent = opt.label;
          el.classList.add("has-value");
          el._csDropdown?.querySelectorAll(".cs-option").forEach((o) =>
            o.classList.toggle("selected", o.dataset.value === val)
          );
        } else {
          el.dataset.value = "";
          if (lbl) lbl.textContent = el._csPlaceholder || "";
          el.classList.remove("has-value");
          el._csDropdown?.querySelectorAll(".cs-option").forEach((o) => o.classList.remove("selected"));
        }
      },
      configurable: true,
    });

    // Stubs so onboarding field init code (.required, .disabled) doesn't throw
    Object.defineProperty(el, "required", { set(_v) {}, get() { return false; }, configurable: true });
    Object.defineProperty(el, "disabled", {
      set(v) { trigger.disabled = !!v; el.classList.toggle("cs-disabled", !!v); },
      get() { return !!trigger.disabled; },
      configurable: true,
    });
  }
}

function populateNotificationDropdowns() {
  const locationOptions = [
    { value: "all", label: "All India" },
    ...LOCATIONS_NOTIF.sort().map((loc) => ({
      value: loc,
      label: loc.charAt(0).toUpperCase() + loc.slice(1),
    })),
  ];
  if (dom.locationSelectEl)
    initCustomSelect(dom.locationSelectEl, "Select Location", locationOptions, updateSubBtn);
  if (dom.jobTypeSelectEl)
    initCustomSelect(dom.jobTypeSelectEl, "Select Job Type", JOB_TYPES_NOTIF, updateSubBtn);
}

async function initializeFCM() {
  if (window.flutter_app.isReady) {
    currentFcmToken = window.flutter_app.fcmToken;
    await syncNotificationTopics();
    return;
  }
  try {
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    firebaseMessaging = firebase.messaging();
    await requestTokenAndSync();
  } catch (_) {}
}

async function requestTokenAndSync() {
  if (window.flutter_app.isReady || !firebaseMessaging) return;
  try {
    const token = await firebaseMessaging.getToken({ vapidKey: VAPID_KEY });
    if (token) {
      currentFcmToken = token;
      await syncNotificationTopics();
    }
  } catch (_) {}
}

function shouldSync() {
  const last = localStorage.getItem("notificationSyncTimestamp");
  return (
    !last ||
    new Date(parseInt(last)).toDateString() !== new Date().toDateString()
  );
}

async function syncNotificationTopics() {
    // Inside the MSC app the app manages its own topics natively.
    if (window.flutter_app && window.flutter_app.isReady) return;
    currentFcmToken = currentFcmToken || (window.flutter_app && window.flutter_app.fcmToken);
    if (!currentFcmToken) return;
    const daily = shouldSync();
    await mscReconcileTopics(currentFcmToken, getSubscribedTopics(), daily);
    if (daily) localStorage.setItem('notificationSyncTimestamp', Date.now().toString());
}


//  SHARED JOB URL

function checkAndOpenSharedJob() {
  const params = new URLSearchParams(window.location.search);
  const jobId = params.get("id");
  const jobType = params.get("type");
  if (!jobId) return;

  const targetPortalId =
    jobType === "semi"
      ? "semi"
      : jobType === "fresher"
        ? "fresher"
        : jobType === "articleship"
          ? "articleship"
          : jobType === "industrial"
            ? "industrial"
            : currentPortalId;

  // If we are currently on a different portal page than the target job, redirect with query params
  if (targetPortalId !== currentPortalId && PORTAL_URLS[targetPortalId]) {
    const targetUrl = `${PORTAL_URLS[targetPortalId]}?id=${encodeURIComponent(jobId)}&type=${encodeURIComponent(targetPortalId)}`;
    window.location.replace(targetUrl);
    return;
  }

  // Find the exact table for this job
  const portalDef = PORTALS.find((p) => p.id === targetPortalId);
  const targetTable = portalDef ? portalDef.table : currentTable;

  fetchSharedJob(jobId, targetTable);
}

async function fetchSharedJob(jobId, targetTable) {
  const table = targetTable || currentTable;
  try {
    let sharedCols = getPublicJobSelectColumns(table);
    // A shared link to a hidden vacancy opens nothing.
    let { data, error } = await excludeHidden(supabaseClient
      .from(table)
      .select(sharedCols)
      .eq("id", jobId))
      .single();
    for (let retry = 0; retry < 2; retry++) {
      const sharedFallback = withoutMissingExclusive(sharedCols, error);
      if (!sharedFallback) break;
      sharedCols = sharedFallback;
      ({ data, error } = await excludeHidden(supabaseClient.from(table).select(sharedCols).eq("id", jobId)).single());
    }

    if (error && !isNaN(jobId)) {
      const retry = await excludeHidden(supabaseClient
        .from(table)
        .select(sharedCols)
        .eq("id", Number(jobId)))
        .single();
      if (!retry.error && retry.data) {
        data = retry.data;
        error = null;
      }
    }

    if (!error && data) {
      setTimeout(() => {
        showJobDetail(data);
      }, 250);
    } else {
      console.warn("fetchSharedJob: Job not found in table", table, "with id", jobId, error);
    }
  } catch (err) {
    console.error("fetchSharedJob error:", err);
  }
}


//  FILTER OPTIONS

async function fetchFilterOptions() {
  try {
    const [locRes, catRes] = await Promise.all([
      fetch("/locations.json"),
      fetch("/categories.json"),
    ]);
    if (!locRes.ok || !catRes.ok) throw new Error("Filter data unavailable");
    allLocations = await locRes.json();
    allCategories = await catRes.json();
    updateFilterCache();
  } catch (_) {
    allLocations = [];
    allCategories = {};
    updateFilterCache();
  }
}


//  ONBOARDING + JOB PREFERENCE MODALS

function showOnboardingSegmentModal() {
  const modal = document.getElementById("onboardingSegmentModal");
  if (modal) {
    try {
      const cached = JSON.parse(localStorage.getItem("userProfileData") || "{}");
      if (cached.articleship_1yr_end_date) {
        const dateInput = document.getElementById("articleship_1yr_end_date");
        if (dateInput) dateInput.value = cached.articleship_1yr_end_date;
      }
    } catch (_) {}
    modal.style.display = "flex";
    modal.offsetHeight;
    modal.classList.add("show-modal");
  }
}
function hideOnboardingSegmentModal() {
  const modal = document.getElementById("onboardingSegmentModal");
  if (modal) {
    modal.classList.remove("show-modal");
    setTimeout(() => {
      modal.style.display = "none";
    }, 400);
  }
}

function initOnboardingSegmentForm() {
  const form = document.getElementById("onboardingSegmentForm");
  if (!form) return;

  // Initialize attempt custom selects (must happen before fields object uses the elements)
  const attemptOptions = [
    { value: "May 2026", label: "May 2026" },
    { value: "Nov 2026", label: "Nov 2026" },
    { value: "May 2027", label: "May 2027" },
    { value: "Nov 2027", label: "Nov 2027" },
  ];
  const interEl = document.getElementById("ca_inter_attempt");
  if (interEl)
    initCustomSelect(interEl, "Select Attempt Month/Year", [
      ...attemptOptions,
      { value: "Cleared Both Groups", label: "Cleared Both Groups" },
      { value: "Other", label: "Other" },
    ], null);
  const finalEl = document.getElementById("ca_final_attempt");
  if (finalEl)
    initCustomSelect(finalEl, "Select Attempt Month/Year", [
      ...attemptOptions,
      { value: "Cleared", label: "Cleared / Passed" },
      { value: "Other", label: "Other" },
    ], null);

  const cards = document.querySelectorAll(".onboarding-option-card");
  const selectedInput = document.getElementById("selectedLookingFor");
  const fields = {
    "CA Industrial Training Default": {
      element: document.getElementById("field-industrial"),
      input: document.getElementById("articleship_1yr_end_date"),
    },
    "CA Articleship": {
      element: document.getElementById("field-articleship"),
      input: document.getElementById("ca_inter_attempt"),
    },
    "CA Fresher": {
      element: document.getElementById("field-fresher"),
      input: document.getElementById("ca_final_attempt"),
    },
    "Semi Qualified CA": {
      element: document.getElementById("field-semi"),
      input: document.getElementById("years_of_experience"),
    },
  };

  const defaultVal = selectedInput.value;
  Object.entries(fields).forEach(([key, item]) => {
    const isDefault = key === defaultVal;
    item.element?.classList.toggle("active", isDefault);
    if (item.input) {
      if (key !== "CA Industrial Training Default") {
        item.input.required = isDefault;
      } else {
        item.input.required = false;
      }
      item.input.disabled = !isDefault;
    }
  });

  cards.forEach((card) => {
    card.addEventListener("click", () => {
      const value = card.getAttribute("data-value");
      if (!value) return;
      cards.forEach((c) => c.classList.remove("active"));
      card.classList.add("active");
      selectedInput.value = value;
      Object.entries(fields).forEach(([key, item]) => {
        const active = key === value;
        item.element?.classList.toggle("active", active);
        if (item.input) {
          if (key !== "CA Industrial Training Default") {
            item.input.required = active;
          } else {
            item.input.required = false;
          }
          item.input.disabled = !active;
        }
      });
    });
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!currentSession?.user?.id) {
      hideOnboardingSegmentModal();
      return;
    }
    const lookingFor = selectedInput.value;
    const updateData = {
      looking_for: lookingFor,
      articleship_1yr_end_date:
        lookingFor === "CA Industrial Training Default"
          ? document.getElementById("articleship_1yr_end_date").value || null
          : null,
      ca_inter_attempt:
        lookingFor === "CA Articleship"
          ? document.getElementById("ca_inter_attempt").value || null
          : null,
      ca_final_attempt:
        lookingFor === "CA Fresher"
          ? document.getElementById("ca_final_attempt").value || null
          : null,
      years_of_experience:
        lookingFor === "Semi Qualified CA"
          ? document.getElementById("years_of_experience").value || null
          : null,
      updated_at: new Date().toISOString(),
    };
    const submitBtn = form.querySelector(".onboarding-submit-btn");
    submitBtn.disabled = true;
    submitBtn.innerHTML =
      '<span>Saving…</span><i class="fas fa-spinner fa-spin"></i>';
    try {
      const { error } = await supabaseClient
        .from("profiles")
        .update(updateData)
        .eq("uuid", currentSession.user.id);
      if (error) throw error;
      const cached = localStorage.getItem("userProfileData");
      let profileObj = {};
      try {
        profileObj = JSON.parse(cached || "{}");
      } catch (_) {}
      Object.assign(profileObj, updateData);
      localStorage.setItem("userProfileData", JSON.stringify(profileObj));
      updateProfileCompletionPrompt(profileObj);
      hideOnboardingSegmentModal();
      showToast(
        "Personalization complete! Enjoy your personalized feed.",
        "success",
      );
      const prefMapping = {
        "CA Industrial Training Default": "industrial",
        "CA Articleship": "articleship",
        "CA Fresher": "fresher",
        "Semi Qualified CA": "semi",
      };
      const mappedPref = prefMapping[lookingFor];
      if (mappedPref) {
        await saveJobPreference(mappedPref);
        autoSubscribeToJobCategoryTopic(mappedPref);
        const targetPortalId = PREF_TO_PORTAL[mappedPref];
        if (targetPortalId && targetPortalId !== currentPortalId)
          setTimeout(() => switchPortal(targetPortalId), 800);
      }
    } catch (err) {
      showToast("Failed to save preferences. Please try again.", "error");
      submitBtn.disabled = false;
      submitBtn.innerHTML =
        '<span>Continue to Portal</span><i class="fas fa-arrow-right"></i>';
    }
  });
}

function initJobPreferenceModal() {
  document.querySelectorAll(".pref-option-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const preference = btn.dataset.preference;
      if (!preference) return;
      document
        .querySelectorAll(".pref-option-btn")
        .forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
      await saveJobPreference(preference);
      setTimeout(() => {
        document.getElementById("jobPreferenceModal").style.display = "none";
        document.body.style.overflow = "";
        const portalId = PREF_TO_PORTAL[preference];
        if (portalId) switchPortal(portalId);
      }, 300);
    });
  });

  document
    .getElementById("skipPreferenceBtn")
    ?.addEventListener("click", async () => {
      await saveJobPreference("industrial");
      document.getElementById("jobPreferenceModal").style.display = "none";
      document.body.style.overflow = "";
      switchPortal("industrial");
    });
}


//  DPDP CONSENT

async function checkAndPromptConsent() {
  if (localStorage.getItem("msc_cv_consent_given") === "true") return;
  if (localStorage.getItem("cvConsentPromptDismissed") === "true") return;
  try {
    const session =
      currentSession ||
      (await supabaseClient.auth.getSession())?.data?.session;
    if (!session) return;

    const { data } = await supabaseClient
      .from("consentform")
      .select("cv_sharing_consent")
      .eq("user_id", session.user.id)
      .maybeSingle();

    if (data && data.cv_sharing_consent) {
      localStorage.setItem("msc_cv_consent_given", "true");
      return;
    }

    let hasCV = !!(
      localStorage.getItem("userCVText") ||
      localStorage.getItem("userCVFileName") ||
      localStorage.getItem("userCVImages")
    );

    if (!hasCV) {
      const { data: prof } = await supabaseClient
        .from("profiles")
        .select("ocr_cv, profile")
        .eq("uuid", session.user.id)
        .maybeSingle();
      if (prof?.ocr_cv || prof?.profile?.cv_filename) {
        hasCV = true;
      }
    }

    if (hasCV) {
      if (localStorage.getItem("cvConsentPromptDismissed") === "true") return;
      const modal = document.getElementById("cvConsentPromptModal");
      if (modal) modal.style.display = "flex";
    }
  } catch (_) {}
}


//  EVENT LISTENERS

function setupEventListeners() {
  // Search
  dom.searchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      processSearch(dom.searchInput);
    }
  });

  // Filter fab
  dom.filterBtn?.addEventListener("click", () => showFilterSheet());
  dom.filterSheetOverlay?.addEventListener("click", (e) => {
    if (e.target === dom.filterSheetOverlay) hideFilterSheet();
  });
  document
    .getElementById("closeFilterSheet")
    ?.addEventListener("click", hideFilterSheet);

  // Filter sheet apply/reset
  document.getElementById("applyFiltersBtn")?.addEventListener("click", () => {
    if (dom.sortBySelect) state.sortBy = dom.sortBySelect.value;
    if (dom.salaryFilter) state.salary = dom.salaryFilter.value;
    document.querySelectorAll("#jobFiltersMobile .jf-text").forEach((input) => {
      const text = input.value.trim();
      if (text) state.extra = { ...state.extra, [input.dataset.key]: text };
      else state.extra = withoutFilterValue(state.extra, input.dataset.key);
    });
    extraBeforeSheet = null;
    renderActiveFilters();
    resetAndFetch();
    hideFilterSheet();
  });
  document.getElementById("resetFiltersBtn")?.addEventListener("click", () => {
    state.keywords = [];
    state.locations = [];
    state.categories = [];
    state.salary = "";
    state.sortBy = "popular";
    state.applicationStatus = "all";
    state.extra = {};
    extraBeforeSheet = {};
    syncJobFilters(document.getElementById("jobFiltersMobile"), state.extra);
    if (dom.sortBySelect) dom.sortBySelect.value = "popular";
    if (dom.salaryFilter) dom.salaryFilter.value = "";
    if (dom.locationInput) dom.locationInput.value = "";
    renderLocationPills();
    renderStatusToggles();
    renderActiveFilters();
    resetAndFetch();
  });

  // Filter sheet status toggles
  document.querySelectorAll("#filterSheet .pill-toggle").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.applicationStatus = btn.dataset.value;
      document
        .querySelectorAll("#filterSheet .pill-toggle")
        .forEach((b) =>
          b.classList.toggle(
            "active",
            b.dataset.value === state.applicationStatus,
          ),
        );
    });
  });

  // Job detail overlay backdrop
  dom.jobDetailOverlay?.addEventListener("click", (e) => {
    if (e.target === dom.jobDetailOverlay) hideJobDetail();
  });

  // Notifications
  dom.notificationsBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const popup = dom.notificationPopup;
    const showing = popup.style.display === "flex";
    popup.style.display = showing ? "none" : "flex";
    if (!showing) {
      updatePermissionStatusUI();
      if (window.flutter_app.isReady || Notification.permission === "granted") {
        if (!firebaseMessaging && !window.flutter_app.isReady)
          initializeFCM().then(renderSubscribedTopics);
        else renderSubscribedTopics();
      } else renderSubscribedTopics();
    }
  });
  dom.closeNotificationPopup?.addEventListener("click", () => {
    dom.notificationPopup.style.display = "none";
  });
  dom.enableNotificationsBtn?.addEventListener("click", async () => {
    if (!("Notification" in window)) {
      showNotifStatus(
        "Notifications are not supported in this browser.",
        "error",
      );
      return;
    }
    const btn = dom.enableNotificationsBtn;
    const prev = btn.textContent;
    btn.textContent = "Requesting…";
    btn.disabled = true;
    try {
      const perm = await Notification.requestPermission();
      updatePermissionStatusUI();
      if (perm === "granted") await initializeFCM();
      else if (perm === "denied")
        showNotifStatus(
          "Notifications blocked. Please allow them in browser settings.",
          "error",
        );
    } catch (e) {
      showNotifStatus("Could not request notification permission.", "error");
    } finally {
      btn.textContent = prev;
      btn.disabled = false;
    }
  });
  dom.topicAllCheckbox?.addEventListener("change", async (e) => {
    e.target.disabled = true;
    try {
      const ok = e.target.checked
        ? await subscribeToTopic("all")
        : await unsubscribeFromTopic("all");
      if (!ok) e.target.checked = !e.target.checked;
    } catch (_) {
      e.target.checked = !e.target.checked;
    } finally {
      e.target.disabled = false;
    }
  });
  dom.subscribeBtnEl?.addEventListener("click", async () => {
    const location = notifSelectValue(dom.locationSelectEl);
    const jobType = notifSelectValue(dom.jobTypeSelectEl);
    if (!location || !jobType) return;
    let topicName;
    if (location === "all") topicName = getTypeWideTopicForJobType(jobType);
    else topicName = `${location}-${jobType}`;
    if (await subscribeToTopic(topicName)) {
      resetCustomSelect(dom.locationSelectEl, "Select Location");
      resetCustomSelect(dom.jobTypeSelectEl, "Select Job Type");
      if (dom.subscribeBtnEl) dom.subscribeBtnEl.disabled = true;
    }
  });

  // Close custom dropdowns on outside click
  document.addEventListener("click", () => csCloseAll());

  // Theme toggle
  const themeBtn = document.getElementById("themeToggleBtn");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const isDark =
        document.documentElement.getAttribute("data-theme") === "dark";
      const next = isDark ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("msc-theme", next);
    });
  }

  // Menu
  const menuBackdrop = document.getElementById("menuBackdrop");
  dom.menuButton?.addEventListener("click", () => {
    dom.expandedMenu?.classList.add("active");
    menuBackdrop?.classList.add("active");
  });
  dom.menuCloseBtn?.addEventListener("click", () => {
    dom.expandedMenu?.classList.remove("active");
    menuBackdrop?.classList.remove("active");
  });
  menuBackdrop?.addEventListener("click", () => {
    dom.expandedMenu?.classList.remove("active");
    menuBackdrop?.classList.remove("active");
  });
  if (dom.expandedMenu && menuBackdrop && window.MutationObserver) {
    new MutationObserver(() => {
      menuBackdrop.classList.toggle("active", dom.expandedMenu.classList.contains("active"));
    }).observe(dom.expandedMenu, { attributes: true, attributeFilter: ["class"] });
  }

  // Logout button in side menu
  document
    .getElementById("logoutMenuBtn")
    ?.addEventListener("click", async () => {
      await supabaseClient.auth.signOut();
      localStorage.clear();
      window.location.href = "/login.html";
    });

  // Resources dropdown in menu
  const resourcesBtn = document.getElementById("resourcesDropdownBtn");
  if (resourcesBtn) {
    resourcesBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const dropdown = document.getElementById("resourcesDropdown");
      const icon = resourcesBtn.querySelector(".dropdown-icon");
      dropdown?.classList.toggle("active");
      icon?.classList.toggle("open");
    });
  }

  // Global click close
  document.addEventListener("click", (e) => {
    if (
      dom.expandedMenu?.classList.contains("active") &&
      !dom.expandedMenu.contains(e.target) &&
      !dom.menuButton?.contains(e.target)
    ) {
      dom.expandedMenu.classList.remove("active");
    }
    if (
      dom.notificationPopup?.style.display === "flex" &&
      !dom.notificationPopup.contains(e.target) &&
      !dom.notificationsBtn?.contains(e.target)
    ) {
      dom.notificationPopup.style.display = "none";
    }
    const resourcesDropdown = document.getElementById("resourcesDropdown");
    if (
      resourcesDropdown?.classList.contains("active") &&
      !resourcesDropdown.contains(e.target) &&
      !resourcesBtn?.contains(e.target)
    ) {
      resourcesDropdown.classList.remove("active");
    }
    const userHoverCard = document.querySelector(".user-hover-card");
    const userProfileContainer = document.querySelector(
      ".user-profile-container",
    );
    if (
      userHoverCard?.classList.contains("show") &&
      !userProfileContainer?.contains(e.target)
    ) {
      userHoverCard.classList.remove("show");
    }
    const locationDropdown = document.getElementById("locationDropdown");
    if (
      locationDropdown &&
      !locationDropdown.contains(e.target) &&
      e.target !== dom.locationInput
    ) {
      locationDropdown.classList.remove("show");
    }
  });

  // Modal close helpers (existing modals)
  document.getElementById("skipResumePrompt")?.addEventListener("click", () => {
    document.getElementById("resumePromptModal").style.display = "none";
  });
  document
    .getElementById("resumePromptModal")
    ?.addEventListener("click", (e) => {
      if (e.target.id === "resumePromptModal")
        e.currentTarget.style.display = "none";
    });
  document
    .getElementById("cvConsentAcceptBtn")
    ?.addEventListener("click", async () => {
      document.getElementById("cvConsentPromptModal").style.display = "none";
      showToast("Saving your consent...", "info");
      try {
        const session =
          currentSession ||
          (await supabaseClient.auth.getSession())?.data?.session;
        if (!session) {
          showToast("Session expired. Please sign in again.", "error");
          return;
        }

        const now = new Date().toISOString();
        const { error } = await supabaseClient
          .from("consentform")
          .upsert(
            {
              user_id: session.user.id,
              cv_sharing_consent: true,
              consent_text: DPDP_CONSENT_TEXT,
              consented_at: now,
              withdrawn_at: null,
              user_agent: navigator.userAgent,
              updated_at: now,
            },
            { onConflict: "user_id" },
          );

        if (error) throw error;

        localStorage.setItem("msc_cv_consent_given", "true");
        localStorage.setItem("cv_cloud_synced", "true");
        showToast(
          "Thank you! Your consent has been recorded.",
          "success",
        );

        checkAndSyncCVBackground().catch(() => {});
      } catch (err) {
        console.error("Consent save error:", err);
        showToast(
          "Could not save consent. Please try again from your profile.",
          "error",
        );
      }
    });
  document
    .getElementById("cvConsentDeclineBtn")
    ?.addEventListener("click", () => {
      localStorage.setItem("cvConsentPromptDismissed", "true");
      const modal = document.getElementById("cvConsentPromptModal");
      if (modal) modal.style.display = "none";
    });
  document
    .getElementById("cvConsentPromptModal")
    ?.addEventListener("click", (e) => {
      if (e.target.id === "cvConsentPromptModal") {
        localStorage.setItem("cvConsentPromptDismissed", "true");
        e.currentTarget.style.display = "none";
      }
    });
  document
    .getElementById("closeProfileIncomplete")
    ?.addEventListener("click", () => {
      document.getElementById("profileIncompleteModal").style.display = "none";
    });
}


//  BOOKMARKS (localStorage)

const BOOKMARKS_KEY = "msc_bookmarks";
function getBookmarks() {
  try {
    return JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || "[]");
  } catch {
    return [];
  }
}
function saveBookmarks(bms) {
  localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(bms));
}
function isBookmarked(jobId, table) {
  return getBookmarks().some((b) => b.id === jobId && b.table === table);
}
function toggleBookmark(job, table) {
  const bms = getBookmarks();
  const idx = bms.findIndex((b) => b.id === job.id && b.table === table);
  if (idx > -1) {
    bms.splice(idx, 1);
    saveBookmarks(bms);
    return false;
  }
  bms.unshift({
    id: job.id,
    table,
    Company: job.Company,
    Job_Title: job.Job_Title,
    Category: job.Category,
    Location: job.Location,
    Salary: job.Salary,
    Experience: job.Experience,
    "Application ID": job["Application ID"],
    Description: job.Description,
    connect_link: job.connect_link,
    Created_At: job.Created_At,
    "Primary Domain": job["Primary Domain"],
    "Secondary Domain": job["Secondary Domain"],
    "Company Type": job["Company Type"],
    "Firm Type": job["Firm Type"],
    "Industry Type": job["Industry Type"],
    "CTC Range": job["CTC Range"],
    "Stipend Range": job["Stipend Range"],
    savedAt: new Date().toISOString(),
  });
  saveBookmarks(bms);
  return true;
}


//  INITIALIZE PAGE

async function initializePage() {
  // Cache DOM references
  dom.jobsList = document.getElementById("jobs-list");
  dom.loader = document.getElementById("loader");
  dom.portalChips = document.getElementById("portalChips");
  dom.trendingSection = document.getElementById("trendingSection");
  dom.trendingScroll = document.getElementById("trendingScroll");
  dom.jobsListTitle = document.getElementById("jobsListTitle");
  dom.jobsCount = document.getElementById("jobsCount");
  dom.searchInput = document.getElementById("searchInput");
  dom.activeFiltersBar = document.getElementById("activeFiltersBar");
  dom.filterBtn = document.getElementById("filterBtn");
  dom.filterSheetOverlay = document.getElementById("filterSheetOverlay");
  dom.sortBySelect = document.getElementById("sortBySelect");
  dom.salaryFilter = document.getElementById("salaryFilter");
  dom.locationInput = document.getElementById("locationInput");
  dom.locationDropdown = document.getElementById("locationDropdown");
  dom.locationPills = document.getElementById("locationPills");
  dom.appStatusFilterGroup = document.getElementById("appStatusFilterGroup");
  dom.jobDetailOverlay = document.getElementById("jobDetailOverlay");
  dom.jobDetailContent = document.getElementById("jobDetailContent");
  dom.menuButton = document.getElementById("menuButton");
  dom.expandedMenu = document.getElementById("expandedMenu");
  dom.menuCloseBtn = document.getElementById("menuCloseBtn");
  dom.notificationsBtn = document.getElementById("notificationsBtn");
  dom.notificationPopup = document.getElementById("notificationPopup");
  dom.closeNotificationPopup = document.getElementById(
    "closeNotificationPopup",
  );
  dom.notificationStatusEl = document.getElementById("notificationStatus");
  dom.notifDot = document.getElementById("notifDot");
  dom.topicAllCheckbox = document.getElementById("topic-all");
  dom.topicSelectionArea = document.getElementById("topic-selection-area");
  dom.permissionStatusDiv = document.getElementById(
    "notification-permission-status",
  );
  dom.enableNotificationsBtn = document.getElementById(
    "enable-notifications-btn",
  );
  dom.subscribedTopicsListEl = document.getElementById("subscribedTopicsList");
  dom.locationSelectEl = document.getElementById("locationSelect");
  dom.jobTypeSelectEl = document.getElementById("jobTypeSelect");
  dom.subscribeBtnEl = document.getElementById("subscribeBtn");
  dom.specificSubscriptionForm = document.getElementById(
    "specific-subscription-form",
  );
  dom.greetingText = document.getElementById("greetingText");
  dom.greetingName = document.getElementById("greetingName");

  // Apply saved theme immediately (before paint)
  const savedTheme = localStorage.getItem("msc-theme");
  if (savedTheme)
    document.documentElement.setAttribute("data-theme", savedTheme);

  // Set initial header auth state
  updateHeaderAuth(null);

  // Read portal from per-page config (window.MSC_PORTAL_CONFIG)
  const pageConfig = window.MSC_PORTAL_CONFIG || PORTALS[0];
  currentPortalId = pageConfig.id;
  currentTable = pageConfig.table;
  currentExperience = pageConfig.experience || null;
  if (dom.jobsListTitle)
    dom.jobsListTitle.textContent = pageConfig.label + " Jobs";

  // One-shot "just logged in" signal. login.html sets it for email/password and
  // native Google sign-in. The Google OAuth web flow instead returns to this page
  // with the token in the URL hash, so treat that as a fresh login too.
  const oauthReturn = window.location.hash.includes("access_token");
  const justLoggedIn =
    localStorage.getItem("justLoggedIn") === "true" || oauthReturn;
  localStorage.removeItem("justLoggedIn");
  // On a fresh login, clear the session guard so the redirect re-fires even if it
  // was already set earlier in this tab (sessionStorage survives the logout nav).
  if (justLoggedIn) sessionStorage.removeItem("msc_portal_redirected");

  // Fast path: returning users whose preference is already cached get redirected
  // before any async work (no flash). Skipped on a fresh login — there we must fetch
  // the profile first so the redirect uses the account just signed into, not stale cache.
  if (!justLoggedIn && maybeRedirectToPreferredPortal(pageConfig)) return;

  renderPortalChips();

  // Auth check
  const session = await checkAuth();

  if (session) {
    localStorage.removeItem("portalVisitCount");

    // Load the profile BEFORE rendering the header or redirecting, so both the
    // greeting name and the preferred-portal redirect use up-to-date data. On a
    // fresh login, always re-fetch from Supabase (ignore any stale cache).
    let profile = null;
    try {
      profile = JSON.parse(localStorage.getItem("userProfileData") || "null");
    } catch (_) {}
    if (justLoggedIn || !profile?.looking_for)
      profile = await fetchAndCacheProfileData();

    // Greeting now reflects the fetched profile name.
    updateHeaderAuth(session);

    // Profile + preference are up to date — evaluate the home → portal redirect.
    if (maybeRedirectToPreferredPortal(pageConfig)) return;

    updateProfileCompletionPrompt(profile);
    await initializeUserFeatures();
    setTimeout(() => checkAndPromptConsent(), 1000);

    if (!profile?.looking_for) setTimeout(showOnboardingSegmentModal, 800);
  } else {
    updateHeaderAuth(session);
    let visits = parseInt(localStorage.getItem("portalVisitCount") || "0") + 1;
    localStorage.setItem("portalVisitCount", visits);
    if (visits === 3)
      showToast(
        "Create an account to unlock AI Apply and instant alerts!",
        "info",
      );
    else if (visits >= 5) {
      const overlay = document.getElementById("loginPromptOverlay");
      if (overlay) {
        overlay.style.display = "flex";
        document.body.style.overflow = "hidden";
      }
    }
  }

  // Load filter options and populate
  await fetchFilterOptions();
  populateSalaryFilter();
  renderStructuredFilters();

  // Wire up event listeners
  setupEventListeners();
  setupInfiniteScroll();

  // Handle shared or unlock job URL immediately
  checkAndOpenSharedJob();

  // Fetch data
  await Promise.all([fetchFirmReviews(), fetchTrendingJobs(), fetchJobs(), loadBanners()]);

  // Initialize filter custom selects
  if (dom.sortBySelect) {
    initCustomSelect(
      dom.sortBySelect,
      "Trending",
      [
        { value: "popular", label: "Trending" },
        { value: "newest", label: "Newest First" },
        { value: "salary_desc", label: "Stipend: High to Low" },
        { value: "salary_asc", label: "Stipend: Low to High" },
      ],
      () => { state.sortBy = dom.sortBySelect.value; }
    );
    dom.sortBySelect.value = state.sortBy;
  }

  // Notifications setup
  populateNotificationDropdowns();
  updateNotificationBadge();
  if (Notification.permission === "granted" || window.flutter_app.isReady)
    initializeFCM();
}

document.addEventListener("DOMContentLoaded", initializePage);


// New user signup: show resume prompt
document.addEventListener("DOMContentLoaded", async () => {
  if (localStorage.getItem("newUserSignup") !== "true") return;
  const {
    data: { session },
  } = await supabaseClient.auth.getSession();
  if (session && !localStorage.getItem("userCVText")) {
    setTimeout(() => {
      document.getElementById("resumePromptModal").style.display = "flex";
    }, 1000);
  }
  localStorage.removeItem("newUserSignup");
  localStorage.removeItem("newUserEmail");
});

// Consent check + preference modal (deferred)
document.addEventListener("DOMContentLoaded", () => {
  setTimeout(() => checkAndPromptConsent(), 2000);

  setTimeout(async () => {
    // Job preference modal if no preference set
    let preference = localStorage.getItem("userJobPreference");
    if (!preference && currentSession) {
      try {
        const cached = localStorage.getItem("userProfileData");
        if (cached) {
          const p = JSON.parse(cached);
          if (p.job_preference) {
            preference = p.job_preference;
            localStorage.setItem("userJobPreference", preference);
          }
        }
      } catch (_) {}
    }
    if (
      currentSession &&
      !preference &&
      !localStorage.getItem("userProfileData")?.includes("looking_for")
    ) {
      // Show preference modal as fallback (onboarding modal is primary; this is a lighter alternative)
    }
    initJobPreferenceModal();
    initOnboardingSegmentForm();
  }, 600);
});
