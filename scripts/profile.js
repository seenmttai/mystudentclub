import { calculateProfileCompletion, getProfileCompletionItems, hasResumeEvidence, formatSchoolScore, isSchoolEducationComplete, normalizeSchoolScoreType, normalizeSchoolScoreValue } from './profile-completion.js?v=20261125_1';
import { checkCvOnFile, markCvOnFile, readCvOnFile } from './cv-on-file.js?v=20261125_1';
import { sendCvToStorage, readCvForProfile, listStoredCvPages, cvUploadFailureMessage, newUploadId, checkCvUpload, removeStoredCv, UPLOAD_ID_RETRY_MS } from './cv-upload.js?v=20261231_1';
import { askPhoneOnce, primePhoneStep } from './phone-step.js?v=20261229_1';

const supabaseUrl = 'https://auth.mystudentclub.com';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml6c2dnZHRkaWFjeGRzampuY2RxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzg1OTEzNjUsImV4cCI6MjA1NDE2NzM2NX0.FVKBJG-TmXiiYzBDjGIRBM2zg-DYxzNP--WM6q2UMt0';
const supabaseClient = window.supabaseClient || (typeof supabase !== 'undefined' ? supabase.createClient(supabaseUrl, supabaseKey) : null);
pdfjsLib.GlobalWorkerOptions.workerSrc = '/scripts/vendor/pdf.worker.min.js';
const PHOTO_WORKER_URL = 'https://hire.mystudentclub.com';

// Calls to the CV services must never leave a student waiting forever (17 Nov 2026: a CV backup that never answered
// left the Save button on "Saving" for minutes). After the limit the request is cancelled and the caller shows a message.
const CV_BACKUP_TIMEOUT_MS = 60000;
const CV_READ_TIMEOUT_MS = 90000;
function fetchWithTimeout(url, options = {}, ms = CV_BACKUP_TIMEOUT_MS) {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms); // also covers reading the reply; a late abort after it is harmless
    return fetch(url, { ...options, signal: controller.signal });
}
const isTimeout = (error) => Boolean(error && error.name === 'AbortError');
let userPhotoBlobUrl = null;

// DOM refs
const profileForm = document.getElementById('profile-form');
const loadingOverlay = document.getElementById('loading-overlay');
const saveBtn = document.getElementById('saveBtn');
let currentUser = null;
let lastUpdatedISO = null;
let currentLookingFor = null;
// This tab's view of the profile when it last loaded or saved it. Saves overwrite only the keys
// that changed since then, so edits made in the app or another tab meanwhile are kept.
let profileSaveBaseline = null;
let profileInSave = null; // the form as the latest save read it
// True once this tab has new resume text (an upload here). It only keeps the server's copy from replacing this tab's
// local copy: the page never writes ocr_cv itself any more. The resume Worker saves the CV's text (12 Dec 2026), with
// the upload's generation, so a page can never put a stale text or a PDF that did not upload over the text on file.
let ocrChangedInTab = false;
// Profile writes run one at a time, so each merges over the previous one's result.
let profileWriteChain = Promise.resolve();
// Set when the student removes the resume here, so the next save clears it on the server too.
let resumeRemovedInTab = false;
// The CV picked in this tab, kept in memory until it reaches storage ({ uid, images, pdf, text, stored }), and the
// upload in progress, so two clicks never send it twice (see "SENDING THE CV TO STORAGE").
let cvInMemory = null;
let cvSending = null;

// Intake fields without editor controls must survive ordinary profile saves.
// Browser drafts are read only when they are explicitly owned by this account.
function readOwnProfileCache() {
    try {
        if (window.MSCProfileState?.readCachedProfile && currentUser?.id) {
            return window.MSCProfileState.readCachedProfile(currentUser.id);
        }
        const owner = localStorage.getItem('userProfileDataUserId') || localStorage.getItem('msc_profile_cache_owner');
        if (!currentUser || (owner && owner !== currentUser.id) || !owner) return null;
        return JSON.parse(localStorage.getItem('userProfileData') || 'null');
    } catch (_) { return null; }
}

function cacheOwnProfile(profile) {
    if (!currentUser) return;
    if (window.MSCProfileState?.cacheProfile && currentUser?.id) {
        window.MSCProfileState.cacheProfile(profile, currentUser.id);
    }
    localStorage.setItem('msc_profile_cache_owner', currentUser.id);
    localStorage.setItem('userProfileDataUserId', currentUser.id);
    localStorage.setItem('userProfileData', JSON.stringify(profile));
}

function preserveCareerProfileFields(values) {
    const saved = readOwnProfileCache() || {};
    const result = {};
    for (const key of ['career_intake', 'recruiter_sharing_consent', 'marketing_email_consent', 'career_intake_consent_at',
        'industrial_training_eligibility_date', 'articleship_1yr_end_date', 'ca_final_status', 'ca_inter_status',
        'ca_final_attempt', 'ca_inter_attempt', 'ca_final_groups_cleared', 'portal_type', 'total_experience',
        'years_of_experience']) {
        if (Object.prototype.hasOwnProperty.call(saved, key)) result[key] = saved[key];
    }
    return Object.assign(result, values);
}

// The profile object exactly as this tab's saves build it (form values + career fields + resume flags).
function buildTabProfile() {
    const profileData = preserveCareerProfileFields(normalizeSchoolEducationProfile(Object.fromEntries(new FormData(profileForm).entries())));
    delete profileData.resume;
    delete profileData.cover_letter;
    const cvFileName = localStorage.getItem('userCVFileName');
    if (cvFileName) profileData.cv_filename = cvFileName;
    profileData.cv_cloud_synced = isCloudSynced();
    if (currentUser?.email) profileData.email = currentUser.email;
    return profileData;
}

function takeProfileSaveBaseline() {
    if (!profileForm) return;
    try { profileSaveBaseline = buildTabProfile(); } catch (_) { profileSaveBaseline = null; }
}

// The phone step (phone-step.js) saved a mobile number: show it here, unless the field is being edited, and hand it to a
// save under way that read the form before this.
function showSavedPhone(phone) {
    const field = profileForm.elements.contact_number;
    const before = String(profileSaveBaseline?.contact_number ?? '');
    if (field.value === before) field.value = phone;
    if (profileInSave?.contact_number === before) profileInSave.contact_number = phone;
    if (profileSaveBaseline) profileSaveBaseline.contact_number = phone;
    refreshHeader();
}

// A resume this account already has on file: uploaded in this browser, synced to the cloud,
// or uploaded from the app (its text arrives with the profile as ocr_cv).
function hasResumeOnFile() {
    return !!(localStorage.getItem('userCVImages') || isCloudSynced() || (localStorage.getItem('userCVText') || '').trim());
}

// =================== TOAST NOTIFICATIONS ===================
function showToast(message, type = 'info', duration = 6000) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const safeDuration = duration > 0 ? Math.max(duration, 3500) : 0;

    const icons = {
        success: '<i class="fas fa-check-circle"></i>',
        error: '<i class="fas fa-times-circle"></i>',
        warning: '<i class="fas fa-exclamation-triangle"></i>',
        info: '<i class="fas fa-info-circle"></i>'
    };

    const titles = {
        success: 'Success',
        error: 'Error',
        warning: 'Warning',
        info: 'Information'
    };

    const toast = document.createElement('div');
    toast.className = `p2-toast p2-toast-${type}`;
    toast.innerHTML = `
        <div class="p2-toast-icon">${icons[type] || icons.info}</div>
        <div class="p2-toast-content">
            <div class="p2-toast-title">${titles[type] || titles.info}</div>
            <div class="p2-toast-message">${message}</div>
        </div>
        <button class="p2-toast-close" aria-label="Close notification">
            <i class="fas fa-times"></i>
        </button>
        <div class="p2-toast-progress"></div>
    `;

    container.appendChild(toast);
    requestAnimationFrame(() => {
        toast.classList.add('is-visible');
    });

    const closeBtn = toast.querySelector('.p2-toast-close');
    const progressBar = toast.querySelector('.p2-toast-progress');
    let autoDismissTimer = null;
    let remainingTime = safeDuration;
    let timerStartedAt = null;
    let isClosing = false;

    const setProgressWidth = (value) => {
        if (!progressBar) return;
        progressBar.style.width = `${Math.max(0, Math.min(100, value))}%`;
    };

    const startTimer = () => {
        if (remainingTime <= 0 || isClosing) return;
        if (autoDismissTimer) clearTimeout(autoDismissTimer);
        timerStartedAt = Date.now();
        if (progressBar) {
            progressBar.style.transition = 'none';
            setProgressWidth((remainingTime / safeDuration) * 100);
            requestAnimationFrame(() => {
                progressBar.style.transition = `width ${remainingTime}ms linear`;
                setProgressWidth(0);
            });
        }
        autoDismissTimer = setTimeout(() => {
            removeToast();
        }, remainingTime);
    };

    const pauseTimer = () => {
        if (!autoDismissTimer || isClosing) return;
        clearTimeout(autoDismissTimer);
        autoDismissTimer = null;
        if (timerStartedAt) {
            remainingTime -= Date.now() - timerStartedAt;
            remainingTime = Math.max(0, remainingTime);
        }
        if (progressBar) {
            const computedWidth = parseFloat(window.getComputedStyle(progressBar).width);
            const toastWidth = parseFloat(window.getComputedStyle(toast).width) || 1;
            progressBar.style.transition = 'none';
            setProgressWidth((computedWidth / toastWidth) * 100);
        }
    };

    const removeToast = () => {
        if (isClosing) return;
        isClosing = true;
        toast.classList.remove('is-visible');
        toast.classList.add('is-exiting');
        if (autoDismissTimer) {
            clearTimeout(autoDismissTimer);
            autoDismissTimer = null;
        }
        setTimeout(() => {
            if (toast.parentNode) {
                toast.parentNode.removeChild(toast);
            }
        }, 300);
    };

    closeBtn.addEventListener('click', removeToast);

    toast.addEventListener('mouseenter', pauseTimer);
    toast.addEventListener('mouseleave', () => {
        if (safeDuration > 0) startTimer();
    });
    toast.addEventListener('focusin', pauseTimer);
    toast.addEventListener('focusout', () => {
        if (safeDuration > 0) startTimer();
    });

    if (safeDuration > 0) {
        startTimer();
    } else {
        setProgressWidth(0);
    }

    return toast;
}

const ENTRY_CLEAR_MAP = {
    'summary-entry-display': ['profile_summary', 'headline'],
    'cert-entry-display': ['cert_name', 'cert_issuer', 'cert_month', 'cert_year', 'cert_url'],
    'edu-final-display': ['ca_final_course', 'ca_final_attempts_type', 'ca_final_attempts', 'ca_final_clear_month', 'ca_final_clear_year', 'ca_final_app_month', 'ca_final_app_year', 'ca_final_air'],
    'edu-inter-display': ['ca_inter_course', 'ca_inter_attempts_type', 'ca_inter_attempts', 'ca_inter_clear_month', 'ca_inter_clear_year', 'ca_inter_air'],
    'edu-found-display': ['ca_found_course', 'ca_found_attempts_type', 'ca_found_attempts', 'ca_found_clear_month', 'ca_found_clear_year'],
    'edu-grad-display': ['grad_degree', 'grad_university', 'grad_year', 'grad_percentage'],
    'edu-12-display': ['class12_board', 'class12_school', 'class12_year', 'class12_percentage', 'class12_score_type', 'class12_cgpa_scale', 'class12_remarks'],
    'edu-10-display': ['class10_board', 'class10_school', 'class10_year', 'class10_percentage', 'class10_score_type', 'class10_cgpa_scale', 'class10_remarks'],
    'edu-other-display': ['other_edu_level', 'other_edu_course', 'other_edu_institute', 'other_edu_year', 'other_edu_score'],
    'emp-org-display': ['is_current_employment', 'employment_type', 'emp_exp_years', 'emp_exp_months', 'emp_company_name', 'emp_job_title', 'emp_join_year', 'emp_join_month', 'emp_salary_currency', 'emp_current_salary', 'emp_salary_breakdown', 'emp_skills_hidden', 'emp_job_profile', 'emp_notice_period'],
    'emp-art-display': ['articleship_firm_type', 'articleship_firm_name', 'articleship_domain', 'articleship_domain_other', 'articleship_start_year', 'articleship_start_month', 'articleship_end_year', 'articleship_end_month', 'articleship_client_industries', 'articleship_responsibilities'],
    'emp-it-display': ['industrial_training_company', 'it_industry', 'it_start_year', 'it_start_month', 'it_end_year', 'it_end_month', 'it_responsibilities'],
    'project-entry-display': ['project_title', 'project_tag', 'project_client', 'project_status', 'project_worked_from_year', 'project_worked_from_month', 'project_details', 'project_domain', 'project_skills', 'project_attachment_name', 'project_drive_link'],
    'key-skills-entry-display': ['key_skills']
};

const ENTRY_DEFAULT_VALUE_MAP = {
    is_current_employment: 'Yes',
    employment_type: 'Full-time',
    emp_salary_currency: 'INR',
    project_status: 'In progress'
};

// File configs
const fileConfig = {
    resume: {
        input: document.getElementById('resume'),
        dropZone: document.getElementById('resumeDropZone'),
        displayArea: document.getElementById('resume-display-area'),
        filenameEl: document.getElementById('resume-filename'),
        uploadArea: document.getElementById('resume-upload-area'),
        storageKeyText: 'userCVText',
        storageKeyName: 'userCVFileName',
        storageKeyImages: 'userCVImages'
    },
    cover_letter: {
        input: document.getElementById('cover_letter'),
        dropZone: document.getElementById('coverLetterDropZone'),
        displayArea: document.getElementById('cover-letter-display-area'),
        filenameEl: document.getElementById('cover-letter-filename'),
        uploadArea: document.getElementById('cover-letter-upload-area'),
        storageKeyText: 'userCoverLetterText',
        storageKeyName: 'userCoverLetterFileName'
    }
};

// =================== SKILLS LOGIC ===================
let skillsList = [];
let keySkillsList = [];

function renderSkills() {
    const skillsInput = document.getElementById('skills_input');
    const skillsContainer = document.getElementById('skills_container');
    const skillsHidden = document.getElementById('emp_skills_hidden');
    if (!skillsContainer) return;

    // clear old tags
    document.querySelectorAll('.p2-skill-tag').forEach(tag => tag.remove());

    skillsList.forEach((skill, index) => {
        const tag = document.createElement('span');
        tag.className = 'p2-skill-tag';
        tag.innerHTML = `${skill} <i class="fas fa-times" data-index="${index}"></i>`;
        skillsContainer.insertBefore(tag, skillsInput);
    });

    if (skillsHidden) skillsHidden.value = skillsList.join(', ');

    // Remove listener
    document.querySelectorAll('.p2-skill-tag i').forEach(closeBtn => {
        closeBtn.addEventListener('click', (e) => {
            const idx = parseInt(e.target.getAttribute('data-index'));
            skillsList.splice(idx, 1);
            renderSkills();
        });
    });
}

function renderKeySkills() {
    const keySkillsInput = document.getElementById('key_skills_input');
    const keySkillsContainer = document.getElementById('key_skills_container');
    const keySkillsHidden = document.getElementById('key_skills');
    if (!keySkillsContainer) return;

    // clear old tags
    document.querySelectorAll('.p2-key-skill-tag').forEach(tag => tag.remove());

    keySkillsList.forEach((skill, index) => {
        const tag = document.createElement('span');
        tag.className = 'p2-key-skill-tag';
        tag.innerHTML = `${skill} <i class="fas fa-times" data-key-index="${index}"></i>`;
        keySkillsContainer.insertBefore(tag, keySkillsInput);
    });

    if (keySkillsHidden) keySkillsHidden.value = keySkillsList.join(', ');

    // Remove listener
    document.querySelectorAll('.p2-key-skill-tag i').forEach(closeBtn => {
        closeBtn.addEventListener('click', (e) => {
            const idx = parseInt(e.target.getAttribute('data-key-index'));
            keySkillsList.splice(idx, 1);
            renderKeySkills();
        });
    });
}

// =================== AUTH ===================
async function checkAuth() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session || !session.user) {
        window.location.href = '/login.html';
        return null;
    }
    currentUser = session.user;
    return session.user;
}

// =================== LOADING ===================
function showLoading(visible, text = 'Loading...') {
    if (visible) {
        loadingOverlay.querySelector('p').textContent = text;
        loadingOverlay.style.display = 'flex';
    } else {
        loadingOverlay.style.display = 'none';
    }
}

// =================== WIZARD CONSTANTS ===================
const WZ_QUESTION_CONFIGS = {
    preferred_locations: {
        id: 'preferred_locations', icon: '📍',
        question: 'Where are you looking for opportunities?',
        hint: 'Select all that apply — or type a city and press Enter',
        type: 'chips_custom',
        options: ['Mumbai', 'Delhi NCR', 'Bangalore', 'Hyderabad', 'Pune', 'Chennai', 'Kolkata', 'Ahmedabad', 'Jaipur', 'PAN India'],
        profileKey: 'preferred_locations', optional: true
    },
    relocation: {
        id: 'relocation', icon: '🔄',
        question: 'Are you open to relocating for the right opportunity?',
        hint: null, type: 'radio',
        options: [
            { label: 'Yes, open to relocation', value: 'Yes' },
            { label: 'No, prefer current city', value: 'No' },
            { label: 'PAN India — anywhere in India', value: 'PAN India' }
        ],
        profileKey: 'relocation_preference', optional: false
    },
    joining_date: {
        id: 'joining_date', icon: '📅',
        question: 'When can you start?',
        hint: 'Earliest date you can join',
        type: 'date', profileKey: 'earliest_joining_date', optional: true
    },
    expected_ctc: {
        id: 'expected_ctc', icon: '💰',
        question: 'What is your expected CTC?',
        hint: 'Annual package in INR',
        type: 'salary', profileKey: 'expected_salary', placeholder: 'e.g., 10,00,000', optional: true
    },
    expected_ctc_experienced: {
        id: 'expected_ctc', icon: '💰',
        question: 'What is your expected CTC?',
        hint: 'Annual package in INR',
        type: 'salary', profileKey: 'expected_salary', placeholder: 'e.g., 40,00,000', optional: true
    },
    expected_ctc_semi: {
        id: 'expected_ctc', icon: '💰',
        question: 'What is your expected CTC?',
        hint: 'Annual package in INR',
        type: 'salary', profileKey: 'expected_salary', placeholder: 'e.g., 8,00,000', optional: true
    },
    current_ctc: {
        id: 'current_ctc', icon: '💵',
        question: 'What is your current CTC?',
        hint: 'Annual package in INR',
        type: 'salary', profileKey: 'emp_current_salary', aiKey: 'emp_current_salary', optional: true
    },
    expected_stipend: {
        id: 'expected_stipend', icon: '💰',
        question: 'What monthly stipend are you expecting?',
        hint: 'In ₹ — leave blank if not sure',
        type: 'salary', profileKey: 'expected_salary', placeholder: 'e.g., 2,30,000', optional: true
    },
    expected_stipend_industrial: {
        id: 'expected_stipend', icon: '💰',
        question: 'What monthly stipend are you expecting?',
        hint: 'In ₹ — leave blank if not sure',
        type: 'salary', profileKey: 'expected_salary', placeholder: 'e.g., 25,000', optional: true
    },
    expected_stipend_articleship: {
        id: 'expected_stipend', icon: '💰',
        question: 'What monthly stipend are you expecting?',
        hint: 'In ₹ — leave blank if not sure',
        type: 'salary', profileKey: 'expected_salary', placeholder: 'e.g., 10,000', optional: true
    },
    preferred_domains: {
        id: 'preferred_domains', icon: '🎯',
        question: 'Which domains are you interested in?',
        hint: 'Select all that apply',
        type: 'chips_grouped',
        options: [
            { group: 'Finance', items: ['FP&A', 'Business Finance', 'Controllership', 'Financial Reporting', 'Accounting & Reporting', 'MIS Reporting', 'Finance & Accounts', 'Treasury', 'Supply Chain Finance', 'Costing & Plant Finance', 'Banking & Credit', 'Finance'] },
            { group: 'Audit, Risk & Compliance', items: ['Statutory Audit', 'Internal Audit', 'Concurrent Audit', 'Risk Advisory', 'SOX / IFC Controls', 'Forensics', 'Compliance'] },
            { group: 'Tax', items: ['Direct Tax', 'Indirect Tax (GST)', 'Transfer Pricing', 'International Taxation', 'M&A Tax'] },
            { group: 'Deals & Capital Markets', items: ['Deals & Transaction Advisory', 'Due Diligence', 'Valuation', 'Investment Banking', 'Equity Research', 'Mergers & Acquisitions (M&A)'] },
            { group: 'Consulting', items: ['Management Consulting', 'Strategy'] },
            { group: 'Emerging', items: ['Data Analytics / Power BI', 'ESG & Sustainability'] },
            { group: 'Other', items: ['Other'] }
        ],
        profileKey: 'preferred_domains', optional: true
    },
    preferred_domains_industrial: {
        id: 'preferred_domains', icon: '🎯',
        question: 'Which domains are you interested in?',
        hint: 'Select all that apply',
        type: 'chips',
        options: ['FP&A', 'Business Finance', 'Supply Chain Finance', 'Treasury', 'Controllership', 'Financial Reporting', 'Accounting & Reporting', 'MIS Reporting', 'Finance & Accounts', 'Banking & Credit', 'Costing & Plant Finance', 'Finance', 'Internal Audit', 'Direct Tax', 'Indirect Tax (GST)', 'Transfer Pricing', 'Valuation', 'Due Diligence', 'Deals & Transaction Advisory', 'Investment Banking', 'Equity Research', 'Mergers & Acquisitions (M&A)', 'Strategy', 'Management Consulting', 'Forensics', 'Other'],
        profileKey: 'preferred_domains', optional: true
    },
    preferred_firm_type: {
        id: 'preferred_firm_type', icon: '🏢',
        question: 'What type of CA firm are you looking for?',
        hint: 'Select all that apply',
        type: 'chips',
        options: ['Big 4', 'Big 6', 'Big 10', 'Mid Size', 'Small Size', 'Any'],
        profileKey: 'preferred_firm_type', optional: true
    },
    preferred_industries: {
        id: 'preferred_industries', icon: '🏭',
        question: 'Which industries would you like to work in?',
        hint: 'Select all that apply',
        type: 'chips',
        options: ['CA Firms', 'Banking', 'Financial Services', 'FinTech', 'Consulting', 'E-Commerce', 'FMCG', 'Government / PSU', 'Education (EdTech)', 'Manufacturing', 'IT & Technology', 'Insurance', 'Healthcare & Pharmaceuticals', 'Automobile', 'Infrastructure & Real Estate', 'Energy, Oil & Gas', 'Power & Utilities', 'Logistics & Supply Chain', 'Retail', 'Telecom', 'Chemicals', 'Metals & Mining', 'Media & Entertainment', 'Hospitality & Travel', 'NGO / Non-Profit', 'Other'],
        profileKey: 'preferred_industries', optional: true
    },
    preferred_industries_industrial: {
        id: 'preferred_industries', icon: '🏭',
        question: 'Which industries would you like to work in?',
        hint: 'Select all that apply',
        type: 'chips',
        options: ['Banking', 'Financial Services', 'FinTech', 'Consulting', 'E-Commerce', 'FMCG', 'Manufacturing', 'Education (EdTech)', 'IT & Technology', 'Insurance', 'Healthcare & Pharmaceuticals', 'Automobile', 'Infrastructure & Real Estate', 'Energy, Oil & Gas', 'Logistics & Supply Chain', 'Retail', 'Telecom', 'Media & Entertainment', 'Other'],
        profileKey: 'preferred_industries', optional: true
    },
    preferred_industries_articleship: {
        id: 'preferred_industries', icon: '🏭',
        question: 'Which client industries or business types would you like to work with during your articleship?',
        hint: 'Select all that apply',
        type: 'chips',
        options: ['Listed Companies', 'MNCs', 'Startups', 'SMEs', 'Banking', 'Financial Services', 'FMCG', 'Manufacturing', 'IT & Technology', 'E-Commerce', 'Consulting', 'Pharma & Healthcare', 'Automobile', 'Infrastructure', 'Real Estate', 'Retail', 'Energy & Utilities', 'Telecom', 'Logistics', 'Government & PSU', 'Others'],
        profileKey: 'preferred_industries', optional: true
    },
    notice_period: {
        id: 'notice_period', icon: '📋',
        question: 'What is your current notice period?',
        hint: null, type: 'radio',
        options: [
            { label: 'Immediate Joiner', value: 'Immediate Joiner' },
            { label: '15 Days or less', value: '15 Days or less' },
            { label: '1 Month', value: '1 Month' },
            { label: '2 Months', value: '2 Months' },
            { label: '3 Months', value: '3 Months' }
        ],
        profileKey: 'notice_period', optional: true
    },
    employment_status: {
        id: 'employment_status', icon: '💼',
        question: 'What is your current employment status?',
        hint: null, type: 'radio',
        options: [
            { label: 'Currently Employed', value: 'Employed' },
            { label: 'Currently Unemployed / Actively looking', value: 'Unemployed' }
        ],
        profileKey: 'current_employment_status', optional: false
    },
    yoe_experienced: {
        id: 'yoe_experienced', icon: '📅',
        question: 'How many years of post-qualification experience do you have?',
        hint: null, type: 'radio',
        options: [
            { label: '1 Year', value: '1 Year' },
            { label: '2 Years', value: '2 Years' },
            { label: '3 Years', value: '3 Years' },
            { label: '4 Years', value: '4 Years' },
            { label: '5 Years', value: '5 Years' },
            { label: '6–10 Years', value: '6 Years' },
            { label: '10+ Years', value: '10 Years' }
        ],
        profileKey: 'emp_exp_years', optional: false
    },
    yoe_semi: {
        id: 'yoe_semi', icon: '📅',
        question: 'How many years of work experience do you have?',
        hint: null, type: 'radio',
        options: [
            { label: 'Less than 1 year', value: '0' },
            { label: '1 Year', value: '1' },
            { label: '2 Years', value: '2' },
            { label: '3 Years', value: '3' },
            { label: '4 Years', value: '4' },
            { label: '5 Years', value: '5' },
            { label: '6–10 Years', value: '6' },
            { label: '10+ Years', value: '10' }
        ],
        profileKey: 'emp_exp_years', optional: false
    },
    gender: {
        id: 'gender', icon: '🧑',
        question: 'What is your gender?',
        hint: null, type: 'radio',
        options: [
            { label: 'Male', value: 'Male' },
            { label: 'Female', value: 'Female' },
            { label: 'Other', value: 'Other' }
        ],
        // Not skippable: gender counts towards 100%, which Easy Apply needs (Padam, 22 Nov 2026).
        profileKey: 'gender', optional: false
    }
};

const WZ_ROLE_QUESTIONS = {
    'industrial': ['gender', 'preferred_locations', 'joining_date', 'expected_stipend_industrial', 'preferred_domains_industrial', 'preferred_industries_industrial'],
    'articleship': ['gender', 'preferred_locations', 'joining_date', 'expected_stipend_articleship', 'preferred_firm_type', 'preferred_industries_articleship'],
    'fresher_fresher': ['gender', 'preferred_locations', 'joining_date', 'expected_ctc', 'preferred_domains', 'preferred_industries'],
    'fresher_experienced': ['gender', 'yoe_experienced', 'preferred_locations', 'joining_date', 'current_ctc', 'expected_ctc_experienced', 'preferred_domains', 'preferred_industries', 'employment_status', 'notice_period'],
    'semi_fresher': ['gender', 'preferred_locations', 'joining_date', 'expected_ctc_semi', 'preferred_domains', 'preferred_industries', 'employment_status', 'notice_period'],
    'semi_experienced': ['gender', 'yoe_semi', 'preferred_locations', 'joining_date', 'expected_ctc_semi', 'preferred_domains', 'preferred_industries', 'employment_status', 'notice_period'],
};

// Master list of fields to check after AI extraction — portal-specific
function getWzMissingFields(portalType) {
    const f = (id, label, icon, type, optional, placeholder, hint, options) => ({ id, label, icon, type, inputName: id, profileKey: id, required: !optional, optional: !!optional, placeholder: placeholder || '', hint: hint || '', options: options || null });

    const common = [
        f('name', 'Full Name', '👤', 'text'),
        f('contact_number', 'Contact Number', '📱', 'tel'),
        f('current_city', 'Current City', '📍', 'text', true),
        f('linkedin_url', 'LinkedIn Profile', '💼', 'url', true),
        f('profile_summary', 'Profile Summary', '📝', 'textarea', true),
        f('grad_degree', 'Graduation Degree', '🎓', 'text', true),
    ];

    const caInterFields = [
        f('ca_inter_clear_year', 'CA Inter Cleared Year', '📚', 'text', true),
        f('ca_inter_score', 'CA Inter Score %', '📊', 'text', true),
        f('ca_inter_attempts', 'CA Inter Attempts', '🔄', 'number', true, 'If First Attempt, 1'),
        f('articleship_firm_type', 'Articleship Firm Type', '🏢', 'radio', true, '', null, ['Big 4', 'Big 6', 'Big 10', 'Mid Size Firm', 'Small Size Firm']),
        f('articleship_firm_name', 'Articleship Firm Name', '🏢', 'text', true, 'e.g., Deloitte, KPMG, ABC & Associates'),
        f('articleship_domain', 'Articleship Domain(s)', '📂', 'chips', true, '', 'Select all that apply', ['Statutory Audit', 'Internal Audit', 'Concurrent Audit', 'SOX / IFC Controls', 'Direct Tax', 'Indirect Tax (GST)', 'International Taxation', 'Transfer Pricing', 'M&A Tax', 'Forensics', 'Risk Advisory', 'Consulting', 'Due Diligence', 'Valuation', 'Deals & Transaction Advisory', 'Accounting & Bookkeeping', 'Accounting & Reporting', 'Financial Reporting (Ind AS / IFRS)', 'Compliance', 'Other']),
        f('articleship_client_industries', 'Client Industries', '🏭', 'text', true, 'e.g., Banking, FMCG, Manufacturing, IT, Pharma', 'If you\'ve worked with clients across multiple industries during your articleship, list them separated by commas (e.g., Banking, Manufacturing, FMCG). This helps recruiters understand your industry exposure.'),
        f('additional_qualifications', 'Additional Qualifications', '🎓', 'chips', true, '', 'Select all that apply', ['CFA', 'CS', 'CMA', 'ACCA', 'CPA', 'FRM', 'MBA', 'LLB', 'DISA', 'CISA', 'Financial Modelling', 'Other']),
    ];

    const caFinalFields = [
        f('ca_final_course', 'CA Final Course', '🏆', 'radio', true, '', null, ['CA Final (Both Groups)', 'CA Final G1', 'CA Final G2']),
        f('ca_final_clear_year', 'CA Final Cleared Year', '🏆', 'text', true),
        f('ca_final_score', 'CA Final Score %', '📊', 'text', true),
        f('ca_final_attempts', 'CA Final Attempts', '🔄', 'number', true, 'If First Attempt, 1'),
        f('ca_inter_clear_year', 'CA Inter Cleared Year', '📚', 'text', true),
        f('ca_inter_score', 'CA Inter Score %', '📊', 'text', true),
        f('ca_inter_attempts', 'CA Inter Attempts', '🔄', 'number', true, 'If First Attempt, 1'),
        f('articleship_firm_type', 'Articleship Firm Type', '🏢', 'radio', true, '', null, ['Big 4', 'Big 6', 'Big 10', 'Mid Size Firm', 'Small Size Firm']),
        f('articleship_firm_name', 'Articleship Firm Name', '🏢', 'text', true, 'e.g., Deloitte, KPMG, ABC & Associates'),
        f('articleship_domain', 'Articleship Domain(s)', '📂', 'chips', true, '', 'Select all that apply', ['Statutory Audit', 'Internal Audit', 'Concurrent Audit', 'SOX / IFC Controls', 'Direct Tax', 'Indirect Tax (GST)', 'International Taxation', 'Transfer Pricing', 'M&A Tax', 'Forensics', 'Risk Advisory', 'Consulting', 'Due Diligence', 'Valuation', 'Deals & Transaction Advisory', 'Accounting & Bookkeeping', 'Accounting & Reporting', 'Financial Reporting (Ind AS / IFRS)', 'Compliance', 'Other']),
        f('articleship_client_industries', 'Client Industries', '🏭', 'text', true, 'e.g., Banking, FMCG, Manufacturing, IT, Pharma', 'If you\'ve worked with clients across multiple industries during your articleship, list them separated by commas (e.g., Banking, Manufacturing, FMCG). This helps recruiters understand your industry exposure.'),
        f('additional_qualifications', 'Additional Qualifications', '🎓', 'chips', true, '', 'Select all that apply', ['CFA', 'CS', 'CMA', 'ACCA', 'CPA', 'FRM', 'MBA', 'LLB', 'DISA', 'CISA', 'Financial Modelling', 'Other']),
    ];

    const empFields = [
        f('emp_company_name', 'Current Company', '🏢', 'text', true),
        f('emp_job_title', 'Current Job Title', '💼', 'text', true),
    ];
    const currentSalaryField = f('emp_current_salary', 'Current CTC', '💰', 'text', true);

    const itIndustryField = f('it_industry', 'Industrial Training Company Industry', '🏢', 'radio', true, '', 'If you completed Industrial Training, select the industry of your company', ['Banking', 'Financial Services', 'Insurance', 'FMCG', 'Manufacturing', 'IT / Technology', 'E-Commerce', 'Pharma & Healthcare', 'Automobile', 'Infrastructure', 'Energy & Power', 'Logistics & Supply Chain', 'Telecom', 'Real Estate', 'Retail', 'Consulting', 'Media & Entertainment', 'Other']);
    const currentIndustryField = f('current_industry', 'Current Industry', '🏭', 'radio', true, '', null, ['Banking', 'Financial Services', 'Insurance', 'FMCG', 'Manufacturing', 'IT / Technology', 'E-Commerce', 'Pharma & Healthcare', 'Automobile', 'Infrastructure', 'Energy & Power', 'Logistics & Supply Chain', 'Telecom', 'Real Estate', 'Retail', 'Consulting', 'Media & Entertainment', 'Other']);
    const noticePeriodField = f('notice_period', 'Notice Period', '📋', 'radio', true, '', 'What is your current notice period?', ['Immediate Joiner', '15 Days or less', '1 Month', '2 Months', '3 Months']);
    const numPartnersField = f('articleship_num_partners', 'Number of Partners', '👥', 'number', true, 'e.g., 3', 'Number of partners in the firm');

    if (portalType === 'industrial') return [
        ...common, ...caInterFields,
        f('articleship_responsibilities', 'Key Responsibilities', '📝', 'textarea', true, 'Describe your key responsibilities and work done during articleship...', 'Describe your key responsibilities and work done during articleship'),
        f('key_skills', 'Your Skills', '🛠️', 'text', true,
            'e.g., Advanced Excel, Financial Modelling, SAP, Power BI, GST, Direct Tax, Financial Reporting, Internal Audit, Valuation, MIS Reporting',
            'List your technical and professional skills separated by commas. Include software, finance, accounting, tax, audit, and analytical skills that highlight your strengths.'),
        f('notice_period', 'Notice Period', '📋', 'text', true,
            'e.g., Immediate Joiner, 1 Month, 2 Months, 3 Months',
            'What is your current notice period?'),
        numPartnersField,
    ];
    if (portalType === 'articleship') {
        const caInterFieldsArticleship = caInterFields.filter(f => !['articleship_firm_name', 'articleship_domain', 'articleship_client_industries'].includes(f.id));
        return [...common, ...caInterFieldsArticleship];
    }
    if (portalType === 'semi_fresher') return [...common, ...caInterFields, currentIndustryField, numPartnersField];
    if (portalType === 'semi_experienced') return [...common, ...caInterFields, ...empFields, currentSalaryField, currentIndustryField, numPartnersField];
    if (portalType === 'fresher_experienced') return [...common, ...caFinalFields, ...empFields, currentIndustryField];
    return [...common, ...caFinalFields, itIndustryField, noticePeriodField, numPartnersField]; // fresher_fresher
}


