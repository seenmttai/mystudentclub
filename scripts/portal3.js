import { getDaysAgo, isJobExpired, getPostedLabel, JOB_EXPIRATION_DAYS } from './date-utils.js?v=20261118_1';
import './job-seo.js';
import { jobTitleHtml, plainJobTitle, sameWords } from './job-title.js';
import { isProfileComplete, generateEmailBody, generateFallbackEmail, showResumeRedirectModal, showToast, aiApplyFailMessage } from './ai-helper.js?v=20261213_2';
import { unlockJobDetails, getCachedUnlockedJob } from './browser-guard.js';
import { openApplyLinks, openQueuedApplyLink } from './apply-links.js';
import { calculateProfileCompletion as calculateSharedProfileCompletion, readCachedProfile } from './profile-completion.js';
import { checkCvOnFile } from './cv-on-file.js?v=20261125_1';
import { ARTICLESHIP_TABLE, getExclusiveKind, isExclusiveLocked, renderCardNote, renderModalNote, renderLockScreen, showExclusiveAppliedPopup, fetchMyProgramRegistrations, applyExclusiveDemo, ensureExclusiveStyles } from './exclusive-vacancy.js';
import { portalFor, extraSelectColumns, companyTypeFilter, applyJobFilters, describeJobFilters, withoutFilterValue, renderJobFilters, syncJobFilters, formatPayRange, formatDeadline, FIRM_TIERS } from './job-filters.js';
import { assessmentGate, stoppedByCriteria, pendingAssessmentAfterApply } from './apply-assessment.js';
import { primePhoneStep, withPhone } from './phone-step.js?v=20261229_1';

function isSalaryDisclosed(val) {
    if (!val) return false;
    const clean = val.toString().replace(/[₹\s\-\.]/g, '').toLowerCase();
    return clean !== '' && clean !== 'notdisclosed' && clean !== 'nil' && clean !== 'null' && clean !== 'na';
}

async function handleAiApplyClick(job, btnElement, tableName, simpleMailtoLink) {
    if (isRecruiterPostedJob(job)) {
        if (!currentSession) {
            window.location.href = '/login.html';
            return;
        }
        await confirmCvOnFile();
        if (!isProfileComplete()) {
            showRecruiterProfileWarningPopup(job, calculateProfileCompletion());
            return;
        }
        return recordApplication(job, btnElement);
    }

    if (!currentSession) {
        window.location.href = '/login.html';
        return;
    }

    await confirmCvOnFile();
    if (!isProfileComplete()) {
        showResumeRedirectModal();
        return;
    }

    const btnText = btnElement.querySelector('.btn-text');
    const spinner = btnElement.querySelector('.fa-spinner');
    const originalText = btnText.textContent;
    const originalPointerEvents = btnElement.style.pointerEvents;

    // Show loading state
    btnElement.classList.add('loading');
    btnText.textContent = 'Preparing...';
    if (spinner) spinner.style.display = 'inline-block';
    btnElement.style.pointerEvents = 'none';

    try {
        const emailBody = await generateEmailBody(job, tableName, supabaseClient, currentSession?.user);
        const rawLink = job['Application ID'];
        const emailMatch = rawLink.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
        const email = emailMatch ? emailMatch[0] : '';
        const subject = simpleMailtoLink.split('subject=')[1]?.split('&')[0] || `Application for ${job.Category} (Ref: My Student Club)`;
        const aiMailto = `mailto:${email}?subject=${subject}&body=${encodeURIComponent(emailBody)}`;
        await recordApplication(job, btnElement);
        openMailtoLink(aiMailto);
    } catch (error) {
        console.error("AI Apply Failed:", error);
        showToast(aiApplyFailMessage(error), "error");
        const rawLink = job['Application ID'];
        const emailMatch = rawLink.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
        const email = emailMatch ? emailMatch[0] : '';
        const subject = simpleMailtoLink.split('subject=')[1]?.split('&')[0] || `Application for ${job.Category} (Ref: My Student Club)`;
        setTimeout(() => openMailtoLink(`mailto:${email}?subject=${subject}`), 3000);
    } finally {
        // Reset button state
        btnElement.classList.remove('loading');
        btnText.textContent = originalText;
        if (spinner) spinner.style.display = 'none';
        btnElement.style.pointerEvents = originalPointerEvents;
    }
}

const supabaseUrl = 'https://auth.mystudentclub.com';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml6c2dnZHRkaWFjeGRzampuY2RxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzg1OTEzNjUsImV4cCI6MjA1NDE2NzM2NX0.FVKBJG-TmXiiYzBDjGIRBM2zg-DYxzNP--WM6q2UMt0';
const supabaseClient = window.supabaseClient || (typeof getSupabaseClient === 'function' ? getSupabaseClient() : supabase.createClient(supabaseUrl, supabaseKey));
const BROWSER_GUARD_WORKER_URL = window.BROWSER_GUARD_WORKER_URL || 'https://browser-guard-unlock.bhansalimanan55.workers.dev';
const WORKER_URL = window.WORKER_URL || 'https://storer.bhansalimanan55.workers.dev';

// Signed-in students see the application link as soon as a job opens, with no "View Application
// Details" tap. The link still goes through BrowserGuard (challenge, proof-of-work and the device
// key), so bots and scrapers get no easier route than before: only the tap is gone. One unlock per
// job (cached for the session, shared while it is in flight), so a student pays one challenge per
// job they open. When a network, blocker or preview link cannot reach the Worker, the popup shows a
// plain message with a Try again button instead of a bare "Failed to fetch".
const applicationDetailsCache = new Map();
const applicationDetailsInFlight = new Map();

function applicationDetailsKey(job, tableName = currentTable) {
    return `${currentSession?.user?.id || ''}:${tableName}:${job?.id}`;
}

function getCachedApplicationDetails(job) {
    if (!currentSession || !job) return null;
    return applicationDetailsCache.get(applicationDetailsKey(job))
        || getCachedUnlockedJob(job.id, currentTable, currentSession);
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
    const message = String(error?.message || '');
    if (!message || error instanceof TypeError || /failed to fetch|load failed|networkerror|network request failed/i.test(message)) {
        return "Couldn't load the application link. Check your internet and try again.";
    }
    return message;
}

let currentJobFetchController = null;
let lastCursor = null; // { createdAt, id }
let lastFilterFingerprint = null;
let lastJobListCache = null;



window.flutter_app = {
    isReady: false,
    fcmToken: null
};
window.setFcmToken = function (token) {
    window.flutter_app.fcmToken = token;
    const topicSelectionArea = document.getElementById('topic-selection-area');
    if (topicSelectionArea && topicSelectionArea.style.display !== 'block') {
        updatePermissionStatusUI();
    }
};

let isFetching = false;
let page = 0;
const limit = 15;
let hasMoreData = true;
let currentTable = 'Industrial Training Job Portal';

// SEO: Maps table names to URL slugs used in /jobs/{category}/{slug}.html
const TABLE_SLUG_MAP = {
    'Industrial Training Job Portal': 'industrial',
    'Fresher Jobs': 'fresher',
    'Semi Qualified Jobs': 'semi-qualified',
    'Articleship Jobs': 'articleship'
};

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
    // Keep recruiter metadata available for shared /job.html links.  The
    // Application ID remains protected, but without these fields a shared
    // Easy Apply vacancy is incorrectly rendered as an ordinary vacancy.
    let columns = 'id, Company, Job_Title, Location, Salary, Description, Created_At, Category, application_count, posts_link, "Primary Domain", posted_by, hirer_email, reposted_at';
    if (tableName === 'Fresher Jobs') {
        columns += ', Experience, yoe, "Secondary Domain", Tags, "Company Type", "Industry Type", "CTC Range"';
    } else if (tableName === 'Semi Qualified Jobs') {
        columns += ', Experience, "Secondary Domain", Tags, "Company Type", "Industry Type"';
    } else if (tableName === 'Industrial Training Job Portal') {
        columns += ', "Company Type", "Industry Type", "Stipend Range", "Functional Tags", "Technology Tags", is_exclusive, joining_label';
    } else if (tableName === 'Articleship Jobs') {
        columns += ', "Exposure Tags", "Firm Type", "Client Exposure Tags", "Stipend Range", is_exclusive';
    }
    return columns;
}

// Hidden vacancies (third-party reposts and the like) stay in the table but never show on the site.
// hiddenFilterOff covers the time before the `hidden` column exists (or can't be read): show everything rather
// than nothing.
let hiddenFilterOff = false;

function excludeHidden(query) {
    return hiddenFilterOff ? query : query.not('hidden', 'is', true);
}

// Only an error about the `hidden` column itself turns the filter off (missing, or not readable for this visitor).
function isHiddenColumnError(error) {
    const message = (error && error.message) || '';
    return /\bhidden\b/i.test(message) && /does not exist|could not find|permission denied/i.test(message);
}

// Runs a public job select. Callers wrap their query in excludeHidden(). If a newer column isn't in the database yet
// (or can't be read), retries without it, so shared links and lists keep working.
async function runPublicJobSelect(build) {
    let cols = getPublicJobSelectColumns(currentTable);
    let result = await build(cols);
    // reposted_at arrives with migration 202611170001; until then, drop it like is_exclusive.
    for (let retry = 0; retry < 4 && result && result.error; retry++) {
        const message = result.error.message || '';
        // Retry on the error itself, not on the flag: another query may already have turned the filter off
        // while this one was in flight with the filter on.
        if (isHiddenColumnError(result.error)) {
            console.warn('hidden column not available; showing all vacancies.', message);
            hiddenFilterOff = true;
        } else if (/reposted_at/.test(message) && cols.includes(', reposted_at')) {
            cols = cols.replace(', reposted_at', '');
        } else if (/joining_label/.test(message) && cols.includes(', joining_label')) {
            // joining_label (migration 202611060002) missing or not readable: show the list without the pill.
            cols = cols.replace(', joining_label', '');
        } else if (/is_exclusive/.test(message) && cols.includes(', is_exclusive')) {
            cols = cols.replace(', is_exclusive', '');
        } else {
            break;
        }
        result = await build(cols);
    }
    return result;
}

// Job page URLs ("/jobs/industrial/dbs-hiring-ca-industrial-trainee-finance-pune-10651")
// come from scripts/job-seo.js, the same code that builds the static job pages.
const jobSeo = globalThis.MSCJobSeo;
let currentSession = null;
const pendingRecruiterApplications = new Set();
const completedRecruiterApplications = new Set();
let profileHydrationPromise = null;
let appliedJobIds = new Set();
let debounceTimeout = null;
let firmReviewsMap = new Map();
// Articleship exclusives shown pinned on top of page 1; later pages skip them so they don't show twice.
let pinnedExclusiveIds = new Set();
let allLocations = [];
let allCategories = {};
let currentFcmToken = null;
let firebaseMessaging;
// Cache sorted locations/categories for performance
let cachedSortedLocations = null;
let cachedSortedCategories = null;

const FIREBASE_CONFIG = {
    apiKey: "AIzaSyBTIXRJbaZy_3ulG0C8zSI_irZI7Ht2Y-8",
    authDomain: "msc-notif.firebaseapp.com",
    projectId: "msc-notif",
    storageBucket: "msc-notif.appspot.com",
    messagingSenderId: "228639798414",
    appId: "1:228639798414:web:b8b3c96b15da5b770a45df",
    measurementId: "G-X4M23TB936"
};
const VAPID_KEY = "BGlNz4fQGzftJPr2U860MsoIo0dgNcqb2y2jAEbwJzjmj8CbDwJy_kD4eRAcruV6kNRs6Kz-mh9rdC37tVgeI5I";
const JOB_TYPES_NOTIF = [
    { value: "industrial", label: "Industrial Training" },
    { value: "semi", label: "Semi Qualified" },
    { value: "fresher", label: "Fresher" },
    { value: "articleship", label: "Articleship" },
    { value: "experienced", label: "Experienced CA" }
];
const LOCATIONS_NOTIF = ["mumbai", "bangalore", "gurgaon", "pune", "kolkata", "delhi", "noida", "hyderabad", "ahmedabad", "chennai", "jaipur"];

// Type-wide ("All India") topic name for each job type, exactly as formatTopicForDisplay
// expects them. "Industrial-all" is capitalized where the other three aren't — that's an
// existing inconsistency in how these topics were named, not a typo.
function getTypeWideTopicForJobType(jobType) {
    if (jobType === 'industrial') return 'Industrial-all';
    if (jobType === 'fresher') return 'fresher-all';
    if (jobType === 'semi') return 'semi-all';
    if (jobType === 'experienced') return 'experienced-all';
    if (jobType === 'articleship') return 'articleship-all';
    return null;
}

const state = {
    keywords: [],
    locations: [],
    categories: [],
    salary: '',
    salaryMin: null,
    salaryMax: null,
    salaryPreset: '',
    experience: '',
    sortBy: 'newest',
    applicationStatus: 'all',
    companyType: '',
    industryType: '',
    firmType: '',
    // Structured filters from scripts/job-filters.js, keyed by filter key.
    extra: {}
};

// False once the database answers that the filter columns are missing (migration
// 202611060003 not run yet): the portal then falls back to its older filters.
let jobFilterColumnsAvailable = true;

function currentPortal() {
    return portalFor(currentTable, isExperiencedFresherPortal());
}

function isAnnualPayTable() {
    return currentTable === 'Fresher Jobs' || currentTable === 'Semi Qualified Jobs';
}

// The structured filter block, once in the desktop sidebar and once in the phone filter sheet.
function ensureJobFilterContainers() {
    const hosts = [
        { root: document.querySelector('.filter-sidebar'), id: 'jobFiltersDesktop', mobile: false },
        { root: document.querySelector('.filter-modal-content'), id: 'jobFiltersMobile', mobile: true }
    ];
    return hosts.map(h => {
        if (!h.root) return null;
        let el = document.getElementById(h.id);
        if (!el) {
            el = document.createElement('div');
            el.id = h.id;
            el.className = 'jf-container';
            const before = h.root.querySelector('.application-status-filter-group');
            if (before && before.parentElement) before.parentElement.insertBefore(el, before);
            else h.root.appendChild(el);
        }
        return { el, mobile: h.mobile };
    }).filter(Boolean);
}

function renderStructuredFilters() {
    const portal = currentPortal();
    ensureJobFilterContainers().forEach(({ el, mobile }) => {
        if (!jobFilterColumnsAvailable || !portal) {
            el.innerHTML = '';
            el.style.display = 'none';
            return;
        }
        el.style.display = '';
        renderJobFilters(el, portal, {
            idPrefix: mobile ? 'jfm' : 'jfd',
            payKind: isAnnualPayTable() ? 'annual' : 'monthly',
            getValues: () => state.extra,
            onChange: (next) => {
                state.extra = next;
                // Desktop applies at once; the phone sheet applies on "Show Jobs".
                if (mobile) syncFiltersUI(); else syncAndFetch();
            }
        });
    });
}

const dom = {};

const JOB_TITLE_MAP = {
    "Industrial Training Job Portal": "Industrial Training",
    "Fresher Jobs": "CA Fresher",
    "Semi Qualified Jobs": "CA Semi Qualified",
    "Articleship Jobs": "Articleship Trainee"
};

const EMAIL_SUBJECT_MAP = {
    "Industrial Training Job Portal": "Application for CA Industrial Training",
    "Fresher Jobs": "Application for CA Fresher Position",
    "Semi Qualified Jobs": "Application for Semi Qualified CA Position",
    "Articleship Jobs": "Application for CA Articleship"
};

function isExperiencedFresherPortal() {
    const path = window.location.pathname.toLowerCase();
    return path.includes('/experienced-ca-jobs');
}

function isFresherPortal() {
    const path = window.location.pathname.toLowerCase();
    return path.includes('/ca-fresher-jobs');
}

function setActivePortalTab() {
    const path = window.location.pathname;
    document.querySelectorAll('.portal-nav-bar .footer-tab, .site-footer-nav .footer-tab').forEach(tab => tab.classList.remove('active'));

    let activeSelector;
    const experienceFilterGroups = document.querySelectorAll('.experience-filter-group');

    experienceFilterGroups.forEach(el => el.style.display = 'none');

    if (path.includes('/ca-articleship-opportunities') || path.includes('/jobs/articleship/')) {
        currentTable = 'Articleship Jobs';
        activeSelector = 'a[href="/ca-articleship-opportunities"]';
    } else if (path.includes('/semi-qualified-ca-jobs') || path.includes('/jobs/semi-qualified/')) {
        currentTable = 'Semi Qualified Jobs';
        activeSelector = 'a[href="/semi-qualified-ca-jobs"]';
        experienceFilterGroups.forEach(el => el.style.display = 'block');
    } else if (path.toLowerCase().includes('/experienced-ca-jobs') || path.includes('/jobs/experienced/')) {
        currentTable = 'Fresher Jobs';
        activeSelector = 'a[href="/experienced-ca-jobs"]';
        state.experience = 'Experienced';
        experienceFilterGroups.forEach(el => el.style.display = 'none');
    } else if (path.includes('/ca-fresher-jobs') || path.includes('/jobs/fresher/')) {
        currentTable = 'Fresher Jobs';
        activeSelector = 'a[href="/ca-fresher-jobs"]';
        state.experience = 'Freshers';
        experienceFilterGroups.forEach(el => el.style.display = 'none');
    } else {
        currentTable = 'Industrial Training Job Portal';
        activeSelector = 'a[href="/"]';
    }

    if (currentTable === 'Industrial Training Job Portal' && !jobFilterColumnsAvailable) {
        state.companyType = '';
    }

    document.querySelectorAll(activeSelector).forEach(el => el.classList.add('active'));

    // Update cache when table changes (categories are table-specific)
    if (allLocations.length > 0 || Object.keys(allCategories).length > 0) {
        updateFilterCache();
    }

    adjustFiltersForPortal();
}

function adjustFiltersForPortal() {
    const getFilterGroup = (elementId) => {
        const el = document.getElementById(elementId);
        return el ? el.closest('.filter-group') : null;
    };

    const companyTypeGroupDesktop = getFilterGroup('companyTypeFilterDesktop');
    const companyTypeGroupMobile = getFilterGroup('companyTypeFilterMobile');
    const industryTypeGroupDesktop = getFilterGroup('industryTypeFilterDesktop');
    const industryTypeGroupMobile = getFilterGroup('industryTypeFilterMobile');
    const firmTypeGroupDesktop = getFilterGroup('firmTypeFilterDesktop');
    const firmTypeGroupMobile = getFilterGroup('firmTypeFilterMobile');
    const experienceGroupDesktop = document.querySelector('.filter-sidebar .experience-filter-group');
    const experienceGroupMobile = document.querySelector('.filter-modal-content .experience-filter-group');
    const salaryGroupDesktop = getFilterGroup('salaryFilterDesktop');
    const salaryGroupMobile = getFilterGroup('salaryFilterMobile');

    const show = (el) => { if (el) el.style.display = 'block'; };
    const hide = (el) => { if (el) el.style.display = 'none'; };

    if (currentTable === 'Industrial Training Job Portal') {
        if (jobFilterColumnsAvailable) {
            show(companyTypeGroupDesktop);
            show(companyTypeGroupMobile);
        } else {
            hide(companyTypeGroupDesktop);
            hide(companyTypeGroupMobile);
        }
        show(industryTypeGroupDesktop);
        show(industryTypeGroupMobile);
        hide(firmTypeGroupDesktop);
        hide(firmTypeGroupMobile);
        hide(experienceGroupDesktop);
        hide(experienceGroupMobile);
        show(salaryGroupDesktop);
        show(salaryGroupMobile);

        document.querySelectorAll('label[for="salaryFilterDesktop"], label[for="salaryFilterMobile"]').forEach(label => {
            label.textContent = 'Stipend';
        });
    } else if (currentTable === 'Articleship Jobs') {
        hide(companyTypeGroupDesktop);
        hide(companyTypeGroupMobile);
        hide(industryTypeGroupDesktop);
        hide(industryTypeGroupMobile);
        show(firmTypeGroupDesktop);
        show(firmTypeGroupMobile);
        hide(experienceGroupDesktop);
        hide(experienceGroupMobile);
        show(salaryGroupDesktop);
        show(salaryGroupMobile);

        document.querySelectorAll('label[for="salaryFilterDesktop"], label[for="salaryFilterMobile"]').forEach(label => {
            label.textContent = 'Stipend';
        });
    } else if (currentTable === 'Fresher Jobs') {
        show(companyTypeGroupDesktop);
        show(companyTypeGroupMobile);
        show(industryTypeGroupDesktop);
        show(industryTypeGroupMobile);
        hide(firmTypeGroupDesktop);
        hide(firmTypeGroupMobile);
        hide(experienceGroupDesktop);
        hide(experienceGroupMobile);
        show(salaryGroupDesktop);
        show(salaryGroupMobile);

        document.querySelectorAll('label[for="salaryFilterDesktop"], label[for="salaryFilterMobile"]').forEach(label => {
            label.textContent = 'Salary';
        });
    } else if (currentTable === 'Semi Qualified Jobs') {
        show(companyTypeGroupDesktop);
        show(companyTypeGroupMobile);
        show(industryTypeGroupDesktop);
        show(industryTypeGroupMobile);
        hide(firmTypeGroupDesktop);
        hide(firmTypeGroupMobile);
        show(experienceGroupDesktop);
        show(experienceGroupMobile);
        show(salaryGroupDesktop);
        show(salaryGroupMobile);

        document.querySelectorAll('label[for="salaryFilterDesktop"], label[for="salaryFilterMobile"]').forEach(label => {
            label.textContent = 'Salary';
        });
    }

    populateSalaryFilter();
    renderStructuredFilters();
}

const SAVED_JOBS_KEY = 'msc_saved_jobs';

function getSavedJobs() {
    try {
        return JSON.parse(localStorage.getItem(SAVED_JOBS_KEY) || '[]');
    } catch (e) {
        return [];
    }
}

function isJobSaved(jobId, table) {
    return getSavedJobs().some(s => String(s.id) === String(jobId) && s.table === table);
}

function toggleSaveJob(job, btnElement) {
    const saved = getSavedJobs();
    const idx = saved.findIndex(s => String(s.id) === String(job.id) && s.table === currentTable);
    if (idx >= 0) {
        saved.splice(idx, 1);
        btnElement.classList.remove('saved');
        btnElement.title = 'Save job';
        if (typeof showToast === 'function') showToast('Job removed from saved.', 'info');
    } else {
        saved.push({ id: job.id, table: currentTable, savedAt: new Date().toISOString() });
        btnElement.classList.add('saved');
        btnElement.title = 'Remove from saved';
        if (typeof showToast === 'function') showToast('Job saved! Find it under My Applications → Saved Jobs.', 'success');
    }
    localStorage.setItem(SAVED_JOBS_KEY, JSON.stringify(saved));
}

