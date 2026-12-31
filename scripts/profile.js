import { checkCvOnFile, markCvOnFile, readCvOnFile } from './cv-on-file.js?v=20261125_1';
import { sendCvToStorage, readCvForProfile, listStoredCvPages, cvUploadFailureMessage, newUploadId, checkCvUpload, removeStoredCv, UPLOAD_ID_RETRY_MS } from './cv-upload.js?v=20261231_1';
import { askPhoneOnce, primePhoneStep } from './phone-step.js?v=20261229_1';
const supabaseUrl = "https://auth.mystudentclub.com";
const supabaseKey =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml6c2dnZHRkaWFjeGRzampuY2RxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzg1OTEzNjUsImV4cCI6MjA1NDE2NzM2NX0.FVKBJG-TmXiiYzBDjGIRBM2zg-DYxzNP--WM6q2UMt0";
const supabaseClient = supabase.createClient(supabaseUrl, supabaseKey, { auth: { storageKey: 'sb-izsggdtdiacxdsjjncdq-auth-token' } });
window.supabaseClient = supabaseClient; // shared with scripts/placed-card.js
pdfjsLib.GlobalWorkerOptions.workerSrc = "/scripts/vendor/pdf.worker.min.js";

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

// DOM refs
const profileForm = document.getElementById("profile-form");
const loadingOverlay = document.getElementById("loading-overlay");
const saveBtn = document.getElementById("saveBtn");
let currentUser = null;
let lastUpdatedISO = null;
let currentLookingFor = null;
// This tab's view of the profile when it last loaded or saved it. A save overwrites only the keys
// that changed since then, so edits made in the app (or another tab) meanwhile are kept.
let profileSaveBaseline = null;
let profileInSave = null; // the form as the latest save read it
// True once this tab has new resume text (an upload here). It only keeps the server's copy from replacing this tab's
// local copy: the page never writes ocr_cv itself any more. The resume Worker saves the CV's text (12 Dec 2026), with
// the upload's generation, so a page can never put a stale text or a PDF that did not upload over the text on file.
let ocrChangedInTab = false;
// Set when the student removes the resume here, so the next save clears it on the server too.
let resumeRemovedInTab = false;
// The CV picked in this tab, kept in memory until it reaches storage ({ uid, images, pdf, text, stored }), and the
// upload in progress, so two taps never send it twice (see "SENDING THE CV TO STORAGE").
let cvInMemory = null;
let cvSending = null;

function sameProfileValue(a, b) {
  const norm = (v) => (v === null || v === undefined ? "" : String(v));
  return norm(a) === norm(b);
}

// Start from the latest server profile and overwrite only the keys this tab changed since
// `baseline`. Keys the server doesn't have take the tab's value. (Same rule as www's
// MSCProfileState.mergeProfileForSave.)
function mergeProfileForSave(serverProfile, tabProfile, baseline) {
  const server =
    serverProfile && typeof serverProfile === "object" && !Array.isArray(serverProfile)
      ? serverProfile
      : {};
  const tab = tabProfile || {};
  const merged = { ...tab, ...server };
  Object.keys(tab).forEach((key) => {
    const serverHasKey = Object.prototype.hasOwnProperty.call(server, key);
    const changedHere = !baseline || !sameProfileValue(tab[key], baseline[key]);
    if (!serverHasKey || changedHere) merged[key] = tab[key];
  });
  return merged;
}

function profilesDiffer(a, b) {
  const left = a || {};
  const right = b || {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (!sameProfileValue(left[key], right[key])) return true;
  }
  return false;
}

// The profile object exactly as handleSave builds it.
function buildTabProfile() {
  const profileData = Object.fromEntries(new FormData(profileForm).entries());
  delete profileData.resume;
  delete profileData.cover_letter;
  const cvFileName = localStorage.getItem("userCVFileName");
  if (cvFileName) profileData.cv_filename = cvFileName;
  if (currentUser?.email) profileData.email = currentUser.email;
  return profileData;
}

function takeProfileSaveBaseline() {
  if (!profileForm) return;
  try {
    profileSaveBaseline = buildTabProfile();
  } catch (_) {
    profileSaveBaseline = null;
  }
}

// The phone step (phone-step.js) saved a mobile number: show it here, unless the field is being edited, and hand it to a
// save under way that read the form before this.
function showSavedPhone(phone) {
  const field = profileForm.elements.contact_number;
  const before = String(profileSaveBaseline?.contact_number ?? "");
  if (field.value === before) field.value = phone;
  if (profileInSave?.contact_number === before) profileInSave.contact_number = phone;
  if (profileSaveBaseline) profileSaveBaseline.contact_number = phone;
  refreshHeader();
}

