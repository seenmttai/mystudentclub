
import { getDaysAgo, getPostedLabel } from './date-utils.js?v=20261118_1';
import { ensureCvAvailable, generateEmailBody, generateFallbackEmail, showResumeRedirectModal, showToast, aiApplyFailMessage } from './ai-helper.js?v=20261213_1';
import { getApplyUrls, openApplyLinks, openQueuedApplyLink } from './apply-links.js';

const supabaseUrl = 'https://auth.mystudentclub.com';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml6c2dnZHRkaWFjeGRzampuY2RxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzg1OTEzNjUsImV4cCI6MjA1NDE2NzM2NX0.FVKBJG-TmXiiYzBDjGIRBM2zg-DYxzNP--WM6q2UMt0';
const supabaseClient = supabase.createClient(supabaseUrl, supabaseKey, { auth: { storageKey: 'sb-izsggdtdiacxdsjjncdq-auth-token' } });

const JOB_TITLE_MAP = {
    "Industrial Training Job Portal": "Industrial Trainee",
    "Fresher Jobs": "CA Fresher",
    "Semi Qualified Jobs": "Semi Qualified Chartered Accountant",
    "Articleship Jobs": "Articleship Trainee"
};

const TABLE_MAP = {
    "industrial": "Industrial Training Job Portal",
    "fresher": "Fresher Jobs",
    "semi": "Semi Qualified Jobs",
    "articleship": "Articleship Jobs"
};

async function init() {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('id');

    let tableParam = params.get('type') || params.get('table');

    setBackLink(tableParam);

    if (!id) {
        showError('No job ID specified.');
        return;
    }

    const tableName = TABLE_MAP[tableParam] || tableParam || "Industrial Training Job Portal";

    try {
        await fetchJobDetails(id, tableName);
    } catch (error) {
        console.error('Error fetching job details:', error);
        showError('Could not load job details. Please try again later.');
    }
}

function setBackLink(type) {
    const backBtn = document.getElementById('backBtn');
    if (!backBtn) return;

    const returnUrls = {
        'industrial': '/ca-industrial-training-jobs.html',
        'fresher': '/ca-fresher-jobs.html',
        'semi': '/semi-qualified-ca-jobs.html',
        'articleship': '/ca-articleship-jobs.html'
    };

    backBtn.href = returnUrls[type] || '/index-new.html';
}