function renderJobCard(job) {
    const companyName = (job.Company || '').trim();
    const companyKey = companyName.toLowerCase();

    // Ratings initialization
    let ratingHtml = '';
    let ratingInfo = null;

    if (currentTable === 'Articleship Jobs') {
        ratingInfo = firmReviewsMap.get(companyKey);
        if (hasReviewRating(ratingInfo)) {
            // Show gold star rating badge beside company name
            ratingHtml = `
                <span class="job-card-rating-inline" style="
                    display: inline-flex;
                    align-items: center;
                    gap: 0.25rem;
                    background: #fffbeb;
                    border: 1px solid #fde047;
                    padding: 0.1rem 0.4rem;
                    border-radius: 6px;
                    font-size: 0.72rem;
                    font-weight: 700;
                    color: #ca8a04;
                    vertical-align: middle;
                ">
                    <i class="fas fa-star" style="color: #ca8a04; font-size: 0.65rem;"></i>
                    <span style="color: #1e293b;">${ratingInfo.avgOverall.toFixed(1)}</span>
                    <span style="color: #64748b; font-weight: 500; font-size: 0.68rem;">(${ratingInfo.count} review${ratingInfo.count > 1 ? 's' : ''})</span>
                </span>
            `;
        }
    }

    const exclusiveKind = getExclusiveKind(job, currentTable);
    const jobCard = document.createElement('article');
    jobCard.className = 'job-card' + ((job.is_exclusive || exclusiveKind) ? ' job-card-exclusive' : '');
    jobCard.dataset.jobId = job.id;

    const companyInitial = companyName ? companyName.charAt(0).toUpperCase() : '?';
    const isExpired = isJobExpired(job.Created_At);
    const isApplied = appliedJobIds.has(job.id);
    const isPopular = (job.application_count || 0) > 50;
    const buttonClass = isApplied ? 'applied' : '';
    const applyLink = getApplicationLink(job['Application ID']);
    const isExclusive = Boolean(job.is_exclusive);

    // Data values
    const primaryDomain = job['Primary Domain'] || job.Category || 'N/A';
    const secondaryDomain = (currentTable === 'Fresher Jobs' || currentTable === 'Semi Qualified Jobs') ? job['Secondary Domain'] : null;
    const companyType = job['Company Type'];
    const firmType = job['Firm Type'] || (job.firm_size && job.firm_size !== 'Other' ? job.firm_size : '');
    const industryType = job['Industry Type'];
    const deadlineText = formatDeadline(job);
    const compLabel = (currentTable === 'Semi Qualified Jobs' || currentTable === 'Fresher Jobs') ? 'Salary' : 'Stipend';
    const roleLabel = jobTitleHtml(job, currentTable);

    let compText = '';
    if (currentTable === 'Fresher Jobs') {
        compText = job['CTC Range'] || (job.Salary ? `₹${job.Salary}` : '');
    } else if (currentTable === 'Articleship Jobs' || currentTable === 'Industrial Training Job Portal') {
        compText = job['Stipend Range'] || (job.Salary ? `₹${job.Salary}` : '');
    } else {
        compText = job.Salary ? `₹${job.Salary}` : '';
    }
    if (!isSalaryDisclosed(compText)) {
        compText = formatPayRange(job, isAnnualPayTable());
    }

    const isRecent = job.Created_At && (Date.now() - new Date(job.Created_At).getTime()) < 3 * 24 * 60 * 60 * 1000;
    const postedClass = isExpired ? 'expired' : (isRecent ? '' : 'old');

    const infoRowItems = [];
    if (industryType) infoRowItems.push(`
            <div class="job-info-item">
                <span class="job-info-label"><i class="fas fa-chart-line"></i> Industry</span>
                <span class="job-info-value">${industryType}</span>
            </div>`);
    if (isSalaryDisclosed(compText)) infoRowItems.push(`
            <div class="job-info-item">
                <span class="job-info-label">${compLabel}</span>
                <span class="job-info-value">${compText}</span>
            </div>`);
    if (job.Location) infoRowItems.push(`
            <div class="job-info-item">
                <span class="job-info-label"><i class="fas fa-map-marker-alt"></i> Location</span>
                <span class="job-info-value">${job.Location}</span>
            </div>`);
    const infoRowHtml = infoRowItems.length ? `<div class="job-card-info-row">${infoRowItems.join('')}</div>` : '';
    const descriptionText = job.Description ? job.Description.replace(/[#*_`\[\]]/g, '').trim() : '';
    const joiningLabel = currentTable === 'Industrial Training Job Portal' ? (job.joining_label || '') : '';
    const isLocked = isExclusiveLocked(job, currentTable, isEnrolledSync(currentTable));
    const exclusiveNoteHtml = renderCardNote(job, currentTable, isEnrolledSync(currentTable));
    let applyButtonHtml = '';
    if (isLocked) {
        applyButtonHtml = `
            <button class="apply-now-card-btn primary exclusive-locked-btn" style="background: linear-gradient(135deg, #f59e0b, #d97706) !important; color: white !important; border: none !important; cursor: pointer; display: flex; align-items: center; gap: 0.25rem; font-weight: 600;">
                <svg fill="currentColor" viewBox="0 0 20 20" width="13" height="13" style="color: white; margin-right: 2px;"><path fill-rule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clip-rule="evenodd"/></svg>
                Unlock Apply
            </button>
        `;
    } else {
        applyButtonHtml = `
            <button type="button" class="apply-now-card-btn primary ${buttonClass}">
                View & Apply
                <svg fill="currentColor" viewBox="0 0 24 24" width="13" height="13"><path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z"/></svg>
            </button>
        `;
    }

    const jobPagePath = jobSeo.jobPath(job, TABLE_SLUG_MAP[currentTable] || 'industrial');

    jobCard.classList.toggle('job-card-expired', isExpired);
    jobCard.innerHTML = `
        <div class="job-card-top-row">
            <div class="job-card-logo">${companyInitial}</div>
            <div class="job-card-header">
                <h3 class="job-card-role-title">${roleLabel} <span class="job-card-role-posted ${postedClass}" style="color: var(--text-muted); font-weight: 400; margin-left: 4px;">| ${getPostedLabel(job)}</span></h3>
                <h3 class="job-card-company" style="display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap;"><span>${job.Company || "N/A"}</span>${ratingHtml}</h3>
                <p class="job-card-posted ${postedClass}">${getPostedLabel(job)}</p>
            </div>
            <button class="job-card-bookmark" title="Save job" aria-label="Bookmark job">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"/></svg>
            </button>
        </div>
        <div class="job-card-side">
            ${isSalaryDisclosed(compText) ? `<span class="job-card-side-comp">${/^\d/.test(compText.trim()) ? "₹" + compText.trim() : compText}</span>` : ''}
        </div>
        <div class="job-card-tags">
            ${isExpired ? `<span class="job-tag tag-expired"><i class="fas fa-hourglass-end"></i> Expired</span>` : ""}
            ${(isExclusive || exclusiveKind) ? `<span class="job-tag tag-exclusive"><i class="fas fa-star"></i> Exclusive</span>` : ""}
            ${isPopular ? `<span class="job-tag tag-popular"><i class="fas fa-fire"></i> Popular</span>` : ""}
            ${deadlineText && !isExpired ? `<span class="job-tag tag-deadline"><i class="far fa-calendar-alt"></i> ${deadlineText}</span>` : ""}
            <span class="job-tag job-tag-location">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="11" height="11"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M17.657 16.657L13.414 20.9a2 2 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0zM15 11a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
                ${job.Location || "N/A"}
            </span>
            ${job.Experience ? `<span class="job-tag job-tag-exp"><i class="far fa-clock"></i> ${job.Experience}</span>` : ""}
            <span class="job-tag tag-primary"><i class="fas fa-briefcase"></i> ${primaryDomain}</span>
            ${joiningLabel ? `<span class="job-tag tag-joining"><i class="far fa-calendar-check"></i> ${joiningLabel}</span>` : ""}
            ${companyType ? `<span class="job-tag"><i class="fas fa-building"></i> ${companyType}</span>` : ""}
            ${firmType ? `<span class="job-tag"><i class="fas fa-file-alt"></i> ${firmType}</span>` : ""}
            ${job.transfer_accepted === true ? `<span class="job-tag"><i class="fas fa-exchange-alt"></i> Transfer cases welcome</span>` : ""}
            ${industryType ? `<span class="job-tag job-tag-industry"><i class="fas fa-chart-line"></i> ${industryType}</span>` : ""}
            ${secondaryDomain ? `<span class="job-tag tag-secondary">${secondaryDomain}</span>` : ""}
        </div>
        ${infoRowHtml}
        ${descriptionText ? `<p class="job-card-description">${descriptionText.slice(0, 120)}${descriptionText.length > 120 ? "…" : ""}</p>` : ""}
        <div class="job-card-actions">
            ${applyButtonHtml}
            <a href="${jobPagePath}" class="view-details-card-btn secondary" onclick="event.preventDefault();">View Details ›</a>
        </div>
        ${exclusiveNoteHtml}`;

    const applyBtn = jobCard.querySelector('.apply-now-card-btn.primary');
    if (applyBtn) {
        applyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (isLocked) {
                e.preventDefault();
                showExclusiveLockedModal(job);
                return;
            }
            e.preventDefault();
            showModal(job);
        });
    }

    const bookmarkBtn = jobCard.querySelector('.job-card-bookmark');
    if (bookmarkBtn) {
        if (isJobSaved(job.id, currentTable)) {
            bookmarkBtn.classList.add('saved');
            bookmarkBtn.title = 'Remove from saved';
        }
        bookmarkBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleSaveJob(job, bookmarkBtn);
        });
    }

    jobCard.addEventListener('click', (e) => {
        if (!e.target.closest('.apply-now-card-btn.primary') && !e.target.closest('.job-card-bookmark') && !e.target.closest('a.msc-excl-note')) {
            showModal(job);
        }
    });

    return jobCard;
}

// Full job description with contact details masked, for users who haven't revealed the application yet.
// The whole text is shown (no length cut); only emails, links and phone numbers are hidden.
function getMaskedDescription(desc) {
    if (!desc) return 'No description available.';
    return String(desc).trim()
        .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi, '[email protected]')
        .replace(/https?:\/\/[^\s\)]+/gi, '[link protected]')
        .replace(/(?:\+?91[\s-]?)?[6-9]\d{9}/g, '[phone protected]');
}

// Simple markdown renderer for job descriptions
function renderMarkdown(text) {
    if (!text) return 'No description available.';

    let html = text
        // Headers
        .replace(/^### (.*$)/gim, '<h3>$1</h3>')
        .replace(/^## (.*$)/gim, '<h2>$1</h2>')
        .replace(/^# (.*$)/gim, '<h1>$1</h1>')
        // Bold
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/__(.+?)__/g, '<strong>$1</strong>')
        // Italic
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/_(.+?)_/g, '<em>$1</em>')
        // Links
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>')
        // Line breaks
        .replace(/\n\n/g, '</p><p>')
        .replace(/\n/g, '<br>');

    // Wrap in paragraph
    html = '<p>' + html + '</p>';

    // Fix multiple paragraph tags
    html = html.replace(/<p><\/p>/g, '');

    return html;
}

// Generate application links with copy buttons (handles comma-separated values)
function generateApplicationLinks(applicationId) {
    if (!applicationId) {
        return '<p class="modal-description">No Application ID Available</p>';
    }

    // Split by comma and trim whitespace
    const links = applicationId.split(',').map(link => link.trim()).filter(link => link);

    if (links.length === 0) {
        return '<p class="modal-description">No Application ID Available</p>';
    }

    // Generate HTML for each link with copy button
    return links.map((link, index) => `
        <div style="display: flex; align-items: center; gap: 0.75rem; background: #f8fafc; padding: 0.4rem; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: ${index < links.length - 1 ? '0.75rem' : '0'};">
            <p class="modal-description" style="flex: 1; margin: 0; word-break: break-all; font-size: 0.95rem;">${link}</p>
            <button class="modal-copy-btn" data-copy-text="${link.replace(/"/g, '&quot;')}" style="background: #2563eb; color: white; border: none; border-radius: 6px; padding: 0.6rem 0.8rem; cursor: pointer; transition: all 0.2s; flex-shrink: 0; min-width: 40px; height: 40px; display: flex; align-items: center; justify-content: center;" title="Copy to clipboard">
                <i class="fas fa-copy" style="font-size: 1rem;"></i>
            </button>
        </div>
    `).join('');
}

// Share job using Web Share API or fallback to copy link
function shareJob(job, btnElement) {
    // Readable job page URL ("…/jobs/industrial/dbs-hiring-ca-industrial-trainee-finance-pune-10651");
    // jobs posted in the last few hours, whose page isn't built yet, keep the job.html link.
    const jobUrl = jobSeo.shareUrl(job, TABLE_SLUG_MAP[currentTable] || 'industrial');

    const shareText = `Check out this job at *${job.Company}* for *${job.Location}*
URL - ${jobUrl}

Do turn on notifications to stay updated with all such opportunites and ensure joining the whatsapp group below
mystudentclub.com/links`;

    // No separate url: the link is already in the text, and WhatsApp & co. would add it again at the end.
    const shareData = {
        title: `Job at ${job.Company}`,
        text: shareText
    };

    // Simple mobile detection
    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);

    if (isMobile && navigator.share) {
        // Native share dialog (works well on mobile)
        navigator.share(shareData).catch(err => console.log('Share cancelled'));
    } else {
        // Desktop: Copy to clipboard (avoids "lame" native dialog)
        navigator.clipboard.writeText(shareText).then(() => {
            if (btnElement) {
                const originalHtml = btnElement.innerHTML;
                const originalStyles = btnElement.style.cssText;

                // Visual feedback
                btnElement.innerHTML = '<i class="fas fa-check"></i> Copied!';
                btnElement.style.background = '#22c55e';
                btnElement.style.color = '#ffffff';

                setTimeout(() => {
                    btnElement.innerHTML = originalHtml;
                    btnElement.style.cssText = originalStyles;
                }, 2000);
            } else {
                alert('Job details copied to clipboard!');
            }
        }).catch(err => {
            alert('Failed to copy details.');
        });
    }
}

// Check if job has custom connect link
function checkConnectLink(job) {
    if (job.connect_link && job.connect_link.trim() !== '') return job.connect_link;
    if (job['connect_link'] && job['connect_link'].trim() !== '') return job['connect_link'];
    return null;
}

// Easy Apply vacancies (posted on hire.msc or by MSC's own team account) send the student's profile and CV
// to the hirer dashboard. Every other vacancy, exclusive or not, is applied to on the company's own link or
// email: the click handler opens that itself, and this only notes the job as applied, with no dashboard message.
async function recordApplication(job, btnElement) {
    if (job.__exclusiveDemo) {
        // Preview demo only (?exclusive-demo on localhost / pages.dev): no database write.
        btnElement.classList.add('applied');
        btnElement.innerHTML = '<i class="fas fa-check"></i> Applied';
        if (getExclusiveKind(job, currentTable) === 'partial') showExclusiveAppliedPopup(job);
        return true;
    }
    if (!currentSession) {
        window.location.href = `/login.html?redirect=${encodeURIComponent(window.location.href)}`;
        return false;
    }

    if (!isRecruiterPostedJob(job)) {
        await markJobAsApplied(job);
        return true;
    }

    await confirmCvOnFile();
    if (!isProfileComplete()) {
        showRecruiterProfileWarningPopup(job, calculateProfileCompletion());
        return false;
    }
    const applicationKey = `${currentTable}:${job.id}`;
    if (pendingRecruiterApplications.has(applicationKey) || completedRecruiterApplications.has(applicationKey) || appliedJobIds.has(job.id)) {
        if (pendingRecruiterApplications.has(applicationKey)) return false;
        // Already applied: if the recruiter's mandatory assessment is still pending (applied from an app build without
        // the gate, or hire was unreachable), open it now instead of a dead "Already applied".
        pendingRecruiterApplications.add(applicationKey);
        try {
            const late = await pendingAssessmentAfterApply({ table: currentTable, job, supabaseClient, session: currentSession });
            const ok = late === 'submitted';
            showToast(ok ? 'Assessment submitted. The recruiter now sees your score with your application.' : late === 'left' ? 'Your assessment is not submitted yet. Tap Easy Apply again to finish it.' : 'Already applied to this vacancy.', ok ? 'success' : 'info');
        } finally {
            pendingRecruiterApplications.delete(applicationKey);
        }
        return false;
    }

    const originalText = btnElement.innerHTML;
    pendingRecruiterApplications.add(applicationKey);
    btnElement.style.pointerEvents = 'none';
    if ('disabled' in btnElement) btnElement.disabled = true;
    btnElement.innerHTML = '<div class="loader-spinner" style="width: 20px; height: 20px; border-width: 2px;"></div>';
    const restoreButton = () => {
        btnElement.style.pointerEvents = '';
        if ('disabled' in btnElement) btnElement.disabled = false;
        btnElement.innerHTML = originalText;
    };

    try {
        // The recruiter's mandatory assessment, when the vacancy has one: taken before the application is saved.
        if (!(await assessmentGate({ table: currentTable, job, supabaseClient, session: currentSession }))) {
            restoreButton();
            if (!stoppedByCriteria()) showToast('Your application is not sent yet. Complete the assessment to apply.', 'info');
            return false;
        }

        let dbJobId = job.id;
        let dbJobTable = currentTable;
        if (typeof job.id === 'string' && job.id.includes('-')) {
            dbJobId = Date.now() + Math.floor(Math.random() * 1000);
            dbJobTable = `${currentTable}|${job.id}`;
        }

        const { error } = await supabaseClient
            .from('job_applications')
            .insert({
                user_id: currentSession.user.id,
                job_id: dbJobId,
                job_table: dbJobTable,
                applied_at: new Date().toISOString()
            });
        // 23505 = already applied (unique key): the application is in the dashboard either way.
        if (error && error.code !== '23505') throw error;

        completedRecruiterApplications.add(applicationKey);
        appliedJobIds.add(job.id);
        // Keep the completed state visible while allowing the guarded click
        // handler to explain why another application will not be submitted.
        restoreButton();
        btnElement.classList.add('applied');
        btnElement.innerHTML = '<i class="fas fa-check"></i> Applied';
        if (getExclusiveKind(job, currentTable) === 'partial' && !isEnrolledSync(currentTable)) {
            showExclusiveAppliedPopup(job);
        } else {
            showToast('Application submitted to the hirer dashboard.', 'success');
        }
        return true;
    } catch (e) {
        console.error('Application exception:', e);
        restoreButton();
        showToast('Your application could not be sent. Please try again.', 'error');
        return false;
    } finally {
        pendingRecruiterApplications.delete(applicationKey);
    }
}

