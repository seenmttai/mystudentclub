
// ai-helper.js - Encapsulates AI Apply logic and UI helpers

const AI_WORKER_URL = 'https://emailgenerator.bhansalimanan55.workers.dev/';

/**
 * Checks if the user has completed their profile (mainly uploaded a resume).
 * @returns {boolean} True if profile is considered complete.
 */
export function isProfileComplete() {
    try {
        const images = JSON.parse(localStorage.getItem('userCVImages') || '[]');
        // Check for both image array (PDF) or text content (TXT/PDF text)
        const text = localStorage.getItem('userCVText');
        return (Array.isArray(images) && images.length > 0) || (text && text.trim().length > 0);
    } catch (e) {
        return false;
    }
}

/**
 * isProfileComplete() only sees this browser's cache. A student who uploaded
 * their CV on another device, or whose cache was cleared, still has it saved in
 * their account, so look there before telling them it is missing.
 * @returns {Promise<boolean>} True if a CV is available locally or in the account.
 */
export async function ensureCvAvailable(supabaseClient, user) {
    if (isProfileComplete()) return true;
    if (!supabaseClient || !user) return false;

    try {
        const { data } = await supabaseClient
            .from('profiles')
            .select('ocr_cv')
            .eq('uuid', user.id)
            .single();

        if (data && data.ocr_cv && data.ocr_cv.trim().length > 0) {
            localStorage.setItem('userCVText', data.ocr_cv); // Cache it, as generateEmailBody does
            return true;
        }
    } catch (e) {
        console.warn('Could not check the CV saved in the account', e);
    }
    return false;
}

/**
 * Details from job object needed for the AI worker
 * @param {Object} job 
 * @param {string} tableName 
 */
export function getJobPayload(job, tableName) {
    const JOB_TITLE_MAP = {
        "Industrial Training Job Portal": "Industrial Trainee",
        "Fresher Jobs": "CA Fresher",
        "Semi Qualified Jobs": "Semi Qualified Chartered Accountant",
        "Articleship Jobs": "Articleship Trainee"
    };

    return {
        company_name: job.Company,
        job_description: job.Description,
        job_location: job.Location,
        job_title: JOB_TITLE_MAP[tableName] || job.Category || 'the role'
    };
}


/**
 * The student's Supabase access token from the page's shared client (scripts/supabase-init.js), or ''.
 * @param {Object} [supabaseClient]
 * @returns {Promise<string>}
 */
export async function aiAccessToken(supabaseClient) {
    try {
        const client = supabaseClient || (typeof window !== 'undefined' ? window.supabaseClient : null);
        if (!client?.auth?.getSession) return '';
        const { data } = await client.auth.getSession();
        return data?.session?.access_token || '';
    } catch (_) {
        return '';
    }
}

/**
 * The toast shown when AI Apply falls back to the simple email: the Worker's own words for a limit or a busy
 * server, else the usual line.
 * @param {Error} error
 * @returns {string}
 */
export function aiApplyFailMessage(error) {
    return error?.studentMessage
        ? `${error.studentMessage} Opening the simple email instead.`
        : 'Server busy, reverting to simple apply';
}

/**
 * Calls the worker to generate the email body.
 * @param {Object} job 
 * @param {string} tableName 
 * @param {Object} supabaseClient - Supabase client instance
 * @param {Object} user - Current user object
 * @returns {Promise<string>} The generated email body.
 */