// =================== TOAST NOTIFICATIONS ===================
function showToast(message, type = "info", duration = 6000) {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const safeDuration = duration > 0 ? Math.max(duration, 3500) : 0;

  const icons = {
    success: '<i class="fas fa-check-circle"></i>',
    error: '<i class="fas fa-times-circle"></i>',
    warning: '<i class="fas fa-exclamation-triangle"></i>',
    info: '<i class="fas fa-info-circle"></i>',
  };

  const titles = {
    success: "Success",
    error: "Error",
    warning: "Warning",
    info: "Information",
  };

  const toast = document.createElement("div");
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
    toast.classList.add("is-visible");
  });

  const closeBtn = toast.querySelector(".p2-toast-close");
  const progressBar = toast.querySelector(".p2-toast-progress");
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
      progressBar.style.transition = "none";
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
      const computedWidth = parseFloat(
        window.getComputedStyle(progressBar).width,
      );
      const toastWidth = parseFloat(window.getComputedStyle(toast).width) || 1;
      progressBar.style.transition = "none";
      setProgressWidth((computedWidth / toastWidth) * 100);
    }
  };

  const removeToast = () => {
    if (isClosing) return;
    isClosing = true;
    toast.classList.remove("is-visible");
    toast.classList.add("is-exiting");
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

  closeBtn.addEventListener("click", removeToast);

  toast.addEventListener("mouseenter", pauseTimer);
  toast.addEventListener("mouseleave", () => {
    if (safeDuration > 0) startTimer();
  });
  toast.addEventListener("focusin", pauseTimer);
  toast.addEventListener("focusout", () => {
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
  "summary-entry-display": ["profile_summary", "headline"],
  "cert-entry-display": ["cert_name", "cert_issuer", "cert_year", "cert_url"],
  "edu-final-display": [
    "ca_final_course",
    "ca_final_attempts_type",
    "ca_final_attempts",
    "ca_final_clear_month",
    "ca_final_clear_year",
    "ca_final_app_month",
    "ca_final_app_year",
  ],
  "edu-inter-display": [
    "ca_inter_course",
    "ca_inter_attempts_type",
    "ca_inter_attempts",
    "ca_inter_clear_month",
    "ca_inter_clear_year",
  ],
  "edu-found-display": [
    "ca_found_course",
    "ca_found_attempts_type",
    "ca_found_attempts",
    "ca_found_clear_month",
    "ca_found_clear_year",
  ],
  "edu-grad-display": [
    "grad_degree",
    "grad_university",
    "grad_year",
    "grad_percentage",
  ],
  "edu-12-display": [
    "class12_board",
    "class12_school",
    "class12_year",
    "class12_percentage",
  ],
  "edu-10-display": [
    "class10_board",
    "class10_school",
    "class10_year",
    "class10_percentage",
  ],
  "edu-other-display": [
    "other_edu_level",
    "other_edu_course",
    "other_edu_institute",
    "other_edu_year",
    "other_edu_score",
  ],
  "emp-org-display": [
    "is_current_employment",
    "employment_type",
    "emp_exp_years",
    "emp_exp_months",
    "emp_company_name",
    "emp_job_title",
    "emp_join_year",
    "emp_join_month",
    "emp_salary_currency",
    "emp_current_salary",
    "emp_salary_breakdown",
    "emp_skills_hidden",
    "emp_job_profile",
    "emp_notice_period",
  ],
  "emp-art-display": [
    "articleship_firm_type",
    "articleship_firm_name",
    "articleship_domain",
    "articleship_domain_other",
  ],
  "emp-it-display": ["industrial_training_company"],
  "project-entry-display": [
    "project_title",
    "project_tag",
    "project_client",
    "project_status",
    "project_worked_from_year",
    "project_worked_from_month",
    "project_details",
    "project_attachment_name",
  ],
};

const ENTRY_DEFAULT_VALUE_MAP = {
  is_current_employment: "Yes",
  employment_type: "Full-time",
  emp_salary_currency: "INR",
  project_status: "In progress",
};

// File configs
const fileConfig = {
  resume: {
    input: document.getElementById("resume"),
    dropZone: document.getElementById("resumeDropZone"),
    displayArea: document.getElementById("resume-display-area"),
    filenameEl: document.getElementById("resume-filename"),
    uploadArea: document.getElementById("resume-upload-area"),
    storageKeyText: "userCVText",
    storageKeyName: "userCVFileName",
    storageKeyImages: "userCVImages",
  },
  cover_letter: {
    input: document.getElementById("cover_letter"),
    dropZone: document.getElementById("coverLetterDropZone"),
    displayArea: document.getElementById("cover-letter-display-area"),
    filenameEl: document.getElementById("cover-letter-filename"),
    uploadArea: document.getElementById("cover-letter-upload-area"),
    storageKeyText: "userCoverLetterText",
    storageKeyName: "userCoverLetterFileName",
  },
};

// =================== AUTH ===================
async function checkAuth() {
  const {
    data: { session },
  } = await supabaseClient.auth.getSession();
  if (!session || !session.user) {
    window.location.href = "/login.html";
    return null;
  }
  currentUser = session.user;
  return session.user;
}

// =================== LOADING ===================
function showLoading(visible, text = "Loading...") {
  if (visible) {
    loadingOverlay.querySelector("p").textContent = text;
    loadingOverlay.style.display = "flex";
  } else {
    loadingOverlay.style.display = "none";
  }
}

// =================== PROFILE LOAD ===================
async function loadProfile() {
  if (!currentUser) return;
  showLoading(true, "Fetching your profile...");
  let loadedProfile = {};

  try {
    const { data, error } = await supabaseClient
      .from("profiles")
      .select("profile, ocr_cv, updated_at, looking_for")
      .eq("uuid", currentUser.id)
      .single();

    if (error && error.code !== "PGRST116") throw error;

    if (data) {
      lastUpdatedISO = data.updated_at;
      currentLookingFor = data.looking_for || data.profile?.looking_for || null;
      if (data.profile) {
        loadedProfile = data.profile;
        populateForm(data.profile);
        localStorage.setItem("userProfileData", JSON.stringify(data.profile));
      }
      if (data.ocr_cv) {
        localStorage.setItem("userCVText", data.ocr_cv);
        setCloudSyncFlag();
      }
    } else {
      const localProfile = localStorage.getItem("userProfileData");
      if (localProfile) {
        loadedProfile = JSON.parse(localProfile);
        currentLookingFor = loadedProfile.looking_for || null;
        populateForm(loadedProfile);
      }
    }

    // Show cached / persisted files
    const resumeConfig = fileConfig['resume'];
    const cachedImages = localStorage.getItem(resumeConfig.storageKeyImages);
    const cachedName = localStorage.getItem(resumeConfig.storageKeyName);
    if (cachedImages && cachedName) {
      showFileDisplay('resume', cachedName);
    } else if (data && data.ocr_cv) {
      // localStorage was wiped but resume exists in backend (ocr_cv present).
      // Restore display using filename saved in profile object.
      const profileObj = data.profile || {};
      const backendFileName = profileObj.cv_filename || 'Your Resume.pdf';
      showFileDisplay('resume', backendFileName);
      localStorage.setItem(resumeConfig.storageKeyName, backendFileName);
      if (profileObj.cv_cloud_synced) setCloudSyncFlag();
    }

    const clConfig = fileConfig['cover_letter'];
    const clName = localStorage.getItem(clConfig.storageKeyName);
    if (clName) showFileDisplay('cover_letter', clName);

    takeProfileSaveBaseline();
    setTimeout(() => refreshHeader(), 150);
    refreshCvOnFileState();
  } catch (e) {
    console.error(e);
    const localProfile = localStorage.getItem("userProfileData");
    if (localProfile) {
      loadedProfile = JSON.parse(localProfile);
      currentLookingFor = loadedProfile.looking_for || null;
      populateForm(loadedProfile);
    }
    // Loaded from this browser's copy: saves still merge over the server row.
    takeProfileSaveBaseline();
    setTimeout(() => refreshHeader(), 150);
    refreshCvOnFileState();
  } finally {
    showLoading(false);
  }
  return loadedProfile;
}

// Back on this tab after editing in the app (or another tab): show the newer profile, unless the
// student has unsaved edits here or the first-time wizard is open.
async function refreshProfileFromServerIfIdle() {
  if (!currentUser || !profileForm || !profileSaveBaseline) return;
  const wizard = document.getElementById("profile-wizard");
  if (wizard && wizard.offsetParent !== null) return;
  if (profilesDiffer(buildTabProfile(), profileSaveBaseline)) return;
  const { data, error } = await supabaseClient
    .from("profiles")
    .select("profile, ocr_cv, updated_at, looking_for")
    .eq("uuid", currentUser.id)
    .maybeSingle();
  if (error || !data || !data.profile || typeof data.profile !== "object") return;
  if (profilesDiffer(buildTabProfile(), profileSaveBaseline)) return; // edited while we waited
  let cached = {};
  try {
    cached = JSON.parse(localStorage.getItem("userProfileData") || "{}") || {};
  } catch (_) {}
  if (!profilesDiffer(data.profile, cached)) return; // nothing new

  populateForm(data.profile);
  localStorage.setItem("userProfileData", JSON.stringify(data.profile));
  lastUpdatedISO = data.updated_at || lastUpdatedISO;
  if (data.looking_for) currentLookingFor = data.looking_for;
  if (data.ocr_cv && !ocrChangedInTab) {
    localStorage.setItem("userCVText", data.ocr_cv);
    if (!localStorage.getItem("userCVImages")) {
      const name = data.profile.cv_filename || "Your Resume.pdf";
      localStorage.setItem("userCVFileName", name);
      showFileDisplay("resume", name);
    }
  }
  takeProfileSaveBaseline();
  refreshHeader();
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  refreshProfileFromServerIfIdle().catch((error) =>
    console.warn("Profile refresh skipped:", error?.message || error),
  );
});

// =================== POPULATE FORM ===================
function populateForm(profileData) {
  for (const key in profileData) {
    if (
      key === "resume" ||
      key === "cover_letter" ||
      key === "project_attachment"
    )
      continue;
    const field = profileForm.elements[key];
    if (field) field.value = profileData[key];
  }

  const emailField = document.getElementById("email");
  if (emailField && !emailField.value && currentUser?.email) {
    emailField.value = currentUser.email;
  }

  const domainOther = document.getElementById("articleship_domain_other");
  const domainOtherGroup = document.getElementById(
    "articleship_domain_other_group",
  );
  if (domainOther && profileData.articleship_domain === "Other") {
    if (domainOtherGroup) domainOtherGroup.style.display = "block";
  }

  const jobPref = document.getElementById("job_preference");
  if (jobPref) {
    // Normalise legacy sub-type values to the 4-portal system
    const JP_COMPAT = {
      fresher_fresher: "fresher",
      fresher_experienced: "fresher",
      semi_fresher: "semi",
      semi_experienced: "semi",
    };
    if (JP_COMPAT[jobPref.value]) jobPref.value = JP_COMPAT[jobPref.value];
    jobPref.dispatchEvent(new Event("change"));
  }

  // Backward compatibility: old headline field maps to profile_summary if empty.
  const summaryField = document.getElementById("profile_summary");
  if (summaryField && !summaryField.value && profileData.headline) {
    summaryField.value = profileData.headline;
  }
  const headlineField = document.getElementById("headline");
  if (headlineField && summaryField) {
    headlineField.value = summaryField.value || "";
  }

  if (profileData.project_attachment_name) {
    showProjectFileDisplay(profileData.project_attachment_name);
  } else {
    hideProjectFileDisplay();
  }
}

// =================== FILE HANDLING ===================
function showFileDisplay(type, filename) {
  const config = fileConfig[type];
  if (!config) return;
  config.filenameEl.textContent = filename;
  config.displayArea.style.display = "block";
  config.uploadArea.style.display = "none";
}

function hideFileDisplay(type) {
  const config = fileConfig[type];
  if (!config) return;
  config.filenameEl.textContent = "";
  config.displayArea.style.display = "none";
  config.uploadArea.style.display = "block";
  localStorage.removeItem(config.storageKeyText);
  localStorage.removeItem(config.storageKeyName);
  if (config.storageKeyImages) localStorage.removeItem(config.storageKeyImages);
  if (type === "resume") cvInMemory = null; // an upload still running for it is ignored when it ends (storeCvNow)
  config.input.value = "";
}

function showProjectFileDisplay(filename) {
  const filenameEl = document.getElementById("project-filename");
  const hiddenInput = document.getElementById("project_attachment_name");
  const display = document.getElementById("project-file-display");
  if (filenameEl) filenameEl.textContent = filename;
  if (hiddenInput) hiddenInput.value = filename || "";
  if (display) display.style.display = filename ? "block" : "none";
}

function hideProjectFileDisplay() {
  const fileInput = document.getElementById("project_attachment");
  const filenameEl = document.getElementById("project-filename");
  const hiddenInput = document.getElementById("project_attachment_name");
  const display = document.getElementById("project-file-display");
  if (fileInput) fileInput.value = "";
  if (filenameEl) filenameEl.textContent = "";
  if (hiddenInput) hiddenInput.value = "";
  if (display) display.style.display = "none";
}

function clearFormValueByName(name) {
  const nodes = profileForm.querySelectorAll(`[name="${name}"]`);
  if (!nodes.length) return;

  if (nodes.length > 1 && nodes[0].type === "radio") {
    nodes.forEach((n) => (n.checked = false));
    const defaultValue = ENTRY_DEFAULT_VALUE_MAP[name];
    if (defaultValue) {
      const defaultNode = [...nodes].find((n) => n.value === defaultValue);
      if (defaultNode) defaultNode.checked = true;
    }
    return;
  }

  const field = nodes[0];
  const defaultValue = ENTRY_DEFAULT_VALUE_MAP[name];

  if (field.tagName === "SELECT") {
    field.value = defaultValue || "";
  } else if (field.type === "checkbox" || field.type === "radio") {
    field.checked = !!defaultValue;
  } else {
    field.value = defaultValue || "";
  }
}

function syncEmploymentChipSelection() {
  document.querySelectorAll("#emp_type_chips .p2-chip").forEach((chip) => {
    const radio = chip.querySelector('input[type="radio"]');
    chip.classList.toggle("selected", !!(radio && radio.checked));
  });
}

function clearEntryData(entryId) {
  const fields = ENTRY_CLEAR_MAP[entryId] || [];
  fields.forEach(clearFormValueByName);

  if (entryId === "emp-org-display") {
    // Clear skills using existing handlers so internal list also resets.
    let closeIcon = document.querySelector(".p2-skill-tag i");
    while (closeIcon) {
      closeIcon.click();
      closeIcon = document.querySelector(".p2-skill-tag i");
    }
    const skillsHidden = document.getElementById("emp_skills_hidden");
    if (skillsHidden) skillsHidden.value = "";
    const skillsInput = document.getElementById("skills_input");
    if (skillsInput) skillsInput.value = "";
    syncEmploymentChipSelection();
  }

  if (entryId === "project-entry-display") {
    hideProjectFileDisplay();
  }

  if (entryId === "summary-entry-display") {
    const summaryInput = document.getElementById("profile_summary");
    const summaryLeft = document.getElementById("summary-left");
    const headlineHidden = document.getElementById("headline");
    if (summaryInput) summaryInput.value = "";
    if (headlineHidden) headlineHidden.value = "";
    if (summaryLeft) summaryLeft.textContent = "1000";
  }

  refreshHeader();
}

function attachEntryRemoveButtons() {
  document
    .querySelectorAll(".p2-saved-entry .p2-entry-edit[data-toggle]")
    .forEach((editLink) => {
      const header = editLink.closest(".p2-saved-entry-header");
      const entry = editLink.closest(".p2-saved-entry");
      if (!header || !entry) return;

      let actionsWrap = header.querySelector(".p2-entry-actions");
      if (!actionsWrap) {
        actionsWrap = document.createElement("div");
        actionsWrap.className = "p2-entry-actions";
        header.appendChild(actionsWrap);
      }

      if (!actionsWrap.contains(editLink)) {
        actionsWrap.appendChild(editLink);
      }

      if (actionsWrap.querySelector(".p2-entry-remove")) return;

      const removeBtn = document.createElement("a");
      removeBtn.href = "javascript:void(0)";
      removeBtn.className = "p2-entry-remove";
      removeBtn.setAttribute("title", "Remove");
      removeBtn.setAttribute("data-entry-id", entry.id);
      removeBtn.innerHTML = '<i class="fas fa-times"></i>';

      actionsWrap.insertBefore(removeBtn, editLink);
    });
}

async function handleFile(file, type) {
  if (!file) return;
  const config = fileConfig[type];
  if (!config) return;

  if (type === "resume" && file.size > 5 * 1024 * 1024) {
    showToast(
      "Resume file size exceeds the 5 MB limit. Please upload a smaller file.",
      "error",
    );
    hideFileDisplay("resume");
    return;
  }

  if (type === "resume") {
    localStorage.removeItem("cv_images_synced");
  }

  showLoading(true, `Processing ${type.replace("_", " ")}...`);
  try {
    let textContent = "";
    let images = [];

    if (type === "cover_letter" && file.type !== "application/pdf") {
      showToast(
        "Please upload your Cover Letter in PDF format only.",
        "warning",
      );
      return;
    }

    if (file.type === "application/pdf") {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;

      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const text = await page.getTextContent();
        textContent += text.items.map((s) => s.str).join(" ");
      }

      if (type === "resume") {
        showLoading(true, "Converting resume to images...");
        images = await convertPdfToImages(pdf);
        if (images.length > 0) {
          try {
            localStorage.setItem(
              config.storageKeyImages,
              JSON.stringify(images),
            );
          } catch (e) {
            // Too big for localStorage: the copy in memory (rememberCv below) is what gets uploaded.
            console.warn("CV pages not cached in localStorage:", e);
            localStorage.removeItem(config.storageKeyImages); // never leave an older CV's pages behind
          }
          // On this site Save needs the sharing consent. With it, one call stores the CV and reads the profile
          // fields from it (sent now, not on Save: a skipped Save or a full localStorage lost it before). Without it
          // only the fields are read, and the CV goes up on Save, once consent is given.
          rememberCv(images, "", textContent);
          const consented = Boolean(document.getElementById("cvSharingConsent")?.checked);
          showLoading(true, consented ? "Uploading and reading your resume..." : "Validating and Autofilling details...");
          const extractResult = await extractProfileData(images, textContent, { store: consented });
          if (extractResult && extractResult.is_valid === false) {
            showToast(extractResult.message, "error", 8000);
            hideFileDisplay("resume");
            return;
          } else if (extractResult && extractResult.data) {
            populateForm(extractResult.data);
            refreshHeader();
            showToast(
              "Profile auto-filled from your resume! Please review the details.",
              "success",
              8000,
            );
          }
        }
      }
    } else if (file.type === "text/plain") {
      textContent = await file.text();
      if (type === "resume") {
        localStorage.setItem(config.storageKeyImages, JSON.stringify([]));
        showLoading(true, "Validating and Autofilling details...");
        const extractResult = await extractProfileData([], textContent);
        if (extractResult && extractResult.is_valid === false) {
          showToast(extractResult.message, "error", 8000);
          hideFileDisplay("resume");
          return;
        } else if (extractResult && extractResult.data) {
          populateForm(extractResult.data);
          refreshHeader();
          showToast(
            "Profile auto-filled from your resume! Please review the details.",
            "success",
            8000,
          );
        }
      }
    } else {
      showToast("Unsupported file type. Please upload PDF or TXT.", "warning");
      return;
    }

    // For a resume the storer's reading (it reads scanned PDFs too) wins over the PDF's own text.
    const storerText = type === "resume" && cvInMemory?.images === images ? cvInMemory.ocrText : "";
    localStorage.setItem(config.storageKeyText, storerText || textContent);
    localStorage.setItem(config.storageKeyName, file.name);
    if (type === "resume") {
      resumeRemovedInTab = false;
      ocrChangedInTab = true;
    }
    showFileDisplay(type, file.name);
    refreshHeader();
  } catch (error) {
    console.error(error);
    showToast(
      `Could not process your ${type.replace("_", " ")}. Please try a different file.`,
      "error",
    );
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
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");
      canvas.height = viewport.height;
      canvas.width = viewport.width;
      await page.render({ canvasContext: context, viewport }).promise;
      images.push(canvas.toDataURL("image/jpeg", 0.8).split(",")[1]);
    }
  } catch (e) {
    console.error(e);
  }
  return images;
}

// The profile fields read from the CV, or null when they could not be read. store: true also stores the CV in memory
// (readAndStoreCv); otherwise nothing is stored (a text file, or no sharing consent yet).
async function extractProfileData(images, text, { store = false } = {}) {
  if (!currentUser) return null;
  try {
    const result = store
      ? await readAndStoreCv("")
      : await readCvForProfile(
        { token: await accessToken(), images, pdfText: text, store: false },
        { timeoutMs: CV_READ_TIMEOUT_MS },
      );
    if (!result.fields) {
      if (result.reason === "timeout") showToast("Reading your resume took too long, so we stopped waiting. Please fill in the details yourself or try again later.", "warning", 9000);
      else if (result.reason === "limit" && result.message && !result.reported) showToast(result.message, "warning", 8000);
      return null;
    }
    const parsed = parseGeminiJson(result.fields);
    if (!parsed) return null;
    if (parsed.is_valid_cv === false) {
      return {
        is_valid: false,
        message: "The uploaded file does not appear to be a valid Resume/CV.",
      };
    }
    return { is_valid: true, data: parsed };
  } catch (e) {
    console.error(e);
  }
  return null;
}

function parseGeminiJson(text) {
  try {
    return JSON.parse(
      text
        .replace(/```json/g, "")
        .replace(/```/g, "")
        .trim(),
    );
  } catch (e) {
    return null;
  }
}

// =================== CV REALLY ON FILE (scripts/cv-on-file.js) ===================
// A profile can name a CV whose upload never reached storage; recruiters then get nothing. hire.mystudentclub.com
// checks the stored file; when it is missing, "Add resume" stops counting and the student is asked to upload again.
function cvKnownMissing() {
  const v = readCvOnFile(localStorage, currentUser?.id || null);
  return Boolean(v && v.state === "no");
}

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
  renderCvNotice(missing ? "missing" : null);
}

// =================== SENDING THE CV TO STORAGE (scripts/cv-upload.js) ===================
// The CV is sent as soon as it is picked (once sharing consent is ticked, which Save needs here), not only on Save,
// and its pages are kept in memory for a retry: localStorage holds about 5 MB for the whole site, so the copy there
// can be missing (7 Dec 2026: 430 profiles in 14 days named a CV that never reached storage). A copy left in
// localStorage by an earlier visit is used when there is none in memory. State: cvInMemory and cvSending (top of file).
function currentCvCopy() {
  const uid = currentUser?.id;
  if (!uid) return null;
  if (cvInMemory && cvInMemory.uid === uid && cvInMemory.images?.length) return cvInMemory;
  try {
    const images = JSON.parse(localStorage.getItem("userCVImages") || "[]");
    if (Array.isArray(images) && images.length) {
      // Pages left by an earlier visit: already stored if hire.msc said so, so Save does not resend them
      // (and cannot raise a false alarm when a resend fails).
      const known = readCvOnFile(localStorage, uid);
      cvInMemory = {
        uid, images, pdf: "", text: localStorage.getItem("userCVText") || "",
        stored: Boolean(known && known.state === "yes"), ocrText: "", ...freshUpload(),
      };
      return cvInMemory;
    }
  } catch (_) { /* unreadable copy: treated as none */ }
  return null;
}