function showExclusiveLockedModal(job) {
    if (currentTable === ARTICLESHIP_TABLE) {
        ensureExclusiveStyles();
        dom.modalBody.innerHTML = renderLockScreen(job, { signedIn: Boolean(currentSession) });
        dom.modalOverlay.style.display = 'flex';
        document.body.style.overflow = 'hidden';
        return;
    }
    const companyName = (job.Company || '').trim();
    const companyInitial = companyName ? companyName.charAt(0).toUpperCase() : '?';

    dom.modalBody.innerHTML = `
        <div class="modal-header">
            <div class="modal-logo">${companyInitial}</div>
            <div class="modal-title-group">
                <h2>${job.Company || 'Company'}</h2>
                ${plainJobTitle(job) ? `<p class="modal-job-title">${jobTitleHtml(job, currentTable)}</p>` : ''}
                <p>${job.Location || ''}</p>
            </div>
        </div>
        <div style="
            text-align: center;
            padding: 2.5rem 1.5rem 2rem;
            background: linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%);
            border-radius: 16px;
            border: 1.5px solid #fbbf24;
            margin: 1.25rem 0;
        ">
            <div style="
                width: 64px; height: 64px;
                background: linear-gradient(135deg, #f59e0b, #d97706);
                border-radius: 50%;
                display: flex; align-items: center; justify-content: center;
                margin: 0 auto 1rem;
                box-shadow: 0 8px 20px rgba(245,158,11,0.35);
            ">
                <i class="fas fa-lock" style="color: white; font-size: 1.5rem;"></i>
            </div>
            <div style="
                display: inline-flex; align-items: center; gap: 0.4rem;
                background: linear-gradient(135deg, #f59e0b, #d97706);
                color: white; font-size: 0.7rem; font-weight: 700;
                padding: 3px 10px; border-radius: 999px; letter-spacing: 0.06em;
                margin-bottom: 1rem;
            ">
                <i class="fas fa-star" style="font-size: 0.65rem;"></i> EXCLUSIVE VACANCY
            </div>
            <h3 style="font-size: 1.15rem; font-weight: 700; color: #92400e; margin-bottom: 0.6rem;">
                MSC Program Members Only
            </h3>
            <p style="color: #78350f; font-size: 0.9rem; line-height: 1.6; margin-bottom: 1.5rem; max-width: 320px; margin-left: auto; margin-right: auto;">
                This vacancy is exclusively available to students enrolled in the <strong>MSC CA Industrial Training Program</strong>. Enroll to unlock full details and apply directly.
            </p>
            <a href="/ca-industrial-training-program" target="_blank" style="
                display: inline-flex; align-items: center; gap: 0.5rem;
                background: linear-gradient(135deg, #f59e0b, #d97706);
                color: white; font-weight: 600; font-size: 0.92rem;
                padding: 0.75rem 1.75rem; border-radius: 10px;
                text-decoration: none;
                box-shadow: 0 4px 14px rgba(245,158,11,0.4);
                transition: transform 0.2s, box-shadow 0.2s;
            " onmouseover="this.style.transform='translateY(-2px)';this.style.boxShadow='0 6px 20px rgba(245,158,11,0.5)'" onmouseout="this.style.transform='';this.style.boxShadow='0 4px 14px rgba(245,158,11,0.4)'">
                <i class="fas fa-graduation-cap"></i>
                Enroll in MSC Program
            </a>
            ${!currentSession ? `
            <p style="margin-top: 1rem; font-size: 0.82rem; color: #92400e;">
                Already enrolled? <a href="/login.html" style="color: #d97706; font-weight: 600; text-decoration: underline;">Sign in</a> to access.
            </p>` : ''}
        </div>
        <div class="modal-footer" style="text-align: center; padding: 1rem; border-top: 1px solid #e5e7eb; margin-top: 1rem;">
            <p style="color: #6b7280; font-size: 0.85rem;">
                <i class="fas fa-shield-alt" style="color: #f59e0b; margin-right: 4px;"></i>
                Exclusive vacancies are MSCIT program enrolled students only.
            </p>
        </div>`;

    dom.modalOverlay.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function showModal(job) {
    const recruiterPosted = isRecruiterPostedJob(job);
    const isExclusive = Boolean(job.is_exclusive);

    // --- Exclusive vacancy gate ---
    // Articleship: only MSC-posted exclusives lock; outside recruiters' vacancies stay open (exclusive-vacancy.js).
    if (isExclusiveLocked(job, currentTable, isEnrolledSync(currentTable))) {
        showExclusiveLockedModal(job);
        return;
    }
    const exclusiveModalNoteHtml = renderModalNote(job, currentTable, isEnrolledSync(currentTable));
    if (exclusiveModalNoteHtml) ensureExclusiveStyles();

    const companyName = (job.Company || '').trim();
    const companyInitial = companyName ? companyName.charAt(0).toUpperCase() : '?';
    const isExpired = isJobExpired(job.Created_At);
    const postedDate = isExpired ? 'Expired' : (job.Created_At ? getDaysAgo(job.Created_At) : 'N/A');
    const applyCount = job.application_count || 0;
    const cachedUnlocked = currentSession ? getCachedApplicationDetails(job) : null;
    const isApplicationUnlocked = recruiterPosted || job.__browserGuardUnlocked === true || Boolean(cachedUnlocked) || Boolean(job['Application ID']);
    const needsApplicationLoad = Boolean(currentSession) && !isApplicationUnlocked;
    const applicationJobKey = applicationDetailsKey(job);
    // True while the popup still shows this job (not closed, not switched to another job).
    const isShowingThisJob = () => dom.modalOverlay.style.display === 'flex'
        && document.getElementById('modalAppLinksContainer')?.dataset.jobKey === applicationJobKey;
    const effectiveApplicationId = recruiterPosted ? null : (cachedUnlocked?.applicationId || job['Application ID']);
    const effectiveDescription = cachedUnlocked?.description || job.Description || '';
    const applyLink = getApplicationLink(effectiveApplicationId, job.Company);
    const isMailto = !recruiterPosted && applyLink.startsWith('mailto:');
    const isApplied = appliedJobIds.has(job.id);
    const buttonClass = isApplied ? 'applied' : '';

    // Connect to Peers Logic
    let connectLink = checkConnectLink(job);
    if (!connectLink) {
        const suffixPattern = /\b(pvt|private|ltd|limited|llp|llc|co|company|inc|incorporated|corp|corporation|org|organization|foundation|group|holdings|enterprises|solutions|services|consulting|consultancy|associates|partners|international|india|technologies?|tech)\b\.?/gi;
        let cleanedCompany = companyName.replace(suffixPattern, '').replace(/[.,&\-]+/g, ' ').replace(/\s+/g, ' ').trim();
        const companyWords = cleanedCompany.split(/\s+/).filter(w => w.length > 1).slice(0, 3).join(' ') || companyName.split(/\s+/).slice(0, 2).join(' ');
        const encodedCompany = encodeURIComponent(`"${companyWords}"`);
        if (currentTable === 'Articleship Jobs') {
            connectLink = `https://www.linkedin.com/search/results/people/?keywords=${encodedCompany}%20AND%20%22CA%20Finalist%22&origin=FACETED_SEARCH&schoolFilter=%5B%221968486%22%2C%22272365%22%5D&sid=Chv`;
        } else if (currentTable === 'Fresher Jobs' || currentTable === 'Semi Qualified Jobs') {
            connectLink = `https://www.linkedin.com/search/results/people/?keywords=${encodedCompany}%20AND%20(%22CA%22%20OR%20%22Chartered%20Accountant%22)&origin=GLOBAL_SEARCH_HEADER&schoolFilter=%5B%221968486%22%2C%22272365%22%5D&sid=%3Avx`;
        } else {
            connectLink = `https://www.linkedin.com/search/results/people/?keywords=${encodedCompany}%20AND%20(%22CA%20Finalist%22%20OR%20%22Industrial%20Trainee%22%20OR%20%22Industrial%20Training%22)&origin=FACETED_SEARCH&schoolFilter=%5B%221968486%22%2C%22272365%22%5D&sid=~vG`;
        }
    }

    // Reviews logic for detailed modal
    let modalRatingHtml = '';
    let modalReviewButtonHtml = '';
    if (currentTable === 'Articleship Jobs') {
        const compKey = companyName.toLowerCase();
        const ratingInfo = firmReviewsMap.get(compKey);
        if (ratingInfo && ratingInfo.count > 0) {
            if (hasReviewRating(ratingInfo)) {
                modalRatingHtml = `
                    <div class="job-card-rating-inline" style="display: inline-flex; align-items: center; gap: 0.35rem; margin-top: 0.25rem;">
                        <span class="rating-value" style="font-weight: 700; color: #1e293b; font-size: 0.8rem; background: #fef08a; padding: 1px 6px; border-radius: 6px; display: inline-flex; align-items: center; gap: 2px;">
                            <i class="fas fa-star" style="color: #ca8a04; font-size: 0.7rem;"></i>
                            ${ratingInfo.avgOverall.toFixed(1)}
                        </span>
                        <span class="rating-count" style="font-size: 0.78rem; color: #64748b;">(${ratingInfo.count} review${ratingInfo.count > 1 ? 's' : ''})</span>
                    </div>
                `;
            }
            modalRatingHtml += buildReviewFactsHtml(ratingInfo);
            modalReviewButtonHtml = `
                <a href="/articleship-firm-review.html?firm=${encodeURIComponent(ratingInfo.firmName || companyName)}" target="_blank" class="btn btn-secondary btn-modal-secondary" style="border-color: #2563eb; color: #2563eb; display: inline-flex; align-items: center; gap: 0.3rem;">
                    <i class="fas fa-comments"></i>
                    Read Reviews
                </a>
            `;
        } else {
            modalReviewButtonHtml = `
                <a href="/submit-review.html?firm=${encodeURIComponent(companyName)}&location=${encodeURIComponent(job.Location || '')}" target="_blank" class="btn btn-secondary btn-modal-secondary" style="border-color: #cbd5e1; color: #475569; display: inline-flex; align-items: center; gap: 0.3rem;">
                    <i class="fas fa-pen-to-square"></i>
                    Submit Review
                </a>
            `;
        }
    }

    // Build the bottom action link row with View Original Post if available
    let secondaryActionsHtml = '';
    const connectButtonHtml = `
        <a href="${connectLink}" id="modalConnectPeersBtn" target="_blank" class="btn btn-secondary btn-modal-secondary">
            <i class="fab fa-linkedin"></i>
            Connect to Peers
        </a>`;
    const shareButtonHtml = `
        <button id="modalShareBtnInline" class="btn btn-secondary btn-modal-secondary">
            <i class="fas fa-share-alt"></i>
            Share this job
        </button>`;

    if (job.posts_link) {
        const originalPostHtml = `
            <a href="${job.posts_link}" id="modalOriginalPostBtn" target="_blank" class="btn btn-secondary btn-modal-secondary" style="border-color: #0a66c2; color: #0a66c2;">
                <i class="fab fa-linkedin"></i>
                Original Post
            </a>`;
        secondaryActionsHtml = `
            <div class="modal-secondary-actions">
                ${connectButtonHtml}
                ${originalPostHtml}
                ${modalReviewButtonHtml}
                ${shareButtonHtml}
            </div>`;
    } else {
        secondaryActionsHtml = `
            <div class="modal-secondary-actions">
                ${connectButtonHtml}
                ${modalReviewButtonHtml}
                ${shareButtonHtml}
            </div>`;
    }

    let primaryActionsHtml = '';
    if (!isApplicationUnlocked) {
        primaryActionsHtml = `
            <div class="modal-primary-actions">
                <button id="modalApplyNowLockedBtn" class="btn btn-primary btn-modal-primary ${buttonClass}">
                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
                    <span>Apply Now</span>
                </button>
            </div>`;
    } else if (isMailto) {
        const simpleApplyText = 'Simple Apply';
        const aiApplyText = 'AI Powered Apply';
        primaryActionsHtml = `
            <div class="modal-primary-actions">
                <button id="modalSimpleApplyBtn" class="btn btn-secondary btn-modal-primary ${buttonClass}">
                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
                    <span>${simpleApplyText}</span>
                </button>
                <button id="modalAiApplyBtn" class="btn btn-primary btn-modal-primary ${buttonClass}">
                    <svg fill="currentColor" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>
                    <span class="btn-text">${aiApplyText}</span>
                    <i class="fas fa-spinner fa-spin"></i>
                </button>
            </div>`;
    } else {
        const applyText = 'Apply Now';
        primaryActionsHtml = `
            <div class="modal-primary-actions">
                <a href="${applyLink}" id="modalExternalApplyBtn" class="btn btn-primary btn-modal-primary ${buttonClass}" target="_blank">
                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
                    ${applyText}
                </a>
            </div>`;
    }

    // Compensation display range parsing for modal
    const compRange = currentTable === 'Fresher Jobs' ? job['CTC Range'] : (currentTable === 'Articleship Jobs' || currentTable === 'Industrial Training Job Portal') ? job['Stipend Range'] : null;
    const compLabel = (currentTable === 'Semi Qualified Jobs' || currentTable === 'Fresher Jobs') ? 'Salary' : 'Stipend';
    const compDisplay = compRange || (job.Salary ? `₹${job.Salary}` : null) || formatPayRange(job, isAnnualPayTable()) || null;

    const primaryDomain = job['Primary Domain'] || job.Category || 'N/A';

    // Detailed categorization tag pills
    let tagsSectionsHtml = '';
    const renderPillSection = (title, tags, bgColor, textColor, borderColor) => {
        if (!Array.isArray(tags) || tags.length === 0) return '';
        return `
            <div class="modal-section" style="margin-top: 1rem;">
                <h3 style="font-size: 1rem; font-weight: 600; color: #374151; margin-bottom: 0.5rem;">${title}</h3>
                <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                    ${tags.map(t => `<span class="modal-pill" style="font-size: 0.85rem; padding: 0.3rem 0.75rem; background-color: ${bgColor}; color: ${textColor}; border: 1px solid ${borderColor}; border-radius: 9999px; font-weight: 500;">${t}</span>`).join('')}
                </div>
            </div>`;
    };

    if (currentTable === "Fresher Jobs" || currentTable === "Semi Qualified Jobs") {
        tagsSectionsHtml += renderPillSection("Key Skills & Tags", job.Tags, "#f1f5f9", "#334155", "#e2e8f0");
    } else if (currentTable === "Industrial Training Job Portal") {
        tagsSectionsHtml += renderPillSection("Functional Competencies", job["Functional Tags"], "#eff6ff", "#1e40af", "#bfdbfe");
        tagsSectionsHtml += renderPillSection("Tech Stack & Tools", job["Technology Tags"], "#f5f3ff", "#5b21b6", "#ddd6fe");
    } else if (currentTable === "Articleship Jobs") {
        tagsSectionsHtml += renderPillSection("Areas of Exposure", (job["Exposure Tags"] && job["Exposure Tags"].length) ? job["Exposure Tags"] : job.exposure_areas, "#ecfdf5", "#065f46", "#a7f3d0");
        tagsSectionsHtml += renderPillSection("Client Sector Exposure", (job["Client Exposure Tags"] && job["Client Exposure Tags"].length) ? job["Client Exposure Tags"] : job.client_types, "#fff7ed", "#9a3412", "#ffedd5");
    }

    const rawDesc = effectiveDescription
        ? (isApplicationUnlocked ? effectiveDescription : getMaskedDescription(effectiveDescription))
        : '';
    const descContentHtml = `
        <div class="modal-description-wrapper" id="modalDescriptionWrapper">
            <div class="modal-description" id="modalDescriptionContent">${rawDesc ? renderMarkdown(rawDesc) : '<p style="color: #64748b; font-style: italic;"><i class="fas fa-spinner fa-spin" style="margin-right: 6px;"></i>Loading full description...</p>'}</div>
        </div>
    `;

    // Fetch full description on demand if not present
    if (!effectiveDescription && !job.__fetchingDesc) {
        job.__fetchingDesc = true;
        supabaseClient.from(currentTable).select('Description').eq('id', job.id).maybeSingle()
            .then(({ data, error }) => {
                job.__fetchingDesc = false;
                if (!error && data && data.Description) {
                    job.Description = data.Description;
                    const descEl = document.getElementById('modalDescriptionContent');
                    if (descEl && isShowingThisJob()) {
                        // The application link may have loaded (and the popup re-rendered) while this ran.
                        const loaded = currentSession ? getCachedApplicationDetails(job) : null;
                        const updatedEffective = loaded?.description || job.Description;
                        const finalRaw = (isApplicationUnlocked || loaded) ? updatedEffective : getMaskedDescription(updatedEffective);
                        descEl.innerHTML = renderMarkdown(finalRaw);
                    }
                }
            })
            .catch(() => {
                job.__fetchingDesc = false;
            });
    }

    const applicationContentHtml = recruiterPosted
        ? '<p class="modal-description">Easy Apply is enabled. Click Apply Now to send your profile and CV to the hirer dashboard.</p>'
        : isApplicationUnlocked
        ? generateApplicationLinks(effectiveApplicationId)
        : !currentSession
            ? `
                <div class="apply-prompt-box">
                    <i class="fas fa-lock"></i>
                    <p>Login to view Application Details and Apply</p>
                    <a href="/login.html" class="btn btn-primary">Login / Sign Up Free</a>
                </div>`
            : `
                <div class="apply-prompt-box" id="applyPromptBox">
                    <p class="modal-description" style="margin: 0; color: #64748b;">
                        <i class="fas fa-spinner fa-spin" style="margin-right: 6px;"></i>Loading application link...
                    </p>
                </div>`;

    dom.modalBody.innerHTML = `
        <div class="modal-header">
            <div class="modal-logo">${companyInitial}</div>
            <div class="modal-title-group">
                <h2>${job.Company}</h2>
                ${plainJobTitle(job) ? `<p class="modal-job-title">${jobTitleHtml(job, currentTable)}</p>` : ''}
                ${modalRatingHtml}
                <p>${job.Location}</p>
            </div>
        </div>
        <div class="modal-meta-tags" style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 1rem;">
            ${isExpired ? '<span class="job-tag tag-expired"><i class="fas fa-hourglass-end"></i> Expired</span>' : ''}
            ${isSalaryDisclosed(compDisplay) ? `<span class="job-tag">${compLabel}: ${compDisplay}</span>` : ''}
            <span class="job-tag">${job.reposted_at && !isExpired ? 'Reposted' : 'Posted'}: ${postedDate}</span>
            <span class="job-tag" style="background-color: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; font-weight: 600;">Category: ${primaryDomain}</span>
            ${currentTable === 'Industrial Training Job Portal' && job.joining_label ? `<span class="job-tag tag-joining"><i class="far fa-calendar-check" style="margin-right: 4px;"></i>${job.joining_label}</span>` : ''}
            ${job['Secondary Domain'] ? `<span class="job-tag" style="background-color: #e0f2fe; color: #0369a1; border-color: #bae6fd;">Secondary: ${job['Secondary Domain']}</span>` : ''}
            ${job['Company Type'] ? `<span class="job-tag"><i class="fas fa-building" style="margin-right: 4px;"></i>${job['Company Type']}</span>` : ''}
            ${(job['Firm Type'] || (job.firm_size && job.firm_size !== 'Other' ? job.firm_size : '')) ? `<span class="job-tag"><i class="fas fa-briefcase" style="margin-right: 4px;"></i>${job['Firm Type'] || job.firm_size}</span>` : ''}
            ${job.transfer_accepted === true ? `<span class="job-tag"><i class="fas fa-exchange-alt" style="margin-right: 4px;"></i>Transfer cases welcome</span>` : ''}
            ${formatDeadline(job) ? `<span class="job-tag tag-deadline"><i class="far fa-calendar-alt" style="margin-right: 4px;"></i>${formatDeadline(job)}</span>` : ''}
            ${job['Industry Type'] ? `<span class="job-tag"><i class="fas fa-industry" style="margin-right: 4px;"></i>${job['Industry Type']}</span>` : ''}
        </div>
        <div id="modalPrimaryActionsContainer">
            ${primaryActionsHtml}
            ${exclusiveModalNoteHtml}
        </div>
        ${secondaryActionsHtml}
        ${tagsSectionsHtml}
        <div class="modal-section">
            <h3><svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" /></svg>Apply here!</h3>
            <div id="modalAppLinksContainer" data-job-key="${applicationJobKey.replace(/"/g, '&quot;')}">
                ${applicationContentHtml}
            </div>
        </div>
        <div class="modal-section">
            <h3><svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>Job Description</h3>
            ${descContentHtml}
        </div>
        <div class="modal-footer" style="text-align: center; padding: 1rem; border-top: 1px solid #e5e7eb; margin-top: 5rem;">
            <p style="color: #6b7280; font-size: 0.9rem;">
                Found an issue with job posting? 
                <a href="/contact.html" style="color: #2563eb; text-decoration: none; font-weight: 500;">Report it</a>
            </p>
        </div>`;

    dom.modalOverlay.style.display = 'flex';
    document.body.style.overflow = 'hidden';

    const withApplicationDetails = (details) => ({
        ...job,
        'Application ID': details.applicationId,
        Description: details.description || job.Description,
        __browserGuardUnlocked: true
    });

    // Re-render this job with its application link, keeping the reader's scroll position.
    const showModalWithApplicationDetails = (details) => {
        const scrollers = [dom.modalBody, dom.modalBody?.parentElement].filter(Boolean);
        const scrollTops = scrollers.map((el) => el.scrollTop);
        showModal(withApplicationDetails(details));
        scrollers.forEach((el, i) => { el.scrollTop = scrollTops[i]; });
    };

    // Apply Now pressed while the link is still loading: wait for it, record, then open it.
    const handleUnlockAndApply = async (btnElement) => {
        if (!currentSession) {
            window.location.href = '/login.html';
            return;
        }

        const originalHtml = btnElement.innerHTML;
        btnElement.disabled = true;
        // User requested: "just add a loading sign instead of writing verifying btw"
        btnElement.innerHTML = '<i class="fas fa-spinner fa-spin" style="font-size: 1.1rem;"></i>';

        try {
            const details = await loadApplicationDetails(job);
            const unlockedJob = withApplicationDetails(details);
            // Re-render only if the student is still on this job (they may have closed it or opened another).
            if (isShowingThisJob()) showModalWithApplicationDetails(details);
            const shownApplyBtn = isShowingThisJob() ? document.getElementById('modalExternalApplyBtn') : null;

            // Application ID turned out to be MSC's own Easy Apply address: send it to the hirer dashboard,
            // never open a mail to that address.
            if (isRecruiterPostedJob(unlockedJob)) {
                await recordApplication(unlockedJob, shownApplyBtn || btnElement);
                return;
            }

            // The company's own link or email opens first, while the browser still counts this as the
            // student's click (a tab opened after more waiting can be blocked), then the application is noted.
            // A mail is a navigation, which can cancel a save still in flight, so it waits for the save;
            // a mail needs no click to open, unlike a new tab.
            const targetApplyLink = getApplicationLink(details.applicationId, job.Company);
            if (targetApplyLink.startsWith('mailto:')) {
                await recordApplication(unlockedJob, shownApplyBtn || btnElement);
                window.location.href = targetApplyLink;
                return;
            }
            if (targetApplyLink && targetApplyLink !== '#') openApplyLinks(details.applicationId, targetApplyLink, shownApplyBtn);
            recordApplication(unlockedJob, shownApplyBtn || btnElement);
        } catch (error) {
            console.error('Application link load failed:', error);
            if (error?.status === 401) {
                window.location.href = '/login.html';
                return;
            }
            showToast(friendlyApplicationLoadError(error), 'error');
            btnElement.disabled = false;
            btnElement.innerHTML = originalHtml;
        }
    };

    const modalApplyNowLockedBtn = document.getElementById('modalApplyNowLockedBtn');
    if (modalApplyNowLockedBtn) {
        modalApplyNowLockedBtn.addEventListener('click', () => {
            withPhone(() => handleUnlockAndApply(modalApplyNowLockedBtn));
        });
    }

    // Signed in: load the application link straight away (no "View Application Details" tap).
    if (needsApplicationLoad) {
        loadApplicationDetails(job)
            .then((details) => {
                if (isShowingThisJob() && document.getElementById('applyPromptBox')) showModalWithApplicationDetails(details);
            })
            .catch((error) => {
                console.error('Application link load failed:', error);
                const box = document.getElementById('applyPromptBox');
                if (!isShowingThisJob() || !box) return;
                if (error?.status === 401) {
                    // Expired session: retrying can't work, signing in again does.
                    box.innerHTML = `
                        <p class="modal-description" style="margin: 0 0 0.75rem; color: #b91c1c;">Your session has expired. Please sign in again to see the application link.</p>
                        <a href="/login.html" class="btn btn-primary">Sign in again</a>`;
                    return;
                }
                box.innerHTML = `
                    <p class="modal-description" style="margin: 0 0 0.75rem; color: #b91c1c;"></p>
                    <button type="button" class="btn btn-secondary" id="btnRetryAppLink">
                        <i class="fas fa-redo" style="margin-right: 6px;"></i>Try again
                    </button>`;
                box.querySelector('p').textContent = friendlyApplicationLoadError(error);
                document.getElementById('btnRetryAppLink')?.addEventListener('click', () => showModal(job));
            });
    }

    // Copy button event listener binding helper
    const attachCopyListeners = () => {
        const copyBtns = document.querySelectorAll('.modal-copy-btn');
        copyBtns.forEach((copyBtn) => {
            copyBtn.addEventListener('click', () => {
                const text = copyBtn.getAttribute('data-copy-text');
                const icon = copyBtn.querySelector('i');
                const originalClass = icon.className;

                navigator.clipboard.writeText(text).then(() => {
                    icon.className = 'fas fa-check';
                    copyBtn.style.background = '#22c55e';
                    setTimeout(() => {
                        icon.className = originalClass;
                        copyBtn.style.background = '#2563eb';
                    }, 2000);
                }).catch(err => {
                    console.error('Copy failed:', err);
                    alert('Failed to copy. Please copy manually.');
                });
            });
        });
    };

    attachCopyListeners();

    if (isMailto) {
        const modalSimpleApplyBtn = document.getElementById('modalSimpleApplyBtn');
        const modalAiApplyBtn = document.getElementById('modalAiApplyBtn');

        if (modalSimpleApplyBtn) {
            modalSimpleApplyBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                if (recruiterPosted) {
                    await recordApplication(job, e.currentTarget);
                } else {
                    const button = e.currentTarget;
                    withPhone(() => {
                        // Open the mail first, inside the click, then note the application.
                        window.open(applyLink, '_blank');
                        if (currentSession) recordApplication(job, button);
                    });
                }
            });
        }
        if (modalAiApplyBtn) {
            modalAiApplyBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                if (!currentSession) {
                    window.location.href = '/login.html';
                    return;
                }
                if (isEnrolledSync(currentTable)) {
                    await handleAiApplyClick(job, e.currentTarget, currentTable, applyLink);
                } else {
                    showEnrollmentRequiredPopup();
                }
            });
        }
    } else {
        const modalExternalApplyBtn = document.getElementById('modalExternalApplyBtn');
        if (modalExternalApplyBtn) {
            modalExternalApplyBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                const button = e.currentTarget;
                // A 2nd/3rd link the browser held back: this click only opens it.
                if (openQueuedApplyLink(button)) return;
                if (recruiterPosted) {
                    await recordApplication(job, button);
                } else {
                    withPhone(() => {
                        // Open the company's link first, inside the click (a tab opened after waiting on the
                        // database can be blocked), then note the application.
                        // Several links go through master's opener; a job with no link never opens a blank "#" tab.
                        if (applyLink && applyLink !== '#') openApplyLinks(effectiveApplicationId, applyLink, button);
                        if (currentSession) recordApplication(job, button);
                    });
                }
            });
        }
    }

    const modalConnectPeersBtn = document.getElementById('modalConnectPeersBtn');
    if (modalConnectPeersBtn) {
        modalConnectPeersBtn.addEventListener('click', (e) => {
            if (!currentSession) {
                e.preventDefault();
                window.location.href = '/login.html';
                return;
            }
            if (!isEnrolledSync(currentTable)) {
                e.preventDefault();
                showEnrollmentRequiredPopup();
            }
        });
    }

    const modalOriginalPostBtn = document.getElementById('modalOriginalPostBtn');
    if (modalOriginalPostBtn) {
        modalOriginalPostBtn.addEventListener('click', (e) => {
            if (!currentSession) {
                e.preventDefault();
                window.location.href = '/login.html';
                return;
            }
            if (!isEnrolledSync(currentTable)) {
                e.preventDefault();
                showEnrollmentRequiredPopup();
            }
        });
    }

    const shareBtnInline = document.getElementById('modalShareBtnInline');
    if (shareBtnInline) {
        shareBtnInline.addEventListener('click', (e) => {
            e.stopPropagation();
            shareJob(job, e.currentTarget);
        });
    }
}

function closeModal() {
    dom.modalOverlay.style.display = 'none';
    document.body.style.overflow = 'auto';
}

function flattenCategories(source) {
    if (!source || source.length === 0) return [];
    if (typeof source[0] === 'string') return source;
    return source.flatMap(g => g.items || []);
}

function updateFilterCache() {
    cachedSortedLocations = allLocations.length > 0
        ? [...allLocations].sort((a, b) => b.length - a.length)
        : [];


    const currentCategories = allCategories[currentTable] || [];
    const flatCategories = flattenCategories(currentCategories);
    cachedSortedCategories = flatCategories.length > 0
        ? [...flatCategories].sort((a, b) => b.length - a.length)
        : [];

}

function hasReviewRating(info) {
    return Boolean(info && info.count > 0 && typeof info.avgOverall === 'number' && !Number.isNaN(info.avgOverall));
}

// One short line of what students reported about a firm, built from review counts (no review text).
// A fact shows only when at least 60% of the answers agree.
function buildReviewFactsHtml(info) {
    if (!info || !(info.count > 0)) return '';
    const facts = [];
    if (info.stipendMedian) facts.push(`Stipend ~₹${Number(info.stipendMedian).toLocaleString('en-IN')}`);
    if (info.stipendAnswers > 0) {
        if (info.stipendOnTime / info.stipendAnswers >= 0.6) facts.push('Stipend paid on time');
        else if (info.stipendDelayed / info.stipendAnswers >= 0.6) facts.push('Stipend delays reported');
    }
    if (info.leaveAnswers > 0) {
        if (info.leaveEasy / info.leaveAnswers >= 0.6) facts.push('Leave easy to get');
        else if (info.leaveDifficult / info.leaveAnswers >= 0.6) facts.push('Leave hard to get');
    }
    if (facts.length === 0) return '';
    const who = `${info.count} student review${info.count > 1 ? 's' : ''}`;
    const safe = (t) => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    return `<p class="job-card-review-facts"><i class="fas fa-comments" aria-hidden="true"></i> <span>From ${safe(who)}: ${facts.map(safe).join(' · ')}</span></p>`;
}

function toReviewInfo(name, row) {
    if (!row) return { firmName: name, avgOverall: null, count: 0 };
    const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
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
        leaveDifficult: Number(row.leave_difficult) || 0
    };
}

// False after get_firm_review_summaries fails once (e.g. before its migration): use exact names after that.
let reviewSummaryRpcAvailable = true;

async function fetchFirmRatingsForVisibleJobs(jobs) {
    if (currentTable !== 'Articleship Jobs' || !Array.isArray(jobs) || jobs.length === 0) return;

    const uniqueNames = Array.from(new Set(jobs
        .map(j => (j.Company || '').trim())
        .filter(name => name && !firmReviewsMap.has(name.toLowerCase()))));
    if (uniqueNames.length === 0) return;

    try {
        // Matches spellings of the same firm ("K K & Co." = "K K and Company"; S R Batliboi = EY).
        const rpc = reviewSummaryRpcAvailable
            ? await supabaseClient.rpc('get_firm_review_summaries', { p_names: uniqueNames })
            : { error: true };
        if (rpc.error) reviewSummaryRpcAvailable = false;
        if (!rpc.error && Array.isArray(rpc.data)) {
            const byName = new Map(rpc.data.map(r => [String(r.name || '').trim().toLowerCase(), r]));
            uniqueNames.forEach(name => {
                firmReviewsMap.set(name.toLowerCase(), toReviewInfo(name, byName.get(name.toLowerCase())));
            });
        } else {
            // Before the review-summary function exists: exact firm names only, as before.
            const { data, error } = await supabaseClient
                .from('articleship_firm_reviews_public')
                .select('firm_name, overall_rating')
                .in('firm_name', uniqueNames);
            if (error) throw error;

            const groups = {};
            (data || []).forEach(r => {
                if (!r.firm_name) return;
                const key = r.firm_name.trim().toLowerCase();
                if (!groups[key]) groups[key] = { firmName: r.firm_name.trim(), ratings: [], count: 0 };
                if (typeof r.overall_rating === 'number') groups[key].ratings.push(r.overall_rating);
                groups[key].count++;
            });
            uniqueNames.forEach(name => {
                const g = groups[name.toLowerCase()];
                const avg = g && g.ratings.length ? g.ratings.reduce((a, b) => a + b, 0) / g.ratings.length : null;
                firmReviewsMap.set(name.toLowerCase(), g
                    ? { firmName: g.firmName, avgOverall: avg, count: g.count }
                    : { firmName: name, avgOverall: null, count: 0 });
            });
        }

        // Update rating badges on visible cards
        updateVisibleJobRatings();
    } catch (err) {
        console.warn('Failed to load firm reviews for visible cards:', err);
    }
}

function updateVisibleJobRatings() {
    if (currentTable !== 'Articleship Jobs') return;
    const cards = document.querySelectorAll('.job-card');
    cards.forEach(card => {
        const compEl = card.querySelector('.job-card-company');
        if (!compEl) return;
        const nameSpan = compEl.querySelector('span');
        const companyName = nameSpan ? nameSpan.textContent.trim().toLowerCase() : '';
        const ratingInfo = firmReviewsMap.get(companyName);
        if (!ratingInfo) return;
        if (hasReviewRating(ratingInfo) && !card.querySelector('.job-card-rating-inline')) {
            const ratingSpan = document.createElement('span');
            ratingSpan.className = 'job-card-rating-inline';
            ratingSpan.style.cssText = `
                display: inline-flex;
                align-items: center;
                gap: 0.25rem;
                background: #fffbeb;
                border: 1px solid #fde047;
                padding: 0.1rem 0.4rem;
                border-radius: 6px;
                font-size: 0.72rem;
                font-weight: 700;
                color: #ca8a04;
                vertical-align: middle;
            `;
            ratingSpan.innerHTML = `
                <i class="fas fa-star" style="color: #ca8a04; font-size: 0.65rem;"></i>
                <span style="color: #1e293b;">${ratingInfo.avgOverall.toFixed(1)}</span>
                <span style="color: #64748b; font-weight: 500; font-size: 0.68rem;">(${ratingInfo.count} review${ratingInfo.count > 1 ? 's' : ''})</span>
            `;
            compEl.appendChild(ratingSpan);
        }
    });
}

async function fetchFilterOptions() {
    try {
        const [locationsResponse, categoriesResponse] = await Promise.all([
            fetch('/locations.json'),
            fetch('/categories.json')
        ]);

        if (!locationsResponse.ok || !categoriesResponse.ok) {
            throw new Error('Failed to load filter data');
        }

        allLocations = await locationsResponse.json();
        allCategories = await categoriesResponse.json();
        updateFilterCache();

    } catch (error) {
        console.error("Error fetching filter options from JSON:", error);
        allLocations = [];
        allCategories = {};
        updateFilterCache();
    }
}

function getFilterFingerprint() {
    return JSON.stringify({
        currentTable,
        keywords: state.keywords,
        locations: state.locations,
        categories: state.categories,
        salaryMin: state.salaryMin,
        salaryMax: state.salaryMax,
        salary: state.salary,
        experience: state.experience,
        sortBy: state.sortBy,
        applicationStatus: state.applicationStatus,
        companyType: state.companyType,
        industryType: state.industryType,
        firmType: state.firmType,
        extra: state.extra,
        jobFilterColumnsAvailable
    });
}