export async function generateEmailBody(job, tableName, supabaseClient, user) {
    const profileData = JSON.parse(localStorage.getItem('userProfileData') || '{}');
    let cvText = localStorage.getItem('userCVText') || '';

    // 1. If text is missing locally, try fetching from Supabase (OCR_CV)
    if (!cvText && user) {
        try {
            const { data, error } = await supabaseClient
                .from('profiles')
                .select('ocr_cv')
                .eq('uuid', user.id)
                .single();

            if (data && data.ocr_cv) {
                cvText = data.ocr_cv;
                localStorage.setItem('userCVText', cvText); // Cache it
            }
        } catch (e) {
            console.warn("Retrying fetch of ocr_cv failed", e);
        }
    }

    // 2. Decide payload
    const payload = {
        profile_data: profileData,
        job_details: getJobPayload(job, tableName)
    };

    if (cvText && cvText.trim().length > 0) {
        // Option A: Use OCR Text
        payload.pdf_text = cvText;
        payload.ocr_text = cvText; // Send as both for compatibility
        payload.images = [];
    } else {
        // Option B: Fallback to Images
        const cvImages = JSON.parse(localStorage.getItem('userCVImages') || '[]');
        if (cvImages.length > 0) {
            payload.images = cvImages;

            // Background Report: Missing OCR Text
            if (user) {
                // Fire and forget report
                supabaseClient.from('course_reports').insert({
                    user_id: user.id,
                    course_slug: 'ai-apply-fallback',
                    description: `OCR Text missing for user ${user.id} (${user.email}). Used legacy image cache.`,
                    page_url: window.location.href
                }).then(() => { }).catch(err => console.error("Report error", err));
            }
        } else {
            // Option C: No data at all
            throw new Error("No CV data found (Text or Images)");
        }
    }

    try {
        // The Worker needs the student's login. Without a token it answers 401 and the caller opens the simple email.
        const token = await aiAccessToken(supabaseClient);
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const response = await fetch(AI_WORKER_URL, {
            method: 'POST',
            headers,
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            // Refusals are { ok: false, error, message }. Only a limit (429) or a busy server (503) message is shown
            // to the student, in the toast; it never goes into the email.
            const err = await response.json().catch(() => null);
            const failure = new Error(`AI worker responded with status: ${response.status}`);
            failure.status = response.status;
            if ((response.status === 429 || response.status === 503) && typeof err?.message === 'string' && err.message.trim()) {
                failure.studentMessage = err.message.trim().slice(0, 300);
            }
            throw failure;
        }

        const data = await response.json();

        if (data.email_body && data.email_body.trim() !== '') {
            return data.email_body;
        } else {
            throw new Error('Empty response from AI');
        }
    } catch (error) {
        console.error('generateEmailBody error:', error);
        throw error; // Re-throw to handle in UI
    }
}

/**
 * Generates the fallback email body (simple template).
 * @param {Object} job 
 * @param {string} tableName 
 * @returns {string}
 */
export function generateFallbackEmail(job, tableName) {
    const category = job.Category || 'the role';
    return `Dear Hiring Manager,

I am writing to express my interest in the ${category} position at ${job.Company}.

With my academic background and passion for the field, I am confident that I would be a valuable addition to your team.

I have attached my resume for your review. I would welcome the opportunity to discuss how my skills can contribute to your organization's success.

Thank you for considering my application.

Best regards,
[Your Name]

---
Application submitted via My Student Club`;
}

/**
 * Shows a toast notification at the bottom of the screen.
 * @param {string} message 
 * @param {string} type 'info' | 'error' | 'success'
 */
export function showToast(message, type = 'info') {
    // Inject styles if not present (fallback)
    if (!document.getElementById('toast-styles')) {
        const style = document.createElement('style');
        style.id = 'toast-styles';
        style.textContent = `
            .toast-notification {
                position: fixed;
                bottom: 20px;
                left: 50%;
                transform: translateX(-50%) translateY(100px);
                background: #333;
                color: white;
                padding: 12px 24px;
                border-radius: 14px;
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
                z-index: 99999 !important;
                transition: transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275), opacity 0.3s ease;
                opacity: 0;
                font-size: 0.95rem;
                pointer-events: none;
                display: flex;
                align-items: center;
                gap: 10px;
                font-family: 'Poppins', sans-serif;
                white-space: normal;
                text-align: center;
                word-break: break-word;
                max-width: calc(100vw - 32px);
                width: max-content;
                box-sizing: border-box;
            }
            .toast-notification.show {
                transform: translateX(-50%) translateY(0);
                opacity: 1;
            }
            .toast-error { background: #dc2626; }
            .toast-success { background: #16a34a; }
            .toast-info { background: #1f2937; }
        `;
        document.head.appendChild(style);
    }

    let toast = document.createElement('div');
    toast.className = `toast-notification toast-${type}`;
    toast.innerHTML = `
        <div class="toast-content">
            <i class="fas ${type === 'error' ? 'fa-exclamation-circle' : 'fa-info-circle'}"></i>
        </div>
    `;
    // The message can carry the Worker's own words, so it goes in as text, never as HTML.
    const messageSpan = document.createElement('span');
    messageSpan.textContent = String(message ?? '');
    toast.querySelector('.toast-content').appendChild(messageSpan);

    document.body.appendChild(toast);

    // Trigger animation with a small delay to ensure DOM update
    setTimeout(() => {
        toast.classList.add('show');
    }, 100);

    // Remove after 3 seconds
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
            if (toast.parentNode) {
                document.body.removeChild(toast);
            }
        }, 300); // Wait for fade out
    }, 3000);
}

/**
 * Shows a modal redirecting the user to the profile page.
 */
export function showResumeRedirectModal() {
    // Check if we can use the existing #profileIncompleteModal in index.html
    const profileModal = document.getElementById('profileIncompleteModal');

    if (profileModal) {
        // Reuse existing modal
        profileModal.style.display = 'flex';

        // Ensure the "I'll do this later" button closes it
        const closeBtn = profileModal.querySelector('#closeProfileIncomplete');
        const modalCloseAction = profileModal.querySelector('.modal-close-action');

        if (closeBtn) {
            closeBtn.onclick = () => { profileModal.style.display = 'none'; };
        }
        if (modalCloseAction) {
            modalCloseAction.onclick = () => { profileModal.style.display = 'none'; };
        }

        // Close on overlay click
        profileModal.onclick = (e) => {
            if (e.target === profileModal) profileModal.style.display = 'none';
        };
        return;
    }

    // If not found (e.g. on other pages), create one dynamically
    let modal = document.getElementById('ai-redirect-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'ai-redirect-modal';
        modal.className = 'modal-overlay-container';
        modal.style.zIndex = '10000'; // High z-index to sit on top of everything
        modal.innerHTML = `
            <div class="modal-dialog" style="max-width: 400px;">
                <button class="modal-close-action">×</button>
                 <div style="padding: 2rem; text-align: center;">
                    <i class="fas fa-file-pdf" style="font-size: 3rem; color: #ef4444; margin-bottom: 1rem;"></i>
                    <h3>CV not found</h3>
                    <p style="margin: 1rem 0; color: #6b7280;">
                        We couldn't find a CV on your account. Please upload your CV as a PDF in your profile to use <strong>AI Powered Apply</strong>.
                    </p>
                    <a href="/profile.html?redirect=${encodeURIComponent(window.location.href)}" class="btn btn-primary" style="width: 100%;">
                        Go to Profile
                    </a>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        // Attach close handlers
        const closeBtn = modal.querySelector('.modal-close-action');
        closeBtn.onclick = () => { modal.style.display = 'none'; };
        modal.onclick = (e) => { if (e.target === modal) modal.style.display = 'none'; };
    }

    modal.style.display = 'flex';
}