function rememberCv(images, pdf, text) {
  cvInMemory = currentUser?.id && images?.length
    ? { uid: currentUser.id, images, pdf: pdf || "", text: text || "", stored: false, ocrText: "", ...freshUpload() }
    : null;
}

// A new upload: its own id, when it was made (an id is sent again for at most UPLOAD_ID_RETRY_MS: the Worker refuses
// older ones) and how it was first sent ("plain" or "fields": a retry of the same id is always sent the same way, so
// an auto-fill upload, which the Worker stores only once the AI found it is a CV, never becomes an unchecked plain one).
function freshUpload() {
  return { uploadId: newUploadId(), uploadIdAt: Date.now(), uploadMode: "" };
}

// Before a send: an id past its retry lifetime is replaced (a new upload).
function keepUploadIdFresh(cv) {
  if (!cv.uploadIdAt || Date.now() - cv.uploadIdAt > UPLOAD_ID_RETRY_MS) Object.assign(cv, freshUpload());
}

async function accessToken() {
  try {
    const { data: { session } } = await supabaseClient.auth.getSession();
    return session?.access_token || "";
  } catch (_) {
    return "";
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
  renderCvNotice("sending");
  const sending = (async () => {
    keepUploadIdFresh(cv);
    const token = await accessToken();
    const args = { token, images: cv.images, pdf: cv.pdf, pdfText: cv.text, uploadId: cv.uploadId };
    let result;
    if (cv.uploadMode === "fields") {
      // This id was first sent as an auto-fill: sent again the same way (the Worker stores it only once the AI found
      // it is a CV). The fields are not used here.
      const read = await readCvForProfile({ ...args, portalType: cv.portalType || "" }, { timeoutMs: CV_READ_TIMEOUT_MS });
      result = { stored: read.stored, ocrText: read.ocrText, reason: read.reason || "server", message: read.message, detail: read.error, uploadState: read.uploadState };
    } else {
      cv.uploadMode = "plain";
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
    try { localStorage.setItem("userCVText", result.ocrText); } catch (_) { /* storage full */ }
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
  if (result.uploadState === "failed" || result.uploadState === "expired") Object.assign(cv, freshUpload());
  // Not marked "no CV" here: an earlier CV may still be in storage, and hire.msc's check says which.
  console.error("CV did not reach storage:", result.reason, result.detail);
  clearCloudSyncFlag();
  renderCvNotice("failed", result.reason, result.message);
  showToast(cvUploadFailureMessage(result.reason, result.message), "error", 10000);
  refreshHeader();
  return false;
}

// The auto-fill with consent: one call stores the CV in memory and reads the profile fields from it.
// Returns { fields, stored, reason, error, message } (readCvForProfile in cv-upload.js).
function readAndStoreCv(portalType) {
  const cv = currentCvCopy();
  if (!cv) return Promise.resolve({ fields: "", stored: false, reason: "no-pages", error: "", message: "" });
  const run = async () => {
    const wasStored = cv.stored;
    const token = await accessToken();
    if (!wasStored) {
      keepUploadIdFresh(cv);
      if (!cv.uploadMode) cv.uploadMode = "fields";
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
    let upload = { stored: result.stored, ocrText: result.ocrText, reason: result.reason || "server", message: result.message, detail: result.error, uploadState: result.uploadState };
    const plainUpload = () => sendCvToStorage(
      { token, images: cv.images, pdf: cv.pdf, pdfText: cv.text, uploadId: cv.uploadId },
      { timeoutMs: CV_BACKUP_TIMEOUT_MS },
    );
    // Today's auto-fills are used up: the Worker refused the whole call (before storing anything, so the same
    // upload id is still unused), and the CV still has to be stored: a deliberate plain upload.
    if (!result.stored && result.error === "daily_fields") {
      cv.uploadMode = "plain";
      upload = await plainUpload();
    }
    // We stopped waiting (or the answer was cut off), and readCvForProfile already asked about this upload. Never a
    // plain upload here: that would store a file the AI did not check. Instead:
    //   "pending" (the Worker is still on it): asked once more after a pause;
    //   "unknown" (the Worker never got it): the SAME auto-fill again, same id (the Worker never stores an id twice);
    //   "failed" / "expired" / not decided: the student is told and "Upload it now" starts over.
    if (!result.stored && result.error !== "daily_fields" && result.uploadState === "pending") {
      await new Promise((resolve) => setTimeout(resolve, 20000));
      const state = await checkCvUpload(token, cv.uploadId);
      upload = { ...upload, stored: state === "current" || state === "replaced", uploadState: state || "pending" };
    } else if (!result.stored && result.uploadState === "unknown" && (result.reason === "timeout" || result.reason === "network")) {
      const again = await readCvForProfile(readArgs, { timeoutMs: CV_READ_TIMEOUT_MS });
      if (again.fields) result = again;
      upload = { stored: again.stored, ocrText: again.ocrText, reason: again.reason || "server", message: again.message, detail: again.error, uploadState: again.uploadState };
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
    renderCvNotice("sending");
    return run();
  });
  const sending = job.then((r) => r.stored, () => false)
    .finally(() => { if (cvSending === sending) { cvSending = null; cvSendingFor = null; } });
  cvSending = sending;
  return job;
}

// Leaving mid-upload cancels it (Cloudflare counted 217 such cut-off uploads in the week to 7 Dec), so ask first.
window.addEventListener("beforeunload", (event) => {
  if (!cvSending) return;
  event.preventDefault();
  event.returnValue = "";
});

// kind: null (no notice) | "missing" | "sending" | "failed".
function renderCvNotice(kind, reason = "", message = "") {
  const section = document.getElementById("sec-resume");
  if (!section) return;
  let note = document.getElementById("cvOnFileNotice");
  if (!kind) { note?.remove(); return; }
  if (!note) {
    note = document.createElement("div");
    note.id = "cvOnFileNotice";
    note.setAttribute("role", "alert");
    const sub = section.querySelector(".p2-card-sub");
    (sub || section.firstElementChild)?.after(note);
  }
  const sending = kind === "sending";
  note.style.cssText = "margin:10px 0 12px;padding:12px 14px;border-radius:10px;font-size:14px;line-height:1.45;"
    + (sending ? "background:#eef2ff;border:1px solid #a5b4fc;color:#3730a3;" : "background:#fff4e5;border:1px solid #f5a623;color:#7a4500;");
  note.replaceChildren();
  const title = document.createElement("strong");
  const text = document.createElement("span");
  if (sending) {
    title.textContent = "Uploading your resume… ";
    text.textContent = "Please keep this page open until it is done.";
    note.append(title, text);
    return;
  }
  const hasCopy = Boolean(currentCvCopy());
  title.textContent = kind === "failed" ? "Your resume did not upload. " : "Your resume is not on our servers yet. ";
  text.textContent = kind === "failed"
    ? cvUploadFailureMessage(reason, message) + " Until it is uploaded, recruiters cannot see it and you cannot apply to MSC jobs."
    : "Recruiters cannot see it and you cannot apply to MSC jobs until it is uploaded.";
  const button = document.createElement("button");
  button.type = "button";
  button.id = "cvOnFileAction";
  button.style.cssText = "display:inline-block;margin-top:8px;padding:8px 14px;border:0;border-radius:8px;background:#4f46e5;color:#fff;font:600 13px Poppins,Arial,sans-serif;cursor:pointer;";
  button.textContent = hasCopy ? "Upload it now" : "Choose your resume";
  button.addEventListener("click", () => {
    if (!currentCvCopy()) {
      const input = document.getElementById("resume");
      if (!input) return;
      input.value = ""; // so picking the same file again still counts as a change
      input.click();
      return;
    }
    // Storing needs the sharing consent on this site (Save asks for it too).
    if (!document.getElementById("cvSharingConsent")?.checked) {
      const modal = document.getElementById("consentRequiredModal");
      if (modal) modal.style.display = "flex";
      return;
    }
    storeCvNow().catch(console.error);
  });
  note.append(title, text, document.createElement("br"), button);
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

// =================== DPDP CONSENT MANAGEMENT ===================
const CONSENT_TEXT =
  "I consent to My Student Club sharing my CV and profile details with registered companies and recruiters for job-matching purposes.";

async function loadConsentStatus() {
  const user = currentUser || (await supabaseClient.auth.getSession())?.data?.session?.user;
  if (!user) return;
  try {
    const { data, error } = await supabaseClient
      .from("consentform")
      .select("cv_sharing_consent, consented_at, withdrawn_at")
      .eq("user_id", user.id)
      .maybeSingle();

    const checkbox = document.getElementById("cvSharingConsent");
    const statusText = document.getElementById("consentStatusText");
    const privacyStatus = document.getElementById("privacyConsentStatus");
    const privacyDate = document.getElementById("privacyConsentDate");

    if (data && data.cv_sharing_consent) {
      localStorage.setItem("msc_cv_consent_given", "true");
      if (checkbox) checkbox.checked = true;
      const dateStr = data.consented_at
        ? new Date(data.consented_at).toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          })
        : "—";
      if (statusText) statusText.textContent = "Consent given on " + dateStr;
      if (privacyStatus) {
        privacyStatus.textContent = "Active";
        privacyStatus.style.color = "#16A34A";
      }
      if (privacyDate) privacyDate.textContent = dateStr;
    } else {
      localStorage.setItem("msc_cv_consent_given", "false");
      if (checkbox) checkbox.checked = false;
      if (statusText) statusText.textContent = data ? "Consent withdrawn" : "";
      if (privacyStatus) {
        privacyStatus.textContent = "Not provided";
        privacyStatus.style.color = "";
      }
      if (privacyDate) privacyDate.textContent = "—";
    }
  } catch (e) {
    console.log("Could not load consent status:", e);
  }
}

async function saveConsentRecord(isConsented) {
  const user = currentUser || (await supabaseClient.auth.getSession())?.data?.session?.user;
  if (!user) return false;
  const now = new Date().toISOString();
  const payload = {
    user_id: user.id,
    cv_sharing_consent: isConsented,
    consent_text: CONSENT_TEXT,
    user_agent: navigator.userAgent,
    updated_at: now,
  };
  if (isConsented) {
    payload.consented_at = now;
    payload.withdrawn_at = null;
  } else {
    payload.withdrawn_at = now;
  }

  try {
    const { error } = await supabaseClient
      .from("consentform")
      .upsert(payload, { onConflict: "user_id" });
    if (error) throw error;
    if (isConsented) {
      localStorage.setItem("msc_cv_consent_given", "true");
    } else {
      localStorage.setItem("msc_cv_consent_given", "false");
    }
    return true;
  } catch (e) {
    console.error("Failed to save consent record:", e);
    showToast(
      "Could not save consent preference. Please try again.",
      "error",
    );
    return false;
  }
}

function updatePrivacyCard(isConsented) {
  const privacyStatus = document.getElementById("privacyConsentStatus");
  const privacyDate = document.getElementById("privacyConsentDate");
  if (isConsented) {
    if (privacyStatus) {
      privacyStatus.textContent = "Active";
      privacyStatus.style.color = "#16A34A";
    }
    if (privacyDate)
      privacyDate.textContent = new Date().toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
  } else {
    if (privacyStatus) {
      privacyStatus.textContent = "Not provided";
      privacyStatus.style.color = "";
    }
    if (privacyDate) privacyDate.textContent = "—";
  }
}

// =================== RESUME VIEWER ===================
const ZOOM_LEVELS = [75, 100, 125, 150, 175, 200, 250];
let currentZoomIndex = 1; // Default 100%

function applyZoomLevel(zoomPct) {
    const pagesEl = document.getElementById('resumeViewerPages');
    const zoomLevelEl = document.getElementById('resumeViewerZoomLevel');
    if (zoomLevelEl) zoomLevelEl.textContent = `${zoomPct}%`;
    if (!pagesEl) return;

    const pageWraps = pagesEl.querySelectorAll('.p2-pdf-page-wrap');
    const containerWidth = pagesEl.clientWidth ? (pagesEl.clientWidth - 20) : (window.innerWidth - 20);
    const baseWidth = Math.min(containerWidth > 0 ? containerWidth : 680, 680);
    const targetWidth = Math.round(baseWidth * (zoomPct / 100));

    pageWraps.forEach(wrap => {
        if (zoomPct === 100) {
            wrap.style.width = '100%';
            wrap.style.maxWidth = `${baseWidth}px`;
            wrap.style.minWidth = '';
        } else {
            wrap.style.width = `${targetWidth}px`;
            wrap.style.maxWidth = `${targetWidth}px`;
            wrap.style.minWidth = `${targetWidth}px`;
        }
    });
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

let pinchStartDist = 0;
function initResumePinchZoom() {
    const pagesEl = document.getElementById('resumeViewerPages');
    if (!pagesEl || pagesEl.dataset.pinchBound) return;
    pagesEl.dataset.pinchBound = 'true';

    pagesEl.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
            pinchStartDist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
        }
    }, { passive: true });

    pagesEl.addEventListener('touchmove', (e) => {
        if (e.touches.length === 2 && pinchStartDist > 0) {
            const currentDist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY
            );
            const delta = currentDist - pinchStartDist;
            if (delta > 35 && currentZoomIndex < ZOOM_LEVELS.length - 1) {
                zoomResume('in');
                pinchStartDist = currentDist;
            } else if (delta < -35 && currentZoomIndex > 0) {
                zoomResume('out');
                pinchStartDist = currentDist;
            }
        }
    }, { passive: true });

    pagesEl.addEventListener('touchend', (e) => {
        if (e.touches.length < 2) pinchStartDist = 0;
    }, { passive: true });
}

function initResumePan() {
    const pagesEl = document.getElementById('resumeViewerPages');
    if (!pagesEl || pagesEl.dataset.panBound) return;
    pagesEl.dataset.panBound = 'true';

    let isDown = false;
    let startX = 0, startY = 0;
    let scrollLeft = 0, scrollTop = 0;

    pagesEl.addEventListener('mousedown', (e) => {
        if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
        isDown = true;
        startX = e.pageX - pagesEl.offsetLeft;
        startY = e.pageY - pagesEl.offsetTop;
        scrollLeft = pagesEl.scrollLeft;
        scrollTop = pagesEl.scrollTop;
    });

    window.addEventListener('mousemove', (e) => {
        if (!isDown) return;
        e.preventDefault();
        pagesEl.style.cursor = 'grabbing';
        const x = e.pageX - pagesEl.offsetLeft;
        const y = e.pageY - pagesEl.offsetTop;
        const walkX = x - startX;
        const walkY = y - startY;
        pagesEl.scrollLeft = scrollLeft - walkX;
        pagesEl.scrollTop = scrollTop - walkY;
    });

    window.addEventListener('mouseup', () => {
        if (isDown) {
            isDown = false;
            pagesEl.style.cursor = '';
        }
    });
}

async function openResumePreview() {
    const modal      = document.getElementById('resumeViewerModal');
    const pagesEl    = document.getElementById('resumeViewerPages');
    const loading    = document.getElementById('resumeViewerLoading');
    const errEl      = document.getElementById('resumeViewerError');
    const titleEl    = document.getElementById('resumeViewerFilename');
    const countEl    = document.getElementById('resumeViewerPageCount');
    if (!modal) return;

    // Reset zoom state
    currentZoomIndex = 1;
    applyZoomLevel(100);
    initResumePinchZoom();
    initResumePan();

    // Bind zoom controls directly to ensure active events
    const zoomInBtn = document.getElementById('resumeViewerZoomIn');
    if (zoomInBtn) zoomInBtn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); zoomResume('in'); };
    const zoomOutBtn = document.getElementById('resumeViewerZoomOut');
    if (zoomOutBtn) zoomOutBtn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); zoomResume('out'); };
    const closeBtn = document.getElementById('resumeViewerClose');
    if (closeBtn) closeBtn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); closeResumePreview(); };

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
            wrap.addEventListener('touchend', (e) => {
                const now = Date.now();
                if (now - lastTapTime < 320 && now - lastTapTime > 0) {
                    e.preventDefault();
                    if (currentZoomIndex === 1) {
                        currentZoomIndex = ZOOM_LEVELS.indexOf(150); // 150%
                    } else {
                        currentZoomIndex = 1; // 100%
                    }
                    applyZoomLevel(ZOOM_LEVELS[currentZoomIndex]);
                }
                lastTapTime = now;
            });

            wrap.addEventListener('dblclick', (e) => {
                e.preventDefault();
                if (currentZoomIndex === 1) {
                    currentZoomIndex = ZOOM_LEVELS.indexOf(150);
                } else {
                    currentZoomIndex = 1;
                }
                applyZoomLevel(ZOOM_LEVELS[currentZoomIndex]);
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
        applyZoomLevel(ZOOM_LEVELS[currentZoomIndex]);

    } catch (err) {
        loading.style.display = 'none';
        errEl.style.display = 'flex';
        console.warn('Resume preview failed:', err.message);
    }
}