async function fetchJobs() {
    if (isFetching) return;

    // Preserve in-memory response if filters have not changed on first page
    const currentFingerprint = getFilterFingerprint();
    if (page === 0 && lastFilterFingerprint === currentFingerprint && lastJobListCache && lastJobListCache.length > 0) {
        if (dom.jobsContainer) {
            dom.jobsContainer.innerHTML = '';
            const fragment = document.createDocumentFragment();
            for (let i = 0; i < lastJobListCache.length; i++) {
                const card = renderJobCard(lastJobListCache[i]);
                if (card) fragment.appendChild(card);
            }
            dom.jobsContainer.appendChild(fragment);
            if (currentTable === 'Articleship Jobs') {
                fetchFirmRatingsForVisibleJobs(lastJobListCache);
            }
        }
        return;
    }

    isFetching = true;

    // Cancel any superseded job search request
    if (currentJobFetchController) {
        currentJobFetchController.abort();
    }
    currentJobFetchController = new AbortController();

    // Only show the main full-screen loader if it's the first page load
    if (page === 0 && dom.loader) {
        dom.loader.style.display = 'block';
    }

    // Show spinner in sentinel if we are loading more
    const sentinelSpinner = document.querySelector('.sentinel-spinner');
    if (page > 0 && sentinelSpinner) {
        sentinelSpinner.style.display = 'block';
    }

    try {
        let selectColumns = 'id, Company, Job_Title, Location, Salary, Created_At, Category, application_count, posts_link, "Primary Domain", posted_by, hirer_email, reposted_at';
        if (currentTable === "Fresher Jobs") {
            selectColumns += ', Experience, yoe, "Secondary Domain", Tags, "Company Type", "Industry Type", "CTC Range"';
        } else if (currentTable === "Semi Qualified Jobs") {
            selectColumns += ', Experience, "Secondary Domain", Tags, "Company Type", "Industry Type"';
        } else if (currentTable === "Industrial Training Job Portal") {
            selectColumns += ', "Company Type", "Industry Type", "Stipend Range", "Functional Tags", "Technology Tags", is_exclusive, joining_label';
        } else if (currentTable === "Articleship Jobs") {
            selectColumns += ', "Exposure Tags", "Firm Type", "Client Exposure Tags", "Stipend Range", is_exclusive';
        }
        if (jobFilterColumnsAvailable) {
            selectColumns += extraSelectColumns(currentTable);
        }

        const buildQuery = (cols, useFilterColumns = jobFilterColumnsAvailable) => {
            let q = excludeHidden(supabaseClient.from(currentTable).select(cols));

            // Optimize keyword query building - pre-process terms once
            if (state.keywords.length > 0) {
                const keywordOrs = [];
                for (let i = 0; i < state.keywords.length; i++) {
                    const keyword = state.keywords[i].trim();
                    // wildcard matching for spaces to find "PhonePe" from "Phone Pe"
                    // (and "&" / "and" between words, so "UCC and Associates" finds "UCC & Associates LLP")
                    const flexibleTerm = keyword.replace(/\s+(?:&|and)\s+|\s+/gi, '%');

                    const cols = [
                        `Company.ilike.%${flexibleTerm}%`,
                        `Job_Title.ilike.%${flexibleTerm}%`,
                        `Description.ilike.%${flexibleTerm}%`,
                        `Category.ilike.%${flexibleTerm}%`,
                        `Location.ilike.%${flexibleTerm}%`,
                        `"Primary Domain".ilike.%${flexibleTerm}%`
                    ];

                    if (currentTable === "Fresher Jobs") {
                        cols.push(`"Secondary Domain".ilike.%${flexibleTerm}%`);
                        cols.push(`Tags.cs.{"${keyword}"}`);
                    } else if (currentTable === "Semi Qualified Jobs") {
                        cols.push(`"Secondary Domain".ilike.%${flexibleTerm}%`);
                        cols.push(`Tags.cs.{"${keyword}"}`);
                    } else if (currentTable === "Industrial Training Job Portal") {
                        cols.push(`"Functional Tags".cs.{"${keyword}"}`);
                        cols.push(`"Technology Tags".cs.{"${keyword}"}`);
                    } else if (currentTable === "Articleship Jobs") {
                        cols.push(`"Exposure Tags".cs.{"${keyword}"}`);
                        cols.push(`"Client Exposure Tags".cs.{"${keyword}"}`);
                    }

                    keywordOrs.push(...cols);
                }
                q = q.or(keywordOrs.join(','));
            }

            if (state.locations.length > 0) {
                const locationOr = [];
                for (const term of expandLocationTerms(state.locations)) {
                    locationOr.push(`Location.ilike."%${term}%"`);
                }
                q = q.or(locationOr.join(','));
            }

            if (state.categories.length > 0) {
                const categoryOr = [];
                for (let i = 0; i < state.categories.length; i++) {
                    const cat = state.categories[i];
                    const hasSecondary = (currentTable === "Fresher Jobs" || currentTable === "Semi Qualified Jobs");

                    categoryOr.push(`"Primary Domain".eq."${cat}"`);
                    if (hasSecondary) {
                        categoryOr.push(`"Secondary Domain".eq."${cat}"`);
                    }
                    categoryOr.push(`Category.ilike."%${cat}%"`);
                }
                q = q.or(categoryOr.join(','));
            }

            // pay_min / pay_max hold the stipend (per month) or salary (per year) read from the
            // vacancy, so a range matches every job whose pay range overlaps it.
            const payLow = useFilterColumns ? 'pay_max' : 'Salary';
            const payHigh = useFilterColumns ? 'pay_min' : 'Salary';
            if (state.salaryMin != null && state.salaryMin !== '') {
                const min = Number(state.salaryMin);
                if (!isNaN(min) && min > 0) {
                    q = q.gte(payLow, min);
                }
            }
            if (state.salaryMax != null && state.salaryMax !== '') {
                const max = Number(state.salaryMax);
                if (!isNaN(max) && max > 0) {
                    q = q.lte(payHigh, max);
                }
            }
            if ((state.salaryMin == null || state.salaryMin === '') && (state.salaryMax == null || state.salaryMax === '') && state.salary) {
                if (state.salary.endsWith('+')) {
                    const minValue = parseInt(state.salary);
                    if (!isNaN(minValue)) q = q.gte(payLow, minValue);
                } else if (state.salary.includes('-')) {
                    const [min, max] = state.salary.split('-').map(Number);
                    if (!isNaN(min) && !isNaN(max)) q = q.gte(payLow, min).lte(payHigh, max);
                }
            }

            if (currentTable === 'Fresher Jobs' && !isExperiencedFresherPortal()) {
                q = q.or('yoe.is.null,yoe.lte.1');
            }

            // Experience filter
            if (currentTable === "Fresher Jobs") {
                const lockedValue = isExperiencedFresherPortal() ? 'Experienced' : 'Freshers';
                q = q.eq('Experience', lockedValue);
            } else if (state.experience && currentTable === "Semi Qualified Jobs") {
                q = q.eq('Experience', state.experience);
            }

            // Apply new Company Type, Industry Type and Firm Type filters.
            // employer_type is "Company Type" in the filter's own labels, filled in where it was empty.
            if (state.companyType && useFilterColumns && (currentTable === "Fresher Jobs" || currentTable === "Semi Qualified Jobs" || currentTable === "Industrial Training Job Portal")) {
                q = q.or(companyTypeFilter(state.companyType));
            } else if (state.companyType && (currentTable === "Fresher Jobs" || currentTable === "Semi Qualified Jobs")) {
                q = q.eq('Company Type', state.companyType);
            }
            if (state.industryType && (currentTable === "Fresher Jobs" || currentTable === "Semi Qualified Jobs" || currentTable === "Industrial Training Job Portal")) {
                q = q.eq('Industry Type', state.industryType);
            }
            if (state.firmType && currentTable === "Articleship Jobs") {
                const tierCol = useFilterColumns ? 'firm_size' : 'Firm Type';
                q = FIRM_TIERS[state.firmType] ? q.in(tierCol, FIRM_TIERS[state.firmType]) : q.eq(tierCol, state.firmType);
            }

            if (useFilterColumns) {
                q = applyJobFilters(q, currentPortal(), state.extra);
            }

            if (state.applicationStatus === 'not_applied' && currentSession && appliedJobIds.size > 0) {
                const appliedIds = Array.from(appliedJobIds);
                const tupleString = `(${appliedIds.join(',')})`;
                q = q.not('id', 'in', tupleString);
            }

            let sortCol = 'Created_At';
            let isAsc = false;
            if (state.sortBy === 'salary_asc') { sortCol = useFilterColumns ? 'pay_min' : 'Salary'; isAsc = true; }
            else if (state.sortBy === 'salary_desc') { sortCol = useFilterColumns ? 'pay_max' : 'Salary'; isAsc = false; }

            q = q.order(sortCol, {
                ascending: isAsc,
                nullsFirst: false
            }).order('id', { ascending: false });

            // Cursor pagination for default newest order, range fallback for others
            if (page > 0 && lastCursor && sortCol === 'Created_At' && !isAsc) {
                q = q.or(`Created_At.lt.${lastCursor.createdAt},and(Created_At.eq.${lastCursor.createdAt},id.lt.${lastCursor.id})`);
                q = q.limit(limit);
            } else {
                q = q.range(page * limit, (page + 1) * limit - 1);
            }

            if (currentJobFetchController) {
                q = q.abortSignal(currentJobFetchController.signal);
            }

            return q;
        };

        let query = buildQuery(selectColumns);
        let { data, error } = await query;

        // Failsafes for columns the database does not have yet. Either can come first, so retry
        // until neither applies.
        for (let retry = 0; retry < 5 && error; retry++) {
            if (isHiddenColumnError(error)) {
                // The hidden column is missing or not readable: show every vacancy rather than none. (Retry on the
                // error, not the flag: trending may have turned the filter off while this query was in flight.)
                console.warn('hidden column not available; showing all vacancies.', error.message);
                hiddenFilterOff = true;
            } else if (error.message && error.message.includes('reposted_at') && selectColumns.includes(', reposted_at')) {
                // The repost column is not in the database yet (migration 202611170001).
                selectColumns = selectColumns.replace(', reposted_at', '');
            } else if (error.message && error.message.includes('joining_label') && selectColumns.includes(', joining_label')) {
                // joining_label (migration 202611060002) missing or not readable: list without the joining pill.
                selectColumns = selectColumns.replace(', joining_label', '');
            } else if (jobFilterColumnsAvailable && isMissingFilterColumnError(error)) {
                // The filter columns are not in the database yet (migration 202611060003): use the older filters.
                console.warn('Structured filter columns are not available yet; using the basic filters.', error.message);
                disableStructuredFilters();
                selectColumns = selectColumns.replace(extraSelectColumns(currentTable), '');
            } else if (error.message && error.message.includes('is_exclusive') && selectColumns.includes('is_exclusive')) {
                console.warn('is_exclusive column does not exist on Supabase yet. Falling back to default query.');
                selectColumns = selectColumns.replace(', is_exclusive', '');
            } else {
                break;
            }
            query = buildQuery(selectColumns);
            const fallbackResult = await query;
            data = fallbackResult.data;
            error = fallbackResult.error;
        }

        // Rows the database returned for this page, before pinning or keyword filtering: decides paging.
        const dbPageLength = (!error && Array.isArray(data)) ? data.length : 0;

        if (!error && data && state.sortBy === 'popular') {
            data.sort((a, b) => (b.application_count || 0) - (a.application_count || 0));
        }

        // Articleship: exclusive vacancies sit on top of page 1; later pages skip them.
        if (!error && data) {
            if (page === 0) pinnedExclusiveIds = new Set();
            if (page === 0 && currentTable === 'Articleship Jobs' && selectColumns.includes('is_exclusive')) {
                const pinned = await fetchPinnedExclusives(buildQuery, selectColumns);
                if (pinned.length > 0) {
                    pinned.forEach(job => pinnedExclusiveIds.add(job.id));
                    data = [...pinned, ...data.filter(job => !pinnedExclusiveIds.has(job.id))];
                }
            } else if (page > 0 && pinnedExclusiveIds.size > 0) {
                data = data.filter(job => !pinnedExclusiveIds.has(job.id));
            }
        }

        if (!error && data && state.keywords.length > 0) {
            data = data.filter(job => {
                return state.keywords.every(kw => {
                    const kwClean = kw.toLowerCase().trim();
                    const kwNoSpace = kwClean.replace(/\s+/g, '');

                    const company = (job.Company || '').toLowerCase();
                    const role = plainJobTitle(job).toLowerCase();
                    const category = (job.Category || '').toLowerCase();
                    const location = (job.Location || '').toLowerCase();
                    const primaryDomain = (job['Primary Domain'] || '').toLowerCase();
                    const secondaryDomain = (job['Secondary Domain'] || '').toLowerCase();
                    const companyType = (job['Company Type'] || '').toLowerCase();
                    const industryType = (job['Industry Type'] || '').toLowerCase();
                    const tags = (Array.isArray(job.Tags) ? job.Tags.join(' ') : (job.Tags || '')).toLowerCase();
                    const funcTags = (Array.isArray(job['Functional Tags']) ? job['Functional Tags'].join(' ') : (job['Functional Tags'] || '')).toLowerCase();
                    const techTags = (Array.isArray(job['Technology Tags']) ? job['Technology Tags'].join(' ') : (job['Technology Tags'] || '')).toLowerCase();

                    const structuredText = `${company} ${role} ${category} ${location} ${primaryDomain} ${secondaryDomain} ${companyType} ${industryType} ${tags} ${funcTags} ${techTags}`;

                    // Direct match in structured fields (Company, Role, Category, Location, Domain, Tags)
                    if (structuredText.includes(kwClean) || (kwNoSpace && structuredText.includes(kwNoSpace)) || sameWords(structuredText, kwClean)) {
                        return true;
                    }

                    // Description fallback: Do not match if the search term is a company name and the job belongs to a different company
                    const description = (job.Description || '').toLowerCase();
                    if (description.includes(kwClean) || (kwNoSpace && description.includes(kwNoSpace))) {
                        // Check if the keyword matches Company, Role, Category, or Tags of any other job (e.g. "Amazon")
                        // If it's a description-only match for a completely different company (like YesMadam), exclude it
                        return false;
                    }

                    return false;
                });
            });
        }

        if (error) throw error;

        if (page === 0) applyExclusiveDemo(data, currentTable);

        if (data && data.length > 0) {
            // Batch DOM operations using DocumentFragment for better performance
            const fragment = document.createDocumentFragment();
            for (let i = 0; i < data.length; i++) {
                const card = renderJobCard(data[i]);
                if (card) {
                    fragment.appendChild(card);
                }
            }
            if (dom.jobsContainer) {
                const hasExistingCards = dom.jobsContainer.querySelector('.job-card');
                if (fragment.childElementCount === 0 && !hasExistingCards && page === 0) {
                    dom.jobsContainer.innerHTML = '<p class="no-jobs-found">No jobs found matching your criteria.</p>';
                } else {
                    dom.jobsContainer.appendChild(fragment);
                }
            }

            if (page === 0) {
                lastFilterFingerprint = currentFingerprint;
                lastJobListCache = data;
            }

            const lastItem = data[data.length - 1];
            if (lastItem) {
                lastCursor = { createdAt: lastItem.Created_At, id: lastItem.id };
            }

            page++;
            hasMoreData = dbPageLength === limit;

            if (currentTable === 'Articleship Jobs') {
                fetchFirmRatingsForVisibleJobs(data);
            }
        } else {
            hasMoreData = false;
            if (page === 0 && dom.jobsContainer) {
                dom.jobsContainer.innerHTML = '<p class="no-jobs-found">No jobs found matching your criteria.</p>';
            }
        }
    } catch (error) {
        // Silently ignore superseded aborted queries
        if (error && (error.name === 'AbortError' || error.message?.includes('aborted') || error.code === '20')) {
            return;
        }
        if (dom.jobsContainer) {
            const errMsg = (error.message || '').toLowerCase();
            const isNetworkError = errMsg.includes('failed to fetch') ||
                errMsg.includes('network') ||
                errMsg.includes('fetch');

            if (isNetworkError) {
                dom.jobsContainer.innerHTML = `
                    <div style="text-align: center; padding: 3rem 1rem; color: #ef4444;">
                        <i class="fas fa-tools" style="font-size: 3rem; margin-bottom: 1rem; color: #f59e0b;"></i>
                        <h3 style="font-size: 1.25rem; font-weight: 600; margin-bottom: 0.5rem; color: #1f2937;">Site Under Maintenance</h3>
                        <p style="color: #6b7280;">We will be back online in 30 minutes.</p>
                    </div>`;
            } else {
                dom.jobsContainer.innerHTML = `<p class="no-jobs-found" style="color:red;">Failed to load jobs: ${error.message}</p>`;
            }
        }
    } finally {
        isFetching = false;
        if (dom.loader) dom.loader.style.display = 'none';

        // Hide sentinel spinner
        if (sentinelSpinner) sentinelSpinner.style.display = 'none';

        // Defer UI updates to avoid blocking render
        const updateUI = () => {
            renderActiveFilterPills();
            syncFiltersUI();
        };
        if (typeof requestAnimationFrame !== 'undefined') {
            requestAnimationFrame(updateUI);
        } else {
            // Fallback for very old browsers
            setTimeout(updateUI, 0);
        }
    }
}

// PostgREST answers a missing column with 42703 / PGRST204 and "column <table>.<name> does not exist".
const FILTER_COLUMN_NAMES = ['pay_min', 'pay_max', 'apply_methods', 'deadline', 'company_key', 'is_pan_india', 'work_mode',
    'immediate_joining', 'joining_month', 'notice_days', 'attempt_from', 'attempt_to', 'duration_min_months', 'duration_max_months',
    'exam_criteria', 'employer_type', 'inter_requirement', 'itt_oc_required', 'transfer_accepted', 'firm_size', 'exposure_areas',
    'client_types', 'outstation_audits', 'work_types', 'shift', 'pqe_required', 'tools', 'working_days', 'yoe'];

function isMissingFilterColumnError(error) {
    if (!error) return false;
    const message = String(error.message || '');
    const missing = error.code === '42703' || error.code === 'PGRST204' || /does not exist|could not find .* column/i.test(message);
    if (!missing) return false;
    const named = message.match(/'([a-z_]+)' column/i) || message.match(/column\s+(?:[^\n]*\.)?"?([a-z_]+)"?\s+does not exist/i);
    return Boolean(named && FILTER_COLUMN_NAMES.includes(named[1]));
}

function disableStructuredFilters() {
    jobFilterColumnsAvailable = false;
    state.extra = {};
    if (currentTable === 'Industrial Training Job Portal') state.companyType = '';
    adjustFiltersForPortal();
}

// Exclusive articleship vacancies that match the current filters and are under 15 days old.
async function fetchPinnedExclusives(buildQuery, selectColumns) {
    try {
        const cutoff = new Date(Date.now() - JOB_EXPIRATION_DAYS * 24 * 60 * 60 * 1000).toISOString();
        // MSC's exclusives plus MSC's own Easy Apply posts (recruit@ on hire.msc), e.g. the open Grant Thornton
        // India vacancy (Padam, 10 Nov 2026: "make the gt one above").
        const { data, error } = await buildQuery(selectColumns)
            .or('is_exclusive.eq.true,hirer_email.eq."recruit@mystudentclub.com"')
            .gte('Created_At', cutoff);
        // buildQuery already orders them by the sort the student picked (newest first by default).
        return (error || !Array.isArray(data)) ? [] : data;
    } catch (e) {
        return [];
    }
}

function resetAndFetch() {
    clearTimeout(debounceTimeout);
    debounceTimeout = setTimeout(() => {
        page = 0;
        lastCursor = null;
        lastFilterFingerprint = null;
        lastJobListCache = null;
        if (dom.jobsContainer) dom.jobsContainer.innerHTML = '';
        hasMoreData = true;
        fetchJobs();
    }, 350);
}

function updateState(newState) {
    Object.assign(state, newState);
    resetAndFetch();
}

function getSalaryConfig() {
    const isSalary = (currentTable === 'Semi Qualified Jobs' || currentTable === 'Fresher Jobs');
    const label = isSalary ? 'Salary' : 'Stipend';

    if (currentTable === "Industrial Training Job Portal") {
        return {
            label: 'Stipend',
            minBound: 0,
            maxBound: 100000,
            step: 1000,
            presets: [
                { value: '', label: 'Any Stipend', min: null, max: null },
                { value: '10000-20000', label: '₹10k - ₹20k', min: 10000, max: 20000 },
                { value: '20000-40000', label: '₹20k - ₹40k', min: 20000, max: 40000 },
                { value: '40000+', label: '₹40k+', min: 40000, max: null }
            ]
        };
    } else if (currentTable === "Articleship Jobs") {
        return {
            label: 'Stipend',
            minBound: 0,
            maxBound: 50000,
            step: 1000,
            presets: [
                { value: '', label: 'Any Stipend', min: null, max: null },
                { value: '0-5000', label: 'Below ₹5k', min: null, max: 5000 },
                { value: '5000-10000', label: '₹5k - ₹10k', min: 5000, max: 10000 },
                { value: '10000-15000', label: '₹10k - ₹15k', min: 10000, max: 15000 },
                { value: '15000-20000', label: '₹15k - ₹20k', min: 15000, max: 20000 },
                { value: '20000+', label: '₹20k+', min: 20000, max: null }
            ]
        };
    } else if (currentTable === "Semi Qualified Jobs") {
        return {
            // Per year: Semi Qualified salaries are stored as annual CTC (median about ₹6 LPA).
            label: 'Salary',
            minBound: 0,
            maxBound: 2000000,
            step: 50000,
            presets: [
                { value: '', label: 'Any Salary', min: null, max: null },
                { value: '0-400000', label: 'Below ₹4 LPA', min: null, max: 400000 },
                { value: '400000-600000', label: '₹4-6 LPA', min: 400000, max: 600000 },
                { value: '600000-1000000', label: '₹6-10 LPA', min: 600000, max: 1000000 },
                { value: '1000000+', label: '₹10+ LPA', min: 1000000, max: null }
            ]
        };
    } else if (currentTable === "Fresher Jobs") {
        return {
            label: 'Salary',
            minBound: 0,
            maxBound: 4000000,
            step: 50000,
            presets: [
                { value: '', label: 'Any Salary', min: null, max: null },
                { value: '0-800000', label: 'Below ₹8 LPA', min: null, max: 800000 },
                { value: '800000-1200000', label: '₹8-12 LPA', min: 800000, max: 1200000 },
                { value: '1200000-1500000', label: '₹12-15 LPA', min: 1200000, max: 1500000 },
                { value: '1500000-2000000', label: '₹15-20 LPA', min: 1500000, max: 2000000 },
                { value: '2000000-3000000', label: '₹20-30 LPA', min: 2000000, max: 3000000 },
                { value: '3000000+', label: '₹30+ LPA', min: 3000000, max: null }
            ]
        };
    }
    return {
        label: 'Stipend',
        minBound: 0,
        maxBound: 100000,
        step: 1000,
        presets: [
            { value: '', label: 'Any Stipend', min: null, max: null },
            { value: '10000-20000', label: '₹10k - ₹20k', min: 10000, max: 20000 },
            { value: '20000-40000', label: '₹20k - ₹40k', min: 20000, max: 40000 },
            { value: '40000+', label: '₹40k+', min: 40000, max: null }
        ]
    };
}

function formatStipendAmount(val) {
    if (val == null || val === '') return '';
    const num = Number(val);
    if (isNaN(num)) return val;
    if (num >= 100000) {
        return num % 100000 === 0 ? `${num / 100000} Lakh` : `${(num / 100000).toFixed(1)}L`;
    }
    if (num >= 1000) {
        return num % 1000 === 0 ? `${num / 1000}k` : `${(num / 1000).toFixed(1)}k`;
    }
    return num.toLocaleString('en-IN');
}

function findMatchingPreset(min, max, presets) {
    const minVal = (min !== '' && min != null) ? Number(min) : null;
    const maxVal = (max !== '' && max != null) ? Number(max) : null;
    if (minVal == null && maxVal == null) return '';
    for (const p of presets) {
        if (p.value === '') continue;
        if (p.min === minVal && p.max === maxVal) return p.value;
    }
    return null;
}

function updateSliderTrack(container, minBound, maxBound) {
    if (!container) return;
    const sliderMin = container.querySelector('.stipend-range-min');
    const sliderMax = container.querySelector('.stipend-range-max');
    const trackFill = container.querySelector('.stipend-slider-track-fill');
    if (!sliderMin || !sliderMax || !trackFill) return;
    const minVal = parseFloat(sliderMin.value) || 0;
    const maxVal = parseFloat(sliderMax.value) || maxBound;
    const minPercent = ((minVal - minBound) / (maxBound - minBound)) * 100;
    const maxPercent = ((maxVal - minBound) / (maxBound - minBound)) * 100;
    trackFill.style.left = `${Math.max(0, Math.min(100, minPercent))}%`;
    trackFill.style.width = `${Math.max(0, Math.min(100, maxPercent - minPercent))}%`;
}

function populateSalaryFilter() {
    const config = getSalaryConfig();
    const targets = [
        { el: dom.salaryFilterDesktop, isMobile: false, id: 'salaryFilterDesktopWrapper' },
        { el: dom.salaryFilterMobile, isMobile: true, id: 'salaryFilterMobileWrapper' }
    ];

    targets.forEach(target => {
        if (!target.el) return;
        const parent = target.el.closest('.filter-group') || target.el.parentElement;
        if (!parent) return;

        // Hide raw select if present
        target.el.style.display = 'none';

        let wrapper = parent.querySelector('.stipend-filter-wrapper');
        if (!wrapper) {
            wrapper = document.createElement('div');
            wrapper.className = 'stipend-filter-wrapper';
            wrapper.id = target.id;
            parent.appendChild(wrapper);
        }

        const maxLabelFormatted = config.maxBound >= 100000 ? `${config.maxBound / 100000}L+` : `₹${config.maxBound / 1000}k+`;

        wrapper.innerHTML = `
            <div class="stipend-preset-chips">
                ${config.presets.map(p => `
                    <button type="button" class="stipend-chip" data-value="${p.value}" data-min="${p.min != null ? p.min : ''}" data-max="${p.max != null ? p.max : ''}">
                        ${p.label}
                    </button>
                `).join('')}
            </div>
            <div class="stipend-inputs-row">
                <div class="stipend-input-box">
                    <span class="stipend-input-prefix">₹</span>
                    <input type="number" class="stipend-input-field stipend-min-input" placeholder="Min" min="${config.minBound}" max="${config.maxBound}" step="${config.step}">
                </div>
                <span class="stipend-input-separator">to</span>
                <div class="stipend-input-box">
                    <span class="stipend-input-prefix">₹</span>
                    <input type="number" class="stipend-input-field stipend-max-input" placeholder="Max" min="${config.minBound}" max="${config.maxBound}" step="${config.step}">
                </div>
            </div>
            <div class="stipend-slider-wrapper">
                <div class="stipend-slider-track-bg"></div>
                <div class="stipend-slider-track-fill"></div>
                <input type="range" class="stipend-range-input stipend-range-min" min="${config.minBound}" max="${config.maxBound}" step="${config.step}" value="${config.minBound}">
                <input type="range" class="stipend-range-input stipend-range-max" min="${config.minBound}" max="${config.maxBound}" step="${config.step}" value="${config.maxBound}">
            </div>
            <div class="stipend-range-labels">
                <span class="stipend-min-label">₹${config.minBound}</span>
                <span class="stipend-max-label">${maxLabelFormatted}</span>
            </div>
        `;

        const minInput = wrapper.querySelector('.stipend-min-input');
        const maxInput = wrapper.querySelector('.stipend-max-input');
        const sliderMin = wrapper.querySelector('.stipend-range-min');
        const sliderMax = wrapper.querySelector('.stipend-range-max');
        const chips = wrapper.querySelectorAll('.stipend-chip');

        // Preset chip click
        chips.forEach(chip => {
            chip.addEventListener('click', () => {
                const val = chip.dataset.value;
                const min = chip.dataset.min !== '' ? Number(chip.dataset.min) : null;
                const max = chip.dataset.max !== '' ? Number(chip.dataset.max) : null;

                state.salaryPreset = val;
                state.salaryMin = min;
                state.salaryMax = max;
                state.salary = val;

                if (!target.isMobile) {
                    syncAndFetch();
                } else {
                    syncFiltersUI();
                }
            });
        });

        // Input change handler
        const handleInputChange = () => {
            const minVal = minInput.value.trim() !== '' ? Number(minInput.value) : null;
            const maxVal = maxInput.value.trim() !== '' ? Number(maxInput.value) : null;

            if (sliderMin) sliderMin.value = minVal != null ? minVal : config.minBound;
            if (sliderMax) sliderMax.value = maxVal != null ? maxVal : config.maxBound;
            updateSliderTrack(wrapper, config.minBound, config.maxBound);

            const matched = findMatchingPreset(minVal, maxVal, config.presets);
            chips.forEach(c => {
                const isAny = c.dataset.value === '' && minVal == null && maxVal == null;
                const isMatch = matched != null && c.dataset.value === matched;
                c.classList.toggle('active', isAny || isMatch);
            });

            if (!target.isMobile) {
                state.salaryMin = minVal;
                state.salaryMax = maxVal;
                state.salaryPreset = matched != null ? matched : '';
                state.salary = (minVal != null || maxVal != null) ? `${minVal || 0}-${maxVal || ''}` : '';
                resetAndFetch();
            }
        };

        minInput.addEventListener('input', handleInputChange);
        maxInput.addEventListener('input', handleInputChange);

        // Range slider handlers
        if (sliderMin && sliderMax) {
            sliderMin.addEventListener('input', () => {
                let minVal = parseFloat(sliderMin.value);
                let maxVal = parseFloat(sliderMax.value);
                if (minVal > maxVal) {
                    sliderMin.value = maxVal;
                    minVal = maxVal;
                }
                minInput.value = minVal > config.minBound ? minVal : '';
                handleInputChange();
            });

            sliderMax.addEventListener('input', () => {
                let minVal = parseFloat(sliderMin.value);
                let maxVal = parseFloat(sliderMax.value);
                if (maxVal < minVal) {
                    sliderMax.value = minVal;
                    maxVal = minVal;
                }
                maxInput.value = maxVal < config.maxBound ? maxVal : '';
                handleInputChange();
            });
        }
    });

    syncFiltersUI();
}

function renderPills(container, items, type) {
    if (!container) return;
    container.innerHTML = '';
    items.forEach(item => {
        const pill = document.createElement('div');
        pill.className = 'selected-pill';
        pill.textContent = item;
        const removeBtn = document.createElement('button');
        removeBtn.innerHTML = '×';
        removeBtn.onclick = () => {
            state[type] = state[type].filter(i => i !== item);
            renderPills(container, state[type], type);
            if (container.closest('.filter-sidebar')) {
                resetAndFetch();
            }
        };
        pill.appendChild(removeBtn);
        container.appendChild(pill);
    });
}