// =================== PORTAL SECTIONS ===================
function applyPortalSections(type) {
    if (!type) return;
    document.querySelectorAll('[data-portal]').forEach(el => {
        const portals = el.dataset.portal.split(',').map(s => s.trim());
        el.style.display = portals.includes(type) ? '' : 'none';
    });
    // The app lets every student add a current organization. Never hide one that is saved.
    const employment = document.getElementById('sec-employment');
    const savedOrg = ['emp_company_name', 'emp_job_title'].some(name => (profileForm?.elements[name]?.value || '').trim());
    if (employment && savedOrg) employment.style.display = '';
}

// =================== CHIP MULTI-SELECT HELPERS ===================
function initChipMultiSelect(containerSelector, hiddenId) {
    const container = document.getElementById(containerSelector);
    const hidden = document.getElementById(hiddenId);
    if (!container || !hidden) return;
    container.addEventListener('click', e => {
        const chip = e.target.closest('.p2-chip');
        if (!chip) return;
        const chk = chip.querySelector('input[type="checkbox"]');
        if (!chk) return;
        chk.checked = !chk.checked;
        chip.classList.toggle('selected', chk.checked);
        hidden.value = Array.from(container.querySelectorAll('input[type="checkbox"]:checked')).map(c => c.value).join(', ');
    });
}

function restoreChipMultiSelect(containerSelector, hiddenId) {
    const container = document.getElementById(containerSelector);
    const hidden = document.getElementById(hiddenId);
    if (!container || !hidden || !hidden.value) return;
    const vals = hidden.value.split(',').map(s => s.trim());
    container.querySelectorAll('input[type="checkbox"]').forEach(chk => {
        if (vals.includes(chk.value)) { chk.checked = true; chk.closest('.p2-chip').classList.add('selected'); }
    });
}

// =================== ADDITIONAL QUALIFICATIONS DETAILS ===================
const QUAL_STAGES = {
    'CFA': ['Level I', 'Level II', 'Level III', 'Charterholder'],
    'CS': ['CSEET', 'Executive', 'Professional', 'Qualified'],
    'CMA': ['Foundation', 'Intermediate', 'Final', 'Qualified'],
    'ACCA': ['Applied Knowledge', 'Applied Skills', 'Strategic Professional', 'Affiliate', 'Member'],
    'CPA': ['Exams in Progress', 'Passed Exams', 'Licensed CPA'],
    'FRM': ['Part I', 'Part II', 'Certified FRM'],
    'MBA': ['1st Year', 'Final Year', 'Completed'],
    'LLB': ['1st Year', '2nd Year', '3rd Year', '4th Year', '5th Year', 'Completed'],
    'DISA': ['Pursuing', 'Qualified'],
    'CISA': ['Pursuing', 'Qualified'],
    'Financial Modelling': ['Beginner', 'Intermediate', 'Advanced', 'Certified'],
    'Other': null
};
const QUAL_COMPLETED_STAGES = new Set([
    'Charterholder', 'Qualified', 'Completed', 'Licensed CPA', 'Certified FRM',
    'Member', 'Certified', 'Affiliate'
]);
const QUAL_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function qualFutureYears() {
    const y = new Date().getFullYear();
    return Array.from({ length: 8 }, (_, i) => y + i);
}
function qualPastYears() {
    const y = new Date().getFullYear();
    return Array.from({ length: 10 }, (_, i) => y - i);
}

function renderQualDetails(restore) {
    const container = document.getElementById('addl-qual-details');
    const hidden = document.getElementById('additional_qualifications');
    const detailsHidden = document.getElementById('additional_qual_details');
    if (!container || !hidden) return;

    if (!restore) saveQualDetails();

    const selected = hidden.value ? hidden.value.split(',').map(s => s.trim()).filter(Boolean) : [];
    let saved = {};
    try { saved = JSON.parse((detailsHidden && detailsHidden.value) || '{}'); } catch (e) { saved = {}; }

    if (selected.length === 0) {
        container.style.display = 'none';
        container.innerHTML = '';
        return;
    }

    const futureYrs = qualFutureYears();
    const pastYrs = qualPastYears();

    container.style.display = 'block';
    container.innerHTML = selected.map(qual => {
        const stages = QUAL_STAGES[qual];
        const data = saved[qual] || {};
        const currentStage = data.stage || '';
        const autoStatus = QUAL_COMPLETED_STAGES.has(currentStage) ? 'qualified' : 'pursuing';
        const currentStatus = data.status || autoStatus;
        const isPursuing = currentStatus === 'pursuing';
        const radioName = 'qual-status-' + qual.replace(/[\s/]+/g, '-');

        let stageHtml;
        if (qual === 'Other') {
            stageHtml = `
                <div class="p2-form-row">
                    <label>Qualification Name</label>
                    <input type="text" class="qual-custom-name" data-qual="Other" value="${(data.customName || '').replace(/"/g, '&quot;')}" placeholder="e.g., NISM, CFP">
                </div>
                <div class="p2-form-row">
                    <label>Current Stage</label>
                    <input type="text" class="qual-stage-text" data-qual="Other" value="${currentStage.replace(/"/g, '&quot;')}" placeholder="e.g., Pursuing, Year 2">
                </div>`;
        } else {
            const opts = stages.map(s => `<option value="${s}"${currentStage === s ? ' selected' : ''}>${s}</option>`).join('');
            stageHtml = `
                <div class="p2-form-row">
                    <label>Current Stage</label>
                    <select class="qual-stage-select" data-qual="${qual}">
                        <option value="">Select Stage</option>
                        ${opts}
                    </select>
                </div>`;
        }

        const monthOpts = QUAL_MONTHS.map(m => `<option${data.expectedMonth === m ? ' selected' : ''}>${m}</option>`).join('');
        const futureOpts = futureYrs.map(y => `<option${String(data.expectedYear) === String(y) ? ' selected' : ''}>${y}</option>`).join('');
        const pastOpts = pastYrs.map(y => `<option${String(data.yearQualified) === String(y) ? ' selected' : ''}>${y}</option>`).join('');

        return `<div class="qual-detail-block" data-qual="${qual}">
            <div class="qual-detail-title">${qual}</div>
            <div class="p2-form-grid">
                ${stageHtml}
                <div class="p2-form-row">
                    <label>Current Status</label>
                    <div class="qual-status-group">
                        <label class="qual-status-opt"><input type="radio" name="${radioName}" value="pursuing"${isPursuing ? ' checked' : ''}> Pursuing</label>
                        <label class="qual-status-opt"><input type="radio" name="${radioName}" value="qualified"${!isPursuing ? ' checked' : ''}> Qualified / Completed</label>
                    </div>
                </div>
                <div class="p2-form-row qual-pursuing-row"${isPursuing ? '' : ' style="display:none;"'}>
                    <label>Expected Completion</label>
                    <div style="display:flex;gap:0.5rem;">
                        <select class="qual-exp-month" data-qual="${qual}" style="flex:1;">
                            <option value="">Month</option>${monthOpts}
                        </select>
                        <select class="qual-exp-year" data-qual="${qual}" style="flex:1;">
                            <option value="">Year</option>${futureOpts}
                        </select>
                    </div>
                </div>
                <div class="p2-form-row qual-qualified-row"${!isPursuing ? '' : ' style="display:none;"'}>
                    <label>Year Qualified</label>
                    <select class="qual-year-qualified" data-qual="${qual}">
                        <option value="">Select Year</option>${pastOpts}
                    </select>
                </div>
            </div>
        </div>`;
    }).join('');

    // Stage change → auto-map status
    container.querySelectorAll('.qual-stage-select').forEach(sel => {
        sel.addEventListener('change', () => {
            const block = sel.closest('.qual-detail-block');
            const isCompleted = QUAL_COMPLETED_STAGES.has(sel.value);
            const status = isCompleted ? 'qualified' : 'pursuing';
            block.querySelectorAll('input[type="radio"]').forEach(r => { r.checked = r.value === status; });
            toggleQualStatusRows(block, status);
            saveQualDetails();
        });
    });

    // Status radio change
    container.querySelectorAll('.qual-status-opt input[type="radio"]').forEach(radio => {
        radio.addEventListener('change', () => {
            if (!radio.checked) return;
            toggleQualStatusRows(radio.closest('.qual-detail-block'), radio.value);
            saveQualDetails();
        });
    });

    // Any text/select change → persist
    container.querySelectorAll('select, input[type="text"]').forEach(el => {
        el.addEventListener('change', saveQualDetails);
    });
}

function toggleQualStatusRows(block, status) {
    const pursuing = block.querySelector('.qual-pursuing-row');
    const qualified = block.querySelector('.qual-qualified-row');
    if (pursuing) pursuing.style.display = status === 'pursuing' ? '' : 'none';
    if (qualified) qualified.style.display = status === 'qualified' ? '' : 'none';
}

function saveQualDetails() {
    const container = document.getElementById('addl-qual-details');
    const detailsHidden = document.getElementById('additional_qual_details');
    if (!container || !detailsHidden) return;
    const result = {};
    container.querySelectorAll('.qual-detail-block').forEach(block => {
        const qual = block.dataset.qual;
        const stageEl = block.querySelector('.qual-stage-select') || block.querySelector('.qual-stage-text');
        const customNameEl = block.querySelector('.qual-custom-name');
        const statusEl = block.querySelector('input[type="radio"]:checked');
        const expMonth = block.querySelector('.qual-exp-month');
        const expYear = block.querySelector('.qual-exp-year');
        const yearQual = block.querySelector('.qual-year-qualified');
        result[qual] = {
            stage: stageEl ? stageEl.value : '',
            status: statusEl ? statusEl.value : 'pursuing',
            expectedMonth: expMonth ? expMonth.value : '',
            expectedYear: expYear ? expYear.value : '',
            yearQualified: yearQual ? yearQual.value : ''
        };
        if (customNameEl) result[qual].customName = customNameEl.value;
    });
    detailsHidden.value = JSON.stringify(result);
}

