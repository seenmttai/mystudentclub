import { getDaysAgo, isJobExpired, getPostedLabel } from './date-utils.js?v=20261118_1';
import './job-seo.js';
import { jobTitleHtml } from './job-title.js';
import { isProfileComplete, generateEmailBody, generateFallbackEmail, showResumeRedirectModal, showToast, aiApplyFailMessage } from './ai-helper.js?v=20261213_2';
import { calculateProfileCompletion as calculateSharedProfileCompletion, readCachedProfile } from './profile-completion.js';
import { checkCvOnFile } from './cv-on-file.js?v=20261125_1';
import { ARTICLESHIP_TABLE, isExclusiveLocked, showExclusiveLockPopup } from './exclusive-vacancy.js';
import { assessmentGate, stoppedByCriteria, pendingAssessmentAfterApply } from './apply-assessment.js';
import { openApplyLinks, openQueuedApplyLink } from './apply-links.js';
import { holdLink, primePhoneStep, withPhone } from './phone-step.js?v=20261229_1';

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
        await recordApplication(job, btnElement);
        openMailtoLink(`mailto:${email}?subject=${subject}&body=${encodeURIComponent(emailBody)}`);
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
const supabaseClient = window.supabaseClient || (typeof supabase !== 'undefined' ? supabase.createClient(supabaseUrl, supabaseKey) : null);
const WORKER_URL = 'https://storer.bhansalimanan55.workers.dev';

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
let currentSession = null;
const pendingRecruiterApplications = new Set();
const completedRecruiterApplications = new Set();
let profileHydrationPromise = null;
let appliedJobIds = new Set();
let debounceTimeout = null;
let allLocations = [];
let allCategories = {};
let currentFcmToken = null;
let firebaseMessaging;

// Hidden vacancies (third-party reposts and the like) stay in the table but never show on the site.
// hiddenFilterOff covers the time before the `hidden` column exists: show everything rather than nothing.
let hiddenFilterOff = false;

function excludeHidden(query) {
    return hiddenFilterOff ? query : query.not('hidden', 'is', true);
}

// Only an error about the `hidden` column itself turns the filter off (missing, or not readable for this visitor).
function isHiddenColumnError(error) {
    const message = (error && error.message) || '';
    return /\bhidden\b/i.test(message) && /does not exist|could not find|permission denied/i.test(message);
}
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

const state = {
    keywords: [],
    locations: [],
    categories: [],
    salary: '',
    experience: '',
    sortBy: 'newest',
    applicationStatus: 'all',
    portalType: 'all'
};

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
    return false;
}

function isFresherPortal() {
    const path = window.location.pathname.toLowerCase();
    return path.includes('/ca-fresher-jobs');
}

function setActivePortalTab() {
    // For single page email portal, we are fetching all tables. Do nothing here.
}