function renderActiveFilterPills() {
    dom.activeFiltersDisplay.innerHTML = '';
    const createPill = (item, type, onRemove) => {
        const pill = document.createElement('div');
        pill.className = 'active-filter-pill';
        pill.textContent = item;
        pill.dataset.type = type;
        const removeBtn = document.createElement('button');
        removeBtn.innerHTML = '×';
        removeBtn.onclick = () => {
            if (onRemove) {
                onRemove();
            } else {
                state[type] = state[type].filter(i => i !== item);
                syncAndFetch();
            }
        };
        pill.appendChild(removeBtn);
        dom.activeFiltersDisplay.appendChild(pill);
    };

    state.keywords.forEach(item => createPill(item, 'keywords'));
    state.locations.forEach(item => createPill(item, 'locations'));
    state.categories.forEach(item => createPill(item, 'categories'));
    if (jobFilterColumnsAvailable) {
        describeJobFilters(currentPortal(), state.extra).forEach(p => createPill(p.label, `extra:${p.key}`, () => {
            state.extra = withoutFilterValue(state.extra, p.key, p.value);
            syncAndFetch();
        }));
    }

    // Salary / Stipend Active Pill
    const isSalary = (currentTable === 'Semi Qualified Jobs' || currentTable === 'Fresher Jobs');
    const labelPrefix = isSalary ? 'Salary: ' : 'Stipend: ';
    const hasMin = state.salaryMin != null && state.salaryMin !== '';
    const hasMax = state.salaryMax != null && state.salaryMax !== '';

    if (hasMin && hasMax) {
        createPill(`${labelPrefix}₹${formatStipendAmount(state.salaryMin)} - ₹${formatStipendAmount(state.salaryMax)}`, 'salary', () => {
            state.salaryMin = null;
            state.salaryMax = null;
            state.salaryPreset = '';
            state.salary = '';
            syncAndFetch();
        });
    } else if (hasMin) {
        createPill(`${labelPrefix}≥ ₹${formatStipendAmount(state.salaryMin)}`, 'salary', () => {
            state.salaryMin = null;
            state.salaryMax = null;
            state.salaryPreset = '';
            state.salary = '';
            syncAndFetch();
        });
    } else if (hasMax) {
        createPill(`${labelPrefix}≤ ₹${formatStipendAmount(state.salaryMax)}`, 'salary', () => {
            state.salaryMin = null;
            state.salaryMax = null;
            state.salaryPreset = '';
            state.salary = '';
            syncAndFetch();
        });
    } else if (state.salary) {
        createPill(`${labelPrefix}${state.salary}`, 'salary', () => {
            state.salaryMin = null;
            state.salaryMax = null;
            state.salaryPreset = '';
            state.salary = '';
            syncAndFetch();
        });
    }
}

function syncFiltersUI() {
    renderPills(dom.locationPillsDesktop, state.locations, 'locations');
    renderPills(dom.locationPillsMobile, state.locations, 'locations');
    renderPills(dom.categoryPillsDesktop, state.categories, 'categories');
    renderPills(dom.categoryPillsMobile, state.categories, 'categories');

    // Sync Salary / Stipend controls
    const config = getSalaryConfig();
    const wrappers = [
        document.getElementById('salaryFilterDesktopWrapper'),
        document.getElementById('salaryFilterMobileWrapper')
    ];

    wrappers.forEach(wrapper => {
        if (!wrapper) return;
        const minInput = wrapper.querySelector('.stipend-min-input');
        const maxInput = wrapper.querySelector('.stipend-max-input');
        const sliderMin = wrapper.querySelector('.stipend-range-min');
        const sliderMax = wrapper.querySelector('.stipend-range-max');
        const chips = wrapper.querySelectorAll('.stipend-chip');

        if (minInput && document.activeElement !== minInput) {
            minInput.value = state.salaryMin != null ? state.salaryMin : '';
        }
        if (maxInput && document.activeElement !== maxInput) {
            maxInput.value = state.salaryMax != null ? state.salaryMax : '';
        }

        if (sliderMin) {
            sliderMin.value = state.salaryMin != null ? state.salaryMin : config.minBound;
        }
        if (sliderMax) {
            sliderMax.value = state.salaryMax != null ? state.salaryMax : config.maxBound;
        }
        updateSliderTrack(wrapper, config.minBound, config.maxBound);

        const matchedPreset = findMatchingPreset(state.salaryMin, state.salaryMax, config.presets);
        chips.forEach(chip => {
            const isAny = chip.dataset.value === '' && state.salaryMin == null && state.salaryMax == null;
            const isMatch = matchedPreset != null && chip.dataset.value === matchedPreset;
            chip.classList.toggle('active', isAny || isMatch);
        });
    });

    if (dom.salaryFilterDesktop) dom.salaryFilterDesktop.value = state.salary;
    if (dom.salaryFilterMobile) dom.salaryFilterMobile.value = state.salary;
    if (dom.sortBySelect) dom.sortBySelect.value = state.sortBy;
    if (dom.sortBySelectMobile) dom.sortBySelectMobile.value = state.sortBy;

    if (dom.companyTypeFilterDesktop) dom.companyTypeFilterDesktop.value = state.companyType;
    if (dom.companyTypeFilterMobile) dom.companyTypeFilterMobile.value = state.companyType;
    if (dom.industryTypeFilterDesktop) dom.industryTypeFilterDesktop.value = state.industryType;
    if (dom.industryTypeFilterMobile) dom.industryTypeFilterMobile.value = state.industryType;
    if (dom.firmTypeFilterDesktop) dom.firmTypeFilterDesktop.value = state.firmType;
    if (dom.firmTypeFilterMobile) dom.firmTypeFilterMobile.value = state.firmType;

    document.querySelectorAll('.experience-filter-group .pill-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.value === state.experience);
    });
    document.querySelectorAll('.application-status-filter-group .pill-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.value === state.applicationStatus);
    });

    syncJobFilters(document.getElementById('jobFiltersDesktop'), state.extra);
    syncJobFilters(document.getElementById('jobFiltersMobile'), state.extra);

    renderActiveFilterPills();
}

function syncAndFetch() {
    syncFiltersUI();
    resetAndFetch();
}

function setupMultiSelect(container) {
    if (!container) return;
    const input = container.querySelector('.multi-select-input');
    const optionsContainer = container.querySelector('.multi-select-options');
    const type = container.dataset.type;
    const pillsContainerId = `${type}Pills${container.closest('.filter-modal-content') ? 'Mobile' : 'Desktop'}`;
    const pillsContainer = document.getElementById(pillsContainerId);

    const addOptionEl = (item, stateKey) => {
        const optionEl = document.createElement('div');
        optionEl.className = 'multi-select-option';
        optionEl.textContent = item;
        optionEl.onclick = () => {
            if (!state[stateKey].includes(item)) {
                state[stateKey].push(item);
                renderPills(pillsContainer, state[stateKey], stateKey);
                if (container.closest('.filter-sidebar')) resetAndFetch();
            }
            input.value = '';
            optionsContainer.classList.remove('show');
        };
        optionsContainer.appendChild(optionEl);
    };

    const renderOptions = (filter = '') => {
        const rawSource = type === 'location' ? allLocations : (allCategories[currentTable] || []);
        const stateKey = type === 'location' ? 'locations' : 'categories';
        const isGrouped = rawSource.length > 0 && typeof rawSource[0] === 'object';

        optionsContainer.innerHTML = '';

        if (isGrouped) {
            rawSource.forEach(group => {
                const filteredItems = group.items.filter(item =>
                    item.toLowerCase().includes(filter.toLowerCase()) &&
                    !state[stateKey].includes(item)
                );
                if (filteredItems.length > 0) {
                    const headerEl = document.createElement('div');
                    headerEl.className = 'multi-select-group-header';
                    headerEl.textContent = group.group;
                    optionsContainer.appendChild(headerEl);
                    filteredItems.forEach(item => addOptionEl(item, stateKey));
                }
            });
        } else {
            rawSource
                .filter(item =>
                    item.toLowerCase().includes(filter.toLowerCase()) &&
                    !state[stateKey].includes(item)
                )
                .forEach(item => addOptionEl(item, stateKey));
        }

        if (filter.trim()) {
            const customOption = document.createElement('div');
            customOption.className = 'multi-select-option';
            customOption.innerHTML = `Add filter for: <strong>"${filter}"</strong>`;
            customOption.onclick = () => {
                const term = filter.trim();
                if (term && !state[stateKey].includes(term)) {
                    state[stateKey].push(term);
                    renderPills(pillsContainer, state[stateKey], stateKey);
                    if (container.closest('.filter-sidebar')) resetAndFetch();
                }
                input.value = '';
                optionsContainer.classList.remove('show');
            };
            optionsContainer.appendChild(customOption);
        }

        optionsContainer.classList.toggle('show', optionsContainer.children.length > 0);
    };

    input.addEventListener('input', () => renderOptions(input.value));
    input.addEventListener('focus', () => renderOptions(input.value));

    // Add Enter key handler to apply filter (similar to keyword search)
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const filterValue = input.value.trim();
            if (filterValue) {
                const stateKey = type === 'location' ? 'locations' : 'categories';
                // Check if it's an exact match from the source list
                const rawSrc = type === 'location' ? allLocations : (allCategories[currentTable] || []);
                const source = flattenCategories(rawSrc);
                const exactMatch = source.find(item => item.toLowerCase() === filterValue.toLowerCase());

                if (exactMatch && !state[stateKey].includes(exactMatch)) {
                    // Use the exact match from source (preserves casing)
                    state[stateKey].push(exactMatch);
                } else if (!state[stateKey].includes(filterValue)) {
                    // Add as custom filter
                    state[stateKey].push(filterValue);
                }

                renderPills(pillsContainer, state[stateKey], stateKey);
                input.value = '';
                optionsContainer.classList.remove('show');

                // Trigger fetch if in sidebar (not modal)
                if (container.closest('.filter-sidebar')) {
                    resetAndFetch();
                }
            }
        }
    });

    document.addEventListener('click', (e) => {
        if (!container.contains(e.target)) optionsContainer.classList.remove('show');
    });
}

function processAndApplySearch(inputElement) {
    let value = inputElement.value.trim();
    if (!value) return;

    // Use cached sorted arrays and Sets for O(1) lookups
    if (!cachedSortedLocations || !cachedSortedCategories) {
        updateFilterCache();
    }

    const sortedLocations = cachedSortedLocations || [];
    const sortedCategories = cachedSortedCategories || [];

    // Pre-compile regex escape function (moved outside loop)
    const escapeRegExp = (string) => string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // Use Sets for O(1) duplicate checking instead of array.some()
    const existingLocations = new Set(state.locations.map(l => l.toLowerCase()));
    const existingCategories = new Set(state.categories.map(c => c.toLowerCase()));
    const existingKeywords = new Set(state.keywords);

    // Optimized extraction with single regex compilation per item
    const extractTerms = (list, existingSet, targetArray) => {
        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            const itemLower = item.toLowerCase();

            // Skip if already exists
            if (existingSet.has(itemLower)) continue;

            // Match whole words/phrases bounded by start/end or delimiters
            const escaped = escapeRegExp(item);
            const regex = new RegExp(`(^|[\\s,])${escaped}(?=$|[\\s,])`, 'gi');

            if (regex.test(value)) {
                targetArray.push(item);
                existingSet.add(itemLower);
                // Remove matched term from input string
                value = value.replace(regex, ' ');
            }
        }
    };

    extractTerms(sortedLocations, existingLocations, state.locations);
    extractTerms(sortedCategories, existingCategories, state.categories);

    // Remaining text is treated as keywords, split by comma (not space)
    // This allows "Phone Pe" to be treated as a single keyword phrase
    const remainingValue = value.trim();
    if (remainingValue) {
        const terms = remainingValue.split(',').map(t => t.trim()).filter(Boolean);

        for (let i = 0; i < terms.length; i++) {
            // Normalize internal spaces (e.g. "Phone   Pe" -> "Phone Pe")
            const cleanTerm = terms[i].replace(/\s+/g, ' ');
            // Require meaningful term of at least 2 characters
            if (cleanTerm && cleanTerm.length >= 2 && !existingKeywords.has(cleanTerm)) {
                state.keywords.push(cleanTerm);
                existingKeywords.add(cleanTerm);
            }
        }
    }

    inputElement.value = '';
    syncAndFetch();
}

async function updateLastAccessDate(userId) {
    try {
        const { error } = await supabaseClient
            .from('profiles')
            .update({ last_access_date: new Date().toISOString() })
            .eq('uuid', userId);
        if (error) throw error;
    } catch (e) {
        console.error('Failed to update last access date:', e);
    }
}

async function checkAuth() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    currentSession = session;
    window.__mscSession = session;

    // If logged in, fetch and cache profile data
    if (session?.user?.id) {
        await prefetchEnrollmentStatus(session.user.id); // Await this to populate cache before page load/clicks
        // Update last access date when user opens the portal
        updateLastAccessDate(session.user.id);

        // Supabase is the source of truth for profile-dependent UI. Refresh it
        // before rendering prompts so signup values cannot be asked again.
        window.MSCProfileState.prepareUserCache(session.user.id);
        profileHydrationPromise = fetchAndCacheProfileData();
        primePhoneStep({
            session, supabaseClient, after: profileHydrationPromise,
            onSaved: () => { renderProfileCompletionBanner(); dv2UpdateProfileWidgets(); }
        });
    }

    return session;
}

function updateHeaderAuth(session) {
    if (!dom.authButtonsContainer) return;
    if (session) {
        let email = session.user.email || 'User';
        let displayName = '';
        try {
            const profileData = JSON.parse(localStorage.getItem('userProfileData') || '{}');
            if (profileData.name && profileData.name.trim()) {
                displayName = profileData.name.trim();
            }
        } catch (e) {
            // Fall back to other name sources
        }
        if (!displayName && session.user && session.user.user_metadata && session.user.user_metadata.full_name) {
            displayName = session.user.user_metadata.full_name;
        }
        if (!displayName) {
            displayName = email.split('@')[0];
        }
        let initial = displayName.charAt(0).toUpperCase();
        dom.authButtonsContainer.innerHTML = `
            <div class="user-profile-container">
                <div class="user-icon-wrapper">
                    <div class="user-icon" data-email="${email}">${initial}</div>
                    <div class="user-hover-card">
                        <div class="user-hover-content">
                            <p class="user-email">${displayName}</p>
                            <a href="/profile.html" class="profile-link-btn">Edit Profile</a>
                            <button id="logoutBtn" class="logout-btn">Logout</button>
                        </div>
                    </div>
                </div>
            </div>`;
        const userProfileContainer = dom.authButtonsContainer.querySelector('.user-profile-container');
        const userIconWrapper = userProfileContainer.querySelector('.user-icon-wrapper');
        const userHoverCard = userProfileContainer.querySelector('.user-hover-card');

        userIconWrapper.addEventListener('click', (event) => {
            event.stopPropagation();
            userHoverCard.classList.toggle('show');
        });
        dom.authButtonsContainer.querySelector('#logoutBtn').addEventListener('click', handleLogout);
        checkUserEnrollment();
    } else {
        dom.authButtonsContainer.innerHTML = `<a href="/login.html" class="icon-button" aria-label="Login"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg></a>`;
    }
}

window.handleLogout = async () => {
    userEnrollmentsCache = null;
    enrollmentStatusCache = null;
    // Sign out from Supabase
    await supabaseClient.auth.signOut();

    // Clear all user-specific localStorage data
    localStorage.removeItem('userJobPreference');
    localStorage.removeItem('userProfileData');
    localStorage.removeItem('userCVFileName');
    localStorage.removeItem('userCVText');
    localStorage.removeItem('userCVImages');
    localStorage.removeItem('subscribedTopics');
    localStorage.removeItem('newUserSignup');
    localStorage.removeItem('newUserEmail');
    localStorage.removeItem('msc_phone_on_file');
    localStorage.removeItem('msc_phone_pending');

    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && (key.startsWith('sb-') || key.includes('supabase'))) {
            keysToRemove.push(key);
        }
    }
    keysToRemove.forEach(key => localStorage.removeItem(key));

    // Reset app state
    currentSession = null;
    appliedJobIds.clear();
    updateHeaderAuth(null);
    document.querySelectorAll('.application-status-filter-group').forEach(el => el.style.display = 'none');
    const lmsNavLink = document.getElementById('lms-nav-link');
    if (lmsNavLink) lmsNavLink.style.display = 'none';
    state.applicationStatus = 'all';
    state.experience = 'All';

    // Redirect to home page
    window.location.href = '/';
};

async function fetchUserEnrollmentsOnce(userId) {
    if (userEnrollmentsCache !== null) {
        return userEnrollmentsCache;
    }
    if (!userId) {
        userEnrollmentsCache = [];
        enrollmentStatusCache = { any: false, industrialTraining: false, freshers: false };
        return userEnrollmentsCache;
    }
    try {
        const { data, error } = await supabaseClient
            .from('enrollment')
            .select('course')
            .eq('uuid', userId);
        if (error) throw error;
        userEnrollmentsCache = (data || []).map(e => e.course);
    } catch (err) {
        console.error("Failed to fetch user enrollments:", err);
        userEnrollmentsCache = [];
    }
    const hasAny = userEnrollmentsCache.length > 0;
    // Articleship registrations are paid through PayU with no LMS enrolment row, so check them by login email.
    const programRegistrations = currentTable === ARTICLESHIP_TABLE ? await fetchMyProgramRegistrations(supabaseClient) : [];
    enrollmentStatusCache = {
        any: hasAny,
        industrialTraining: userEnrollmentsCache.includes('industrial-training-mastery'),
        freshers: userEnrollmentsCache.includes('msc-ca-freshers-program') || userEnrollmentsCache.includes('msc-ca-freshers-program-legacy'),
        articleship: userEnrollmentsCache.includes('msc-articleship-program') || programRegistrations.includes('msc-articleship-program')
    };
    return userEnrollmentsCache;
}

async function checkUserEnrollment() {
    if (!currentSession || !currentSession.user) return;
    const lmsNavLink = document.getElementById('lms-nav-link');
    if (!lmsNavLink) return;
    await fetchUserEnrollmentsOnce(currentSession.user.id);
    lmsNavLink.style.display = (enrollmentStatusCache && enrollmentStatusCache.any) ? 'flex' : 'none';

    // Show My Applications link for logged in users
    const historyNavLink = document.getElementById('history-nav-link');
    if (historyNavLink && currentSession) {
        historyNavLink.style.display = 'flex';
    }
}

let userEnrollmentsCache = null;
let enrollmentStatusCache = null; // { any, industrialTraining, freshers }

async function prefetchEnrollmentStatus(userId) {
    await fetchUserEnrollmentsOnce(userId);
}

function isEnrolledSync(tableName) {
    if (!enrollmentStatusCache) return false;
    if (tableName === 'Industrial Training Job Portal') return enrollmentStatusCache.industrialTraining;
    if (tableName === ARTICLESHIP_TABLE) return enrollmentStatusCache.any || Boolean(enrollmentStatusCache.articleship);
    return enrollmentStatusCache.any;
}

async function getUserEnrollments(userId) {
    return fetchUserEnrollmentsOnce(userId);
}

async function checkEnrollmentForTable(tableName, userId) {
    if (!userId) return false;
    await fetchUserEnrollmentsOnce(userId);
    return isEnrolledSync(tableName);
}

function clearEnrollmentCache() {
    userEnrollmentsCache = null;
    enrollmentStatusCache = null;
}

function getCoursePageLink() {
    if (currentTable === 'Articleship Jobs') {
        return '/articleship-program';
    }
    if (currentTable === 'Industrial Training Job Portal' || currentTable === 'Semi Qualified Jobs') {
        return '/ca-industrial-training-program';
    }
    return '/msc-ca-fresher-program';
}

function showEnrollmentRequiredPopup() {
    const existing = document.querySelector('.cv-popup-overlay');
    if (existing) existing.remove();

    const popupHtml = `
        <div class="cv-popup-overlay">
            <div class="cv-popup-card">
                <div class="cv-popup-icon" style="background-color: #fef3c7; color: #d97706;">
                    <i class="fas fa-lock"></i>
                </div>
                <h3>Exclusive Premium Feature</h3>
                <p>This feature is exclusively only available for course enrolled students.</p>
                <div class="cv-popup-btns">
                    <a href="${getCoursePageLink()}" target="_blank" class="cv-popup-btn-primary">View Courses</a>
                    <button class="cv-popup-btn-secondary" id="closeEnrollmentPopup">Maybe Later</button>
                </div>
            </div>
        </div>
    `;

    document.body.insertAdjacentHTML('beforeend', popupHtml);

    const overlay = document.querySelector('.cv-popup-overlay');
    setTimeout(() => overlay.classList.add('show'), 10);

    const closeBtn = document.getElementById('closeEnrollmentPopup');
    const closePopup = () => {
        overlay.classList.remove('show');
        setTimeout(() => overlay.remove(), 300);
    };

    closeBtn.addEventListener('click', closePopup);
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closePopup();
    });
}



// Profile Check & Gating for Recruiter Jobs (posted via post-a-job)
function isRecruiterPostedJob(job) {
    const applicationId = String(job?.['Application ID'] || '').trim().toLowerCase();
    return Boolean(job && (
        job.posted_by ||
        job.hirer_email ||
        job['posted_by'] ||
        job['hirer_email'] ||
        applicationId === 'recruit@mystudentclub.com'
    ));
}

function showRecruiterProfileRequiredPopup(job) {
    const existing = document.querySelector('.recruiter-gate-popup-overlay');
    if (existing) existing.remove();

    const popupHtml = `
        <div class="recruiter-gate-popup-overlay cv-popup-overlay">
            <div class="cv-popup-card" style="max-width: 440px; text-align: center;">
                <div class="cv-popup-icon" style="background-color: #fee2e2; color: #ef4444; margin: 0 auto 1rem;">
                    <i class="fas fa-id-card-clip"></i>
                </div>
                <h3 style="font-size: 1.25rem; font-weight: 700; color: #0f172a; margin-bottom: 0.5rem;">Profile Required to Apply</h3>
                <p style="font-size: 0.88rem; color: #475569; line-height: 1.5; margin-bottom: 1.5rem;">
                    This job is posted directly by a verified recruiter. Please fill your profile details and upload your CV before applying so the employer can review your candidacy.
                </p>
                <div class="cv-popup-btns" style="display: flex; flex-direction: column; gap: 0.75rem;">
                    <a href="/profile.html?redirect=${encodeURIComponent(window.location.href)}" class="cv-popup-btn-primary" style="display: block; text-align: center; text-decoration: none; padding: 0.75rem;">
                        <i class="fas fa-user-pen"></i> Complete Profile Now
                    </a>
                    <button type="button" class="cv-popup-btn-secondary" id="closeGateRequiredBtn" style="padding: 0.65rem;">
                        Maybe Later
                    </button>
                </div>
            </div>
        </div>
    `;

    document.body.insertAdjacentHTML('beforeend', popupHtml);
    const overlay = document.querySelector('.recruiter-gate-popup-overlay');
    setTimeout(() => overlay.classList.add('show'), 10);

    const closeBtn = document.getElementById('closeGateRequiredBtn');
    const closePopup = () => {
        overlay.classList.remove('show');
        setTimeout(() => overlay.remove(), 300);
    };

    closeBtn.addEventListener('click', closePopup);
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closePopup();
    });
}

function showRecruiterProfileWarningPopup(job, percent) {
    const existing = document.querySelector('.recruiter-gate-popup-overlay');
    if (existing) existing.remove();

    const popupHtml = `
        <div class="recruiter-gate-popup-overlay cv-popup-overlay">
            <div class="cv-popup-card" style="max-width: 450px; text-align: center;">
                <div class="cv-popup-icon" style="background-color: #fef3c7; color: #d97706; margin: 0 auto 1rem;">
                    <i class="fas fa-triangle-exclamation"></i>
                </div>
                <h3 style="font-size: 1.2rem; font-weight: 700; color: #0f172a; margin-bottom: 0.5rem;">Profile Incomplete (${percent}%)</h3>
                <p style="font-size: 0.88rem; color: #475569; line-height: 1.5; margin-bottom: 1.5rem;">
                    Your profile is only <strong>${percent}% complete</strong>. Easy Apply is available only when your profile is 100% complete.
                </p>
                <div class="cv-popup-btns" style="display: flex; gap: 0.75rem;">
                    <a href="/profile.html?redirect=${encodeURIComponent(window.location.href)}" class="cv-popup-btn-primary" style="flex: 1; text-align: center; text-decoration: none; padding: 0.75rem;">
                        <i class="fas fa-user-pen"></i> Complete Profile
                    </a>
                    <button type="button" class="cv-popup-btn-secondary" id="closeRecruiterGateBtn" style="flex: 1; padding: 0.75rem; font-weight: 600;">
                        Maybe Later
                    </button>
                </div>
            </div>
        </div>
    `;

    document.body.insertAdjacentHTML('beforeend', popupHtml);
    const overlay = document.querySelector('.recruiter-gate-popup-overlay');
    setTimeout(() => overlay.classList.add('show'), 10);

    const closeBtn = document.getElementById('closeRecruiterGateBtn');
    const closePopup = () => {
        overlay.classList.remove('show');
        setTimeout(() => overlay.remove(), 300);
    };

    closeBtn.addEventListener('click', closePopup);

    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closePopup();
    });
}

function showPortalToast(message) {
    const existing = document.getElementById('portalToastAlert');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'portalToastAlert';
    toast.style.cssText = `
        position: fixed;
        bottom: 24px;
        right: 24px;
        z-index: 99999;
        background: #0f172a;
        color: white;
        padding: 0.9rem 1.25rem;
        border-radius: 12px;
        box-shadow: 0 10px 25px -5px rgba(0,0,0,0.25);
        font-family: 'Poppins', sans-serif;
        font-size: 0.85rem;
        font-weight: 500;
        display: flex;
        align-items: center;
        gap: 0.75rem;
        border-left: 4px solid #4f46e5;
        max-width: 380px;
        line-height: 1.4;
    `;

    toast.innerHTML = `
        <i class="fas fa-info-circle" style="color: #818cf8; font-size: 1.1rem; flex-shrink: 0;"></i>
        <span>${message}</span>
    `;

    document.body.appendChild(toast);
    setTimeout(() => {
        if (toast.parentNode) {
            toast.style.transition = 'opacity 0.3s';
            toast.style.opacity = '0';
            setTimeout(() => toast.remove(), 300);
        }
    }, 5500);
}

async function handleApplyClick(job, buttonElement, isAiApply = false) {
    // Check if this is a recruiter-posted job
    if (isRecruiterPostedJob(job)) {
        if (!currentSession) {
            window.location.href = `/login.html?redirect=${encodeURIComponent(window.location.href)}`;
            return;
        }

        await confirmCvOnFile();
        const percent = calculateProfileCompletion();
        if (percent < 100) {
            showRecruiterProfileWarningPopup(job, percent);
            return;
        }

        executeActualApply(job, buttonElement, isAiApply);
        return;
    }

    // Standard application flow for non-recruiter jobs
    executeActualApply(job, buttonElement, isAiApply);
}

async function executeActualApply(job, buttonElement, isAiApply = false) {
    if (isRecruiterPostedJob(job)) return recordApplication(job, buttonElement);
    if (!currentSession) { window.location.href = '/login.html'; return false; }
    if (isAiApply && !isProfileComplete()) { showResumeRedirectModal(); return false; }
    markJobAsApplied(job);
    if (!isAiApply) {
        const applyLink = getApplicationLink(job['Application ID']);
        if (applyLink.startsWith('mailto:')) openMailtoLink(constructMailto(job, generateFallbackEmail(job, currentTable)));
        else if (applyLink && applyLink !== '#') openApplyLinks(job['Application ID'], applyLink, document.getElementById('modalExternalApplyBtn'));
        return true;
    }
    const emailBody = await generateEmailBody(job, currentTable, supabaseClient, currentSession.user);
    openMailtoLink(constructMailto(job, emailBody));
    return true;
}