// =================== WIZARD CONTROLLER ===================
const WZ = (() => {
    const st = {
        phase: 'cv',
        programType: null,
        profileData: {},
        answers: {},
        prefQueue: [],
        prefIdx: 0,
        missingQueue: [],
        missingIdx: 0,
        reviewItems: [],
        history: [],
        currentSlot: 'a',
        aiStatus: 'idle',
        aiData: null,
        storerDone: false,
    };

    // DOM refs
    const dom = {};

    // ------ Init ------
    function init(profileData, lookingFor) {
        st.profileData = profileData || {};
        localStorage.removeItem('wz_skipped_fields');
        const isNewUser = !profileData || !profileData.name;
        const hasType = !!lookingFor;
        if (!isNewUser && hasType) {
            showMain();
            return;
        }
        dom.wizard = document.getElementById('profile-wizard');
        dom.body = document.getElementById('wz-body');
        dom.screenA = document.getElementById('wz-screen-a');
        dom.screenB = document.getElementById('wz-screen-b');
        dom.fill = document.getElementById('wz-progress-fill');
        dom.pill = document.getElementById('wz-step-pill');
        dom.backBtn = document.getElementById('wz-back-btn');
        dom.nextBtn = document.getElementById('wz-next-btn');
        dom.skipBtn = document.getElementById('wz-skip-btn');

        if (lookingFor) {
            st.programType = resolveSubtype(mapLookingForToType(lookingFor), profileData);
        }

        dom.wizard.style.display = 'flex';

        dom.nextBtn.addEventListener('click', () => handleNext());
        dom.backBtn.addEventListener('click', () => handleBack());
        dom.skipBtn.addEventListener('click', () => handleSkip());

        dom.body.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            const el = document.activeElement;
            if (el && el.tagName === 'TEXTAREA') return;
            if (el && el.id === 'wz-custom-chip-input') return;
            e.preventDefault();
            dom.nextBtn.click();
        });

        goTo('cv', 'forward');
    }

    function showMain() {
        const m = document.getElementById('profile-main');
        if (m) m.style.display = '';
        const wz = document.getElementById('profile-wizard');
        if (wz) wz.style.display = 'none';
        applyPortalSections(st.programType);
        setTimeout(() => refreshHeader(), 0);
    }

    // Resolve fresher/semi subtype from YOE in profileData; null means "ask wizard"
    function resolveSubtype(type, profileData) {
        if (type !== 'fresher_fresher' && type !== 'semi_fresher') return type;
        const yoeRaw = profileData ? (profileData.emp_exp_years != null ? profileData.emp_exp_years : profileData.yoe_years) : null;
        const yoe = parseInt(yoeRaw || '', 10);
        if (isNaN(yoe) || yoeRaw == null) return null; // unknown — ask in wizard
        return type; // respect user's chosen subtype regardless of YOE
    }

    function mapLookingForToType(lf) {
        const map = {
            'CA Industrial Training Default': 'industrial',
            'CA Articleship': 'articleship',
            'CA Freshers': 'fresher_fresher',
            'CA Fresher (Fresher)': 'fresher_fresher',
            'CA Fresher (Experienced)': 'fresher_experienced',
            'Semi Qualified CA': 'semi_fresher',
        };
        return map[lf] || null;
    }

    function typeToLookingFor(type) {
        const map = {
            'industrial': 'CA Industrial Training Default',
            'articleship': 'CA Articleship',
            'fresher_fresher': 'CA Freshers',
            'fresher_experienced': 'CA Fresher (Experienced)',
            'semi_fresher': 'Semi Qualified CA',
            'semi_experienced': 'Semi Qualified CA',
        };
        return map[type] || 'CA Freshers';
    }

    // ------ Progress ------
    function updateProgress() {
        // Fixed early phases: photo=1, cv=2, type=3, subtype=4
        // Then each pref question, then each missing question, then review, preview, publish
        const FIXED_START = 4; // photo, cv, type, subtype
        const FIXED_END = 3;   // review, preview, publish
        const nPrefs = st.prefQueue.length || 0;
        const nMissing = st.missingQueue.length || 0;
        const total = FIXED_START + nPrefs + nMissing + FIXED_END;

        let current;
        if (st.phase === 'cv') current = 1;
        else if (st.phase === 'photo') current = 2;
        else if (st.phase === 'type') current = 3;
        else if (st.phase === 'subtype') current = 4;
        else if (st.phase === 'prefs') current = FIXED_START + st.prefIdx + 1;
        else if (st.phase === 'missing') current = FIXED_START + nPrefs + st.missingIdx + 1;
        else if (st.phase === 'review') current = FIXED_START + nPrefs + nMissing + 1;
        else if (st.phase === 'preview') current = FIXED_START + nPrefs + nMissing + 2;
        else if (st.phase === 'publish') current = total;
        else current = 1;

        const pct = Math.round((current / Math.max(total, 1)) * 100);
        if (dom.fill) dom.fill.style.width = pct + '%';

        let label = 'Step ' + current;
        if (st.phase === 'prefs' && nPrefs) {
            label = `Preferences ${st.prefIdx + 1}/${nPrefs}`;
        } else if (st.phase === 'missing' && nMissing) {
            label = `Details ${st.missingIdx + 1}/${nMissing}`;
        }
        if (dom.pill) dom.pill.textContent = label;
    }

    // ------ Screen transitions ------
    function goTo(phase, direction) {
        st.phase = phase;
        updateProgress();

        const html = buildScreen(phase);
        const currentSlot = st.currentSlot;
        const nextSlot = currentSlot === 'a' ? 'b' : 'a';
        const currentEl = document.getElementById('wz-screen-' + currentSlot);
        const nextEl = document.getElementById('wz-screen-' + nextSlot);

        nextEl.innerHTML = html;
        nextEl.className = 'wz-screen wz-screen-' + nextSlot + ' wz-enter-' + (direction === 'forward' ? 'fwd' : 'back');

        // force reflow
        void nextEl.offsetHeight;

        requestAnimationFrame(() => {
            currentEl.classList.remove('wz-active');
            currentEl.classList.add(direction === 'forward' ? 'wz-exit-fwd' : 'wz-exit-back');

            nextEl.classList.remove('wz-enter-fwd', 'wz-enter-back');
            nextEl.classList.add('wz-active');
            st.currentSlot = nextSlot;

            setTimeout(() => mountScreen(phase), 420);
        });

        // Back button visibility
        dom.backBtn.style.visibility = (st.history.length > 0 || phase !== 'cv') ? 'visible' : 'hidden';
        dom.skipBtn.style.display = 'none';
        dom.nextBtn.style.display = '';
        dom.nextBtn.textContent = (phase === 'publish') ? 'View Full Profile →' : 'Continue →';
    }

    // ------ Screen HTML builders ------
    function buildScreen(phase) {
        switch (phase) {
            case 'photo': return buildPhoto();
            case 'cv': return buildCV();
            case 'type': return buildType();
            case 'subtype': return buildSubtype();
            case 'prefs': return buildQuestion(WZ_QUESTION_CONFIGS[st.prefQueue[st.prefIdx]]);
            case 'missing': return buildMissing(st.missingQueue[st.missingIdx]);
            case 'review': return buildReview();
            case 'preview': return buildPreview();
            case 'publish': return buildPublish();
            default: return '';
        }
    }

    function buildPhoto() {
        const hasPhoto = !!userPhotoBlobUrl;
        const name = (st.profileData && st.profileData.name) || '';
        const initials = name
            ? name.trim().split(/\s+/).slice(0, 2).map(w => w[0].toUpperCase()).join('')
            : '?';
        return `<div class="wz-inner wz-photo-step">
            <div class="wz-q-icon">📸</div>
            <h2 class="wz-q-title">Add a profile photo</h2>
            <p class="wz-q-hint">A professional photo helps recruiters recognise you. You can always change it later.</p>
            <div class="wz-photo-wrap">
                <div class="wz-photo-circle" id="wz-photo-circle">
                    ${hasPhoto
                ? `<img src="${userPhotoBlobUrl}" id="wz-photo-preview" alt="Profile photo">`
                : `<span class="wz-photo-initials">${escHtml(initials)}</span>`}
                </div>
                <label class="wz-photo-upload-btn" for="wz-photo-input">
                    <i class="fas fa-camera"></i> ${hasPhoto ? 'Change Photo' : 'Upload Photo'}
                </label>
                <input type="file" id="wz-photo-input" accept="image/jpeg,image/png,image/webp" style="display:none;">
                <p class="wz-photo-hint">JPEG, PNG or WebP &mdash; max 2 MB</p>
            </div>
            <span class="wz-not-sure-link" id="wz-photo-skip">Skip for now</span>
        </div>`;
    }

    function mountPhoto(el) {
        const input = el.querySelector('#wz-photo-input');
        const skipBtn = el.querySelector('#wz-photo-skip');

        if (input) {
            input.addEventListener('change', async (e) => {
                const file = e.target.files && e.target.files[0];
                if (!file) return;

                if (file.size > 2 * 1024 * 1024) {
                    showToast('Image file size exceeds the 2MB limit. Please upload a smaller file.', 'error');
                    input.value = '';
                    return;
                }
                const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
                if (!allowedTypes.includes(file.type)) {
                    showToast('Unsupported file format. Please upload JPEG, PNG, or WebP.', 'error');
                    input.value = '';
                    return;
                }

                showLoading(true, 'Uploading profile photo...');
                try {
                    const { data: { session } } = await supabaseClient.auth.getSession();
                    if (!session || !session.access_token) {
                        showToast('Session expired. Please log in again.', 'error');
                        showLoading(false);
                        return;
                    }
                    const formData = new FormData();
                    formData.append('image', file);
                    const response = await fetch(`${PHOTO_WORKER_URL}/api/upload-photo`, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${session.access_token}` },
                        body: formData
                    });
                    const result = await response.json();
                    if (response.ok && result.ok) {
                        if (userPhotoBlobUrl) URL.revokeObjectURL(userPhotoBlobUrl);
                        userPhotoBlobUrl = URL.createObjectURL(file);
                        const circle = document.getElementById('wz-photo-circle');
                        if (circle) circle.innerHTML = `<img src="${userPhotoBlobUrl}" id="wz-photo-preview" alt="Profile photo">`;
                        const btn = el.querySelector('.wz-photo-upload-btn');
                        if (btn) btn.innerHTML = '<i class="fas fa-camera"></i> Change Photo';
                        showToast('Photo uploaded!', 'success', 3000);
                    } else {
                        showToast(result.error || 'Failed to upload photo.', 'error');
                    }
                } catch (err) {
                    console.error(err);
                    showToast('Network error while uploading photo.', 'error');
                } finally {
                    showLoading(false);
                    input.value = '';
                }
            });
        }

        if (skipBtn) {
            skipBtn.addEventListener('click', () => handleNext());
        }
    }

    function buildCV() {
        const cachedName = localStorage.getItem('userCVFileName') || '';
        const hasFile = !!cachedName;
        return `<div class="wz-inner">
            <div class="wz-q-icon">🚀</div>
            <h2 class="wz-q-title">Create your MSC Profile in under 2 minutes</h2>
            <p class="wz-q-hint">Upload your resume to auto-fill details. AI will extract your information while you answer a few quick questions.</p>
            ${hasFile ? `
            <div class="wz-cv-file-tag" id="wz-cv-tag">
                <i class="fas fa-file-pdf"></i>
                <span id="wz-cv-fname">${escHtml(cachedName)}</span>
                <button type="button" class="wz-cv-file-remove" id="wz-cv-remove"><i class="fas fa-times"></i></button>
            </div>` : `
            <div class="wz-cv-upload-zone" id="wz-cv-zone">
                <input type="file" id="wz-cv-input" accept=".pdf">
                <div class="wz-cv-icon"><i class="fas fa-cloud-upload-alt"></i></div>
                <p class="wz-cv-label">Click to upload resume</p>
                <p class="wz-cv-sub">PDF only — Max 5 MB</p>
            </div>
            <p class="wz-cv-sub" style="margin-top:10px;">A resume is required: recruiters see it when you apply. Keep your PDF ready, or come back to this page when you have it.</p>`}
            <div class="wz-consent-card">
                <label class="wz-consent-label" for="wz-consent-chk">
                    <input type="checkbox" id="wz-consent-chk">
                    <span>I consent to My Student Club sharing my CV and complete profile details with potential companies and recruiters for job-matching purposes.</span>
                </label>
                <div class="wz-consent-footer">
                    <a href="/privacy-policy.html" target="_blank" rel="noopener noreferrer" class="wz-consent-link"><i class="fas fa-external-link-alt"></i> Privacy Policy</a>
                    <span class="wz-consent-status" id="wz-consent-status"></span>
                </div>
            </div>
        </div>`;
    }

    function buildType() {
        return `<div class="wz-inner">
            <div class="wz-q-icon">🎓</div>
            <h2 class="wz-q-title">Choose Your Career Path</h2>
            <div class="wz-type-grid" id="wz-type-grid">
                <div class="wz-type-card" data-type="industrial">
                    <div class="wz-type-icon">🏭</div>
                    <div class="wz-type-label">CA Industrial Training</div>
                </div>
                <div class="wz-type-card" data-type="articleship">
                    <div class="wz-type-icon">📜</div>
                    <div class="wz-type-label">Articleship</div>
                </div>
                <div class="wz-type-card" data-type="fresher">
                    <div class="wz-type-icon">🎓</div>
                    <div class="wz-type-label">CA Jobs</div>
                </div>
                <div class="wz-type-card" data-type="semi">
                    <div class="wz-type-icon">📊</div>
                    <div class="wz-type-label">Semi Qualified CA Opportunities</div>
                </div>
            </div>
        </div>`;
    }

    function buildSubtype() {
        if (st._pendingType === 'semi') {
            return `<div class="wz-inner">
                <div class="wz-q-icon">📊</div>
                <h2 class="wz-q-title">What is your work experience level?</h2>
                <p class="wz-q-hint">This helps us match you with the right opportunities.</p>
                <div class="wz-radio-grid" id="wz-subtype-grid">
                    <div class="wz-radio-card" data-sub="semi_fresher">
                        <div class="wz-radio-dot"></div>
                        <div>
                            <div class="wz-radio-label">Fresher</div>
                            <div class="wz-radio-sub">No prior work experience</div>
                        </div>
                    </div>
                    <div class="wz-radio-card" data-sub="semi_experienced">
                        <div class="wz-radio-dot"></div>
                        <div>
                            <div class="wz-radio-label">Experienced</div>
                            <div class="wz-radio-sub">Have prior work experience</div>
                        </div>
                    </div>
                </div>
            </div>`;
        }
        return `<div class="wz-inner">
            <div class="wz-q-icon">💼</div>
            <h2 class="wz-q-title">Are you a fresher or experienced?</h2>
            <p class="wz-q-hint">As a qualified CA, let us know your experience level.</p>
            <div class="wz-radio-grid" id="wz-subtype-grid">
                <div class="wz-radio-card" data-sub="fresher_fresher">
                    <div class="wz-radio-dot"></div>
                    <div>
                        <div class="wz-radio-label">Fresher</div>
                        <div class="wz-radio-sub">No post-qualification work experience</div>
                    </div>
                </div>
                <div class="wz-radio-card" data-sub="fresher_experienced">
                    <div class="wz-radio-dot"></div>
                    <div>
                        <div class="wz-radio-label">Experienced</div>
                        <div class="wz-radio-sub">Have post-qualification work experience</div>
                    </div>
                </div>
            </div>
        </div>`;
    }

    function buildQuestion(cfg) {
        if (!cfg) return '<div class="wz-inner"><p>Loading...</p></div>';
        let inputHtml = '';
        const saved = st.answers[cfg.id];
        const aiPrefill = (!saved && cfg.aiKey && st.aiData) ? String(st.aiData[cfg.aiKey] || '').trim() : '';
        if (cfg.type === 'radio') {
            inputHtml = `<div class="wz-radio-grid" id="wz-q-radio">` +
                cfg.options.map(opt => {
                    const val = typeof opt === 'object' ? opt.value : opt;
                    const lbl = typeof opt === 'object' ? opt.label : opt;
                    const sel = saved === val ? ' wz-selected' : '';
                    return `<div class="wz-radio-card${sel}" data-val="${escHtml(val)}">
                        <div class="wz-radio-dot"></div>
                        <div><div class="wz-radio-label">${escHtml(lbl)}</div></div>
                    </div>`;
                }).join('') + `</div>`;
        } else if (cfg.type === 'chips_grouped') {
            const savedArr = Array.isArray(saved) ? saved : [];
            inputHtml = `<div class="wz-chip-grid" id="wz-q-chips">` +
                cfg.options.map(group => {
                    const chips = group.items.map(o => {
                        const sel = savedArr.includes(o) ? ' wz-selected' : '';
                        return `<span class="wz-chip${sel}" data-val="${escHtml(o)}">${escHtml(o)}</span>`;
                    }).join('');
                    return `<span class="wz-chip-group-label">${escHtml(group.group)}</span>${chips}`;
                }).join('') + `</div>`;
        } else if (cfg.type === 'chips' || cfg.type === 'chips_custom') {
            const savedArr = Array.isArray(saved) ? saved : [];
            inputHtml = `<div class="wz-chip-grid" id="wz-q-chips">` +
                cfg.options.map(o => {
                    const sel = savedArr.includes(o) ? ' wz-selected' : '';
                    return `<span class="wz-chip${sel}" data-val="${escHtml(o)}">${escHtml(o)}</span>`;
                }).join('') + `</div>`;
            if (cfg.type === 'chips_custom') {
                inputHtml += `<div class="wz-input-wrap" style="margin-top:12px;">
                    <input class="wz-input" id="wz-custom-chip-input" placeholder="Type a city and press Enter…">
                </div>`;
            }
        } else if (cfg.type === 'date') {
            inputHtml = `<div class="wz-input-wrap"><input class="wz-input" type="date" id="wz-q-date" value="${escHtml(saved || '')}"></div>`;
        } else if (cfg.type === 'salary') {
            inputHtml = `<div class="wz-input-wrap">
                <input class="wz-input" type="text" id="wz-q-salary" placeholder="${escHtml(cfg.placeholder || 'e.g., 50,000')}" value="${escHtml(saved || aiPrefill || '')}">
                <span class="wz-not-sure-link" id="wz-not-sure">Not sure / Skip</span>
            </div>`;
        }
        const skipBtn = (cfg.optional && cfg.type !== 'salary') ? `<span class="wz-not-sure-link" style="display:inline-block;margin-top:14px;" id="wz-q-skip">Skip this question</span>` : '';
        const aiTag = cfg.aiKey && st.aiStatus === 'loading'
            ? `<div class="wz-ai-banner"><div class="wz-ai-dot"></div>Resume is being auto-filled in the background…</div>`
            : (aiPrefill ? `<div class="wz-ai-banner" style="background:rgba(99,102,241,0.08);border-color:rgba(99,102,241,0.25);"><span style="font-size:0.85em;">✨ Auto-filled from your CV — edit if needed</span></div>` : '');
        return `<div class="wz-inner">
            ${aiTag}
            <div class="wz-q-icon">${cfg.icon}</div>
            <h2 class="wz-q-title">${escHtml(cfg.question)}</h2>
            ${cfg.hint ? `<p class="wz-q-hint">${escHtml(cfg.hint)}</p>` : '<p></p>'}
            ${inputHtml}
            ${skipBtn}
        </div>`;
    }

    function buildMissing(field) {
        if (!field) return '<div class="wz-inner"><p>Almost done...</p></div>';
        // Priority: wizard answer → DB/form value → AI prefill (user reviews before confirming)
        const userAnswered = st.answers['missing_' + field.id] || getFormValue(field.inputName);
        const aiPrefill = userAnswered ? '' : String(getAiVal(field) || '');
        const saved = userAnswered || aiPrefill;
        let inputHtml = '';
        if (field.type === 'textarea') {
            inputHtml = `<textarea class="wz-textarea" id="wz-missing-input" rows="4" placeholder="Write a brief professional summary...">${escHtml(saved)}</textarea>`;
        } else if (field.type === 'radio' && field.options) {
            inputHtml = `<div class="wz-radio-grid" id="wz-missing-radio">` +
                field.options.map(o => {
                    const sel = saved === o ? ' wz-selected' : '';
                    return `<div class="wz-radio-card${sel}" data-val="${escHtml(o)}"><div class="wz-radio-dot"></div><div class="wz-radio-label">${escHtml(o)}</div></div>`;
                }).join('') + `</div>`;
        } else if (field.type === 'chips' && field.options) {
            const savedArr = saved ? saved.split(',').map(s => s.trim()).filter(Boolean) : [];
            inputHtml = `<div class="wz-chip-grid" id="wz-missing-chips">` +
                field.options.map(o => {
                    const sel = savedArr.includes(o) ? ' wz-selected' : '';
                    return `<span class="wz-chip${sel}" data-val="${escHtml(o)}">${escHtml(o)}</span>`;
                }).join('') + `</div>`;
        } else {
            const ph = field.placeholder || (field.type === 'url' ? 'https://linkedin.com/in/yourprofile' : '');
            inputHtml = `<input class="wz-input" type="${field.type}" id="wz-missing-input" placeholder="${escHtml(ph)}" value="${escHtml(saved)}">`;
        }
        const aiTag = st.aiStatus === 'loading'
            ? `<div class="wz-ai-banner"><div class="wz-ai-dot"></div>Resume is being auto-filled in the background…</div>`
            : (aiPrefill ? `<div class="wz-ai-banner" style="background:rgba(99,102,241,0.08);border-color:rgba(99,102,241,0.25);"><span style="font-size:0.85em;">✨ Auto-filled from your CV — edit if needed</span></div>` : '');
        const skipHtml = field.optional ? `<span class="wz-not-sure-link" style="display:inline-block;margin-top:14px;" id="wz-q-skip">Skip</span>` : '';
        return `<div class="wz-inner">
            ${aiTag}
            <div class="wz-q-icon">${field.icon}</div>
            <h2 class="wz-q-title">${escHtml(field.label)}</h2>
            ${field.hint ? `<p class="wz-q-hint">${escHtml(field.hint)}</p>` : ''}
            <div class="wz-input-wrap" style="margin-top:0.5rem;">${inputHtml}</div>
            ${skipHtml}
        </div>`;
    }

    function buildReview() {
        const groups = buildReviewGroups();
        return `<div class="wz-inner" style="max-width:620px;">
             <div class="wz-q-icon">✅</div>
             <h2 class="wz-q-title">Review auto-filled details</h2>
             <p class="wz-q-hint">Your resume was processed. Verify and edit anything that looks wrong.</p>
             ${groups.map(g => `
             <div style="margin-bottom:1.25rem;">
                 <div style="font-size:0.78rem;font-weight:700;color:#999;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:8px;">${escHtml(g.label)}</div>
                 <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                     ${g.fields.map(f => `
                     <div class="${f.wide ? 'wz-review-field wz-review-field-wide' : 'wz-review-field'}" style="${f.wide ? 'grid-column:1/-1;' : ''}">
                         <label class="wz-review-field-label">${escHtml(f.label)}</label>
                         ${f.textarea
                ? `<textarea class="wz-input wz-textarea" name="rv_${escHtml(f.key)}" rows="3">${escHtml(f.value || '')}</textarea>`
                : `<input class="wz-input" name="rv_${escHtml(f.key)}" type="text" value="${escHtml(f.value || '')}">`
            }
                     </div>`).join('')}
                 </div>
             </div>`).join('')}
         </div>`;
    }

    function buildPreview() {
        const nameVal = getFormValue('name') || st.answers['missing_name'] || 'Your Name';
        const emailVal = currentUser?.email || '';
        const phone = getFormValue('contact_number') || st.answers['missing_contact_number'] || '—';
        const city = getFormValue('current_city') || st.answers['missing_current_city'] || '—';
        const summary = getFormValue('profile_summary') || st.answers['missing_profile_summary'] || '';
        const prefLoc = formatArrayAnswer(st.answers['preferred_locations']) || '—';
        const domain = formatArrayAnswer(st.answers['preferred_domains']) || '—';
        const industry = formatArrayAnswer(st.answers['preferred_industries']) || '—';
        return `<div class="wz-inner" style="max-width:640px;">
            <h2 class="wz-q-title">Review Your Profile</h2>
            <p class="wz-q-hint">Here's a summary of what we've collected. You can edit everything after publishing.</p>
            <div style="background:#F5F6FA;border-radius:12px;padding:1.25rem;margin-bottom:1rem;">
                <div style="font-size:1.2rem;font-weight:700;margin-bottom:4px;">${escHtml(nameVal)}</div>
                <div style="font-size:0.85rem;color:#555;margin-bottom:10px;">${escHtml(emailVal)} · ${escHtml(phone)} · ${escHtml(city)}</div>
                ${summary ? `<div style="font-size:0.9rem;color:#333;line-height:1.55;border-top:1px solid #E8E8E8;padding-top:10px;">${escHtml(summary)}</div>` : ''}
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                ${previewItem('Preferred Locations', prefLoc)}
                ${previewItem('Domains', domain)}
                ${previewItem('Industries', industry)}
                ${previewItem('Relocation', st.answers['relocation'] || '—')}
                ${previewItem('Expected Salary / Stipend', st.answers['expected_ctc'] || st.answers['expected_stipend'] || getFormValue('expected_salary') || '—')}
                ${previewItem('Joining Date', st.answers['joining_date'] || getFormValue('earliest_joining_date') || '—')}
            </div>
        </div>`;
    }

    function previewItem(label, value) {
        return `<div style="background:#fff;border:1px solid #E8E8E8;border-radius:8px;padding:10px 12px;">
            <div style="font-size:0.75rem;color:#999;margin-bottom:2px;">${escHtml(label)}</div>
            <div style="font-size:0.88rem;font-weight:500;color:#1A1A1A;">${escHtml(String(value))}</div>
        </div>`;
    }

    function buildPublish() {
        const name = getFormValue('name') || st.answers['missing_name'] || 'Your';
        const pct = calcCompleteness();
        const missing = buildCompletenessTips(pct);
        dom.nextBtn.style.display = 'none';
        dom.backBtn.style.visibility = 'hidden';
        return `<div class="wz-inner wz-publish-screen">
            <div class="wz-publish-icon">🎉</div>
            <h2 class="wz-publish-title">Profile Created!</h2>
            <p class="wz-publish-sub">Your profile is now visible to recruiters, ${escHtml(name.split(' ')[0])}.</p>
            <div style="max-width:360px;margin:0 auto 1rem;">
                <div style="display:flex;justify-content:space-between;font-size:0.85rem;font-weight:600;color:#1A1A1A;margin-bottom:4px;"><span>Profile Completeness</span><span>${pct}%</span></div>
                <div class="wz-completeness-bar-wrap"><div class="wz-completeness-bar" id="wz-comp-bar" style="width:0%"></div></div>
            </div>
            ${missing}
            <div class="wz-publish-actions">
                <button type="button" class="wz-btn-secondary" id="wz-complete-later">Complete Later</button>
                <button type="button" class="wz-btn-primary" id="wz-improve-profile">View Full Profile →</button>
            </div>
        </div>`;
    }

    function buildCompletenessTips(pct) {
        if (pct >= 90) return '';
        const tips = [];
        if (!getFormValue('profile_summary') && !st.answers['missing_profile_summary']) tips.push('+8% Add Profile Summary');
        if (!getFormValue('linkedin_url') && !st.answers['missing_linkedin_url']) tips.push('+5% Add LinkedIn Profile');
        if (!getFormValue('key_skills') && !getFormValue('emp_skills_hidden')) tips.push('+8% Add Key Skills');
        if (!getFormValue('articleship_client_industries')) tips.push('+6% Add Client Industry Exposure');
        if (!getFormValue('preferred_domains') && !st.answers['preferred_domains']) tips.push('+6% Add Preferred Domains');
        if (!tips.length) return '';
        return `<div style="background:#FFF7ED;border:1px solid #FED7AA;border-radius:8px;padding:12px 14px;max-width:360px;margin:0 auto 1rem;text-align:left;">
            <div style="font-size:0.82rem;color:#F97316;font-weight:600;margin-bottom:6px;">Complete to improve visibility:</div>
            ${tips.slice(0, 3).map(t => `<div style="font-size:0.82rem;color:#555;padding:2px 0;">${escHtml(t)}</div>`).join('')}
        </div>`;
    }

    // ------ Mount (bind events after render) ------
    function mountScreen(phase) {
        const activeEl = document.getElementById('wz-screen-' + st.currentSlot);
        switch (phase) {
            case 'photo': mountPhoto(activeEl); break;
            case 'cv': mountCV(activeEl); break;
            case 'type': mountType(activeEl); break;
            case 'subtype': mountSubtype(activeEl); break;
            case 'prefs': mountQuestion(activeEl); break;
            case 'missing': mountMissing(activeEl); break;
            case 'review': mountReview(); break;
            case 'preview': break;
            case 'publish': mountPublish(); break;
        }
    }

    function mountCV(el) {
        const zone = el.querySelector('#wz-cv-zone');
        const inp = el.querySelector('#wz-cv-input');
        const removeBtn = el.querySelector('#wz-cv-remove');
        const skipUpload = el.querySelector('#wz-cv-skip-upload');

        if (inp) {
            inp.addEventListener('change', e => {
                const f = e.target.files[0];
                if (f) handleWzFileSelect(f);
            });
        }
        if (zone) {
            ['dragenter', 'dragover'].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.add('hover'); }));
            ['dragleave', 'drop'].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.remove('hover'); }));
            zone.addEventListener('drop', e => {
                const f = e.dataTransfer.files[0];
                if (f) handleWzFileSelect(f);
            });
        }
        if (removeBtn) {
            removeBtn.addEventListener('click', () => {
                localStorage.removeItem('userCVFileName');
                localStorage.removeItem('userCVText');
                localStorage.removeItem('userCVImages');
                localStorage.removeItem('userCVPdf');
                // Forget the copies in memory too, so a removed CV is never uploaded later (storeCvNow ignores
                // one still on its way).
                window._wzCVImages = null;
                window._wzCVPdf = null;
                cvInMemory = null;
                clearCloudSyncFlag();
                goTo('cv', 'forward');
            });
        }
        if (skipUpload) {
            skipUpload.addEventListener('click', () => {
                const consentGiven = document.getElementById('wz-consent-chk')?.checked;
                saveConsentFromWizard();
                if (consentGiven) {
                    saveConsentRecord(true).catch(() => { });
                    updatePrivacyCard(true);
                }
                st.history.push({ phase: 'cv' });
                goTo('photo', 'forward');
            });
        }
    }

    function mountType(el) {
        el.querySelectorAll('.wz-type-card').forEach(card => {
            card.addEventListener('click', () => {
                el.querySelectorAll('.wz-type-card').forEach(c => c.classList.remove('wz-selected'));
                card.classList.add('wz-selected');
                st._pendingType = card.getAttribute('data-type');
            });
        });
    }

    function mountSubtype(el) {
        el.querySelectorAll('.wz-radio-card').forEach(card => {
            card.addEventListener('click', () => {
                el.querySelectorAll('.wz-radio-card').forEach(c => c.classList.remove('wz-selected'));
                card.classList.add('wz-selected');
                st._pendingSubtype = card.getAttribute('data-sub');
            });
        });
    }

    function mountQuestion(el) {
        const cfg = WZ_QUESTION_CONFIGS[st.prefQueue[st.prefIdx]];
        if (!cfg) return;

        if (cfg.type === 'radio') {
            el.querySelectorAll('.wz-radio-card').forEach(card => {
                card.addEventListener('click', () => {
                    el.querySelectorAll('.wz-radio-card').forEach(c => c.classList.remove('wz-selected'));
                    card.classList.add('wz-selected');
                });
            });
        } else if (cfg.type === 'chips' || cfg.type === 'chips_custom' || cfg.type === 'chips_grouped') {
            el.querySelectorAll('.wz-chip').forEach(chip => {
                chip.addEventListener('click', () => chip.classList.toggle('wz-selected'));
            });
            if (cfg.type === 'chips_custom') {
                const customInp = el.querySelector('#wz-custom-chip-input');
                if (customInp) {
                    customInp.addEventListener('keydown', e => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            const val = customInp.value.trim();
                            if (!val) return;
                            const grid = el.querySelector('#wz-q-chips');
                            if (grid) {
                                const chip = document.createElement('span');
                                chip.className = 'wz-chip wz-selected';
                                chip.dataset.val = val;
                                chip.textContent = val;
                                chip.addEventListener('click', () => chip.classList.toggle('wz-selected'));
                                grid.appendChild(chip);
                            }
                            customInp.value = '';
                        }
                    });
                }
            }
        }

        const skipLink = el.querySelector('#wz-q-skip');
        if (skipLink) skipLink.addEventListener('click', () => advancePref(null));

        const notSure = el.querySelector('#wz-not-sure');
        if (notSure) notSure.addEventListener('click', () => advancePref(null));
    }

    function mountMissing(el) {
        el.querySelectorAll('#wz-missing-radio .wz-radio-card').forEach(card => {
            card.addEventListener('click', () => {
                el.querySelectorAll('#wz-missing-radio .wz-radio-card').forEach(c => c.classList.remove('wz-selected'));
                card.classList.add('wz-selected');
            });
        });
        el.querySelectorAll('#wz-missing-chips .wz-chip').forEach(chip => {
            chip.addEventListener('click', () => chip.classList.toggle('wz-selected'));
        });
        const skipLink = el.querySelector('#wz-q-skip');
        if (skipLink) skipLink.addEventListener('click', () => advanceMissing(null));
    }

    function mountPublish() {
        setTimeout(() => {
            const bar = document.getElementById('wz-comp-bar');
            if (bar) bar.style.width = calcCompleteness() + '%';
        }, 100);

        const later = document.getElementById('wz-complete-later');
        const improve = document.getElementById('wz-improve-profile');
        const finish = () => { finishWizard(); };
        if (later) later.addEventListener('click', finish);
        if (improve) improve.addEventListener('click', finish);
    }

    // ------ Navigation logic ------
    function handleNext() {
        const phase = st.phase;
        if (phase === 'cv') {
            // Consent is optional: without it the CV is saved but not shared with recruiters (the student can tick
            // "CV sharing consent" on the profile page later). It was asked right after the upload.
            const consentGiven = document.getElementById('wz-consent-chk')?.checked;
            saveConsentFromWizard();
            if (consentGiven) {
                saveConsentRecord(true).catch(console.error); // fire independently — don't wait on storer
                updatePrivacyCard(true); // refresh UI immediately — loadConsentStatus ran before wizard
            }
            fireStorerAndProfill();
            st.history.push({ phase: 'cv' });
            goTo('photo', 'forward');
        } else if (phase === 'photo') {
            proceedAfterCV();
        } else if (phase === 'type') {
            if (!st._pendingType) { showToast('Please select what you are looking for.', 'warning'); return; }
            const t = st._pendingType;
            if (t === 'fresher') {
                st.history.push({ phase: 'type' });
                goTo('subtype', 'forward');
            } else if (t === 'semi') {
                st.history.push({ phase: 'type' });
                goTo('subtype', 'forward');
            } else {
                st.programType = t;
                buildPrefQueue();
                st.history.push({ phase: 'type' });
                goTo('prefs', 'forward');
            }
        } else if (phase === 'subtype') {
            if (!st._pendingSubtype) { showToast('Please select your experience level.', 'warning'); return; }
            st.programType = st._pendingSubtype;
            buildPrefQueue();
            st.history.push({ phase: 'subtype' });
            goTo('prefs', 'forward');
        } else if (phase === 'prefs') {
            collectPrefAnswer();
            // Continue must not skip gender: Easy Apply needs it.
            if (st.prefQueue[st.prefIdx] === 'gender' && !st.answers.gender) { showToast('Please select your gender.', 'warning'); return; }
            advancePref('collected');
        } else if (phase === 'missing') {
            const field = st.missingQueue[st.missingIdx];
            collectMissingAnswer();
            if (field && !field.optional && !(st.answers['missing_' + field.id] || '').trim()) {
                showToast(`${field.label} is required.`, 'warning');
                return;
            }
            advanceMissing('collected');
        } else if (phase === 'review') {
            collectReviewAnswers();
            if (!(getFormValue('name') || '').trim()) {
                showToast('Full Name is required.', 'warning');
                return;
            }
            saveProgress(); // save reviewed/confirmed AI data to Supabase
            st.history.push({ phase: 'review' });
            goTo('preview', 'forward');
        } else if (phase === 'preview') {
            st.history.push({ phase: 'preview' });
            goTo('publish', 'forward');
        } else if (phase === 'publish') {
            finishWizard();
        }
    }

    function handleBack() {
        const prev = st.history.pop();
        if (!prev) return;
        if (prev.phase === 'prefs') {
            st.prefIdx = typeof prev.idx === 'number' ? prev.idx : Math.max(0, st.prefIdx - 1);
        } else if (prev.phase === 'missing') {
            st.missingIdx = typeof prev.idx === 'number' ? prev.idx : Math.max(0, st.missingIdx - 1);
        }
        goTo(prev.phase, 'back');
    }

    function handleSkip() { handleNext(); }

    function proceedAfterCV() {
        if (!st.programType) {
            st.history.push({ phase: 'photo' });
            goTo('type', 'forward');
            return;
        }
        // For fresher/semi from DB, subtype may still be unresolved if YOE was absent
        if (st.programType === 'fresher_fresher' || st.programType === 'semi_fresher') {
            const yoeRaw = getFormValue('emp_exp_years') || (st.profileData ? st.profileData.emp_exp_years : null);
            const yoe = parseInt(yoeRaw || '', 10);
            if (isNaN(yoe) || yoeRaw == null) {
                // YOE unknown — show subtype screen so user can choose
                st._pendingType = st.programType === 'fresher_fresher' ? 'fresher' : 'semi';
                st.history.push({ phase: 'photo' });
                goTo('subtype', 'forward');
                return;
            }
        }
        buildPrefQueue();
        st.history.push({ phase: 'photo' });
        goTo('prefs', 'forward');
    }

    // ------ Preferences phase ------
    function buildPrefQueue() {
        st.prefQueue = WZ_ROLE_QUESTIONS[st.programType] || WZ_ROLE_QUESTIONS['fresher_fresher'];
        st.prefIdx = 0;
    }

    function collectPrefAnswer() {
        const cfg = WZ_QUESTION_CONFIGS[st.prefQueue[st.prefIdx]];
        if (!cfg) return;
        const el = document.getElementById('wz-screen-' + st.currentSlot);
        let val = null;
        if (cfg.type === 'radio') {
            const sel = el.querySelector('.wz-radio-card.wz-selected');
            val = sel ? sel.getAttribute('data-val') : null;
        } else if (cfg.type === 'chips' || cfg.type === 'chips_custom' || cfg.type === 'chips_grouped') {
            val = Array.from(el.querySelectorAll('.wz-chip.wz-selected')).map(c => c.getAttribute('data-val'));
            if (!val.length) val = null;
        } else if (cfg.type === 'date') {
            val = el.querySelector('#wz-q-date')?.value || null;
        } else if (cfg.type === 'salary') {
            val = el.querySelector('#wz-q-salary')?.value?.trim() || null;
        }
        if (val !== null) st.answers[cfg.id] = val;
    }

    function advancePref(_collected) {
        if (_collected === null) {
            const cfg = WZ_QUESTION_CONFIGS[st.prefQueue[st.prefIdx]];
            if (cfg) delete st.answers[cfg.id]; // purge any previously saved answer for this question
        }
        saveProgress(); // save after every single preference question
        st.history.push({ phase: 'prefs', idx: st.prefIdx });
        st.prefIdx++;
        if (st.prefIdx >= st.prefQueue.length) {
            buildMissingQueue();
            if (st.missingQueue.length) {
                goTo('missing', 'forward');
            } else {
                buildReviewItems();
                if (st.reviewItems.length) goTo('review', 'forward');
                else goTo('preview', 'forward');
            }
        } else {
            goTo('prefs', 'forward');
        }
    }

    // AI field name aliases: form field id → AI response key when they differ
    const AI_KEY_ALIASES = { current_city: 'current_location' };

    function getAiVal(f) {
        if (!st.aiData) return '';
        const alias = AI_KEY_ALIASES[f.id];
        return st.aiData[alias] || st.aiData[f.inputName] || st.aiData[f.id] || '';
    }

    // ------ Missing fields phase ------
    function buildMissingQueue() {
        const fields = getWzMissingFields(st.programType);
        const skipped = JSON.parse(localStorage.getItem('wz_skipped_fields') || '[]');
        st.missingQueue = fields.filter(f => {
            if (skipped.includes(f.id)) return false;           // user previously skipped — never re-ask
            if (st.answers['missing_' + f.id]) return false;   // user already answered in wizard

            const formVal = getFormValue(f.inputName);
            if (formVal) {
                // If the field has a value, we only skip it if it came from the DB/profile (pre-existing).
                // If it was populated by AI in this session (indicated by st.aiData containing the key),
                // we want the user to review/override it in the step-by-step wizard.
                const alias = AI_KEY_ALIASES[f.id] || f.inputName || f.id;
                const wasFilledByAi = st.aiData && st.aiData[alias] !== undefined && st.aiData[alias] !== null && st.aiData[alias] !== '';
                if (wasFilledByAi) return true;
                return false; // Already has a DB/profile value and wasn't filled by AI in this session -> skip
            }
            return true;
        });
        st.missingIdx = 0;
    }

    function collectMissingAnswer() {
        const field = st.missingQueue[st.missingIdx];
        if (!field) return;
        const el = document.getElementById('wz-screen-' + st.currentSlot);
        let val = '';
        if (field.type === 'radio' && field.options) {
            const sel = el.querySelector('#wz-missing-radio .wz-radio-card.wz-selected');
            val = sel ? sel.getAttribute('data-val') : '';
        } else if (field.type === 'chips' && field.options) {
            const selected = Array.from(el.querySelectorAll('#wz-missing-chips .wz-chip.wz-selected')).map(c => c.getAttribute('data-val'));
            val = selected.join(', ');
        } else {
            const inp = el.querySelector('#wz-missing-input');
            val = inp ? inp.value.trim() : '';
        }
        st.answers['missing_' + field.id] = val;
        const mainInput = document.getElementById(field.inputName) || profileForm.elements[field.inputName];
        if (mainInput) mainInput.value = val;
    }

    function advanceMissing(_collected) {
        if (_collected === null) {
            const field = st.missingQueue[st.missingIdx];
            if (field) {
                const skipped = JSON.parse(localStorage.getItem('wz_skipped_fields') || '[]');
                if (!skipped.includes(field.id)) skipped.push(field.id);
                localStorage.setItem('wz_skipped_fields', JSON.stringify(skipped));
            }
        }
        saveProgress(); // save after every single missing-field question
        st.history.push({ phase: 'missing', idx: st.missingIdx });
        st.missingIdx++;
        if (st.missingIdx >= st.missingQueue.length) {
            buildReviewItems();
            if (st.reviewItems.length) goTo('review', 'forward');
            else goTo('preview', 'forward');
        } else {
            goTo('missing', 'forward');
        }
    }

    // ------ Review items ------
    function buildReviewItems() {
        // Show review step whenever a resume was uploaded (AI may have filled fields)
        // or when any AI data is available. buildReviewGroups() handles the actual content.
        const hasFile = !!localStorage.getItem('userCVFileName');
        const hasAI = !!st.aiData;
        st.reviewItems = (hasFile || hasAI) ? [{ label: '_show', value: '_show' }] : [];
    }

    function buildReviewGroups() {
        const type = st.programType || 'fresher_fresher';
        // fv: form value first, then AI data fallback
        const fv = k => { const v = getFormValue(k); return v || st.answers[k] || st.answers['missing_' + k] || (st.aiData ? (st.aiData[k] || '') : ''); };
        const fv2 = (k1, k2) => { const a = fv(k1); const b = fv(k2); return a ? (b ? a + ' ' + b : a) : b; };

        const personalGroup = {
            label: 'Personal Details',
            fields: [
                { key: 'name', label: 'Full Name', value: fv('name') },
                { key: 'contact_number', label: 'Contact Number', value: fv('contact_number') },
                { key: 'current_city', label: 'Current City', value: fv('current_city') },
                { key: 'current_location', label: 'Current Location', value: fv('current_location') },
                { key: 'gender', label: 'Gender', value: fv('gender') },
                { key: 'date_of_birth', label: 'Date of Birth', value: fv('date_of_birth') },
                { key: 'linkedin_url', label: 'LinkedIn URL', value: fv('linkedin_url'), wide: true },
                { key: 'profile_summary', label: 'Profile Summary', value: fv('profile_summary'), wide: true, textarea: true },
            ]
        };

        const educationGroup = {
            label: 'Education',
            fields: [
                { key: 'grad_degree', label: 'Graduation Degree', value: fv('grad_degree') },
                { key: 'grad_university', label: 'University', value: fv('grad_university') },
                { key: 'grad_year', label: 'Graduation Year', value: fv('grad_year') },
                { key: 'grad_percentage', label: 'Graduation %/CGPA', value: fv('grad_percentage') },
                { key: 'class12_school', label: 'Class XII School', value: fv('class12_school') },
                { key: 'class12_score_type', label: 'Class XII Score Type', value: fv('class12_score_type') },
                { key: 'class12_percentage', label: 'Class XII Score', value: fv('class12_percentage') },
                { key: 'class12_cgpa_scale', label: 'Class XII CGPA Scale', value: fv('class12_cgpa_scale') },
                { key: 'class10_school', label: 'Class X School', value: fv('class10_school') },
                { key: 'class10_score_type', label: 'Class X Score Type', value: fv('class10_score_type') },
                { key: 'class10_percentage', label: 'Class X Score', value: fv('class10_percentage') },
                { key: 'class10_cgpa_scale', label: 'Class X CGPA Scale', value: fv('class10_cgpa_scale') },
            ]
        };

        const achievementsGroup = {
            label: 'Achievements',
            fields: [
                { key: 'achievement_air', label: 'AIR / Academic Rank', value: fv('achievement_air') },
                { key: 'achievement_scholarships', label: 'Scholarships', value: fv('achievement_scholarships') },
                { key: 'achievement_awards', label: 'Awards & Recognition', value: fv('achievement_awards') },
                { key: 'achievement_leadership', label: 'Leadership', value: fv('achievement_leadership') },
                { key: 'achievement_positions', label: 'Positions of Responsibility', value: fv('achievement_positions'), wide: true },
                { key: 'achievement_key', label: 'Key Achievements', value: fv('achievement_key'), wide: true },
                { key: 'achievement_extracurricular', label: 'Extracurricular', value: fv('achievement_extracurricular'), wide: true },
            ]
        };

        if (type === 'industrial' || type === 'articleship') {
            const caJourneyGroup = {
                label: 'CA Journey',
                fields: [
                    { key: 'ca_inter_course', label: 'CA Inter', value: fv('ca_inter_course') },
                    { key: 'ca_inter_clear_month', label: 'CA Inter Cleared', value: fv2('ca_inter_clear_month', 'ca_inter_clear_year') },
                    { key: 'ca_inter_air', label: 'CA Inter AIR', value: fv('ca_inter_air') },
                    { key: 'ca_found_course', label: 'CA Foundation', value: fv('ca_found_course') },
                    { key: 'ca_found_clear_month', label: 'Foundation Cleared', value: fv2('ca_found_clear_month', 'ca_found_clear_year') },
                    { key: 'ca_final_app_month', label: 'CA Final Appearing', value: fv2('ca_final_app_month', 'ca_final_app_year') },
                ]
            };
            const articleshipGroup = {
                label: 'Articleship',
                fields: [
                    { key: 'articleship_firm_type', label: 'Firm Type', value: fv('articleship_firm_type') },
                    { key: 'articleship_firm_name', label: 'Firm Name', value: fv('articleship_firm_name') },
                    { key: 'articleship_start_month', label: 'Start Month', value: fv('articleship_start_month') },
                    { key: 'articleship_start_year', label: 'Start Year', value: fv('articleship_start_year') },
                    { key: 'articleship_domain', label: 'Domain', value: fv('articleship_domain') },
                    { key: 'articleship_responsibilities', label: 'Key Responsibilities', value: fv('articleship_responsibilities'), wide: true, textarea: true },
                ]
            };
            const certGroup = {
                label: 'Certification',
                fields: [
                    { key: 'cert_name', label: 'Certification Name', value: fv('cert_name'), wide: true },
                    { key: 'cert_issuer', label: 'Issuing Organization', value: fv('cert_issuer') },
                    { key: 'cert_month', label: 'Month', value: fv('cert_month') },
                    { key: 'cert_year', label: 'Year', value: fv('cert_year') },
                ]
            };
            if (type === 'articleship') {
                return [personalGroup, caJourneyGroup, educationGroup, articleshipGroup, certGroup, achievementsGroup];
            }
            return [
                personalGroup,
                caJourneyGroup,
                educationGroup,
                articleshipGroup,
                {
                    label: 'Other Work Experience',
                    fields: [
                        { key: 'industrial_training_company', label: 'Company / Organisation', value: fv('industrial_training_company') },
                        { key: 'it_start_month', label: 'Start Month', value: fv('it_start_month') },
                        { key: 'it_start_year', label: 'Start Year', value: fv('it_start_year') },
                        { key: 'it_end_month', label: 'End Month', value: fv('it_end_month') },
                        { key: 'it_end_year', label: 'End Year', value: fv('it_end_year') },
                        { key: 'it_responsibilities', label: 'Key Responsibilities', value: fv('it_responsibilities'), wide: true, textarea: true },
                    ]
                },
                certGroup,
                achievementsGroup,
            ];
        }

        if (type === 'semi_fresher' || type === 'semi_experienced') {
            return [
                personalGroup,
                {
                    label: 'CA Journey',
                    fields: [
                        { key: 'ca_inter_course', label: 'CA Inter', value: fv('ca_inter_course') },
                        { key: 'ca_inter_clear_month', label: 'CA Inter Cleared', value: fv2('ca_inter_clear_month', 'ca_inter_clear_year') },
                        { key: 'ca_inter_air', label: 'CA Inter AIR', value: fv('ca_inter_air') },
                        { key: 'ca_final_app_month', label: 'CA Final Appearing', value: fv2('ca_final_app_month', 'ca_final_app_year') },
                    ]
                },
                educationGroup,
                {
                    label: 'Articleship',
                    fields: [
                        { key: 'articleship_firm_type', label: 'Firm Type', value: fv('articleship_firm_type') },
                        { key: 'articleship_firm_name', label: 'Firm Name', value: fv('articleship_firm_name') },
                        { key: 'articleship_start_month', label: 'Start Month', value: fv('articleship_start_month') },
                        { key: 'articleship_start_year', label: 'Start Year', value: fv('articleship_start_year') },
                        { key: 'articleship_domain', label: 'Domain', value: fv('articleship_domain') },
                        { key: 'articleship_responsibilities', label: 'Key Responsibilities', value: fv('articleship_responsibilities'), wide: true, textarea: true },
                    ]
                },
                {
                    label: 'Other Work Experience',
                    fields: [
                        { key: 'industrial_training_company', label: 'Company / Organisation', value: fv('industrial_training_company') },
                        { key: 'it_start_month', label: 'Start Month', value: fv('it_start_month') },
                        { key: 'it_start_year', label: 'Start Year', value: fv('it_start_year') },
                        { key: 'it_end_month', label: 'End Month', value: fv('it_end_month') },
                        { key: 'it_end_year', label: 'End Year', value: fv('it_end_year') },
                        { key: 'it_responsibilities', label: 'Key Responsibilities', value: fv('it_responsibilities'), wide: true, textarea: true },
                    ]
                },
                {
                    label: 'Employment',
                    fields: [
                        { key: 'emp_company_name', label: 'Company', value: fv('emp_company_name') },
                        { key: 'emp_job_title', label: 'Designation', value: fv('emp_job_title') },
                        { key: 'emp_join_year', label: 'Joined', value: fv2('emp_join_month', 'emp_join_year') },
                        { key: 'emp_job_profile', label: 'Job Profile', value: fv('emp_job_profile'), wide: true, textarea: true },
                        { key: 'prev_emp_company_name', label: 'Previous Company', value: fv('prev_emp_company_name') },
                        { key: 'prev_emp_job_title', label: 'Previous Designation', value: fv('prev_emp_job_title') },
                        { key: 'prev_emp_job_profile', label: 'Previous Job Profile', value: fv('prev_emp_job_profile'), wide: true, textarea: true },
                    ]
                },
                {
                    label: 'Certification',
                    fields: [
                        { key: 'cert_name', label: 'Certification Name', value: fv('cert_name'), wide: true },
                        { key: 'cert_issuer', label: 'Issuing Organization', value: fv('cert_issuer') },
                        { key: 'cert_month', label: 'Month', value: fv('cert_month') },
                        { key: 'cert_year', label: 'Year', value: fv('cert_year') },
                    ]
                },
                achievementsGroup,
            ];
        }

        // fresher_fresher, fresher_experienced (default)
        return [
            personalGroup,
            {
                label: 'CA Journey',
                fields: [
                    { key: 'ca_final_course', label: 'CA Final', value: fv('ca_final_course') },
                    { key: 'ca_final_clear_month', label: 'CA Final Cleared', value: fv2('ca_final_clear_month', 'ca_final_clear_year') },
                    { key: 'ca_final_air', label: 'CA Final AIR', value: fv('ca_final_air') },
                    { key: 'ca_inter_course', label: 'CA Inter', value: fv('ca_inter_course') },
                    { key: 'ca_inter_clear_month', label: 'CA Inter Cleared', value: fv2('ca_inter_clear_month', 'ca_inter_clear_year') },
                    { key: 'ca_inter_air', label: 'CA Inter AIR', value: fv('ca_inter_air') },
                    { key: 'ca_found_course', label: 'CA Foundation', value: fv('ca_found_course') },
                ]
            },
            educationGroup,
            {
                label: 'Articleship',
                fields: [
                    { key: 'articleship_firm_type', label: 'Firm Type', value: fv('articleship_firm_type') },
                    { key: 'articleship_firm_name', label: 'Firm Name', value: fv('articleship_firm_name') },
                    { key: 'articleship_start_month', label: 'Start Month', value: fv('articleship_start_month') },
                    { key: 'articleship_start_year', label: 'Start Year', value: fv('articleship_start_year') },
                    { key: 'articleship_domain', label: 'Domain', value: fv('articleship_domain') },
                    { key: 'articleship_responsibilities', label: 'Key Responsibilities', value: fv('articleship_responsibilities'), wide: true, textarea: true },
                ]
            },
            {
                label: 'Other Work Experience',
                fields: [
                    { key: 'industrial_training_company', label: 'Company / Organisation', value: fv('industrial_training_company') },
                    { key: 'it_start_month', label: 'Start', value: fv2('it_start_month', 'it_start_year') },
                    { key: 'it_end_month', label: 'End', value: fv2('it_end_month', 'it_end_year') },
                    { key: 'it_responsibilities', label: 'Key Responsibilities', value: fv('it_responsibilities'), wide: true, textarea: true },
                ]
            },
            {
                label: 'Employment',
                fields: [
                    { key: 'emp_company_name', label: 'Company', value: fv('emp_company_name') },
                    { key: 'emp_job_title', label: 'Designation', value: fv('emp_job_title') },
                    { key: 'emp_join_year', label: 'Joined', value: fv2('emp_join_month', 'emp_join_year') },
                    { key: 'emp_job_profile', label: 'Job Profile', value: fv('emp_job_profile'), wide: true, textarea: true },
                    { key: 'prev_emp_company_name', label: 'Previous Company', value: fv('prev_emp_company_name') },
                    { key: 'prev_emp_job_title', label: 'Previous Designation', value: fv('prev_emp_job_title') },
                    { key: 'prev_emp_job_profile', label: 'Previous Job Profile', value: fv('prev_emp_job_profile'), wide: true, textarea: true },
                ]
            },
            {
                label: 'Certification',
                fields: [
                    { key: 'cert_name', label: 'Certification Name', value: fv('cert_name'), wide: true },
                    { key: 'cert_issuer', label: 'Issuing Organization', value: fv('cert_issuer') },
                    { key: 'cert_month', label: 'Month', value: fv('cert_month') },
                    { key: 'cert_year', label: 'Year', value: fv('cert_year') },
                ]
            },
            achievementsGroup,
        ];
    }

    function mountReview() {
        if (st.aiStatus !== 'loading') return; // already done or no file — render is already correct
        // AI still in flight — show a "hold on" banner and re-render once it resolves
        const activeEl = document.getElementById('wz-screen-' + st.currentSlot);
        if (!activeEl) return;
        const banner = document.createElement('div');
        banner.className = 'wz-ai-banner';
        banner.id = 'wz-review-ai-banner';
        banner.innerHTML = '<div class="wz-ai-dot"></div>Extracting resume details — refreshing in a moment…';
        const inner = activeEl.querySelector('.wz-inner');
        if (inner) inner.prepend(banner);

        const poll = setInterval(() => {
            if (st.aiStatus !== 'loading') {
                clearInterval(poll);
                // Re-render the review screen in-place with the now-populated form data
                const el2 = document.getElementById('wz-screen-' + st.currentSlot);
                if (el2 && st.phase === 'review') {
                    el2.innerHTML = buildReview();
                }
            }
        }, 600);
    }

    function collectReviewAnswers() {
        const activeEl = document.getElementById('wz-screen-' + st.currentSlot);
        if (!activeEl) return;
        activeEl.querySelectorAll('[name^="rv_"]').forEach(inp => {
            const key = inp.name.replace('rv_', '');
            const val = inp.value.trim(); // intentionally allow empty — user may have deleted wrong AI value
            const mainEl = document.getElementById(key) || profileForm.elements[key];
            if (mainEl) mainEl.value = val;
        });
    }

    // ------ Fire storer + profill in parallel, no await — user never waits ------
    function fireStorerAndProfill() {
        // Prefer in-memory (survives localStorage quota failures), fall back to localStorage
        const images = window._wzCVImages?.length
            ? window._wzCVImages
            : (() => { try { return JSON.parse(localStorage.getItem('userCVImages') || '[]'); } catch { return []; } })();
        if (!images.length) return; // no resume uploaded, nothing to do
        // Back and Next again must not read the same CV again: each read counts against the day's auto-fills.
        const cvKey = images.length + ':' + String(images[0]).slice(0, 64) + ':' + String(images[images.length - 1]).slice(-64);
        if (st.aiCvKey === cvKey && (st.aiStatus === 'loading' || st.aiStatus === 'done')) return;
        st.aiCvKey = cvKey;

        const base64Pdf = window._wzCVPdf || localStorage.getItem('userCVPdf') || '';
        const userId = currentUser?.id;
        st.aiStatus = 'loading';

        // ── One call to the resume Worker stores the CV and reads the profile fields from it (one AI read; it was
        // two Workers and two reads). readAndStoreCv says so when the CV did not get there, and sends it only once
        // even if Next is pressed again. Pages that came from localStorage are already the copy currentCvCopy
        // keeps, so they are not re-remembered as new. ──
        if (window._wzCVImages?.length && (!cvInMemory || cvInMemory.images !== window._wzCVImages)) {
            rememberCv(window._wzCVImages, base64Pdf, '');
        }
        readAndStoreCv(st.programType || 'fresher_fresher')
            .then(result => {
                if (result.stored) {
                    st.storerDone = true;
                    const consentGiven = document.getElementById('cvSharingConsent')?.checked;
                    if (consentGiven) saveConsentRecord(true).catch(() => { });
                }
                if (!result.fields) {
                    st.aiStatus = 'failed';
                    if (result.reason === 'limit' && result.message && !result.reported) showToast(result.message, 'warning', 8000);
                    return;
                }
                const parsed = parseGeminiJson(result.fields);
                if (!parsed) { st.aiStatus = 'failed'; return; }
                if (parsed.is_valid_cv === false) {
                    st.aiStatus = 'failed';
                    showToast('The uploaded file does not appear to be a valid resume.', 'warning', 6000);
                    return;
                }
                st.aiData = parsed;
                st.aiStatus = 'done';
                // Only fill form fields that are still empty — never override what user typed
                populateFormSafe(parsed);
                // Trigger change on attempts dropdowns so hidden count inputs become visible
                ['ca_final_attempts_type', 'ca_inter_attempts_type', 'ca_found_attempts_type'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el && el.value) el.dispatchEvent(new Event('change'));
                });
                // Trigger AIR visibility based on AI-populated performance values
                ['ca_final_performance', 'ca_inter_performance'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el && el.value) el.dispatchEvent(new Event('change'));
                });
                // Sync chip UI for any multi-select fields AI populated
                restoreChipMultiSelect('art_client_industries_chips', 'articleship_client_industries');
                restoreChipMultiSelect('art_domain_chips', 'articleship_domain');
                restoreChipMultiSelect('addl_qual_chips', 'additional_qualifications');
                renderQualDetails(true);
                restoreChipMultiSelect('preferred_domains_chips', 'preferred_domains');
                restoreChipMultiSelect('preferred_domains_industrial_chips', 'preferred_domains');
                restoreChipMultiSelect('preferred_industries_chips', 'preferred_industries');
                restoreChipMultiSelect('preferred_industries_industrial_chips', 'preferred_industries');
                restoreChipMultiSelect('preferred_industries_articleship_chips', 'preferred_industries');
                restoreChipMultiSelect('preferred_firm_type_chips', 'preferred_firm_type');
                restoreChipMultiSelect('preferred_company_type_chips', 'preferred_company_type');
                restoreChipMultiSelect('emp_domain_chips', 'emp_domain');
                restoreChipMultiSelect('prev_emp_domain_chips', 'prev_emp_domain');
                refreshHeader();
                // If AI arrives while the user is mid-missing-phase, prefill the current visible
                // input with the AI value — but only if the user hasn't typed anything yet
                if (st.phase === 'missing') {
                    const field = st.missingQueue[st.missingIdx];
                    if (field) {
                        const aiVal = String(getAiVal(field) || '').trim();
                        if (aiVal) {
                            const activeEl = document.getElementById('wz-screen-' + st.currentSlot);
                            const inp = activeEl?.querySelector('#wz-missing-input');
                            if (inp && !inp.value.trim()) {
                                inp.value = aiVal;
                                // Show "auto-filled" banner if not already present
                                const inner = activeEl?.querySelector('.wz-inner');
                                if (inner && !inner.querySelector('.wz-ai-banner')) {
                                    const banner = document.createElement('div');
                                    banner.className = 'wz-ai-banner';
                                    banner.style.cssText = 'background:rgba(99,102,241,0.08);border-color:rgba(99,102,241,0.25);';
                                    banner.innerHTML = '<span style="font-size:0.85em;">✨ Auto-filled from your CV — edit if needed</span>';
                                    inner.prepend(banner);
                                } else if (inner) {
                                    const existing = inner.querySelector('.wz-ai-banner');
                                    if (existing) existing.innerHTML = '<span style="font-size:0.85em;">✨ Auto-filled from your CV — edit if needed</span>';
                                }
                            }
                        }
                    }
                }
                // Same live-patch for a prefs-phase question with an AI-backed key (e.g. current_ctc)
                if (st.phase === 'prefs') {
                    const cfg = WZ_QUESTION_CONFIGS[st.prefQueue[st.prefIdx]];
                    if (cfg && cfg.aiKey) {
                        const aiVal = String(st.aiData[cfg.aiKey] || '').trim();
                        if (aiVal) {
                            const activeEl = document.getElementById('wz-screen-' + st.currentSlot);
                            const inp = activeEl?.querySelector('#wz-q-salary');
                            if (inp && !inp.value.trim()) {
                                inp.value = aiVal;
                                const inner = activeEl?.querySelector('.wz-inner');
                                if (inner && !inner.querySelector('.wz-ai-banner')) {
                                    const banner = document.createElement('div');
                                    banner.className = 'wz-ai-banner';
                                    banner.style.cssText = 'background:rgba(99,102,241,0.08);border-color:rgba(99,102,241,0.25);';
                                    banner.innerHTML = '<span style="font-size:0.85em;">✨ Auto-filled from your CV — edit if needed</span>';
                                    inner.prepend(banner);
                                }
                            }
                        }
                    }
                }
            })
            .catch(() => { st.aiStatus = 'failed'; });
    }

    async function saveConsentFromWizard() {
        const chk = document.getElementById('wz-consent-chk');
        const mainChk = document.getElementById('cvSharingConsent');
        if (chk && mainChk) {
            mainChk.checked = chk.checked;
            if (!chk.checked) return;
        }
        // Will be formally saved when storer succeeds (same as current logic)
    }

    // ------ File handling in wizard — images + base64 only, no text extraction, no AI calls ------
    async function handleWzFileSelect(file) {
        if (!file) return;
        if (file.type !== 'application/pdf') { showToast('Please upload a PDF file.', 'warning'); return; }
        if (file.size > 5 * 1024 * 1024) { showToast('File size must be under 5 MB.', 'warning'); return; }

        const nextBtn = document.getElementById('wz-next-btn');
        if (nextBtn) { nextBtn.disabled = true; nextBtn.textContent = 'Reading PDF…'; }

        try {
            const arrayBuffer = await file.arrayBuffer();
            const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

            // Canvas render only — no text extraction
            const images = await convertPdfToImages(pdfDoc);

            // Base64 encode PDF for storer
            const base64Pdf = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result.split(',')[1]);
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });

            // Keep images in memory so fireStorerAndProfill can still run if localStorage is full
            window._wzCVImages = images;
            window._wzCVPdf = base64Pdf;
            try { localStorage.setItem('userCVImages', JSON.stringify(images)); } catch {
                showToast('Resume is large — AI will still process it, but local caching was skipped.', 'warning');
            }
            try { localStorage.setItem('userCVPdf', base64Pdf); } catch { /* ignore */ }
            localStorage.setItem('userCVFileName', file.name);
            localStorage.removeItem('userCVText'); // storer will set this on Next

            if (st.phase === 'cv') goTo('cv', 'forward');
            // Right after the upload: may recruiters see this CV? (Also ticks the wizard's consent box when allowed.)
            askCvConsentAfterUpload().catch(console.error);
        } catch (e) {
            console.error(e);
            showToast('Could not read the PDF. Please try a different file.', 'error');
        } finally {
            if (nextBtn) { nextBtn.disabled = false; nextBtn.textContent = 'Continue →'; }
        }
    }

    // ------ Final save ------
    async function finishWizard() {
        if (!currentUser) { showMain(); return; }
        showLoading(true, 'Saving your profile…');
        try {
            // Collect all wizard answers into the main form (writes values + hidden inputs)
            applyAnswersToForm();

            // Visually restore chip UI so career section shows correct selections immediately
            restoreChipMultiSelect('preferred_domains_chips', 'preferred_domains');
            restoreChipMultiSelect('preferred_domains_industrial_chips', 'preferred_domains');
            restoreChipMultiSelect('preferred_industries_chips', 'preferred_industries');
            restoreChipMultiSelect('preferred_industries_industrial_chips', 'preferred_industries');
            restoreChipMultiSelect('preferred_industries_articleship_chips', 'preferred_industries');
            restoreChipMultiSelect('preferred_firm_type_chips', 'preferred_firm_type');
            restoreChipMultiSelect('preferred_company_type_chips', 'preferred_company_type');

            // Build profile object from form
            const profileData = buildProfileFromForm();
            profileData.cv_cloud_synced = isCloudSynced();
            if (currentUser?.email) profileData.email = currentUser.email;

            // Wizard-specific fields (stored in profile JSON)
            if (st.answers['preferred_locations']) profileData.preferred_locations = Array.isArray(st.answers['preferred_locations']) ? st.answers['preferred_locations'].join(', ') : st.answers['preferred_locations'];
            if (st.answers['relocation']) profileData.relocation_preference = st.answers['relocation'];
            if (st.answers['joining_date']) profileData.earliest_joining_date = st.answers['joining_date'];
            if (st.answers['expected_ctc']) profileData.expected_salary = st.answers['expected_ctc'];
            if (st.answers['expected_stipend']) profileData.expected_stipend_min = st.answers['expected_stipend'];
            if (st.answers['current_ctc']) profileData.emp_current_salary = st.answers['current_ctc'];
            if (st.answers['preferred_domains']) profileData.preferred_domains = Array.isArray(st.answers['preferred_domains']) ? st.answers['preferred_domains'].join(', ') : st.answers['preferred_domains'];
            if (st.answers['preferred_industries']) profileData.preferred_industries = Array.isArray(st.answers['preferred_industries']) ? st.answers['preferred_industries'].join(', ') : st.answers['preferred_industries'];
            if (st.answers['preferred_firm_type']) profileData.preferred_firm_type = Array.isArray(st.answers['preferred_firm_type']) ? st.answers['preferred_firm_type'].join(', ') : st.answers['preferred_firm_type'];
            if (st.answers['notice_period']) profileData.notice_period = st.answers['notice_period'];
            if (st.answers['employment_status']) profileData.current_employment_status = st.answers['employment_status'];
            if (st.answers['yoe_experienced']) profileData.emp_exp_years = st.answers['yoe_experienced'];
            if (st.answers['yoe_semi']) profileData.emp_exp_years = st.answers['yoe_semi'];
            if (st.answers['gender']) profileData.gender = st.answers['gender'];
            if (st.answers['missing_articleship_num_partners']) profileData.articleship_num_partners = st.answers['missing_articleship_num_partners'];
            if (st.answers['missing_it_industry']) profileData.it_industry = st.answers['missing_it_industry'];
            if (st.answers['missing_current_industry']) profileData.current_industry = st.answers['missing_current_industry'];

            // Set job_preference to match programType
            if (st.programType) profileData.job_preference = st.programType;

            const lookingForVal = typeToLookingFor(st.programType);

            await persistProfileRecord(profileData, localStorage.getItem('userCVText') || '', { looking_for: lookingForVal });
            currentLookingFor = lookingForVal;
        } catch (e) {
            console.error(e);
            showToast('Could not save profile. Please try again.', 'error');
        } finally {
            showLoading(false);
        }
        showMain();
        refreshHeader();

        // loadProfile() ran before the wizard, so the resume display was never set.
        // Refresh it now that the wizard has finished and the file is in localStorage.
        const cvFileName = localStorage.getItem('userCVFileName');
        if (cvFileName) showFileDisplay('resume', cvFileName);
    }

    function applyAnswersToForm() {
        const fieldMap = {
            'missing_name': 'name',
            'missing_contact_number': 'contact_number',
            'missing_current_city': 'current_city',
            'missing_linkedin_url': 'linkedin_url',
            'missing_profile_summary': 'profile_summary',
            'missing_notice_period': 'notice_period',
            'missing_key_skills': 'key_skills',
        };
        Object.entries(fieldMap).forEach(([ansKey, inputName]) => {
            const val = st.answers[ansKey];
            if (!val) return;
            const el = document.getElementById(inputName) || profileForm.elements[inputName];
            if (el) el.value = val;
        });

        // Attempts: user typed a number → set the count input + auto-switch the type dropdown
        ['ca_final_attempts', 'ca_inter_attempts', 'ca_found_attempts'].forEach(field => {
            const raw = st.answers['missing_' + field];
            if (!raw) return;
            const num = parseInt(raw, 10);
            if (isNaN(num)) return;
            const countEl = document.getElementById(field);
            const typeEl = document.getElementById(field + '_type');
            if (countEl) countEl.value = num;
            if (typeEl) {
                typeEl.value = num <= 1 ? 'First Attempt' : 'Other';
                typeEl.dispatchEvent(new Event('change'));
            }
        });

        if (st.answers['joining_date']) {
            const el = document.getElementById('earliest_joining_date') || profileForm.elements['earliest_joining_date'];
            if (el) el.value = st.answers['joining_date'];
        }
        if (st.answers['notice_period']) {
            const el = document.getElementById('notice_period') || profileForm.elements['notice_period'];
            if (el) el.value = st.answers['notice_period'];
        }
        if (st.answers['yoe_experienced'] || st.answers['yoe_semi']) {
            const el = document.getElementById('emp_exp_years') || profileForm.elements['emp_exp_years'];
            if (el) el.value = st.answers['yoe_experienced'] || st.answers['yoe_semi'];
        }
        if (st.answers['expected_stipend']) {
            const el = document.getElementById('expected_stipend_min') || profileForm.elements['expected_stipend_min'];
            if (el) el.value = st.answers['expected_stipend'];
        }
        if (st.answers['expected_ctc']) {
            const el = document.getElementById('expected_salary') || profileForm.elements['expected_salary'];
            if (el) el.value = st.answers['expected_ctc'];
        }
        if (st.answers['current_ctc']) {
            const el = document.getElementById('emp_current_salary') || profileForm.elements['emp_current_salary'];
            if (el) el.value = st.answers['current_ctc'];
        }
        if (st.answers['preferred_locations']) {
            const el = document.getElementById('preferred_locations') || profileForm.elements['preferred_locations'];
            const val = Array.isArray(st.answers['preferred_locations']) ? st.answers['preferred_locations'].join(', ') : st.answers['preferred_locations'];
            if (el) el.value = val;
        }
        if (st.answers['relocation']) {
            const el = document.getElementById('relocation_preference');
            if (el) el.value = st.answers['relocation'];
        }
        if (st.answers['employment_status']) {
            const el = document.getElementById('current_employment_status');
            if (el) el.value = st.answers['employment_status'];
        }
        if (st.answers['preferred_domains']) {
            const el = document.getElementById('preferred_domains');
            if (el) el.value = formatArrayAnswer(st.answers['preferred_domains']);
        }
        if (st.answers['preferred_industries']) {
            const el = document.getElementById('preferred_industries');
            if (el) el.value = formatArrayAnswer(st.answers['preferred_industries']);
        }
        if (st.answers['preferred_firm_type']) {
            const el = document.getElementById('preferred_firm_type');
            if (el) el.value = formatArrayAnswer(st.answers['preferred_firm_type']);
        }
        // Chip fields from missing-fields wizard (user typed comma-separated) → hidden input + restore chips
        if (st.answers['missing_articleship_domain']) {
            const el = document.getElementById('articleship_domain');
            if (el) { el.value = st.answers['missing_articleship_domain']; restoreChipMultiSelect('art_domain_chips', 'articleship_domain'); }
        }
        if (st.answers['missing_articleship_client_industries']) {
            const el = document.getElementById('articleship_client_industries');
            if (el) { el.value = st.answers['missing_articleship_client_industries']; restoreChipMultiSelect('art_client_industries_chips', 'articleship_client_industries'); }
        }
        if (st.answers['missing_additional_qualifications']) {
            const el = document.getElementById('additional_qualifications');
            if (el) { el.value = st.answers['missing_additional_qualifications']; restoreChipMultiSelect('addl_qual_chips', 'additional_qualifications'); }
        }
        if (st.answers['missing_articleship_num_partners']) {
            const el = document.getElementById('articleship_num_partners');
            if (el) el.value = st.answers['missing_articleship_num_partners'];
        }
        if (st.answers['missing_it_industry']) {
            const el = document.getElementById('it_industry');
            if (el) el.value = st.answers['missing_it_industry'];
        }
        if (st.answers['missing_current_industry']) {
            const el = document.getElementById('current_industry');
            if (el) el.value = st.answers['missing_current_industry'];
        }

        if (st.programType) {
            const jp = document.getElementById('job_preference');
            if (jp) jp.value = st.programType;
        }
    }

    function buildProfileFromForm() {
        const obj = {};
        if (!profileForm) return obj;
        Array.from(profileForm.elements).forEach(el => {
            if (!el.name || el.disabled) return;
            if (el.type === 'radio') { if (el.checked) obj[el.name] = el.value; return; }
            if (el.type === 'checkbox') return; // chip checkboxes are unnamed; named checkboxes saved via hidden inputs
            if (el.value) obj[el.name] = el.value;
        });
        return preserveCareerProfileFields(obj);
    }

    // Maps AI response keys to form field names when they differ
    const AI_TO_FORM_ALIASES = { current_location: 'current_city' };

    // ------ populateFormSafe: like populateForm but never overwrites existing values ------
    function populateFormSafe(profileData) {
        if (!profileForm || !profileData) return;
        for (const key in profileData) {
            if (key === 'resume' || key === 'cover_letter' || key === 'project_attachment') continue;
            const val = profileData[key];
            if (val === null || val === undefined || val === '') continue;
            const formKey = AI_TO_FORM_ALIASES[key] || key;
            const field = profileForm.elements[formKey];
            if (!field) continue;
            if (field.value && field.value.trim()) continue; // user already filled this — skip
            field.value = val;
        }
        // Also sync email from auth in case it was cleared
        const emailField = document.getElementById('email');
        if (emailField && !emailField.value && currentUser?.email) {
            emailField.value = currentUser.email;
        }
    }

    // ------ Progressive save: debounced upsert — prevents concurrent 409s on rapid clicks ------
    let _saveTimer = null;
    function saveProgress() {
        clearTimeout(_saveTimer);
        _saveTimer = setTimeout(_doSaveProgress, 400);
    }
    function _doSaveProgress() {
        if (!currentUser) return;
        applyAnswersToForm();
        const profileData = normalizeSchoolEducationProfile(buildProfileFromForm());
        profileData.cv_cloud_synced = isCloudSynced();
        if (currentUser?.email) profileData.email = currentUser.email;
        // Wizard preference fields
        if (st.answers['preferred_locations']) profileData.preferred_locations = formatArrayAnswer(st.answers['preferred_locations']);
        if (st.answers['relocation']) profileData.relocation_preference = st.answers['relocation'];
        if (st.answers['joining_date']) profileData.earliest_joining_date = st.answers['joining_date'];
        if (st.answers['expected_ctc'] || st.answers['expected_stipend']) profileData.expected_salary = st.answers['expected_ctc'] || st.answers['expected_stipend'];
        if (st.answers['current_ctc']) profileData.emp_current_salary = st.answers['current_ctc'];
        if (st.answers['preferred_domains']) profileData.preferred_domains = formatArrayAnswer(st.answers['preferred_domains']);
        if (st.answers['preferred_industries']) profileData.preferred_industries = formatArrayAnswer(st.answers['preferred_industries']);
        if (st.answers['preferred_firm_type']) profileData.preferred_firm_type = formatArrayAnswer(st.answers['preferred_firm_type']);
        if (st.answers['notice_period']) profileData.notice_period = st.answers['notice_period'];
        if (st.answers['employment_status']) profileData.current_employment_status = st.answers['employment_status'];
        if (st.answers['yoe_semi']) profileData.emp_exp_years = st.answers['yoe_semi'];
        if (st.answers['missing_articleship_num_partners']) profileData.articleship_num_partners = st.answers['missing_articleship_num_partners'];
        if (st.answers['missing_it_industry']) profileData.it_industry = st.answers['missing_it_industry'];
        if (st.answers['missing_current_industry']) profileData.current_industry = st.answers['missing_current_industry'];
        if (st.programType) profileData.job_preference = st.programType;

        const lookingForVal = st.programType ? typeToLookingFor(st.programType) : undefined;

        persistProfileRecord(profileData, '', lookingForVal ? { looking_for: lookingForVal } : {})
            .catch(error => console.warn('Progress save failed:', error?.message || error));
    }

    // ------ Helpers ------
    function getFormValue(name) {
        if (!profileForm) return '';
        const el = profileForm.elements[name] || document.getElementById(name);
        return el ? (el.value || '').trim() : '';
    }

    function formatArrayAnswer(val) {
        if (!val) return '';
        if (Array.isArray(val)) return val.join(', ');
        return String(val);
    }

    function escHtml(s) {
        return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function calcCompleteness() {
        const ans = k => st.answers['missing_' + k] || st.answers[k];
        let score = 20; // base for having an account
        if (getFormValue('name') || ans('name')) score += 10;
        if (getFormValue('contact_number') || ans('contact_number')) score += 10;
        if (localStorage.getItem('userCVFileName')) score += 10;
        if (getFormValue('profile_summary') || ans('profile_summary')) score += 8;
        if (getFormValue('linkedin_url') || ans('linkedin_url')) score += 5;
        if (st.answers['preferred_locations'] || getFormValue('preferred_locations')) score += 5;
        if (st.answers['preferred_domains'] || getFormValue('preferred_domains')) score += 6;
        if (st.answers['preferred_industries'] || getFormValue('preferred_industries')) score += 5;
        if (st.programType || getFormValue('job_preference')) score += 5;
        if (getFormValue('articleship_client_industries')) score += 6;
        // Certification is optional and is intentionally excluded from
        // completion. Keep the wizard total at 100 by assigning its former
        // 3% weight to Key Skills.
        if (getFormValue('key_skills') || getFormValue('emp_skills_hidden')) score += 8;
        if (getFormValue('grad_degree')) score += 2;
        return Math.min(score, 100);
    }

    return { init };
})();

// Fetch user's profile photo securely from the worker
async function fetchUserPhoto(userId) {
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        if (!session || !session.access_token) return;

        const response = await fetch(`${PHOTO_WORKER_URL}/api/candidate-photo-r2?uuid=${userId}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${session.access_token}`
            }
        });

        if (response.ok) {
            const blob = await response.blob();
            if (userPhotoBlobUrl) {
                URL.revokeObjectURL(userPhotoBlobUrl);
            }
            userPhotoBlobUrl = URL.createObjectURL(blob);
        } else {
            userPhotoBlobUrl = null;
        }
    } catch (e) {
        console.error('Failed to fetch user photo:', e);
        userPhotoBlobUrl = null;
    }
}

// =================== PROFILE LOAD ===================
async function loadProfile() {
    if (!currentUser) return null;
    showLoading(true, 'Fetching your profile...');
    let profileObj = null;

    try {
        await fetchUserPhoto(currentUser.id);

        const profileState = window.MSCProfileState;
        const hydrated = profileState
            ? await profileState.hydrateProfileFromSupabase(supabaseClient, currentUser)
            : null;
        const data = hydrated?.data || null;

        if (data) {
            lastUpdatedISO = data.updated_at;
            if (data.looking_for) currentLookingFor = data.looking_for;
            if (hydrated?.profile || data.profile) {
                profileObj = hydrated?.profile || data.profile;
                populateForm(profileObj);
                profileState?.cacheProfile(profileObj, currentUser.id);
            }
            if (data.ocr_cv) {
                localStorage.setItem('userCVText', data.ocr_cv);
                if (data.profile && data.profile.cv_cloud_synced) {
                    setCloudSyncFlag();
                } else {
                    clearCloudSyncFlag();
                }
            } else {
                clearCloudSyncFlag();
            }
        } else {
            const localProfile = profileState?.readCachedProfile(currentUser.id) || localStorage.getItem('userProfileData');
            if (localProfile) {
                profileObj = JSON.parse(localProfile);
                populateForm(profileObj);
            }
        }

        // Show resume — prefer local cache, fall back to backend when localStorage was wiped
        const resumeConfig = fileConfig['resume'];
        const cachedImages = localStorage.getItem(resumeConfig.storageKeyImages);
        const cachedName = localStorage.getItem(resumeConfig.storageKeyName);
        if (cachedImages && cachedName) {
            // Normal path: file images still in localStorage
            showFileDisplay('resume', cachedName);
        } else if (data && data.ocr_cv) {
            // localStorage was wiped but the resume exists in the backend (ocr_cv present).
            // Restore the display using the filename saved to the profile, so the user
            // doesn't need to re-upload on every browser cleanup.
            const backendFileName = (profileObj && profileObj.cv_filename) || 'Your Resume.pdf';
            showFileDisplay('resume', backendFileName);
            // Also restore localStorage name so downstream save-guard passes
            localStorage.setItem(resumeConfig.storageKeyName, backendFileName);
            // Restore the cloud-sync flag so the save guard doesn't block saving
            if (profileObj && profileObj.cv_cloud_synced) setCloudSyncFlag();
        }

        // Cover letter (unchanged)
        const clConfig = fileConfig['cover_letter'];
        const clName = localStorage.getItem(clConfig.storageKeyName);
        if (clName) showFileDisplay('cover_letter', clName);

        takeProfileSaveBaseline();
        setTimeout(() => refreshHeader(), 150);
        refreshCvOnFileState();
        return profileObj;

    } catch (e) {
        console.error(e);
        const localProfile = window.MSCProfileState?.readCachedProfile(currentUser.id) || localStorage.getItem('userProfileData');
        if (localProfile || window.MSCProfileState) {
            let cachedProfile = {};
            try { cachedProfile = localProfile ? JSON.parse(localProfile) : {}; } catch (_) { cachedProfile = {}; }
            profileObj = window.MSCProfileState
                ? window.MSCProfileState.mergeAuthSignupValues(cachedProfile, currentUser).profile
                : cachedProfile;
            populateForm(profileObj);
            window.MSCProfileState?.cacheProfile(profileObj, currentUser.id);
        }
        // Loaded from this browser's copy because the server read failed: saves still merge
        // over the server row, so only what the student changes here is written.
        takeProfileSaveBaseline();
        setTimeout(() => refreshHeader(), 150);
        refreshCvOnFileState();
        return profileObj;
    } finally {
        showLoading(false);
    }
}

// =================== POPULATE FORM ===================
function populateForm(profileData) {
    for (const key in profileData) {
        if (key === 'resume' || key === 'cover_letter' || key === 'project_attachment') continue;
        const field = profileForm.elements[key];
        if (field) {
            const value = String(profileData[key] ?? '');
            if (field.tagName === 'SELECT' && value && !Array.from(field.options).some(option => option.value === value)) {
                field.add(new Option(value, value));
            }
            if (field.type === 'checkbox') field.checked = ['true', 'on', 'yes', '1'].includes(value.toLowerCase());
            else field.value = value;
        }
    }

    const emailField = document.getElementById('email');
    if (emailField && !emailField.value && currentUser?.email) {
        emailField.value = currentUser.email;
    }

    const domainOther = document.getElementById('articleship_domain_other');
    const domainOtherGroup = document.getElementById('articleship_domain_other_group');
    if (domainOther && profileData.articleship_domain === 'Other') {
        if (domainOtherGroup) domainOtherGroup.style.display = 'block';
    }

    // Restore "currently working here" checkbox state
    if (profileData.articleship_is_current === 'Yes') {
        const chk = document.getElementById('articleship_currently_working');
        const wrap = document.getElementById('art_completion_date_wrap');
        const yearSel = document.getElementById('articleship_end_year');
        const monthSel = document.getElementById('articleship_end_month');
        if (chk) chk.checked = true;
        if (wrap) wrap.style.display = 'none';
        if (yearSel) { yearSel.disabled = true; yearSel.value = ''; }
        if (monthSel) { monthSel.disabled = true; monthSel.value = ''; }
    }

    const jobPref = document.getElementById('job_preference');
    if (jobPref) jobPref.dispatchEvent(new Event('change'));

    // Backward compatibility: old headline field maps to profile_summary if empty.
    const summaryField = document.getElementById('profile_summary');
    if (summaryField && !summaryField.value && profileData.headline) {
        summaryField.value = profileData.headline;
    }
    const headlineField = document.getElementById('headline');
    if (headlineField && summaryField) {
        headlineField.value = summaryField.value || '';
    }

    if (profileData.project_attachment_name) {
        showProjectFileDisplay(profileData.project_attachment_name);
        setProjectAttachTab('file');
    } else if (profileData.project_drive_link) {
        setProjectAttachTab('link');
    } else {
        hideProjectFileDisplay();
        setProjectAttachTab('file');
    }

    if (profileData.emp_skills_hidden) {
        skillsList = profileData.emp_skills_hidden.split(',').map(s => s.trim()).filter(Boolean);
        renderSkills();
    } else {
        skillsList = [];
        renderSkills();
    }

    if (profileData.key_skills) {
        keySkillsList = profileData.key_skills.split(',').map(s => s.trim()).filter(Boolean);
        renderKeySkills();
    } else {
        keySkillsList = [];
        renderKeySkills();
    }

    const noticeSelect = document.getElementById('notice_period');
    if (noticeSelect) noticeSelect.dispatchEvent(new Event('change'));

    // Fire change on attempts dropdowns so hidden count inputs get cleared when type != "Other"
    ['ca_final_attempts_type', 'ca_inter_attempts_type', 'ca_found_attempts_type'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.dispatchEvent(new Event('change'));
    });
}

// =================== FILE HANDLING ===================
function showFileDisplay(type, filename) {
    const config = fileConfig[type];
    if (!config) return;
    config.filenameEl.textContent = filename;
    config.displayArea.style.display = 'block';
    config.uploadArea.style.display = 'none';
}

function hideFileDisplay(type) {
    const config = fileConfig[type];
    if (!config) return;
    config.filenameEl.textContent = '';
    config.displayArea.style.display = 'none';
    config.uploadArea.style.display = 'block';
    localStorage.removeItem(config.storageKeyText);
    localStorage.removeItem(config.storageKeyName);
    if (config.storageKeyImages) localStorage.removeItem(config.storageKeyImages);
    if (type === 'resume') {
        localStorage.removeItem('userCVPdf');
        cvInMemory = null; // an upload still running for it is ignored when it ends (storeCvNow)
        // Clear the persisted filename from local profileData so the next save
        // doesn't accidentally restore a removed resume
        try {
            const pd = JSON.parse(localStorage.getItem('userProfileData') || '{}');
            delete pd.cv_filename;
            delete pd.cv_cloud_synced;
            localStorage.setItem('userProfileData', JSON.stringify(pd));
        } catch (_) { /* ignore */ }
    }
    config.input.value = '';
}

// =================== RESUME VIEWER ===================
const ZOOM_LEVELS = [75, 100, 125, 150, 175, 200, 250];
let currentZoomIndex = 1; // Default 100%

function applyZoomLevel(zoomPct) {
    const pagesEl = document.getElementById('resumeViewerPages');
    const zoomLevelEl = document.getElementById('resumeViewerZoomLevel');
    if (zoomLevelEl) zoomLevelEl.textContent = `${zoomPct}%`;
    if (!pagesEl) return;

    if (zoomPct === 100) {
        pagesEl.style.removeProperty('--p2-zoom-width');
        pagesEl.style.removeProperty('--p2-zoom-max-width');
    } else {
        const scaleFraction = zoomPct / 100;
        const calcMaxWidth = Math.round(680 * scaleFraction);
        pagesEl.style.setProperty('--p2-zoom-width', `${zoomPct}%`);
        pagesEl.style.setProperty('--p2-zoom-max-width', `${calcMaxWidth}px`);
    }
}

function zoomResume(direction) {
    if (direction === 'in' && currentZoomIndex < ZOOM_LEVELS.length - 1) {
        currentZoomIndex++;
    } else if (direction === 'out' && currentZoomIndex > 0) {
        currentZoomIndex--;
    } else if (direction === 'reset') {
        currentZoomIndex = 1; // 100%
    }
    applyZoomLevel(ZOOM_LEVELS[currentZoomIndex]);
}

async function openResumePreview() {
    const modal = document.getElementById('resumeViewerModal');
    const pagesEl = document.getElementById('resumeViewerPages');
    const loading = document.getElementById('resumeViewerLoading');
    const errEl = document.getElementById('resumeViewerError');
    const titleEl = document.getElementById('resumeViewerFilename');
    const countEl = document.getElementById('resumeViewerPageCount');
    if (!modal) return;

    // Reset zoom state
    currentZoomIndex = 1;
    applyZoomLevel(100);

    // Set filename in header
    const filename = localStorage.getItem('userCVFileName') || 'Resume';
    if (titleEl) titleEl.textContent = filename;
    if (countEl) countEl.textContent = '';

    // Show modal in loading state
    pagesEl.style.display = 'none';
    pagesEl.innerHTML = '';
    errEl.style.display = 'none';
    loading.style.display = 'flex';
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';

    try {
        let imageSrcs = []; // array of src strings (data URIs or https signed URLs)

        // ── Path 1: images already in localStorage (instant, no network) ──
        const cached = localStorage.getItem('userCVImages');
        if (cached) {
            const images = JSON.parse(cached);
            if (Array.isArray(images) && images.length > 0) {
                imageSrcs = images.map(b64 => `data:image/jpeg;base64,${b64}`);
            }
        }

        // ── Path 2: localStorage wiped — signed links to the stored pages from the resume Worker ──
        if (imageSrcs.length === 0 && currentUser) {
            const token = await accessToken();
            if (!token) throw new Error('no_session');
            const listed = await listStoredCvPages(token);
            if (!listed.pages.length) throw new Error(`resume_list_failed_${listed.status}`);
            imageSrcs = listed.pages;
        }

        if (imageSrcs.length === 0) throw new Error('no_images');

        // ── Render pages ──
        imageSrcs.forEach((src, i) => {
            const wrap = document.createElement('div');
            wrap.className = 'p2-pdf-page-wrap';
            const img = document.createElement('img');
            img.src = src;
            img.alt = `Page ${i + 1}`;
            img.loading = i === 0 ? 'eager' : 'lazy';

            // Double tap / double click to toggle zoom (100% <-> 150%)
            let lastTapTime = 0;
            img.addEventListener('click', () => {
                const now = Date.now();
                if (now - lastTapTime < 300) {
                    // Double tap detected
                    if (currentZoomIndex === 1) {
                        currentZoomIndex = ZOOM_LEVELS.indexOf(150); // 150%
                    } else {
                        currentZoomIndex = 1; // 100%
                    }
                    applyZoomLevel(ZOOM_LEVELS[currentZoomIndex]);
                }
                lastTapTime = now;
            });

            const label = document.createElement('span');
            label.className = 'p2-pdf-page-label';
            label.textContent = `Page ${i + 1} of ${imageSrcs.length}`;
            wrap.appendChild(img);
            wrap.appendChild(label);
            pagesEl.appendChild(wrap);
        });

        if (countEl) countEl.textContent = `${imageSrcs.length} page${imageSrcs.length > 1 ? 's' : ''}`;
        loading.style.display = 'none';
        pagesEl.style.display = 'flex';

    } catch (err) {
        loading.style.display = 'none';
        errEl.style.display = 'flex';
        console.warn('Resume preview failed:', err.message);
    }
}

function closeResumePreview() {
    const modal = document.getElementById('resumeViewerModal');
    const pagesEl = document.getElementById('resumeViewerPages');
    if (modal) modal.style.display = 'none';
    if (pagesEl) pagesEl.innerHTML = '';
    document.body.style.overflow = '';
    currentZoomIndex = 1;
    applyZoomLevel(100);
}



function showProjectFileDisplay(filename) {
    const filenameEl = document.getElementById('project-filename');
    const hiddenInput = document.getElementById('project_attachment_name');
    const display = document.getElementById('project-file-display');
    if (filenameEl) filenameEl.textContent = filename;
    if (hiddenInput) hiddenInput.value = filename || '';
    if (display) display.style.display = filename ? 'block' : 'none';
}

function hideProjectFileDisplay() {
    const fileInput = document.getElementById('project_attachment');
    const filenameEl = document.getElementById('project-filename');
    const hiddenInput = document.getElementById('project_attachment_name');
    const display = document.getElementById('project-file-display');
    if (fileInput) fileInput.value = '';
    if (filenameEl) filenameEl.textContent = '';
    if (hiddenInput) hiddenInput.value = '';
    if (display) display.style.display = 'none';
}

function setProjectAttachTab(tab) {
    const fileBtn = document.getElementById('proj-attach-file-btn');
    const linkBtn = document.getElementById('proj-attach-link-btn');
    const fileSection = document.getElementById('proj-attach-file-section');
    const linkSection = document.getElementById('proj-attach-link-section');
    if (!fileBtn || !linkBtn || !fileSection || !linkSection) return;
    if (tab === 'link') {
        fileBtn.classList.remove('active');
        linkBtn.classList.add('active');
        fileSection.style.display = 'none';
        linkSection.style.display = '';
    } else {
        linkBtn.classList.remove('active');
        fileBtn.classList.add('active');
        fileSection.style.display = '';
        linkSection.style.display = 'none';
    }
}

function clearFormValueByName(name) {
    const nodes = profileForm.querySelectorAll(`[name="${name}"]`);
    if (!nodes.length) return;

    if (nodes.length > 1 && nodes[0].type === 'radio') {
        nodes.forEach(n => n.checked = false);
        const defaultValue = ENTRY_DEFAULT_VALUE_MAP[name];
        if (defaultValue) {
            const defaultNode = [...nodes].find(n => n.value === defaultValue);
            if (defaultNode) defaultNode.checked = true;
        }
        return;
    }

    const field = nodes[0];
    const defaultValue = ENTRY_DEFAULT_VALUE_MAP[name];

    if (field.tagName === 'SELECT') {
        field.value = defaultValue || '';
    } else if (field.type === 'checkbox' || field.type === 'radio') {
        field.checked = !!defaultValue;
    } else {
        field.value = defaultValue || '';
    }
}

function syncEmploymentChipSelection() {
    document.querySelectorAll('#emp_type_chips .p2-chip').forEach(chip => {
        const radio = chip.querySelector('input[type="radio"]');
        chip.classList.toggle('selected', !!(radio && radio.checked));
    });
}

function clearEntryData(entryId) {
    const fields = ENTRY_CLEAR_MAP[entryId] || [];
    fields.forEach(clearFormValueByName);

    if (entryId === 'emp-org-display') {
        // Clear skills using existing handlers so internal list also resets.
        let closeIcon = document.querySelector('.p2-skill-tag i');
        while (closeIcon) {
            closeIcon.click();
            closeIcon = document.querySelector('.p2-skill-tag i');
        }
        const skillsHidden = document.getElementById('emp_skills_hidden');
        if (skillsHidden) skillsHidden.value = '';
        const skillsInput = document.getElementById('skills_input');
        if (skillsInput) skillsInput.value = '';
        syncEmploymentChipSelection();
    }

    if (entryId === 'project-entry-display') {
        hideProjectFileDisplay();
        const driveInput = document.getElementById('project_drive_link');
        if (driveInput) driveInput.value = '';
        setProjectAttachTab('file');
    }

    if (entryId === 'summary-entry-display') {
        const summaryInput = document.getElementById('profile_summary');
        const summaryLeft = document.getElementById('summary-left');
        const headlineHidden = document.getElementById('headline');
        if (summaryInput) summaryInput.value = '';
        if (headlineHidden) headlineHidden.value = '';
        if (summaryLeft) summaryLeft.textContent = '1000';
    }

    if (entryId === 'key-skills-entry-display') {
        keySkillsList = [];
        renderKeySkills();
    }

    refreshHeader();
}

function attachEntryRemoveButtons() {
    document.querySelectorAll('.p2-saved-entry .p2-entry-edit[data-toggle]').forEach(editLink => {
        const header = editLink.closest('.p2-saved-entry-header');
        const entry = editLink.closest('.p2-saved-entry');
        if (!header || !entry) return;

        let actionsWrap = header.querySelector('.p2-entry-actions');
        if (!actionsWrap) {
            actionsWrap = document.createElement('div');
            actionsWrap.className = 'p2-entry-actions';
            header.appendChild(actionsWrap);
        }

        if (!actionsWrap.contains(editLink)) {
            actionsWrap.appendChild(editLink);
        }

        if (actionsWrap.querySelector('.p2-entry-remove')) return;

        const removeBtn = document.createElement('a');
        removeBtn.href = 'javascript:void(0)';
        removeBtn.className = 'p2-entry-remove';
        removeBtn.setAttribute('title', 'Remove');
        removeBtn.setAttribute('data-entry-id', entry.id);
        removeBtn.innerHTML = '<i class="fas fa-times"></i>';

        actionsWrap.insertBefore(removeBtn, editLink);
    });
}

async function handleFile(file, type) {
    if (!file) return;
    const config = fileConfig[type];
    if (!config) return;

    if (type === 'resume' && file.size > 5 * 1024 * 1024) {
        showToast('Resume file size exceeds the 5 MB limit. Please upload a smaller file.', 'error');
        hideFileDisplay('resume');
        return;
    }

    if (type === 'resume') {
        localStorage.removeItem('cv_images_synced');
    }

    showLoading(true, `Processing ${type.replace('_', ' ')}...`);
    try {
        let textContent = '';
        let images = [];
        let base64Pdf = '';

        if (type === 'cover_letter' && file.type !== 'application/pdf') {
            showToast('Please upload your Cover Letter in PDF format only.', 'warning');
            return;
        }

        if (file.type === 'application/pdf') {
            const arrayBuffer = await file.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

            for (let i = 1; i <= pdf.numPages; i++) {
                const page = await pdf.getPage(i);
                const text = await page.getTextContent();
                textContent += text.items.map(s => s.str).join(' ');
            }

            if (type === 'resume') {
                base64Pdf = await new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result.split(',')[1]);
                    reader.onerror = reject;
                    reader.readAsDataURL(file);
                });
                try {
                    localStorage.setItem('userCVPdf', base64Pdf);
                } catch (e) {
                    console.error('Failed to cache PDF base64 in localStorage:', e);
                    localStorage.removeItem('userCVPdf'); // never pair an older CV's PDF with these pages
                }

                showLoading(true, 'Converting resume to images...');
                images = await convertPdfToImages(pdf);
                if (images.length > 0) {
                    try {
                        localStorage.setItem(config.storageKeyImages, JSON.stringify(images));
                    } catch (e) {
                        // Too big for localStorage: the copy in memory (rememberCv below) is what gets uploaded.
                        console.warn('CV pages not cached in localStorage:', e);
                        localStorage.removeItem(config.storageKeyImages); // never leave an older CV's pages behind
                    }
                    // One call stores the CV and reads the profile fields from it. Sent now, not on Save (a skipped
                    // Save or a full localStorage lost it before).
                    rememberCv(images, base64Pdf, textContent);
                    showLoading(true, 'Uploading and reading your resume...');
                    const extractResult = await extractProfileData();
                    if (extractResult && extractResult.is_valid === false) {
                        showToast(extractResult.message, 'error', 8000);
                        hideFileDisplay('resume');
                        return;
                    } else if (extractResult && extractResult.data) {
                        populateForm(extractResult.data);
                        refreshHeader();
                        showToast('Profile auto-filled from your resume! Please review the details.', 'success', 8000);
                    }
                }
            }
        } else {
            showToast('Unsupported file type. Please upload PDF format only.', 'warning');
            return;
        }

        // For a resume the storer's reading (it reads scanned PDFs too) wins over the PDF's own text.
        const storerText = type === 'resume' && cvInMemory?.images === images ? cvInMemory.ocrText : '';
        localStorage.setItem(config.storageKeyText, storerText || textContent);
        localStorage.setItem(config.storageKeyName, file.name);
        showFileDisplay(type, file.name);
        if (type === 'resume') {
            resumeRemovedInTab = false;
            ocrChangedInTab = true;
            try {
                // Persist the autofilled form immediately so navigation/reload
                // cannot restore the previous profile snapshot.
                await persistCurrentProfileSnapshot();
            } catch (saveError) {
                console.error('Failed to persist autofilled profile:', saveError);
                showToast('Resume processed, but profile details could not be saved. Please click Save Profile and try again.', 'warning', 9000);
            }
            // Right after the upload (once the loader is gone): may recruiters see this CV?
            setTimeout(() => { askCvConsentAfterUpload().catch(console.error); }, 0);
        }
        refreshHeader();
    } catch (error) {
        console.error(error);
        showToast(`Could not process your ${type.replace('_', ' ')}. Please try a different file.`, 'error');
    } finally {
        showLoading(false);
    }
}

async function convertPdfToImages(pdf) {
    const images = [];
    try {
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const viewport = page.getViewport({ scale: 1.5 });
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            canvas.height = viewport.height;
            canvas.width = viewport.width;
            await page.render({ canvasContext: context, viewport }).promise;
            images.push(canvas.toDataURL('image/jpeg', 0.8).split(',')[1]);
        }
    } catch (e) {
        console.error(e);
    }
    return images;
}

// The profile fields read from the CV in memory (readAndStoreCv also stores it), or null when they could not be read.
async function extractProfileData() {
    if (!currentUser) return null;
    try {
        const result = await readAndStoreCv('');
        if (!result.fields) {
            if (result.reason === 'timeout') showToast('Reading your resume took too long, so we stopped waiting. Please fill in the details yourself or try again later.', 'warning', 9000);
            else if (result.reason === 'limit' && result.message && !result.reported) showToast(result.message, 'warning', 8000);
            return null;
        }
        const parsed = parseGeminiJson(result.fields);
        if (!parsed) return null;
        if (parsed.is_valid_cv === false) {
            return { is_valid: false, message: 'The uploaded file does not appear to be a valid Resume/CV.' };
        }
        return { is_valid: true, data: parsed };
    } catch (e) {
        console.error(e);
    }
    return null;
}

function parseGeminiJson(text) {
    if (!text) return null;
    try {
        let cleaned = text.replace(/```json/g, '').replace(/```/g, '').trim();
        const startIdx = cleaned.indexOf('{');
        if (startIdx === -1) return null;

        let depth = 0;
        let inString = false;
        let escapeNext = false;
        let endIdx = -1;

        for (let i = startIdx; i < cleaned.length; i++) {
            const char = cleaned[i];
            if (escapeNext) {
                escapeNext = false;
                continue;
            }
            if (char === '\\') {
                escapeNext = true;
                continue;
            }
            if (char === '"') {
                inString = !inString;
                continue;
            }
            if (!inString) {
                if (char === '{') {
                    depth++;
                } else if (char === '}') {
                    depth--;
                    if (depth === 0) {
                        endIdx = i;
                        break;
                    }
                }
            }
        }

        if (endIdx !== -1) {
            cleaned = cleaned.substring(startIdx, endIdx + 1);
        }

        return JSON.parse(cleaned);
    } catch (e) {
        console.warn("Failed to parse Gemini JSON:", e);
        return null;
    }
}

// =================== CV REALLY ON FILE (scripts/cv-on-file.js) ===================
// A profile can name a CV whose upload never reached storage; recruiters then get nothing. hire.mystudentclub.com
// checks the stored file; when it is missing, "Add resume" stops counting and the student is asked to upload again.
async function refreshCvOnFileState(force = false) {
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        const onFile = await checkCvOnFile(session, { force });
        renderCvOnFileNotice(onFile === false);
        refreshHeader();
    } catch (_) { /* unknown is never "missing" */ }
}

function renderCvOnFileNotice(missing) {
    if (cvSending) return; // the upload in progress owns the notice until it finishes
    renderCvNotice(missing ? 'missing' : null);
}

// =================== SENDING THE CV TO STORAGE (scripts/cv-upload.js) ===================
// The CV is sent as soon as it is picked, not on Save, and its pages are kept in memory for a retry: localStorage holds
// about 5 MB for the whole site, so the copy there can be missing (7 Dec 2026: 430 profiles in 14 days named a CV that
// never reached storage). A copy left in localStorage by an earlier visit is used when there is none in memory.
// State: cvInMemory and cvSending, declared at the top of this file.

function currentCvCopy() {
    const uid = currentUser?.id;
    if (!uid) return null;
    if (cvInMemory && cvInMemory.uid === uid && cvInMemory.images?.length) return cvInMemory;
    try {
        const images = JSON.parse(localStorage.getItem('userCVImages') || '[]');
        if (Array.isArray(images) && images.length) {
            // Pages left by an earlier visit: already stored if hire.msc said so, so Save does not resend them
            // (and cannot raise a false alarm when a resend fails).
            const known = readCvOnFile(localStorage, uid);
            cvInMemory = {
                uid, images, pdf: localStorage.getItem('userCVPdf') || '', text: localStorage.getItem('userCVText') || '',
                stored: Boolean(known && known.state === 'yes'), ocrText: '', ...freshUpload()
            };
            return cvInMemory;
        }
    } catch (_) { /* unreadable copy: treated as none */ }
    return null;
}

function rememberCv(images, pdf, text) {
    cvInMemory = currentUser?.id && images?.length
        ? { uid: currentUser.id, images, pdf: pdf || '', text: text || '', stored: false, ocrText: '', ...freshUpload() }
        : null;
}

// A new upload: its own id, when it was made (an id is sent again for at most UPLOAD_ID_RETRY_MS: the Worker refuses
// older ones) and how it was first sent ('plain' or 'fields': a retry of the same id is always sent the same way, so
// an auto-fill upload, which the Worker stores only once the AI found it is a CV, never becomes an unchecked plain one).
function freshUpload() {
    return { uploadId: newUploadId(), uploadIdAt: Date.now(), uploadMode: '' };
}

// Before a send: an id past its retry lifetime is replaced (a new upload).
function keepUploadIdFresh(cv) {
    if (!cv.uploadIdAt || Date.now() - cv.uploadIdAt > UPLOAD_ID_RETRY_MS) Object.assign(cv, freshUpload());
}

async function accessToken() {
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        return session?.access_token || '';
    } catch (_) {
        return '';
    }
}

// true when the CV is in storage. A failure shows the reason and a retry button above the resume.
// One upload at a time: asking again for the same CV joins it; a different CV picked meanwhile goes up after it.
let cvSendingFor = null;
function storeCvNow() {
    const cv = currentCvCopy();
    if (!cv) return Promise.resolve(false);
    if (cv.stored) return Promise.resolve(true);
    if (cvSending) {
        if (cvSendingFor === cv) return cvSending;
        return cvSending.then(() => storeCvNow(), () => storeCvNow());
    }
    cvSendingFor = cv;
    renderCvNotice('sending');
    const sending = (async () => {
        keepUploadIdFresh(cv);
        const token = await accessToken();
        const args = { token, images: cv.images, pdf: cv.pdf, pdfText: cv.text, uploadId: cv.uploadId };
        let result;
        if (cv.uploadMode === 'fields') {
            // This id was first sent as an auto-fill: sent again the same way (the Worker stores it only once the AI
            // found it is a CV). The fields are not used here.
            const read = await readCvForProfile({ ...args, portalType: cv.portalType || '' }, { timeoutMs: CV_READ_TIMEOUT_MS });
            result = { stored: read.stored, ocrText: read.ocrText, reason: read.reason || 'server', message: read.message, detail: read.error, uploadState: read.uploadState };
        } else {
            cv.uploadMode = 'plain';
            result = await sendCvToStorage(args, { timeoutMs: CV_BACKUP_TIMEOUT_MS });
        }
        return settleCvUpload(cv, result);
    })().finally(() => { if (cvSending === sending) { cvSending = null; cvSendingFor = null; } });
    cvSending = sending;
    return sending;
}

// After an upload: true when the CV is in storage; otherwise shows the reason and a retry button.
function settleCvUpload(cv, result) {
    if (cvInMemory !== cv) {
        // Removed, replaced or signed out meanwhile: write nothing for it. A replacement goes up next.
        renderCvNotice(null);
        return false;
    }
    if (result.ocrText) {
        cv.ocrText = result.ocrText; // the Worker's reading wins over the PDF's own text (handleFile)
        try { localStorage.setItem('userCVText', result.ocrText); } catch (_) { /* storage full */ }
        ocrChangedInTab = true;
    }
    if (result.stored) {
        cv.stored = true;
        setCloudSyncFlag();
        markCvOnFile(cv.uid, true);
        renderCvNotice(null);
        refreshHeader();
        return true;
    }
    // That upload will never become the CV (failed), or its id is too old to retry (expired): "Upload it now" sends it
    // as a new upload.
    if (result.uploadState === 'failed' || result.uploadState === 'expired') Object.assign(cv, freshUpload());
    // Not marked "no CV" here: an earlier CV may still be in storage, and hire.msc's check says which.
    console.error('CV did not reach storage:', result.reason, result.detail);
    clearCloudSyncFlag();
    renderCvNotice('failed', result.reason, result.message);
    showToast(cvUploadFailureMessage(result.reason, result.message), 'error', 10000);
    refreshHeader();
    return false;
}

// The auto-fill: one call stores the CV in memory and reads the profile fields from it.
// Returns { fields, stored, reason, error, message } (readCvForProfile in cv-upload.js).
function readAndStoreCv(portalType) {
    const cv = currentCvCopy();
    if (!cv) return Promise.resolve({ fields: '', stored: false, reason: 'no-pages', error: '', message: '' });
    const run = async () => {
        const wasStored = cv.stored;
        const token = await accessToken();
        if (!wasStored) {
            keepUploadIdFresh(cv);
            if (!cv.uploadMode) cv.uploadMode = 'fields';
            cv.portalType = portalType;
        }
        const readArgs = { token, images: cv.images, pdf: cv.pdf, pdfText: cv.text, portalType, uploadId: cv.uploadId };
        let result = await readCvForProfile(readArgs, { timeoutMs: CV_READ_TIMEOUT_MS });
        if (wasStored) {
            renderCvNotice(null);
            return { ...result, stored: true }; // already stored: only the fields were wanted
        }
        if (result.notCv) {
            // The AI found the file is not a CV: nothing was stored and the CV on file stays. The caller says why.
            renderCvNotice(null);
            return { ...result, stored: false, reported: false };
        }
        let upload = { stored: result.stored, ocrText: result.ocrText, reason: result.reason || 'server', message: result.message, detail: result.error, uploadState: result.uploadState };
        const plainUpload = () => sendCvToStorage(
            { token, images: cv.images, pdf: cv.pdf, pdfText: cv.text, uploadId: cv.uploadId },
            { timeoutMs: CV_BACKUP_TIMEOUT_MS }
        );
        // Today's auto-fills are used up: the Worker refused the whole call (before storing anything, so the same
        // upload id is still unused), and the CV still has to be stored: a deliberate plain upload.
        if (!result.stored && result.error === 'daily_fields') {
            cv.uploadMode = 'plain';
            upload = await plainUpload();
        }
        // We stopped waiting (or the answer was cut off), and readCvForProfile already asked about this upload. Never a
        // plain upload here: that would store a file the AI did not check. Instead:
        //   'pending' (the Worker is still on it): asked once more after a pause;
        //   'unknown' (the Worker never got it): the SAME auto-fill again, same id (the Worker never stores an id twice);
        //   'failed' / 'expired' / not decided: the student is told and "Upload it now" starts over.
        if (!result.stored && result.error !== 'daily_fields' && result.uploadState === 'pending') {
            await new Promise((resolve) => setTimeout(resolve, 20000));
            const state = await checkCvUpload(token, cv.uploadId);
            upload = { ...upload, stored: state === 'current' || state === 'replaced', uploadState: state || 'pending' };
        } else if (!result.stored && result.uploadState === 'unknown' && (result.reason === 'timeout' || result.reason === 'network')) {
            const again = await readCvForProfile(readArgs, { timeoutMs: CV_READ_TIMEOUT_MS });
            if (again.fields) result = again;
            upload = { stored: again.stored, ocrText: again.ocrText, reason: again.reason || 'server', message: again.message, detail: again.error, uploadState: again.uploadState };
        }
        // settleCvUpload tells the student when the CV did not get there; reported stops the caller saying it again.
        const stored = settleCvUpload(cv, upload);
        return { ...result, stored, reported: !stored };
    };
    // After an upload already running (the Worker takes one upload per student at a time).
    const before = cvSending ? cvSending.catch(() => false) : Promise.resolve();
    if (cv.stored) return before.then(run);
    const job = before.then(() => {
        cvSendingFor = cv;
        renderCvNotice('sending');
        return run();
    });
    const sending = job.then((r) => r.stored, () => false)
        .finally(() => { if (cvSending === sending) { cvSending = null; cvSendingFor = null; } });
    cvSending = sending;
    return job;
}

// Leaving mid-upload cancels it (Cloudflare counted 217 such cut-off uploads in the week to 7 Dec), so ask first.
window.addEventListener('beforeunload', (event) => {
    if (!cvSending) return;
    event.preventDefault();
    event.returnValue = '';
});

// kind: null (no notice) | 'missing' | 'sending' | 'failed'.
function renderCvNotice(kind, reason = '', message = '') {
    const section = document.getElementById('sec-resume');
    if (!section) return;
    let note = document.getElementById('cvOnFileNotice');
    if (!kind) { note?.remove(); return; }
    if (!note) {
        note = document.createElement('div');
        note.id = 'cvOnFileNotice';
        note.setAttribute('role', 'alert');
        const sub = section.querySelector('.p2-card-sub');
        (sub || section.firstElementChild)?.after(note);
    }
    const sending = kind === 'sending';
    note.style.cssText = 'margin:10px 0 12px;padding:12px 14px;border-radius:10px;font-size:14px;line-height:1.45;'
        + (sending ? 'background:#eef2ff;border:1px solid #a5b4fc;color:#3730a3;' : 'background:#fff4e5;border:1px solid #f5a623;color:#7a4500;');
    note.replaceChildren();
    const title = document.createElement('strong');
    const text = document.createElement('span');
    if (sending) {
        title.textContent = 'Uploading your resume… ';
        text.textContent = 'Please keep this page open until it is done.';
        note.append(title, text);
        return;
    }
    const hasCopy = Boolean(currentCvCopy());
    title.textContent = kind === 'failed' ? 'Your resume did not upload. ' : 'Your resume is not on our servers yet. ';
    text.textContent = kind === 'failed'
        ? cvUploadFailureMessage(reason, message) + ' Until it is uploaded, recruiters cannot see it and you cannot apply to MSC jobs.'
        : 'Recruiters cannot see it and you cannot apply to MSC jobs until it is uploaded.';
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'cvOnFileAction';
    button.style.cssText = 'display:inline-block;margin-top:8px;padding:8px 14px;border:0;border-radius:8px;background:#4f46e5;color:#fff;font:600 13px Poppins,Arial,sans-serif;cursor:pointer;';
    button.textContent = hasCopy ? 'Upload it now' : 'Choose your resume';
    button.addEventListener('click', () => {
        if (currentCvCopy()) { storeCvNow().catch(console.error); return; }
        const input = document.getElementById('resume');
        if (!input) return;
        input.value = ''; // so picking the same file again still counts as a change
        input.click();
    });
    note.append(title, text, document.createElement('br'), button);
}

function isCloudSynced() {
    return localStorage.getItem('cv_cloud_synced') === 'true' ||
        document.cookie.split(';').some(c => c.trim().startsWith('cv_cloud_synced=true'));
}

function setCloudSyncFlag() {
    localStorage.setItem('cv_cloud_synced', 'true');
    localStorage.setItem('cv_images_synced', 'true');
    document.cookie = 'cv_cloud_synced=true; max-age=31536000; path=/';
}

function clearCloudSyncFlag() {
    localStorage.removeItem('cv_cloud_synced');
    localStorage.removeItem('cv_images_synced');
    document.cookie = 'cv_cloud_synced=; Max-Age=0; path=/';
}

// =================== DPDP CONSENT MANAGEMENT ===================
const CONSENT_TEXT = 'I consent to My Student Club sharing my CV and complete profile details with potential companies and recruiters for job-matching purposes.';

async function loadConsentStatus() {
    if (!currentUser) return;
    try {
        const { data } = await supabaseClient
            .from('consentform')
            .select('cv_sharing_consent, consented_at, withdrawn_at')
            .eq('user_id', currentUser.id)
            .maybeSingle();

        const checkbox = document.getElementById('cvSharingConsent');
        const statusText = document.getElementById('consentStatusText');
        const privacyStatus = document.getElementById('privacyConsentStatus');
        const privacyDate = document.getElementById('privacyConsentDate');

        if (data && data.cv_sharing_consent) {
            if (checkbox) checkbox.checked = true;
            const wzChk = document.getElementById('wz-consent-chk');
            if (wzChk) wzChk.checked = true;
            if (statusText) statusText.textContent = 'Consent given on ' + new Date(data.consented_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
            if (privacyStatus) { privacyStatus.textContent = 'Active'; privacyStatus.style.color = '#16A34A'; }
            if (privacyDate) privacyDate.textContent = new Date(data.consented_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        } else {
            if (checkbox) checkbox.checked = false;
            if (statusText) statusText.textContent = data ? 'Consent withdrawn' : '';
            if (privacyStatus) { privacyStatus.textContent = 'Not provided'; privacyStatus.style.color = ''; }
            if (privacyDate) privacyDate.textContent = '—';
        }
    } catch (e) {
        console.log('Could not load consent status:', e);
    }
}

async function saveConsentRecord(isConsented) {
    if (!currentUser) return;
    const now = new Date().toISOString();
    const payload = {
        user_id: currentUser.id,
        cv_sharing_consent: isConsented,
        consent_text: CONSENT_TEXT,
        user_agent: navigator.userAgent,
        updated_at: now
    };
    if (isConsented) {
        payload.consented_at = now;
        payload.withdrawn_at = null;
    } else {
        payload.withdrawn_at = now;
    }

    try {
        const { error } = await supabaseClient
            .from('consentform')
            .upsert(payload, { onConflict: 'user_id' });
        if (error) throw error;
    } catch (e) {
        console.error('Failed to save consent record:', e);
    }
}

function updatePrivacyCard(isConsented) {
    const privacyStatus = document.getElementById('privacyConsentStatus');
    const privacyDate = document.getElementById('privacyConsentDate');
    if (isConsented) {
        if (privacyStatus) { privacyStatus.textContent = 'Active'; privacyStatus.style.color = '#16A34A'; }
        if (privacyDate) privacyDate.textContent = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    } else {
        if (privacyStatus) { privacyStatus.textContent = 'Not provided'; privacyStatus.style.color = ''; }
        if (privacyDate) privacyDate.textContent = '—';
    }
}

// After a resume upload, ask once whether it may be shared with recruiters. "Not now" keeps the CV saved but not
// shared (recorded as declined, like the portal's decline button) until the student ticks "CV sharing consent" on this
// page. Students who already answered (yes or no) are not asked again. Resolves true when sharing is allowed.
let cvConsentAsk = null;
async function askCvConsentAfterUpload() {
    if (!currentUser) return false;
    if (cvConsentAsk) return cvConsentAsk;
    const mainChk = document.getElementById('cvSharingConsent');
    if (mainChk && mainChk.checked) return true;
    try {
        const { data } = await supabaseClient.from('consentform')
            .select('cv_sharing_consent').eq('user_id', currentUser.id).maybeSingle();
        if (data) return data.cv_sharing_consent === true;
    } catch (e) {
        console.warn('Could not check CV sharing consent:', e);
    }
    cvConsentAsk = new Promise(resolve => {
        const overlay = document.createElement('div');
        overlay.id = 'cvConsentAfterUpload';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'cvConsentAfterUploadTitle');
        overlay.style.cssText = 'position:fixed;inset:0;z-index:30000;background:rgba(15,23,42,.6);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;';
        overlay.innerHTML = `
            <div style="background:#fff;border-radius:16px;max-width:440px;width:100%;padding:24px;font-family:Poppins,Arial,sans-serif;box-shadow:0 20px 60px rgba(15,23,42,.25);box-sizing:border-box;">
                <h3 id="cvConsentAfterUploadTitle" style="margin:0 0 8px;font-size:1.15rem;color:#1f2937;">Share your CV with recruiters?</h3>
                <p style="margin:0 0 18px;font-size:.9rem;line-height:1.55;color:#4b5563;">${CONSENT_TEXT}</p>
                <div style="display:flex;gap:10px;flex-wrap:wrap;">
                    <button type="button" data-cv-consent="yes" style="flex:1 1 160px;padding:12px 16px;border:0;border-radius:10px;background:#4f46e5;color:#fff;font:600 .95rem Poppins,Arial,sans-serif;cursor:pointer;">Yes, share my CV</button>
                    <button type="button" data-cv-consent="no" style="flex:1 1 120px;padding:12px 16px;border:1px solid #d1d5db;border-radius:10px;background:#fff;color:#374151;font:600 .95rem Poppins,Arial,sans-serif;cursor:pointer;">Not now</button>
                </div>
                <p style="margin:12px 0 0;font-size:.75rem;line-height:1.5;color:#6b7280;">Your CV is saved either way. You can change this anytime in your profile.</p>
            </div>`;
        const answer = async (yes) => {
            overlay.remove();
            cvConsentAsk = null;
            if (mainChk) mainChk.checked = yes;
            const wizardChk = document.getElementById('wz-consent-chk');
            if (wizardChk) wizardChk.checked = yes;
            await saveConsentRecord(yes);
            updatePrivacyCard(yes);
            const statusText = document.getElementById('consentStatusText');
            if (statusText) {
                statusText.textContent = yes
                    ? 'Consent given on ' + new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                    : 'Not shared with recruiters';
            }
            showToast(yes
                ? 'Thanks! Recruiters can now see your CV.'
                : 'Your CV is saved but not shared with recruiters. You can turn sharing on anytime in your profile.',
                yes ? 'success' : 'info', 7000);
            resolve(yes);
        };
        overlay.querySelector('[data-cv-consent="yes"]').addEventListener('click', () => answer(true));
        overlay.querySelector('[data-cv-consent="no"]').addEventListener('click', () => answer(false));
        document.body.appendChild(overlay);
        overlay.querySelector('[data-cv-consent="yes"]').focus();
    });
    return cvConsentAsk;
}

// =================== SAVE ===================
function persistProfileRecord(profileData, ocrText, extraColumns = {}) {
    profileInSave = profileData;
    const run = profileWriteChain.then(() => writeProfileRecord(profileData, ocrText, extraColumns));
    profileWriteChain = run.catch(() => {});
    return run;
}

async function writeProfileRecord(profileData, ocrText, extraColumns) {
    // Read the latest row and merge (see mergeProfileForSave): never write a stale tab's whole form
    // over newer app edits or over keys this form has no input for. The write is conditioned on the
    // updated_at just read (as the app does), so an app save landing in between is merged, not lost.
    const state = window.MSCProfileState;
    let removingResume = resumeRemovedInTab;
    if (removingResume) {
        // The Worker removes the CV (a new generation with no CV) and clears its text with that generation. When it
        // cannot, the CV stays on file here too and the next save tries again.
        const out = await removeStoredCv(await accessToken());
        if (!out.removed) {
            removingResume = false;
            showToast('We could not remove your resume just now. Please try again in a minute.', 'warning', 9000);
        }
    }
    const sendingOcr = !removingResume && ocrChangedInTab && !!(ocrText || '').trim();
    let merged = null;
    let written = false;
    let lastRecord = null;

    for (let attempt = 0; attempt < 3 && !written; attempt++) {
        const { data: row, error: readError } = await supabaseClient
            .from('profiles')
            .select('profile, updated_at')
            .eq('uuid', currentUser.id)
            .maybeSingle();
        if (readError) throw readError;

        const serverProfile = (row && row.profile && typeof row.profile === 'object') ? row.profile : {};
        merged = state
            ? state.mergeProfileForSave(serverProfile, profileData, profileSaveBaseline)
            : { ...serverProfile, ...profileData };
        if (removingResume) {
            delete merged.cv_filename;
            delete merged.cv_cloud_synced;
        }
        const record = { profile: merged, updated_at: new Date().toISOString(), ...extraColumns };
        // ocr_cv is written by the resume Worker only (with the upload's or the removal's generation), never here.
        lastRecord = record;

        if (!row) {
            const { error } = await supabaseClient.from('profiles').upsert({ uuid: currentUser.id, ...record });
            if (error) throw error;
            written = true;
            break;
        }
        const { data: updated, error } = await supabaseClient
            .from('profiles')
            .update(record)
            .eq('uuid', currentUser.id)
            .eq('updated_at', row.updated_at)
            .select('uuid');
        if (error) throw error;
        written = Array.isArray(updated) && updated.length > 0;
    }
    if (!written) {
        // Kept changing under us (or the conditional update matched nothing): the old plain upsert,
        // still with the merged profile.
        const { error } = await supabaseClient.from('profiles').upsert({ uuid: currentUser.id, ...lastRecord });
        if (error) throw error;
    }

    if (removingResume) resumeRemovedInTab = false;
    if (sendingOcr) ocrChangedInTab = false;
    cacheOwnProfile(merged);

    // The new baseline is what was written for this tab's keys, not the live form, so anything typed
    // while the save ran still counts as an edit next time.
    profileSaveBaseline = Object.fromEntries(Object.keys(profileData).map(key => [key, merged[key] ?? '']));
    // The server had newer values for fields this tab didn't touch: show them now.
    const serverWasNewer = Object.keys(profileData).some(key =>
        String(merged[key] ?? '') !== String(profileData[key] ?? ''));
    if (serverWasNewer) {
        populateForm(merged);
        refreshHeader();
    }
    return merged;
}

// Back on this tab after editing in the app (or another tab): show the newer profile, unless the
// student has unsaved edits here or the first-time wizard is open.
async function refreshProfileFromServerIfIdle() {
    const state = window.MSCProfileState;
    if (!currentUser || !profileForm || !state || !profileSaveBaseline) return;
    const wizard = document.getElementById('profile-wizard');
    if (wizard && wizard.style.display !== 'none' && wizard.offsetParent !== null) return;
    if (state.profilesDiffer(buildTabProfile(), profileSaveBaseline)) return;

    const { data, error } = await supabaseClient
        .from('profiles')
        .select('profile, ocr_cv, updated_at, looking_for')
        .eq('uuid', currentUser.id)
        .maybeSingle();
    if (error || !data || !data.profile || typeof data.profile !== 'object') return;
    if (state.profilesDiffer(buildTabProfile(), profileSaveBaseline)) return; // edited while we waited
    if (!state.profilesDiffer(data.profile, cachedServerProfile())) return; // nothing new

    populateForm(data.profile);
    cacheOwnProfile(data.profile);
    lastUpdatedISO = data.updated_at || lastUpdatedISO;
    if (data.looking_for) currentLookingFor = data.looking_for;
    if (data.ocr_cv && !ocrChangedInTab) {
        localStorage.setItem('userCVText', data.ocr_cv);
        if (!localStorage.getItem('userCVImages')) {
            const name = data.profile.cv_filename || 'Your Resume.pdf';
            localStorage.setItem('userCVFileName', name);
            showFileDisplay('resume', name);
        }
    }
    takeProfileSaveBaseline();
    refreshHeader();
}

function cachedServerProfile() {
    return readOwnProfileCache() || {};
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    refreshProfileFromServerIfIdle().catch(error => console.warn('Profile refresh skipped:', error?.message || error));
});

function normalizeSchoolEducationProfile(profileData) {
    ['class10', 'class12'].forEach(prefix => {
        const typeKey = `${prefix}_score_type`;
        const scoreKey = `${prefix}_percentage`;
        const scaleKey = `${prefix}_cgpa_scale`;
        if (profileData[typeKey] !== undefined) profileData[typeKey] = normalizeSchoolScoreType(profileData[typeKey]);
        if (profileData[scoreKey] !== undefined) profileData[scoreKey] = normalizeSchoolScoreValue(profileData[scoreKey]);
        if (profileData[typeKey] !== 'cgpa') profileData[scaleKey] = '';
    });
    return profileData;
}

function validateSchoolEducationForm(form) {
    const prefix = form?.id === 'sec-12-form' ? 'class12' : form?.id === 'sec-10-form' ? 'class10' : '';
    if (!prefix) return null;
    const profile = {};
    ['board', 'school', 'year', 'percentage', 'score_type', 'cgpa_scale'].forEach(suffix => {
        const field = document.getElementById(`${prefix}_${suffix}`);
        profile[`${prefix}_${suffix}`] = field?.value || '';
    });
    const board = String(profile[`${prefix}_board`]).trim();
    const school = String(profile[`${prefix}_school`]).trim();
    const year = Number(profile[`${prefix}_year`]);
    const type = normalizeSchoolScoreType(profile[`${prefix}_score_type`]);
    const score = normalizeSchoolScoreValue(profile[`${prefix}_percentage`]);
    const scale = String(profile[`${prefix}_cgpa_scale`] || '').trim();
    const currentYear = new Date().getFullYear();
    let message = '';
    let invalidId = '';
    if (!board) { message = 'Select the board.'; invalidId = `${prefix}_board`; }
    else if (!school) { message = 'Enter the school name.'; invalidId = `${prefix}_school`; }
    else if (!Number.isInteger(year) || year < 1900 || year > currentYear) { message = `Enter a passing year from 1900 to ${currentYear}.`; invalidId = `${prefix}_year`; }
    else if (!/^\d+(?:\.\d{1,2})?$/.test(score)) { message = 'Enter a valid score with up to two decimal places.'; invalidId = `${prefix}_percentage`; }
    else if (type === 'cgpa' && !['4', '5', '10'].includes(scale)) { message = 'Select a CGPA scale.'; invalidId = `${prefix}_cgpa_scale`; }
    else if (type === 'cgpa' && Number(score) > Number(scale)) { message = `CGPA cannot exceed ${scale}.`; invalidId = `${prefix}_percentage`; }
    else if (type === 'percentage' && Number(score) > 100) { message = 'Percentage cannot exceed 100.'; invalidId = `${prefix}_percentage`; }
    if (message) {
        const invalid = document.getElementById(invalidId);
        invalid?.focus();
        showToast(message, 'warning');
        return message;
    }
    return null;
}

async function persistCurrentProfileSnapshot() {
    if (!currentUser || !profileForm) return;

    const profileData = preserveCareerProfileFields(normalizeSchoolEducationProfile(Object.fromEntries(new FormData(profileForm).entries())));
    delete profileData.resume;
    delete profileData.cover_letter;
    const cvFileName = localStorage.getItem('userCVFileName');
    if (cvFileName) profileData.cv_filename = cvFileName;
    profileData.cv_cloud_synced = isCloudSynced();
    if (currentUser.email) profileData.email = currentUser.email;

    const ocrText = localStorage.getItem('userCVText') || '';
    await persistProfileRecord(profileData, ocrText);
    lastUpdatedISO = new Date().toISOString();
    refreshHeader();
}

async function handleSave(e) {
    e.preventDefault();

    const resumeInput = document.getElementById('resume');
    if (resumeInput && resumeInput.files && resumeInput.files[0]) {
        if (resumeInput.files[0].size > 5 * 1024 * 1024) {
            showToast('Resume file size exceeds the 5 MB limit. Please upload a smaller file.', 'error');
            hideFileDisplay('resume');
            return;
        }
    }

    if (!hasResumeOnFile()) {
        showToast('Please upload your resume. It is required to use the AI features.', 'warning');
        return;
    }

    // DPDP Act: the CV may be saved without sharing consent; it is then simply not shared with recruiters
    // (recruiter search only shows students whose consentform says so). Consent is asked right after the upload.

    const summaryField = document.getElementById('profile_summary');
    const headlineField = document.getElementById('headline');
    if (headlineField && summaryField) {
        headlineField.value = (summaryField.value || '').trim();
    }

    const btnText = saveBtn.querySelector('.btn-text');
    const spinner = saveBtn.querySelector('.fa-spinner');
    const originalText = btnText.textContent;
    btnText.textContent = 'Saving...';
    spinner.style.display = 'inline-block';
    saveBtn.disabled = true;

    const formData = new FormData(profileForm);
    const profileData = preserveCareerProfileFields(normalizeSchoolEducationProfile(Object.fromEntries(formData.entries())));
    delete profileData.resume;
    delete profileData.cover_letter;
    // Persist the CV filename so the resume display survives localStorage wipes
    const cvFileName = localStorage.getItem('userCVFileName');
    if (cvFileName) profileData.cv_filename = cvFileName;
    if (currentUser?.email) {
        profileData.email = currentUser.email;
    }

    let ocrText = localStorage.getItem('userCVText') || '';

    // Persist profile fields before starting the potentially slow CV upload.
    // Otherwise navigating away while the upload is in progress cancels this
    // whole handler and the next page reloads the previous profile name.
    profileData.cv_cloud_synced = isCloudSynced();

    try {
        await persistProfileRecord(profileData, ocrText);
        lastUpdatedISO = new Date().toISOString();
        refreshHeader();
    } catch (e) {
        console.error(e);
        showToast('Could not save your profile to the server. Please try again.', 'error', 10000);
        btnText.textContent = originalText;
        spinner.style.display = 'none';
        saveBtn.disabled = false;
        return;
    }

    let syncSuccess = false;
    let hasImagesToSync = false;
    // Removed by mistake on 8 Nov (4649d538a); without it every Save threw here, after the first write.
    const consentCheckbox = document.getElementById('cvSharingConsent');

    // The CV normally reached storage when it was picked (storeCvNow). Save sends it again only when this tab has a
    // copy that has not got there yet: an upload that failed, or pages left in localStorage by an earlier visit.
    // Consent is not needed to store it: without consent it is simply not shared (see the DPDP note above).
    const cvCopy = currentCvCopy();
    if (cvCopy) {
        hasImagesToSync = true;
        if (!cvCopy.stored) btnText.textContent = 'Uploading resume...';
        syncSuccess = await storeCvNow();
        ocrText = localStorage.getItem('userCVText') || ocrText;
    }

    let currentlySynced = isCloudSynced();
    if (hasImagesToSync) {
        currentlySynced = syncSuccess;
    }
    profileData.cv_cloud_synced = currentlySynced;

    try {
        await persistProfileRecord(profileData, ocrText);
        if (currentlySynced) {
            setCloudSyncFlag();
        } else {
            clearCloudSyncFlag();
        }
        lastUpdatedISO = new Date().toISOString();
        refreshHeader();

        // Save consent record whenever consent checkbox is checked
        if (consentCheckbox && consentCheckbox.checked) {
            await saveConsentRecord(true);
            updatePrivacyCard(true);
            const statusText = document.getElementById('consentStatusText');
            if (statusText) statusText.textContent = 'Consent given on ' + new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        }

        showToast('Profile saved successfully!', 'success', 8000);

        const redirectUrl = new URLSearchParams(window.location.search).get('redirect');
        if (redirectUrl) window.location.href = decodeURIComponent(redirectUrl);
    } catch (e) {
        console.error(e);
        showToast('Profile saved to your browser, but failed to sync to the server. You can continue using the site.', 'warning', 10000);
    } finally {
        btnText.textContent = originalText;
        spinner.style.display = 'none';
        saveBtn.disabled = false;
    }
}

// ============================================
// HEADER REFRESH — completeness / missing
// ============================================
function refreshHeader() {
    const fd = new FormData(profileForm);
    const d = {};
    for (const [k, v] of fd.entries()) d[k] = v;

    // Name + avatar
    const nameVal = (d.name || '').trim();
    document.getElementById('displayName').textContent = nameVal || 'Your Name';
    const avatarEl = document.getElementById('avatarImg');
    if (userPhotoBlobUrl) {
        avatarEl.src = userPhotoBlobUrl;
    } else {
        avatarEl.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(nameVal || 'U')}&background=e8e8e8&color=555&size=96&bold=true`;
    }

    // Header details
    document.getElementById('hdLocation').textContent = d.current_city || d.current_location || 'Add location';
    document.getElementById('hdPhone').textContent = d.contact_number || 'Add mobile number';
    const _jobPref = (d.job_preference || '').trim();
    const _expY = (d.emp_exp_years || '').trim();
    const _expM = (d.emp_exp_months || '').trim();
    const _isExperienced = _jobPref === 'fresher_experienced' || _jobPref === 'semi_experienced';
    let _expDisplay;
    if (_isExperienced) {
        const _yoeParts = [_expY && _expY !== '0 Years' ? _expY : '', _expM && _expM !== '0 Months' ? _expM : ''].filter(Boolean);
        _expDisplay = _yoeParts.length ? _yoeParts.join(' ') + ' Experience' : 'Experienced';
    } else {
        _expDisplay = 'Fresher';
    }
    document.getElementById('hdExperience').textContent = _expDisplay;
    document.getElementById('hdEmail').textContent = d.email || (currentUser ? currentUser.email : 'Add email');
    document.getElementById('hdNotice').textContent = d.notice_period || 'Add availability to join';
    const hdLinkedinItem = document.getElementById('hdLinkedinItem');
    const hdLinkedinLink = document.getElementById('hdLinkedinLink');
    if (hdLinkedinItem && hdLinkedinLink) {
        const linkedinRaw = (d.linkedin_url || '').trim();
        if (linkedinRaw) {
            const linkedinUrl = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(linkedinRaw) ? linkedinRaw : `https://${linkedinRaw}`;
            hdLinkedinLink.href = linkedinUrl;
            hdLinkedinLink.textContent = linkedinRaw;
            hdLinkedinItem.style.display = 'flex';
        } else {
            hdLinkedinLink.removeAttribute('href');
            hdLinkedinLink.textContent = '';
            hdLinkedinItem.style.display = 'none';
        }
    }
    const summaryVal = (d.profile_summary || d.headline || '').trim();
    const hdSummaryWrap = document.getElementById('hdSummaryWrap');
    const hdSummaryText = document.getElementById('hdSummaryText');
    if (hdSummaryWrap && hdSummaryText) {
        if (summaryVal) {
            hdSummaryWrap.style.display = 'block';
            hdSummaryText.textContent = summaryVal.length > 260 ? `${summaryVal.slice(0, 260)}...` : summaryVal;
        } else {
            hdSummaryWrap.style.display = 'none';
            hdSummaryText.textContent = '';
        }
    }

    // Last updated
    if (lastUpdatedISO) {
        const dt = new Date(lastUpdatedISO);
        const day = dt.getDate().toString().padStart(2, '0');
        const mon = dt.toLocaleString('default', { month: 'short' });
        const yr = dt.getFullYear();
        document.querySelector('#lastUpdated span').textContent = `${day}${mon}, ${yr}`;
    }

    // ---- Completeness calc ----
    const items = getProfileCompletionItems(d, localStorage);
    const pct = calculateProfileCompletion(d, localStorage);
    const missing = items.filter(i => !i.filled);

    // Progress ring
    const circumference = 2 * Math.PI * 54; // r=54
    const offset = circumference - (circumference * pct / 100);
    document.getElementById('progressRing').style.strokeDashoffset = offset;
    document.getElementById('pctText').textContent = pct;

    // Change ring color based on %
    const ring = document.getElementById('progressRing');
    if (pct >= 80) ring.style.stroke = '#16A34A';      // green
    else if (pct >= 50) ring.style.stroke = '#457EFF';  // blue
    else ring.style.stroke = '#F97316';                  // orange

    // Badge color
    const badge = document.getElementById('pctBadge');
    if (pct >= 80) badge.style.color = '#16A34A';
    else if (pct >= 50) badge.style.color = '#457EFF';
    else badge.style.color = '#F97316';

    // Missing card
    const missingList = document.getElementById('missingList');
    const missingCard = document.getElementById('missingCard');
    const missingCta = document.getElementById('missingCta');

    if (missing.length === 0) {
        missingCard.style.display = 'none';
        if (missingCta) {
            missingCta.href = '#sec-personal';
            missingCta.removeAttribute('data-section');
            missingCta.removeAttribute('data-form');
        }
    } else {
        missingCard.style.display = 'flex';
        missingList.innerHTML = missing.slice(0, 4).map(m =>
            `<div class="p2-missing-row" style="cursor:pointer;" data-section="${m.section || ''}" data-form="${m.form || ''}">
                <i class="fas ${m.icon}"></i>
                <span>${m.label}</span>
                <span class="p2-boost-sm">↑ ${m.boost}%</span>
            </div>`
        ).join('');
        document.getElementById('missingCount').textContent = missing.length;
        if (missingCta) {
            const firstMissing = missing[0];
            const firstSection = firstMissing.section || 'sec-personal';
            missingCta.href = `#${firstSection}`;
            missingCta.dataset.section = firstSection;
            missingCta.dataset.form = firstMissing.form || '';
        }
    }

    // Point the Experience quick link at the section that is visible for this portal.
    // Industrial/articleship/fresher portals use the Articleship & Industrial section;
    // experienced employment portals use the Employment section.
    const portalType = (d.job_preference || '').trim();
    const experienceLinkTarget = ['fresher_experienced', 'semi_experienced'].includes(portalType)
        ? 'sec-employment'
        : ['industrial', 'articleship', 'fresher_fresher', 'semi_fresher'].includes(portalType)
            ? 'sec-articleship'
            : 'sec-employment';
    document.querySelectorAll('.p2-ql[data-route="experience"]').forEach(link => {
        link.setAttribute('href', `#${experienceLinkTarget}`);
    });

    // Update quick-link actions
    document.querySelectorAll('.p2-ql').forEach(link => {
        const hrefTarget = link.getAttribute('href');
        const actionSpan = link.querySelector('.p2-ql-action');
        if (!actionSpan) return;
        let filled = false;
        if (hrefTarget === '#sec-resume') filled = hasResumeEvidence(d, localStorage);
        else if (hrefTarget === '#sec-headline') filled = !!((d.profile_summary || d.headline || '').trim());
        else if (hrefTarget === '#sec-ca-education') filled = !!((d.ca_final_course || '') + (d.ca_inter_course || '') + (d.ca_found_course || '') + (d.grad_degree || '') + (d.class12_board || '') + (d.class10_board || '') + (d.other_edu_course || '')).trim();
        else if (hrefTarget === '#sec-employment') filled = !!(
            (d.total_experience || '').trim() ||
            (d.emp_company_name || '').trim() ||
            (d.emp_job_title || '').trim() ||
            (d.emp_exp_years || '').trim() ||
            (d.emp_exp_months || '').trim() ||
            (d.articleship_firm_name || '').trim() ||
            ((d.articleship_firm_type || '').trim() && (d.articleship_firm_type || '').trim() !== 'None') ||
            (d.industrial_training_company || '').trim()
        );
        else if (hrefTarget === '#sec-articleship') filled = !!(
            (d.articleship_firm_name || '').trim() ||
            ((d.articleship_firm_type || '').trim() && (d.articleship_firm_type || '').trim() !== 'None') ||
            (d.industrial_training_company || '').trim()
        );
        else if (hrefTarget === '#sec-projects') filled = !!(d.project_title || '').trim();
        else if (hrefTarget === '#sec-career') filled = !!((d.job_preference || '') + (d.current_industry || '') + (d.department || '') + (d.role_category || '') + (d.job_role || '') + (d.desired_job_type || '') + (d.desired_employment_type || '') + (d.preferred_shift || '') + (d.preferred_locations || '') + (d.expected_salary || '')).trim();
        else if (hrefTarget === '#sec-certification') filled = !!((d.cert_name || '') + (d.cert_issuer || '') + (d.cert_year || '')).trim();
        else if (hrefTarget === '#sec-personal') filled = !!nameVal;

        if (filled) {
            actionSpan.textContent = 'Edit';
            actionSpan.style.color = '#16A34A';
        } else {
            actionSpan.textContent = hrefTarget === '#sec-resume' ? 'Upload' : 'Add';
            actionSpan.style.color = '';
        }
    });

    // Refresh saved data displays
    refreshSavedDisplays(d);
}

// ============================================
// SAVED DISPLAYS — Education & Employment
// ============================================
function refreshSavedDisplays(d) {
    // --- PERSONAL DETAILS ---
    const setPersonalValue = (id, value, fallback) => {
        const el = document.getElementById(id);
        if (!el) return;
        const val = (value || '').toString().trim();
        el.textContent = val || fallback;
        el.style.color = val ? 'var(--p2-text)' : 'var(--p2-blue)';
    };

    setPersonalValue('pd-gender', d.gender, 'Add gender');
    setPersonalValue('pd-current-city', d.current_city, 'Add city');

    let dobText = '';
    if ((d.date_of_birth || '').trim()) {
        const dt = new Date(d.date_of_birth);
        if (!Number.isNaN(dt.getTime())) {
            const day = dt.getDate().toString().padStart(2, '0');
            const mon = dt.toLocaleString('default', { month: 'short' });
            const yr = dt.getFullYear();
            dobText = `${day} ${mon} ${yr}`;
        }
    }
    setPersonalValue('pd-dob', dobText, 'Add date of birth');

    // --- AVAILABILITY & COMPENSATION ---
    const setAvailValue = (id, value) => {
        const el = document.getElementById(id);
        if (!el) return;
        const val = (value || '').toString().trim();
        el.textContent = val || '—';
        el.style.color = val ? 'var(--p2-text)' : '#999';
    };
    setAvailValue('disp-emp-status', d.current_employment_status);
    setAvailValue('disp-notice', d.notice_period);
    setAvailValue('disp-curr-ctc', d.emp_current_salary);

    let joiningDateText = '';
    if ((d.earliest_joining_date || '').trim()) {
        const dt = new Date(d.earliest_joining_date);
        if (!Number.isNaN(dt.getTime())) {
            const day = dt.getDate().toString().padStart(2, '0');
            const mon = dt.toLocaleString('default', { month: 'short' });
            const yr = dt.getFullYear();
            joiningDateText = `${day} ${mon} ${yr}`;
        }
    }
    setAvailValue('disp-joining', joiningDateText);
    const dispJoiningWrap = document.getElementById('disp-joining-wrap');
    if (dispJoiningWrap) dispJoiningWrap.style.display = d.notice_period === 'Immediate Joiner' ? 'none' : '';

    // Expected CTC or stipend
    const expCtc = (d.expected_salary || '').trim();
    const expStipend = [d.expected_stipend_min, d.expected_stipend_max].filter(Boolean).join(' – ');
    setAvailValue('disp-exp-ctc', expCtc || expStipend);

    const langBody = document.getElementById('pd-lang-body');
    if (langBody) {
        const raw = (d.languages_json || '').trim();
        const rows = raw
            ? raw.split(',').map(s => s.trim()).filter(Boolean).map(item => {
                const parts = item.split('|').map(p => p.trim());
                return {
                    language: parts[0] || '',
                    proficiency: parts[1] || '',
                    read: parts[2] === '1',
                    write: parts[3] === '1',
                    speak: parts[4] === '1'
                };
            }).filter(r => r.language)
            : [];

        if (!rows.length) {
            langBody.innerHTML = '<tr><td colspan="5" class="p2-lang-empty">Add languages</td></tr>';
        } else {
            langBody.innerHTML = rows.map(r => `
                <tr>
                    <td>${r.language}</td>
                    <td>${r.proficiency || '-'}</td>
                    <td>${r.read ? '<i class="fas fa-check"></i>' : ''}</td>
                    <td>${r.write ? '<i class="fas fa-check"></i>' : ''}</td>
                    <td>${r.speak ? '<i class="fas fa-check"></i>' : ''}</td>
                </tr>
            `).join('');
        }
    }

    // --- PROFILE SUMMARY ---
    const headlineVal = (d.headline || '').trim();
    const summaryVal = (d.profile_summary || '').trim();
    const summaryEntry = document.getElementById('summary-entry-display');
    const summaryTextDisplay = document.getElementById('summary-text-display');
    const summaryBoost = document.getElementById('summaryBoost');
    const summaryEditToggle = document.getElementById('summaryEditToggle');
    if (headlineVal || summaryVal) {
        if (summaryEntry) summaryEntry.style.display = 'block';
        if (summaryTextDisplay) {
            const showHeadline = headlineVal && headlineVal !== summaryVal;
            summaryTextDisplay.innerHTML = (showHeadline ? `<strong>${headlineVal}</strong><br>` : '') + summaryVal;
        }
        if (summaryBoost) summaryBoost.style.display = 'none';
        if (summaryEditToggle) summaryEditToggle.textContent = 'Edit profile summary';
    } else {
        if (summaryEntry) summaryEntry.style.display = 'none';
        if (summaryBoost) summaryBoost.style.display = 'inline-block';
        if (summaryEditToggle) summaryEditToggle.textContent = 'Add profile summary';
    }

    // --- CERTIFICATION ---
    const certName = (d.cert_name || '').trim();
    const certIssuer = (d.cert_issuer || '').trim();
    const certMonth = (d.cert_month || '').trim();
    const certYear = (d.cert_year || '').trim();
    const certUrl = (d.cert_url || '').trim();
    const certEntry = document.getElementById('cert-entry-display');
    const certTitle = document.getElementById('cert-title-display');
    const certMeta = document.getElementById('cert-meta-display');
    const addCertLink = document.getElementById('addCertLink');
    const certEditToggle = document.getElementById('certEditToggle');
    const hasCertification = !!(certName || certIssuer || certYear || certUrl);
    if (hasCertification) {
        if (certEntry) certEntry.style.display = 'block';
        if (certTitle) certTitle.textContent = certName || 'Certification';
        if (certMeta) {
            const dateStr = certMonth && certYear ? `${certMonth} ${certYear}` : certYear || certMonth;
            const meta = [certIssuer, dateStr, certUrl].filter(Boolean).join(' | ');
            certMeta.textContent = meta;
        }
        if (addCertLink) addCertLink.style.display = 'none';
        if (certEditToggle) certEditToggle.textContent = 'Edit';
    } else {
        if (certEntry) certEntry.style.display = 'none';
        if (addCertLink) addCertLink.style.display = 'flex';
        if (certEditToggle) certEditToggle.textContent = 'Add';
    }

    // --- EDUCATION ---

    // CA Final display
    const finalCourse = (d.ca_final_course || '').trim();
    const finalDisplay = document.getElementById('edu-final-display');
    const addFinalLink = document.getElementById('addFinalLink');
    if (finalCourse) {
        finalDisplay.style.display = 'block';
        document.getElementById('edu-final-title').textContent = finalCourse;
        let metaParts = [];
        const pref = d.job_preference || '';
        if (['articleship', 'industrial'].includes(pref)) {
            const appMonth = (d.ca_final_app_month || '').trim();
            const appYear = (d.ca_final_app_year || '').trim();
            metaParts.push('Pursuing');
            if (appMonth && appYear) metaParts.push(`Expected: ${appMonth} ${appYear}`);
        } else {
            const clearMonth = (d.ca_final_clear_month || '').trim();
            const clearYear = (d.ca_final_clear_year || '').trim();
            const attType = (d.ca_final_attempts_type || '').trim();

            if (attType) {
                if (attType === 'Other' && d.ca_final_attempts) {
                    metaParts.push(`${d.ca_final_attempts} attempt(s)`);
                } else {
                    metaParts.push('First Attempt');
                }
            }
            if (clearMonth && clearYear) metaParts.push(`Cleared: ${clearMonth} ${clearYear}`);
            const air = (d.ca_final_air || '').trim();
            if (air) metaParts.push(`AIR ${air}`);
        }
        document.getElementById('edu-final-meta').textContent = metaParts.join(' · ');
        if (addFinalLink) addFinalLink.style.display = 'none';
    } else {
        finalDisplay.style.display = 'none';
        const caFinalPortals = ['fresher_fresher', 'fresher_experienced', 'semi_fresher', 'semi_experienced'];
        if (addFinalLink) addFinalLink.style.display = caFinalPortals.includes(d.job_preference) ? 'flex' : 'none';
    }

    // CA Inter display
    const interCourse = (d.ca_inter_course || '').trim();
    const interDisplay = document.getElementById('edu-inter-display');
    const addInterLink = document.getElementById('addInterLink');
    if (interCourse) {
        interDisplay.style.display = 'block';
        document.getElementById('edu-inter-title').textContent = interCourse;
        let metaParts = [];
        const attType = (d.ca_inter_attempts_type || '').trim();
        if (attType) {
            if (attType === 'Other' && d.ca_inter_attempts) {
                metaParts.push(`${d.ca_inter_attempts} attempt(s)`);
            } else {
                metaParts.push('First Attempt');
            }
        }
        const clearMonth = (d.ca_inter_clear_month || '').trim();
        const clearYear = (d.ca_inter_clear_year || '').trim();
        if (clearMonth && clearYear) metaParts.push(`Cleared: ${clearMonth} ${clearYear}`);
        const air = (d.ca_inter_air || '').trim();
        if (air) metaParts.push(`AIR ${air}`);
        document.getElementById('edu-inter-meta').textContent = metaParts.join(' · ');
        if (addInterLink) addInterLink.style.display = 'none';
    } else {
        interDisplay.style.display = 'none';
        if (addInterLink) addInterLink.style.display = 'flex';
    }

    // CA Foundation display
    const foundCourse = (d.ca_found_course || '').trim();
    const foundDisplay = document.getElementById('edu-found-display');
    const addFoundLink = document.getElementById('addFoundLink');
    if (foundCourse) {
        foundDisplay.style.display = 'block';
        document.getElementById('edu-found-title').textContent = foundCourse;
        let metaParts = [];
        const attType = (d.ca_found_attempts_type || '').trim();
        if (attType) {
            if (attType === 'Other' && d.ca_found_attempts) {
                metaParts.push(`${d.ca_found_attempts} attempt(s)`);
            } else {
                metaParts.push('First Attempt');
            }
        }
        const clearMonth = (d.ca_found_clear_month || '').trim();
        const clearYear = (d.ca_found_clear_year || '').trim();
        if (clearMonth && clearYear) metaParts.push(`Cleared: ${clearMonth} ${clearYear}`);
        document.getElementById('edu-found-meta').textContent = metaParts.join(' · ');
        if (addFoundLink) addFoundLink.style.display = 'none';
    } else {
        foundDisplay.style.display = 'none';
        if (addFoundLink) addFoundLink.style.display = 'flex';
    }

    // Graduation display
    const gradDegree = (d.grad_degree || '').trim();
    const gradDisplay = document.getElementById('edu-grad-display');
    const addGradLink = document.getElementById('addGradLink');
    if (gradDegree) {
        gradDisplay.style.display = 'block';
        document.getElementById('edu-grad-title').textContent = gradDegree;
        let metaParts = [];
        if ((d.grad_university || '').trim()) metaParts.push(d.grad_university.trim());
        if ((d.grad_year || '').trim()) metaParts.push(d.grad_year);
        if ((d.grad_percentage || '').trim()) metaParts.push(d.grad_percentage.trim());
        document.getElementById('edu-grad-meta').textContent = metaParts.join(' · ');
        if (addGradLink) addGradLink.style.display = 'none';
    } else {
        gradDisplay.style.display = 'none';
        if (addGradLink) addGradLink.style.display = 'flex';
    }

    // Class XII display
    const c12Board = (d.class12_board || '').trim();
    const c12Display = document.getElementById('edu-12-display');
    const addClass12Link = document.getElementById('addClass12Link');
    const c12Complete = isSchoolEducationComplete(d, 'class12');
    c12Display.style.display = 'block';
    document.getElementById('edu-12-title').textContent = c12Board ? `Class XII — ${c12Board}` : 'Class XII';
    let c12Meta = [];
    if ((d.class12_school || '').trim()) c12Meta.push(d.class12_school.trim());
    if ((d.class12_year || '').trim()) c12Meta.push(d.class12_year);
    const c12Score = formatSchoolScore(d, 'class12');
    if (c12Score) c12Meta.push(c12Score);
    document.getElementById('edu-12-meta').textContent = c12Meta.join(' · ') || 'Add board, school, passing year, and score';
    const c12Status = document.getElementById('edu-12-status');
    if (c12Status) c12Status.textContent = c12Complete ? 'Complete' : 'Required for Easy Apply';
    c12Display.classList.toggle('is-complete', c12Complete);
    if (addClass12Link) addClass12Link.style.display = c12Complete ? 'none' : 'flex';

    // Class X display
    const c10Board = (d.class10_board || '').trim();
    const c10Display = document.getElementById('edu-10-display');
    const addClass10Link = document.getElementById('addClass10Link');
    const c10Complete = isSchoolEducationComplete(d, 'class10');
    c10Display.style.display = 'block';
    document.getElementById('edu-10-title').textContent = c10Board ? `Class X — ${c10Board}` : 'Class X';
    let c10Meta = [];
    if ((d.class10_school || '').trim()) c10Meta.push(d.class10_school.trim());
    if ((d.class10_year || '').trim()) c10Meta.push(d.class10_year);
    const c10Score = formatSchoolScore(d, 'class10');
    if (c10Score) c10Meta.push(c10Score);
    document.getElementById('edu-10-meta').textContent = c10Meta.join(' · ') || 'Add board, school, passing year, and score';
    const c10Status = document.getElementById('edu-10-status');
    if (c10Status) c10Status.textContent = c10Complete ? 'Complete' : 'Required for Easy Apply';
    c10Display.classList.toggle('is-complete', c10Complete);
    if (addClass10Link) addClass10Link.style.display = c10Complete ? 'none' : 'flex';

    // Other education display
    const otherEduCourse = (d.other_edu_course || '').trim();
    const otherEduLevel = (d.other_edu_level || '').trim();
    const otherEduDisplay = document.getElementById('edu-other-display');
    const addOtherEduLink = document.getElementById('addOtherEduLink');
    if (otherEduCourse || otherEduLevel) {
        otherEduDisplay.style.display = 'block';
        document.getElementById('edu-other-title').textContent = otherEduCourse || otherEduLevel || 'Other Education';
        let metaParts = [];
        if (otherEduLevel && otherEduCourse) metaParts.push(otherEduLevel);
        if ((d.other_edu_institute || '').trim()) metaParts.push(d.other_edu_institute.trim());
        if ((d.other_edu_year || '').trim()) metaParts.push(d.other_edu_year);
        if ((d.other_edu_score || '').trim()) metaParts.push(d.other_edu_score.trim());
        document.getElementById('edu-other-meta').textContent = metaParts.join(' | ');
        if (addOtherEduLink) addOtherEduLink.style.display = 'none';
    } else {
        otherEduDisplay.style.display = 'none';
        if (addOtherEduLink) addOtherEduLink.style.display = 'flex';
    }

    // Update Education boost badge
    const eduBoost = document.getElementById('eduBoost');
    const hasEducation = !!(finalCourse || interCourse || foundCourse || gradDegree || otherEduCourse || otherEduLevel || c12Complete || c10Complete);
    if (hasEducation) {
        eduBoost.style.display = 'none';
    } else {
        eduBoost.style.display = 'inline-block';
    }

    const eduEditToggle = document.getElementById('eduEditToggle');
    if (eduEditToggle) {
        eduEditToggle.textContent = hasEducation ? 'Edit education' : 'Add education';
    }

    // --- EMPLOYMENT ---

    // Current Employment display
    const currentCompany = (d.emp_company_name || '').trim();
    const currentTitle = (d.emp_job_title || '').trim();
    const orgDisplay = document.getElementById('emp-org-display');
    if (currentCompany || currentTitle) {
        if (orgDisplay) {
            orgDisplay.style.display = 'block';
            document.getElementById('emp-org-title').textContent = currentTitle || currentCompany;
            let metaParts = [];
            if (currentTitle && currentCompany) metaParts.push(currentCompany);
            const expY = (d.emp_exp_years || '').trim();
            const expM = (d.emp_exp_months || '').trim();
            const expStr = [expY, expM].filter(Boolean).join(' ');
            if (expStr) metaParts.push(expStr);
            const type = (d.employment_type || '').trim();
            if (type) metaParts.push(type);
            document.getElementById('emp-org-meta').textContent = metaParts.join(' · ');
            const orgProfile = document.getElementById('emp-org-profile');
            if (orgProfile) {
                const profileText = (d.emp_job_profile || '').trim();
                orgProfile.textContent = profileText;
                orgProfile.style.display = profileText ? '' : 'none';
            }
        }
    }

    // Articleship display
    const artFirm = (d.articleship_firm_name || '').trim();
    const artType = (d.articleship_firm_type || '').trim();
    const artDisplay = document.getElementById('emp-art-display');
    const addArtLink = document.getElementById('addArtLink');
    if (artFirm || (artType && artType !== 'None')) {
        artDisplay.style.display = 'block';
        document.getElementById('emp-art-title').textContent = artFirm || 'Articleship';
        let metaParts = [];
        if (artType && artType !== 'None') metaParts.push(artType);
        if ((d.articleship_domain || '').trim()) metaParts.push(d.articleship_domain);
        document.getElementById('emp-art-meta').textContent = metaParts.join(' · ');
        const artResp = document.getElementById('emp-art-responsibilities');
        if (artResp) {
            const respText = (d.articleship_responsibilities || '').trim();
            artResp.textContent = respText;
            artResp.style.display = respText ? '' : 'none';
        }
        if (addArtLink) addArtLink.style.display = 'none';
    } else {
        artDisplay.style.display = 'none';
        if (addArtLink) addArtLink.style.display = 'flex';
    }

    // Industrial Training / Other Work Experience display
    const itCompany = (d.industrial_training_company || '').trim();
    const itDisplay = document.getElementById('emp-it-display');
    const addITLink = document.getElementById('addITLink');
    if (itCompany) {
        itDisplay.style.display = 'block';
        document.getElementById('emp-it-title').textContent = itCompany;
        const itMeta = (d.it_industry || '').trim();
        document.getElementById('emp-it-meta').textContent = itMeta || 'Other Work Experience';
        const itResp = document.getElementById('emp-it-responsibilities');
        if (itResp) {
            const respText = (d.it_responsibilities || '').trim();
            itResp.textContent = respText;
            itResp.style.display = respText ? '' : 'none';
        }
        if (addITLink) addITLink.style.display = 'none';
    } else {
        itDisplay.style.display = 'none';
        if (addITLink) addITLink.style.display = 'flex';
    }

    // Update Articleship boost badge
    const empBoost = document.getElementById('empBoost');
    if (empBoost) {
        empBoost.style.display = (artFirm || (artType && artType !== 'None') || itCompany) ? 'none' : 'inline-block';
    }

    // Update employment section header action text
    const empEditToggle = document.getElementById('empEditToggle');
    if (empEditToggle) {
        empEditToggle.textContent = (currentCompany || currentTitle) ? 'Edit employment' : 'Add employment';
    }
    if (orgDisplay) {
        orgDisplay.style.display = (currentCompany || currentTitle) ? 'block' : 'none';
    }
    const addOrgLink = document.getElementById('addOrgLink');
    if (addOrgLink) addOrgLink.style.display = (currentCompany || currentTitle) ? 'none' : 'flex';

    // --- PROJECTS ---
    const projectTitle = (d.project_title || '').trim();
    const projectEntryDisplay = document.getElementById('project-entry-display');
    const addProjectLink = document.getElementById('addProjectLink');
    const projectEditToggle = document.getElementById('projectEditToggle');
    if (projectTitle) {
        if (projectEntryDisplay) projectEntryDisplay.style.display = 'block';
        const projectTitleDisplay = document.getElementById('project-title-display');
        if (projectTitleDisplay) projectTitleDisplay.textContent = projectTitle;

        let metaParts = [];
        if ((d.project_tag || '').trim()) metaParts.push(d.project_tag.trim());
        if ((d.project_client || '').trim()) metaParts.push(`Client: ${d.project_client.trim()}`);
        if ((d.project_status || '').trim()) metaParts.push(d.project_status.trim());
        const workedFrom = [(d.project_worked_from_month || '').trim(), (d.project_worked_from_year || '').trim()].filter(Boolean).join(' ');
        if (workedFrom) metaParts.push(`Worked from: ${workedFrom}`);
        const projectMetaDisplay = document.getElementById('project-meta-display');
        if (projectMetaDisplay) projectMetaDisplay.textContent = metaParts.join(' | ');

        const projectDescDisplay = document.getElementById('project-desc-display');
        if (projectDescDisplay) projectDescDisplay.textContent = (d.project_details || '').trim();
        const attachmentName = (d.project_attachment_name || '').trim();
        const driveLink = (d.project_drive_link || '').trim();
        const projectAttachmentDisplay = document.getElementById('project-attachment-display');
        if (projectAttachmentDisplay) {
            if (attachmentName) {
                projectAttachmentDisplay.textContent = `Attachment: ${attachmentName}`;
            } else if (driveLink) {
                projectAttachmentDisplay.innerHTML = '';
                const a = document.createElement('a');
                a.href = driveLink;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                a.style.cssText = 'color:var(--p2-blue);font-size:0.85rem;';
                a.innerHTML = '<i class="fas fa-link" style="margin-right:4px;"></i>View Drive Link';
                projectAttachmentDisplay.appendChild(a);
            } else {
                projectAttachmentDisplay.textContent = '';
            }
        }

        if (addProjectLink) addProjectLink.style.display = 'none';
        if (projectEditToggle) projectEditToggle.textContent = 'Edit project';
    } else {
        if (projectEntryDisplay) projectEntryDisplay.style.display = 'none';
        if (addProjectLink) addProjectLink.style.display = 'flex';
        if (projectEditToggle) projectEditToggle.textContent = 'Add project';
    }

    // --- CAREER PROFILE ---
    const setCareerValue = (id, value, fallback) => {
        const el = document.getElementById(id);
        if (!el) return;
        const safeVal = (value || '').toString().trim();
        el.textContent = safeVal || fallback;
        el.style.color = safeVal ? 'var(--p2-text)' : 'var(--p2-blue)';
    };

    // Map job_preference value to display text
    const jobPortalMap = {
        'industrial': 'MSC Industrial Training Program',
        'articleship': 'Articleship',
        'fresher_fresher': 'CA Fresher (Fresher)',
        'fresher_experienced': 'Experienced CA',
        'semi_fresher': 'Semi Qualified (Fresher)',
        'semi_experienced': 'Semi Qualified (Experienced)'
    };
    const jobPrefValue = (d.job_preference || '').trim();
    const jobPortalDisplay = jobPortalMap[jobPrefValue] || '';
    setCareerValue('career-job-portal', jobPortalDisplay, 'Add default portal');

    setCareerValue('career-preferred-location', d.preferred_locations, 'Add preferred locations');
    setCareerValue('career-relocation', d.relocation_preference, 'Add relocation preference');
    setCareerValue('career-preferred-domains', d.preferred_domains, 'Add preferred domains');
    setCareerValue('career-preferred-industries', d.preferred_industries, 'Add preferred industries');
    setCareerValue('career-preferred-company-type', d.preferred_company_type || d.preferred_firm_type, 'Add company type');

    // --- ACHIEVEMENTS ---
    const achDisplay = document.getElementById('achievements-display');
    if (achDisplay) {
        const achFields = [
            ['achievement_air', 'AIR / Academic Rank'],
            ['achievement_scholarships', 'Scholarships'],
            ['achievement_awards', 'Awards & Recognition'],
            ['achievement_leadership', 'Leadership'],
            ['achievement_positions', 'Positions of Responsibility'],
            ['achievement_key', 'Key Achievements'],
            ['achievement_extracurricular', 'Extracurricular'],
        ];
        const filledAch = achFields.filter(([k]) => (d[k] || '').trim());
        if (filledAch.length) {
            achDisplay.style.display = '';
            achDisplay.innerHTML = '';
            const list = document.createElement('div');
            list.style.cssText = 'display:flex;flex-direction:column;gap:0.4rem;';
            filledAch.forEach(([k, label]) => {
                const row = document.createElement('div');
                row.style.cssText = 'font-size:0.88rem;line-height:1.4;';
                const lbl = document.createElement('span');
                lbl.style.cssText = 'font-weight:600;color:#555;margin-right:0.3em;';
                lbl.textContent = label + ':';
                const val = document.createElement('span');
                val.style.color = 'var(--p2-text,#1A1A1A)';
                val.textContent = (d[k] || '').trim();
                row.appendChild(lbl);
                row.appendChild(val);
                list.appendChild(row);
            });
            achDisplay.appendChild(list);
        } else {
            achDisplay.style.display = 'none';
        }
    }

    // --- KEY SKILLS ---
    const keySkillsVal = (d.key_skills || '').trim();
    const keySkillsEntry = document.getElementById('key-skills-entry-display');
    const keySkillsTextDisplay = document.getElementById('key-skills-text-display');
    const keySkillsBoost = document.getElementById('skillsBoost');
    const keySkillsEditToggle = document.getElementById('keySkillsEditToggle');
    if (keySkillsVal) {
        if (keySkillsEntry) keySkillsEntry.style.display = 'block';
        if (keySkillsTextDisplay) keySkillsTextDisplay.textContent = keySkillsVal;
        if (keySkillsBoost) keySkillsBoost.style.display = 'none';
        if (keySkillsEditToggle) keySkillsEditToggle.textContent = 'Edit key skills';
    } else {
        if (keySkillsEntry) keySkillsEntry.style.display = 'none';
        if (keySkillsBoost) keySkillsBoost.style.display = 'inline-block';
        if (keySkillsEditToggle) keySkillsEditToggle.textContent = 'Add key skills';
    }
}

// ============================================
// INIT
// ============================================
document.addEventListener('DOMContentLoaded', async () => {
    const user = await checkAuth();
    if (!user) return;
    if (profileForm) profileForm.setAttribute('novalidate', 'novalidate');

    document.getElementById('email').value = user.email;
    attachEntryRemoveButtons();

    // ----- Job Preference Logic -----
    const jobPrefSelect = document.getElementById('job_preference');
    const artCompGroup = document.getElementById('articleship_completion_date_group');
    const ctcGroup = document.getElementById('current_ctc_group');

    // CA Final Groups handling
    function handleJobPrefChange() {
        const v = jobPrefSelect.value;
        applyPortalSections(v);
        if (artCompGroup) artCompGroup.style.display = 'none';
        if (ctcGroup) ctcGroup.style.display = 'none';

        if (v === 'industrial') {
            if (artCompGroup) artCompGroup.style.display = 'block';
        }
        if (['fresher_experienced', 'semi_experienced'].includes(v)) {
            if (ctcGroup) ctcGroup.style.display = 'block';
        }

        // Apply CA Final logic based on job preference
        const isAppearingStudent = ['articleship', 'industrial', 'semi_fresher', 'semi_experienced'].includes(v);
        document.querySelectorAll('.ca_final_cleared_fields').forEach(el => {
            if (el.classList.contains('attempts-count-group')) {
                const typeDropdown = document.getElementById('ca_final_attempts_type');
                if (!isAppearingStudent && typeDropdown && typeDropdown.value === 'Other') {
                    el.style.display = 'flex'; // Restore if 'Other'
                } else {
                    el.style.display = 'none';
                }
            } else {
                el.style.display = isAppearingStudent ? 'none' : 'flex';
            }
        });
        document.querySelectorAll('.ca_final_appearance_fields').forEach(el => {
            el.style.display = isAppearingStudent ? 'flex' : 'none';
        });
    }
    if (jobPrefSelect) jobPrefSelect.addEventListener('change', handleJobPrefChange);

    // ----- Notice Period Logic -----
    const noticeSelect = document.getElementById('notice_period');
    const personalJoiningGroup = document.getElementById('earliest_joining_date_group');
    function handleNoticePeriodChange() {
        if (noticeSelect && personalJoiningGroup) {
            const val = noticeSelect.value;
            if (val && val !== 'Immediate Joiner') {
                personalJoiningGroup.style.display = 'block';
            } else {
                personalJoiningGroup.style.display = 'none';
            }
        }
    }
    if (noticeSelect) noticeSelect.addEventListener('change', handleNoticePeriodChange);

    // ----- Domain Other — triggered by chip click, not change event on hidden input -----
    const artDomainChips = document.getElementById('art_domain_chips');
    const domainOtherGroup = document.getElementById('articleship_domain_other_group');
    if (artDomainChips && domainOtherGroup) {
        artDomainChips.addEventListener('click', () => {
            const otherChk = artDomainChips.querySelector('input[value="Other"]');
            domainOtherGroup.style.display = (otherChk && otherChk.checked) ? 'block' : 'none';
        });
    }

    // ----- Articleship "Currently working here" toggle -----
    (function () {
        const chk = document.getElementById('articleship_currently_working');
        const wrap = document.getElementById('art_completion_date_wrap');
        const hidden = document.getElementById('articleship_is_current');
        const yearSel = document.getElementById('articleship_end_year');
        const monthSel = document.getElementById('articleship_end_month');
        if (!chk || !wrap || !hidden) return;

        function applyCurrentState(isCurrent) {
            wrap.style.display = isCurrent ? 'none' : 'flex';
            if (yearSel) yearSel.disabled = isCurrent;
            if (monthSel) monthSel.disabled = isCurrent;
            hidden.value = isCurrent ? 'Yes' : '';
            if (isCurrent) {
                if (yearSel) yearSel.value = '';
                if (monthSel) monthSel.value = '';
            }
        }

        chk.addEventListener('change', () => applyCurrentState(chk.checked));
    })();

    // ----- Populate Years -----
    const currentYear = new Date().getFullYear();
    document.querySelectorAll('.populate-past-years').forEach(sel => {
        for (let y = currentYear + 1; y >= 1990; y--) {
            const opt = document.createElement('option');
            opt.value = opt.textContent = y;
            sel.appendChild(opt);
        }
    });
    document.querySelectorAll('.populate-future-years').forEach(sel => {
        for (let y = currentYear; y <= currentYear + 10; y++) {
            const opt = document.createElement('option');
            opt.value = opt.textContent = y;
            sel.appendChild(opt);
        }
    });

    // ----- Attempts Dropdown Logic -----
    document.querySelectorAll('.attempts-dropdown').forEach(sel => {
        sel.addEventListener('change', (e) => {
            const targetId = e.target.getAttribute('data-target');
            const targetEl = document.getElementById(targetId);
            if (targetEl) {
                const isOther = e.target.value === 'Other';
                targetEl.style.display = isOther ? 'flex' : 'none';
                if (!isOther) {
                    // Clear hidden count input so min="1" constraint doesn't block form save
                    const countInput = targetEl.querySelector('input[type="number"]');
                    if (countInput) countInput.value = '';
                }
            }
        });
    });

    // ----- AIR fields: show only when Performance = "All India Rank Holder" -----
    [['ca_final_performance', 'ca_final_air_group'], ['ca_inter_performance', 'ca_inter_air_group']].forEach(([perfId, groupId]) => {
        const perfSel = document.getElementById(perfId);
        const airGroup = document.getElementById(groupId);
        if (!perfSel || !airGroup) return;
        const toggle = () => { airGroup.style.display = perfSel.value === 'All India Rank Holder' ? '' : 'none'; };
        perfSel.addEventListener('change', toggle);
        toggle();
    });

    // ----- Populate Employment Form Field Options -----
    const exp_years = document.getElementById('emp_exp_years');
    if (exp_years) {
        for (let i = 0; i <= 30; i++) {
            let opt = document.createElement('option');
            opt.value = i + (i === 1 ? ' Year' : ' Years');
            opt.textContent = i + (i === 1 ? ' Year' : ' Years');
            exp_years.appendChild(opt);
        }
    }
    const exp_months = document.getElementById('emp_exp_months');
    if (exp_months) {
        for (let i = 0; i <= 11; i++) {
            let opt = document.createElement('option');
            opt.value = i + (i === 1 ? ' Month' : ' Months');
            opt.textContent = i + (i === 1 ? ' Month' : ' Months');
            exp_months.appendChild(opt);
        }
    }

    // Employment Chips Selection
    const empChips = document.querySelectorAll('#emp_type_chips .p2-chip');
    empChips.forEach(chip => {
        chip.addEventListener('click', function (e) {
            e.preventDefault();
            empChips.forEach(c => c.classList.remove('selected'));
            this.classList.add('selected');
            const radio = this.querySelector('input[type="radio"]');
            if (radio) radio.checked = true;
        });
    });

    // Skills Tags Listeners
    const skillsInput = document.getElementById('skills_input');
    const skillsContainer = document.getElementById('skills_container');
    if (skillsInput) {
        skillsInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                const raw = this.value.trim().replace(/,$/, '');
                raw.split(',').forEach(s => { const t = s.trim(); if (t && !skillsList.includes(t)) skillsList.push(t); });
                renderSkills();
                this.value = '';
            } else if (e.key === 'Backspace' && this.value === '' && skillsList.length > 0) {
                skillsList.pop();
                renderSkills();
            }
        });

        skillsInput.addEventListener('blur', function () {
            const raw = this.value.trim().replace(/,$/, '');
            if (raw) {
                raw.split(',').forEach(s => { const t = s.trim(); if (t && !skillsList.includes(t)) skillsList.push(t); });
                renderSkills();
            }
            this.value = '';
        });

        if (skillsContainer) {
            skillsContainer.addEventListener('click', () => skillsInput.focus());
        }
    }

    // Key Skills Tags Listeners
    const keySkillsInput = document.getElementById('key_skills_input');
    const keySkillsContainer = document.getElementById('key_skills_container');
    if (keySkillsInput) {
        keySkillsInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                const raw = this.value.trim().replace(/,$/, '');
                raw.split(',').forEach(s => { const t = s.trim(); if (t && !keySkillsList.includes(t)) keySkillsList.push(t); });
                renderKeySkills();
                this.value = '';
            } else if (e.key === 'Backspace' && this.value === '' && keySkillsList.length > 0) {
                keySkillsList.pop();
                renderKeySkills();
            }
        });

        keySkillsInput.addEventListener('blur', function () {
            const raw = this.value.trim().replace(/,$/, '');
            if (raw) {
                raw.split(',').forEach(s => { const t = s.trim(); if (t && !keySkillsList.includes(t)) keySkillsList.push(t); });
                renderKeySkills();
            }
            this.value = '';
        });

        if (keySkillsContainer) {
            keySkillsContainer.addEventListener('click', () => keySkillsInput.focus());
        }
    }

    // Personal Details: dynamic language editor
    const languagesHiddenInput = document.getElementById('languages_json');
    const langEditorRows = document.getElementById('lang-editor-rows');
    const addLanguageRowBtn = document.getElementById('addLanguageRowBtn');
    let personalLanguages = [];

    function parseLanguages(raw) {
        return (raw || '')
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
            .map(item => {
                const parts = item.split('|').map(p => p.trim());
                return {
                    language: parts[0] || '',
                    proficiency: parts[1] || 'Beginner',
                    read: parts[2] === '1',
                    write: parts[3] === '1',
                    speak: parts[4] === '1'
                };
            })
            .filter(r => r.language);
    }

    function serializeLanguages(rows) {
        return rows
            .filter(r => (r.language || '').trim())
            .map(r => `${r.language.trim()}|${r.proficiency || 'Beginner'}|${r.read ? '1' : '0'}|${r.write ? '1' : '0'}|${r.speak ? '1' : '0'}`)
            .join(', ');
    }

    function renderLanguageRows() {
        if (!langEditorRows) return;
        if (!personalLanguages.length) {
            personalLanguages = [{ language: '', proficiency: 'Beginner', read: false, write: false, speak: false }];
        }

        langEditorRows.innerHTML = personalLanguages.map((r, idx) => `
            <div class="p2-lang-editor-row" data-index="${idx}">
                <input type="text" class="lang-name" value="${r.language || ''}" placeholder="e.g., English">
                <select class="lang-prof">
                    <option value="Beginner" ${r.proficiency === 'Beginner' ? 'selected' : ''}>Beginner</option>
                    <option value="Intermediate" ${r.proficiency === 'Intermediate' ? 'selected' : ''}>Intermediate</option>
                    <option value="Expert" ${r.proficiency === 'Expert' ? 'selected' : ''}>Expert</option>
                </select>
                <label class="lang-check-wrap"><input type="checkbox" class="lang-read" ${r.read ? 'checked' : ''}></label>
                <label class="lang-check-wrap"><input type="checkbox" class="lang-write" ${r.write ? 'checked' : ''}></label>
                <label class="lang-check-wrap"><input type="checkbox" class="lang-speak" ${r.speak ? 'checked' : ''}></label>
                <button type="button" class="lang-remove" data-remove-index="${idx}" aria-label="Remove language"><i class="fas fa-times"></i></button>
            </div>
        `).join('');

        if (languagesHiddenInput) {
            languagesHiddenInput.value = serializeLanguages(personalLanguages);
        }
    }

    function loadLanguageRowsFromHidden() {
        if (!languagesHiddenInput) return;
        const parsed = parseLanguages(languagesHiddenInput.value || '');
        personalLanguages = parsed.length ? parsed : [{ language: '', proficiency: 'Beginner', read: false, write: false, speak: false }];
        renderLanguageRows();
    }

    if (langEditorRows) {
        langEditorRows.addEventListener('input', (e) => {
            const row = e.target.closest('.p2-lang-editor-row');
            if (!row) return;
            const idx = Number(row.getAttribute('data-index'));
            if (!personalLanguages[idx]) return;
            personalLanguages[idx].language = row.querySelector('.lang-name')?.value || '';
            personalLanguages[idx].proficiency = row.querySelector('.lang-prof')?.value || 'Beginner';
            personalLanguages[idx].read = !!row.querySelector('.lang-read')?.checked;
            personalLanguages[idx].write = !!row.querySelector('.lang-write')?.checked;
            personalLanguages[idx].speak = !!row.querySelector('.lang-speak')?.checked;
            if (languagesHiddenInput) languagesHiddenInput.value = serializeLanguages(personalLanguages);
        });

        langEditorRows.addEventListener('change', (e) => {
            const row = e.target.closest('.p2-lang-editor-row');
            if (!row) return;
            const idx = Number(row.getAttribute('data-index'));
            if (!personalLanguages[idx]) return;
            personalLanguages[idx].language = row.querySelector('.lang-name')?.value || '';
            personalLanguages[idx].proficiency = row.querySelector('.lang-prof')?.value || 'Beginner';
            personalLanguages[idx].read = !!row.querySelector('.lang-read')?.checked;
            personalLanguages[idx].write = !!row.querySelector('.lang-write')?.checked;
            personalLanguages[idx].speak = !!row.querySelector('.lang-speak')?.checked;
            if (languagesHiddenInput) languagesHiddenInput.value = serializeLanguages(personalLanguages);
        });

        langEditorRows.addEventListener('click', (e) => {
            const removeBtn = e.target.closest('.lang-remove[data-remove-index]');
            if (!removeBtn) return;
            const idx = Number(removeBtn.getAttribute('data-remove-index'));
            personalLanguages.splice(idx, 1);
            renderLanguageRows();
        });
    }

    if (addLanguageRowBtn) {
        addLanguageRowBtn.addEventListener('click', () => {
            personalLanguages.push({ language: '', proficiency: 'Beginner', read: false, write: false, speak: false });
            renderLanguageRows();
        });
    }

    // ----- Chip multi-select init -----
    initChipMultiSelect('addl_qual_chips', 'additional_qualifications');
    document.getElementById('addl_qual_chips')?.addEventListener('click', () => renderQualDetails());
    initChipMultiSelect('art_client_industries_chips', 'articleship_client_industries');
    initChipMultiSelect('art_domain_chips', 'articleship_domain');
    initChipMultiSelect('preferred_domains_chips', 'preferred_domains');
    initChipMultiSelect('preferred_domains_industrial_chips', 'preferred_domains');
    initChipMultiSelect('preferred_industries_chips', 'preferred_industries');
    initChipMultiSelect('preferred_industries_industrial_chips', 'preferred_industries');
    initChipMultiSelect('preferred_industries_articleship_chips', 'preferred_industries');
    initChipMultiSelect('preferred_firm_type_chips', 'preferred_firm_type');
    initChipMultiSelect('preferred_company_type_chips', 'preferred_company_type');
    initChipMultiSelect('emp_domain_chips', 'emp_domain');
    initChipMultiSelect('prev_emp_domain_chips', 'prev_emp_domain');

    // Restore on profile load handled below in loadProfile().then()

    // ----- Load profile + wizard -----
    loadProfile().then(d => {
        WZ.init(d, currentLookingFor);
        // Restore chip multi-selects from saved profile
        if (d) {
            restoreChipMultiSelect('addl_qual_chips', 'additional_qualifications');
            renderQualDetails(true);
            restoreChipMultiSelect('art_client_industries_chips', 'articleship_client_industries');
            restoreChipMultiSelect('art_domain_chips', 'articleship_domain');
            restoreChipMultiSelect('preferred_domains_chips', 'preferred_domains');
            restoreChipMultiSelect('preferred_industries_chips', 'preferred_industries');
            restoreChipMultiSelect('preferred_industries_industrial_chips', 'preferred_industries');
            restoreChipMultiSelect('preferred_industries_articleship_chips', 'preferred_industries');
            restoreChipMultiSelect('preferred_firm_type_chips', 'preferred_firm_type');
            restoreChipMultiSelect('preferred_company_type_chips', 'preferred_company_type');
            restoreChipMultiSelect('emp_domain_chips', 'emp_domain');
            restoreChipMultiSelect('prev_emp_domain_chips', 'prev_emp_domain');
        }
        // Pre-fill skills on load if existing
        if (d && d.emp_skills_hidden) {
            let loadedSkills = d.emp_skills_hidden.split(',').map(s => s.trim()).filter(Boolean);
            if (loadedSkills.length > 0) {
                skillsList = loadedSkills;
                renderSkills();
            }
        }
        if (d && d.key_skills) {
            let loadedKeySkills = d.key_skills.split(',').map(s => s.trim()).filter(Boolean);
            if (loadedKeySkills.length > 0) {
                keySkillsList = loadedKeySkills;
                renderKeySkills();
            }
        }
        const projectDetailsInput = document.getElementById('project_details');
        const projectDetailsLeft = document.getElementById('project-details-left');
        if (projectDetailsInput && projectDetailsLeft) {
            const left = 1000 - (projectDetailsInput.value || '').length;
            projectDetailsLeft.textContent = `${Math.max(0, left)}`;
        }
        const summaryInput = document.getElementById('profile_summary');
        const summaryLeft = document.getElementById('summary-left');
        if (summaryInput && summaryLeft) {
            const left = 1000 - (summaryInput.value || '').length;
            summaryLeft.textContent = `${Math.max(0, left)}`;
        }
        loadLanguageRowsFromHidden();
        // Deep link from the AI Apply popup (?section=...&form=...): jump to the first missing detail.
        const deepLink = new URLSearchParams(window.location.search);
        const deepLinkSection = deepLink.get('section');
        if (deepLinkSection) {
            window.setTimeout(() => navigateToMissingDetail(deepLinkSection, deepLink.get('form') || ''), 400);
        }
        // No mobile number yet: ask once, but not over the wizard (it asks too) or the section a link just opened.
        primePhoneStep({ session: { user: currentUser }, supabaseClient, onSaved: showSavedPhone });
        const wizardOpen = document.getElementById('profile-wizard')?.style.display !== 'none';
        if (!wizardOpen && !deepLinkSection) askPhoneOnce();
    });

    // ----- File uploads -----
    ['resume', 'cover_letter'].forEach(type => {
        const config = fileConfig[type];
        if (!config) return;

        if (config.input) {
            config.input.addEventListener('change', (e) => handleFile(e.target.files[0], type));
        }

        if (config.dropZone) {
            ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(ev => {
                config.dropZone.addEventListener(ev, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (['dragenter', 'dragover'].includes(ev)) config.dropZone.classList.add('hover');
                    else config.dropZone.classList.remove('hover');
                }, false);
            });
            config.dropZone.addEventListener('drop', (e) => handleFile(e.dataTransfer.files[0], type));
        }
    });

    // Remove file buttons
    document.body.addEventListener('click', (e) => {
        const btn = e.target.closest('.p2-remove-file');
        if (btn && btn.getAttribute('data-target')) {
            if (btn.getAttribute('data-target') === 'resume') resumeRemovedInTab = true;
            hideFileDisplay(btn.getAttribute('data-target'));
            refreshHeader();
        }
    });

    // View resume button
    const viewResumeBtn = document.getElementById('viewResumeBtn');
    if (viewResumeBtn) viewResumeBtn.addEventListener('click', openResumePreview);

    // Zoom resume buttons
    const zoomInBtn = document.getElementById('resumeViewerZoomIn');
    if (zoomInBtn) zoomInBtn.addEventListener('click', () => zoomResume('in'));

    const zoomOutBtn = document.getElementById('resumeViewerZoomOut');
    if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => zoomResume('out'));

    // Close resume viewer
    const resumeViewerClose = document.getElementById('resumeViewerClose');
    if (resumeViewerClose) resumeViewerClose.addEventListener('click', closeResumePreview);

    // Close on overlay click
    const resumeViewerModal = document.getElementById('resumeViewerModal');
    if (resumeViewerModal) {
        resumeViewerModal.addEventListener('click', (e) => {
            if (e.target === resumeViewerModal) closeResumePreview();
        });
    }

    // Close on Escape
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            const modal = document.getElementById('resumeViewerModal');
            if (modal && modal.style.display !== 'none') closeResumePreview();
        }
    });

    // Saved-entry remove (X) buttons
    document.body.addEventListener('click', (e) => {
        const removeBtn = e.target.closest('.p2-entry-remove');
        if (!removeBtn) return;
        e.preventDefault();
        clearEntryData(removeBtn.getAttribute('data-entry-id'));
    });

    // Project attachment tab toggle
    const projAttachFileBtn = document.getElementById('proj-attach-file-btn');
    const projAttachLinkBtn = document.getElementById('proj-attach-link-btn');
    if (projAttachFileBtn) {
        projAttachFileBtn.addEventListener('click', () => {
            const driveInput = document.getElementById('project_drive_link');
            if (driveInput) driveInput.value = '';
            setProjectAttachTab('file');
            refreshHeader();
        });
    }
    if (projAttachLinkBtn) {
        projAttachLinkBtn.addEventListener('click', () => {
            hideProjectFileDisplay();
            setProjectAttachTab('link');
            refreshHeader();
        });
    }

    // Project attachment selection
    const projectAttachmentInput = document.getElementById('project_attachment');
    const projectFileRemoveBtn = document.getElementById('project-file-remove');
    if (projectAttachmentInput) {
        projectAttachmentInput.addEventListener('change', (e) => {
            const f = e.target.files && e.target.files[0];
            if (f) showProjectFileDisplay(f.name);
            else hideProjectFileDisplay();
            refreshHeader();
        });
    }
    if (projectFileRemoveBtn) {
        projectFileRemoveBtn.addEventListener('click', () => {
            hideProjectFileDisplay();
            refreshHeader();
        });
    }

    // Drive link change → refresh display
    const projectDriveLinkInput = document.getElementById('project_drive_link');
    if (projectDriveLinkInput) {
        projectDriveLinkInput.addEventListener('input', refreshHeader);
    }

    // Project details character counter
    const projectDetailsInput = document.getElementById('project_details');
    const projectDetailsLeft = document.getElementById('project-details-left');
    function updateProjectCharCount() {
        if (!projectDetailsInput || !projectDetailsLeft) return;
        const left = 1000 - (projectDetailsInput.value || '').length;
        projectDetailsLeft.textContent = `${Math.max(0, left)}`;
    }
    if (projectDetailsInput) {
        projectDetailsInput.addEventListener('input', updateProjectCharCount);
        updateProjectCharCount();
    }

    // Profile summary character counter + sync headline field
    const profileSummaryInput = document.getElementById('profile_summary');
    const summaryLeft = document.getElementById('summary-left');
    const headlineHidden = document.getElementById('headline');
    function updateSummaryCharCount() {
        if (!profileSummaryInput || !summaryLeft) return;
        const left = 1000 - (profileSummaryInput.value || '').length;
        summaryLeft.textContent = `${Math.max(0, left)}`;
        if (headlineHidden) headlineHidden.value = (profileSummaryInput.value || '').trim();
    }
    if (profileSummaryInput) {
        profileSummaryInput.addEventListener('input', updateSummaryCharCount);
        updateSummaryCharCount();
    }

    // ----- Collapsible card sections -----
    // Helper: toggle a form section (now acting as Modals)
    function toggleForm(targetId) {
        const target = document.getElementById(targetId);
        if (!target) return;

        // Close all other forms to ensure only one modal is active
        document.querySelectorAll('.p2-card-form:not(.collapsed)').forEach(f => {
            if (f.id !== targetId) f.classList.add('collapsed');
        });

        target.classList.toggle('collapsed');

        const backdrop = document.getElementById('p2_global_backdrop');
        if (!target.classList.contains('collapsed')) {
            document.body.classList.add('p2-modal-open');
            if (backdrop) backdrop.style.display = 'block';
        } else {
            document.body.classList.remove('p2-modal-open');
            if (backdrop) backdrop.style.display = 'none';
        }
    }

    function ensureModalControls() {
        document.querySelectorAll('.p2-card-form').forEach(form => {
            if (!form.id) return;

            // Top-right close button (X)
            if (!form.querySelector('.p2-modal-close')) {
                const closeBtn = document.createElement('button');
                closeBtn.type = 'button';
                closeBtn.className = 'p2-modal-close';
                closeBtn.setAttribute('data-close', form.id);
                closeBtn.setAttribute('aria-label', 'Close');
                closeBtn.innerHTML = '<i class="fas fa-times"></i>';
                form.appendChild(closeBtn);
            }

            // Ensure inline actions with Cancel + Save
            let actions = form.querySelector('.p2-inline-actions');
            if (!actions) {
                actions = document.createElement('div');
                actions.className = 'p2-inline-actions';
                form.appendChild(actions);
            }

            if (!actions.querySelector('.p2-inline-cancel[data-close]')) {
                const cancelBtn = document.createElement('button');
                cancelBtn.type = 'button';
                cancelBtn.className = 'p2-inline-cancel';
                cancelBtn.setAttribute('data-close', form.id);
                cancelBtn.textContent = 'Cancel';
                actions.appendChild(cancelBtn);
            }

            if (!actions.querySelector('.p2-inline-save[data-save]') && !actions.querySelector('.p2-btn-save')) {
                const saveBtn = document.createElement('button');
                saveBtn.type = 'button';
                saveBtn.className = 'p2-inline-save';
                saveBtn.setAttribute('data-save', form.id);
                saveBtn.textContent = 'Save';
                actions.appendChild(saveBtn);
            } else if (actions.querySelector('.p2-btn-save') && !actions.querySelector('.p2-btn-save[data-save]')) {
                const existingSave = actions.querySelector('.p2-btn-save');
                existingSave.setAttribute('data-save', form.id);
            }
        });
    }

    function openFormIfCollapsed(targetId) {
        const target = document.getElementById(targetId);
        if (target && target.classList.contains('collapsed')) {
            toggleForm(targetId);
        }
    }

    function isHiddenByAncestor(element) {
        if (!element) return true;
        for (let node = element; node && node !== document.documentElement; node = node.parentElement) {
            const style = window.getComputedStyle(node);
            if (style.display === 'none' || style.visibility === 'hidden') return true;
        }
        return false;
    }

    function navigateToMissingDetail(sectionId, formId) {
        const sectionEl = sectionId ? document.getElementById(sectionId) : null;
        if (!sectionEl || isHiddenByAncestor(sectionEl)) return;

        const formEl = formId ? document.getElementById(formId) : null;
        const formSection = formEl?.closest('section');
        const canOpenForm = Boolean(
            formEl &&
            formSection === sectionEl &&
            formEl.style.display !== 'none'
        );

        if (canOpenForm) openFormIfCollapsed(formId);
        window.history.replaceState(null, '', `#${sectionId}`);
        window.setTimeout(() => {
            sectionEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, canOpenForm ? 120 : 0);
    }

    // Delegated click on missing-item rows — navigate to the relevant section/form
    const missingListEl = document.getElementById('missingList');
    if (missingListEl) {
        missingListEl.addEventListener('click', e => {
            const row = e.target.closest('.p2-missing-row');
            if (!row) return;
            navigateToMissingDetail(row.dataset.section, row.dataset.form);
        });
    }

    const missingCtaEl = document.getElementById('missingCta');
    if (missingCtaEl) {
        missingCtaEl.addEventListener('click', e => {
            const sectionId = missingCtaEl.dataset.section;
            if (!sectionId) return;
            e.preventDefault();
            navigateToMissingDetail(sectionId, missingCtaEl.dataset.form || '');
        });
    }

    function normalizeUrlField(input) {
        if (!input) return;
        const raw = (input.value || '').trim();
        if (!raw) return;
        if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(raw)) {
            input.value = raw;
            return;
        }
        // Allow users to type domain-only URLs and normalize before validity checks.
        if (/^[\w.-]+\.[a-z]{2,}([\/?#].*)?$/i.test(raw)) {
            input.value = `https://${raw}`;
            return;
        }
        input.value = raw;
    }

    function findFirstInvalidControl() {
        normalizeUrlField(document.getElementById('linkedin_url'));
        normalizeUrlField(document.getElementById('cert_url'));

        const controls = Array.from(profileForm.elements).filter((el) =>
            el &&
            typeof el.checkValidity === 'function' &&
            !el.disabled &&
            !!el.name
        );
        return controls.find((el) => {
            if (el.checkValidity()) return false;
            // A hidden, non-required control (e.g. a collapsed education modal's optional
            // number field left at a stale value that violates min/max) must never hijack
            // Save. Only surface it if it's actually required or currently visible.
            if (!el.required && el.offsetParent === null) return false;
            return true;
        }) || null;
    }

    function revealInvalidControl(control) {
        const parentForm = control.closest('.p2-card-form');
        if (parentForm && parentForm.classList.contains('collapsed')) {
            openFormIfCollapsed(parentForm.id);
        }
        setTimeout(() => {
            control.focus({ preventScroll: false });
            if (typeof control.reportValidity === 'function') control.reportValidity();
        }, 0);
    }

    ensureModalControls();

    // Header card-actions (top-right "Add education" / "Add employment" etc.)
    document.querySelectorAll('.p2-card-action[data-toggle]').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            toggleForm(link.getAttribute('data-toggle'));
        });
    });

    // Header profile edit pen
    document.querySelectorAll('.p2-edit-pen[data-toggle]').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            toggleForm(link.getAttribute('data-toggle'));
        });
    });

    // Add-links ("+ Add CA qualification", "+ Add graduation", etc.)
    document.querySelectorAll('.p2-add-link[data-toggle]').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            toggleForm(link.getAttribute('data-toggle'));
        });
    });

    // Entry edit pencils
    document.querySelectorAll('.p2-entry-edit[data-toggle]').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            openFormIfCollapsed(link.getAttribute('data-toggle'));
        });
    });

    // Career/Personal saved-content area should also open the related edit modal.
    document.querySelectorAll('.p2-display-clickable[data-toggle]').forEach(display => {
        display.addEventListener('click', (e) => {
            if (e.target.closest('a, button, input, select, textarea, label')) return;
            openFormIfCollapsed(display.getAttribute('data-toggle'));
        });
        display.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            openFormIfCollapsed(display.getAttribute('data-toggle'));
        });
    });

    // Cancel buttons
    document.querySelectorAll('.p2-inline-cancel[data-close]').forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-close');
            const target = document.getElementById(targetId);
            if (target && !target.classList.contains('collapsed')) {
                toggleForm(targetId); // Re-use toggle logic to handle backdrop correctly
            }
            // Refresh displays after closing
            refreshHeader();
        });
    });

    // Modal top-right X close
    document.body.addEventListener('click', (e) => {
        const closeBtn = e.target.closest('.p2-modal-close[data-close]');
        if (!closeBtn) return;
        const targetId = closeBtn.getAttribute('data-close');
        const target = document.getElementById(targetId);
        if (target && !target.classList.contains('collapsed')) {
            toggleForm(targetId);
        }
        refreshHeader();
    });

    // Modal Save buttons (persist the edited section before closing the popup)
    document.body.addEventListener('click', async (e) => {
        const saveActionBtn = e.target.closest('.p2-inline-save[data-save], .p2-btn-save[data-save]');
        if (!saveActionBtn) return;
        const targetId = saveActionBtn.getAttribute('data-save');
        const target = document.getElementById(targetId);

        if (validateSchoolEducationForm(target)) return;

        saveActionBtn.disabled = true;
        try {
            await persistCurrentProfileSnapshot();
            showToast('Profile section saved successfully!', 'success', 5000);
        } catch (error) {
            console.error(error);
            showToast('Could not save this profile section. Please try again.', 'error', 8000);
            saveActionBtn.disabled = false;
            return;
        }

        if (target && !target.classList.contains('collapsed')) {
            toggleForm(targetId);
        }
        saveActionBtn.disabled = false;
        refreshHeader();
    });

    // Close modal when clicking the global backdrop
    const backdrop = document.getElementById('p2_global_backdrop');
    if (backdrop) {
        backdrop.addEventListener('click', () => {
            document.querySelectorAll('.p2-card-form:not(.collapsed)').forEach(f => {
                f.classList.add('collapsed');
            });
            document.body.classList.remove('p2-modal-open');
            backdrop.style.display = 'none';
            refreshHeader();
        });
    }

    document.querySelectorAll('#class10_score_type, #class12_score_type').forEach(select => {
        select.addEventListener('change', () => {
            const prefix = select.id.startsWith('class12') ? 'class12' : 'class10';
            const scaleRow = document.getElementById(`${prefix}_cgpa_scale_row`);
            const scale = document.getElementById(`${prefix}_cgpa_scale`);
            const isCgpa = select.value === 'cgpa';
            if (scaleRow) scaleRow.style.display = isCgpa ? '' : 'none';
            if (scale) {
                scale.required = isCgpa;
                if (isCgpa && !scale.value) scale.value = '10';
                if (!isCgpa) scale.value = '';
            }
            const score = document.getElementById(`${prefix}_percentage`);
            if (score) score.placeholder = isCgpa ? 'e.g., 8.6' : 'e.g., 92';
        });
        select.dispatchEvent(new Event('change'));
    });

    // ----- Save -----
    profileForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const invalidControl = findFirstInvalidControl();
        if (invalidControl) {
            revealInvalidControl(invalidControl);
            return;
        }
        await handleSave(e);
    });

    // ----- Menu (shared) -----
    const menuButton = document.getElementById('menuButton');
    const expandedMenu = document.getElementById('expandedMenu');
    const menuCloseBtn = document.getElementById('menuCloseBtn');
    const authButtonsContainer = document.querySelector('.auth-buttons-container');

    if (user) {
        let displayName = '';
        try {
            const pd = JSON.parse(localStorage.getItem('userProfileData') || '{}');
            if (pd.name && pd.name.trim()) displayName = pd.name.trim();
        } catch (e) { }
        if (!displayName && user.user_metadata && user.user_metadata.full_name) {
            displayName = user.user_metadata.full_name;
        }
        if (!displayName) {
            displayName = user.email.split('@')[0];
        }
        const initial = displayName.charAt(0).toUpperCase();
        authButtonsContainer.innerHTML = `<div class="user-profile-container"><div class="user-icon-wrapper"><div class="user-icon" data-email="${user.email}">${initial}</div><div class="user-hover-card"><div class="user-hover-content"><p class="user-email">${displayName}</p><a href="/profile.html" class="profile-link-btn">Edit Profile</a><button id="logoutBtn" class="logout-btn">Logout</button></div></div></div></div>`;

        const userIconWrapper = authButtonsContainer.querySelector('.user-icon-wrapper');
        const userHoverCard = authButtonsContainer.querySelector('.user-hover-card');
        if (userIconWrapper && userHoverCard) {
            userIconWrapper.addEventListener('click', (event) => {
                event.stopPropagation();
                userHoverCard.classList.toggle('show');
            });
        }

        document.getElementById('logoutBtn').addEventListener('click', async () => {
            cvInMemory = null; // an upload still on its way then writes nothing into the next student's browser
            await supabaseClient.auth.signOut();
            localStorage.clear();
            window.location.href = '/login.html';
        });
    }

    menuButton.addEventListener('click', () => expandedMenu.classList.add('active'));
    menuCloseBtn.addEventListener('click', () => expandedMenu.classList.remove('active'));

    // ----- DPDP Consent Initialization -----
    await loadConsentStatus();

    // Consent Required Modal — close and scroll to checkbox
    const consentModalAcceptBtn = document.getElementById('consentModalAcceptBtn');
    if (consentModalAcceptBtn) {
        consentModalAcceptBtn.addEventListener('click', () => {
            document.getElementById('consentRequiredModal').style.display = 'none';
            const consentCard = document.getElementById('cvConsentCard');
            if (consentCard) {
                consentCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                consentCard.style.animation = 'p2consentFadeIn 0.5s ease';
                setTimeout(() => consentCard.style.animation = '', 600);
            }
        });
    }

    // Live update privacy card & save consent record when consent checkbox changes
    const cvConsentCheckbox = document.getElementById('cvSharingConsent');
    if (cvConsentCheckbox) {
        cvConsentCheckbox.addEventListener('change', () => {
            if (!cvConsentCheckbox.checked) {
                // Consent withdrawal — save immediately
                saveConsentRecord(false);
                updatePrivacyCard(false);
                const statusText = document.getElementById('consentStatusText');
                if (statusText) statusText.textContent = 'Consent withdrawn';
                showToast('CV sharing consent withdrawn. Your CV will no longer be shared with employers.', 'warning', 8000);
            } else {
                // Consent granted — save immediately
                saveConsentRecord(true);
                updatePrivacyCard(true);
                const statusText = document.getElementById('consentStatusText');
                if (statusText) statusText.textContent = 'Consent given on ' + new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                showToast('CV sharing consent granted.', 'success', 5000);
            }
        });
    }

    // ----- Photo Upload handler -----
    const photoUploadInput = document.getElementById('photoUploadInput');
    if (photoUploadInput) {
        photoUploadInput.addEventListener('change', async (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;

            // Validate size (2MB)
            if (file.size > 2 * 1024 * 1024) {
                showToast('Image file size exceeds the 2MB limit. Please upload a smaller file.', 'error');
                photoUploadInput.value = '';
                return;
            }

            // Validate type
            const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
            if (!allowedTypes.includes(file.type)) {
                showToast('Unsupported file format. Please upload JPEG, PNG, or WebP.', 'error');
                photoUploadInput.value = '';
                return;
            }

            showLoading(true, 'Uploading profile photo...');
            try {
                const { data: { session } } = await supabaseClient.auth.getSession();
                if (!session || !session.access_token) {
                    showToast('Session expired. Please log in again.', 'error');
                    window.location.href = '/login.html';
                    return;
                }

                const formData = new FormData();
                formData.append('image', file);

                const response = await fetch(`${PHOTO_WORKER_URL}/api/upload-photo`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${session.access_token}`
                    },
                    body: formData
                });

                const result = await response.json();
                if (response.ok && result.ok) {
                    showToast('Profile photo updated successfully!', 'success');
                    if (userPhotoBlobUrl) URL.revokeObjectURL(userPhotoBlobUrl);
                    userPhotoBlobUrl = URL.createObjectURL(file);
                    refreshHeader();
                } else {
                    showToast(result.error || 'Failed to upload photo.', 'error');
                }
            } catch (err) {
                console.error(err);
                showToast('Network error while uploading photo.', 'error');
            } finally {
                showLoading(false);
                photoUploadInput.value = '';
            }
        });
    }
});