function renderJobCard(job) {
    const jobCard = document.createElement('article');
    jobCard.className = 'job-card';
    jobCard.dataset.jobId = job.id;

    const companyName = (job.Company || '').trim();
    const companyInitial = companyName ? companyName.charAt(0).toUpperCase() : '?';
    const isExpired = isJobExpired(job.Created_At);
    const isApplied = appliedJobIds.has(job.id);
    const isPopular = (job.application_count || 0) > 50;
    const buttonClass = isApplied ? 'applied' : '';
    const recruiterPosted = isRecruiterPostedJob(job);
    const isExclusive = Boolean(job.is_exclusive);
    const applyLink = recruiterPosted ? '#' : getApplicationLink(job['Application ID']);

    const primaryDomain = job['Primary Domain'] || job.Category || 'N/A';
    const companyType = job['Company Type'];
    const firmType = job['Firm Type'];
    const industryType = job['Industry Type'];

    let compText = '';
    let compLabel = 'Stipend';
    const table = job.source_table || state.portalType || '';
    const isLocked = isExclusiveLocked(job, table, isEnrolledSync(table));
    if (table === 'Fresher Jobs') {
        compText = job['CTC Range'] || (job.Salary ? `₹${job.Salary}` : '');
        compLabel = 'Salary';
    } else {
        compText = job['Stipend Range'] || (job.Salary ? `₹${job.Salary}` : '');
    }
    const roleLabel = jobTitleHtml(job, table);
    const isRecent = job.Created_At && (Date.now() - new Date(job.Created_At).getTime()) < 3 * 24 * 60 * 60 * 1000;
    const postedClass = isExpired ? 'expired' : (isRecent ? '' : 'old');
    const descriptionText = job.Description ? job.Description.replace(/[#*_`\[\]]/g, '').trim() : '';

    jobCard.classList.toggle('job-card-expired', isExpired);
    jobCard.innerHTML = `
        <div class="job-card-top-row">
            <div class="job-card-logo">${companyInitial}</div>
            <div class="job-card-header">
                <h3 class="job-card-company">${job.Company || 'N/A'}</h3>
                <p class="job-card-posted ${postedClass}">${getPostedLabel(job)}</p>
            </div>
            <button class="job-card-bookmark" title="Save job" aria-label="Bookmark job">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"/></svg>
            </button>
        </div>
        <div class="job-card-tags">
            ${isExpired ? `<span class="job-tag tag-expired"><i class="fas fa-hourglass-end"></i> Expired</span>` : ''}
            ${isPopular ? `<span class="job-tag tag-popular"><i class="fas fa-fire"></i> Popular</span>` : ''}
            <span class="job-tag">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="11" height="11"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M17.657 16.657L13.414 20.9a2 2 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0zM15 11a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
                ${job.Location || 'N/A'}
            </span>
            <span class="job-tag tag-primary"><i class="fas fa-briefcase"></i> ${primaryDomain}</span>
            ${companyType ? `<span class="job-tag"><i class="fas fa-building"></i> ${companyType}</span>` : ''}
            ${firmType ? `<span class="job-tag"><i class="fas fa-file-alt"></i> ${firmType}</span>` : ''}
            ${industryType ? `<span class="job-tag"><i class="fas fa-chart-line"></i> ${industryType}</span>` : ''}
        </div>
        <div class="job-card-info-row">
            <div class="job-info-item">
                <span class="job-info-label"><i class="fas fa-briefcase"></i> Role</span>
                <span class="job-info-value">${roleLabel}</span>
            </div>
            ${isSalaryDisclosed(compText) ? `
            <div class="job-info-item">
                <span class="job-info-label"><i class="fas fa-rupee-sign"></i> ${compLabel}</span>
                <span class="job-info-value">${compText}</span>
            </div>` : ''}
            <div class="job-info-item">
                <span class="job-info-label"><i class="fas fa-clock"></i> Experience</span>
                <span class="job-info-value">${job.Experience || '0–2 Years'}</span>
            </div>
        </div>
        ${descriptionText ? `<p class="job-card-description">${descriptionText.slice(0, 120)}${descriptionText.length > 120 ? '…' : ''}</p>` : ''}
        <div class="job-card-actions">
            <a href="${isLocked ? '#' : applyLink}" target="_blank" class="apply-now-card-btn primary ${buttonClass}">
                <svg fill="currentColor" viewBox="0 0 24 24" width="13" height="13"><path d="M3.478 2.405a.75.75 0 00-.926.94l2.432 7.905H13.5a.75.75 0 010 1.5H4.984l-2.432 7.905a.75.75 0 00.926.94 60.519 60.519 0 0018.445-8.986.75.75 0 000-1.218A60.517 60.517 0 003.478 2.405z"/></svg>
                Apply Now
            </a>
            <button class="view-details-card-btn secondary">View Details ›</button>
        </div>`;

    // Add click handler for Apply Now button
    const applyBtn = jobCard.querySelector('.apply-now-card-btn.primary');
    if (applyBtn) {
        applyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (isLocked) {
                e.preventDefault();
                showLockedForTable(table);
                return;
            }
            if (recruiterPosted) {
                e.preventDefault();
                handleApplyClick(job, applyBtn);
            } else if (!holdLink(e)) {
                // Mark as applied after a short delay (allows the legacy link to open first)
                setTimeout(() => markJobAsApplied(job), 500);
            }
        });
    }

    // Add click handler to entire card for View Details
    jobCard.addEventListener('click', (e) => {
        if (!e.target.closest('.apply-now-card-btn.primary') && !e.target.closest('.job-card-bookmark')) {
            showModal(job);
        }
    });

    return jobCard;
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

function shareJob(job, btnElement) {
    const table = job.source_table || state.portalType;
    // Readable job page URL (job.html for jobs posted in the last few hours; see job-seo.js).
    const jobUrl = globalThis.MSCJobSeo.shareUrl(job, globalThis.MSCJobSeo.categoryFromTable(table));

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
    const applicationKey = `${job.source_table || state.portalType}:${job.id}`;
    if (pendingRecruiterApplications.has(applicationKey) || completedRecruiterApplications.has(applicationKey) || appliedJobIds.has(job.id)) {
        if (pendingRecruiterApplications.has(applicationKey)) return false;
        // Already applied: if the recruiter's mandatory assessment is still pending (applied from an app build without
        // the gate, or hire was unreachable), open it now instead of a dead "Already applied".
        pendingRecruiterApplications.add(applicationKey);
        try {
            const late = await pendingAssessmentAfterApply({ table: job.source_table || state.portalType, job, supabaseClient, session: currentSession });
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
        if (!(await assessmentGate({ table: job.source_table || state.portalType, job, supabaseClient, session: currentSession }))) {
            restoreButton();
            if (!stoppedByCriteria()) showToast('Your application is not sent yet. Complete the assessment to apply.', 'info');
            return false;
        }

        const { error } = await supabaseClient
            .from('job_applications')
            .insert({
                user_id: currentSession.user.id,
                job_id: job.id,
                job_table: job.source_table || state.portalType,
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
        showToast('Application submitted to the hirer dashboard.', 'success');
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

function showModal(job) {
    const companyName = (job.Company || '').trim();
    const companyInitial = companyName ? companyName.charAt(0).toUpperCase() : '?';
    const isExpired = isJobExpired(job.Created_At);
    const postedDate = isExpired ? 'Expired' : (job.Created_At ? getDaysAgo(job.Created_At) : 'N/A');
    const applyCount = job.application_count || 0;
    const recruiterPosted = isRecruiterPostedJob(job);
    const table = job.source_table || state.portalType;
    const isExclusive = Boolean(job.is_exclusive);
    if (isExclusiveLocked(job, table, isEnrolledSync(table))) {
        showLockedForTable(table);
        return;
    }
    const applyLink = getApplicationLink(job['Application ID'], job.Company);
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
        const table = job.source_table || state.portalType;
        if (table === 'Articleship Jobs') {
            connectLink = `https://www.linkedin.com/search/results/people/?keywords=${encodedCompany}%20AND%20%22CA%20Finalist%22&origin=FACETED_SEARCH&schoolFilter=%5B%221968486%22%2C%22272365%22%5D&sid=Chv`;
        } else if (table === 'Fresher Jobs' || table === 'Semi Qualified Jobs') {
            connectLink = `https://www.linkedin.com/search/results/people/?keywords=${encodedCompany}%20AND%20(%22CA%22%20OR%20%22Chartered%20Accountant%22)&origin=GLOBAL_SEARCH_HEADER&schoolFilter=%5B%221968486%22%2C%22272365%22%5D&sid=%3Avx`;
        } else {
            connectLink = `https://www.linkedin.com/search/results/people/?keywords=${encodedCompany}%20AND%20(%22CA%20Finalist%22%20OR%20%22Industrial%20Trainee%22%20OR%20%22Industrial%20Training%22)&origin=FACETED_SEARCH&schoolFilter=%5B%221968486%22%2C%22272365%22%5D&sid=~vG`;
        }
    }

    let actionsHtml = '';
    const connectButtonHtml = `
        <a href="${connectLink}" id="modalConnectPeersBtn" target="_blank" class="btn btn-secondary" style="flex: 1; min-width: calc(50% - 0.375rem); padding: 0.1rem 1rem; min-height: 2rem; display: flex; align-items: center; justify-content: center; gap: 0.5rem;">
            <i class="fab fa-linkedin"></i>
            Connect to Peers
        </a>`;
    const shareButtonHtml = `
        <button id="modalShareBtnInline" class="btn btn-secondary" style="flex: 1; min-width: calc(50% - 0.375rem); padding: 0.1rem 1rem; min-height: 2rem; display: flex; align-items: center; justify-content: center; gap: 0.5rem;">
            <i class="fas fa-share-alt"></i>
            Share this job
        </button>`;

    let originalPostHtml = '';
    if (job.posts_link) {
        originalPostHtml = `
            <a href="${job.posts_link}" id="modalOriginalPostBtn" target="_blank" class="btn btn-secondary" style="flex: 1; min-width: calc(50% - 0.375rem); padding: 0.1rem 1rem; min-height: 2rem; display: flex; align-items: center; justify-content: center; gap: 0.5rem; border-color: #0a66c2; color: #0a66c2;">
                <i class="fab fa-linkedin"></i>
                Original Post
            </a>`;
    }

    const secondaryActionsHtml = `
        <div style="display: flex; gap: 0.75rem; margin-top: 0.75rem; flex-wrap: wrap;">
            ${connectButtonHtml}
            ${originalPostHtml}
            ${shareButtonHtml}
        </div>`;

    if (isMailto) {
        const simpleApplyText = 'Simple Apply';
        const aiApplyText = 'AI Powered Apply';
        actionsHtml = `
            <div style="display: flex; gap: 0.75rem; flex-wrap: wrap;">
                <button id="modalSimpleApplyBtn" class="btn btn-secondary ${buttonClass}" style="flex: 1; min-width: 100%; padding: 0.5rem 1rem; min-height: 3rem;">
                    <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
                    <span>${simpleApplyText}</span>
                </button>
                <button id="modalAiApplyBtn" class="btn btn-primary ${buttonClass}" style="flex: 1; min-width: 100%; padding: 0.5rem 1rem; min-height: 3rem;">
                    <svg fill="currentColor" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>
                    <span class="btn-text">${aiApplyText}</span>
                    <i class="fas fa-spinner fa-spin"></i>
                </button>
            </div>
            ${secondaryActionsHtml}`;
    } else {
        const applyText = 'Apply Now';
        actionsHtml = `
            <a href="${applyLink}" id="modalExternalApplyBtn" class="btn btn-primary ${buttonClass}" target="_blank" style="padding: 0.5rem 1rem; min-height: 3rem; display: flex; align-items: center; justify-content: center;">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
                ${applyText}
            </a>
            ${secondaryActionsHtml}`;
    }

    dom.modalBody.innerHTML = `
        <div class="modal-header">
            <div class="modal-logo">${companyInitial}</div>
            <div class="modal-title-group">
                <h2>${job.Company}</h2>
                <p>${job.Location}</p>
            </div>
        </div>
        <div class="modal-meta-tags">
            ${isExpired ? '<span class="job-tag tag-expired"><i class="fas fa-hourglass-end"></i> Expired</span>' : ''}
            ${isSalaryDisclosed(job.Salary) ? `<span class="job-tag">${((job.source_table || state.portalType) === 'Semi Qualified Jobs' || (job.source_table || state.portalType) === 'Fresher Jobs') ? 'Salary' : 'Stipend'}: ₹${job.Salary}</span>` : ''}
            <span class="job-tag">${job.reposted_at && !isExpired ? 'Reposted' : 'Posted'}: ${postedDate}</span>
            ${job.Category ? `<span class="job-tag">Category: ${job.Category}</span>` : ''}
        </div>
        <div class="modal-actions" style="display: flex; flex-direction: column; gap: 0;">${actionsHtml}</div>
        <div class="modal-section">
            <h3><svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" /></svg>Apply here!</h3>
            ${recruiterPosted ? '<p class="modal-description">Easy Apply is enabled. Click Apply Now to send your profile and CV to the hirer dashboard.</p>' : generateApplicationLinks(job['Application ID'])}
        </div>
        <div class="modal-section">
            <h3><svg fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>Job Description</h3>
            <div class="modal-description">${renderMarkdown(job.Description)}</div>
        </div>
        <div class="modal-footer" style="text-align: center; padding: 1rem; border-top: 1px solid #e5e7eb; margin-top: 5rem;">
            <p style="color: #6b7280; font-size: 0.9rem;">
                Found an issue with job posting? 
                <a href="/contact.html" style="color: #2563eb; text-decoration: none; font-weight: 500;">Report it</a>
            </p>
        </div>`;

    dom.modalOverlay.style.display = 'flex';
    document.body.style.overflow = 'hidden';

    if (isMailto) {
        const modalSimpleApplyBtn = document.getElementById('modalSimpleApplyBtn');
        const modalAiApplyBtn = document.getElementById('modalAiApplyBtn');

        if (modalSimpleApplyBtn) {
            modalSimpleApplyBtn.addEventListener('click', async (e) => {
                e.preventDefault(); // Prevent default mailto behavior initially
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
                const table = job.source_table || state.portalType;
                if (isEnrolledSync(table)) {
                    await handleAiApplyClick(job, e.currentTarget, table, applyLink);
                } else {
                    showEnrollmentRequiredPopup();
                }
            });
        }
    } else {
        const modalExternalApplyBtn = document.getElementById('modalExternalApplyBtn');
        if (modalExternalApplyBtn) {
            modalExternalApplyBtn.addEventListener('click', async (e) => {
                e.preventDefault(); // Prevent default navigation initially
                const button = e.currentTarget;
                // A 2nd/3rd link the browser held back: this click only opens it.
                if (openQueuedApplyLink(button)) return;
                if (recruiterPosted) {
                    await recordApplication(job, button);
                } else {
                    withPhone(() => {
                        // Open the company's link first, inside the click (a tab opened after waiting on the
                        // database can be blocked), then note the application.
                        openApplyLinks(job['Application ID'], applyLink, button);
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
            const table = job.source_table || state.portalType;
            if (!isEnrolledSync(table)) {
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
            const table = job.source_table || state.portalType;
            if (!isEnrolledSync(table)) {
                e.preventDefault();
                showEnrollmentRequiredPopup();
            }
        });
    }

    // Attach copy button event listeners (multiple buttons for comma-separated links)
    const copyBtns = document.querySelectorAll('.modal-copy-btn');
    copyBtns.forEach((copyBtn, index) => {
        copyBtn.addEventListener('click', () => {
            const text = copyBtn.getAttribute('data-copy-text');
            // Pass button element directly for visual feedback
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

    // Attach share button event listener (inline button in actions)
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

function updateFilterCache() {
    cachedSortedLocations = allLocations.length > 0
        ? [...allLocations].sort((a, b) => b.length - a.length)
        : [];


    const currentCategories = state.portalType === 'all'
        ? Object.values(allCategories).flat()
        : (allCategories[state.portalType] || []);
    cachedSortedCategories = currentCategories.length > 0
        ? [...new Set(currentCategories)].sort((a, b) => b.length - a.length)
        : [];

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

let cachedMergedJobs = null;

async function fetchJobs() {
    if (isFetching) return;
    isFetching = true;

    if (page === 0 && dom.loader) {
        dom.loader.style.display = 'block';
    }

    const sentinelSpinner = document.querySelector('.sentinel-spinner');
    if (page > 0 && sentinelSpinner) {
        sentinelSpinner.style.display = 'block';
    }

    try {
        if (page === 0 || !cachedMergedJobs) {
            const PORTALS = ['Industrial Training Job Portal', 'Articleship Jobs', 'Semi Qualified Jobs', 'Fresher Jobs'];
            const tablesToFetch = state.portalType === 'all' ? PORTALS : [state.portalType];

            let selectColumnsFresher = 'id, Company, Job_Title, Location, Salary, Description, Created_At, Category, "Application ID", application_count, Experience, yoe, posted_by, hirer_email';
            let selectColumnsSemi = 'id, Company, Job_Title, Location, Salary, Description, Created_At, Category, "Application ID", application_count, Experience, posted_by, hirer_email';
            let selectColumnsBase = 'id, Company, Job_Title, Location, Salary, Description, Created_At, Category, "Application ID", application_count, posted_by, hirer_email';

            const queries = tablesToFetch.map(async (table) => {
                let selectColumns = selectColumnsBase;
                if (table === "Fresher Jobs") selectColumns = selectColumnsFresher;
                else if (table === "Semi Qualified Jobs") selectColumns = selectColumnsSemi;
                else if (table === "Industrial Training Job Portal") selectColumns += ', is_exclusive';
                else if (table === ARTICLESHIP_TABLE) selectColumns += ', is_exclusive';

                selectColumns += ', reposted_at';
                const buildQuery = (cols) => {
                    let query = excludeHidden(supabaseClient.from(table).select(cols));

                    // ONLY EMAILS
                    query = query.ilike('Application ID', '%@%').not('Application ID', 'ilike', 'http%');

                    // Apply Keyword filters
                    if (state.keywords && state.keywords.length > 0) {
                        const keywordOrs = state.keywords.map(kw => {
                            const flexibleTerm = kw.trim().replace(/\s+/g, '%');
                            return `Company.ilike."%${flexibleTerm}%",Job_Title.ilike."%${flexibleTerm}%",Description.ilike."%${flexibleTerm}%",Category.ilike."%${flexibleTerm}%",Location.ilike."%${flexibleTerm}%"`;
                        });
                        query = query.or(keywordOrs.join(','));
                    }

                    if (state.locations && state.locations.length > 0) {
                        const locationOr = expandLocationTerms(state.locations).map(loc => `Location.ilike."%${loc}%"`);
                        query = query.or(locationOr.join(','));
                    }

                    if (state.categories && state.categories.length > 0) {
                        const categoryOr = state.categories.map(cat => `Category.ilike."%${cat}%"`);
                        query = query.or(categoryOr.join(','));
                    }

                    if (state.applicationStatus === 'not_applied' && currentSession && appliedJobIds.size > 0) {
                        const tupleString = `(${Array.from(appliedJobIds).join(',')})`;
                        query = query.not('id', 'in', tupleString);
                    }

                    query = query.order('Created_At', { ascending: false, nullsFirst: false }).limit(300);
                    return query;
                };

                let cols = selectColumns;
                let { data, error } = await buildQuery(cols);
                // Failsafes: the hidden column missing or unreadable (show everything), reposted_at not there yet.
                for (let retry = 0; retry < 2 && error; retry++) {
                    if (isHiddenColumnError(error)) {
                        hiddenFilterOff = true;
                    } else if (/reposted_at/.test(error.message || '') && cols.includes(', reposted_at')) {
                        cols = cols.replace(', reposted_at', '');
                    } else {
                        break;
                    }
                    ({ data, error } = await buildQuery(cols));
                }
                if (error) throw error;
                return (data || []).map(job => ({ ...job, source_table: table }));
            });

            const results = await Promise.all(queries);
            cachedMergedJobs = results.flat();

            let sortCol = 'Created_At';
            let isAsc = false;
            if (state.sortBy === 'salary_asc') { sortCol = 'Salary'; isAsc = true; }
            else if (state.sortBy === 'salary_desc') { sortCol = 'Salary'; isAsc = false; }

            cachedMergedJobs.sort((a, b) => {
                if (state.sortBy === 'popular') {
                    return (b.application_count || 0) - (a.application_count || 0);
                }
                if (sortCol === 'Salary') {
                    const s1 = parseInt(a.Salary) || 0;
                    const s2 = parseInt(b.Salary) || 0;
                    return isAsc ? s1 - s2 : s2 - s1;
                }
                const d1 = new Date(a.Created_At || 0).getTime();
                const d2 = new Date(b.Created_At || 0).getTime();
                return d2 - d1;
            });
        }

        const start = page * limit;
        const pagedData = cachedMergedJobs.slice(start, start + limit);

        if (pagedData && pagedData.length > 0) {
            const fragment = document.createDocumentFragment();
            for (let i = 0; i < pagedData.length; i++) {
                fragment.appendChild(renderJobCard(pagedData[i]));
            }
            if (dom.jobsContainer) {
                dom.jobsContainer.appendChild(fragment);
            }
            page++;
            hasMoreData = start + limit < cachedMergedJobs.length;
        } else {
            hasMoreData = false;
            if (page === 0 && dom.jobsContainer) {
                dom.jobsContainer.innerHTML = '<p class="no-jobs-found">No email-based jobs found matching your criteria.</p>';
            }
        }
    } catch (error) {
        if (dom.jobsContainer) {
            const errMsg = (error.message || '').toLowerCase();
            const isNetworkError = errMsg.includes('failed to fetch') ||
                errMsg.includes('network') ||
                errMsg.includes('fetch');

            if (isNetworkError) {
                dom.jobsContainer.innerHTML = `<div style="text-align: center; padding: 3rem 1rem; color: #ef4444;"><i class="fas fa-tools" style="font-size: 3rem; margin-bottom: 1rem; color: #f59e0b;"></i><h3 style="font-size: 1.25rem; font-weight: 600; margin-bottom: 0.5rem; color: #1f2937;">Site Under Maintenance</h3></div>`;
            } else {
                dom.jobsContainer.innerHTML = `<p class="no-jobs-found" style="color:red;">Failed to load jobs: ${error.message}</p>`;
            }
        }
    } finally {
        isFetching = false;
        if (dom.loader) dom.loader.style.display = 'none';
        if (sentinelSpinner) sentinelSpinner.style.display = 'none';

        const updateUI = () => {
            renderActiveFilterPills();
            syncFiltersUI();
        };
        if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(updateUI);
        else setTimeout(updateUI, 0);
    }
}

function resetAndFetch() {
    clearTimeout(debounceTimeout);
    debounceTimeout = setTimeout(() => {
        page = 0;
        if (dom.jobsContainer) dom.jobsContainer.innerHTML = '';
        hasMoreData = true;
        fetchJobs();
    }, 350);
}

function updateState(newState) {
    Object.assign(state, newState);
    resetAndFetch();
}

function populateSalaryFilter() {
    const salaryFilters = [dom.salaryFilterDesktop, dom.salaryFilterMobile];
    let options = [];
    if (currentTable === "Industrial Training Job Portal") options = [
        { value: '', text: 'Any Stipend' },
        { value: '10000-20000', text: '₹10k - ₹20k' },
        { value: '20000-40000', text: '₹20k - ₹40k' },
        { value: '40000+', text: '₹40k+' }
    ];
    else if (currentTable === "Articleship Jobs") options = [
        { value: '', text: 'Any Stipend' },
        { value: '0-5000', text: 'Below ₹5,000' },
        { value: '5000-10000', text: '₹5,000-10,000' },
        { value: '10000-15000', text: '₹10,000-15,000' },
        { value: '15000-20000', text: '₹15,000-20,000' },
        { value: '20000+', text: '₹20,000+' }
    ];
    else if (currentTable === "Semi Qualified Jobs") options = [
        { value: '', text: 'Any Salary' },
        { value: '0-25000', text: 'Below ₹25k' },
        { value: '25000-35000', text: '₹25k - ₹35k' },
        { value: '35000-50000', text: '₹35k - ₹50k' },
        { value: '50000+', text: 'Above ₹50k' }
    ];
    else if (currentTable === "Fresher Jobs") options = [
        { value: '', text: 'Any Salary' },
        { value: '0-800000', text: 'Below ₹8 LPA' },
        { value: '800000-1200000', text: '₹8-12 LPA' },
        { value: '1200000-1500000', text: '₹12-15 LPA' },
        { value: '1500000-2000000', text: '₹15-20 LPA' },
        { value: '2000000-3000000', text: '₹20-30 LPA' },
        { value: '3000000+', text: '₹30+ LPA' }
    ];

    salaryFilters.forEach(select => {
        if (!select) return;
        select.innerHTML = '';
        options.forEach(opt => { let o = document.createElement('option'); o.value = opt.value; o.textContent = opt.text; select.appendChild(o); });
        select.value = state.salary;
    });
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
    const createPill = (item, type) => {
        const pill = document.createElement('div');
        pill.className = 'active-filter-pill';
        pill.textContent = item;
        pill.dataset.type = type;
        const removeBtn = document.createElement('button');
        removeBtn.innerHTML = '×';
        removeBtn.onclick = () => {
            state[type] = state[type].filter(i => i !== item);
            syncAndFetch();
        };
        pill.appendChild(removeBtn);
        dom.activeFiltersDisplay.appendChild(pill);
    };

    state.keywords.forEach(item => createPill(item, 'keywords'));
    state.locations.forEach(item => createPill(item, 'locations'));
    state.categories.forEach(item => createPill(item, 'categories'));
}

function syncFiltersUI() {
    renderPills(dom.locationPillsDesktop, state.locations, 'locations');
    renderPills(dom.locationPillsMobile, state.locations, 'locations');
    renderPills(dom.categoryPillsDesktop, state.categories, 'categories');
    renderPills(dom.categoryPillsMobile, state.categories, 'categories');

    if (dom.salaryFilterDesktop) dom.salaryFilterDesktop.value = state.salary;
    if (dom.salaryFilterMobile) dom.salaryFilterMobile.value = state.salary;
    if (dom.sortBySelect) dom.sortBySelect.value = state.sortBy;
    if (dom.sortBySelectMobile) dom.sortBySelectMobile.value = state.sortBy;

    document.querySelectorAll('.experience-filter-group .pill-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.value === state.experience);
    });
    document.querySelectorAll('.application-status-filter-group .pill-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.value === state.applicationStatus);
    });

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

    const renderOptions = (filter = '') => {
        const source = type === 'location' ? allLocations : (allCategories[currentTable] || []);
        const stateKey = type === 'location' ? 'locations' : 'categories';

        const filteredSource = source.filter(item =>
            item.toLowerCase().includes(filter.toLowerCase()) &&
            !state[stateKey].includes(item)
        );

        optionsContainer.innerHTML = '';

        filteredSource.forEach(item => {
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
        });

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
                const source = type === 'location' ? allLocations : (allCategories[currentTable] || []);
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
            if (cleanTerm && !existingKeywords.has(cleanTerm)) {
                state.keywords.push(cleanTerm);
                existingKeywords.add(cleanTerm);
            }
        }
    }

    inputElement.value = '';
    syncAndFetch();
}

async function checkAuth() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    currentSession = session;

    // If logged in, fetch and cache profile data
    if (session?.user?.id) {
        prefetchEnrollmentStatus(session.user.id);
        // Supabase is the source of truth for profile-dependent UI. Refresh it
        // before rendering prompts so signup values cannot be asked again.
        window.MSCProfileState.prepareUserCache(session.user.id);
        profileHydrationPromise = fetchAndCacheProfileData();
        primePhoneStep({ session, supabaseClient, after: profileHydrationPromise, onSaved: renderProfileCompletionBanner });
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

async function checkUserEnrollment() {
    if (!currentSession || !currentSession.user) return;
    const lmsNavLink = document.getElementById('lms-nav-link');
    if (!lmsNavLink) return;
    try {
        const { error, count } = await supabaseClient.from('enrollment').select('course', { count: 'exact', head: true }).eq('uuid', currentSession.user.id);
        if (error) throw error;
        lmsNavLink.style.display = count > 0 ? 'flex' : 'none';
    } catch (error) { lmsNavLink.style.display = 'none'; }

    // Show My Applications link for logged in users
    const historyNavLink = document.getElementById('history-nav-link');
    if (historyNavLink && currentSession) {
        historyNavLink.style.display = 'flex';
    }
}

let userEnrollmentsCache = null;
let enrollmentStatusCache = null; // { any, industrialTraining, freshers }

async function prefetchEnrollmentStatus(userId) {
    try {
        const { count: anyCount, error: e1 } = await supabaseClient
            .from('enrollment')
            .select('course', { count: 'exact', head: true })
            .eq('uuid', userId);
        if (e1) throw e1;
        const hasAny = (anyCount || 0) > 0;
        enrollmentStatusCache = { any: hasAny, industrialTraining: false, freshers: false };
        if (hasAny) {
            const [r1, r2] = await Promise.all([
                supabaseClient.from('enrollment').select('course', { count: 'exact', head: true }).eq('uuid', userId).eq('course', 'industrial-training-mastery'),
                supabaseClient.from('enrollment').select('course', { count: 'exact', head: true }).eq('uuid', userId).in('course', ['msc-ca-freshers-program', 'msc-ca-freshers-program-legacy'])
            ]);
            enrollmentStatusCache.industrialTraining = (r1.count || 0) > 0;
            enrollmentStatusCache.freshers = (r2.count || 0) > 0;
        }
    } catch (e) {
        console.error('Failed to prefetch enrollment:', e);
        enrollmentStatusCache = { any: false, industrialTraining: false, freshers: false };
    }
}

function isEnrolledSync(tableName) {
    if (!enrollmentStatusCache) return false;
    if (tableName === 'Industrial Training Job Portal') return enrollmentStatusCache.industrialTraining;
    if (tableName === 'Fresher Jobs') return enrollmentStatusCache.freshers;
    return enrollmentStatusCache.any;
}

// Articleship: only MSC-posted exclusives lock, with the Articleship lock screen (exclusive-vacancy.js).
function showLockedForTable(table) {
    if (table === ARTICLESHIP_TABLE) showExclusiveLockPopup({ signedIn: Boolean(currentSession) });
    else showEnrollmentRequiredPopup();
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
                    <a href="https://www.mystudentclub.com/#courses" target="_blank" class="cv-popup-btn-primary">View Courses</a>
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
        if (applyLink.startsWith('mailto:')) openMailtoLink(constructMailto(job, generateFallbackEmail(job, state.portalType)));
        else if (applyLink && applyLink !== '#') openApplyLinks(job['Application ID'], applyLink, document.getElementById('modalExternalApplyBtn'));
        return true;
    }
    const emailBody = await generateEmailBody(job, state.portalType, supabaseClient, currentSession.user);
    openMailtoLink(constructMailto(job, emailBody));
    return true;
}

// Applications this page has saved, by portal and id.
const recordedApplicationKeys = new Set();

async function markJobAsApplied(job) {
    if (!currentSession) return;
    const jobTable = job.source_table || state.portalType;
    const recordKey = `${jobTable}:${job.id}`;
    // appliedJobIds mixes every portal, and numeric ids repeat across portals, so it can only vouch for a UUID
    // (unique everywhere). A repeat numeric application is caught by the database's unique key instead.
    if (recordedApplicationKeys.has(recordKey) || (isNaN(job.id) && appliedJobIds.has(job.id))) return;

    recordedApplicationKeys.add(recordKey);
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
    let dbJobTable = jobTable;

    // Check if ID is UUID/String (non-numeric)
    if (isNaN(job.id)) {
        // Generate a random safe integer to satisfy BigInt constraint and Unique Constraint
        // Using timestamp + random to minimize collision
        dbJobId = Date.now() + Math.floor(Math.random() * 1000);

        // Store the REAL UUID in the table name column (Piggyback), under the job's own portal.
        dbJobTable = `${jobTable}|${job.id}`;
    }

    try {
        const { error } = await supabaseClient
            .from('job_applications')
            .insert({ user_id: currentSession.user.id, job_id: dbJobId, job_table: dbJobTable });
        // 23505 = already applied (unique key).
        if (error && error.code !== '23505') throw error;
    } catch (error) {
        console.error('Failed to save application status:', error);
        recordedApplicationKeys.delete(recordKey); // a later click may save it
    }
}



function constructMailto(job, body = "") {
    const rawLink = job['Application ID'];
    if (!rawLink) return '#';
    const emailMatch = rawLink.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (!emailMatch) return '#';
    const email = emailMatch[0];
    const table = job.source_table || state.portalType;
    const subjectBase = EMAIL_SUBJECT_MAP[table] || `Application for the role`;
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
        const { data, error } = await supabaseClient.from('Banners').select('Image, Hyperlink, Type');
        if (error) throw error;
        const banners = data;
        carousel.innerHTML = '';
        const table = state.portalType === 'all' ? 'Industrial Training Job Portal' : state.portalType;
        const currentType = table === "Semi Qualified Jobs" ? "Semi-Qualified" : table === "Fresher Jobs" ? "Freshers" : table.split(' ')[0];
        const relevantBanners = banners.filter(b => b.Type === 'All' || b.Type === currentType);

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
        if (slides.length > 1) {
            let currentSlide = 0;
            const showSlide = (idx) => { slides.forEach(s => s.classList.remove('active')); slides[idx].classList.add('active'); };
            setInterval(() => { currentSlide = (currentSlide + 1) % slides.length; showSlide(currentSlide); }, 5000);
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
                .single();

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
            .eq('user_id', currentSession.user.id);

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

    [dom.searchInputMobile, dom.searchInputDesktop].forEach(input => {
        if (input) {
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    processAndApplySearch(input);
                }
            });
            const searchButton = input.parentElement.querySelector('.search-button');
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

    const handlePortalChange = (e) => {
        const newPortal = e.target.value;
        if (state.portalType !== newPortal) {
            updateState({ portalType: newPortal });
            if (e.target.id === 'portalFilterDesktop' && dom.portalFilterMobile) {
                dom.portalFilterMobile.value = newPortal;
            } else if (e.target.id === 'portalFilterMobile' && dom.portalFilterDesktop) {
                dom.portalFilterDesktop.value = newPortal;
            }
            syncAndFetch();
        }
    };
    if (dom.portalFilterDesktop) dom.portalFilterDesktop.addEventListener('change', handlePortalChange);
    if (dom.portalFilterMobile) dom.portalFilterMobile.addEventListener('change', handlePortalChange);

    dom.menuButton.addEventListener('click', () => dom.expandedMenu.classList.add('active'));
    dom.menuCloseBtn.addEventListener('click', () => dom.expandedMenu.classList.remove('active'));

    dom.openFilterModalBtn.addEventListener('click', () => dom.filterModalOverlay.classList.add('show'));
    dom.closeFilterModalBtn.addEventListener('click', () => dom.filterModalOverlay.classList.remove('show'));
    dom.filterModalOverlay.addEventListener('click', (e) => { if (e.target === dom.filterModalOverlay) dom.filterModalOverlay.classList.remove('show'); });

    dom.applyFiltersBtn.addEventListener('click', () => {
        state.salary = dom.salaryFilterMobile.value;
        syncAndFetch();
        dom.filterModalOverlay.classList.remove('show');
    });

    [dom.desktopResetBtn, dom.mobileResetBtn].forEach(btn => {
        if (btn) btn.addEventListener('click', () => {
            state.keywords = [];
            state.locations = [];
            state.categories = [];
            state.salary = '';
            state.experience = '';
            state.sortBy = 'newest';
            state.applicationStatus = 'all';
            state.portalType = 'all';
            if (dom.portalFilterDesktop) {
                dom.portalFilterDesktop.value = 'all';
                dom.portalFilterDesktop.dispatchEvent(new Event('change'));
            }
            if (dom.portalFilterMobile) {
                dom.portalFilterMobile.value = 'all';
                dom.portalFilterMobile.dispatchEvent(new Event('change'));
            }
            if (dom.searchInputMobile) dom.searchInputMobile.value = '';
            if (state.portalType === 'Fresher Jobs') {
                state.experience = isExperiencedFresherPortal() ? 'Experienced' : 'Freshers';
            }
            if (dom.searchInputDesktop) dom.searchInputDesktop.value = '';
            syncAndFetch();
            if (btn.id === 'mobileResetBtn') dom.filterModalOverlay.classList.remove('show');
        });
    });

    if (dom.salaryFilterDesktop) dom.salaryFilterDesktop.addEventListener('change', () => updateState({ salary: dom.salaryFilterDesktop.value }));

    // Experience filter UI is only meaningful for Semi Qualified now.
    document.querySelectorAll('.experience-filter-group .pill-options').forEach(group => {
        group.addEventListener('click', (e) => {
            if (e.target.classList.contains('pill-btn')) {
                if (state.portalType !== 'Semi Qualified Jobs') return;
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
            if (jobType === 'industrial') topicName = 'Industrial-all';
            else if (jobType === 'fresher') topicName = 'fresher-all';
            else if (jobType === 'semi') topicName = 'semi-all';
            else if (jobType === 'articleship') topicName = 'articleship-all';
            else if (jobType === 'experienced') topicName = 'experienced-all';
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
    const selectorIds = ['sortBySelect', 'salaryFilterDesktop', 'sortBySelectMobile', 'salaryFilterMobile', 'locationSelect', 'jobTypeSelect', 'portalFilterDesktop', 'portalFilterMobile'];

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
    dom.sortBySelect = document.getElementById('sortBySelect');
    dom.sortBySelectMobile = document.getElementById('sortBySelectMobile');
    dom.portalFilterDesktop = document.getElementById('portalFilterDesktop');
    dom.portalFilterMobile = document.getElementById('portalFilterMobile');
    // dom.loadMoreButton = document.getElementById('loadMore'); // Removed
    dom.activeFiltersDisplay = document.getElementById('active-filters-display');
    dom.menuButton = document.getElementById('menuButton');
    dom.expandedMenu = document.getElementById('expandedMenu');
    dom.menuCloseBtn = document.getElementById('menuCloseBtn');
    dom.authButtonsContainer = document.querySelector('.auth-buttons-container');
    dom.salaryFilterDesktop = document.getElementById('salaryFilterDesktop');
    dom.locationPillsDesktop = document.getElementById('locationPillsDesktop');
    dom.categoryPillsDesktop = document.getElementById('categoryPillsDesktop');
    dom.desktopResetBtn = document.getElementById('desktopResetBtn');
    dom.openFilterModalBtn = document.getElementById('open-filter-modal-btn');
    dom.filterModalOverlay = document.getElementById('filterModalOverlay');
    dom.closeFilterModalBtn = document.getElementById('closeFilterModalBtn');
    dom.applyFiltersBtn = document.getElementById('applyFiltersBtn');
    dom.mobileResetBtn = document.getElementById('mobileResetBtn');
    dom.salaryFilterMobile = document.getElementById('salaryFilterMobile');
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
    // Easy Apply and the completion banner must use the server-backed
    // profile, not a stale profile from a previous visit.
    if (session && profileHydrationPromise) {
        await profileHydrationPromise;
    }
    updateHeaderAuth(session);

    if (session) {
        localStorage.removeItem('portalVisitCount');
        await initializeUserFeatures();
    }

    if (state.portalType === 'Fresher Jobs') {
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
}

// Check URL parameters and auto-open job modal if shared link
function checkAndOpenSharedJob() {
    const urlParams = new URLSearchParams(window.location.search);
    const jobId = urlParams.get('id');
    const jobType = urlParams.get('type');

    if (jobId && jobType) {
        if (jobType === 'semi') state.portalType = 'Semi Qualified Jobs';
        else if (jobType === 'fresher') state.portalType = 'Fresher Jobs';
        else if (jobType === 'articleship') state.portalType = 'Articleship Jobs';
        else state.portalType = 'Industrial Training Job Portal';

        if (dom.portalFilterDesktop) dom.portalFilterDesktop.value = state.portalType;
        if (dom.portalFilterMobile) dom.portalFilterMobile.value = state.portalType;

        // Fetch and open the specific job
        fetchSharedJob(jobId, state.portalType);

        // Clean URL without reloading
        window.history.replaceState({}, '', window.location.pathname);
    }
}

// Fetch a specific shared job and open modal
async function fetchSharedJob(jobId, table) {
    try {
        const { data, error } = await supabaseClient
            .from(table)
            .select('*')
            .eq('id', jobId)
            .single();

        if (!error && data && data.hidden !== true) {
            setTimeout(() => showModal(data), 300);
        }
    } catch (err) {
        console.error('Failed to fetch shared job:', err);
    }
}

document.addEventListener('DOMContentLoaded', initializePage);

// Check for new user signup and show resume prompt
document.addEventListener('DOMContentLoaded', async () => {
    const isNewUser = localStorage.getItem('newUserSignup');
    const hasResume = localStorage.getItem('userCVText');

    if (isNewUser === 'true') {
        const client = window.supabaseClient || supabaseClient;
        const { data: { session } } = client ? await client.auth.getSession() : { data: { session: null } };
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
                .single();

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

// Fetch and cache user profile data from Supabase on login
async function fetchAndCacheProfileData() {
    if (!currentSession?.user?.id) return null;

    try {
        const hydrated = await window.MSCProfileState.hydrateProfileFromSupabase(supabaseClient, currentSession.user);
        const data = hydrated.data;

        if (data) {
            const profileObj = hydrated.profile || data.profile || {};
            if (data.ocr_cv) {
                localStorage.setItem('userCVText', data.ocr_cv);
                if (profileObj.cv_cloud_synced) {
                    setCloudSyncFlag();
                } else {
                    clearCloudSyncFlag();
                }
            } else {
                clearCloudSyncFlag();
            }
            if (hydrated.profile || data.profile) {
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
                return data.profile;
            }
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

// Show job preference modal
function showJobPreferenceModal() {
    const modal = document.getElementById('jobPreferenceModal');
    if (modal) {
        modal.style.display = 'flex';
    }
}

// Hide job preference modal
function hideJobPreferenceModal() {
    const modal = document.getElementById('jobPreferenceModal');
    if (modal) {
        modal.style.display = 'none';
    }
}

// Initialize preference modal event listeners
function initJobPreferenceModal() {
    const preferenceOptions = document.querySelectorAll('.pref-option-btn');

    preferenceOptions.forEach(btn => {
        btn.addEventListener('click', async () => {
            const preference = btn.dataset.preference;
            if (!preference) return;

            preferenceOptions.forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');

            await saveJobPreference(preference);

            setTimeout(() => {
                hideJobPreferenceModal();

                if (preference === 'fresher_experienced' || preference === 'semi_experienced') {
                    state.experience = 'Experienced';
                } else if (preference === 'fresher_fresher' || preference === 'semi_fresher') {
                    state.experience = 'Freshers';
                }

                // Redirect to preferred portal
                if (!redirectToPreferredPortal(preference)) {
                    syncFiltersUI();
                    resetAndFetch();
                }
            }, 300);
        });
    });

    const skipBtn = document.getElementById('skipPreferenceBtn');
    if (skipBtn) {
        skipBtn.addEventListener('click', async () => {
            await saveJobPreference('industrial');
            hideJobPreferenceModal();

            const path = window.location.pathname;
            if (path !== '/' && path !== '/index.html') {
                window.location.href = '/';
            }
        });
    }

    const modal = document.getElementById('jobPreferenceModal');
    if (modal) {
        modal.addEventListener('click', (e) => {
            // Don't close on background click - user must select an option
        });
    }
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
    if (!currentSession) return;

    // Check if we have cached CV data to sync
    const userCVImages = localStorage.getItem('userCVImages');
    let userCVText = localStorage.getItem('userCVText');

    // If we have local images but they haven't been successfully synced yet during this user's lifecycle,
    // we upload them regardless of general cloud synced status (since they could be missing in the bucket)
    if (userCVImages) {
        if (localStorage.getItem('cv_images_synced') === 'true') {
            return; // Already synced this local file
        }
    } else {
        // No local images, fallback to checking general cloud sync
        if (isCloudSynced()) return;
        return; // Nothing to sync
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
            return;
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
            } else {
                console.error("Background Sync: Worker returned uploaded=false", data.storage_error);
                clearCloudSyncFlag();
            }
        } else {
            clearCloudSyncFlag();
        }
    } catch (e) {
        console.error("Background Sync Failed:", e);
        clearCloudSyncFlag();
    }
}


// Skip button handler - set industrial as default and redirect


// Check and handle job preference on page load
document.addEventListener('DOMContentLoaded', async () => {
    setTimeout(async () => {
        const preference = await loadJobPreferenceFromProfile();

        if (currentSession && !preference) {
            // For unified email portal, we might not need this prompt
            // Let's just bypass it for now as this is specific to `jobs-by-email.html`
        } else if (currentSession && preference) {
            // Skip experience logic because it's handled by portals
            redirectToPreferredPortal(preference);
        }

        // Initialize modal event listeners
        initJobPreferenceModal();
    }, 500);
});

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
            <span>${percent === 100 ? '✅ Your profile is complete — you can use Easy Apply.' : `${dismissedOnboarding ? '🔎 Let recruiters find you — complete your Profile' : '🎯 Complete your Profile'} to get 5x higher interview opportunities.`}</span>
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