async function markJobAsApplied(job) {
    if (!currentSession || appliedJobIds.has(job.id)) return;

    appliedJobIds.add(job.id);

    // Update modal buttons
    document.querySelectorAll(`#modalSimpleApplyBtn, #modalAiApplyBtn, #modalExternalApplyBtn`).forEach(btn => {
        if (btn) {
            btn.classList.add('applied');
            // Keep original button text
        }
    });

    // Update job card buttons
    const card = document.querySelector(`.job-card[data-job-id='${job.id}']`);
    if (card) {
        // Update primary Apply Now button only
        const applyBtn = card.querySelector('.apply-now-card-btn.primary');
        if (applyBtn) {
            applyBtn.classList.add('applied');
            // Keep original button text
        }
    }

    // Hack for UUIDs in BigInt column (Frontend-only solution)
    let dbJobId = job.id;
    let dbJobTable = currentTable;

    // Check if ID is UUID/String (non-numeric)
    if (isNaN(job.id)) {
        // Generate a random safe integer to satisfy BigInt constraint and Unique Constraint
        // Using timestamp + random to minimize collision
        dbJobId = Date.now() + Math.floor(Math.random() * 1000);

        // Store the REAL UUID in the table name column (Piggyback)
        dbJobTable = `${currentTable}|${job.id}`;
    }

    try {
        const { error } = await supabaseClient
            .from('job_applications')
            .insert({ user_id: currentSession.user.id, job_id: dbJobId, job_table: dbJobTable });
        // 23505 = already applied (unique key).
        if (error && error.code !== '23505') throw error;
    } catch (error) {
        console.error('Failed to save application status:', error);
        appliedJobIds.delete(job.id); // a later click may save it
    }
}



function constructMailto(job, body = "") {
    const rawLink = job['Application ID'];
    if (!rawLink) return '#';
    const emailMatch = rawLink.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (!emailMatch) return '#';
    const email = emailMatch[0];
    const subjectBase = EMAIL_SUBJECT_MAP[currentTable] || `Application for the role`;
    const subject = `${subjectBase} at ${job.Company} (Ref: My Student Club)`;
    return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * Opens a mailto link using a temporary anchor element to avoid browser security warnings.
 * This preserves the user gesture context and prevents "blocked from automatically composing email" warnings.
 * @param {string} mailtoUrl - The mailto: URL to open
 */
function openMailtoLink(mailtoUrl) {
    if (!mailtoUrl || mailtoUrl === '#') return;

    try {
        const link = document.createElement('a');
        link.href = mailtoUrl;
        link.style.display = 'none';
        link.setAttribute('target', '_self');
        document.body.appendChild(link);
        link.click();
        // Remove the element after a short delay to ensure the click is processed
        setTimeout(() => {
            if (link.parentNode) {
                document.body.removeChild(link);
            }
        }, 100);
    } catch (error) {
        console.error('Error opening mailto link:', error);
        // Fallback to window.location.href if the anchor method fails
        window.location.href = mailtoUrl;
    }
}


function getApplicationLink(id, companyName = 'the company') {
    if (!id) return '#';
    let trimmedId = id.trim();
    // Several comma-separated links: the button's own link is the first one
    // (openApplyLinks opens all of them on click).
    const firstPart = trimmedId.split(/,\s*(?=https?:\/\/)/i)[0].trim();
    if (trimmedId.includes(',') && /^https?:\/\//i.test(firstPart)) trimmedId = firstPart;
    if (trimmedId.startsWith('http')) {
        try {
            new URL(trimmedId);
            return trimmedId;
        } catch (_) {
        }
    }
    if (trimmedId.includes('@')) {
        return constructMailto({ 'Application ID': trimmedId, Company: companyName });
    }
    return `https://www.google.com/search?q=${encodeURIComponent(trimmedId + ' careers')}`;
}

// function generateFallbackEmail(job) {
//     return `Dear Hiring Manager,

// I am writing to express my interest in the ${job.Category || 'Articleship'} position at ${job.Company}.

// With my academic background and passion for the field, I am confident that I would be a valuable addition to your team.

// I have attached my resume for your review. I would welcome the opportunity to discuss how my skills can contribute to your organization's success.

// Thank you for considering my application.

// Best regards,
// [Your Name]

// ---
// Application submitted via My Student Club`;
// }

async function loadBanners() {
    const carousel = document.querySelector('.carousel');
    const bannerSection = document.querySelector('.banner-section');
    if (!carousel || !bannerSection) return;
    try {
        const { data, error } = await supabaseClient.from('Banners').select('Image, Hyperlink, Type, visible_to_unenrolled').order('id', { ascending: true });
        if (error) throw error;
        const banners = data;
        carousel.innerHTML = '';
        // Banner Type per page. Experienced CA shares the Fresher table but gets its own Type, so CA Fresher banners stay off it.
        const currentType = currentTable === "Semi Qualified Jobs" ? "Semi-Qualified" : currentTable === "Fresher Jobs" ? (isExperiencedFresherPortal() ? "Experienced" : "Freshers") : currentTable.split(' ')[0];

        // Determine if current user is enrolled in any course
        let isEnrolled = false;
        if (currentSession?.user?.id) {
            await fetchUserEnrollmentsOnce(currentSession.user.id);
            isEnrolled = Boolean(enrollmentStatusCache && enrollmentStatusCache.any);
        }

        const relevantBanners = banners.filter(b => {
            const matchesType = b.Type === 'All' || b.Type === currentType;
            const matchesEnrollment = b.visible_to_unenrolled === null ||
                b.visible_to_unenrolled === undefined ||
                (b.visible_to_unenrolled === true && !isEnrolled) ||
                (b.visible_to_unenrolled === false && isEnrolled);
            return matchesType && matchesEnrollment;
        });

        if (relevantBanners.length === 0) { bannerSection.style.display = 'none'; return; }
        bannerSection.style.display = 'block';

        relevantBanners.forEach((banner, i) => {
            const a = document.createElement('a');
            a.href = banner.Hyperlink;
            a.className = `carousel-item ${i === 0 ? 'active' : ''}`;
            a.target = "_blank";
            const img = document.createElement('img');
            img.src = banner.Image;
            img.alt = `Banner`;
            a.appendChild(img);
            carousel.appendChild(a);
        });

        const slides = document.querySelectorAll('.carousel-item');
        const fitCarouselToSlide = (slide) => {
            const image = slide?.querySelector('img');
            if (!image) return;

            const updateAspectRatio = () => {
                if (image.naturalWidth && image.naturalHeight) {
                    carousel.style.aspectRatio = `${image.naturalWidth} / ${image.naturalHeight}`;
                }
            };

            if (image.complete) updateAspectRatio();
            else image.addEventListener('load', updateAspectRatio, { once: true });
        };
        const showSlide = (idx) => {
            slides.forEach(s => s.classList.remove('active'));
            const activeSlide = slides[idx];
            activeSlide.classList.add('active');
            fitCarouselToSlide(activeSlide);
        };

        showSlide(0);
        if (slides.length > 1) {
            let currentSlide = 0;
            setInterval(() => {
                currentSlide = (currentSlide + 1) % slides.length;
                showSlide(currentSlide);
            }, 5000);
        }
    } catch (e) {
        bannerSection.style.display = 'none';
    }
}

function showNotifStatus(message, type = 'info') { if (dom.notificationStatusEl) { dom.notificationStatusEl.textContent = message; dom.notificationStatusEl.className = `notification-status status-${type}`; dom.notificationStatusEl.style.display = 'block'; if (type !== 'error') setTimeout(() => { dom.notificationStatusEl.style.display = 'none'; }, 3000); } }
function getSubscribedTopics() { return JSON.parse(localStorage.getItem('subscribedTopics') || '[]'); }
async function saveSubscribedTopics(topics) {
    localStorage.setItem('subscribedTopics', JSON.stringify(topics));
    updateNotificationBadge();

    // Also save to Supabase profile if logged in
    if (currentSession?.user?.id) {
        try {
            const { data: existingProfile } = await supabaseClient
                .from('profiles')
                .select('profile')
                .eq('uuid', currentSession.user.id)
                .maybeSingle();

            const profileData = existingProfile?.profile || {};
            profileData.notification_subscriptions = topics;
            if (!profileData.email && currentSession.user.email) profileData.email = currentSession.user.email;

            await supabaseClient.from('profiles').upsert({
                uuid: currentSession.user.id,
                profile: profileData,
                updated_at: new Date().toISOString()
            });
        } catch (e) {
            console.log('Could not save subscriptions to profile:', e);
        }
    }
}
function updateNotificationBadge() { if (dom.notificationBadge) dom.notificationBadge.style.visibility = getSubscribedTopics().length > 0 ? 'visible' : 'hidden'; }

function renderSubscribedTopics() {
    if (!dom.subscribedTopicsListEl) return;
    dom.subscribedTopicsListEl.innerHTML = '';
    const topics = getSubscribedTopics();
    if (topics.length === 0) {
        dom.subscribedTopicsListEl.innerHTML = '<p class="no-subscriptions">No active subscriptions.</p>';
    } else {
        topics.forEach(topic => {
            const { location, jobType } = formatTopicForDisplay(topic);
            const tag = document.createElement('div');
            tag.className = 'topic-tag';
            tag.innerHTML = `<span>${location}${jobType ? ` - ${jobType}` : ''}</span><button class="topic-remove" data-topic="${topic}">×</button>`;
            dom.subscribedTopicsListEl.appendChild(tag);
        });
        dom.subscribedTopicsListEl.querySelectorAll('.topic-remove').forEach(btn => btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const topic = btn.dataset.topic;
            if (await unsubscribeFromTopic(topic) && topic === 'all') { dom.topicAllCheckbox.checked = false; }
        }));
    }
    if (dom.topicAllCheckbox) dom.topicAllCheckbox.checked = topics.includes('all');
    updateSpecificTopicAreaVisibility();
}

function formatTopicForDisplay(topic) {
    if (topic === 'all') return { location: 'All', jobType: 'Notifications' };

    // Check for specific All India topics
    if (topic === 'Industrial-all') return { location: 'All India', jobType: 'Industrial Training' };
    if (topic === 'fresher-all') return { location: 'All India', jobType: 'Fresher' };
    if (topic === 'semi-all') return { location: 'All India', jobType: 'Semi Qualified' };
    if (topic === 'articleship-all') return { location: 'All India', jobType: 'Articleship' };
    if (topic === 'experienced-all') return { location: 'All India', jobType: 'Experienced CA' };

    const parts = topic.split('-');
    if (parts.length < 2) return { location: topic, jobType: '' };
    const jobTypeVal = parts.pop();
    const location = parts.join('-').replace(/-/g, ' ');
    const jobType = JOB_TYPES_NOTIF.find(t => t.value === jobTypeVal)?.label || jobTypeVal;
    return { location: location.charAt(0).toUpperCase() + location.slice(1), jobType };
}

function updateSpecificTopicAreaVisibility() { if (dom.specificSubscriptionForm) dom.specificSubscriptionForm.style.display = dom.topicAllCheckbox.checked ? 'none' : 'block'; }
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
    // Actively try to get token if missing
    if (!currentFcmToken) {
        // Prioritize App token if available
        if (window.flutter_app.fcmToken) {
            currentFcmToken = window.flutter_app.fcmToken;
        }
        else if (window.flutter_app.isReady) {
        } else {
            if (Notification.permission === 'granted') {
                showNotifStatus('Connecting to notification service...', 'info');
                await requestTokenAndSync();
            } else {
                showNotifStatus('Please enable notifications first.', 'error');
                return false;
            }
        }
    }

    currentFcmToken = window.flutter_app.fcmToken || currentFcmToken;

    if (!currentFcmToken) {
        showNotifStatus('Notification service unavailable. Please refresh or check permissions.', 'error');
        return false;
    }
    try {
        await mscTopicRequest(currentFcmToken, topic, action);
        let topics = getSubscribedTopics();
        if (action === 'subscribe' && !topics.includes(topic)) topics.push(topic);
        else if (action === 'unsubscribe')
            topics = topics.filter((t) => t !== topic);
        saveSubscribedTopics(topics);
        renderSubscribedTopics();
        return true;
    } catch (err) {
        showNotifStatus(`Failed to ${action}`, 'error');
        return false;
    }
}
async function subscribeToTopic(topic) { return manageTopicSubscription(topic, 'subscribe'); }
async function unsubscribeFromTopic(topic) { return manageTopicSubscription(topic, 'unsubscribe'); }

function updatePermissionStatusUI() {
    if (!dom.permissionStatusDiv) return;

    if (window.flutter_app.isReady) {
        dom.enableNotificationsBtn.style.display = 'none';
        dom.topicSelectionArea.style.display = 'block';
        dom.permissionStatusDiv.textContent = 'Notifications are managed by the app.';
        dom.permissionStatusDiv.className = 'notification-status status-success';
        dom.permissionStatusDiv.style.display = 'block';
        return;
    }

    const permission = Notification.permission;
    dom.enableNotificationsBtn.style.display = permission === 'default' ? 'block' : 'none';
    dom.topicSelectionArea.style.display = permission === 'granted' ? 'block' : 'none';
    if (permission === 'granted') {
        dom.permissionStatusDiv.textContent = 'Notifications are enabled.';
        dom.permissionStatusDiv.className = 'notification-status status-success';
    } else if (permission === 'denied') {
        dom.permissionStatusDiv.textContent = 'Notifications are blocked in browser settings.';
        dom.permissionStatusDiv.className = 'notification-status status-error';
    } else {
        dom.permissionStatusDiv.textContent = 'Enable notifications for job alerts.';
        dom.permissionStatusDiv.className = 'notification-status status-info';
    }
    dom.permissionStatusDiv.style.display = 'block';
}
function populateNotificationDropdowns() { if (dom.locationSelectEl) { dom.locationSelectEl.innerHTML = '<option value="" disabled selected>Select Location</option><option value="all">All India</option>'; LOCATIONS_NOTIF.sort().forEach(loc => { const opt = document.createElement('option'); opt.value = loc; opt.textContent = loc.charAt(0).toUpperCase() + loc.slice(1); dom.locationSelectEl.appendChild(opt); }); } if (dom.jobTypeSelectEl) { dom.jobTypeSelectEl.innerHTML = '<option value="" disabled selected>Select Job Type</option>'; JOB_TYPES_NOTIF.forEach(type => { const opt = document.createElement('option'); opt.value = type.value; opt.textContent = type.label; dom.jobTypeSelectEl.appendChild(opt); }); } }

async function initializeFCM() {
    if (window.flutter_app.isReady) {
        currentFcmToken = window.flutter_app.fcmToken;
        await syncNotificationTopics();
        return;
    }

    try {
        if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
        firebaseMessaging = firebase.messaging();
        firebaseMessaging.onMessage(payload => { });
        if ('serviceWorker' in navigator) await navigator.serviceWorker.register('/firebase-messaging-sw.js');
        if (Notification.permission === 'granted') await requestTokenAndSync();
    } catch (err) { console.error('FCM init failed:', err); }
}

async function requestTokenAndSync() {
    if (window.flutter_app.isReady) return;
    if (!firebaseMessaging) return;
    try {
        const token = await firebaseMessaging.getToken({ vapidKey: VAPID_KEY });
        if (token) { currentFcmToken = token; await syncNotificationTopics(); }
    } catch (err) {
        console.error('FCM token request failed:', err);
    }
}
function shouldSync() { const lastSync = localStorage.getItem('notificationSyncTimestamp'); if (!lastSync) return true; return new Date(parseInt(lastSync)).toDateString() !== new Date().toDateString(); }
async function syncNotificationTopics() {
    // Inside the MSC app the app manages its own topics natively.
    if (window.flutter_app && window.flutter_app.isReady) return;
    currentFcmToken = currentFcmToken || (window.flutter_app && window.flutter_app.fcmToken);
    if (!currentFcmToken) return;
    const daily = shouldSync();
    await mscReconcileTopics(currentFcmToken, getSubscribedTopics(), daily);
    if (daily) localStorage.setItem('notificationSyncTimestamp', Date.now().toString());
}

async function initializeUserFeatures() {
    if (!currentSession) return;
    document.querySelectorAll('.application-status-filter-group').forEach(el => el.style.display = 'block');
    try {
        const { data, error } = await supabaseClient
            .from('job_applications')
            .select('job_id, job_table')
            .eq('user_id', currentSession.user.id)
            .like('job_table', `${currentTable}%`); // Use LIKE to match both "Table" and "Table|UUID"

        if (error) throw error;

        // Extract IDs: If piggybacked (contains |), use the UUID part. Otherwise use normal job_id.
        appliedJobIds = new Set(data.map(app => {
            if (app.job_table.includes('|')) {
                return app.job_table.split('|')[1]; // Return the UUID
            }
            return app.job_id;
        }));
    } catch (error) {
        console.error('Error fetching applied jobs:', error);
    }
    checkAndSyncCVBackground(); // Run background sync check
}

function updateSortOptions() {
    ['sortBySelect', 'sortBySelectMobile'].forEach(id => {
        const select = document.getElementById(id);
        if (select) {
            // Check if options already exist to avoid duplicates
            if (!select.querySelector('option[value="popular"]')) {
                const popularOpt = document.createElement('option');
                popularOpt.value = 'popular';
                popularOpt.textContent = 'Sort by Trending';
                select.insertBefore(popularOpt, select.firstChild);
            }
            // Rename 'newest' to 'Sort by Last Created' or Update text
            const newestOpt = select.querySelector('option[value="newest"]');
            if (newestOpt) {
                newestOpt.textContent = 'Sort by Last Created';
            }
            // Ensure default is popular
            if (select.value === 'newest') select.value = 'popular';
        }
    });
}

function setupEventListeners() {
    updateSortOptions();
    dom.modalOverlay.addEventListener('click', (e) => { if (e.target === dom.modalOverlay) closeModal(); });
    dom.modalCloseBtn.addEventListener('click', closeModal);
    // dom.loadMoreButton.addEventListener('click', () => fetchJobs()); // Removed

    [dom.searchInputMobile, dom.searchInputDesktop, dom.dv2TopSearchInput].forEach(input => {
        if (input) {
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    processAndApplySearch(input);
                }
            });
            const searchButton = input.parentElement?.querySelector('.search-button, .dv2-top-search-btn') || (input === dom.dv2TopSearchInput ? dom.dv2TopSearchBtn : null);
            if (searchButton) {
                searchButton.addEventListener('click', () => processAndApplySearch(input));
            }
        }
    });

    const handleSortChange = (e) => {
        const newSortBy = e.target.value;
        if (state.sortBy !== newSortBy) {
            updateState({ sortBy: newSortBy });
            if (e.target.id === 'sortBySelect' && dom.sortBySelectMobile) {
                dom.sortBySelectMobile.value = newSortBy;
            } else if (e.target.id === 'sortBySelectMobile' && dom.sortBySelect) {
                dom.sortBySelect.value = newSortBy;
            }
        }
    };

    if (dom.sortBySelect) dom.sortBySelect.addEventListener('change', handleSortChange);
    if (dom.sortBySelectMobile) dom.sortBySelectMobile.addEventListener('change', handleSortChange);

    dom.menuButton.addEventListener('click', () => dom.expandedMenu.classList.add('active'));
    dom.menuCloseBtn.addEventListener('click', () => dom.expandedMenu.classList.remove('active'));

    // The structured filters in the phone sheet apply on "Show Jobs"; closing the sheet any other way
    // throws those changes away.
    let extraBeforeSheet = null;
    const discardSheetChanges = () => {
        if (extraBeforeSheet) {
            state.extra = extraBeforeSheet;
            extraBeforeSheet = null;
            syncFiltersUI();
        }
    };
    dom.openFilterModalBtn.addEventListener('click', () => {
        extraBeforeSheet = { ...state.extra };
        dom.filterModalOverlay.classList.add('show');
    });
    dom.closeFilterModalBtn.addEventListener('click', () => { discardSheetChanges(); dom.filterModalOverlay.classList.remove('show'); });
    dom.filterModalOverlay.addEventListener('click', (e) => { if (e.target === dom.filterModalOverlay) { discardSheetChanges(); dom.filterModalOverlay.classList.remove('show'); } });

    dom.applyFiltersBtn.addEventListener('click', () => {
        const mobMinInput = document.querySelector('#salaryFilterMobileWrapper .stipend-min-input');
        const mobMaxInput = document.querySelector('#salaryFilterMobileWrapper .stipend-max-input');
        if (mobMinInput || mobMaxInput) {
            const minVal = mobMinInput ? mobMinInput.value.trim() : '';
            const maxVal = mobMaxInput ? mobMaxInput.value.trim() : '';
            state.salaryMin = minVal !== '' ? Number(minVal) : null;
            state.salaryMax = maxVal !== '' ? Number(maxVal) : null;
            const config = getSalaryConfig();
            state.salaryPreset = findMatchingPreset(state.salaryMin, state.salaryMax, config.presets) || '';
            state.salary = (state.salaryMin != null || state.salaryMax != null) ? `${state.salaryMin || 0}-${state.salaryMax || ''}` : '';
        } else if (dom.salaryFilterMobile) {
            state.salary = dom.salaryFilterMobile.value;
        }
        if (dom.companyTypeFilterMobile) state.companyType = dom.companyTypeFilterMobile.value;
        if (dom.industryTypeFilterMobile) state.industryType = dom.industryTypeFilterMobile.value;
        if (dom.firmTypeFilterMobile) state.firmType = dom.firmTypeFilterMobile.value;
        document.querySelectorAll('#jobFiltersMobile .jf-text').forEach(input => {
            const text = input.value.trim();
            if (text) state.extra = { ...state.extra, [input.dataset.key]: text };
            else state.extra = withoutFilterValue(state.extra, input.dataset.key);
        });
        extraBeforeSheet = null;
        syncAndFetch();
        dom.filterModalOverlay.classList.remove('show');
    });

    [dom.desktopResetBtn, dom.mobileResetBtn].forEach(btn => {
        if (btn) btn.addEventListener('click', () => {
            state.keywords = [];
            state.locations = [];
            state.categories = [];
            state.salary = '';
            state.salaryMin = null;
            state.salaryMax = null;
            state.salaryPreset = '';
            state.experience = '';
            state.sortBy = 'newest';
            state.applicationStatus = 'all';
            state.companyType = '';
            state.industryType = '';
            state.firmType = '';
            state.extra = {};
            if (dom.searchInputMobile) dom.searchInputMobile.value = '';
            if (currentTable === 'Fresher Jobs') {
                state.experience = isExperiencedFresherPortal() ? 'Experienced' : 'Freshers';
            }
            if (dom.searchInputDesktop) dom.searchInputDesktop.value = '';
            syncAndFetch();
            if (btn.id === 'mobileResetBtn') dom.filterModalOverlay.classList.remove('show');
        });
    });

    if (dom.salaryFilterDesktop) dom.salaryFilterDesktop.addEventListener('change', () => updateState({ salary: dom.salaryFilterDesktop.value }));
    if (dom.companyTypeFilterDesktop) dom.companyTypeFilterDesktop.addEventListener('change', () => updateState({ companyType: dom.companyTypeFilterDesktop.value }));
    if (dom.industryTypeFilterDesktop) dom.industryTypeFilterDesktop.addEventListener('change', () => updateState({ industryType: dom.industryTypeFilterDesktop.value }));
    if (dom.firmTypeFilterDesktop) dom.firmTypeFilterDesktop.addEventListener('change', () => updateState({ firmType: dom.firmTypeFilterDesktop.value }));

    // Experience filter UI is only meaningful for Semi Qualified now.
    document.querySelectorAll('.experience-filter-group .pill-options').forEach(group => {
        group.addEventListener('click', (e) => {
            if (e.target.classList.contains('pill-btn')) {
                if (currentTable !== 'Semi Qualified Jobs') return;
                const value = e.target.dataset.value;
                state.experience = state.experience === value ? '' : value;
                syncAndFetch();
            }
        });
    });

    document.querySelectorAll('.application-status-filter-group .pill-options').forEach(group => {
        group.addEventListener('click', (e) => {
            if (e.target.classList.contains('pill-btn')) {
                const value = e.target.dataset.value;
                state.applicationStatus = value;
                syncAndFetch();
            }
        });
    });

    document.querySelectorAll('.multi-select-container').forEach(setupMultiSelect);

    if (dom.notificationsBtn) dom.notificationsBtn.addEventListener('click', (e) => {
        e.stopPropagation(); dom.notificationPopup.style.display = dom.notificationPopup.style.display === 'flex' ? 'none' : 'flex';
        if (dom.notificationPopup.style.display === 'flex') {
            updatePermissionStatusUI();
            if (window.flutter_app.isReady || Notification.permission === 'granted') {
                if (!firebaseMessaging && !window.flutter_app.isReady) initializeFCM().then(renderSubscribedTopics);
                else renderSubscribedTopics();
            } else {
                renderSubscribedTopics();
            }
        }
    });

    if (dom.closeNotificationPopup) dom.closeNotificationPopup.addEventListener('click', () => dom.notificationPopup.style.display = 'none');
    if (dom.enableNotificationsBtn) dom.enableNotificationsBtn.addEventListener('click', async () => { try { const permission = await Notification.requestPermission(); updatePermissionStatusUI(); if (permission === 'granted') await initializeFCM(); } catch (err) { } });
    if (dom.topicAllCheckbox) {
        dom.topicAllCheckbox.addEventListener('change', async (e) => {
            const isChecked = e.target.checked;
            e.target.disabled = true; // Disable to prevent multi-clicks
            try {
                const success = isChecked ? await subscribeToTopic('all') : await unsubscribeFromTopic('all');
                if (!success) {
                    e.target.checked = !isChecked; // Revert if failed
                }
            } catch (err) {
                console.error('Subscription error:', err);
                e.target.checked = !isChecked;
            } finally {
                e.target.disabled = false; // Re-enable
            }
        });
    }
    if (dom.subscribeBtnEl) dom.subscribeBtnEl.addEventListener('click', async () => {
        const location = dom.locationSelectEl.value;
        const jobType = dom.jobTypeSelectEl.value;
        if (!location || !jobType) return;

        let topicName;
        if (location === 'all') {
            topicName = getTypeWideTopicForJobType(jobType);
        } else {
            topicName = `${location}-${jobType}`;
        }

        if (await subscribeToTopic(topicName)) {
            dom.locationSelectEl.selectedIndex = 0;
            dom.jobTypeSelectEl.selectedIndex = 0;
            dom.subscribeBtnEl.disabled = true;
            // Reset custom select UI if present
            if (dom.locationSelectEl.parentElement.classList.contains('custom-select-wrapper')) {
                dom.locationSelectEl.parentElement.querySelector('.custom-select-trigger span').textContent = 'Select Location';
                dom.locationSelectEl.parentElement.querySelectorAll('.custom-option').forEach(o => o.classList.remove('selected'));
            }
            if (dom.jobTypeSelectEl.parentElement.classList.contains('custom-select-wrapper')) {
                dom.jobTypeSelectEl.parentElement.querySelector('.custom-select-trigger span').textContent = 'Select Job Type';
                dom.jobTypeSelectEl.parentElement.querySelectorAll('.custom-option').forEach(o => o.classList.remove('selected'));
            }
        }
    });
    if (dom.locationSelectEl && dom.jobTypeSelectEl && dom.subscribeBtnEl) {
        const updateSubBtn = () => { dom.subscribeBtnEl.disabled = !(dom.locationSelectEl.value && dom.jobTypeSelectEl.value); };
        dom.locationSelectEl.addEventListener('change', updateSubBtn);
        dom.jobTypeSelectEl.addEventListener('change', updateSubBtn);
    }

    const resourcesBtn = document.getElementById('resourcesDropdownBtn');
    if (resourcesBtn) {
        const resourcesDropdown = document.getElementById('resourcesDropdown');
        const dropdownIcon = resourcesBtn.querySelector('.dropdown-icon');
        resourcesBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (resourcesDropdown) resourcesDropdown.classList.toggle('active');
            if (dropdownIcon) dropdownIcon.classList.toggle('open');
        });
    }

    const toolsBtn = document.getElementById('toolsDropdownBtn');
    if (toolsBtn) {
        const toolsDropdown = document.getElementById('toolsDropdown');
        const dropdownIcon = toolsBtn.querySelector('.dropdown-icon');
        toolsBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            toolsDropdown.classList.toggle('active');
            if (dropdownIcon) dropdownIcon.classList.toggle('open');
        });
    }

    document.addEventListener('click', (e) => {
        if (dom.expandedMenu && dom.expandedMenu.classList.contains('active') && !dom.expandedMenu.contains(e.target) && !dom.menuButton.contains(e.target)) dom.expandedMenu.classList.remove('active');
        if (dom.notificationPopup && dom.notificationPopup.style.display === 'flex' && !dom.notificationPopup.contains(e.target) && !dom.notificationsBtn.contains(e.target)) dom.notificationPopup.style.display = 'none';
        const resourcesDropdown = document.getElementById('resourcesDropdown');
        const resourcesBtn = document.getElementById('resourcesDropdownBtn');
        if (resourcesDropdown && resourcesDropdown.classList.contains('active') && !resourcesDropdown.contains(e.target) && (!resourcesBtn || !resourcesBtn.contains(e.target))) {
            resourcesDropdown.classList.remove('active');
            if (resourcesBtn && resourcesBtn.querySelector('.dropdown-icon')) resourcesBtn.querySelector('.dropdown-icon').classList.remove('open');
        }
        const toolsDropdown = document.getElementById('toolsDropdown');
        const toolsBtn = document.getElementById('toolsDropdownBtn');
        if (toolsDropdown && toolsDropdown.classList.contains('active') && !toolsDropdown.contains(e.target) && !toolsBtn.contains(e.target)) {
            toolsDropdown.classList.remove('active');
            if (toolsBtn.querySelector('.dropdown-icon')) toolsBtn.querySelector('.dropdown-icon').classList.remove('open');
        }

        const userProfileContainer = document.querySelector('.user-profile-container');
        const userHoverCard = document.querySelector('.user-hover-card');
        if (userProfileContainer && userHoverCard && userHoverCard.classList.contains('show')) {
            if (!userProfileContainer.contains(e.target)) {
                userHoverCard.classList.remove('show');
            }
        }
    });
}