function renderMarkdown(text) {
    if (!text) return '';

    let html = text
        .replace(/^### (.*$)/gim, '<h3>$1</h3>')
        .replace(/^## (.*$)/gim, '<h2>$1</h2>')
        .replace(/^# (.*$)/gim, '<h1>$1</h1>')
        .replace(/\*\*(.*)\*\*/gim, '<strong>$1</strong>')
        .replace(/\*(.*)\*/gim, '<em>$1</em>')
        .replace(/\[([^\[]+)\]\(([^\)]+)\)/gim, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

    html = html.replace(/\n\n/g, '</p><p>');
    html = html.replace(/\n/g, '<br>');
    html = '<p>' + html + '</p>';
    html = html.replace(/<p><\/p>/g, '');

    return html;
}

function copyApplyLink(event) {
    const btn = event.currentTarget;
    const text = btn.getAttribute('data-copy-text');

    if (!text || text === 'N/A') return;

    navigator.clipboard.writeText(text).then(() => {
        const icon = btn.querySelector('i');
        if (icon) icon.className = 'fas fa-check';
        btn.style.color = '#16a34a';
        showToast('Application link copied to clipboard!', 'success');
        setTimeout(() => {
            if (icon) icon.className = 'fas fa-copy';
            btn.style.color = '';
        }, 2000);
    }).catch(err => {
        console.error('Copy failed:', err);
        showToast('Failed to copy. Please copy manually.', 'error');
    });
}

function getPublicJobSelectColumns(tableName) {
    let columns = 'id, Company, Location, Salary, Description, Created_At, Category, application_count, posts_link, "Primary Domain"';
    if (tableName === 'Fresher Jobs') {
        columns += ', Experience, yoe, "Secondary Domain", Tags, "CTC Range", "Company Type", "Industry Type"';
    } else if (tableName === 'Semi Qualified Jobs') {
        columns += ', Experience, "Secondary Domain", Tags, "Company Type", "Industry Type"';
    } else if (tableName === 'Industrial Training Job Portal') {
        columns += ', "Stipend Range", "Functional Tags", "Technology Tags", is_exclusive, "Company Type", "Industry Type"';
    } else if (tableName === 'Articleship Jobs') {
        columns += ', "Exposure Tags", "Firm Type", "Client Exposure Tags", "Stipend Range"';
    }
    return columns;
}

async function fetchJobDetails(id, tableName) {
    const cols = getPublicJobSelectColumns(tableName);
    // A hidden vacancy (third-party repost) reads as not found. If the hidden column is missing or can't be read,
    // fetch without that filter rather than fail. reposted_at arrives with migration 202611170001.
    let filterHidden = true;
    let withRepost = true;
    const run = () => {
        let query = supabaseClient.from(tableName).select(withRepost ? `${cols}, reposted_at` : cols).eq('id', id);
        if (filterHidden) query = query.not('hidden', 'is', true);
        return query.single();
    };
    let { data, error } = await run();
    for (let retry = 0; retry < 2 && error; retry++) {
        const message = error.message || '';
        if (filterHidden && /\bhidden\b/i.test(message) && /does not exist|could not find|permission denied/i.test(message)) filterHidden = false;
        else if (withRepost && /reposted_at/.test(message)) withRepost = false;
        else break;
        ({ data, error } = await run());
    }

    if (error) throw error;
    if (!data) throw new Error('Job not found');

    renderJob(data, tableName);
}

function renderJob(job, tableName) {
    const container = document.getElementById('jobDetailsContainer');
    const loadingState = document.getElementById('loadingState');

    currentTableName = tableName;

    const companyName = (job.Company || 'Company Name').trim();
    const companyInitial = companyName.charAt(0).toUpperCase();
    const salary = job.Salary ? `₹${job.Salary}` : '';
    const location = job.Location || 'Remote / Unspecified';
    const category = job.Category || 'General';
    const description = job.Description || 'No description provided.';

    const applyInfo = getApplicationLink(job['Application ID']);

    let connectLink = checkConnectLink(job);
    if (!connectLink) {
        const searchKeywordSuffix = JOB_TITLE_MAP[tableName] || "Chartered Accountant";
        const query = `${companyName} ${searchKeywordSuffix}`;
        connectLink = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(query)}&origin=SWITCH_SEARCH_VERTICAL`;
    }

    const applyButtonsHtml = generateApplyButtons(applyInfo, job);

    const html = `
      <div class="job-header-section">
        <div class="job-header-content">
          <div class="company-logo-large">${companyInitial}</div>
          <div class="job-title-block">
            <h1>${companyName}</h1>
            <div class="job-meta-row">
                <div class="job-meta-item">
                    <i class="fas fa-map-marker-alt"></i>
                    <span>${location}</span>
                </div>
                ${salary ? `
                <div class="job-meta-item">
                    <span>Stipend: ${salary}</span>
                </div>
                ` : ''}
                <div class="job-meta-item">
                    <i class="far fa-clock"></i>
                    <span>${getPostedLabel(job, 'Recently')}</span>
                </div>
                <div class="job-meta-item">
                    <i class="fas fa-tag"></i>
                    <span>${category}</span>
                </div>
            </div>
            
            <!-- Mobile Apply Buttons (visible only on mobile) -->
            <div class="mobile-apply-btn">
                ${applyButtonsHtml}
            </div>
          </div>
        </div>
      </div>

      <div class="job-body">
        <div class="main-column">
            <div class="description-section">
                <h2><i class="fas fa-file-lines"></i> Job Description</h2>
                <div class="description-content">${renderMarkdown(description)}</div>
            </div>
        </div>

        <aside class="action-sidebar">
            <div class="action-card">
                <h3>Apply here</h3>
                
                <div class="info-grid">
                    <div class="info-card">
                        <div>
                            <span class="info-label">${applyInfo.isEmail ? 'Email' : 'Apply Link'}</span>
                            <div class="info-value-container">
                                <div class="info-value-scroll">
                                    <i class="fas ${applyInfo.isEmail ? 'fa-envelope' : 'fa-link'}"></i>
                                    <span class="apply-link-text">${applyInfo.isEmail ? applyInfo.email : job['Application ID'] || 'N/A'}</span>
                                </div>
                                <button class="copy-btn" data-copy-text="${applyInfo.isEmail ? applyInfo.email : job['Application ID'] || 'N/A'}" title="Copy">
                                    <i class="fas fa-copy"></i>
                                </button>
                            </div>
                        </div>
                    </div>
                </div>

                <h3 style="margin-top: 1rem;">Interested?</h3>
                <p>Apply now or connect with peers at this company.</p>
                
                ${applyButtonsHtml}

                <a href="${connectLink}" target="_blank" class="btn-large btn-linkedin">
                    <i class="fab fa-linkedin"></i> Connect to Peers
                </a>
                
                <div class="action-card-footer">
                    False job vacancy? <a href="/contact.html">Report it</a>
                </div>
            </div>
        </aside>
      </div>
    `;

    container.innerHTML = html;
    container.classList.add('fade-in');
    loadingState.style.display = 'none';
    container.style.display = 'block';

    // Several comma-separated apply links: each opens in its own tab.
    if (!applyInfo.isEmail && getApplyUrls(job['Application ID']).length > 1) {
        container.querySelectorAll('.js-external-apply').forEach(btn => btn.addEventListener('click', (e) => {
            e.preventDefault();
            if (openQueuedApplyLink(btn)) return;
            openApplyLinks(job['Application ID'], applyInfo.link, btn);
        }));
    }

    if (applyInfo.isEmail) {
        const aiApplyButtons = container.querySelectorAll('.btn-ai-apply');
        aiApplyButtons.forEach(btn => {
            btn.addEventListener('click', () => handleAiApply(job, btn, tableName));
        });
    }

    const copyBtn = container.querySelector('.copy-btn');
    if (copyBtn) {
        copyBtn.addEventListener('click', copyApplyLink);
    }
}

function getApplicationLink(id) {
    if (!id) return { link: '#', isEmail: false };
    let trimmedId = id.trim();
    // Several comma-separated links: the button's own link is the first one.
    const firstPart = trimmedId.split(/,\s*(?=https?:\/\/)/i)[0].trim();
    if (trimmedId.includes(',') && /^https?:\/\//i.test(firstPart)) trimmedId = firstPart;

    if (trimmedId.toLowerCase().startsWith('http')) {
        try {
            new URL(trimmedId);
            return { link: trimmedId, isEmail: false };
        } catch (_) { }
    }

    if (trimmedId.includes('@')) {
        const emailMatch = trimmedId.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
        if (emailMatch) {
            return { link: trimmedId, isEmail: true, email: emailMatch[0] };
        }
    }

    return {
        link: `https://www.google.com/search?q=${encodeURIComponent(trimmedId + ' careers')}`,
        isEmail: false
    };
}

const EMAIL_SUBJECT_MAP = {
    "Industrial Training Job Portal": "Application for CA Industrial Training",
    "Fresher Jobs": "Application for CA Fresher",
    "Semi Qualified Jobs": "Application for Semi Qualified CA",
    "Articleship Jobs": "Application for CA Articleship"
};

function constructMailto(job, tableName, body = "") {
    const rawLink = job['Application ID'];
    if (!rawLink) return '#';
    const emailMatch = rawLink.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (!emailMatch) return '#';
    const email = emailMatch[0];
    const subjectBase = EMAIL_SUBJECT_MAP[tableName] || `Application for ${job.Category || 'the role'} Position`;
    const subject = `${subjectBase} at ${job.Company} (Ref: My Student Club)`;
    return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

let currentTableName = 'Industrial Training Job Portal';

function generateApplyButtons(applyInfo, job) {
    if (applyInfo.isEmail) {
        const simpleMailto = constructMailto(job, currentTableName, generateFallbackEmail(job, currentTableName));
        return `
            <div class="email-apply-buttons">
                <a href="${simpleMailto}" class="btn-large btn-secondary-large" id="simpleApplyBtn">
                    <i class="fas fa-envelope"></i> Simple Apply
                </a>
                <button class="btn-large btn-ai-apply">
                    <i class="fas fa-magic"></i>
                    <span class="btn-text">AI Powered Apply</span>
                    <i class="fas fa-spinner fa-spin"></i>
                </button>
            </div>
        `;
    } else {
        return `
            <a href="${applyInfo.link}" target="_blank" class="btn-large btn-primary-large js-external-apply">
                <i class="fas fa-external-link-alt"></i> Apply Now
            </a>
        `;
    }
}

async function getCurrentSession() {
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        return session;
    } catch (e) {
        return null;
    }
}

async function handleAiApply(job, buttonElement, tableName) {
    const btnText = buttonElement.querySelector('.btn-text');
    const spinner = buttonElement.querySelector('.fa-spinner');
    const originalText = btnText.textContent;

    const session = await getCurrentSession();
    if (!session) {
        window.location.href = '/login.html';
        return;
    }

    if (!(await ensureCvAvailable(supabaseClient, session.user))) {
        showResumeRedirectModal();
        return;
    }

    buttonElement.classList.add('loading');
    btnText.textContent = 'Preparing...';
    if (spinner) spinner.style.display = 'inline-block';
    buttonElement.disabled = true;

    try {
        const emailBody = await generateEmailBody(job, tableName, supabaseClient, session.user);
        window.location.href = constructMailto(job, tableName, emailBody);
    } catch (e) {
        console.error('AI Apply error:', e);
        showToast(aiApplyFailMessage(e), "error");

        // Use timeout to allow toast to render before opening mailto (which might block UI thread briefly)
        setTimeout(() => {
            // Revert to simple apply (no body)
            window.location.href = constructMailto(job, tableName, "");
        }, 3000);

    } finally {
        buttonElement.classList.remove('loading');
        btnText.textContent = originalText;
        if (spinner) spinner.style.display = 'none';
        buttonElement.disabled = false;
    }
}

function checkConnectLink(job) {
    if (job.connect_link && job.connect_link.trim() !== '') return job.connect_link;
    if (job['connect_link'] && job['connect_link'].trim() !== '') return job['connect_link'];
    return null;
}

function formatDescription(text) {
    if (!text) return '';
    return text.replace(/\n/g, '<br>');
}

function showError(msg) {

    const loadingState = document.getElementById('loadingState');
    loadingState.innerHTML = `<div style="text-align:center; padding: 2rem; color: #ef4444;">
        <i class="fas fa-exclamation-circle" style="font-size: 3rem; margin-bottom: 1rem;"></i>
        <h3>Error</h3>
        <p>${msg}</p>
        <a href="/" class="btn-large btn-secondary-large" style="margin-top: 1rem; display: inline-flex; width: auto;">Go Home</a>
        </div>`;
}

init();