function closeResumePreview() {
    const modal   = document.getElementById('resumeViewerModal');
    const pagesEl = document.getElementById('resumeViewerPages');
    if (modal)   modal.style.display = 'none';
    if (pagesEl) pagesEl.innerHTML = '';
    document.body.style.overflow = '';
    currentZoomIndex = 1;
    applyZoomLevel(100);
}

// =================== SAVE ===================
async function handleSave(e) {
  e.preventDefault();

  const resumeInput = document.getElementById("resume");
  if (resumeInput && resumeInput.files && resumeInput.files[0]) {
    if (resumeInput.files[0].size > 5 * 1024 * 1024) {
      showToast(
        "Resume file size exceeds the 5 MB limit. Please upload a smaller file.",
        "error",
      );
      hideFileDisplay("resume");
      return;
    }
  }

  const hasResumeLocallyOrRemote =
    localStorage.getItem("userCVImages") ||
    localStorage.getItem("userCVFileName") ||
    localStorage.getItem("userCVText") ||
    document.getElementById("resume-filename")?.textContent?.trim();

  if (!hasResumeLocallyOrRemote) {
    showToast(
      "Please upload your resume. It is required to use the AI features.",
      "warning",
    );
    return;
  }

  // DPDP Act: Block save if CV is uploaded but consent not given
  const consentCheckbox = document.getElementById("cvSharingConsent");
  if (consentCheckbox && !consentCheckbox.checked) {
    const modal = document.getElementById("consentRequiredModal");
    if (modal) modal.style.display = "flex";
    return;
  }

  const summaryField = document.getElementById("profile_summary");
  const headlineField = document.getElementById("headline");
  if (headlineField && summaryField) {
    headlineField.value = (summaryField.value || "").trim();
  }

  const btnText = saveBtn.querySelector(".btn-text");
  const spinner = saveBtn.querySelector(".fa-spinner");
  const originalText = btnText.textContent;
  btnText.textContent = "Saving...";
  spinner.style.display = "inline-block";
  saveBtn.disabled = true;

  const formData = new FormData(profileForm);
  const profileData = Object.fromEntries(formData.entries());
  profileInSave = profileData;
  delete profileData.resume;
  delete profileData.cover_letter;
  // Persist the CV filename so the resume display survives localStorage wipes
  const cvFileName = localStorage.getItem("userCVFileName");
  if (cvFileName) profileData.cv_filename = cvFileName;
  if (currentUser?.email) {
    profileData.email = currentUser.email;
  }

  let ocrText = localStorage.getItem("userCVText") || "";

  let syncSuccess = false;
  let hasImagesToSync = false;

  // The CV normally reached storage when it was picked (storeCvNow). Save sends it again only when this tab has a
  // copy that has not got there yet: an upload that failed, one held back until consent, or pages left in
  // localStorage by an earlier visit. Consent is checked above: Save stops without it.
  const cvCopy = currentCvCopy();
  if (cvCopy) {
    hasImagesToSync = true;
    if (!cvCopy.stored) btnText.textContent = "Uploading resume...";
    syncSuccess = await storeCvNow();
    ocrText = localStorage.getItem("userCVText") || ocrText;
  }

  if (profileData.job_preference) {
    const prev = localStorage.getItem("userJobPreference");
    localStorage.setItem("userJobPreference", profileData.job_preference);
    // Clear the one-shot redirect flag so the new preferred portal is honoured next visit to index.html
    if (prev !== profileData.job_preference)
      sessionStorage.removeItem("msc_portal_redirected");
  }

  try {
    // Read the latest row and merge: never write this tab's whole form over newer app edits or
    // over keys this form has no input for. The write is conditioned on the updated_at just read
    // (as the app does), so an app save landing in between is merged, not lost.
    let removingResume = resumeRemovedInTab;
    if (removingResume) {
      // The Worker removes the CV (a new generation with no CV) and clears its text with that generation. When it
      // cannot, the CV stays on file here too and the next save tries again.
      const out = await removeStoredCv(await accessToken());
      if (!out.removed) {
        removingResume = false;
        showToast("We could not remove your resume just now. Please try again in a minute.", "warning", 9000);
      }
    }
    const sendingOcr = !removingResume && ocrChangedInTab && !!ocrText.trim();
    let merged = null;
    let lastRecord = null;
    let written = false;
    for (let attempt = 0; attempt < 3 && !written; attempt++) {
      const { data: row, error: readError } = await supabaseClient
        .from("profiles")
        .select("profile, updated_at")
        .eq("uuid", currentUser.id)
        .maybeSingle();
      if (readError) throw readError;
      merged = mergeProfileForSave(row?.profile, profileData, profileSaveBaseline);
      if (removingResume) {
        delete merged.cv_filename;
        delete merged.cv_cloud_synced;
      }
      const record = { profile: merged, updated_at: new Date().toISOString() };
      // ocr_cv is written by the resume Worker only (with the upload's or the removal's generation), never here.
      lastRecord = record;
      if (!row) {
        const { error } = await supabaseClient
          .from("profiles")
          .upsert({ uuid: currentUser.id, ...record });
        if (error) throw error;
        written = true;
        break;
      }
      const { data: updated, error } = await supabaseClient
        .from("profiles")
        .update(record)
        .eq("uuid", currentUser.id)
        .eq("updated_at", row.updated_at)
        .select("uuid");
      if (error) throw error;
      written = Array.isArray(updated) && updated.length > 0;
    }
    if (!written) {
      const { error } = await supabaseClient
        .from("profiles")
        .upsert({ uuid: currentUser.id, ...lastRecord });
      if (error) throw error;
    }
    if (removingResume) resumeRemovedInTab = false;
    if (sendingOcr) ocrChangedInTab = false;
    localStorage.setItem("userProfileData", JSON.stringify(merged));
    // The new baseline is what was written for this tab's keys, not the live form.
    profileSaveBaseline = Object.fromEntries(
      Object.keys(profileData).map((key) => [key, merged[key] ?? ""]),
    );
    const serverWasNewer = Object.keys(profileData).some(
      (key) => !sameProfileValue(merged[key], profileData[key]),
    );
    if (serverWasNewer) populateForm(merged);
    if (!hasImagesToSync || syncSuccess) {
      setCloudSyncFlag();
    } else {
      clearCloudSyncFlag();
    }
    lastUpdatedISO = new Date().toISOString();
    refreshHeader();

    // Save consent record (Only if the Storer API has successfully completed the resume storage process)
    if (consentCheckbox && consentCheckbox.checked && syncSuccess) {
      await saveConsentRecord(true);
      updatePrivacyCard(true);
      const statusText = document.getElementById("consentStatusText");
      if (statusText)
        statusText.textContent =
          "Consent given on " +
          new Date().toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          });
    }

    showToast("Profile saved successfully!", "success", 8000);

    const redirectUrl = new URLSearchParams(window.location.search).get(
      "redirect",
    );
    if (redirectUrl) window.location.href = decodeURIComponent(redirectUrl);
  } catch (e) {
    console.error(e);
    showToast(
      "Profile saved to your browser, but failed to sync to the server. You can continue using the site.",
      "warning",
      10000,
    );
  } finally {
    btnText.textContent = originalText;
    spinner.style.display = "none";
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
  const nameVal = (d.name || "").trim();
  document.getElementById("displayName").textContent = nameVal || "Your Name";
  document.getElementById("avatarImg").src =
    `https://ui-avatars.com/api/?name=${encodeURIComponent(nameVal || "U")}&background=e8e8e8&color=555&size=96&bold=true`;

  // Header details
  document.getElementById("hdLocation").textContent =
    d.current_location || "Add location";
  document.getElementById("hdPhone").textContent =
    d.contact_number || "Add mobile number";
  document.getElementById("hdExperience").textContent =
    d.total_experience || "Fresher";
  document.getElementById("hdEmail").textContent =
    d.email || (currentUser ? currentUser.email : "Add email");
  document.getElementById("hdNotice").textContent =
    d.notice_period || "Add availability to join";
  const hdLinkedinItem = document.getElementById("hdLinkedinItem");
  const hdLinkedinLink = document.getElementById("hdLinkedinLink");
  if (hdLinkedinItem && hdLinkedinLink) {
    const linkedinRaw = (d.linkedin_url || "").trim();
    if (linkedinRaw) {
      const linkedinUrl = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(linkedinRaw)
        ? linkedinRaw
        : `https://${linkedinRaw}`;
      hdLinkedinLink.href = linkedinUrl;
      hdLinkedinLink.textContent = linkedinRaw;
      hdLinkedinItem.style.display = "flex";
    } else {
      hdLinkedinLink.removeAttribute("href");
      hdLinkedinLink.textContent = "";
      hdLinkedinItem.style.display = "none";
    }
  }
  const summaryVal = (d.profile_summary || d.headline || "").trim();
  const hdSummaryWrap = document.getElementById("hdSummaryWrap");
  const hdSummaryText = document.getElementById("hdSummaryText");
  if (hdSummaryWrap && hdSummaryText) {
    if (summaryVal) {
      hdSummaryWrap.style.display = "block";
      hdSummaryText.textContent =
        summaryVal.length > 260 ? `${summaryVal.slice(0, 260)}...` : summaryVal;
    } else {
      hdSummaryWrap.style.display = "none";
      hdSummaryText.textContent = "";
    }
  }

  // Last updated
  if (lastUpdatedISO) {
    const dt = new Date(lastUpdatedISO);
    const day = dt.getDate().toString().padStart(2, "0");
    const mon = dt.toLocaleString("default", { month: "short" });
    const yr = dt.getFullYear();
    document.querySelector("#lastUpdated span").textContent =
      `${day}${mon}, ${yr}`;
  }

  // ---- Completeness calc ----
  const pref = d.job_preference || "";
  const needsCTC = ["fresher", "semi"].includes(pref);
  const hasEducation = !!(
    (d.ca_final_course || "").trim() ||
    (d.ca_inter_course || "").trim() ||
    (d.ca_found_course || "").trim() ||
    (d.grad_degree || "").trim() ||
    (d.class12_board || "").trim() ||
    (d.class10_board || "").trim() ||
    (d.other_edu_course || "").trim() ||
    (d.other_edu_level || "").trim()
  );
  const hasExperience = !!(
    (d.total_experience || "").trim() ||
    (d.emp_company_name || "").trim() ||
    (d.emp_job_title || "").trim() ||
    (d.emp_exp_years || "").trim() ||
    (d.emp_exp_months || "").trim() ||
    (d.articleship_firm_name || "").trim() ||
    ((d.articleship_firm_type || "").trim() &&
      (d.articleship_firm_type || "").trim() !== "None") ||
    (d.industrial_training_company || "").trim()
  );
  const hasCurrentOrg = !!(
    (d.emp_company_name || "").trim() ||
    (d.articleship_firm_name || "").trim() ||
    (d.industrial_training_company || "").trim()
  );

  // Define tracked items: { label, icon, filled, boost }
  const items = [
    { label: "Add full name", icon: "fa-user", filled: !!nameVal, boost: 10 },
    {
      label: "Add mobile number",
      icon: "fa-phone-alt",
      filled: !!(d.contact_number || "").trim(),
      boost: 10,
    },
    {
      label: "Add location",
      icon: "fa-map-marker-alt",
      filled: !!(d.current_location || "").trim(),
      boost: 2,
    },
    // Gender counts towards 100% here too, as on www, where it gates Easy Apply (Padam, 22 Nov 2026).
    {
      label: "Add gender",
      icon: "fa-venus-mars",
      filled: !!String(d.gender || "").trim(),
      boost: 3,
    },
    {
      // A CV that never reached storage is no CV (scripts/cv-on-file.js, 25 Nov 2026): recruiters cannot see it.
      label: cvKnownMissing() ? "Upload your resume again" : "Add resume",
      icon: "fa-file-alt",
      filled: !!localStorage.getItem("userCVText") && !cvKnownMissing(),
      boost: 10,
    },
    {
      label: "Add profile summary",
      icon: "fa-heading",
      filled: !!(d.profile_summary || d.headline || "").trim(),
      boost: 8,
    },
    {
      label: "Add CA education",
      icon: "fa-graduation-cap",
      filled: hasEducation,
      boost: 10,
    },
    {
      label: "Add experience",
      icon: "fa-briefcase",
      filled: hasExperience,
      boost: 10,
    },
    {
      label: "Add notice period",
      icon: "fa-calendar-check",
      filled: !!(d.notice_period || "").trim(),
      boost: 5,
    },
    {
      label: "Add current organization",
      icon: "fa-building",
      filled: hasCurrentOrg,
      boost: 5,
    },
    {
      label: "Add job preference",
      icon: "fa-bullseye",
      filled: !!pref,
      boost: 5,
    },
  ];

  if (needsCTC) {
    items.push({
      label: "Add current CTC",
      icon: "fa-wallet",
      filled: !!(d.current_ctc || "").trim(),
      boost: 3,
    });
  }

  const totalBoost = items.reduce((s, i) => s + i.boost, 0);
  const filledBoost = items
    .filter((i) => i.filled)
    .reduce((s, i) => s + i.boost, 0);
  const pct = Math.round((filledBoost / totalBoost) * 100);
  const missing = items.filter((i) => !i.filled);

  // Progress ring
  const circumference = 2 * Math.PI * 54; // r=54
  const offset = circumference - (circumference * pct) / 100;
  document.getElementById("progressRing").style.strokeDashoffset = offset;
  document.getElementById("pctText").textContent = pct;

  // Change ring color based on %
  const ring = document.getElementById("progressRing");
  if (pct >= 80)
    ring.style.stroke = "#16A34A"; // green
  else if (pct >= 50)
    ring.style.stroke = "#457EFF"; // blue
  else ring.style.stroke = "#F97316"; // orange

  // Badge color
  const badge = document.getElementById("pctBadge");
  if (pct >= 80) badge.style.color = "#16A34A";
  else if (pct >= 50) badge.style.color = "#457EFF";
  else badge.style.color = "#F97316";

  // Missing card
  const missingList = document.getElementById("missingList");
  const missingCta = document.getElementById("missingCta");
  const missingCard = document.getElementById("missingCard");

  if (missing.length === 0) {
    missingCard.style.display = "none";
  } else {
    missingCard.style.display = "block";
    missingList.innerHTML = missing
      .slice(0, 4)
      .map(
        (m) =>
          `<div class="p2-missing-row">
                <i class="fas ${m.icon}"></i>
                <span>${m.label}</span>
                <span class="p2-boost-sm">↑ ${m.boost}%</span>
            </div>`,
      )
      .join("");
    document.getElementById("missingCount").textContent = missing.length;
  }

  // Update quick-link actions
  document.querySelectorAll(".p2-ql").forEach((link) => {
    const hrefTarget = link.getAttribute("href");
    const actionSpan = link.querySelector(".p2-ql-action");
    if (!actionSpan) return;
    let filled = false;
    if (hrefTarget === "#sec-resume")
      filled = !!localStorage.getItem("userCVText");
    else if (hrefTarget === "#sec-headline")
      filled = !!(d.profile_summary || d.headline || "").trim();
    else if (hrefTarget === "#sec-ca-education")
      filled = !!(
        (d.ca_final_course || "") +
        (d.ca_inter_course || "") +
        (d.ca_found_course || "") +
        (d.grad_degree || "") +
        (d.class12_board || "") +
        (d.class10_board || "") +
        (d.other_edu_course || "")
      ).trim();
    else if (hrefTarget === "#sec-experience")
      filled = !!(
        (d.total_experience || "").trim() ||
        (d.emp_company_name || "").trim() ||
        (d.emp_job_title || "").trim() ||
        (d.emp_exp_years || "").trim() ||
        (d.emp_exp_months || "").trim() ||
        (d.articleship_firm_name || "").trim() ||
        ((d.articleship_firm_type || "").trim() &&
          (d.articleship_firm_type || "").trim() !== "None") ||
        (d.industrial_training_company || "").trim()
      );
    else if (hrefTarget === "#sec-projects")
      filled = !!(d.project_title || "").trim();
    else if (hrefTarget === "#sec-career")
      filled = !!(
        (d.job_preference || "") +
        (d.current_industry || "") +
        (d.department || "") +
        (d.role_category || "") +
        (d.job_role || "") +
        (d.desired_job_type || "") +
        (d.desired_employment_type || "") +
        (d.preferred_shift || "") +
        (d.preferred_locations || "") +
        (d.expected_salary || "")
      ).trim();
    else if (hrefTarget === "#sec-certification")
      filled = !!(
        (d.cert_name || "") +
        (d.cert_issuer || "") +
        (d.cert_year || "")
      ).trim();
    else if (hrefTarget === "#sec-personal") filled = !!nameVal;

    if (filled) {
      actionSpan.textContent = "Edit";
      actionSpan.style.color = "#16A34A";
    } else {
      actionSpan.textContent = hrefTarget === "#sec-resume" ? "Upload" : "Add";
      actionSpan.style.color = "";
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
    const val = (value || "").toString().trim();
    el.textContent = val || fallback;
    el.style.color = val ? "var(--p2-text)" : "var(--p2-blue)";
  };

  const gender = (d.gender || "").trim();
  const marital = (d.marital_status || "").trim();
  const personalParts = [gender && gender.toLowerCase(), marital].filter(
    Boolean,
  );
  setPersonalValue("pd-personal", personalParts.join(", "), "Add more info");

  let dobText = "";
  if ((d.date_of_birth || "").trim()) {
    const dt = new Date(d.date_of_birth);
    if (!Number.isNaN(dt.getTime())) {
      const day = dt.getDate().toString().padStart(2, "0");
      const mon = dt.toLocaleString("default", { month: "short" });
      const yr = dt.getFullYear();
      dobText = `${day} ${mon} ${yr}`;
    }
  }
  setPersonalValue("pd-dob", dobText, "Add date of birth");
  setPersonalValue("pd-category", d.category, "Add Category");
  setPersonalValue("pd-work-permit", d.work_permit, "Add Work permit");
  setPersonalValue("pd-address", d.address, "Add Address");

  const langBody = document.getElementById("pd-lang-body");
  if (langBody) {
    const raw = (d.languages_json || "").trim();
    const rows = raw
      ? raw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((item) => {
            const parts = item.split("|").map((p) => p.trim());
            return {
              language: parts[0] || "",
              proficiency: parts[1] || "",
              read: parts[2] === "1",
              write: parts[3] === "1",
              speak: parts[4] === "1",
            };
          })
          .filter((r) => r.language)
      : [];

    if (!rows.length) {
      langBody.innerHTML =
        '<tr><td colspan="5" class="p2-lang-empty">Add languages</td></tr>';
    } else {
      langBody.innerHTML = rows
        .map(
          (r) => `
                <tr>
                    <td>${r.language}</td>
                    <td>${r.proficiency || "-"}</td>
                    <td>${r.read ? '<i class="fas fa-check"></i>' : ""}</td>
                    <td>${r.write ? '<i class="fas fa-check"></i>' : ""}</td>
                    <td>${r.speak ? '<i class="fas fa-check"></i>' : ""}</td>
                </tr>
            `,
        )
        .join("");
    }
  }

  // --- PROFILE SUMMARY ---
  const summaryVal = (d.profile_summary || d.headline || "").trim();
  const summaryEntry = document.getElementById("summary-entry-display");
  const summaryTextDisplay = document.getElementById("summary-text-display");
  const summaryBoost = document.getElementById("summaryBoost");
  const summaryEditToggle = document.getElementById("summaryEditToggle");
  if (summaryVal) {
    if (summaryEntry) summaryEntry.style.display = "block";
    if (summaryTextDisplay) summaryTextDisplay.textContent = summaryVal;
    if (summaryBoost) summaryBoost.style.display = "none";
    if (summaryEditToggle)
      summaryEditToggle.textContent = "Edit profile summary";
  } else {
    if (summaryEntry) summaryEntry.style.display = "none";
    if (summaryBoost) summaryBoost.style.display = "inline-block";
    if (summaryEditToggle)
      summaryEditToggle.textContent = "Add profile summary";
  }

  // --- CERTIFICATION ---
  const certName = (d.cert_name || "").trim();
  const certIssuer = (d.cert_issuer || "").trim();
  const certYear = (d.cert_year || "").trim();
  const certUrl = (d.cert_url || "").trim();
  const certEntry = document.getElementById("cert-entry-display");
  const certTitle = document.getElementById("cert-title-display");
  const certMeta = document.getElementById("cert-meta-display");
  const addCertLink = document.getElementById("addCertLink");
  const certEditToggle = document.getElementById("certEditToggle");
  const hasCertification = !!(certName || certIssuer || certYear || certUrl);
  if (hasCertification) {
    if (certEntry) certEntry.style.display = "block";
    if (certTitle) certTitle.textContent = certName || "Certification";
    if (certMeta) {
      const meta = [certIssuer, certYear, certUrl].filter(Boolean).join(" | ");
      certMeta.textContent = meta;
    }
    if (addCertLink) addCertLink.style.display = "none";
    if (certEditToggle) certEditToggle.textContent = "Edit";
  } else {
    if (certEntry) certEntry.style.display = "none";
    if (addCertLink) addCertLink.style.display = "flex";
    if (certEditToggle) certEditToggle.textContent = "Add";
  }

  // --- EDUCATION ---

  // CA Final display
  const finalCourse = (d.ca_final_course || "").trim();
  const finalDisplay = document.getElementById("edu-final-display");
  const addFinalLink = document.getElementById("addFinalLink");
  if (finalCourse) {
    finalDisplay.style.display = "block";
    document.getElementById("edu-final-title").textContent = finalCourse;
    let metaParts = [];
    const pref = d.job_preference || "";
    if (["articleship", "industrial"].includes(pref)) {
      const appMonth = (d.ca_final_app_month || "").trim();
      const appYear = (d.ca_final_app_year || "").trim();
      metaParts.push("Pursuing");
      if (appMonth && appYear)
        metaParts.push(`Expected: ${appMonth} ${appYear}`);
    } else {
      const clearMonth = (d.ca_final_clear_month || "").trim();
      const clearYear = (d.ca_final_clear_year || "").trim();
      const attType = (d.ca_final_attempts_type || "").trim();

      if (attType) {
        if (attType === "Other" && d.ca_final_attempts) {
          metaParts.push(`${d.ca_final_attempts} attempt(s)`);
        } else {
          metaParts.push("First Attempt");
        }
      }
      if (clearMonth && clearYear)
        metaParts.push(`Cleared: ${clearMonth} ${clearYear}`);
    }
    document.getElementById("edu-final-meta").textContent =
      metaParts.join(" · ");
    if (addFinalLink) addFinalLink.style.display = "none";
  } else {
    finalDisplay.style.display = "none";
    if (addFinalLink) addFinalLink.style.display = "flex";
  }

  // CA Inter display
  const interCourse = (d.ca_inter_course || "").trim();
  const interDisplay = document.getElementById("edu-inter-display");
  const addInterLink = document.getElementById("addInterLink");
  if (interCourse) {
    interDisplay.style.display = "block";
    document.getElementById("edu-inter-title").textContent = interCourse;
    let metaParts = [];
    const attType = (d.ca_inter_attempts_type || "").trim();
    if (attType) {
      if (attType === "Other" && d.ca_inter_attempts) {
        metaParts.push(`${d.ca_inter_attempts} attempt(s)`);
      } else {
        metaParts.push("First Attempt");
      }
    }
    const clearMonth = (d.ca_inter_clear_month || "").trim();
    const clearYear = (d.ca_inter_clear_year || "").trim();
    if (clearMonth && clearYear)
      metaParts.push(`Cleared: ${clearMonth} ${clearYear}`);
    document.getElementById("edu-inter-meta").textContent =
      metaParts.join(" · ");
    if (addInterLink) addInterLink.style.display = "none";
  } else {
    interDisplay.style.display = "none";
    if (addInterLink) addInterLink.style.display = "flex";
  }

  // CA Foundation display
  const foundCourse = (d.ca_found_course || "").trim();
  const foundDisplay = document.getElementById("edu-found-display");
  const addFoundLink = document.getElementById("addFoundLink");
  if (foundCourse) {
    foundDisplay.style.display = "block";
    document.getElementById("edu-found-title").textContent = foundCourse;
    let metaParts = [];
    const attType = (d.ca_found_attempts_type || "").trim();
    if (attType) {
      if (attType === "Other" && d.ca_found_attempts) {
        metaParts.push(`${d.ca_found_attempts} attempt(s)`);
      } else {
        metaParts.push("First Attempt");
      }
    }
    const clearMonth = (d.ca_found_clear_month || "").trim();
    const clearYear = (d.ca_found_clear_year || "").trim();
    if (clearMonth && clearYear)
      metaParts.push(`Cleared: ${clearMonth} ${clearYear}`);
    document.getElementById("edu-found-meta").textContent =
      metaParts.join(" · ");
    if (addFoundLink) addFoundLink.style.display = "none";
  } else {
    foundDisplay.style.display = "none";
    if (addFoundLink) addFoundLink.style.display = "flex";
  }

  // Graduation display
  const gradDegree = (d.grad_degree || "").trim();
  const gradDisplay = document.getElementById("edu-grad-display");
  const addGradLink = document.getElementById("addGradLink");
  if (gradDegree) {
    gradDisplay.style.display = "block";
    document.getElementById("edu-grad-title").textContent = gradDegree;
    let metaParts = [];
    if ((d.grad_university || "").trim())
      metaParts.push(d.grad_university.trim());
    if ((d.grad_year || "").trim()) metaParts.push(d.grad_year);
    if ((d.grad_percentage || "").trim())
      metaParts.push(d.grad_percentage.trim());
    document.getElementById("edu-grad-meta").textContent =
      metaParts.join(" · ");
    if (addGradLink) addGradLink.style.display = "none";
  } else {
    gradDisplay.style.display = "none";
    if (addGradLink) addGradLink.style.display = "flex";
  }

  // Class XII display
  const c12Board = (d.class12_board || "").trim();
  const c12Display = document.getElementById("edu-12-display");
  const addClass12Link = document.getElementById("addClass12Link");
  if (c12Board) {
    c12Display.style.display = "block";
    document.getElementById("edu-12-title").textContent =
      `Class XII — ${c12Board}`;
    let metaParts = [];
    if ((d.class12_school || "").trim())
      metaParts.push(d.class12_school.trim());
    if ((d.class12_year || "").trim()) metaParts.push(d.class12_year);
    if ((d.class12_percentage || "").trim())
      metaParts.push(d.class12_percentage.trim());
    document.getElementById("edu-12-meta").textContent = metaParts.join(" · ");
    if (addClass12Link) addClass12Link.style.display = "none";
  } else {
    c12Display.style.display = "none";
    if (addClass12Link) addClass12Link.style.display = "flex";
  }

  // Class X display
  const c10Board = (d.class10_board || "").trim();
  const c10Display = document.getElementById("edu-10-display");
  const addClass10Link = document.getElementById("addClass10Link");
  if (c10Board) {
    c10Display.style.display = "block";
    document.getElementById("edu-10-title").textContent =
      `Class X — ${c10Board}`;
    let metaParts = [];
    if ((d.class10_school || "").trim())
      metaParts.push(d.class10_school.trim());
    if ((d.class10_year || "").trim()) metaParts.push(d.class10_year);
    if ((d.class10_percentage || "").trim())
      metaParts.push(d.class10_percentage.trim());
    document.getElementById("edu-10-meta").textContent = metaParts.join(" · ");
    if (addClass10Link) addClass10Link.style.display = "none";
  } else {
    c10Display.style.display = "none";
    if (addClass10Link) addClass10Link.style.display = "flex";
  }

  // Other education display
  const otherEduCourse = (d.other_edu_course || "").trim();
  const otherEduLevel = (d.other_edu_level || "").trim();
  const otherEduDisplay = document.getElementById("edu-other-display");
  const addOtherEduLink = document.getElementById("addOtherEduLink");
  if (otherEduCourse || otherEduLevel) {
    otherEduDisplay.style.display = "block";
    document.getElementById("edu-other-title").textContent =
      otherEduCourse || otherEduLevel || "Other Education";
    let metaParts = [];
    if (otherEduLevel && otherEduCourse) metaParts.push(otherEduLevel);
    if ((d.other_edu_institute || "").trim())
      metaParts.push(d.other_edu_institute.trim());
    if ((d.other_edu_year || "").trim()) metaParts.push(d.other_edu_year);
    if ((d.other_edu_score || "").trim())
      metaParts.push(d.other_edu_score.trim());
    document.getElementById("edu-other-meta").textContent =
      metaParts.join(" | ");
    if (addOtherEduLink) addOtherEduLink.style.display = "none";
  } else {
    otherEduDisplay.style.display = "none";
    if (addOtherEduLink) addOtherEduLink.style.display = "flex";
  }

  // Update Education boost badge
  const eduBoost = document.getElementById("eduBoost");
  const hasEducation = !!(
    finalCourse ||
    interCourse ||
    foundCourse ||
    gradDegree ||
    c12Board ||
    c10Board ||
    otherEduCourse ||
    otherEduLevel
  );
  if (hasEducation) {
    eduBoost.style.display = "none";
  } else {
    eduBoost.style.display = "inline-block";
  }

  const eduEditToggle = document.getElementById("eduEditToggle");
  if (eduEditToggle) {
    eduEditToggle.textContent = hasEducation
      ? "Edit education"
      : "Add education";
  }

  // --- EMPLOYMENT ---

  // Current Employment display
  const currentCompany = (d.emp_company_name || "").trim();
  const currentTitle = (d.emp_job_title || "").trim();
  const orgDisplay = document.getElementById("emp-org-display");
  const addOrgLink = document.getElementById("addOrgLink");
  if (currentCompany || currentTitle) {
    orgDisplay.style.display = "block";
    document.getElementById("emp-org-title").textContent =
      currentTitle || currentCompany;
    let metaParts = [];
    if (currentTitle && currentCompany) {
      metaParts.push(currentCompany);
    }

    const expY = (d.emp_exp_years || "").trim();
    const expM = (d.emp_exp_months || "").trim();
    const expStr = [expY, expM].filter(Boolean).join(" ");
    if (expStr) metaParts.push(expStr);

    const type = (d.employment_type || "").trim();
    if (type) metaParts.push(type);

    document.getElementById("emp-org-meta").textContent = metaParts.join(" · ");
    if (addOrgLink) addOrgLink.style.display = "none";

    const empEditToggle = document.getElementById("empEditToggle");
    if (empEditToggle) empEditToggle.textContent = "Edit employment";
  } else {
    orgDisplay.style.display = "none";
    if (addOrgLink) addOrgLink.style.display = "flex";

    const empEditToggle = document.getElementById("empEditToggle");
    if (empEditToggle) empEditToggle.textContent = "Add employment";
  }

  // Articleship display
  const artFirm = (d.articleship_firm_name || "").trim();
  const artType = (d.articleship_firm_type || "").trim();
  const artDisplay = document.getElementById("emp-art-display");
  const addArtLink = document.getElementById("addArtLink");
  if (artFirm || (artType && artType !== "None")) {
    artDisplay.style.display = "block";
    document.getElementById("emp-art-title").textContent =
      artFirm || "Articleship";
    let metaParts = [];
    if (artType && artType !== "None") metaParts.push(artType);
    if ((d.articleship_domain || "").trim())
      metaParts.push(d.articleship_domain);
    document.getElementById("emp-art-meta").textContent = metaParts.join(" · ");
    if (addArtLink) addArtLink.style.display = "none";
  } else {
    artDisplay.style.display = "none";
    if (addArtLink) addArtLink.style.display = "flex";
  }

  // Industrial Training display
  const itCompany = (d.industrial_training_company || "").trim();
  const itDisplay = document.getElementById("emp-it-display");
  const addITLink = document.getElementById("addITLink");
  if (itCompany) {
    itDisplay.style.display = "block";
    document.getElementById("emp-it-title").textContent = itCompany;
    document.getElementById("emp-it-meta").textContent =
      "MSC Industrial Training Program";
    if (addITLink) addITLink.style.display = "none";
  } else {
    itDisplay.style.display = "none";
    if (addITLink) addITLink.style.display = "flex";
  }

  // Update Employment boost badge
  const empBoost = document.getElementById("empBoost");
  if (
    currentCompany ||
    currentTitle ||
    artFirm ||
    (artType && artType !== "None") ||
    itCompany
  ) {
    empBoost.style.display = "none";
  } else {
    empBoost.style.display = "inline-block";
  }

  // --- PROJECTS ---
  const projectTitle = (d.project_title || "").trim();
  const projectEntryDisplay = document.getElementById("project-entry-display");
  const addProjectLink = document.getElementById("addProjectLink");
  const projectEditToggle = document.getElementById("projectEditToggle");
  if (projectTitle) {
    if (projectEntryDisplay) projectEntryDisplay.style.display = "block";
    const projectTitleDisplay = document.getElementById(
      "project-title-display",
    );
    if (projectTitleDisplay) projectTitleDisplay.textContent = projectTitle;

    let metaParts = [];
    if ((d.project_tag || "").trim()) metaParts.push(d.project_tag.trim());
    if ((d.project_client || "").trim())
      metaParts.push(`Client: ${d.project_client.trim()}`);
    if ((d.project_status || "").trim())
      metaParts.push(d.project_status.trim());
    const workedFrom = [
      (d.project_worked_from_month || "").trim(),
      (d.project_worked_from_year || "").trim(),
    ]
      .filter(Boolean)
      .join(" ");
    if (workedFrom) metaParts.push(`Worked from: ${workedFrom}`);
    const projectMetaDisplay = document.getElementById("project-meta-display");
    if (projectMetaDisplay)
      projectMetaDisplay.textContent = metaParts.join(" | ");

    const projectDescDisplay = document.getElementById("project-desc-display");
    if (projectDescDisplay)
      projectDescDisplay.textContent = (d.project_details || "").trim();
    const attachmentName = (d.project_attachment_name || "").trim();
    const projectAttachmentDisplay = document.getElementById(
      "project-attachment-display",
    );
    if (projectAttachmentDisplay)
      projectAttachmentDisplay.textContent = attachmentName
        ? `Attachment: ${attachmentName}`
        : "";

    if (addProjectLink) addProjectLink.style.display = "none";
    if (projectEditToggle) projectEditToggle.textContent = "Edit project";
  } else {
    if (projectEntryDisplay) projectEntryDisplay.style.display = "none";
    if (addProjectLink) addProjectLink.style.display = "flex";
    if (projectEditToggle) projectEditToggle.textContent = "Add project";
  }

  // --- CAREER PROFILE ---
  const setCareerValue = (id, value, fallback) => {
    const el = document.getElementById(id);
    if (!el) return;
    const safeVal = (value || "").toString().trim();
    el.textContent = safeVal || fallback;
    el.style.color = safeVal ? "var(--p2-text)" : "var(--p2-blue)";
  };

  // Map job_preference value to display text
  const jobPortalMap = {
    industrial: "MSC Industrial Training Program",
    articleship: "Articleship",
    fresher: "CA Fresher",
    semi: "Semi Qualified CA",
    // Legacy sub-type values — kept for users who haven't re-saved their profile yet
    fresher_fresher: "CA Fresher",
    fresher_experienced: "CA Fresher",
    semi_fresher: "Semi Qualified CA",
    semi_experienced: "Semi Qualified CA",
  };
  const jobPrefValue = (d.job_preference || "").trim();
  const jobPortalDisplay = jobPortalMap[jobPrefValue] || "";
  setCareerValue("career-job-portal", jobPortalDisplay, "Add default portal");

  setCareerValue(
    "career-current-industry",
    d.current_industry,
    "Add current industry",
  );
  setCareerValue("career-department", d.department, "Add department");
  setCareerValue("career-role-category", d.role_category, "Add role category");
  setCareerValue("career-job-role", d.job_role, "Add job role");
  setCareerValue(
    "career-desired-job-type",
    d.desired_job_type,
    "Add desired job type",
  );
  setCareerValue(
    "career-desired-employment-type",
    d.desired_employment_type,
    "Add desired employment type",
  );
  setCareerValue(
    "career-preferred-shift",
    d.preferred_shift,
    "Add preferred shift",
  );
  setCareerValue(
    "career-preferred-location",
    d.preferred_locations,
    "Add preferred location",
  );
  setCareerValue(
    "career-expected-salary",
    d.expected_salary,
    "Add expected salary",
  );
}

// ============================================
// INIT
// ============================================
document.addEventListener("DOMContentLoaded", async () => {
  const user = await checkAuth();
  if (!user) return;
  if (profileForm) profileForm.setAttribute("novalidate", "novalidate");

  document.getElementById("email").value = user.email;
  attachEntryRemoveButtons();

  // ----- Job Preference Logic -----
  const jobPrefSelect = document.getElementById("job_preference");
  const joiningGroup = document.getElementById("earliest_joining_date_group");
  const artCompGroup = document.getElementById(
    "articleship_completion_date_group",
  );
  const ctcGroup = document.getElementById("current_ctc_group");

  // CA Final Groups handling
  function handleJobPrefChange() {
    const v = jobPrefSelect.value;
    if (joiningGroup) joiningGroup.style.display = "none";
    if (artCompGroup) artCompGroup.style.display = "none";
    if (ctcGroup) ctcGroup.style.display = "none";

    if (v === "industrial") {
      if (artCompGroup) artCompGroup.style.display = "block";
    } else if (["articleship", "fresher", "semi"].includes(v)) {
      if (joiningGroup) joiningGroup.style.display = "block";
    }
    if (["fresher", "semi"].includes(v)) {
      if (ctcGroup) ctcGroup.style.display = "block";
    }

    // Apply CA Final logic based on job preference
    const isAppearingStudent = ["articleship", "industrial"].includes(v);
    document.querySelectorAll(".ca_final_cleared_fields").forEach((el) => {
      if (el.classList.contains("attempts-count-group")) {
        const typeDropdown = document.getElementById("ca_final_attempts_type");
        if (
          !isAppearingStudent &&
          typeDropdown &&
          typeDropdown.value === "Other"
        ) {
          el.style.display = "flex"; // Restore if 'Other'
        } else {
          el.style.display = "none";
        }
      } else {
        el.style.display = isAppearingStudent ? "none" : "flex";
      }
    });
    document.querySelectorAll(".ca_final_appearance_fields").forEach((el) => {
      el.style.display = isAppearingStudent ? "flex" : "none";
    });
  }
  if (jobPrefSelect)
    jobPrefSelect.addEventListener("change", handleJobPrefChange);

  // ----- Domain Other -----
  const domainSelect = document.getElementById("articleship_domain");
  const domainOtherGroup = document.getElementById(
    "articleship_domain_other_group",
  );
  if (domainSelect && domainOtherGroup) {
    domainSelect.addEventListener("change", () => {
      domainOtherGroup.style.display =
        domainSelect.value === "Other" ? "block" : "none";
    });
  }

  // ----- Populate Years -----
  const currentYear = new Date().getFullYear();
  document.querySelectorAll(".populate-past-years").forEach((sel) => {
    for (let y = currentYear; y >= 1990; y--) {
      const opt = document.createElement("option");
      opt.value = opt.textContent = y;
      sel.appendChild(opt);
    }
  });
  document.querySelectorAll(".populate-future-years").forEach((sel) => {
    for (let y = currentYear; y <= currentYear + 10; y++) {
      const opt = document.createElement("option");
      opt.value = opt.textContent = y;
      sel.appendChild(opt);
    }
  });

  // ----- Attempts Dropdown Logic -----
  document.querySelectorAll(".attempts-dropdown").forEach((sel) => {
    sel.addEventListener("change", (e) => {
      const targetId = e.target.getAttribute("data-target");
      const targetEl = document.getElementById(targetId);
      if (targetEl) {
        targetEl.style.display = e.target.value === "Other" ? "flex" : "none";
      }
    });
  });

  // ----- Populate Employment Form Field Options -----
  const exp_years = document.getElementById("emp_exp_years");
  if (exp_years) {
    for (let i = 0; i <= 30; i++) {
      let opt = document.createElement("option");
      opt.value = i + (i === 1 ? " Year" : " Years");
      opt.textContent = i + (i === 1 ? " Year" : " Years");
      exp_years.appendChild(opt);
    }
  }
  const exp_months = document.getElementById("emp_exp_months");
  if (exp_months) {
    for (let i = 0; i <= 11; i++) {
      let opt = document.createElement("option");
      opt.value = i + (i === 1 ? " Month" : " Months");
      opt.textContent = i + (i === 1 ? " Month" : " Months");
      exp_months.appendChild(opt);
    }
  }

  // Employment Chips Selection
  const empChips = document.querySelectorAll("#emp_type_chips .p2-chip");
  empChips.forEach((chip) => {
    chip.addEventListener("click", function (e) {
      e.preventDefault();
      empChips.forEach((c) => c.classList.remove("selected"));
      this.classList.add("selected");
      const radio = this.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
    });
  });

  // Skills Tags Logic
  const skillsInput = document.getElementById("skills_input");
  const skillsContainer = document.getElementById("skills_container");
  const skillsHidden = document.getElementById("emp_skills_hidden");
  let skillsList = [];

  function renderSkills() {
    if (!skillsContainer) return;
    // clear old tags
    document.querySelectorAll(".p2-skill-tag").forEach((tag) => tag.remove());

    skillsList.forEach((skill, index) => {
      const tag = document.createElement("span");
      tag.className = "p2-skill-tag";
      tag.innerHTML = `${skill} <i class="fas fa-times" data-index="${index}"></i>`;
      skillsContainer.insertBefore(tag, skillsInput);
    });

    if (skillsHidden) skillsHidden.value = skillsList.join(", ");

    // Remove listener
    document.querySelectorAll(".p2-skill-tag i").forEach((closeBtn) => {
      closeBtn.addEventListener("click", (e) => {
        const idx = parseInt(e.target.getAttribute("data-index"));
        skillsList.splice(idx, 1);
        renderSkills();
      });
    });
  }

  if (skillsInput) {
    skillsInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === ",") {
        e.preventDefault();
        const val = this.value.trim().replace(/,$/, "");
        if (val && !skillsList.includes(val)) {
          skillsList.push(val);
          renderSkills();
        }
        this.value = "";
      } else if (
        e.key === "Backspace" &&
        this.value === "" &&
        skillsList.length > 0
      ) {
        skillsList.pop();
        renderSkills();
      }
    });

    skillsInput.addEventListener("blur", function () {
      const val = this.value.trim().replace(/,$/, "");
      if (val && !skillsList.includes(val)) {
        skillsList.push(val);
        renderSkills();
      }
      this.value = "";
    });

    if (skillsContainer) {
      skillsContainer.addEventListener("click", () => skillsInput.focus());
    }
  }

  // Personal Details: dynamic language editor
  const languagesHiddenInput = document.getElementById("languages_json");
  const langEditorRows = document.getElementById("lang-editor-rows");
  const addLanguageRowBtn = document.getElementById("addLanguageRowBtn");
  let personalLanguages = [];

  function parseLanguages(raw) {
    return (raw || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((item) => {
        const parts = item.split("|").map((p) => p.trim());
        return {
          language: parts[0] || "",
          proficiency: parts[1] || "Beginner",
          read: parts[2] === "1",
          write: parts[3] === "1",
          speak: parts[4] === "1",
        };
      })
      .filter((r) => r.language);
  }

  function serializeLanguages(rows) {
    return rows
      .filter((r) => (r.language || "").trim())
      .map(
        (r) =>
          `${r.language.trim()}|${r.proficiency || "Beginner"}|${r.read ? "1" : "0"}|${r.write ? "1" : "0"}|${r.speak ? "1" : "0"}`,
      )
      .join(", ");
  }

  function renderLanguageRows() {
    if (!langEditorRows) return;
    if (!personalLanguages.length) {
      personalLanguages = [
        {
          language: "",
          proficiency: "Beginner",
          read: false,
          write: false,
          speak: false,
        },
      ];
    }

    langEditorRows.innerHTML = personalLanguages
      .map(
        (r, idx) => `
            <div class="p2-lang-editor-row" data-index="${idx}">
                <input type="text" class="lang-name" value="${r.language || ""}" placeholder="e.g., English">
                <select class="lang-prof">
                    <option value="Beginner" ${r.proficiency === "Beginner" ? "selected" : ""}>Beginner</option>
                    <option value="Intermediate" ${r.proficiency === "Intermediate" ? "selected" : ""}>Intermediate</option>
                    <option value="Expert" ${r.proficiency === "Expert" ? "selected" : ""}>Expert</option>
                </select>
                <label class="lang-check-wrap"><input type="checkbox" class="lang-read" ${r.read ? "checked" : ""}></label>
                <label class="lang-check-wrap"><input type="checkbox" class="lang-write" ${r.write ? "checked" : ""}></label>
                <label class="lang-check-wrap"><input type="checkbox" class="lang-speak" ${r.speak ? "checked" : ""}></label>
                <button type="button" class="lang-remove" data-remove-index="${idx}" aria-label="Remove language"><i class="fas fa-times"></i></button>
            </div>
        `,
      )
      .join("");

    if (languagesHiddenInput) {
      languagesHiddenInput.value = serializeLanguages(personalLanguages);
    }
  }

  function loadLanguageRowsFromHidden() {
    if (!languagesHiddenInput) return;
    const parsed = parseLanguages(languagesHiddenInput.value || "");
    personalLanguages = parsed.length
      ? parsed
      : [
          {
            language: "",
            proficiency: "Beginner",
            read: false,
            write: false,
            speak: false,
          },
        ];
    renderLanguageRows();
  }

  if (langEditorRows) {
    langEditorRows.addEventListener("input", (e) => {
      const row = e.target.closest(".p2-lang-editor-row");
      if (!row) return;
      const idx = Number(row.getAttribute("data-index"));
      if (!personalLanguages[idx]) return;
      personalLanguages[idx].language =
        row.querySelector(".lang-name")?.value || "";
      personalLanguages[idx].proficiency =
        row.querySelector(".lang-prof")?.value || "Beginner";
      personalLanguages[idx].read = !!row.querySelector(".lang-read")?.checked;
      personalLanguages[idx].write =
        !!row.querySelector(".lang-write")?.checked;
      personalLanguages[idx].speak =
        !!row.querySelector(".lang-speak")?.checked;
      if (languagesHiddenInput)
        languagesHiddenInput.value = serializeLanguages(personalLanguages);
    });

    langEditorRows.addEventListener("change", (e) => {
      const row = e.target.closest(".p2-lang-editor-row");
      if (!row) return;
      const idx = Number(row.getAttribute("data-index"));
      if (!personalLanguages[idx]) return;
      personalLanguages[idx].language =
        row.querySelector(".lang-name")?.value || "";
      personalLanguages[idx].proficiency =
        row.querySelector(".lang-prof")?.value || "Beginner";
      personalLanguages[idx].read = !!row.querySelector(".lang-read")?.checked;
      personalLanguages[idx].write =
        !!row.querySelector(".lang-write")?.checked;
      personalLanguages[idx].speak =
        !!row.querySelector(".lang-speak")?.checked;
      if (languagesHiddenInput)
        languagesHiddenInput.value = serializeLanguages(personalLanguages);
    });

    langEditorRows.addEventListener("click", (e) => {
      const removeBtn = e.target.closest(".lang-remove[data-remove-index]");
      if (!removeBtn) return;
      const idx = Number(removeBtn.getAttribute("data-remove-index"));
      personalLanguages.splice(idx, 1);
      renderLanguageRows();
    });
  }

  if (addLanguageRowBtn) {
    addLanguageRowBtn.addEventListener("click", () => {
      personalLanguages.push({
        language: "",
        proficiency: "Beginner",
        read: false,
        write: false,
        speak: false,
      });
      renderLanguageRows();
    });
  }

  // ----- Load profile -----
  loadProfile().then((d) => {
    if (window.WZ) {
      window.WZ.init(d, currentLookingFor, {
        supabaseClient,
        userId: currentUser.id,
        showToast,
        onSaved: (profile) => {
          populateForm(profile);
          refreshHeader();
        },
      });
    }
    // Pre-fill skills on load if existing
    if (d && d.emp_skills_hidden) {
      let loadedSkills = d.emp_skills_hidden
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (loadedSkills.length > 0) {
        skillsList = loadedSkills;
        renderSkills();
      }
    }
    const projectDetailsInput = document.getElementById("project_details");
    const projectDetailsLeft = document.getElementById("project-details-left");
    if (projectDetailsInput && projectDetailsLeft) {
      const left = 1000 - (projectDetailsInput.value || "").length;
      projectDetailsLeft.textContent = `${Math.max(0, left)}`;
    }
    const summaryInput = document.getElementById("profile_summary");
    const summaryLeft = document.getElementById("summary-left");
    if (summaryInput && summaryLeft) {
      const left = 1000 - (summaryInput.value || "").length;
      summaryLeft.textContent = `${Math.max(0, left)}`;
    }
    loadLanguageRowsFromHidden();
    // No mobile number yet: ask once. Never while the wizard is open, whose own save writes the whole profile back.
    if (!document.getElementById("profile-wizard")?.classList.contains("wz-visible")) {
      primePhoneStep({ session: { user: currentUser }, supabaseClient, onSaved: showSavedPhone });
      askPhoneOnce();
    }
  });

  // ----- File uploads -----
  ["resume", "cover_letter"].forEach((type) => {
    const config = fileConfig[type];
    if (!config) return;

    if (config.input) {
      config.input.addEventListener("change", (e) =>
        handleFile(e.target.files[0], type),
      );
    }

    if (config.dropZone) {
      ["dragenter", "dragover", "dragleave", "drop"].forEach((ev) => {
        config.dropZone.addEventListener(
          ev,
          (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (["dragenter", "dragover"].includes(ev))
              config.dropZone.classList.add("hover");
            else config.dropZone.classList.remove("hover");
          },
          false,
        );
      });
      config.dropZone.addEventListener("drop", (e) =>
        handleFile(e.dataTransfer.files[0], type),
      );
    }
  });

  // Remove file buttons
  document.body.addEventListener("click", (e) => {
    const btn = e.target.closest(".p2-remove-file");
    if (btn?.getAttribute("data-target") === "resume") resumeRemovedInTab = true;
    if (btn && btn.getAttribute("data-target")) {
      hideFileDisplay(btn.getAttribute("data-target"));
      refreshHeader();
    }
  });

  // Saved-entry remove (X) buttons
  document.body.addEventListener("click", (e) => {
    const removeBtn = e.target.closest(".p2-entry-remove");
    if (!removeBtn) return;
    e.preventDefault();
    clearEntryData(removeBtn.getAttribute("data-entry-id"));
  });

  // Project attachment selection
  const projectAttachmentInput = document.getElementById("project_attachment");
  const projectFileRemoveBtn = document.getElementById("project-file-remove");
  if (projectAttachmentInput) {
    projectAttachmentInput.addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) showProjectFileDisplay(f.name);
      else hideProjectFileDisplay();
      refreshHeader();
    });
  }
  if (projectFileRemoveBtn) {
    projectFileRemoveBtn.addEventListener("click", () => {
      hideProjectFileDisplay();
      refreshHeader();
    });
  }

  // Project details character counter
  const projectDetailsInput = document.getElementById("project_details");
  const projectDetailsLeft = document.getElementById("project-details-left");
  function updateProjectCharCount() {
    if (!projectDetailsInput || !projectDetailsLeft) return;
    const left = 1000 - (projectDetailsInput.value || "").length;
    projectDetailsLeft.textContent = `${Math.max(0, left)}`;
  }
  if (projectDetailsInput) {
    projectDetailsInput.addEventListener("input", updateProjectCharCount);
    updateProjectCharCount();
  }

  // Profile summary character counter + sync headline field
  const profileSummaryInput = document.getElementById("profile_summary");
  const summaryLeft = document.getElementById("summary-left");
  const headlineHidden = document.getElementById("headline");
  function updateSummaryCharCount() {
    if (!profileSummaryInput || !summaryLeft) return;
    const left = 1000 - (profileSummaryInput.value || "").length;
    summaryLeft.textContent = `${Math.max(0, left)}`;
    if (headlineHidden)
      headlineHidden.value = (profileSummaryInput.value || "").trim();
  }
  if (profileSummaryInput) {
    profileSummaryInput.addEventListener("input", updateSummaryCharCount);
    updateSummaryCharCount();
  }

  // ----- Collapsible card sections -----
  // Helper: toggle a form section (now acting as Modals)
  function toggleForm(targetId) {
    const target = document.getElementById(targetId);
    if (!target) return;

    // Close all other forms to ensure only one modal is active
    document.querySelectorAll(".p2-card-form:not(.collapsed)").forEach((f) => {
      if (f.id !== targetId) f.classList.add("collapsed");
    });

    target.classList.toggle("collapsed");

    const backdrop = document.getElementById("p2_global_backdrop");
    if (!target.classList.contains("collapsed")) {
      document.body.classList.add("p2-modal-open");
      if (backdrop) backdrop.style.display = "block";
    } else {
      document.body.classList.remove("p2-modal-open");
      if (backdrop) backdrop.style.display = "none";
    }
  }

  function ensureModalControls() {
    document.querySelectorAll(".p2-card-form").forEach((form) => {
      if (!form.id) return;

      // Build sticky header (title + × close) at the top of each sheet
      if (!form.querySelector(".p2-sheet-header")) {
        const header = document.createElement("div");
        header.className = "p2-sheet-header";

        // Derive title: prefer existing .p2-inline-form-title, else the card's h2
        const existingTitle = form.querySelector(".p2-inline-form-title");
        let titleText = "";
        if (existingTitle) {
          titleText = existingTitle.textContent.trim();
          existingTitle.remove();
        } else {
          const cardH2 = form
            .closest(".p2-card")
            ?.querySelector(".p2-card-header h2");
          if (cardH2) titleText = cardH2.textContent.trim();
        }
        const titleEl = document.createElement("div");
        titleEl.className = "p2-sheet-title";
        titleEl.textContent = titleText;
        header.appendChild(titleEl);

        // Close (×) button lives in the header
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "p2-modal-close";
        closeBtn.setAttribute("data-close", form.id);
        closeBtn.setAttribute("aria-label", "Close");
        closeBtn.innerHTML = '<i class="fas fa-times"></i>';
        header.appendChild(closeBtn);

        form.prepend(header);
      }

      // Remove any stale standalone close buttons outside the header
      form
        .querySelectorAll(
          ".p2-modal-close:not(.p2-sheet-header .p2-modal-close)",
        )
        .forEach((b) => b.remove());

      // Ensure inline actions (Cancel + Save) at the bottom
      let actions = form.querySelector(".p2-inline-actions");
      if (!actions) {
        actions = document.createElement("div");
        actions.className = "p2-inline-actions";
        form.appendChild(actions);
      }

      if (!actions.querySelector(".p2-inline-cancel[data-close]")) {
        const cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.className = "p2-inline-cancel";
        cancelBtn.setAttribute("data-close", form.id);
        cancelBtn.textContent = "Cancel";
        actions.appendChild(cancelBtn);
      }

      if (
        !actions.querySelector(".p2-inline-save[data-save]") &&
        !actions.querySelector(".p2-btn-save")
      ) {
        const saveBtn = document.createElement("button");
        saveBtn.type = "button";
        saveBtn.className = "p2-inline-save";
        saveBtn.setAttribute("data-save", form.id);
        saveBtn.textContent = "Save";
        actions.appendChild(saveBtn);
      } else if (
        actions.querySelector(".p2-btn-save") &&
        !actions.querySelector(".p2-btn-save[data-save]")
      ) {
        actions
          .querySelector(".p2-btn-save")
          .setAttribute("data-save", form.id);
      }
    });
  }

  function openFormIfCollapsed(targetId) {
    const target = document.getElementById(targetId);
    if (target && target.classList.contains("collapsed")) {
      toggleForm(targetId);
    }
  }

  function normalizeUrlField(input) {
    if (!input) return;
    const raw = (input.value || "").trim();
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
    normalizeUrlField(document.getElementById("linkedin_url"));
    normalizeUrlField(document.getElementById("cert_url"));

    const controls = Array.from(profileForm.elements).filter(
      (el) =>
        el &&
        typeof el.checkValidity === "function" &&
        !el.disabled &&
        !!el.name,
    );
    return controls.find((el) => !el.checkValidity()) || null;
  }

  function revealInvalidControl(control) {
    const parentForm = control.closest(".p2-card-form");
    if (parentForm && parentForm.classList.contains("collapsed")) {
      openFormIfCollapsed(parentForm.id);
    }
    setTimeout(() => {
      control.focus({ preventScroll: false });
      if (typeof control.reportValidity === "function")
        control.reportValidity();
    }, 0);
  }

  ensureModalControls();

  // Header card-actions (top-right "Add education" / "Add employment" etc.)
  document.querySelectorAll(".p2-card-action[data-toggle]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      toggleForm(link.getAttribute("data-toggle"));
    });
  });

  // Header profile edit pen
  document.querySelectorAll(".p2-edit-pen[data-toggle]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      toggleForm(link.getAttribute("data-toggle"));
    });
  });

  // Add-links ("+ Add CA qualification", "+ Add graduation", etc.)
  document.querySelectorAll(".p2-add-link[data-toggle]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      toggleForm(link.getAttribute("data-toggle"));
    });
  });

  // Entry edit pencils
  document.querySelectorAll(".p2-entry-edit[data-toggle]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      openFormIfCollapsed(link.getAttribute("data-toggle"));
    });
  });

  // Career/Personal saved-content area should also open the related edit modal.
  document
    .querySelectorAll(".p2-display-clickable[data-toggle]")
    .forEach((display) => {
      display.addEventListener("click", (e) => {
        if (e.target.closest("a, button, input, select, textarea, label"))
          return;
        openFormIfCollapsed(display.getAttribute("data-toggle"));
      });
      display.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        openFormIfCollapsed(display.getAttribute("data-toggle"));
      });
    });

  // Cancel buttons
  document.querySelectorAll(".p2-inline-cancel[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-close");
      const target = document.getElementById(targetId);
      if (target && !target.classList.contains("collapsed")) {
        toggleForm(targetId); // Re-use toggle logic to handle backdrop correctly
      }
      // Refresh displays after closing
      refreshHeader();
    });
  });

  // Modal top-right X close
  document.body.addEventListener("click", (e) => {
    const closeBtn = e.target.closest(".p2-modal-close[data-close]");
    if (!closeBtn) return;
    const targetId = closeBtn.getAttribute("data-close");
    const target = document.getElementById(targetId);
    if (target && !target.classList.contains("collapsed")) {
      toggleForm(targetId);
    }
    refreshHeader();
  });

  // Modal Save buttons (section-level save, closes popup only)
  document.body.addEventListener("click", (e) => {
    const saveActionBtn = e.target.closest(
      ".p2-inline-save[data-save], .p2-btn-save[data-save]",
    );
    if (!saveActionBtn) return;
    const targetId = saveActionBtn.getAttribute("data-save");
    const target = document.getElementById(targetId);
    if (target && !target.classList.contains("collapsed")) {
      toggleForm(targetId);
    }
    refreshHeader();
  });

  // Close modal when clicking the global backdrop
  const backdrop = document.getElementById("p2_global_backdrop");
  if (backdrop) {
    backdrop.addEventListener("click", () => {
      document
        .querySelectorAll(".p2-card-form:not(.collapsed)")
        .forEach((f) => {
          f.classList.add("collapsed");
        });
      document.body.classList.remove("p2-modal-open");
      backdrop.style.display = "none";
      refreshHeader();
    });
  }

  // ----- Save -----
  profileForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const invalidControl = findFirstInvalidControl();
    if (invalidControl) {
      revealInvalidControl(invalidControl);
      return;
    }
    await handleSave(e);
  });

  // ----- Menu (shared) -----
  const menuButton = document.getElementById("menuButton");
  const expandedMenu = document.getElementById("expandedMenu");
  const menuCloseBtn = document.getElementById("menuCloseBtn");
  const authButtonsContainer = document.querySelector(
    ".auth-buttons-container",
  );

  if (user && authButtonsContainer) {
    let displayName = user.email;
    try {
      const pd = JSON.parse(localStorage.getItem("userProfileData") || "{}");
      if (pd.name && pd.name.trim()) displayName = pd.name.trim();
    } catch (e) {}
    const initial = displayName.charAt(0).toUpperCase();
    authButtonsContainer.innerHTML = `<div class="user-profile-container"><div class="user-icon-wrapper"><div class="user-icon" data-email="${user.email}">${initial}</div><div class="user-hover-card"><div class="user-hover-content"><p class="user-email">${displayName}</p><a href="/profile.html" class="profile-link-btn">Edit Profile</a><button id="logoutBtn" class="logout-btn">Logout</button></div></div></div></div>`;

    const userIconWrapper =
      authButtonsContainer.querySelector(".user-icon-wrapper");
    const userHoverCard =
      authButtonsContainer.querySelector(".user-hover-card");
    if (userIconWrapper && userHoverCard) {
      userIconWrapper.addEventListener("click", (event) => {
        event.stopPropagation();
        userHoverCard.classList.toggle("show");
      });
    }

    const logoutBtn = document.getElementById("logoutBtn");
    if (logoutBtn)
      logoutBtn.addEventListener("click", async () => {
        cvInMemory = null; // an upload still on its way then writes nothing into the next student's browser
        await supabaseClient.auth.signOut();
        localStorage.clear();
        window.location.href = "/login.html";
      });
  }

  const menuBackdrop = document.getElementById("menuBackdrop");

  const openProfileMenu = (e) => {
    e?.stopPropagation();
    expandedMenu?.classList.add("active");
    menuBackdrop?.classList.add("active");
  };
  const closeProfileMenu = (e) => {
    e?.stopPropagation();
    expandedMenu?.classList.remove("active");
    menuBackdrop?.classList.remove("active");
  };

  if (menuButton) menuButton.addEventListener("click", openProfileMenu);
  if (menuCloseBtn) menuCloseBtn.addEventListener("click", closeProfileMenu);
  if (menuBackdrop) menuBackdrop.addEventListener("click", closeProfileMenu);

  if (expandedMenu && menuBackdrop && window.MutationObserver) {
    new MutationObserver(() => {
      menuBackdrop.classList.toggle("active", expandedMenu.classList.contains("active"));
    }).observe(expandedMenu, { attributes: true, attributeFilter: ["class"] });
  }

  // Close menu when clicking outside
  document.addEventListener("click", (e) => {
    if (
      expandedMenu?.classList.contains("active") &&
      !expandedMenu.contains(e.target) &&
      !menuButton?.contains(e.target)
    ) {
      closeProfileMenu();
    }
  });

  // Resources dropdown toggle in profile menu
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

  // Logout button in side menu
  const logoutMenuBtn = document.getElementById("logoutMenuBtn");
  if (logoutMenuBtn) {
    logoutMenuBtn.addEventListener("click", async () => {
      cvInMemory = null; // an upload still on its way then writes nothing into the next student's browser
      await supabaseClient.auth.signOut();
      localStorage.clear();
      window.location.href = "/login.html";
    });
  }

  // ----- DPDP Consent Initialization -----
  await loadConsentStatus();

  // Consent Required Modal — close and scroll to checkbox
  const consentModalAcceptBtn = document.getElementById(
    "consentModalAcceptBtn",
  );
  if (consentModalAcceptBtn) {
    consentModalAcceptBtn.addEventListener("click", () => {
      document.getElementById("consentRequiredModal").style.display = "none";
      const consentCard = document.getElementById("cvConsentCard");
      if (consentCard) {
        consentCard.scrollIntoView({ behavior: "smooth", block: "center" });
        consentCard.style.animation = "p2consentFadeIn 0.5s ease";
        setTimeout(() => (consentCard.style.animation = ""), 600);
      }
    });
  }

  // Live update privacy card when consent checkbox changes
  const cvConsentCheckbox = document.getElementById("cvSharingConsent");
  if (cvConsentCheckbox) {
    cvConsentCheckbox.addEventListener("change", async () => {
      if (cvConsentCheckbox.checked) {
        // Consent given — save immediately and reload from DB to get real timestamp
        const saved = await saveConsentRecord(true);
        if (saved) {
          await loadConsentStatus();
          showToast(
            "CV sharing consent saved. Your CV can now be shared with employers.",
            "success",
            6000,
          );
        } else {
          // Revert checkbox if save failed
          cvConsentCheckbox.checked = false;
        }
      } else {
        // Consent withdrawal — save immediately
        const saved = await saveConsentRecord(false);
        if (saved) {
          updatePrivacyCard(false);
          const statusText = document.getElementById("consentStatusText");
          if (statusText) statusText.textContent = "Consent withdrawn";
          showToast(
            "CV sharing consent withdrawn. Your CV will no longer be shared with employers.",
            "warning",
            8000,
          );
        } else {
          // Revert checkbox if save failed
          cvConsentCheckbox.checked = true;
        }
      }
    });
  }

  // View resume button
  const viewResumeBtn = document.getElementById("viewResumeBtn");
  if (viewResumeBtn) viewResumeBtn.addEventListener("click", openResumePreview);

  // Zoom resume buttons
  const zoomInBtn = document.getElementById("resumeViewerZoomIn");
  if (zoomInBtn) zoomInBtn.addEventListener("click", () => zoomResume("in"));

  const zoomOutBtn = document.getElementById("resumeViewerZoomOut");
  if (zoomOutBtn) zoomOutBtn.addEventListener("click", () => zoomResume("out"));

  // Close resume viewer
  const resumeViewerClose = document.getElementById("resumeViewerClose");
  if (resumeViewerClose) resumeViewerClose.addEventListener("click", closeResumePreview);

  // Close on overlay click
  const resumeViewerModal = document.getElementById("resumeViewerModal");
  if (resumeViewerModal) {
    resumeViewerModal.addEventListener("click", (e) => {
      if (e.target === resumeViewerModal) closeResumePreview();
    });
  }

  // Close on Escape
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const modal = document.getElementById("resumeViewerModal");
      if (modal && modal.style.display !== "none") closeResumePreview();
    }
  });
});