// Optimal Custom Dropdown Implementation
function initCustomSelects() {
    const selectorIds = [
        'sortBySelect', 'sortBySelectMobile', 'locationSelect', 'jobTypeSelect',
        'companyTypeFilterDesktop', 'companyTypeFilterMobile',
        'industryTypeFilterDesktop', 'industryTypeFilterMobile',
        'firmTypeFilterDesktop', 'firmTypeFilterMobile'
    ];

    // Close dropdowns on outside click
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.custom-select-wrapper')) {
            document.querySelectorAll('.custom-select-wrapper.open').forEach(wrapper => {
                wrapper.classList.remove('open');
                const opts = wrapper.querySelector('.custom-options');
                if (opts) {
                    opts.style.opacity = '0';
                    setTimeout(() => opts.style.display = 'none', 200);
                }
            });
        }
    });

    selectorIds.forEach(id => {
        const select = document.getElementById(id);
        if (!select) return;

        // Ensure we don't double-wrap if re-run
        if (select.parentNode.classList.contains('custom-select-wrapper')) return;

        // Create Custom UI
        const wrapper = document.createElement('div');
        wrapper.className = 'custom-select-wrapper';

        const trigger = document.createElement('div');
        trigger.className = 'custom-select-trigger';
        trigger.innerHTML = `<span>${select.options[select.selectedIndex]?.text || 'Select'}</span><div class="custom-arrow"></div>`;

        const optionsList = document.createElement('div');
        optionsList.className = 'custom-options';

        // Function to rebuild options
        const buildOptions = () => {
            optionsList.innerHTML = '';
            Array.from(select.options).forEach(opt => {
                const div = document.createElement('div');
                div.className = `custom-option ${opt.selected ? 'selected' : ''}`;
                div.textContent = opt.text;
                div.dataset.value = opt.value;
                div.addEventListener('click', (e) => {
                    e.stopPropagation();
                    select.value = opt.value;
                    trigger.querySelector('span').textContent = opt.text;
                    wrapper.classList.remove('open');
                    optionsList.style.display = 'none'; // Instant hide

                    // Visual update
                    optionsList.querySelectorAll('.custom-option').forEach(o => o.classList.remove('selected'));
                    div.classList.add('selected');

                    // Trigger native event
                    select.dispatchEvent(new Event('change'));
                });
                optionsList.appendChild(div);
            });
        };

        // Initial build
        buildOptions();

        // Assemble
        select.style.display = 'none';
        select.parentNode.insertBefore(wrapper, select);
        wrapper.appendChild(select); // Move select inside to keep DOM clean-ish
        wrapper.appendChild(trigger);
        wrapper.appendChild(optionsList);

        // Toggle Event
        trigger.addEventListener('click', () => {
            const isOpen = wrapper.classList.contains('open');
            // Close others
            document.querySelectorAll('.custom-select-wrapper.open').forEach(w => {
                if (w !== wrapper) {
                    w.classList.remove('open');
                    w.querySelector('.custom-options').style.display = 'none';
                }
            });

            if (!isOpen) {
                wrapper.classList.add('open');
                optionsList.style.display = 'block';
                // Trigger reflow
                optionsList.offsetHeight;
                optionsList.style.opacity = '1';
            } else {
                wrapper.classList.remove('open');
                optionsList.style.opacity = '0';
                setTimeout(() => optionsList.style.display = 'none', 200);
            }
        });

        // REACTIVITY: Watch for Native Changes (JS updates, Resets)
        // 1. MutationObserver for option changes (dynamic loading)
        const observer = new MutationObserver(() => {
            buildOptions();
            const sel = select.options[select.selectedIndex];
            if (sel) trigger.querySelector('span').textContent = sel.text;
        });
        observer.observe(select, { childList: true, subtree: true });

        // 2. Intercept programmatic .value changes (e.g. Reset Button)
        const descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
        Object.defineProperty(select, 'value', {
            get: function () { return descriptor.get.call(this); },
            set: function (val) {
                descriptor.set.call(this, val);
                // Update UI
                const sel = this.options[this.selectedIndex];
                if (sel) {
                    trigger.querySelector('span').textContent = sel.text;
                    optionsList.querySelectorAll('.custom-option').forEach(o => {
                        o.classList.toggle('selected', o.dataset.value === val);
                    });
                }
            }
        });

        // 3. Listen for internal value changes (standard change event)
        select.addEventListener('change', () => {
            const sel = select.options[select.selectedIndex];
            if (sel) {
                trigger.querySelector('span').textContent = sel.text;
                optionsList.querySelectorAll('.custom-option').forEach(o => {
                    o.classList.toggle('selected', o.dataset.value === select.value);
                });
            }
        });
    });
}

function setupInfiniteScroll() {
    const sentinel = document.getElementById('sentinel');
    if (!sentinel) return;

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting && hasMoreData && !isFetching) {
                fetchJobs();
            }
        });
    }, {
        root: null,
        rootMargin: '200px', // Load before user reaches the very bottom
        threshold: 0.1
    });

    observer.observe(sentinel);
}

async function initializePage() {
    dom.jobsContainer = document.getElementById('jobs');
    dom.loader = document.getElementById('loader');
    dom.modalOverlay = document.getElementById('modal');
    dom.modalBody = document.getElementById('modal-body-content');
    dom.modalCloseBtn = document.getElementById('modalCloseBtn');
    dom.searchInputMobile = document.getElementById('searchInputMobile');
    dom.searchInputDesktop = document.getElementById('searchFilterDesktop');
    dom.dv2TopSearchInput = document.getElementById('dv2TopSearchInput');
    dom.dv2TopSearchBtn = document.getElementById('dv2TopSearchBtn');
    dom.sortBySelect = document.getElementById('sortBySelect');
    dom.sortBySelectMobile = document.getElementById('sortBySelectMobile');
    // dom.loadMoreButton = document.getElementById('loadMore'); // Removed
    dom.activeFiltersDisplay = document.getElementById('active-filters-display');
    dom.menuButton = document.getElementById('menuButton');
    dom.expandedMenu = document.getElementById('expandedMenu');
    dom.menuCloseBtn = document.getElementById('menuCloseBtn');
    dom.authButtonsContainer = document.querySelector('.auth-buttons-container');
    dom.salaryFilterDesktop = document.getElementById('salaryFilterDesktop');
    dom.companyTypeFilterDesktop = document.getElementById('companyTypeFilterDesktop');
    dom.industryTypeFilterDesktop = document.getElementById('industryTypeFilterDesktop');
    dom.firmTypeFilterDesktop = document.getElementById('firmTypeFilterDesktop');
    dom.locationPillsDesktop = document.getElementById('locationPillsDesktop');
    dom.categoryPillsDesktop = document.getElementById('categoryPillsDesktop');
    dom.desktopResetBtn = document.getElementById('desktopResetBtn');
    dom.openFilterModalBtn = document.getElementById('open-filter-modal-btn');
    dom.filterModalOverlay = document.getElementById('filterModalOverlay');
    dom.closeFilterModalBtn = document.getElementById('closeFilterModalBtn');
    dom.applyFiltersBtn = document.getElementById('applyFiltersBtn');
    dom.mobileResetBtn = document.getElementById('mobileResetBtn');
    dom.salaryFilterMobile = document.getElementById('salaryFilterMobile');
    dom.companyTypeFilterMobile = document.getElementById('companyTypeFilterMobile');
    dom.industryTypeFilterMobile = document.getElementById('industryTypeFilterMobile');
    dom.firmTypeFilterMobile = document.getElementById('firmTypeFilterMobile');
    dom.locationPillsMobile = document.getElementById('locationPillsMobile');
    dom.categoryPillsMobile = document.getElementById('categoryPillsMobile');
    dom.notificationsBtn = document.getElementById('notificationsBtn');
    dom.notificationPopup = document.getElementById('notificationPopup');
    dom.closeNotificationPopup = document.getElementById('closeNotificationPopup');
    dom.notificationStatusEl = document.getElementById('notificationStatus');
    dom.notificationBadge = document.getElementById('notificationBadge');
    dom.topicAllCheckbox = document.getElementById('topic-all');
    dom.topicSelectionArea = document.getElementById('topic-selection-area');
    dom.permissionStatusDiv = document.getElementById('notification-permission-status');
    dom.enableNotificationsBtn = document.getElementById('enable-notifications-btn');
    dom.subscribedTopicsListEl = document.getElementById('subscribedTopicsList');
    dom.locationSelectEl = document.getElementById('locationSelect');
    dom.jobTypeSelectEl = document.getElementById('jobTypeSelect');
    dom.subscribeBtnEl = document.getElementById('subscribeBtn');
    dom.specificSubscriptionForm = document.getElementById('specific-subscription-form');

    setActivePortalTab();
    initCustomSelects();

    const session = await checkAuth();
    // Wait for the server-backed profile cache before rendering the account
    // widget so it cannot briefly (or permanently) show an older name.
    if (session && profileHydrationPromise) {
        await profileHydrationPromise;
    }
    updateHeaderAuth(session);

    if (session) {
        localStorage.removeItem('portalVisitCount');
        await initializeUserFeatures();

        // Onboarding Check: Ensure looking_for details are completed
        let profile = profileHydrationPromise ? await profileHydrationPromise : null;
        const cached = localStorage.getItem('userProfileData');
        if (!profile && cached) {
            try { profile = JSON.parse(cached); } catch (e) { }
        }
        if (!profile && !profileHydrationPromise) {
            profile = await fetchAndCacheProfileData();
        }

        // The old 4-option "What are you looking for?" questionnaire is retired (8 Nov 2026). New accounts are asked by
        // the required portal popup (scripts/career-profile.js), which also fills looking_for; nobody else is asked.
        const newSignup = Boolean(currentSession?.user?.user_metadata?.msc_signup_consent);
        if (profile?.looking_for || newSignup) {
            // User has a default portal set — redirect if arriving from an external link/bookmark
            const lookingForToPreference = {
                'CA Industrial Training Default': 'industrial',
                'CA Articleship': 'articleship',
                'CA Fresher': 'fresher_fresher',
                'Semi Qualified CA': 'semi_fresher'
            };
            const pref = getJobPreference() || lookingForToPreference[profile?.looking_for];
            if (pref) {
                redirectToPreferredPortal(pref);
            }
        }
    } else {
        // Track visits for unlogged users
        let visitCount = parseInt(localStorage.getItem('portalVisitCount') || '0');
        visitCount++;
        localStorage.setItem('portalVisitCount', visitCount);

        if (visitCount === 3) {
            showToast("Create a free account to keep browsing jobs, get vacancy alerts, and access exclusive career tools.", "info");
        } else if (visitCount >= 5) {
            const overlay = document.getElementById('loginPromptOverlay');
            if (overlay) {
                overlay.style.display = 'flex';
                document.body.style.overflow = 'hidden'; // Prevent browsing jobs
            }
        }
    }

    if (currentTable === 'Fresher Jobs') {
        state.experience = 'Freshers';
    }

    await fetchFilterOptions();

    populateSalaryFilter();
    setupEventListeners();
    syncFiltersUI();
    setupInfiniteScroll(); // Initialize infinite scroll

    await Promise.all([fetchJobs(), loadBanners()]);

    // Check if a shared job link was opened
    checkAndOpenSharedJob();

    populateNotificationDropdowns();
    updateNotificationBadge();
    if (Notification.permission === 'granted' || window.flutter_app.isReady) {
        initializeFCM();
    }
    renderProfileCompletionBanner();
    dv2Init();
}

function checkAndOpenSharedJob() {
    const urlParams = new URLSearchParams(window.location.search);
    const jobId = urlParams.get('id');
    const jobType = urlParams.get('type');

    if (jobId) {
        // Set proper table based on type
        if (jobType) {
            const cleanType = jobType.toLowerCase();
            if (cleanType === 'semi') currentTable = 'Semi Qualified Jobs';
            else if (cleanType === 'fresher') currentTable = 'Fresher Jobs';
            else if (cleanType === 'articleship') currentTable = 'Articleship Jobs';
            else if (cleanType === 'industrial') currentTable = 'Industrial Training Job Portal';
        }

        // Fetch and open the specific job
        fetchSharedJob(jobId);

        // Clean URL without reloading
        window.history.replaceState({}, '', window.location.pathname);
    }
}

// Fetch a specific shared job and open modal
async function fetchSharedJob(jobId) {
    try {
        // A shared link to a hidden vacancy opens nothing.
        const { data, error } = await runPublicJobSelect(cols => {
            let query = excludeHidden(supabaseClient
                .from(currentTable)
                .select(cols));
            // Semi-qualified job URLs carry only the first 8 characters of the job's UUID.
            if (currentTable === 'Semi Qualified Jobs' && /^[0-9a-f]{8}$/i.test(jobId)) {
                const prefix = jobId.toLowerCase();
                query = query
                    .gte('id', `${prefix}-0000-0000-0000-000000000000`)
                    .lte('id', `${prefix}-ffff-ffff-ffff-ffffffffffff`)
                    .order('Created_At', { ascending: false })
                    .limit(1);
            } else {
                query = query.eq('id', jobId);
            }
            return query.maybeSingle();
        });

        if (!error && data) {
            setTimeout(() => showModal(data), 300);
        }
    } catch (err) {
        console.error('Failed to fetch shared job:', err);
    }
}

document.addEventListener('DOMContentLoaded', initializePage);

// Handle explicit portal nav navigation flag
document.addEventListener('DOMContentLoaded', () => {
    const handlePortalClick = (e) => {
        const tabLink = e.target.closest('.portal-nav-bar .footer-tab, .site-footer-nav .footer-tab');
        if (tabLink) {
            sessionStorage.setItem('explicitPortalNav', 'true');
        }
    };
    document.addEventListener('click', handlePortalClick);
});

// Update portal nav scroll fade indicator (mobile only)
document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('.portal-nav-bar');
    if (!nav) return;
    const updateMask = () => {
        if (window.innerWidth > 768) {
            nav.style.webkitMaskImage = '';
            nav.style.maskImage = '';
            return;
        }
        const atEnd = nav.scrollLeft + nav.clientWidth >= nav.scrollWidth - 4;
        nav.style.webkitMaskImage = atEnd
            ? 'none'
            : 'linear-gradient(to right, black 75%, transparent 100%)';
        nav.style.maskImage = nav.style.webkitMaskImage;
    };
    nav.addEventListener('scroll', updateMask, { passive: true });
    window.addEventListener('resize', updateMask, { passive: true });
    updateMask();
});

// Check for new user signup and show resume prompt
document.addEventListener('DOMContentLoaded', async () => {
    const isNewUser = localStorage.getItem('newUserSignup');
    const hasResume = localStorage.getItem('userCVText');

    if (isNewUser === 'true') {
        const session = currentSession || (await supabaseClient.auth.getSession()).data.session;
        if (profileHydrationPromise) await profileHydrationPromise;
        const onboardingDismissed = window.MSCProfileState?.wasOnboardingDismissed(session?.user?.email);

        if (session && !hasResume && !onboardingDismissed) {
            setTimeout(() => {
                const modal = document.getElementById('resumePromptModal');
                if (modal) {
                    let roleType = 'Industrial Trainees/Article Assistants/CA Freshers/Experienced CA/Semi Qualified CA';
                    const cachedProfile = localStorage.getItem('userProfileData');
                    let profile = null;
                    if (cachedProfile) {
                        try { profile = JSON.parse(cachedProfile); } catch (e) { }
                    }
                    const jobPref = localStorage.getItem('userJobPreference');
                    const lookingFor = profile?.looking_for;

                    if (jobPref === 'industrial' || lookingFor === 'CA Industrial Training Default') {
                        roleType = 'Industrial Trainees';
                    } else if (jobPref === 'articleship' || lookingFor === 'CA Articleship') {
                        roleType = 'Article Assistants';
                    } else if (jobPref === 'fresher_fresher') {
                        roleType = 'CA Freshers';
                    } else if (jobPref === 'fresher_experienced') {
                        roleType = 'Experienced CA';
                    } else if (lookingFor === 'CA Fresher') {
                        roleType = 'CA Freshers';
                    } else if (jobPref === 'semi_fresher' || jobPref === 'semi_experienced' || lookingFor === 'Semi Qualified CA') {
                        roleType = 'Semi Qualified CA';
                    } else {
                        const path = window.location.pathname;
                        if (path.includes('/articleship')) roleType = 'Article Assistants';
                        else if (path.toLowerCase().includes('/experienced-ca')) roleType = 'Experienced CA';
                        else if (path.includes('/fresher')) roleType = 'CA Freshers';
                        else if (path.includes('/semi-qualified')) roleType = 'Semi Qualified CA';
                        else roleType = 'Industrial Trainees';
                    }

                    const titleEl = document.getElementById('resumePromptTitle');
                    const descEl = document.getElementById('resumePromptDesc');
                    const roleTypeEl = document.getElementById('resumePromptRoleType');

                    if (titleEl) titleEl.textContent = 'Complete your MSC Profile';
                    if (roleTypeEl) {
                        roleTypeEl.textContent = roleType;
                    } else if (descEl) {
                        descEl.innerHTML = `Complete your MSC Profile and get discovered by 1000+ recruiters hiring for <strong>${roleType}</strong>.`;
                    }
                    modal.style.display = 'flex';
                }
            }, 1000);
        }

        localStorage.removeItem('newUserSignup');
        localStorage.removeItem('newUserEmail');
    }
});

document.getElementById('skipResumePrompt')?.addEventListener('click', () => {
    const modal = document.getElementById('resumePromptModal');
    if (modal) modal.style.display = 'none';
    window.MSCProfileState?.setOnboardingDismissed(currentSession?.user?.email);
});

document.getElementById('resumePromptModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'resumePromptModal') {
        const modal = document.getElementById('resumePromptModal');
        if (modal) modal.style.display = 'none';
        window.MSCProfileState?.setOnboardingDismissed(currentSession?.user?.email);
    }
});

// =================== DPDP CONSENT CHECK ===================
const DPDP_CONSENT_TEXT = 'I consent to My Student Club sharing my CV and complete profile details with potential companies and recruiters for job-matching purposes.';

function getOrInjectConsentModal() {
    let modal = document.getElementById('cvConsentPromptModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'cvConsentPromptModal';
        modal.className = 'modal-overlay-container';
        modal.style.cssText = 'display: none; z-index: 2004;';
        modal.innerHTML = `
    <div class="modal-dialog" style="max-width: 460px;">
      <div style="padding: 2rem; text-align: center;">
        <div style="width: 64px; height: 64px; border-radius: 50%; background: linear-gradient(135deg, #D1FAE5, #ECFDF5); display: flex; align-items: center; justify-content: center; margin: 0 auto 1.25rem;">
          <i class="fas fa-shield-alt" style="font-size: 1.75rem; color: #16A34A;"></i>
        </div>
        <h3 style="font-size: 1.25rem; font-weight: 700; color: #1f2937; margin-bottom: 0.5rem;">Your CV Data Consent</h3>
        <p style="color: #6b7280; margin-bottom: 0.25rem; line-height: 1.6; font-size: 0.92rem;">
          Under India's <strong>Digital Personal Data Protection Act, 2023</strong>, we need your explicit permission to share your CV with employers.
        </p>
        <div style="background: #F9FAFB; border: 1px solid #E5E7EB; border-radius: 10px; padding: 1rem; margin: 1.25rem 0; text-align: left;">
          <p style="color: #374151; font-size: 0.88rem; line-height: 1.6; margin: 0;">
            <i class="fas fa-quote-left" style="color: #16A34A; margin-right: 0.3rem; font-size: 0.7rem;"></i>
            I consent to My Student Club sharing my CV and complete profile details with potential companies and recruiters for job-matching purposes.
            <i class="fas fa-quote-right" style="color: #16A34A; margin-left: 0.3rem; font-size: 0.7rem;"></i>
          </p>
        </div>
        <button id="cvConsentAcceptBtn" class="btn btn-primary"
          style="width: 100%; padding: 0.875rem; font-size: 1rem; margin-bottom: 0.75rem; background: linear-gradient(135deg, #16A34A, #15803D); border-color: #16A34A;">
          <i class="fas fa-check-circle"></i>&nbsp; I Agree — Share My CV
        </button>
        <button id="cvConsentDeclineBtn"
          style="background: none; border: none; color: #6b7280; cursor: pointer; font-size: 0.85rem; padding: 0.5rem; transition: color 0.2s;">
          No thanks — take me to my profile
        </button>
        <p style="color: #9CA3AF; font-size: 0.75rem; margin-top: 0.75rem; line-height: 1.5;">
          You can withdraw consent at any time from your <a href="/profile.html" style="color: #457EFF;">profile page</a>.
          <a href="/privacy-policy.html" target="_blank" style="color: #457EFF;">Read our Privacy Policy</a>.
        </p>
      </div>
    </div>`;
        document.body.appendChild(modal);
    }
    bindConsentModalButtons();
    return modal;
}

function bindConsentModalButtons() {
    const acceptBtn = document.getElementById('cvConsentAcceptBtn');
    if (acceptBtn && !acceptBtn.dataset.bound) {
        acceptBtn.dataset.bound = 'true';
        acceptBtn.addEventListener('click', async () => {
            console.log("DEBUG: cvConsentAcceptBtn clicked!");
            const modal = document.getElementById('cvConsentPromptModal');
            if (modal) modal.style.display = 'none';
            sessionStorage.setItem('cvConsentDismissed', 'true');
            localStorage.setItem('cvConsentDismissed', 'true');
            showToast('Syncing your CV to cloud...', 'info');
            try {
                const now = new Date().toISOString();
                // Save consent record immediately
                await supabaseClient.from('consentform').upsert({
                    user_id: currentSession.user.id,
                    cv_sharing_consent: true,
                    consent_text: DPDP_CONSENT_TEXT,
                    consented_at: now,
                    withdrawn_at: null,
                    user_agent: navigator.userAgent,
                    updated_at: now
                }, { onConflict: 'user_id' });

                const syncSuccess = await checkAndSyncCVBackground();
                if (syncSuccess) {
                    showToast('Thank you! Your CV has been backed up and your consent has been recorded.', 'success');
                } else {
                    showToast('Consent recorded successfully! Note: CV background sync will complete on your next profile save.', 'info', 6000);
                }
            } catch (e) {
                console.error('Failed to save consent:', e);
                showToast('Could not save consent. Please try again from your profile.', 'error');
            }
        });
    }

    const declineBtn = document.getElementById('cvConsentDeclineBtn');
    if (declineBtn && !declineBtn.dataset.bound) {
        declineBtn.dataset.bound = 'true';
        declineBtn.addEventListener('click', async () => {
            const modal = document.getElementById('cvConsentPromptModal');
            if (modal) modal.style.display = 'none';
            sessionStorage.setItem('cvConsentDismissed', 'true');
            localStorage.setItem('cvConsentDismissed', 'true');

            if (currentSession && currentSession.user) {
                try {
                    const now = new Date().toISOString();
                    await supabaseClient.from('consentform').upsert({
                        user_id: currentSession.user.id,
                        cv_sharing_consent: false,
                        consent_text: DPDP_CONSENT_TEXT,
                        consented_at: null,
                        withdrawn_at: now,
                        user_agent: navigator.userAgent,
                        updated_at: now
                    }, { onConflict: 'user_id' });
                } catch (e) {
                    console.error('Failed to record consent decline:', e);
                }
            }

            window.location.href = '/profile.html';
        });
    }
}

async function checkAndPromptConsent() {
    if (!currentSession) return;
    if (sessionStorage.getItem('cvConsentDismissed') === 'true' || localStorage.getItem('cvConsentDismissed') === 'true') {
        return;
    }
    const hasCV = localStorage.getItem('userCVText');
    if (!hasCV) return; // No CV uploaded, no consent needed

    try {
        const { data } = await supabaseClient
            .from('consentform')
            .select('cv_sharing_consent')
            .eq('user_id', currentSession.user.id)
            .maybeSingle();

        // Only prompt if no record exists in consentform table (data is null)
        // If data exists (whether cv_sharing_consent is true or false), the user has already responded/consented/declined.
        if (!data) {
            const path = window.location.pathname;
            if (path === '/' || path === '/index.html' || path.includes('/articleship') || path.includes('/fresher') || path.includes('/semi-qualified') || path.includes('/experienced')) {
                setTimeout(() => {
                    const modal = getOrInjectConsentModal();
                    if (modal) modal.style.display = 'flex';
                }, 1500);
            }
        }
    } catch (e) {
        console.log('Consent check:', e);
    }
}

// Trigger consent check and register listeners after page loads
document.addEventListener('DOMContentLoaded', () => {
    bindConsentModalButtons();
    setTimeout(() => checkAndPromptConsent(), 2000);
});

const JOB_PREFERENCE_KEY = 'userJobPreference';

// Map preference values to redirect URLs
const PREFERENCE_REDIRECT_MAP = {
    'industrial': '/',
    'articleship': '/ca-articleship-opportunities',
    'fresher_fresher': '/ca-fresher-jobs',
    'fresher_experienced': '/experienced-ca-jobs',
    'semi_fresher': '/semi-qualified-ca-jobs',
    'semi_experienced': '/semi-qualified-ca-jobs'
};

function getCurrentPagePreference() {
    const path = window.location.pathname;
    if (path.includes('/articleship')) return 'articleship';
    if (path.toLowerCase().includes('/experienced-ca')) return 'fresher_experienced';
    if (path.includes('/fresher')) return 'fresher_fresher';
    if (path.includes('/semi-qualified')) return state.experience === 'Experienced' ? 'semi_experienced' : 'semi_fresher';
    return 'industrial';
}

// Get saved job preference
function getJobPreference() {
    return localStorage.getItem(JOB_PREFERENCE_KEY);
}

// Save job preference
async function saveJobPreference(preference) {
    localStorage.setItem(JOB_PREFERENCE_KEY, preference);

    // Also save to Supabase profile if logged in
    if (currentSession?.user?.id) {
        try {
            const { data: existingProfile } = await supabaseClient
                .from('profiles')
                .select('profile')
                .eq('uuid', currentSession.user.id)
                .maybeSingle();

            const profileData = existingProfile?.profile || {};
            profileData.job_preference = preference;
            if (!profileData.email && currentSession.user.email) profileData.email = currentSession.user.email;

            await supabaseClient.from('profiles').upsert({
                uuid: currentSession.user.id,
                profile: profileData,
                updated_at: new Date().toISOString()
            });
        } catch (e) {
            console.log('Could not save preference to profile:', e);
        }
    }
}

// Auto-subscribe a student to their matching job-category topic ("{Type}-all") the
// first time they set a job preference, so batched job notifications actually reach
// them without requiring them to find the manual subscribe UI first.
//
// "First time" check: call this ONLY from the onboarding segment modal's submit
// handler (see its one call site below). That modal is only ever shown when
// `!profile.looking_for` (see the auth-state-change handler), i.e. the student has
// never completed career intake before — so every save reachable from there is a
// first-time save, never a later edit. As a second, independent safeguard against
// duplicate subscribes (e.g. a user who already subscribed manually, or a modal
// shown twice), this also skips subscribing if the topic is already subscribed.
//
// The modal's submit button click is a real user gesture, so it's a legitimate
// moment to ask for browser notification permission here (same call the manual
// "Enable Notifications" button makes) rather than silently giving up when
// permission hasn't been granted yet, which is what happened before this. If the
// student denies it (or we're inside the Flutter WebView, where permission is the
// native app's job, not the browser's), this just skips subscribing — it never
// blocks or fails the job-preference save itself, which has already completed by
// the time this runs.
async function autoSubscribeToJobCategoryTopic(preference) {
    const jobType = String(preference || '').split('_')[0];
    const topic = getTypeWideTopicForJobType(jobType);
    if (!topic || getSubscribedTopics().includes(topic)) return;
    try {
        if (!window.flutter_app.isReady && Notification.permission === 'default') {
            const permission = await Notification.requestPermission();
            updatePermissionStatusUI();
            if (permission === 'granted') await initializeFCM();
        }
        await subscribeToTopic(topic);
    } catch (err) {
        console.warn('Auto-subscribe to job category topic failed:', err);
    }
}

// Fetch and cache user profile data from Supabase on login
async function fetchAndCacheProfileData() {
    if (!currentSession?.user?.id) return null;

    try {
        const hydrated = await window.MSCProfileState.hydrateProfileFromSupabase(supabaseClient, currentSession.user);
        const data = hydrated.data;

        if (data) {
            const profileObj = hydrated.profile || data.profile || {};
            console.log("DEBUG fetchAndCacheProfileData:", {
                ocr_cv_length: data.ocr_cv ? data.ocr_cv.length : null,
                profileObj_cv_cloud_synced: profileObj.cv_cloud_synced
            });
            if (data.ocr_cv) {
                localStorage.setItem('userCVText', data.ocr_cv);
                if (profileObj.cv_cloud_synced) {
                    console.log("DEBUG: Calling setCloudSyncFlag()");
                    setCloudSyncFlag();
                } else {
                    console.log("DEBUG: Calling clearCloudSyncFlag() because cv_cloud_synced is falsy");
                    clearCloudSyncFlag();
                }
            } else {
                console.log("DEBUG: Calling clearCloudSyncFlag() because ocr_cv is empty");
                clearCloudSyncFlag();
            }
            // Inject dedicated columns to local cached profile representation
            profileObj.looking_for = data.looking_for;
            profileObj.articleship_1yr_end_date = data.articleship_1yr_end_date;
            profileObj.ca_inter_attempt = data.ca_inter_attempt;
            profileObj.ca_final_attempt = data.ca_final_attempt;
            profileObj.years_of_experience = data.years_of_experience;

            window.MSCProfileState.cacheProfile(profileObj, currentSession.user.id);

            if (profileObj.job_preference) {
                localStorage.setItem(JOB_PREFERENCE_KEY, profileObj.job_preference);
            }

            if (profileObj.notification_subscriptions && Array.isArray(profileObj.notification_subscriptions)) {
                localStorage.setItem('subscribedTopics', JSON.stringify(profileObj.notification_subscriptions));
                if (currentFcmToken && !(window.flutter_app && window.flutter_app.isReady)) {
                    mscReconcileTopics(currentFcmToken, profileObj.notification_subscriptions, false).catch(() => {});
                }
                updateNotificationBadge();
            }

            renderProfileCompletionBanner();
            return profileObj;
        }
    } catch (e) {
        console.log('Could not fetch profile data:', e);
    }
    return null;
}

// Load job preference from profile if not in localStorage
async function loadJobPreferenceFromProfile() {
    if (getJobPreference()) return getJobPreference();

    if (currentSession?.user?.id) {
        try {
            const cachedProfile = localStorage.getItem('userProfileData');
            if (cachedProfile) {
                const profile = JSON.parse(cachedProfile);
                if (profile.job_preference) {
                    localStorage.setItem(JOB_PREFERENCE_KEY, profile.job_preference);
                    return profile.job_preference;
                }
            }

            const profile = await fetchAndCacheProfileData();
            if (profile?.job_preference) {
                return profile.job_preference;
            }
        } catch (e) {
            console.log('Could not load preference from profile:', e);
        }
    }
    return null;
}

// Redirect to preferred portal if not already on it
function redirectToPreferredPortal(preference) {
    if (sessionStorage.getItem('explicitPortalNav') === 'true') {
        return false;
    }

    const currentPref = getCurrentPagePreference();
    const targetUrl = PREFERENCE_REDIRECT_MAP[preference];

    if (currentPref === preference) return false;

    // Skip auto-redirect when running inside Flutter WebView app
    if (window.flutter_app?.isReady) {
        return false;
    }

    const referrer = document.referrer;
    if (referrer) {
        try {
            const referrerUrl = new URL(referrer);
            const currentHost = window.location.hostname;
            if (referrerUrl.hostname === currentHost) {
                return false;
            }
        } catch (e) {
            // Invalid referrer URL, continue with redirect logic
        }
    }

    // For fresher variants, check if we're on fresher page
    if ((preference === 'fresher_fresher' || preference === 'fresher_experienced') &&
        (currentPref === 'fresher_fresher' || currentPref === 'fresher_experienced')) {
        // We're on fresher page, just need to set experience filter
        if (preference === 'fresher_experienced') {
            state.experience = 'Experienced';
        } else {
            state.experience = 'Freshers';
        }
        syncFiltersUI();
        resetAndFetch();
        return false;
    }

    if ((preference === 'semi_fresher' || preference === 'semi_experienced') &&
        (currentPref === 'semi_fresher' || currentPref === 'semi_experienced')) {
        if (preference === 'semi_experienced') {
            state.experience = 'Experienced';
        } else {
            state.experience = 'Freshers';
        }
        syncFiltersUI();
        resetAndFetch();
        return false;
    }

    if (targetUrl) {
        window.location.href = targetUrl;
        return true;
    }
    return false;
}


function isCloudSynced() {
    return localStorage.getItem('cv_cloud_synced') === 'true' ||
        document.cookie.split(';').some(c => c.trim().startsWith('cv_cloud_synced=true'));
}

function setCloudSyncFlag() {
    localStorage.setItem('cv_cloud_synced', 'true');
    localStorage.setItem('cv_images_synced', 'true');
    document.cookie = "cv_cloud_synced=true; max-age=31536000; path=/";
}

function clearCloudSyncFlag() {
    localStorage.removeItem('cv_cloud_synced');
    localStorage.removeItem('cv_images_synced');
    document.cookie = "cv_cloud_synced=; Max-Age=0; path=/";
}

async function checkAndSyncCVBackground() {
    if (!currentSession) return false;

    // Check if we have cached CV data to sync
    const userCVImages = localStorage.getItem('userCVImages');
    let userCVText = localStorage.getItem('userCVText');

    console.log("DEBUG checkAndSyncCVBackground:", {
        userCVImages_exists: !!userCVImages,
        isCloudSynced: isCloudSynced()
    });

    // If we have local images but they haven't been successfully synced yet during this user's lifecycle,
    // we upload them regardless of general cloud synced status (since they could be missing in the bucket)
    if (userCVImages) {
        if (localStorage.getItem('cv_images_synced') === 'true') {
            return true; // Already synced this local file
        }
    } else {
        // No local images, fallback to checking general cloud sync
        if (isCloudSynced()) {
            console.log("DEBUG: checkAndSyncCVBackground returning true because isCloudSynced is true");
            return true;
        }
        console.log("DEBUG: checkAndSyncCVBackground returning false because isCloudSynced is false");
        return false; // Nothing to sync
    }

    try {
        console.log("Background Sync: Uploading cached CV to storer...");
        const images = JSON.parse(userCVImages);

        const payload = {
            user_id: currentSession.user.id,
            images: images,
            pdf_text: userCVText || ""
        };

        const response = await fetch(WORKER_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            clearCloudSyncFlag();
            return false;
        }

        const data = await response.json();

        if (data.ok && data.response) {
            if (data.uploaded) {
                let finalOcrText = userCVText || "";
                if (data.ocr_text) {
                    finalOcrText = data.ocr_text;
                    localStorage.setItem('userCVText', finalOcrText);
                }

                // Get cached profile and update cv_cloud_synced
                const cachedProfile = localStorage.getItem('userProfileData');
                let profileObj = {};
                if (cachedProfile) {
                    try {
                        profileObj = JSON.parse(cachedProfile);
                    } catch (e) { }
                }
                profileObj.cv_cloud_synced = true;
                if (!profileObj.email && currentSession.user.email) profileObj.email = currentSession.user.email;
                localStorage.setItem('userProfileData', JSON.stringify(profileObj));

                // Update Supabase
                await supabaseClient.from('profiles').upsert({
                    uuid: currentSession.user.id,
                    profile: profileObj,
                    ocr_cv: finalOcrText,
                    updated_at: new Date().toISOString()
                });

                setCloudSyncFlag();
                console.log("Background Sync: Complete.");
                return true;
            } else {
                console.error("Background Sync: Worker returned uploaded=false", data.storage_error);
                clearCloudSyncFlag();
                return false;
            }
        } else {
            clearCloudSyncFlag();
            return false;
        }
    } catch (e) {
        console.error("Background Sync Failed:", e);
        clearCloudSyncFlag();
        return false;
    }
}


// Skip button handler - set industrial as default and redirect


// Check and handle job preference on page load
document.addEventListener('DOMContentLoaded', async () => {
    setTimeout(async () => {
        const preference = await loadJobPreferenceFromProfile();

        if (currentSession && preference) {
            if (preference === 'fresher_experienced' && currentTable === 'Fresher Jobs') {
                state.experience = 'Experienced';
                syncFiltersUI();
            } else if (preference === 'fresher_fresher' && currentTable === 'Fresher Jobs') {
                state.experience = 'Freshers';
                syncFiltersUI();
            } else if (preference === 'semi_experienced' && currentTable === 'Semi Qualified Jobs') {
                state.experience = 'Experienced';
                syncFiltersUI();
            } else if (preference === 'semi_fresher' && currentTable === 'Semi Qualified Jobs') {
                state.experience = 'Freshers';
                syncFiltersUI();
            }

            // redirectToPreferredPortal(preference);
        }

        initOnboardingSegmentForm();
    }, 500);
});

// ==========================================
// ONBOARDING QUESTIONNAIRE SEGMENT MODAL
// ==========================================

// Hide Onboarding Segment Modal with premium transition
function hideOnboardingSegmentModal() {
    const modal = document.getElementById('onboardingSegmentModal');
    if (modal) {
        modal.classList.remove('show-modal');
        setTimeout(() => {
            modal.style.display = 'none';
        }, 400);
    }
}

// Initialize Onboarding Segment form and interactive elements
function initOnboardingSegmentForm() {
    const form = document.getElementById('onboardingSegmentForm');
    if (!form) return;

    const cards = document.querySelectorAll('.onboarding-option-card');
    const selectedInput = document.getElementById('selectedLookingFor');

    const fields = {
        'CA Industrial Training Default': { element: document.getElementById('field-industrial') },
        'CA Articleship': { element: document.getElementById('field-articleship') },
        'CA Fresher': { element: document.getElementById('field-fresher') },
        'Semi Qualified CA': { element: document.getElementById('field-semi') }
    };

    function setFieldActive(key, isActive) {
        const { element } = fields[key];
        if (!element) return;
        element.classList.toggle('active', isActive);
        element.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]), select').forEach(el => {
            el.disabled = !isActive;
        });
    }

    // Initialise state
    const defaultVal = selectedInput.value;
    Object.keys(fields).forEach(key => setFieldActive(key, key === defaultVal));

    // Card Selection Click Handlers
    cards.forEach(card => {
        card.addEventListener('click', () => {
            const value = card.getAttribute('data-value');
            if (!value) return;
            cards.forEach(c => c.classList.remove('active'));
            card.classList.add('active');
            selectedInput.value = value;
            Object.keys(fields).forEach(key => setFieldActive(key, key === value));
        });
    });

    // Sync month+year selects → hidden attempt inputs
    function syncAttempt(monthId, yearId, clearedId, hiddenId, pickerRowId) {
        const monthEl = document.getElementById(monthId);
        const yearEl = document.getElementById(yearId);
        const clearedEl = document.getElementById(clearedId);
        const hiddenEl = document.getElementById(hiddenId);
        const rowEl = document.getElementById(pickerRowId);
        if (!monthEl || !yearEl || !clearedEl || !hiddenEl) return;

        function update() {
            const hasDate = monthEl.value && yearEl.value;
            if (clearedEl.checked) {
                rowEl.classList.add('cleared-active');
                const clearedLabel = clearedId === 'ca_inter_cleared' ? 'Cleared Both Groups' : 'Cleared';
                hiddenEl.value = hasDate ? `${monthEl.value} ${yearEl.value} (${clearedLabel})` : clearedLabel;
            } else {
                rowEl.classList.remove('cleared-active');
                hiddenEl.value = hasDate ? `${monthEl.value} ${yearEl.value}` : '';
            }
        }

        monthEl.addEventListener('change', update);
        yearEl.addEventListener('change', update);
        clearedEl.addEventListener('change', update);
    }

    syncAttempt('ca_final_attempt_month', 'ca_final_attempt_year', 'ca_final_cleared', 'ca_final_attempt', 'final-attempt-picker');

    // Date input validation helpers
    const dateInput = document.getElementById('articleship_1yr_end_date');

    function daysInMonth(month, year) {
        return new Date(year, month, 0).getDate();
    }

    function validateDateParts(d, m, y) {
        if (m < 1 || m > 12) return 'Month must be between 01 and 12.';
        if (d < 1 || d > daysInMonth(m, y)) return `Day must be between 01 and ${daysInMonth(m, y)} for that month.`;
        if (y < 2000 || y > 2100) return 'Year must be between 2000 and 2100.';
        return null;
    }

    if (dateInput) {
        dateInput.addEventListener('change', () => dateInput.setCustomValidity(''));
    }

    // Form submission sync to database
    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        if (!currentSession?.user?.id) {
            hideOnboardingSegmentModal();
            return;
        }

        const lookingFor = selectedInput.value;
        // type="date" value is YYYY-MM-DD or empty
        const articleshipDateRaw = document.getElementById('articleship_1yr_end_date').value;

        if (lookingFor === 'CA Industrial Training Default') {
            if (!articleshipDateRaw) {
                dateInput.setCustomValidity('Please select a date.');
                dateInput.reportValidity();
                dateInput.addEventListener('change', () => dateInput.setCustomValidity(''), { once: true });
                return;
            }
            const [yyyy, mm, dd] = articleshipDateRaw.split('-').map(Number);
            const dateErr = validateDateParts(dd, mm, yyyy);
            if (dateErr) {
                dateInput.setCustomValidity(dateErr);
                dateInput.reportValidity();
                dateInput.addEventListener('change', () => dateInput.setCustomValidity(''), { once: true });
                return;
            }
        }

        // Keep as YYYY-MM-DD for the database
        const articleshipDate = articleshipDateRaw || '';

        const earliestJoiningRaw = document.getElementById('articleship_earliest_joining')?.value || '';
        if (lookingFor === 'CA Articleship') {
            const joiningEl = document.getElementById('articleship_earliest_joining');
            if (!earliestJoiningRaw) {
                joiningEl.setCustomValidity('Please select your earliest joining date.');
                joiningEl.reportValidity();
                joiningEl.addEventListener('change', () => joiningEl.setCustomValidity(''), { once: true });
                return;
            }
            const [yyyy, mm, dd] = earliestJoiningRaw.split('-').map(Number);
            const joiningErr = validateDateParts(dd, mm, yyyy);
            if (joiningErr) {
                joiningEl.setCustomValidity(joiningErr);
                joiningEl.reportValidity();
                joiningEl.addEventListener('change', () => joiningEl.setCustomValidity(''), { once: true });
                return;
            }
        }

        const caFinalAttempt = document.getElementById('ca_final_attempt').value;
        const yearsOfExp = document.getElementById('years_of_experience').value;

        if (lookingFor === 'CA Fresher' && !caFinalAttempt) {
            const monthEl = document.getElementById('ca_final_attempt_month');
            monthEl.setCustomValidity('Please select both month and year, or tick Already Cleared.');
            monthEl.reportValidity();
            monthEl.addEventListener('change', () => monthEl.setCustomValidity(''), { once: true });
            return;
        }

        // Fetch current profile JSONB so we can merge without overwriting other fields
        const { data: existingRow } = await supabaseClient
            .from('profiles')
            .select('profile')
            .eq('uuid', currentSession.user.id)
            .maybeSingle();
        const mergedProfile = existingRow?.profile || {};
        if (lookingFor === 'CA Articleship') mergedProfile.articleship_earliest_joining_date = earliestJoiningRaw;
        if (lookingFor === 'CA Fresher') mergedProfile.fresher_years_of_experience = document.getElementById('fresher_years_of_experience').value;

        // Construct update object — only write the field for the chosen stage.
        // Do NOT null out other stages' fields; the user may switch stages later
        // and their previously saved data must be preserved.
        const updateData = {
            looking_for: lookingFor,
            profile: mergedProfile,
            updated_at: new Date().toISOString()
        };
        if (lookingFor === 'CA Industrial Training Default') updateData.articleship_1yr_end_date = articleshipDate || null;
        if (lookingFor === 'CA Fresher') updateData.ca_final_attempt = caFinalAttempt || null;
        if (lookingFor === 'Semi Qualified CA') updateData.years_of_experience = yearsOfExp || null;
        // ca_inter_attempt is managed by career-profile.js, never wiped here.

        const submitBtn = form.querySelector('.onboarding-submit-btn');
        const originalBtnText = submitBtn.innerHTML;
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span>Saving preferences...</span><i class="fas fa-spinner fa-spin"></i>';

        try {
            const { error } = await supabaseClient
                .from('profiles')
                .update(updateData)
                .eq('uuid', currentSession.user.id);

            if (error) throw error;

            // Sync with local cached object in localStorage
            const cached = localStorage.getItem('userProfileData');
            let profileObj = {};
            if (cached) {
                try { profileObj = JSON.parse(cached); } catch (_) { }
            }

            // Merge properties locally
            Object.assign(profileObj, updateData);
            localStorage.setItem('userProfileData', JSON.stringify(profileObj));

            // Hide the modal beautifully
            hideOnboardingSegmentModal();

            // Notify user
            if (typeof showToast === 'function') {
                showToast("Personalization complete! Enjoy your personalized feed.", "success");
            }

            // Map and trigger portal redirect for seamless preference alignment
            let prefMapping = {
                'CA Industrial Training Default': 'industrial',
                'CA Articleship': 'articleship',
                'CA Fresher': 'fresher_fresher',
                'Semi Qualified CA': 'semi_fresher'
            };
            const mappedPref = prefMapping[lookingFor];
            if (mappedPref) {
                await saveJobPreference(mappedPref);
                autoSubscribeToJobCategoryTopic(mappedPref);
                setTimeout(() => {
                    redirectToPreferredPortal(mappedPref);
                }, 1000);
            }

        } catch (err) {
            console.error("Failed to submit onboarding answers:", err);
            if (typeof showToast === 'function') {
                showToast("Failed to save preferences. Please try again.", "error");
            } else {
                alert("Failed to save preferences. Please try again.");
            }
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalBtnText;
        }
    });
}

// An MSC-posted job needs a CV that really reached storage (scripts/cv-on-file.js, Padam 25 Nov 2026). The answer is
// cached, so this is instant after the first check; unknown (offline) never blocks.
async function confirmCvOnFile() {
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();   // fresh token, not the page-load one
        await checkCvOnFile(session || currentSession);
    } catch (_) { /* unknown is never "missing" */ }
}

function calculateProfileCompletion() {
    if (!currentSession) return 0;
    return calculateSharedProfileCompletion(readCachedProfile(localStorage), localStorage);
}

function renderProfileCompletionBanner() {
    const existing = document.getElementById('profile-completion-banner');
    if (existing) {
        if (existing._observer) {
            existing._observer.disconnect();
        }
        existing.remove();
    }

    const percent = currentSession ? calculateProfileCompletion() : 0;

    const banner = document.createElement('div');
    banner.id = 'profile-completion-banner';
    banner.className = 'profile-completion-banner';
    banner.style.display = 'flex';

    const dismissedOnboarding = window.MSCProfileState?.wasOnboardingDismissed(currentSession?.user?.email);
    banner.classList.toggle('profile-onboarding-reminder', !!dismissedOnboarding);
    banner.innerHTML = `
        <div class="banner-text">
            <span>${percent === 100 ? '✅ Your profile is complete — you can use Easy Apply.' : `${dismissedOnboarding ? '🔎 Let recruiters find you — complete your Profile' : '🎯 Complete your Profile'}<span class="banner-desc"> to get 5x higher interview opportunities</span>.`}</span>
            <span class="completion-badge">Profile Completion: ${percent}%</span>
        </div>
        <a href="/profile.html" class="banner-btn">${percent === 100 ? 'View Profile' : 'Complete Profile'}</a>
    `;

    document.body.insertBefore(banner, document.body.firstChild);
    document.body.classList.add('with-completion-banner');

    if (window.ResizeObserver) {
        const observer = new ResizeObserver(entries => {
            for (let entry of entries) {
                const height = entry.target.offsetHeight;
                const isMobile = window.innerWidth < 1024;
                const basePadding = isMobile ? 60 : 70;
                document.body.style.paddingTop = (basePadding + height) + 'px';
                const header = document.querySelector('.site-header, .floating-header');
                if (header) {
                    if (isMobile) {
                        header.style.top = height + 'px';
                    } else {
                        header.style.top = '';
                    }
                }
            }
        });
        observer.observe(banner);
        banner._observer = observer;
    } else {
        setTimeout(() => {
            const bannerHeight = banner.offsetHeight;
            const isMobile = window.innerWidth < 1024;
            const basePadding = isMobile ? 60 : 70;
            document.body.style.paddingTop = (basePadding + bannerHeight) + 'px';
            const header = document.querySelector('.site-header, .floating-header');
            if (header) {
                header.style.top = isMobile ? (bannerHeight + 'px') : '';
            }
        }, 50);
    }
}

function dv2Init() {
    if (!document.getElementById('dv2TopSearchInput') && !document.querySelector('.dv2-right-rail')) return;
    dv2SetupTopSearch();
    dv2UpdateProfileWidgets();
    // Defer trending jobs until after first job list is visible
    if ('requestIdleCallback' in window) {
        requestIdleCallback(() => dv2PopulateTrending(), { timeout: 2000 });
    } else {
        setTimeout(() => dv2PopulateTrending(), 1000);
    }
}

function dv2SetupTopSearch() {
    const input = document.getElementById('dv2TopSearchInput');
    if (!input) return;
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            processAndApplySearch(input);
        }
    });
    const btn = document.getElementById('dv2TopSearchBtn');
    if (btn) btn.addEventListener('click', () => processAndApplySearch(input));
}

function dv2UpdateProfileWidgets() {
    const banner = document.getElementById('dv2PromoBanner');
    const headerBtn = document.getElementById('dv2CompleteProfileBtn');
    const ring = document.getElementById('dv2RingProgress');
    const ringPercent = document.getElementById('dv2RingPercent');
    const cta = document.getElementById('dv2PromoCta');
    if (!banner && !headerBtn) return;

    const percent = currentSession ? calculateProfileCompletion() : 0;

    // Viewport visibility is CSS's job (.dv2-visible only displays ≥1024px),
    // so resizing between mobile and desktop can never leak the button.
    if (headerBtn) {
        headerBtn.classList.toggle('dv2-visible', !!currentSession && percent < 100);
        const pctEl = document.getElementById('dv2ProfilePercent');
        if (pctEl) pctEl.textContent = percent + '%';
    }

    if (currentSession) {
        if (banner && percent === 100) banner.style.display = 'none';
    } else {
        if (cta) {
            cta.textContent = 'Sign Up Free';
            cta.href = '/sign-up.html';
        }
    }

    if (ring && ringPercent) {
        const circumference = 2 * Math.PI * 52; // r=52 in the SVG
        ring.style.strokeDashoffset = (circumference * (1 - percent / 100)).toFixed(1);
        ringPercent.textContent = percent + '%';
    }
}

async function dv2PopulateTrending() {
    const card = document.getElementById('dv2TrendingCard');
    const list = document.getElementById('dv2TrendingList');
    if (!card || !list) return;
    try {
        const { data, error } = await runPublicJobSelect(cols => excludeHidden(supabaseClient
            .from(currentTable)
            .select(cols))
            .order('Created_At', { ascending: false, nullsFirst: false })
            .limit(5));
        if (error || !data || data.length === 0) return;

        list.innerHTML = '';
        data.forEach(job => {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'dv2-trending-item';
            const initial = (job.Company || '?').charAt(0).toUpperCase();
            const rawStipend = job['Stipend Range'] || (job.Salary ? '₹' + job.Salary : '');
            const stipend = isSalaryDisclosed(rawStipend) ? rawStipend : '';
            const domain = job['Primary Domain'] || job.Category || '';
            item.innerHTML = `
                <span class="dv2-trending-logo">${initial}</span>
                <span class="dv2-trending-info">
                    <strong>${job.Company || 'N/A'}</strong>
                    <small>${domain}${stipend ? ' · ' + stipend : ''}</small>
                </span>`;
            item.addEventListener('click', () => showModal(job));
            list.appendChild(item);
        });
        card.style.display = '';
    } catch (err) {
        console.warn('dv2 trending failed:', err);
    }
}

