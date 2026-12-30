        // Promise.withResolvers polyfill for older browsers/devices
        if (typeof Promise.withResolvers === 'undefined') {
            Promise.withResolvers = function() {
                let resolve, reject;
                const promise = new Promise((res, rej) => {
                    resolve = res;
                    reject = rej;
                });
                return { promise, resolve, reject };
            };
        }

        // Constants & Data
        const CA_SKILLS = ["Statutory Audit", "Tax Audit", "Internal Audit", "GST", "TDS", "Ind AS", "Excel", "Tally", "SAP", "Bank Audit"];
        const CA_DEGREES = ["CA Final", "CA Intermediate", "B.Com", "Class XII", "Class X"];
        const AUDIT_VERBS = ["Executed", "Analyzed", "Prepared", "Reviewed", "Led", "Verified"];
        const BASE_SECTION_ORDER = ['summary', 'education', 'experience', 'projects', 'skills', 'certifications', 'achievements', 'leadership', 'interests'];
        const DEFAULT_TEMPLATE_FILE = 'classic.html';
        const EDUCATION_COLUMN_META = {
            degree: { label: 'Examination', min: 12, max: 42 },
            year: { label: 'Year', min: 8, max: 28 },
            institution: { label: 'Institution', min: 18, max: 50 },
            marks: { label: 'Percentage', min: 10, max: 30 },
            remarks: { label: 'Remarks', min: 10, max: 35 }
        };
        const SECTION_LABELS = {
            summary: 'Career Objective',
            education: 'Education',
            experience: 'Experience / Articleship',
            projects: 'Projects',
            certifications: 'Certifications',
            achievements: 'Achievements & Awards',
            leadership: 'Leadership',
            interests: 'Interests & Hobbies',
            skills: 'Skills'
        };
        // The route decides the mode once; each mode owns its own draft and history keys.
        const CV_MODE_API = window.MSCCvBuilderMode;
        const CV_MODE = CV_MODE_API.resolve(window.location.search);
        const DRAFT_KEY = CV_MODE_API.storageKey(CV_MODE);
        // Articleship mode keeps its CV in the programme's progress store (scripts/articleship-progress.js) under DRAFT_KEY:
        // on this device at once and, for a signed-in student, in their account, so it follows them to another device. The
        // store also starts empty when another student signs in on this browser. The normal CV stays on this device only.
        let articleshipDraftStore = null;

        // The normal Builder's draft and both Builders' saved versions sync through cv-builder/cv-sync.js (see its header):
        // a slot is the device copy plus one row in the student's account. DRAFT_KEY stays a plain copy of the CV on this
        // device because other pages (AI interview, Work Simulation) read it.
        const CV_SYNC = window.MSCCvSync;
        const SYNC_TABLES = { normal: 'cv_builder_progress', articleship: 'articleship_tool_progress' };
        const SYNC_KEYS = { draft: 'msc.cv-builder.draft', history: { normal: 'msc.cv-builder.history', articleship: 'msc.cv-builder.history.articleship' } };
        const LEGACY_OWNER_KEY = 'msc.cv-builder.legacy-owner';
        // The Articleship table rejects a row above 256 KB; the normal table allows 512 KB.
        const HISTORY_BYTES = CV_MODE === 'articleship' ? CV_SYNC.HISTORY_MAX_BYTES_ARTICLESHIP : CV_SYNC.HISTORY_MAX_BYTES;
        let draftSlot = null;
        let historySlot = null;
        // CVs that lost a two-device conflict; they become saved versions once the page is ready.
        const conflictLosers = [];

        function syncClient() {
            return window.mscSupabase || window.supabaseClient || null;
        }

        function readDraft() {
            if (CV_MODE !== 'articleship') {
                const saved = draftSlot ? draftSlot.get().cv : null;
                return saved ? JSON.stringify(saved) : null;
            }
            const saved = articleshipDraftStore ? articleshipDraftStore.get().cv : null;
            return saved ? JSON.stringify(saved) : null;
        }

        function writeDraft(data) {
            if (CV_MODE !== 'articleship') {
                if (!draftSlot) return;
                // An unchanged CV is not saved again, so opening the page never outdates a newer copy from another device.
                if (JSON.stringify(draftSlot.get().cv) === JSON.stringify(data)) return;
                draftSlot.set({ cv: data, at: Date.now() });
                return;
            }
            if (!articleshipDraftStore) return;
            if (JSON.stringify(articleshipDraftStore.get().cv) === JSON.stringify(data)) return;
            articleshipDraftStore.set({ cv: data });
        }

        function clearDraft() {
            if (CV_MODE !== 'articleship') { if (draftSlot) draftSlot.set({ cv: null, at: Date.now() }); }
            else if (articleshipDraftStore) articleshipDraftStore.set({ cv: null });
        }
        // The Articleship catalog exists only after the gate allowed access, so a template belongs to Articleship
        // only in Articleship mode; the normal Builder has a single catalog.
        const IS_ARTICLESHIP_MODE = CV_MODE === 'articleship';

        function getTemplateRenderFile(file) {
            return (IS_ARTICLESHIP_MODE && window.MSCArticleship?.resolveRenderFile(file)) || file;
        }

        function isArticleshipTemplate(file = getSelectedTemplateFile()) {
            return IS_ARTICLESHIP_MODE && !!window.MSCArticleship?.getTemplate(file);
        }

        function hasArticleshipDraftData(data) {
            function hasValue(value) {
                if (typeof value === 'string') return Boolean(value.trim());
                if (Array.isArray(value)) return value.some(hasValue);
                if (value && typeof value === 'object') return Object.values(value).some(hasValue);
                return false;
            }
            // A Work Simulation line added before there was any CV is not a draft: the articleship stage opens its blank
            // starter and keeps the line (articleship-program/cv-builder/stage.js blankCv).
            const logic = window.MSCArticleshipCvBuilder;
            const mscLine = item => logic?.classifyCertification?.(item) === 'msc-simulation';
            const ownWork = data && Array.isArray(data.certifications) && data.certifications.some(mscLine)
                ? { ...data, certifications: data.certifications.filter(item => !mscLine(item)) } : data;
            return hasValue(data?.personal) || hasUserEnteredData(ownWork);
        }

        // Articleship mode lists only the Articleship catalog in the template select.
        function addArticleshipTemplateOptions() {
            const select = document.getElementById('template-select');
            if (!select || !IS_ARTICLESHIP_MODE) return;
            Array.from(select.options).forEach(option => {
                if (!window.MSCArticleship?.getTemplate(option.value)) option.remove();
            });
            (window.MSCArticleship?.templates || []).forEach(template => {
                if (Array.from(select.options).some(option => option.value === template.file)) return;
                const option = document.createElement('option');
                option.value = template.file;
                option.textContent = template.name;
                select.appendChild(option);
            });
        }

        function initializeArticleshipTemplates() {
            const catalog = window.MSCArticleship;
            const select = document.getElementById('template-select');
            if (!IS_ARTICLESHIP_MODE || !catalog?.templates.length || !select) return;
            addArticleshipTemplateOptions();
            if (!hasArticleshipDraftData(cvData)) {
                cvData = window.MSCArticleshipStage?.blankCv?.(cvData, getDefaultTableSettings())
                    || catalog.createStarter(catalog.templates[0].file, getDefaultTableSettings());
            }
        }

        // The articleship stage's panel (articleship-program/cv-builder/stage.js) works on the CV through this host.
        function articleshipStageHost() {
            return {
                mode: CV_MODE,
                access: 'allow',
                getCv: () => cvData,
                setCv(next, options = {}) {
                    cvData = next;
                    ensureCvDataShape();
                    normalizeSectionOrder();
                    renderEditor();
                    updateProgress();
                    const select = document.getElementById('template-select');
                    if (options.templateFile && select && options.templateFile !== select.value) {
                        select.value = options.templateFile;
                        changeTemplate();
                    } else {
                        updateArticleshipEditor();
                        postToFrame();
                    }
                },
                templateFile: () => getSelectedTemplateFile(),
                useTemplate(file) {
                    const select = document.getElementById('template-select');
                    if (!select || select.value === file) return;
                    select.value = file;
                    changeTemplate();
                },
                choose: (file, name) => selectTemplate(file, name),
                isLocked: file => isTemplateLocked(file),
                accessChecked: () => Boolean(templateAccess.checked),
                gallery: () => (window.MSCArticleship?.templates || []).filter(template => template.kind === 'gallery'),
                openTemplates: () => toggleTemplateSidebar(true),
                closeTemplates: () => toggleTemplateSidebar(false),
                renderCards: () => renderTemplateCards(),
                syncName: () => syncCurrentTemplateName(),
                setFont: key => updateThemeFont(key),
                // True when the CV no longer fits one A4 page at its own size: the layout has shrunk its text to fit
                // (--content-scale under 0.92), or the page runs past A4 (every layout is 1414 px high, whatever its
                // width).
                overflow() {
                    try {
                        const doc = document.getElementById('cv-frame')?.contentDocument;
                        const page = doc?.getElementById('cv-page');
                        if (!page || !page.offsetWidth) return false;
                        const scale = parseFloat(doc.documentElement.style.getPropertyValue('--content-scale'));
                        if (Number.isFinite(scale) && scale < 0.92) return true;
                        return Math.max(page.scrollHeight, page.offsetHeight) > 1414 * 1.02;
                    } catch (_) {
                        return false;
                    }
                },
                toast: message => showToast(message)
            };
        }

        function applyArticleshipStarter(file) {
            const catalog = window.MSCArticleship;
            if (!catalog?.getTemplate(file)) return false;
            if (hasArticleshipDraftData(cvData) && !catalog.hasUnchangedStarterContent(cvData)) return false;
            const personal = hasArticleshipDraftData(cvData) ? { ...cvData.personal } : null;
            cvData = catalog.createStarter(file, getDefaultTableSettings());
            if (personal) cvData.personal = personal;
            return true;
        }

        function updateArticleshipEditor() {
            const active = isArticleshipTemplate();
            const experience = document.querySelector('details[data-section="experience"]');
            if (experience && active && !hasContentInList(cvData.experience)) experience.open = false;
            document.body.classList.toggle('articleship-mode', IS_ARTICLESHIP_MODE);
            const tagline = document.getElementById('inp-tagline');
            if (tagline) tagline.placeholder = active ? 'CA Intermediate | Both groups cleared' : 'e.g. CA Final | Flipkart';
        }

        function getDefaultTableSettings() {
            return {
                education: {
                    columns: {
                        degree: { visible: true, width: 22 },
                        year: { visible: true, width: 12 },
                        institution: { visible: true, width: 36 },
                        marks: { visible: true, width: 14 },
                        remarks: { visible: true, width: 16 }
                    }
                }
            };
        }

        let cvData = {
            personal: { name: "", tagline: "", contact: "", phone: "", email: "", linkedin: "", location: "", socialLinks: [] },
            summary: "",
            education: [],
            experience: [],
            projects: [],
            certifications: [],
            achievements: [],
            interests: [],
            leadership: [],
            skills: "",
            themeAccent: "",
            themeFont: "",
            customSections: [],
            sectionOrder: [...BASE_SECTION_ORDER],
            tableSettings: getDefaultTableSettings(),
            sectionLabels: {},
            sectionTitles: {},
            sectionGroups: {},
            templateFile: DEFAULT_TEMPLATE_FILE
        };

        const DEMO_PREVIEW_DATA = {
            personal: {
                name: "[Your name]",
                tagline: "CA Intermediate",
                contact: "",
                phone: "",
                email: "",
                linkedin: "",
                location: "[City]",
                socialLinks: []
            },
            summary: "Detail-oriented articled trainee with strong exposure to GST compliance, internal controls, and audit support. Looking to contribute in a high-impact finance and compliance role.",
            education: [
                { degree: "CA Intermediate", institute: "The Institute of Chartered Accountants of India", year: "2025", marks: "317/600 (52.83%)", remarks: "Exemption in 2 Subjects" },
                { degree: "CA Foundation", institute: "The Institute of Chartered Accountants of India", year: "2025", marks: "246/400 (61.5%)", remarks: "Exemption in 3 Subjects" },
                { degree: "Bachelor of Commerce", institute: "Shri Bhausaheb Vartak College, Mumbai", year: "2023", marks: "8.14 CGPI (81.25%)", remarks: "Secured 2nd rank" }
            ],
            experience: [
                {
                    role: "Article Assistant",
                    company: "Firm Name | Mumbai",
                    dates: "Dec 2025 - Present",
                    intro: "Top-tier CA firm (est. 1928) with 14 partners serving 3000+ clients across industries.",
                    category: "PSU Audit",
                    bullets: [
                        "Core audit team member for interim & final statutory audits of Maharashtra's largest state-owned power generation company with ₹40,000 Cr+ turnover.",
                        "Independently audited Other Current Assets & Receivables using SAP, identifying ₹2,000+ Cr disputed receivables.",
                        "Conducted field visits across multiple TPS and independently coordinated with officials to manage audit access in restricted zones."
                    ]
                },
                {
                    role: "",
                    company: "Firm Name | Mumbai",
                    dates: "",
                    intro: "",
                    category: "RBI Audit",
                    titleMergedWithPrevious: true,
                    bullets: [
                        "Part of audit team for Statutory Audit of RBI, Bhopal Regional Office.",
                        "Led digital archiving of 3,000+ audit documents in compliance with SA 230.",
                        "Assisted in preparation of SRM (Summary Review Memorandum) and final audit presentations."
                    ]
                },
                {
                    role: "",
                    company: "Firm Name | Mumbai",
                    dates: "",
                    intro: "",
                    category: "Key Contributions",
                    titleMergedWithPrevious: true,
                    bullets: [
                        "Led end-to-end audits of Purchases, Inventory, Trade Payables, Payroll, and Other Expenses across Manufacturing, Chemical, Pharma, and Service sectors.",
                        "Conducted stock audits using floor-sheet and sheet-floor verification, identifying ₹60+ lakh dead stock.",
                        "Reported delayed statutory payments (TDS, PF, PT, ESIC, LWF) of ₹2 lakh+ under CARO 2020 Para 3(vii)(a)."
                    ]
                }
            ],
            projects: [
                {
                    title: "Internal Audit Support - Thermal Power Client",
                    description: "Risk-based audit support across key business functions",
                    bullets: [
                        "Reviewed controls across HR, Procurement, Contracts, Supply Chain, and statutory compliances.",
                        "Analyzed SAP financial data and identified process inefficiencies to improve workflows."
                    ]
                }
            ],
            certifications: [
                { name: "JP Morgan Investment Banking Virtual Experience Program Certificate", issuer: "Forage" },
                { name: "Financial Modelling", issuer: "CA Monk" }
            ],
            achievements: [
                "Awarded 'On-the-Spot Award' by BDO India LLP for Jan-Mar 2025 quarter.",
                "Won second prize in Sketching and Drawing Competition conducted by WICASA Vasai Branch."
            ],
            interests: ["Exploring new gen skincare innovations", "Trekking", "Sketching", "Crocheting"],
            leadership: [
                "Part of BDO India LLP team that secured Runner-Up position in internal cricket tournament.",
                "Worked as Assistant Co-ordinator and Chief Co-ordinator of the Commerce Association in college."
            ],
            skills: "MS Excel, Word, PowerPoint, Tally, SAP, Strong communication skills, Detail-oriented, Hardworking, Focused, Independent work, Collaborative teamwork",
            themeAccent: "",
            customSections: [
                { id: "custom_demo_languages", title: "Languages", items: ["English", "Hindi"] }
            ],
            sectionOrder: [...BASE_SECTION_ORDER, "custom_demo_languages"],
            tableSettings: getDefaultTableSettings()
        };

        const WORKER_URL = "https://cv-maker.bhansalimanan55.workers.dev";
        // PDF Worker URL — update this after deploying cv-pdf-worker
        const FILE_WORKER_URL = window.localStorage.getItem('cv_file_worker_url') || "https://cv-pdf-worker.bhansalimanan55.workers.dev";
        const HISTORY_KEY = CV_MODE_API.historyKey(CV_MODE);
        let history = [];
        const UNDO_LIMIT = 120;
        let undoStack = [];
        let redoStack = [];
        let lastUndoStateHash = '';
        let isApplyingUndoRedo = false;
        let summaryQuill = null;
        let isSyncingSummaryEditor = false;
        let skillsQuill = null;
        let isSyncingSkillsEditor = false;
        let summaryLinkPopover = null;
        let summaryLinkRange = null;
        const inlineRichEditors = new Map();

        // ---- Account sync: slots, device copies from before sync existed, first pull ----
        const legacyCopies = { draft: null, history: null, owner: null };

        function whenSyncClient(timeoutMs) {
            if (syncClient()) return Promise.resolve(syncClient());
            return new Promise(resolve => {
                const done = () => { window.removeEventListener('msc-supabase-ready', done); clearTimeout(timer); resolve(syncClient()); };
                const timer = setTimeout(done, timeoutMs);
                window.addEventListener('msc-supabase-ready', done);
            });
        }

        function mirrorDraft(cv) {
            try {
                if (cv) {
                    localStorage.setItem(DRAFT_KEY, JSON.stringify(cv));
                    const id = CV_SYNC.sessionUserId();
                    if (id) localStorage.setItem(LEGACY_OWNER_KEY, id);
                } else {
                    localStorage.removeItem(DRAFT_KEY);
                }
            } catch (_) { /* storage blocked: the slot still holds the CV */ }
        }

        function setupCvSync() {
            if (historySlot) return;
            try {
                legacyCopies.owner = localStorage.getItem(LEGACY_OWNER_KEY);
                if (CV_MODE !== 'articleship') legacyCopies.draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
                legacyCopies.history = JSON.parse(localStorage.getItem(HISTORY_KEY) || 'null');
            } catch (_) { /* a damaged old copy is ignored */ }
            if (CV_MODE !== 'articleship') {
                draftSlot = CV_SYNC.createSlot({
                    table: SYNC_TABLES.normal, tool: 'cv-draft', key: SYNC_KEYS.draft, getClient: syncClient,
                    defaults: { cv: null, at: 0 }, maxBytes: CV_SYNC.DRAFT_MAX_BYTES,
                    merge: (local, remote) => {
                        const merged = CV_SYNC.mergeDrafts(local, remote, value => !hasUserEnteredData(value));
                        if (merged.loser) conflictLosers.push(merged.loser);
                        return merged.data;
                    }
                });
                draftSlot.subscribe(data => mirrorDraft(data.cv));
            }
            historySlot = CV_SYNC.createSlot({
                table: SYNC_TABLES[CV_MODE], tool: 'cv-history', key: SYNC_KEYS.history[CV_MODE], getClient: syncClient,
                defaults: { items: [], deleted: [] }, maxBytes: HISTORY_BYTES + 12000,
                merge: (local, remote) => CV_SYNC.mergeHistory(local, remote, HISTORY_BYTES)
            });
            adoptDeviceCopies();
            applyConflictLosers();
        }

        /**
         * Draft and versions that this device made before sync existed move into the slots, once. They are skipped when
         * they belong to another student who used this browser (the slots reset for a new account, and so do these).
         */
        function adoptDeviceCopies() {
            const userId = CV_SYNC.sessionUserId();
            const foreign = Boolean(userId && legacyCopies.owner && legacyCopies.owner !== userId)
                || Boolean(draftSlot && draftSlot.ownerChanged()) || historySlot.ownerChanged();
            if (foreign) {
                try { localStorage.removeItem(HISTORY_KEY); } catch (_) { /* ignore */ }
                if (draftSlot) mirrorDraft(draftSlot.get().cv);
                return;
            }
            const doneKey = 'msc.cv-builder.legacy-done:' + (userId || 'device');
            let done = false;
            try { done = Boolean(localStorage.getItem(doneKey)); } catch (_) { /* ignore */ }
            const old = legacyCopies.draft;
            if (draftSlot && !done && old && hasUserEnteredData(old)) {
                const current = draftSlot.get().cv;
                if (!hasUserEnteredData(current)) draftSlot.set({ cv: old, at: Date.now() }, 'legacy');
                else if (JSON.stringify(current) !== JSON.stringify(old)) conflictLosers.push({ cv: old, at: 0 });
                try { localStorage.setItem(doneKey, '1'); } catch (_) { /* ignore */ }
            }
            const oldVersions = legacyCopies.history;
            if (Array.isArray(oldVersions) && oldVersions.length) {
                // The newest 10 sync. The rest stay on this device, out of sight, so nothing is deleted.
                const sorted = CV_SYNC.trimHistory(oldVersions, Infinity, Infinity);
                const extra = sorted.slice(CV_SYNC.HISTORY_LIMIT);
                try {
                    if (extra.length) {
                        const archiveKey = HISTORY_KEY + '_archive';
                        const archived = JSON.parse(localStorage.getItem(archiveKey) || '[]');
                        localStorage.setItem(archiveKey, JSON.stringify(CV_SYNC.trimHistory([...(Array.isArray(archived) ? archived : []), ...extra], Infinity, Infinity)));
                    }
                } catch (_) { /* archive is best effort */ }
                historySlot.set(CV_SYNC.mergeHistory(historySlot.get(), { items: sorted.slice(0, CV_SYNC.HISTORY_LIMIT), deleted: [] }, HISTORY_BYTES));
                try { localStorage.removeItem(HISTORY_KEY); } catch (_) { /* ignore */ }
            }
        }

        /** The CV that lost a two-device conflict is kept as a saved version. */
        function applyConflictLosers() {
            conflictLosers.splice(0).forEach((loser, index) => {
                if (!loser || !hasUserEnteredData(loser.cv)) return;
                historySlot.set(CV_SYNC.withVersion(historySlot.get(), {
                    id: Date.now() + index,
                    at: new Date(loser.at || Date.now()).toISOString(),
                    source: 'other-device',
                    title: normalizeImportedString(loser.cv.personal?.name || '') || 'Untitled CV',
                    data: JSON.parse(JSON.stringify(loser.cv))
                }, HISTORY_BYTES));
            });
        }

        async function runAccountSync() {
            // Signed out: nothing to fetch, and the page must not wait for a client it will not use.
            if (!CV_SYNC.sessionUserId()) return ['local', 'local'];
            await whenSyncClient(3000);
            const draftAction = draftSlot ? await draftSlot.pull() : 'none';
            applyConflictLosers();
            const historyAction = await historySlot.pull();
            return [draftAction, historyAction];
        }

        function reloadForAccountCopy() {
            try {
                const last = Number(sessionStorage.getItem('msc.cv-sync.reloaded')) || 0;
                if (Date.now() - last < 60000) return;
                sessionStorage.setItem('msc.cv-sync.reloaded', String(Date.now()));
            } catch (_) { /* no session storage: reload once anyway */ }
            showToast('Updated from your account');
            setTimeout(() => window.location.reload(), 900);
        }

        // The page waits a moment for the account copy so a CV made on another device opens here. When the account is
        // slow, the page opens with this device's copy and reloads if the account copy turns out to be different.
        async function prepareCvSync() {
            setupCvSync();
            const work = runAccountSync();
            const finished = await Promise.race([work.then(() => true, () => true), new Promise(resolve => setTimeout(() => resolve(false), 3500))]);
            if (!finished) work.then(actions => { if (actions.some(action => action === 'pull' || action === 'merge')) reloadForAccountCopy(); }).catch(() => {});
        }

        function flushCvSync() {
            if (draftSlot) draftSlot.flush();
            if (historySlot) historySlot.flush();
        }
        window.addEventListener('pagehide', flushCvSync);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushCvSync(); });
        window.addEventListener('online', flushCvSync);

        // Initialization: the normal Builder starts at once; Articleship mode starts only from the gate's onAllow.
        function startBuilder(options = {}) {
            if ('scrollRestoration' in window.history) {
                window.history.scrollRestoration = 'manual';
            }

            // Check if redirecting from CV Reviewer to import
            const urlParams = new URLSearchParams(window.location.search);
            if (!options.skipReviewerImport && urlParams.get('import_from_reviewer') === 'true' && localStorage.getItem('import_cv_images')) {
                handleReviewerImport();
                return;
            }

            const saved = readDraft();
            if (saved) {
                try { 
                    const parsed = JSON.parse(saved);
                    // Ensure deep merge/compatibility
                    cvData = { ...cvData, ...parsed };
                    if (!cvData.personal) cvData.personal = { name: "", tagline: "", contact: "", phone: "", email: "", linkedin: "", location: "", socialLinks: [] };
                    if (!cvData.personal.socialLinks) cvData.personal.socialLinks = [];
                    if (!cvData.certifications) cvData.certifications = [];
                    if (!cvData.projects) cvData.projects = [];
                    if (!cvData.customSections) cvData.customSections = [];
                    if (!cvData.sectionOrder) cvData.sectionOrder = [...BASE_SECTION_ORDER];
                }
                catch (e) { console.error('Load failed', e); }
            }
            cvData = CV_MODE_API.normaliseDraft(CV_MODE, cvData, {
                normal: Array.from(document.querySelectorAll('#template-select option')).map(option => option.value),
                articleship: (window.MSCArticleship?.templates || []).map(template => template.file),
                articleshipDefault: window.MSCArticleship?.getTemplate('articleship-layout-classic') ? 'articleship-layout-classic' : undefined
            });
            initializeArticleshipTemplates();
            const templateSelect = document.getElementById('template-select');
            const initialTemplateFile = getPreferredTemplateFile(
                cvData.templateFile,
                templateSelect ? Array.from(templateSelect.options).map(option => option.value) : []
            );
            cvData.templateFile = initialTemplateFile;
            if (templateSelect) templateSelect.value = initialTemplateFile;
            const initialFrame = document.getElementById('cv-frame');
            if (initialFrame) initialFrame.src = getTemplateRenderFile(initialTemplateFile);
            syncCurrentTemplateName();
            ensureCvDataShape();
            if (!isArticleshipTemplate(initialTemplateFile) && (!cvData.experience || cvData.experience.length === 0)) {
                const artEntry = buildArticleshipEntryFromProfile();
                if (artEntry) cvData.experience = [artEntry];
            }
            normalizeSectionOrder();
            loadHistory();

            initSummaryEditor();
            initSkillsEditor();
            renderEditor();
            updateArticleshipEditor();
            renderCustomSectionEditors();
            updateProgress();
            initializeUndoRedoHistory();
            initUndoRedoShortcuts();
            updateUndoRedoControls();
            renderFontControls();
            renderThemeControls();

            const frame = document.getElementById('cv-frame');
            if (frame) {
                frame.onload = () => setTimeout(postToFrame, 300);
                // Listen for frame saying it's ready (fix for white screen on reload)
                window.addEventListener('message', (e) => {
                    if (e.data && e.data.type === 'cv-frame-ready') {
                        const mainFrame = document.getElementById('cv-frame');
                        if (mainFrame && e.source === mainFrame.contentWindow) {
                            postToFrame();
                        } else {
                            const gridIframes = document.querySelectorAll('#template-grid iframe');
                            for (let i = 0; i < gridIframes.length; i++) {
                                if (gridIframes[i].contentWindow === e.source) {
                                    injectPreviewData(gridIframes[i]);
                                    break;
                                }
                            }
                        }
                    } else if (e.data && e.data.type === 'education-columns-capability') {
                        const mainFrame = document.getElementById('cv-frame');
                        if (!mainFrame || e.source !== mainFrame.contentWindow) return;
                        const next = {
                            reorderable: !!e.data.reorderable,
                            nativeOrder: Array.isArray(e.data.nativeOrder) ? e.data.nativeOrder.slice() : null,
                            layout: e.data.layout === 'cards' ? 'cards' : 'table'
                        };
                        const prev = window.__educationColumnInfo;
                        window.__educationColumnInfo = next;
                        if (!prev || prev.reorderable !== next.reorderable || prev.layout !== next.layout || String(prev.nativeOrder) !== String(next.nativeOrder)) {
                            const panel = document.getElementById('education-format-panel-wrap');
                            if (panel && panel.classList.contains('open')) renderEducationFormatControls();
                        }
                    } else if (e.data && e.data.type === 'section-title-group-capability') {
                        const mainFrame = document.getElementById('cv-frame');
                        if (!mainFrame || e.source !== mainFrame.contentWindow) return;
                        const g = e.data.group;
                        const next = (g && typeof g.id === 'string' && Array.isArray(g.members))
                            ? { id: g.id, members: g.members.filter(m => typeof m === 'string'), defaultTitle: String(g.defaultTitle || '') }
                            : null;
                        if (JSON.stringify(next) !== JSON.stringify(window.__staticTitleGroup || null)) {
                            window.__staticTitleGroup = next;
                            syncStaticGroupTitleInputs();
                        }
                    } else if (e.data && e.data.type === 'section-grouping-capability') {
                        const supported = !!e.data.supported;
                        if (supported !== window.__sectionGroupingSupported) {
                            window.__sectionGroupingSupported = supported;
                            // Refresh the reorder UI so the Group toggle appears/disappears
                            if (typeof renderSectionOrderEditor === 'function') renderSectionOrderEditor();
                        }
                    }
                });
                // Fallback attempt
                setTimeout(postToFrame, 1000);
            }

            initResizeHandle();
            resetEditorScrollToTop();
            requestAnimationFrame(() => resetEditorScrollToTop());
            if (IS_ARTICLESHIP_MODE) window.MSCArticleshipStage?.init?.(articleshipStageHost());
            document.documentElement.classList.remove('cv-gating');
            document.getElementById('cv-mode-shell')?.remove();
        }

        // ---- Articleship route: gate first, then lazy-load the feature, then boot ----
        const GATE_ASSETS = [
            { type: 'style', src: '/articleship-program/shared/articleship-tools.css?v=20261030-r1' },
            // The site's shared Supabase client, as every other Articleship tool page loads it, so the gate can check enrolment.
            { type: 'script', src: '/scripts/supabase.js?v=20261028-r2' },
            { type: 'script', src: '/scripts/supabase-init.js?v=20261028-r2' },
            { type: 'script', src: '/scripts/articleship-gate.js?v=20261028-r2' }
        ];
        const ARTICLESHIP_FEATURE_ASSETS = [
            { type: 'script', src: '/cv-builder/cv-articleship.js?v=20261110-r1' },
            { type: 'script', src: '/scripts/articleship-progress.js?v=20261110-r1' },
            { type: 'script', src: '/scripts/articleship-cv-builder.js?v=20261110-r1' },
            { type: 'style', src: '/articleship-program/cv-builder/stage.css?v=20261110-r1' },
            { type: 'script', src: '/articleship-program/cv-builder/stage.js?v=20261203-r1' }
        ];
        const loadedAssets = new Set();
        let articleshipFeaturePromise = null;

        function loadAsset(asset) {
            if (loadedAssets.has(asset.src)) return Promise.resolve();
            return new Promise((resolve, reject) => {
                const el = document.createElement(asset.type === 'style' ? 'link' : 'script');
                if (asset.type === 'style') {
                    el.rel = 'stylesheet';
                    el.href = asset.src;
                } else {
                    el.src = asset.src;
                    el.async = false;
                }
                el.onload = () => { loadedAssets.add(asset.src); resolve(); };
                el.onerror = () => { el.remove(); reject(new Error('Could not load ' + asset.src)); };
                document.head.appendChild(el);
            });
        }

        async function loadAssets(assets) {
            for (const asset of assets) await loadAsset(asset);
        }

        // Appends the Articleship catalog, progress, logic, stage script and stylesheet. Called only after the gate allowed.
        function loadArticleshipFeature() {
            if (!articleshipFeaturePromise) {
                articleshipFeaturePromise = (async () => {
                    await loadAssets(ARTICLESHIP_FEATURE_ASSETS);
                    if (!window.MSCArticleship || !window.MSCArticleshipStage || !window.MSCArticleshipProgress) throw new Error('Articleship CV Builder is unavailable');
                    articleshipDraftStore = window.MSCArticleshipProgress.open('cv-builder', { defaults: { cv: null } });
                    // The account copy first, so a CV made on another device opens here; never wait long for it.
                    await Promise.race([articleshipDraftStore.ready, new Promise(resolve => setTimeout(resolve, 5000))]);
                    window.MSCArticleship.templates.forEach(template => {
                        if (!TEMPLATES.some(existing => existing.file === template.file)) TEMPLATES.push(template);
                    });
                    return window.MSCArticleshipStage;
                })().catch(error => { articleshipFeaturePromise = null; throw error; });
            }
            return articleshipFeaturePromise;
        }

        function showModeShell(state, retry) {
            let shell = document.getElementById('cv-mode-shell');
            if (!shell) {
                shell = document.createElement('div');
                shell.id = 'cv-mode-shell';
                shell.className = 'ap-gate';
                shell.setAttribute('role', 'dialog');
                shell.setAttribute('aria-modal', 'true');
                document.body.appendChild(shell);
            }
            shell.textContent = '';
            shell.dataset.state = state;
            const card = document.createElement('div');
            card.className = 'ap-gate-card';
            if (state === 'loading') {
                const spinner = document.createElement('div');
                spinner.className = 'ap-spinner';
                spinner.setAttribute('aria-label', 'Loading');
                card.appendChild(spinner);
            } else {
                const title = document.createElement('h1');
                title.textContent = 'The Articleship CV Builder could not load';
                const text = document.createElement('p');
                text.textContent = 'Check your internet connection and try again.';
                const again = document.createElement('button');
                again.type = 'button';
                again.className = 'ap-btn is-block';
                again.textContent = 'Try again';
                again.addEventListener('click', retry);
                card.append(title, text, again);
            }
            shell.appendChild(card);
        }

        async function bootArticleship() {
            showModeShell('loading');
            try {
                await loadArticleshipFeature();
            } catch (error) {
                console.error(error);
                showModeShell('unavailable', bootArticleship);
                return;
            }
            await prepareCvSync();
            startBuilder();
        }

        async function bootNormal() {
            await prepareCvSync();
            startBuilder();
        }

        async function startArticleshipRoute() {
            try {
                await loadAssets(GATE_ASSETS);
            } catch (error) {
                console.error(error);
                showModeShell('unavailable', startArticleshipRoute);
                return;
            }
            const gate = window.MSCArticleshipGate;
            gate.protect({ presentation: gate.builderPresentation(), location: window.location, document, onAllow: bootArticleship });
        }

        window.onload = () => {
            if (IS_ARTICLESHIP_MODE) startArticleshipRoute();
            else bootNormal();
        };

        function showNoticeModal(title, message, isError = true, onDismiss = null) {
            let overlay = document.getElementById('notice-modal-overlay');
            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'notice-modal-overlay';
                overlay.style.position = 'fixed';
                overlay.style.top = '0';
                overlay.style.left = '0';
                overlay.style.width = '100vw';
                overlay.style.height = '100vh';
                overlay.style.backgroundColor = 'rgba(15, 23, 42, 0.6)';
                overlay.style.backdropFilter = 'blur(4px)';
                overlay.style.zIndex = '9999999';
                overlay.style.display = 'flex';
                overlay.style.alignItems = 'center';
                overlay.style.justifyContent = 'center';
                overlay.style.fontFamily = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
                
                overlay.innerHTML = `
                    <div style="text-align: center; max-width: 400px; width: 90%; padding: 2.5rem; background: #ffffff; border-radius: 20px; box-shadow: 0 20px 50px -12px rgba(0,0,0,0.15); border: 1px solid rgba(0,0,0,0.04); position: relative; box-sizing: border-box;">
                        <button id="notice-modal-close" style="position: absolute; top: 1.25rem; right: 1.25rem; border: none; background: transparent; cursor: pointer; color: #64748b; padding: 4px; display: flex; align-items: center; justify-content: center; transition: color 0.2s;" aria-label="Close">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                        </button>
                        <span id="notice-modal-emblem" style="display: inline-flex; align-items: center; justify-content: center; width: 54px; height: 54px; border-radius: 50%; margin-bottom: 1.25rem; font-size: 1.5rem;">
                        </span>
                        <h3 id="notice-modal-title" style="color: #0f172a; font-size: 1.25rem; font-weight: 800; margin: 0 0 0.5rem 0; letter-spacing: -0.02em;"></h3>
                        <p id="notice-modal-text" style="color: #64748b; font-size: 0.9rem; line-height: 1.6; margin: 0; word-break: break-word; text-align: center; white-space: pre-line; max-height: 50vh; overflow: auto;"></p>
                        <button type="button" id="notice-modal-btn" style="margin-top: 1.5rem; background: #0f172a; width: 100%; border-radius: 12px; font-weight: 600; padding: 0.85rem; color: #fff; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 0.95rem; transition: background 0.2s;">
                            Dismiss
                        </button>
                    </div>
                `;
                document.body.appendChild(overlay);
            }
            
            const titleEl = document.getElementById('notice-modal-title');
            const descEl = document.getElementById('notice-modal-text');
            const emblem = document.getElementById('notice-modal-emblem');
            const btn = document.getElementById('notice-modal-btn');
            const closeBtn = document.getElementById('notice-modal-close');
            
            if (titleEl) titleEl.textContent = title;
            if (descEl) descEl.textContent = message;
            
            if (emblem) {
                if (isError) {
                    emblem.style.background = 'rgba(239, 68, 68, 0.1)';
                    emblem.style.color = '#ef4444';
                    emblem.innerHTML = `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
                } else {
                    emblem.style.background = 'rgba(37, 99, 235, 0.1)';
                    emblem.style.color = '#2563eb';
                    emblem.innerHTML = `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
                }
            }
            
            function dismiss() {
                overlay.remove();
                if (onDismiss) onDismiss();
            }
            
            btn.onclick = dismiss;
            closeBtn.onclick = dismiss;
            overlay.onclick = (e) => { if (e.target === overlay) dismiss(); };
        }

        // The CV images the Reviewer left on this device, and the account that left them (import_cv_owner).
        function clearStagedReviewerImport() {
            localStorage.removeItem('import_cv_images');
            localStorage.removeItem('import_cv_filename');
            localStorage.removeItem('import_cv_owner');
        }

        async function currentCvUserId() {
            try {
                const { data } = await window.mscSupabase.auth.getSession();
                return data?.session?.user?.id || '';
            } catch (_) {
                return '';
            }
        }

        // A small two-button popup. Resolves 'primary', 'secondary' or 'close'.
        function askReviewerImportChoice({ title, text, primary, secondary }) {
            return new Promise(resolve => {
                document.getElementById('reviewer-import-choice')?.remove();
                const overlay = document.createElement('div');
                overlay.id = 'reviewer-import-choice';
                overlay.setAttribute('role', 'dialog');
                overlay.setAttribute('aria-modal', 'true');
                overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,0.45);z-index:9999999;display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';
                const card = document.createElement('div');
                card.style.cssText = 'max-width:400px;width:100%;padding:2rem;background:#fff;border-radius:20px;box-shadow:0 20px 50px -12px rgba(0,0,0,0.15);text-align:center;box-sizing:border-box;';
                const h = document.createElement('h3');
                h.style.cssText = 'color:#0f172a;font-size:1.2rem;font-weight:800;margin:0 0 0.5rem 0;';
                h.textContent = title;
                const p = document.createElement('p');
                p.style.cssText = 'color:#64748b;font-size:0.9rem;line-height:1.6;margin:0;white-space:pre-line;';
                p.textContent = text;
                const makeButton = (label, dark, value) => {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.textContent = label;
                    button.style.cssText = `margin-top:0.75rem;width:100%;border-radius:12px;font-weight:600;padding:0.85rem;cursor:pointer;font-size:0.95rem;${dark ? 'background:#0f172a;color:#fff;border:none;' : 'background:#fff;color:#0f172a;border:1px solid #cbd5e1;'}`;
                    button.onclick = () => { overlay.remove(); resolve(value); };
                    return button;
                };
                card.append(h, p, makeButton(primary, true, 'primary'), makeButton(secondary, false, 'secondary'));
                overlay.appendChild(card);
                overlay.onclick = e => { if (e.target === overlay) { overlay.remove(); resolve('close'); } };
                document.body.appendChild(overlay);
            });
        }

        // The builder opens without the import; the staged images stay unless the student discards them.
        function openBuilderWithoutReviewerImport({ discard = false } = {}) {
            if (discard) clearStagedReviewerImport();
            window.history.replaceState({}, document.title, window.location.pathname);
            startBuilder({ skipReviewerImport: true });
        }

        async function handleReviewerImport() {
            const storedImages = localStorage.getItem('import_cv_images');
            if (!storedImages) return;

            // Import needs the student's login (the CV Worker refuses it without one).
            if (!(await readCvWorkerToken())) {
                deferReviewerImportForLogin();
                return;
            }

            // The images were left by the Reviewer in this browser. Import them only into the account that reviewed
            // them; if that is unknown or another account, the student decides.
            const userId = await currentCvUserId();
            const owner = localStorage.getItem('import_cv_owner') || '';
            if (!userId || owner !== userId) {
                const choice = await askReviewerImportChoice({
                    title: owner ? 'This CV belongs to another account' : 'Import this CV?',
                    text: owner
                        ? 'The CV waiting on this device was reviewed while a different MSC account was logged in. Import it into the account you are using now, or discard it?'
                        : 'A CV from the CV Reviewer is waiting on this device, but we cannot tell which account reviewed it. Import it into the account you are using now, or discard it?',
                    primary: 'Import into this account',
                    secondary: 'Discard it'
                });
                if (choice !== 'primary' || !userId) {
                    openBuilderWithoutReviewerImport({ discard: choice === 'secondary' });
                    return;
                }
                localStorage.setItem('import_cv_owner', userId);
            }

            showImportLoadingOverlay();

            let images;
            try { images = JSON.parse(storedImages); } catch (_) { images = null; }
            if (!Array.isArray(images) || !images.length) {
                hideImportLoadingOverlay();
                clearStagedReviewerImport();
                showNoticeModal('Import Failed', 'The CV saved from the reviewer could not be read. Please send it from the CV Reviewer again.', true,
                    () => openBuilderWithoutReviewerImport());
                return;
            }

            try {
                const { response, noToken } = await cvWorkerFetch('/convert', { images: images });
                if (noToken) {
                    deferReviewerImportForLogin();
                    return;
                }
                // Still refused after one token refresh: a real re-login (the old session is signed out on this device
                // first, or login.html would send the student straight back here).
                if (response.status === 401) {
                    deferReviewerImportForLogin({ relogin: true });
                    return;
                }
                const res = await readCvWorkerJson(response);
                if (!res) throw Object.assign(new Error(cvImportUnreadableMessage(response)), { recoverable: true });
                if (!res.ok || !res.data) {
                    throw Object.assign(new Error(cvWorkerSentence(res) || 'The CV could not be read. Please try again.'), {
                        recoverable: response.status === 429 || response.status >= 500
                    });
                }
                if (res.ok && res.data) {
                    cvData = normalizeImportedPayload(res.data);
                    ensureCvDataShape();
                    normalizeSectionOrder();
                    parseLegacyContact(cvData.personal);
                    
                    // Set template to classic
                    cvData.templateFile = 'classic.html';
                    const templateSelect = document.getElementById('template-select');
                    if (templateSelect) {
                        templateSelect.value = 'classic.html';
                    }
                    if (typeof syncCurrentTemplateName === 'function') {
                        syncCurrentTemplateName();
                    }
                    
                    // Save to standard CV Builder local storage key
                    writeDraft(cvData);
                    
                    // Clear temporary values
                    clearStagedReviewerImport();

                    // Remove query parameter from URL
                    window.history.replaceState({}, document.title, window.location.pathname);
                    
                    // Initialize and render
                    initSummaryEditor();
                    initSkillsEditor();
                    renderEditor();
                    renderCustomSectionEditors();
                    updateProgress();
                    initializeUndoRedoHistory();
                    initUndoRedoShortcuts();
                    updateUndoRedoControls();
                    
                    const frame = document.getElementById('cv-frame');
                    if (frame) {
                        window.__educationColumnInfo = null; // classic reports its own columns
                        frame.src = `classic.html?v=${Date.now()}`;
                        frame.onload = () => {
                            postToFrame();
                            setTimeout(() => {
                                updatePreviewScale();
                            }, 300);
                        };
                    }
                    showToast("CV Imported successfully from Reviewer!");
                }
            } catch (e) {
                console.error("Import failed:", e);
                hideImportLoadingOverlay();
                // The staged CV stays on this device unless the student discards it, so a busy server or a dropped
                // connection costs nothing: Try again runs the import once more, no page reload.
                const recoverable = e instanceof TypeError || !!e?.recoverable;
                const choice = await askReviewerImportChoice({
                    title: 'Import Failed',
                    text: 'Failed to import CV: ' + cvImportErrorText(e) + (recoverable ? '' : '\n\nYour CV is still saved on this device.'),
                    primary: 'Try again',
                    secondary: 'Discard this CV'
                });
                if (choice === 'primary') { handleReviewerImport(); return; }
                openBuilderWithoutReviewerImport({ discard: choice === 'secondary' });
            } finally {
                hideImportLoadingOverlay();
            }
        }

        // Logged out (or the login expired): open the builder as usual and keep the CV images and the link, so the
        // import runs when the student comes back logged in. The Log in button returns here. relogin: the Worker
        // refused the token even after a refresh, so the Log in button signs out on this device first.
        function deferReviewerImportForLogin({ relogin = false } = {}) {
            startBuilder({ skipReviewerImport: true });
            landingLoginPromptShown = true; // keep this message instead of the general welcome one
            openTemplateLoginModal({
                title: relogin ? 'Please log in again' : 'Log in to import your CV',
                text: relogin
                    ? 'Your login has expired. Log in again to import your CV from the reviewer. Your CV is kept on this device until then.'
                    : 'Log in to your MSC account to import your CV from the reviewer. Your CV is kept on this device until then.',
                returnHere: true,
                relogin
            });
        }

        function showImportLoadingOverlay() {
            let overlay = document.getElementById('reviewer-import-overlay');
            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'reviewer-import-overlay';
                overlay.style.position = 'fixed';
                overlay.style.top = '0';
                overlay.style.left = '0';
                overlay.style.width = '100vw';
                overlay.style.height = '100vh';
                overlay.style.backgroundColor = 'rgba(255, 255, 255, 0.96)';
                overlay.style.zIndex = '999999';
                overlay.style.display = 'flex';
                overlay.style.flexDirection = 'column';
                overlay.style.alignItems = 'center';
                overlay.style.justifyContent = 'center';
                overlay.style.fontFamily = 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
                
                overlay.innerHTML = `
                    <div style="text-align: center; max-width: 420px; padding: 2.5rem; background: #ffffff; border-radius: 20px; box-shadow: 0 20px 50px -12px rgba(0,0,0,0.08); border: 1px solid rgba(0,0,0,0.04);">
                        <div class="import-spinner" style="width: 48px; height: 48px; border: 4px solid rgba(37, 99, 235, 0.1); border-top: 4px solid #2563eb; border-radius: 50%; animation: spin 1s linear infinite; margin: 0 auto 1.5rem auto;"></div>
                        <h2 style="color: #0f172a; font-size: 1.4rem; font-weight: 800; margin: 0 0 0.5rem 0; letter-spacing: -0.025em;">Importing from Reviewer</h2>
                        <p style="color: #64748b; font-size: 0.9rem; line-height: 1.6; margin: 0;">We are parsing your reviewed CV details and loading them into the builder template. This will take a few seconds...</p>
                    </div>
                    <style>
                        @keyframes spin {
                            0% { transform: rotate(0deg); }
                            100% { transform: rotate(360deg); }
                        }
                    </style>
                `;
                document.body.appendChild(overlay);
            }
        }

        function hideImportLoadingOverlay() {
            const overlay = document.getElementById('reviewer-import-overlay');
            if (overlay) {
                overlay.remove();
            }
        }

        function resetEditorScrollToTop() {
            const editorPane = document.querySelector('.editor-content');
            if (editorPane) editorPane.scrollTop = 0;
            window.scrollTo(0, 0);
        }

        function getEditorScrollTop() {
            const editorPane = document.querySelector('.editor-content');
            return editorPane ? editorPane.scrollTop : 0;
        }

        function setEditorScrollTop(value) {
            const editorPane = document.querySelector('.editor-content');
            if (editorPane) editorPane.scrollTop = Math.max(0, Number(value) || 0);
        }

        function initSummaryEditor() {
            const editorHost = document.getElementById('inp-summary-editor');
            const fallbackTextarea = document.getElementById('inp-summary');
            if (!editorHost || !fallbackTextarea) return;
            if (typeof Quill === 'undefined') return;

            summaryQuill = new Quill('#inp-summary-editor', {
                theme: 'snow',
                placeholder: 'Brief summary of your professional goals...',
                modules: {
                    toolbar: [
                        ['bold', 'italic', 'underline'],
                        [{ list: 'bullet' }, { list: 'ordered' }],
                        ['link', 'clean']
                    ]
                }
            });
            const summaryToolbar = summaryQuill.getModule('toolbar');
            if (summaryToolbar && summaryToolbar.container) {
                summaryToolbar.container.classList.add('summary-rich-toolbar');
            }
            if (summaryQuill.root && summaryQuill.root.parentElement) {
                summaryQuill.root.parentElement.classList.add('summary-rich-container');
            }

            editorHost.style.display = '';
            fallbackTextarea.style.display = 'none';
            bindSummaryToolbarHandlers();
            addSummaryToolbarTooltips();
            ensureSummaryLinkPopover();

            summaryQuill.on('text-change', () => {
                if (isSyncingSummaryEditor) return;
                const textLen = getSummaryPlainText().length;
                if (textLen > 500) {
                    summaryQuill.deleteText(500, textLen);
                }
                syncSummaryFromEditor();
                updateCV();
            });
        }

        function initSkillsEditor() {
            const editorHost = document.getElementById('inp-skills-editor');
            const fallbackTextarea = document.getElementById('inp-skills');
            if (!editorHost || !fallbackTextarea) return;
            if (typeof Quill === 'undefined') return;

            skillsQuill = new Quill('#inp-skills-editor', {
                theme: 'snow',
                placeholder: 'List your key skills...',
                modules: {
                    toolbar: [
                        ['bold', 'italic', 'underline'],
                        [{ list: 'bullet' }, { list: 'ordered' }],
                        ['clean']
                    ]
                }
            });

            const toolbar = skillsQuill.getModule('toolbar');
            if (toolbar && toolbar.container) {
                toolbar.container.classList.add('summary-rich-toolbar');
            }
            if (skillsQuill.root && skillsQuill.root.parentElement) {
                skillsQuill.root.parentElement.classList.add('summary-rich-container');
            }

            editorHost.style.display = '';
            fallbackTextarea.style.display = 'none';
            addToolbarTooltipsForQuill(skillsQuill);

            skillsQuill.on('text-change', () => {
                if (isSyncingSkillsEditor) return;
                const textLen = getSkillsPlainText().length;
                if (textLen > 300) {
                    skillsQuill.deleteText(300, textLen);
                }
                syncSkillsFromEditor();
                updateCV();
            });
        }

        function getSummaryWordRange(index) {
            if (!summaryQuill) return null;
            const text = summaryQuill.getText() || '';
            if (!text.trim()) return null;

            let start = Math.max(0, Math.min(index, text.length - 1));
            let end = start;

            while (start > 0 && /\S/.test(text[start - 1])) start--;
            while (end < text.length && /\S/.test(text[end])) end++;

            if (end <= start) return null;
            return { index: start, length: end - start };
        }

        function applySummaryInlineFormat(formatName) {
            if (!summaryQuill) return;
            const range = summaryQuill.getSelection(true);
            if (!range) return;
            if (range.length === 0) return;
            const current = summaryQuill.getFormat(range)[formatName];
            summaryQuill.formatText(range.index, range.length, formatName, !current, 'user');
        }

        function applySummaryListFormat(listType) {
            if (!summaryQuill) return;
            const range = summaryQuill.getSelection(true);
            if (!range) return;
            if (range.length === 0) return;
            const current = summaryQuill.getFormat(range).list;
            summaryQuill.formatLine(range.index, range.length, 'list', current === listType ? false : listType, 'user');
        }

        function applySummaryLinkFormat() {
            if (!summaryQuill) return;
            const range = summaryQuill.getSelection(true);
            if (!range) return;
            if (range.length === 0) return;
            const existing = summaryQuill.getFormat(range).link || '';
            summaryLinkRange = { index: range.index, length: range.length };
            showSummaryLinkPopover(existing);
        }

        function bindSummaryToolbarHandlers() {
            if (!summaryQuill) return;
            const toolbar = summaryQuill.getModule('toolbar');
            if (!toolbar) return;

            toolbar.addHandler('bold', () => applySummaryInlineFormat('bold'));
            toolbar.addHandler('italic', () => applySummaryInlineFormat('italic'));
            toolbar.addHandler('underline', () => applySummaryInlineFormat('underline'));
            toolbar.addHandler('list', (value) => applySummaryListFormat(value || 'bullet'));
            toolbar.addHandler('link', () => applySummaryLinkFormat());
        }

        function addToolbarTooltipsForQuill(quill) {
            if (!quill) return;
            const toolbar = quill.getModule('toolbar');
            const container = toolbar && toolbar.container ? toolbar.container : null;
            if (!container) return;

            const setTitle = (selector, text) => {
                const btn = container.querySelector(selector);
                if (btn) btn.setAttribute('title', text);
            };

            setTitle('button.ql-bold', 'Bold');
            setTitle('button.ql-italic', 'Italic');
            setTitle('button.ql-underline', 'Underline');
            setTitle('button.ql-list[value="bullet"]', 'Bullet list');
            setTitle('button.ql-list[value="ordered"]', 'Numbered list');
            setTitle('button.ql-link', 'Add or edit link');
            setTitle('button.ql-clean', 'Clear formatting');
        }

        function addSummaryToolbarTooltips() {
            addToolbarTooltipsForQuill(summaryQuill);
        }

        function cleanupInlineRichEditors() {
            inlineRichEditors.forEach((entry, key) => {
                if (!entry || !entry.textarea || !document.body.contains(entry.textarea)) {
                    const node = (entry && (entry.wrapper || entry.host)) || null;
                    if (node && node.parentNode) node.parentNode.removeChild(node);
                    inlineRichEditors.delete(key);
                }
            });
        }

        function initInlineRichEditor(textarea, editorKey, onChange, options = {}) {
            if (!textarea || typeof Quill === 'undefined') return;
            if (inlineRichEditors.has(editorKey)) return;
            const allowOrderedList = options.allowOrderedList !== false;

            const wrapper = document.createElement('div');
            wrapper.className = 'rich-editor-wrap';
            textarea.parentNode.insertBefore(wrapper, textarea);

            const host = document.createElement('div');
            host.className = 'summary-rich-editor inline-rich-editor';
            wrapper.appendChild(host);
            textarea.style.display = 'none';

            const quill = new Quill(host, {
                theme: 'snow',
                modules: {
                    toolbar: [
                        ['bold', 'italic', 'underline'],
                        allowOrderedList ? [{ list: 'bullet' }, { list: 'ordered' }] : [{ list: 'bullet' }],
                        ['link', 'clean']
                    ]
                }
            });
            const toolbar = quill.getModule('toolbar');
            if (toolbar && toolbar.container) {
                toolbar.container.classList.add('inline-rich-toolbar');
            }
            if (quill.root && quill.root.parentElement) {
                quill.root.parentElement.classList.add('inline-rich-container');
            }

            addToolbarTooltipsForQuill(quill);

            const hint = document.createElement('div');
            hint.className = 'rich-editor-hint';
            hint.innerHTML = 'Highlight text, then click the <strong>🔗 Link</strong> button above to add a hyperlink.';
            wrapper.appendChild(hint);

            let isSyncing = true;
            quill.clipboard.dangerouslyPasteHTML(sanitizeSummaryHTML(textarea.value || ''));
            isSyncing = false;

            quill.on('text-change', () => {
                if (isSyncing) return;
                const sanitized = sanitizeSummaryHTML(quill.root.innerHTML);
                textarea.value = sanitized;
                if (typeof onChange === 'function') onChange(sanitized);
            });

            inlineRichEditors.set(editorKey, { textarea, quill, host, wrapper });
        }

        function initSectionInlineRichEditors() {
            cleanupInlineRichEditors();

            document.querySelectorAll('textarea[data-rich-list-key][data-rich-list-index]').forEach((textarea) => {
                const key = textarea.getAttribute('data-rich-list-key');
                const idx = Number(textarea.getAttribute('data-rich-list-index'));
                if (!key || Number.isNaN(idx)) return;
                initInlineRichEditor(textarea, `list:${key}:${idx}`, (value) => updateListItem(key, idx, value));
            });

            document.querySelectorAll('textarea[data-rich-custom-id][data-rich-custom-index]').forEach((textarea) => {
                const id = textarea.getAttribute('data-rich-custom-id');
                const idx = Number(textarea.getAttribute('data-rich-custom-index'));
                if (!id || Number.isNaN(idx)) return;
                initInlineRichEditor(textarea, `custom:${id}:${idx}`, (value) => updateCustomSectionItem(id, idx, value));
            });

            document.querySelectorAll('textarea[data-rich-exp-index]').forEach((textarea) => {
                const idx = Number(textarea.getAttribute('data-rich-exp-index'));
                if (Number.isNaN(idx)) return;
                initInlineRichEditor(textarea, `exp:${idx}`, (value) => updateExp(idx, 'bullets', value), { allowOrderedList: false });
            });

            document.querySelectorAll('textarea[data-rich-proj-index]').forEach((textarea) => {
                const idx = Number(textarea.getAttribute('data-rich-proj-index'));
                if (Number.isNaN(idx)) return;
                initInlineRichEditor(textarea, `proj:${idx}`, (value) => updateProj(idx, 'bullets', value), { allowOrderedList: false });
            });
        }

        function ensureSummaryLinkPopover() {
            if (summaryLinkPopover) return;
            const editorHost = document.getElementById('inp-summary-editor');
            if (!editorHost) return;

            const popover = document.createElement('div');
            popover.className = 'summary-link-popover';
            popover.innerHTML = `
                <div class="summary-link-popover-title">Add Link</div>
                <input type="text" class="summary-link-input" placeholder="https://example.com/username">
                <div class="summary-link-actions">
                    <button type="button" class="summary-link-btn summary-link-apply">Apply</button>
                    <button type="button" class="summary-link-btn summary-link-remove">Remove</button>
                </div>
            `;
            document.body.appendChild(popover);
            summaryLinkPopover = popover;

            const input = popover.querySelector('.summary-link-input');
            const applyBtn = popover.querySelector('.summary-link-apply');
            const removeBtn = popover.querySelector('.summary-link-remove');

            applyBtn.addEventListener('click', () => {
                if (!summaryQuill || !summaryLinkRange) return;
                let href = (input.value || '').trim();
                if (!href) return;
                if (!/^(https?:\/\/|mailto:|tel:)/i.test(href)) href = `https://${href}`;
                summaryQuill.formatText(summaryLinkRange.index, summaryLinkRange.length, 'link', href, 'user');
                hideSummaryLinkPopover();
                summaryQuill.setSelection(summaryLinkRange.index + summaryLinkRange.length, 0, 'silent');
                updateCV();
            });

            removeBtn.addEventListener('click', () => {
                if (!summaryQuill || !summaryLinkRange) return;
                summaryQuill.formatText(summaryLinkRange.index, summaryLinkRange.length, 'link', false, 'user');
                hideSummaryLinkPopover();
                summaryQuill.setSelection(summaryLinkRange.index + summaryLinkRange.length, 0, 'silent');
                updateCV();
            });

            input.addEventListener('keydown', (event) => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    applyBtn.click();
                }
                if (event.key === 'Escape') {
                    event.preventDefault();
                    hideSummaryLinkPopover();
                }
            });

            document.addEventListener('mousedown', (event) => {
                if (!summaryLinkPopover || summaryLinkPopover.style.display !== 'block') return;
                const linkBtn = getSummaryLinkToolbarButton();
                if (summaryLinkPopover.contains(event.target)) return;
                if (linkBtn && linkBtn.contains(event.target)) return;
                hideSummaryLinkPopover();
            });
        }

        function getSummaryLinkToolbarButton() {
            if (!summaryQuill) return null;
            const toolbar = summaryQuill.getModule('toolbar');
            const container = toolbar && toolbar.container ? toolbar.container : null;
            if (!container) return null;
            return container.querySelector('.ql-link');
        }

        function showSummaryLinkPopover(currentUrl) {
            if (!summaryLinkPopover) return;
            const linkBtn = getSummaryLinkToolbarButton();
            const input = summaryLinkPopover.querySelector('.summary-link-input');
            if (!linkBtn || !input) return;

            const rect = linkBtn.getBoundingClientRect();
            summaryLinkPopover.style.left = `${Math.round(rect.left)}px`;
            summaryLinkPopover.style.top = `${Math.round(rect.bottom + 8)}px`;
            summaryLinkPopover.style.display = 'block';
            input.value = currentUrl || '';
            setTimeout(() => {
                input.focus();
                input.select();
            }, 0);
        }

        function hideSummaryLinkPopover() {
            if (!summaryLinkPopover) return;
            summaryLinkPopover.style.display = 'none';
            summaryLinkRange = null;
        }

        function sanitizeSummaryHTML(value) {
            const html = String(value || '').trim();
            if (!html) return '';

            const template = document.createElement('template');
            template.innerHTML = html;
            template.content.querySelectorAll('script, style, iframe, object, embed').forEach(el => el.remove());

            const allowed = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'UL', 'OL', 'LI', 'A']);

            const walk = (node) => {
                if (!node || !node.childNodes) return;
                Array.from(node.childNodes).forEach(child => {
                    if (child.nodeType === Node.ELEMENT_NODE) {
                        const tag = child.tagName.toUpperCase();
                        if (tag === 'SPAN') {
                            const style = (child.getAttribute('style') || '').toLowerCase();
                            if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) {
                                const strong = document.createElement('strong');
                                while (child.firstChild) strong.appendChild(child.firstChild);
                                child.replaceWith(strong);
                                walk(node);
                                return;
                            }
                        }
                        if (!allowed.has(tag)) {
                            const frag = document.createDocumentFragment();
                            while (child.firstChild) frag.appendChild(child.firstChild);
                            child.replaceWith(frag);
                            walk(node);
                            return;
                        }

                        Array.from(child.attributes).forEach(attr => {
                            const name = attr.name.toLowerCase();
                            if (tag === 'A' && (name === 'href' || name === 'target' || name === 'rel')) return;
                            child.removeAttribute(attr.name);
                        });

                        if (tag === 'A') {
                            const href = (child.getAttribute('href') || '').trim();
                            if (!href) {
                                child.replaceWith(document.createTextNode(child.textContent || ''));
                                return;
                            }
                            if (!/^(https?:\/\/|mailto:|tel:)/i.test(href)) {
                                child.setAttribute('href', `https://${href}`);
                            }
                            child.setAttribute('target', '_blank');
                            child.setAttribute('rel', 'noopener noreferrer');
                        }
                    }
                    walk(child);
                });
            };

            walk(template.content);
            const sanitized = template.innerHTML.trim();
            return sanitized === '<p><br></p>' ? '' : sanitized;
        }

        function convertMarkdownBoldToHTML(value) {
            return String(value || '')
                .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
                .replace(/__([^_]+)__/g, '<strong>$1</strong>');
        }

        function normalizeImportedRichText(value, sectionType = 'general') {
            const base = convertMarkdownBoldToHTML(value);
            return applyBalancedKeywordBolding(base, sectionType);
        }

        function normalizeImportedString(value) {
            if (value === null || value === undefined) return '';
            const tmp = document.createElement('template'); // inert: nothing in it loads or runs
            tmp.innerHTML = convertMarkdownBoldToHTML(String(value));
            return (tmp.content.textContent || '')
                .replace(/\r/g, '')
                .split('\n')
                .map(line => line.replace(/[^\S\r\n]+/g, ' ').trim())
                .join('\n')
                .trim();
        }

        function htmlToMultilineText(value) {
            const tmp = document.createElement('template'); // inert: nothing in it loads or runs
            tmp.innerHTML = String(value || '').replace(/<br\s*\/?>/gi, '\n');
            return (tmp.content.textContent || '')
                .replace(/\r/g, '')
                .split('\n')
                .map(line => line.trim())
                .join('\n')
                .trim();
        }

        function normalizeCategoryHTML(value) {
            const multiline = String(value || '')
                .replace(/\r/g, '')
                .split('\n')
                .map(line => line.trim())
                .filter(Boolean)
                .join('<br>');
            return sanitizeSummaryHTML(multiline);
        }

        function escapeRegex(value) {
            return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        }

        function getKeywordPattern(sectionType) {
            const sectionTerms = {
                summary: ['led', 'managed', 'improved', 'delivered', 'optimized', 'audit', 'compliance', 'gst', 'tax', 'finance'],
                experience: ['led', 'managed', 'executed', 'analyzed', 'delivered', 'optimized', 'automated', 'audit', 'compliance', 'gst', 'tax', 'internal control'],
                projects: ['built', 'developed', 'implemented', 'designed', 'analyzed', 'optimized', 'reduced', 'improved'],
                certifications: ['certified', 'certificate', 'course', 'specialization', 'program'],
                achievements: ['awarded', 'won', 'rank', 'top', 'recognized', 'achieved'],
                leadership: ['led', 'coordinated', 'mentored', 'organized', 'managed', 'captained'],
                interests: ['volunteering', 'writing', 'public speaking', 'sports', 'research'],
                skills: ['excel', 'sap', 'tally', 'power bi', 'financial modeling', 'audit', 'taxation', 'compliance']
            };
            const terms = sectionTerms[sectionType] || sectionTerms.experience;
            const termsRegex = terms
                .map(term => (term.includes(' ') ? escapeRegex(term) : `\\b${escapeRegex(term)}\\b`))
                .join('|');
            const impactRegex = '\\b\\d+(?:\\.\\d+)?%\\b|\\b(?:rs\\.?|inr)\\s?\\d[\\d,]*\\b|\\b\\d+\\+\\s*(?:clients?|audits?|projects?|users?|teams?|months?|years?)\\b';
            return new RegExp(`(${impactRegex}|${termsRegex})`, 'gi');
        }

        function applyBalancedKeywordBolding(value, sectionType = 'general') {
            const sanitized = sanitizeSummaryHTML(convertMarkdownBoldToHTML(value || ''));
            if (!sanitized) return '';

            const template = document.createElement('template');
            template.innerHTML = sanitized;
            const pattern = getKeywordPattern(sectionType);
            const maxHighlights = sectionType === 'summary' ? 6 : 10;
            let highlights = 0;

            const walk = (node) => {
                if (highlights >= maxHighlights) return;
                if (node.nodeType === Node.TEXT_NODE) {
                    const parentTag = node.parentElement ? node.parentElement.tagName.toUpperCase() : '';
                    if (['STRONG', 'B', 'A', 'CODE', 'PRE'].includes(parentTag)) return;
                    const text = node.nodeValue || '';
                    if (!text.trim()) return;

                    pattern.lastIndex = 0;
                    let match;
                    let lastIndex = 0;
                    let hasReplacement = false;
                    const frag = document.createDocumentFragment();
                    while ((match = pattern.exec(text)) !== null) {
                        if (highlights >= maxHighlights) break;
                        const start = match.index;
                        const matched = match[0];
                        if (start > lastIndex) {
                            frag.appendChild(document.createTextNode(text.slice(lastIndex, start)));
                        }
                        const strong = document.createElement('strong');
                        strong.textContent = matched;
                        frag.appendChild(strong);
                        lastIndex = start + matched.length;
                        hasReplacement = true;
                        highlights++;
                    }
                    if (hasReplacement) {
                        if (lastIndex < text.length) {
                            frag.appendChild(document.createTextNode(text.slice(lastIndex)));
                        }
                        node.replaceWith(frag);
                    }
                    return;
                }

                if (node.nodeType !== Node.ELEMENT_NODE) return;
                const tag = node.tagName.toUpperCase();
                if (['SCRIPT', 'STYLE', 'STRONG', 'B', 'A', 'CODE', 'PRE'].includes(tag)) return;
                Array.from(node.childNodes).forEach(child => walk(child));
            };

            Array.from(template.content.childNodes).forEach(node => walk(node));
            return sanitizeSummaryHTML(template.innerHTML);
        }

        function applyBoldToBulletList(items, sectionType) {
            return (Array.isArray(items) ? items : [])
                .map(item => normalizeImportedRichText(item, sectionType))
                .filter(item => !!getPlainTextFromHTML(item));
        }

        function detectLanguagesFromPayload(payload) {
            const sources = [
                payload.languages,
                payload.language,
                payload.known_languages,
                payload.personal?.languages,
                payload.personal?.known_languages
            ];
            for (const src of sources) {
                if (!src) continue;
                if (Array.isArray(src)) {
                    const arr = src.map(v => normalizeImportedString(v)).filter(Boolean);
                    if (arr.length) return arr;
                }
                const asString = normalizeImportedString(src);
                if (asString) {
                    const arr = asString.split(/[,|\n]/).map(v => v.trim()).filter(Boolean);
                    if (arr.length) return arr;
                }
            }
            return [];
        }

        function parseLegacyContact(personal) {
            if (!personal || typeof personal !== 'object') return;
            const contact = normalizeImportedString(personal.contact);
            if (!contact) return;

            const parts = contact
                .split(/[|\n,]/)
                .map(part => part.trim())
                .filter(Boolean);
            if (!parts.length) return;

            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;
            const phoneRegex = /(?:\+|00)?(?:\d[ \-\(\)\.]{0,2}){8,}\d/;
            const linkedinRegex = /(linkedin\.com\/|^linkedin\b)/i;

            const leftovers = [];
            parts.forEach(part => {
                if (!personal.email && emailRegex.test(part)) {
                    personal.email = part;
                    return;
                }
                if (!personal.phone && phoneRegex.test(part)) {
                    personal.phone = part;
                    return;
                }
                if (!personal.linkedin && linkedinRegex.test(part)) {
                    personal.linkedin = part;
                    return;
                }
                leftovers.push(part);
            });

            if (!personal.location && leftovers.length) {
                personal.location = leftovers[leftovers.length - 1];
            }
        }

        function normalizeImportedPayload(rawPayload) {
            const incoming = rawPayload && typeof rawPayload === 'object' ? rawPayload : {};
            const normalized = JSON.parse(JSON.stringify(cvData || {}));

            const personalIncoming = { ...(incoming.personal || {}) };
            if (!personalIncoming.contact && incoming.contact) personalIncoming.contact = incoming.contact;
            parseLegacyContact(personalIncoming);
            normalized.personal = {
                ...(normalized.personal || {}),
                ...personalIncoming,
                name: normalizeImportedString(personalIncoming.name || normalized.personal?.name || ''),
                tagline: normalizeImportedString(personalIncoming.tagline || normalized.personal?.tagline || ''),
                phone: normalizeImportedString(personalIncoming.phone || normalized.personal?.phone || ''),
                email: normalizeImportedString(personalIncoming.email || normalized.personal?.email || ''),
                linkedin: normalizeImportedString(personalIncoming.linkedin || normalized.personal?.linkedin || ''),
                location: normalizeImportedString(personalIncoming.location || normalized.personal?.location || ''),
                contact: normalizeImportedString(personalIncoming.contact || normalized.personal?.contact || '')
            };
            normalized.personal.socialLinks = Array.isArray(personalIncoming.socialLinks)
                ? personalIncoming.socialLinks
                    .filter(link => link && typeof link === 'object')
                    .map(link => ({ url: normalizeImportedString(link.url), label: normalizeImportedString(link.label) }))
                : (Array.isArray(normalized.personal.socialLinks) ? normalized.personal.socialLinks : []);

            if (incoming.summary !== undefined) {
                normalized.summary = normalizeImportedRichText(incoming.summary, 'summary');
            }
            if (incoming.skills !== undefined) {
                normalized.skills = normalizeImportedRichText(incoming.skills, 'skills');
            }

            if (Array.isArray(incoming.education)) {
                normalized.education = incoming.education.map(item => ({
                    degree: normalizeImportedString(item?.degree || ''),
                    institute: normalizeCategoryHTML(htmlToMultilineText(item?.institute || item?.institution || '')),
                    year: normalizeImportedString(item?.year || ''),
                    marks: normalizeImportedString(item?.marks || ''),
                    remarks: normalizeImportedString(item?.remarks || '')
                })).filter(item => Object.values(item).some(v => normalizeImportedString(getPlainTextFromHTML(v))));
            }

            if (Array.isArray(incoming.experience)) {
                normalized.experience = incoming.experience.map((item, index) => ({
                    role: normalizeImportedString(item?.role || ''),
                    company: normalizeImportedString(item?.company || ''),
                    dates: normalizeImportedString(item?.dates || ''),
                    intro: normalizeImportedString(item?.intro || ''),
                    link: normalizeImportedString(item?.link || ''),
                    category: normalizeCategoryHTML(htmlToMultilineText(item?.category || '')),
                    bullets: applyBoldToBulletList(item?.bullets || [], 'experience'),
                    mergedWithPrevious: !!item?.mergedWithPrevious && index > 0,
                    titleMergedWithPrevious: !!item?.titleMergedWithPrevious && index > 0 && !item?.mergedWithPrevious
                })).filter(item => Object.values(item).some(v => Array.isArray(v) ? v.length : normalizeImportedString(getPlainTextFromHTML(v))));
            }

            if (Array.isArray(incoming.projects)) {
                normalized.projects = incoming.projects.map(item => ({
                    title: normalizeImportedString(item?.title || ''),
                    titleLink: normalizeImportedString(item?.titleLink || ''),
                    description: normalizeImportedString(item?.description || ''),
                    bullets: applyBoldToBulletList(item?.bullets || [], 'projects')
                })).filter(item => Object.values(item).some(v => Array.isArray(v) ? v.length : normalizeImportedString(getPlainTextFromHTML(v))));
            }

            if (Array.isArray(incoming.certifications)) {
                normalized.certifications = incoming.certifications.map(item => {
                    if (typeof item === 'string') {
                        return { name: normalizeImportedString(item), issuer: '' };
                    }
                    return {
                        name: normalizeImportedString(item?.name || ''),
                        issuer: normalizeImportedString(item?.issuer || '')
                    };
                }).filter(item => normalizeImportedString(getPlainTextFromHTML(item.name || item.issuer)));
            }

            ['achievements', 'leadership', 'interests'].forEach(key => {
                if (Array.isArray(incoming[key])) {
                    normalized[key] = incoming[key]
                        .map(item => normalizeImportedRichText(item, key))
                        .filter(item => !!getPlainTextFromHTML(item));
                }
            });

            const incomingCustom = Array.isArray(incoming.customSections) ? incoming.customSections : [];
            const customSections = incomingCustom.map(section => ({
                id: safeCustomSectionId(normalizeImportedString(section?.id)),
                title: normalizeImportedString(section?.title) || 'Custom Section',
                items: (Array.isArray(section?.items) ? section.items : [])
                    .map(item => normalizeImportedRichText(item, 'experience'))
                    .filter(item => !!getPlainTextFromHTML(item))
            })).filter(section => section.items.length || section.title);

            const languageItems = detectLanguagesFromPayload(incoming).map(item => normalizeImportedRichText(item, 'skills'));
            if (languageItems.length) {
                const existingLanguages = customSections.find(section => (section.title || '').toLowerCase() === 'languages');
                if (existingLanguages) {
                    existingLanguages.items = Array.from(new Set([...(existingLanguages.items || []), ...languageItems]));
                    if (!existingLanguages.id) existingLanguages.id = 'custom_languages';
                } else {
                    customSections.push({
                        id: 'custom_languages',
                        title: 'Languages',
                        items: languageItems
                    });
                }
            }

            if (customSections.length) normalized.customSections = customSections;

            normalized.sectionOrder = Array.isArray(incoming.sectionOrder)
                ? incoming.sectionOrder.slice()
                : Array.isArray(normalized.sectionOrder) ? normalized.sectionOrder.slice() : [...BASE_SECTION_ORDER];

            ensureCvDataShape();
            return normalized;
        }

        // AI text → safe CV HTML. A line that already carries the AI's bold keywords is only sanitised (nothing is
        // bolded twice). A plain line gets the builder's keyword bolding in AI Enhance (as before) and stays plain in
        // the per-section buttons (as before).
        function aiLineToHtml(value, sectionType = 'general', autoBold = true) {
            const raw = String(value || '').trim();
            if (!raw) return '';
            if (!autoBold || /<strong>|\*\*/i.test(raw)) return sanitizeSummaryHTML(convertMarkdownBoldToHTML(raw));
            return normalizeImportedRichText(raw, sectionType);
        }

        // A line the AI kept word for word keeps the student's own formatting.
        function aiKeepOrReplace(aiValue, originalHtml, sectionType, autoBold = true) {
            if (getPlainTextFromHTML(aiValue) === getPlainTextFromHTML(originalHtml)) return originalHtml;
            return aiLineToHtml(aiValue, sectionType, autoBold);
        }

        function buildAiEnhancePreview(data) {
            const lines = [];
            const summary = getPlainTextFromHTML(data.summary || '');
            if (summary) lines.push(`Summary:\n${summary}`);

            if (Array.isArray(data.experience) && data.experience.length) {
                const expLines = [];
                data.experience.forEach((exp, idx) => {
                    const bullets = (exp.bullets || []).map(b => getPlainTextFromHTML(b)).filter(Boolean);
                    if (!bullets.length) return;
                    const heading = getPlainTextFromHTML(exp.company || exp.role || `Experience ${idx + 1}`);
                    expLines.push(`${heading}\n${bullets.map((b, i) => `${i + 1}. ${b}`).join('\n')}`);
                });
                if (expLines.length) lines.push(`Experience:\n${expLines.join('\n\n')}`);
            }

            if (Array.isArray(data.projects) && data.projects.length) {
                const projLines = [];
                data.projects.forEach((proj, idx) => {
                    const bullets = (proj.bullets || []).map(b => getPlainTextFromHTML(b)).filter(Boolean);
                    const description = getPlainTextFromHTML(proj.description || '');
                    if (!bullets.length && !description) return;
                    const heading = getPlainTextFromHTML(proj.title || `Project ${idx + 1}`);
                    const body = [description, ...bullets.map((b, i) => `${i + 1}. ${b}`)].filter(Boolean);
                    projLines.push(`${heading}\n${body.join('\n')}`);
                });
                if (projLines.length) lines.push(`Projects:\n${projLines.join('\n\n')}`);
            }

            const simpleSections = [
                ['Certifications', (data.certifications || []).map(c => `${getPlainTextFromHTML(c?.name || '')}${c?.issuer ? ` - ${getPlainTextFromHTML(c.issuer)}` : ''}`).filter(Boolean)],
                ['Achievements', (data.achievements || []).map(v => getPlainTextFromHTML(v)).filter(Boolean)],
                ['Leadership', (data.leadership || []).map(v => getPlainTextFromHTML(v)).filter(Boolean)],
                ['Interests', (data.interests || []).map(v => getPlainTextFromHTML(v)).filter(Boolean)]
            ];
            simpleSections.forEach(([label, items]) => {
                if (!items.length) return;
                lines.push(`${label}:\n${items.map((item, index) => `${index + 1}. ${item}`).join('\n')}`);
            });

            const skills = getPlainTextFromHTML(data.skills || '');
            if (skills) lines.push(`Skills:\n${skills}`);

            return lines.join('\n\n').trim() || '(no content)';
        }

        function getPlainTextFromHTML(value) {
            const tmp = document.createElement('template'); // inert: nothing in it loads or runs
            tmp.innerHTML = String(value || '');
            return (tmp.content.textContent || '').replace(/\s+/g, ' ').trim();
        }

        function bulletsToRichHTML(items) {
            const list = Array.isArray(items) ? items.filter(item => String(item || '').trim()) : [];
            if (!list.length) return '';
            return `<ul>${list.map(item => `<li>${sanitizeSummaryHTML(item || '') || ''}</li>`).join('')}</ul>`;
        }

        function richHTMLToBulletArray(value) {
            const sanitized = sanitizeSummaryHTML(value || '');
            if (!sanitized) return [];

            const template = document.createElement('template');
            template.innerHTML = sanitized;

            const listItems = Array.from(template.content.querySelectorAll('li'))
                .map(item => item.innerHTML.trim())
                .filter(Boolean);
            if (listItems.length) return listItems;

            const paragraphs = Array.from(template.content.querySelectorAll('p'))
                .map(item => item.innerHTML.trim())
                .filter(Boolean);
            if (paragraphs.length) return paragraphs;

            const plain = getPlainTextFromHTML(sanitized);
            return plain ? [plain] : [];
        }

        function normalizeEducationMerges() {
            if (!Array.isArray(cvData.education)) {
                cvData.education = [];
                return;
            }
            cvData.education.forEach((edu, index) => {
                if (!edu || typeof edu !== 'object') cvData.education[index] = {};
                cvData.education[index].mergedWithPrevious = !!cvData.education[index].mergedWithPrevious && index > 0;
            });
        }

        function normalizeExperienceMerges() {
            if (!Array.isArray(cvData.experience)) {
                cvData.experience = [];
                return;
            }
            cvData.experience.forEach((exp, index) => {
                if (!exp || typeof exp !== 'object') cvData.experience[index] = {};
                if (!Array.isArray(cvData.experience[index].bullets)) cvData.experience[index].bullets = [];
                cvData.experience[index].mergedWithPrevious = !!cvData.experience[index].mergedWithPrevious && index > 0;
                cvData.experience[index].titleMergedWithPrevious = !!cvData.experience[index].titleMergedWithPrevious && index > 0 && !cvData.experience[index].mergedWithPrevious;
            });
        }

        function getSummaryPlainText() {
            if (summaryQuill) {
                return (summaryQuill.getText() || '').replace(/\s+/g, ' ').trim();
            }
            const fallback = document.getElementById('inp-summary');
            return (fallback?.value || '').replace(/\s+/g, ' ').trim();
        }

        function getSkillsPlainText() {
            if (skillsQuill) {
                return (skillsQuill.getText() || '').replace(/\s+/g, ' ').trim();
            }
            return getPlainTextFromHTML(document.getElementById('inp-skills')?.value || '');
        }

        function syncSummaryFromEditor() {
            const fallbackTextarea = document.getElementById('inp-summary');
            if (!fallbackTextarea) return;
            if (!summaryQuill) return;

            const sanitized = sanitizeSummaryHTML(summaryQuill.root.innerHTML);
            fallbackTextarea.value = sanitized;
            cvData.summary = sanitized;
        }

        function setSummaryEditorValue(value) {
            const fallbackTextarea = document.getElementById('inp-summary');
            if (fallbackTextarea) fallbackTextarea.value = value || '';

            if (!summaryQuill) return;
            isSyncingSummaryEditor = true;
            const safeHTML = sanitizeSummaryHTML(value || '');
            summaryQuill.clipboard.dangerouslyPasteHTML(safeHTML || '');
            isSyncingSummaryEditor = false;
            syncSummaryFromEditor();
        }

        function syncSkillsFromEditor() {
            const fallbackTextarea = document.getElementById('inp-skills');
            if (!fallbackTextarea) return;
            if (!skillsQuill) return;

            const sanitized = sanitizeSummaryHTML(skillsQuill.root.innerHTML);
            fallbackTextarea.value = sanitized;
            cvData.skills = sanitized;
        }

        function setSkillsEditorValue(value) {
            const fallbackTextarea = document.getElementById('inp-skills');
            if (fallbackTextarea) fallbackTextarea.value = value || '';

            if (!skillsQuill) return;
            isSyncingSkillsEditor = true;
            const safeHTML = sanitizeSummaryHTML(value || '');
            skillsQuill.clipboard.dangerouslyPasteHTML(safeHTML || '');
            isSyncingSkillsEditor = false;
            syncSkillsFromEditor();
        }

        function ensureCvDataShape() {
            if (!cvData || typeof cvData !== 'object') {
                cvData = {
                    personal: { name: "", tagline: "", contact: "", phone: "", email: "", linkedin: "", location: "", socialLinks: [] },
                    summary: "",
                    education: [],
                    experience: [],
                    projects: [],
                    certifications: [],
                    achievements: [],
                    interests: [],
                    leadership: [],
                    skills: "",
                    themeAccent: "",
                    themeFont: "",
                    customSections: [],
                    sectionOrder: [...BASE_SECTION_ORDER],
                    tableSettings: getDefaultTableSettings(),
                    sectionLabels: {},
                    sectionGroups: {},
                    templateFile: DEFAULT_TEMPLATE_FILE
                };
            }
            if (!cvData.personal) cvData.personal = { name: "", tagline: "", contact: "", phone: "", email: "", linkedin: "", location: "", socialLinks: [] };
            if (typeof cvData.personal.phone !== 'string') cvData.personal.phone = '';
            if (typeof cvData.personal.email !== 'string') cvData.personal.email = '';
            if (typeof cvData.personal.linkedin !== 'string') cvData.personal.linkedin = '';
            if (typeof cvData.personal.location !== 'string') cvData.personal.location = '';
            if (!Array.isArray(cvData.personal.socialLinks)) cvData.personal.socialLinks = [];
            if ((!cvData.personal.phone || !cvData.personal.email) && cvData.personal.contact) {
                parseLegacyContact(cvData.personal);
            }
            if (!Array.isArray(cvData.education)) cvData.education = [];
            if (!Array.isArray(cvData.experience)) cvData.experience = [];
            normalizeExperienceMerges();
            if (!Array.isArray(cvData.projects)) cvData.projects = [];
            if (!Array.isArray(cvData.certifications)) cvData.certifications = [];
            if (!Array.isArray(cvData.achievements)) cvData.achievements = [];
            if (!Array.isArray(cvData.interests)) cvData.interests = [];
            if (!Array.isArray(cvData.leadership)) cvData.leadership = [];
            if (!Array.isArray(cvData.customSections)) cvData.customSections = [];
            if (!Array.isArray(cvData.sectionOrder)) cvData.sectionOrder = [...BASE_SECTION_ORDER];
            if (typeof cvData.summary !== 'string') cvData.summary = cvData.summary ? String(cvData.summary) : '';
            if (typeof cvData.skills !== 'string') cvData.skills = cvData.skills ? String(cvData.skills) : '';
            if (typeof cvData.themeAccent !== 'string') cvData.themeAccent = '';
            if (typeof cvData.themeFont !== 'string') cvData.themeFont = '';
            cvData.personal.name = normalizeImportedString(cvData.personal.name || '');
            cvData.personal.tagline = normalizeImportedString(cvData.personal.tagline || '');
            cvData.personal.contact = normalizeImportedString(cvData.personal.contact || '');
            cvData.personal.phone = normalizeImportedString(cvData.personal.phone || '');
            cvData.personal.email = normalizeImportedString(cvData.personal.email || '');
            cvData.personal.linkedin = normalizeImportedString(cvData.personal.linkedin || '');
            cvData.personal.location = normalizeImportedString(cvData.personal.location || '');
            cvData.education = cvData.education.map((item, index) => {
                const entry = item && typeof item === 'object' ? item : {};
                return {
                    ...entry,
                    degree: normalizeImportedString(entry.degree || ''),
                    institute: normalizeCategoryHTML(htmlToMultilineText(entry.institute || entry.institution || '')),
                    year: normalizeImportedString(entry.year || ''),
                    marks: normalizeImportedString(entry.marks || ''),
                    remarks: normalizeImportedString(entry.remarks || ''),
                    mergedWithPrevious: !!entry.mergedWithPrevious && index > 0
                };
            });
            cvData.experience = cvData.experience.map((item, index) => {
                const entry = item && typeof item === 'object' ? item : {};
                return {
                    ...entry,
                    role: normalizeImportedString(entry.role || ''),
                    company: normalizeImportedString(entry.company || ''),
                    dates: normalizeImportedString(entry.dates || ''),
                    intro: normalizeImportedString(entry.intro || ''),
                    category: normalizeCategoryHTML(htmlToMultilineText(entry.category || '')),
                    mergedWithPrevious: !!entry.mergedWithPrevious && index > 0,
                    titleMergedWithPrevious: !!entry.titleMergedWithPrevious && index > 0 && !entry.mergedWithPrevious,
                    bullets: Array.isArray(entry.bullets) ? entry.bullets : []
                };
            });
            cvData.projects = cvData.projects.map(item => {
                const entry = item && typeof item === 'object' ? item : {};
                return {
                    ...entry,
                    title: normalizeImportedString(entry.title || ''),
                    description: normalizeImportedString(entry.description || ''),
                    bullets: Array.isArray(entry.bullets) ? entry.bullets : []
                };
            });
            cvData.certifications = cvData.certifications.map(item => {
                const entry = item && typeof item === 'object' ? item : {};
                return {
                    ...entry,
                    name: normalizeImportedString(entry.name || (typeof item === 'string' ? item : '')),
                    issuer: normalizeImportedString(entry.issuer || '')
                };
            });
            cvData.customSections = cvData.customSections.map(section => {
                const entry = section && typeof section === 'object' ? section : {};
                return {
                    ...entry,
                    id: normalizeImportedString(entry.id || ''),
                    title: normalizeImportedString(entry.title || 'Custom Section'),
                    items: Array.isArray(entry.items) ? entry.items : []
                };
            });
            if (!cvData.sectionTitles || typeof cvData.sectionTitles !== 'object') {
                cvData.sectionTitles = {};
            }
            ensureTableSettingsShape();
            ensureSectionLabelsShape();
            normalizeSectionGroups();
        }

        function ensureTableSettingsShape() {
            const defaults = getDefaultTableSettings();
            if (!cvData.tableSettings || typeof cvData.tableSettings !== 'object') {
                cvData.tableSettings = defaults;
                return;
            }

            if (!cvData.tableSettings.education || typeof cvData.tableSettings.education !== 'object') {
                cvData.tableSettings.education = defaults.education;
            }
            if (!cvData.tableSettings.education.columns || typeof cvData.tableSettings.education.columns !== 'object') {
                cvData.tableSettings.education.columns = defaults.education.columns;
            }

            Object.keys(defaults.education.columns).forEach((key) => {
                const existing = cvData.tableSettings.education.columns[key];
                const fallback = defaults.education.columns[key];
                const meta = EDUCATION_COLUMN_META[key];
                const rawWidth = Number(existing?.width);
                const boundedWidth = Number.isFinite(rawWidth)
                    ? Math.max(meta.min, Math.min(meta.max, rawWidth))
                    : fallback.width;
                cvData.tableSettings.education.columns[key] = {
                    visible: existing?.visible !== false,
                    width: boundedWidth
                };
            });

            // Optional column order chosen in Table format (absent = the template's own order).
            const order = normalizeEducationColumnOrderKeys(cvData.tableSettings.education.order);
            if (order) cvData.tableSettings.education.order = order;
            else delete cvData.tableSettings.education.order;
        }

        function normalizeEducationColumnOrderKeys(order) {
            if (!Array.isArray(order)) return null;
            const keys = Object.keys(EDUCATION_COLUMN_META);
            const result = order.filter((key, index) => keys.includes(key) && order.indexOf(key) === index);
            if (!result.length) return null;
            keys.forEach((key) => { if (!result.includes(key)) result.push(key); });
            return result;
        }

        // The order the Table format panel lists: the user's own order, else the order the
        // current template draws its columns in (reported by the preview frame).
        function getEducationColumnOrder() {
            ensureCvDataShape();
            return normalizeEducationColumnOrderKeys(cvData.tableSettings.education.order)
                || normalizeEducationColumnOrderKeys(window.__educationColumnInfo?.nativeOrder)
                || Object.keys(EDUCATION_COLUMN_META);
        }

        function getEducationTableSettings() {
            ensureCvDataShape();
            return cvData.tableSettings.education.columns;
        }

        // --- Section Label Defaults ---
        const SECTION_LABEL_DEFAULTS = {
            certifications: 'Certifications',
            interests: 'Interests',
            skills: 'Skills',
            achievements: 'Highlights',
            leadership: 'Positions of Responsibility'
        };

        function ensureSectionLabelsShape() {
            if (!cvData.sectionLabels || typeof cvData.sectionLabels !== 'object') {
                cvData.sectionLabels = {};
            }
            Object.keys(SECTION_LABEL_DEFAULTS).forEach(key => {
                if (!cvData.sectionLabels[key] || typeof cvData.sectionLabels[key] !== 'object') {
                    cvData.sectionLabels[key] = { text: SECTION_LABEL_DEFAULTS[key], visible: true };
                }
                if (typeof cvData.sectionLabels[key].text !== 'string') {
                    cvData.sectionLabels[key].text = SECTION_LABEL_DEFAULTS[key];
                }
                if (typeof cvData.sectionLabels[key].visible !== 'boolean') {
                    cvData.sectionLabels[key].visible = true;
                }
            });
            // Migrate the old terse leadership default to the clearer label.
            if (cvData.sectionLabels.leadership && cvData.sectionLabels.leadership.text === 'Responsibility') {
                cvData.sectionLabels.leadership.text = 'Positions of Responsibility';
            }
        }

        // --- Section Grouping (merge Certifications/Achievements/Leadership/Interests/Skills
        // and any custom sections under one shared heading) ---
        const GROUPABLE_SECTIONS = Object.keys(SECTION_LABEL_DEFAULTS);

        // Custom sections are groupable too — in the preview they are cloned from a built-in
        // section, so they carry the same header + left-label structure grouping relies on.
        function isGroupableSectionId(sectionId) {
            if (GROUPABLE_SECTIONS.includes(sectionId)) return true;
            return (cvData.customSections || []).some(section => section.id === sectionId);
        }

        // A section can only be grouped with whatever groupable section precedes it in the
        // current section order — same adjacency rule as experience/education merging.
        function normalizeSectionGroups() {
            if (!cvData.sectionGroups || typeof cvData.sectionGroups !== 'object') {
                cvData.sectionGroups = {};
            }
            const order = Array.isArray(cvData.sectionOrder) && cvData.sectionOrder.length
                ? cvData.sectionOrder
                : BASE_SECTION_ORDER;
            const groupableInOrder = order.filter(isGroupableSectionId);
            const cleaned = {};
            groupableInOrder.forEach((id, index) => {
                cleaned[id] = index > 0 && !!cvData.sectionGroups[id];
            });
            cvData.sectionGroups = cleaned;
        }

        function groupSectionWithPrevious(sectionId) {
            normalizeSectionOrder();
            cvData.sectionGroups = cvData.sectionGroups || {};
            cvData.sectionGroups[sectionId] = true;
            normalizeSectionGroups();
            renderSectionOrderEditor();
            postToFrame();
            saveLocal();
        }

        function ungroupSection(sectionId) {
            cvData.sectionGroups = cvData.sectionGroups || {};
            cvData.sectionGroups[sectionId] = false;
            normalizeSectionGroups();
            renderSectionOrderEditor();
            postToFrame();
            saveLocal();
        }

        function updateSectionLabel(sectionId, field, value) {
            ensureSectionLabelsShape();
            // Auto-initialize label entry for custom sections (not pre-seeded by ensureSectionLabelsShape)
            if (!cvData.sectionLabels[sectionId]) {
                const customSection = (cvData.customSections || []).find(s => s.id === sectionId);
                if (customSection) {
                    cvData.sectionLabels[sectionId] = { text: customSection.title || '', visible: true };
                } else {
                    return;
                }
            }
            if (field === 'visible') {
                cvData.sectionLabels[sectionId].visible = !!value;
            } else if (field === 'text') {
                cvData.sectionLabels[sectionId].text = String(value || '');
            }
            postToFrame();
            // Sync the panel UI for this section
            const panelId = `section-label-panel-${sectionId}`;
            const panel = document.getElementById(panelId);
            if (panel && panel.classList.contains('open')) {
                // Refresh the input values without closing
                const textInput = panel.querySelector('.section-label-text-input');
                const checkbox = panel.querySelector('.section-label-visible-check');
                const config = cvData.sectionLabels[sectionId];
                if (textInput && field !== 'text') textInput.value = config.text;
                if (checkbox && field !== 'visible') checkbox.checked = config.visible;
            }
        }

        function toggleSectionLabelPanel(sectionId, event) {
            if (event) { event.preventDefault(); event.stopPropagation(); }
            const panelId = `section-label-panel-${sectionId}`;
            const panel = document.getElementById(panelId);
            if (!panel) return;
            const shouldOpen = !panel.classList.contains('open');
            panel.classList.toggle('open', shouldOpen);
            panel.setAttribute('aria-hidden', shouldOpen ? 'false' : 'true');
            if (shouldOpen) renderSectionLabelPanel(sectionId);
        }

        function renderSectionLabelPanel(sectionId) {
            ensureSectionLabelsShape();
            const panelId = `section-label-panel-${sectionId}`;
            const panel = document.getElementById(panelId);
            if (!panel) return;
            const customSectionDefault = (cvData.customSections || []).find(s => s.id === sectionId);
            const config = cvData.sectionLabels[sectionId] || { text: SECTION_LABEL_DEFAULTS[sectionId] || (customSectionDefault ? customSectionDefault.title || '' : ''), visible: true };
            panel.innerHTML = `
                <div class="table-format-panel-head">
                    <div>
                        <div class="table-format-title">Section Label</div>
                        <div class="table-format-subtitle">Rename or hide the grey left-label column.</div>
                    </div>
                    <button class="btn-mini" type="button" onclick="resetSectionLabel('${sectionId}')">Reset</button>
                </div>
                <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap;">
                    <label for="section-label-text-${sectionId}" style="position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap;">Label text</label>
                    <input type="text" id="section-label-text-${sectionId}" name="section-label-text-${sectionId}" class="form-control section-label-text-input" style="flex:1; min-width:120px;"
                        value="${escapeHtml(config.text)}"
                        placeholder="e.g. Certifications"
                        oninput="updateSectionLabel('${sectionId}', 'text', this.value)">
                    <label for="section-label-visible-${sectionId}" style="display:flex; align-items:center; gap:6px; font-size:13px; font-weight:600; white-space:nowrap; cursor:pointer;">
                        <input type="checkbox" id="section-label-visible-${sectionId}" name="section-label-visible-${sectionId}" class="section-label-visible-check" ${config.visible ? 'checked' : ''}
                            onchange="updateSectionLabel('${sectionId}', 'visible', this.checked)">
                        Show label
                    </label>
                </div>
            `;
        }

        function resetSectionLabel(sectionId) {
            ensureSectionLabelsShape();
            if (cvData.sectionLabels[sectionId]) {
                // For custom sections, reset text to the section's own title
                const customSection = (cvData.customSections || []).find(s => s.id === sectionId);
                cvData.sectionLabels[sectionId].text = SECTION_LABEL_DEFAULTS[sectionId] || (customSection ? customSection.title || '' : '');
                cvData.sectionLabels[sectionId].visible = true;
            }
            renderSectionLabelPanel(sectionId);
            postToFrame();
        }

        function getPreferredTemplateFile(savedTemplateFile, availableTemplateFiles = []) {
            const saved = typeof savedTemplateFile === 'string' ? savedTemplateFile.trim() : '';
            return saved && availableTemplateFiles.includes(saved) ? saved : DEFAULT_TEMPLATE_FILE;
        }

        function getSelectedTemplateFile() {
            return document.getElementById('template-select')?.value || DEFAULT_TEMPLATE_FILE;
        }

        function syncCurrentTemplateName() {
            const select = document.getElementById('template-select');
            const nameEl = document.getElementById('current-template-name');
            if (!select || !nameEl) return;
            const option = select.options[select.selectedIndex];
            if (option) nameEl.textContent = option.text;
        }

        function serializeState(state) {
            return JSON.stringify(state);
        }

        function toSafeFilename(base) {
            const clean = String(base || 'CV')
                .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
                .replace(/\s+/g, '_')
                .replace(/_+/g, '_')
                .replace(/^_+|_+$/g, '');
            return clean || 'CV';
        }

        function getCurrentEditorState() {
            ensureCvDataShape();
            normalizeSectionOrder();
            return {
                cvData: JSON.parse(JSON.stringify(cvData)),
                templateFile: getSelectedTemplateFile()
            };
        }

        function initializeUndoRedoHistory() {
            const initial = getCurrentEditorState();
            undoStack = [initial];
            redoStack = [];
            lastUndoStateHash = serializeState(initial);
            updateUndoRedoControls();
        }

        function pushUndoStateFromCurrent() {
            if (isApplyingUndoRedo) return;
            const current = getCurrentEditorState();
            const hash = serializeState(current);
            if (hash === lastUndoStateHash) return;

            undoStack.push(current);
            if (undoStack.length > UNDO_LIMIT) undoStack.shift();
            redoStack = [];
            lastUndoStateHash = hash;
            updateUndoRedoControls();
        }

        function updateUndoRedoControls() {
            const undoButtons = document.querySelectorAll('[data-undo-control]');
            const redoButtons = document.querySelectorAll('[data-redo-control]');
            undoButtons.forEach(btn => {
                btn.disabled = undoStack.length <= 1;
            });
            redoButtons.forEach(btn => {
                btn.disabled = redoStack.length === 0;
            });
        }

        function applyStateToEditor(state) {
            if (!state) return;
            isApplyingUndoRedo = true;
            const preservedScrollTop = getEditorScrollTop();

            cvData = JSON.parse(JSON.stringify(state.cvData || {}));
            ensureCvDataShape();
            normalizeSectionOrder();

            const select = document.getElementById('template-select');
            const targetTemplate = state.templateFile || DEFAULT_TEMPLATE_FILE;
            if (select) select.value = targetTemplate;
            syncCurrentTemplateName();

            renderEditor();
            updateProgress();
            setEditorScrollTop(preservedScrollTop);

            const frame = document.getElementById('cv-frame');
            const renderFile = getTemplateRenderFile(targetTemplate);
            updateArticleshipEditor();
            if (frame && frame.getAttribute('src') !== renderFile) {
                const overlay = document.querySelector('.loading-overlay');
                if (overlay) overlay.classList.add('active');
                window.__educationColumnInfo = null; // the new template reports its own columns
                frame.src = renderFile;
                frame.onload = () => {
                    setTimeout(() => {
                        postToFrame({ skipHistory: true });
                        if (overlay) overlay.classList.remove('active');
                        isApplyingUndoRedo = false;
                        setEditorScrollTop(preservedScrollTop);
                    }, 250);
                };
            } else {
                postToFrame({ skipHistory: true });
                isApplyingUndoRedo = false;
                setEditorScrollTop(preservedScrollTop);
            }
        }

        function undoChange() {
            if (undoStack.length <= 1) return;

            const current = undoStack.pop();
            redoStack.push(current);

            const previous = undoStack[undoStack.length - 1];
            lastUndoStateHash = serializeState(previous);
            applyStateToEditor(previous);
            updateUndoRedoControls();
            showToast('Undid change');
        }

        function redoChange() {
            if (!redoStack.length) return;

            const next = redoStack.pop();
            undoStack.push(next);
            lastUndoStateHash = serializeState(next);
            applyStateToEditor(next);
            updateUndoRedoControls();
            showToast('Redid change');
        }

        function initUndoRedoShortcuts() {
            document.addEventListener('keydown', (event) => {
                const key = (event.key || '').toLowerCase();
                const isUndo = (event.ctrlKey || event.metaKey) && !event.shiftKey && key === 'z';
                const isRedo = (event.ctrlKey || event.metaKey) && (key === 'y' || (event.shiftKey && key === 'z'));
                if (!isUndo && !isRedo) return;

                const tag = (event.target?.tagName || '').toLowerCase();
                const isTextEditing = tag === 'input' || tag === 'textarea' || event.target?.isContentEditable;
                if (isTextEditing) return;

                event.preventDefault();
                if (isUndo) undoChange();
                if (isRedo) redoChange();
            });
        }

        // Tabs
        function switchTab(tab) {
            if (tab === 'reviewer') {
                if (typeof window.startReviewFromPreview === 'function') {
                    window.startReviewFromPreview();
                } else {
                    toggleReviewer(true);
                }
                return;
            }
            toggleReviewer(false);
            document.body.className = 'view-' + tab;
            document.querySelectorAll('.nav-tab').forEach(el => el.classList.remove('active'));
            // simple index check won't work with 3 items now, update manually
            if (tab === 'editor') document.querySelectorAll('.nav-tab')[0].classList.add('active');
            if (tab === 'preview') document.querySelectorAll('.nav-tab')[2].classList.add('active');

            if (tab === 'preview') postToFrame();
        }

        function toggleReviewer(show) {
            const overlay = document.getElementById('reviewer-overlay');
            if (show) overlay.classList.add('active');
            else overlay.classList.remove('active');
        }

        // Render Functions
        function renderEditor() {
            document.getElementById('inp-name').value = cvData.personal.name || '';
            document.getElementById('inp-tagline').value = cvData.personal.tagline || '';
            document.getElementById('inp-phone').value = cvData.personal.phone || '';
            document.getElementById('inp-email').value = cvData.personal.email || '';
            document.getElementById('inp-linkedin').value = cvData.personal.linkedin || '';
            document.getElementById('inp-location').value = cvData.personal.location || '';
            renderCvPhotoField();
            const h1El = document.getElementById('inp-highlight1');
            const h2El = document.getElementById('inp-highlight2');
            const h3El = document.getElementById('inp-highlight3');
            if (h1El) h1El.value = cvData.personal.highlight1 || '';
            if (h2El) h2El.value = cvData.personal.highlight2 || '';
            if (h3El) h3El.value = cvData.personal.highlight3 || '';
            setSummaryEditorValue(cvData.summary || '');
            setSkillsEditorValue(cvData.skills || '');

            updateCharCounter('inp-summary', 'summary-counter', 500, getSummaryPlainText().length);
            updateCharCounter('inp-skills', 'skills-counter', 300, getSkillsPlainText().length);

            ['summary', 'education', 'experience', 'projects', 'certifications', 'achievements', 'leadership', 'interests', 'skills'].forEach(id => {
                const el = document.getElementById(`inp-title-${id}`);
                if (el) el.value = (cvData.sectionTitles && cvData.sectionTitles[id]) || '';
            });
            syncStaticGroupTitleInputs();

            renderEduInputs();
            renderExpInputs();
            renderProjInputs();
            renderCertInputs();
            renderListInputs('achievements', 'ach-container', 'Achievement');
            renderListInputs('interests', 'int-container', 'Interest');
            renderListInputs('leadership', 'lead-container', 'Leadership Role');
            renderSkillChips();
            renderSocialLinks();
            renderCustomSectionEditors();
            renderSectionOrderEditor();
            renderEducationFormatControls();
            initSectionInlineRichEditors();
            updateTemplateSpecificPanels();
        }

        function renderEducationFormatControls() {
            const container = document.getElementById('education-format-panel');
            if (!container) return;

            const settings = getEducationTableSettings();
            const order = getEducationColumnOrder();
            // Arrows appear once the preview confirms it can reorder (an older cached preview
            // script never answers, and card-style templates answer "no").
            const info = window.__educationColumnInfo;
            const canReorder = info?.reorderable === true;
            const noteText = info?.layout === 'cards'
                ? 'This template shows education as cards, not columns. Pick a table template to change the column order.'
                : "This template's education columns can't be reordered. Pick another table template to change the order.";
            const note = info?.reorderable === false ? `
                <div class="table-format-note">${noteText}</div>` : '';
            container.innerHTML = note + order.map((key, index) => {
                const meta = EDUCATION_COLUMN_META[key];
                const config = settings[key];
                const width = Math.round(Number(config?.width) || 0);
                const disabledAttr = config?.visible === false ? 'disabled' : '';
                const upDisabled = index === 0 ? 'disabled' : '';
                const downDisabled = index === order.length - 1 ? 'disabled' : '';
                return `
                    <div class="table-format-row">
                        <div class="table-format-name">
                            ${canReorder ? `<div class="table-format-move" role="group" aria-label="Move ${meta.label} column">
                                <button type="button" class="table-format-move-btn" ${upDisabled} onclick="moveEducationColumn('${key}', -1)" aria-label="Move ${meta.label} left (up)" title="Move left">
                                    <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                                </button>
                                <button type="button" class="table-format-move-btn" ${downDisabled} onclick="moveEducationColumn('${key}', 1)" aria-label="Move ${meta.label} right (down)" title="Move right">
                                    <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                                </button>
                            </div>` : ''}
                            <label class="table-format-label" for="edu-col-visible-${key}">
                                <input type="checkbox" id="edu-col-visible-${key}" name="edu-col-visible-${key}" ${config?.visible === false ? '' : 'checked'} onchange="toggleEducationColumnVisibility('${key}', this.checked)">
                                <span>${meta.label}</span>
                            </label>
                        </div>
                        <div class="table-format-controls">
                            <label for="edu-col-width-range-${key}" style="position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap;">${meta.label} width</label>
                            <input class="table-format-range" id="edu-col-width-range-${key}" name="edu-col-width-range-${key}" type="range" min="${meta.min}" max="${meta.max}" value="${width}" ${disabledAttr}
                                oninput="updateEducationColumnWidth('${key}', this.value, true)" onchange="updateEducationColumnWidth('${key}', this.value)">
                            <input class="table-format-number" id="edu-col-width-number-${key}" name="edu-col-width-number-${key}" type="number" min="${meta.min}" max="${meta.max}" value="${width}" ${disabledAttr}
                                oninput="updateEducationColumnWidth('${key}', this.value, true)" onchange="updateEducationColumnWidth('${key}', this.value)">
                            <span class="table-format-unit">wt</span>
                        </div>
                    </div>
                `;
            }).join('');
        }

        function toggleEducationFormatPanel(event) {
            if (event) {
                event.preventDefault();
                event.stopPropagation();
            }
            const panel = document.getElementById('education-format-panel-wrap');
            if (!panel) return;
            const shouldOpen = !panel.classList.contains('open');
            panel.classList.toggle('open', shouldOpen);
            panel.setAttribute('aria-hidden', shouldOpen ? 'false' : 'true');
            if (shouldOpen) renderEducationFormatControls();
        }

        function toggleEducationColumnVisibility(columnKey, visible) {
            const settings = getEducationTableSettings();
            if (!settings[columnKey]) return;
            settings[columnKey].visible = !!visible;
            renderEducationFormatControls();
            postToFrame();
        }

        function updateEducationColumnWidth(columnKey, rawValue, skipRender = false) {
            const settings = getEducationTableSettings();
            const meta = EDUCATION_COLUMN_META[columnKey];
            if (!settings[columnKey] || !meta) return;
            const parsed = Number(rawValue);
            if (!Number.isFinite(parsed)) return;
            settings[columnKey].width = Math.max(meta.min, Math.min(meta.max, parsed));
            if (!skipRender) renderEducationFormatControls();
            postToFrame();
        }

        function moveEducationColumn(columnKey, direction) {
            const order = getEducationColumnOrder().slice();
            const from = order.indexOf(columnKey);
            const to = from + direction;
            if (from < 0 || to < 0 || to >= order.length) return;
            [order[from], order[to]] = [order[to], order[from]];
            cvData.tableSettings.education.order = order;
            renderEducationFormatControls();
            postToFrame();
            // Keep focus on the moved column's arrow so repeated presses keep moving it.
            const buttons = document.querySelectorAll(`#education-format-panel .table-format-move-btn[onclick*="'${columnKey}'"]`);
            const target = buttons[direction < 0 ? 0 : 1];
            if (target && !target.disabled) target.focus();
            else if (buttons[direction < 0 ? 1 : 0]) buttons[direction < 0 ? 1 : 0].focus();
        }

        function resetEducationTableSettings() {
            const defaults = getDefaultTableSettings();
            cvData.tableSettings.education = JSON.parse(JSON.stringify(defaults.education));
            renderEducationFormatControls();
            postToFrame();
        }

        function renderListInputs(key, containerId, placeholder) {
            const container = document.getElementById(containerId);
            if (!container) return;
            container.innerHTML = '';
            (cvData[key] || []).forEach((item, index) => {
                const div = document.createElement('div');
                div.className = 'list-item';
                div.innerHTML = `
                    <div class="item-actions">
                        <div class="action-btn" onclick="moveListItem('${key}', ${index}, -1)">▲</div>
                        <div class="action-btn" onclick="moveListItem('${key}', ${index}, 1)">▼</div>
                        <div class="action-btn delete" onclick="removeListItem('${key}', ${index})">×</div>
                    </div>
                    <div class="form-group" style="margin-bottom:0">
                        <textarea class="form-control" style="min-height:60px" data-rich-list-key="${key}" data-rich-list-index="${index}" oninput="updateListItem('${key}', ${index}, this.value)" placeholder="${placeholder}">${escapeHtml(item)}</textarea>
                    </div>
                `;
                container.appendChild(div);
            });
            initSectionInlineRichEditors();
        }

        function addListItem(key) {
            if (!cvData[key]) cvData[key] = [];
            cvData[key].push("");
            renderListInputs(key, (key === 'achievements' ? 'ach-container' : key === 'interests' ? 'int-container' : 'lead-container'), key);
            postToFrame();
        }

        function removeListItem(key, index) {
            cvData[key].splice(index, 1);
            renderListInputs(key, (key === 'achievements' ? 'ach-container' : key === 'interests' ? 'int-container' : 'lead-container'), key);
            postToFrame();
        }

        function updateListItem(key, index, value) {
            cvData[key][index] = value;
            postToFrame();
        }

        function moveListItem(key, index, direction) {
            const newIndex = index + direction;
            if (newIndex < 0 || newIndex >= cvData[key].length) return;
            const item = cvData[key].splice(index, 1)[0];
            cvData[key].splice(newIndex, 0, item);
            renderListInputs(key, (key === 'achievements' ? 'ach-container' : key === 'interests' ? 'int-container' : 'lead-container'), key);
            postToFrame();
        }

        function renderSkillChips() {
            const container = document.getElementById('skills-chips');
            container.innerHTML = CA_SKILLS.map(s =>
                `<span class="chip" onclick="addSkill('${s}')">+ ${s}</span>`
            ).join('');
        }

        function renderEduInputs() {
            const container = document.getElementById('edu-container');
            container.innerHTML = '';
            normalizeEducationMerges();
            cvData.education.forEach((edu, index) => {
                const div = document.createElement('div');
                div.className = 'list-item';
                const isMerged = !!edu.mergedWithPrevious;
                const canMerge = index > 0 && !isMerged;
                const mergeAction = isMerged ? `unmergeEdu(${index})` : `mergeEduWithPrevious(${index})`;
                const mergeTitle = isMerged
                    ? 'Unmerge — give this row its own institute cell again'
                    : (canMerge ? 'Merge this row\'s institute cell into the row above' : 'First entry cannot merge backward');
                const mergeStyle = !isMerged && !canMerge ? 'opacity:.35;pointer-events:none;' : '';
                const mergeLabel = isMerged ? 'Unmerge Institute' : 'Merge Institute';
                div.innerHTML = `
                    <div class="item-actions">
                        <div class="action-btn" onclick="moveEdu(${index}, -1)">▲</div>
                        <div class="action-btn" onclick="moveEdu(${index}, 1)">▼</div>
                        <div class="action-btn merge-toggle ${isMerged ? 'active' : ''}" onclick="${mergeAction}" title="${mergeTitle}" style="${mergeStyle}">${mergeLabel}</div>
                        <div class="action-btn delete" onclick="removeEdu(${index})">×</div>
                    </div>
                    ${isMerged ? `<div style="margin-bottom:8px; padding:8px 10px; border:1px solid #dbeafe; background:#eff6ff; border-radius:12px; color:#1d4ed8; font-size:12px;">This row's institute is merged with the row above in preview and PDF.</div>` : ''}
                    <div class="form-group">
                        <label for="edu-degree-${index}">Degree / Exam</label>
                        <div class="chip-container" style="margin-bottom:6px">
                            ${CA_DEGREES.map(d => `<span class="chip" style="font-size:10px; padding:2px 8px;" onclick="updateEdu(${index}, 'degree', '${d}')">${d}</span>`).join('')}
                        </div>
                        <input id="edu-degree-${index}" name="edu-degree-${index}" class="form-control" value="${escapeHtml(edu.degree)}" oninput="updateEdu(${index}, 'degree', this.value)" placeholder="e.g. CA Intermediate">
                    </div>
                    <div class="form-group">
                        <label for="edu-institute-${index}">Institute / Board <span style="font-size:10px; color:#6b7280; font-weight:400;">(Enter for new line)</span></label>
                        <textarea id="edu-institute-${index}" name="edu-institute-${index}" class="form-control" style="min-height:56px; resize:vertical;" oninput="updateEdu(${index}, 'institute', this.value)" placeholder="e.g. ICAI&#10;(Mumbai University)">${escapeHtml(htmlToMultilineText(edu.institute || ''))}</textarea>
                    </div>
                    <div style="display:flex; gap:10px;">
                        <div class="form-group" style="flex:1">
                            <label for="edu-year-${index}">Year</label>
                            <input id="edu-year-${index}" name="edu-year-${index}" class="form-control" value="${escapeHtml(edu.year)}" oninput="updateEdu(${index}, 'year', this.value)" placeholder="2023">
                        </div>
                        <div class="form-group" style="flex:1">
                            <label for="edu-marks-${index}">Marks / Grade</label>
                            <input id="edu-marks-${index}" name="edu-marks-${index}" class="form-control" value="${escapeHtml(edu.marks)}" oninput="updateEdu(${index}, 'marks', this.value)" placeholder="65%">
                        </div>
                    </div>
                    <div class="form-group" style="margin-bottom:0">
                        <label for="edu-remarks-${index}">Remarks</label>
                        <input id="edu-remarks-${index}" name="edu-remarks-${index}" class="form-control" value="${escapeHtml(edu.remarks)}" oninput="updateEdu(${index}, 'remarks', this.value)" placeholder="Optional (e.g. AIR 50)">
                    </div>
                `;
                container.appendChild(div);
            });
        }

        function renderExpInputs() {
            const container = document.getElementById('exp-container');
            container.innerHTML = '';
            normalizeExperienceMerges();
            cvData.experience.forEach((exp, index) => {
                const div = document.createElement('div');
                div.className = 'list-item';
                const isMergedChild = !!exp.mergedWithPrevious;
                const isTitleMergedChild = !!exp.titleMergedWithPrevious && !isMergedChild;
                const canMergeWithPrevious = index > 0 && !isMergedChild;
                const canTitleMergeWithPrevious = index > 0 && !isMergedChild;
                const mergeAction = isMergedChild
                    ? `unmergeExp(${index})`
                    : `mergeExpWithPrevious(${index})`;
                const mergeTitle = isMergedChild
                    ? 'Unmerge this stint'
                    : (canMergeWithPrevious ? 'Merge with previous stint' : 'First stint cannot merge backward');
                const mergeStyle = !isMergedChild && !canMergeWithPrevious ? 'opacity:.35;pointer-events:none;' : '';
                const mergeLabel = isMergedChild ? 'Unmerge' : 'Merge';
                const titleMergeAction = isTitleMergedChild
                    ? `unmergeExpTitle(${index})`
                    : `mergeExpTitleWithPrevious(${index})`;
                const titleMergeTitle = isTitleMergedChild
                    ? 'Remove subsection — show this title again'
                    : (canTitleMergeWithPrevious ? 'Mark as subsection under the role above (reuses its title)' : 'First entry cannot be a subsection');
                const titleMergeStyle = !isTitleMergedChild && !canTitleMergeWithPrevious ? 'opacity:.35;pointer-events:none;' : '';
                const titleMergeLabel = isTitleMergedChild ? 'Remove Sub' : 'Subsection';
                div.innerHTML = `
                    <div class="item-actions">
                        <div class="action-btn" onclick="moveExp(${index}, -1)">&#9650;</div>
                        <div class="action-btn" onclick="moveExp(${index}, 1)">&#9660;</div>
                        <div class="action-btn merge-toggle ${isMergedChild ? 'active' : ''}" onclick="${mergeAction}" title="${mergeTitle}" style="${mergeStyle}">${mergeLabel}</div>
                        <div class="action-btn merge-toggle ${isTitleMergedChild ? 'active' : ''}" onclick="${titleMergeAction}" title="${titleMergeTitle}" style="${titleMergeStyle}">${titleMergeLabel}</div>
                        <div class="action-btn delete" onclick="removeExp(${index})">&times;</div>
                    </div>
                    ${isMergedChild ? `<div style="margin-bottom:8px; padding:8px 10px; border:1px solid #dbeafe; background:#eff6ff; border-radius:12px; color:#1d4ed8; font-size:12px;">This stint is merged with the experience above in preview and PDF.</div>` : ''}
                    ${isTitleMergedChild ? `<div style="margin-bottom:8px; padding:8px 10px; border:1px solid #d1fae5; background:#ecfdf5; border-radius:12px; color:#047857; font-size:12px;">This subsection reuses the title above in preview and PDF, but keeps its own category and bullets.</div>` : ''}
                    <div class="form-group">
                        <label for="exp-role-${index}">Role</label>
                        <input id="exp-role-${index}" name="exp-role-${index}" class="form-control" value="${escapeHtml(exp.role)}" oninput="updateExp(${index}, 'role', this.value)" placeholder="e.g. Articled Assistant">
                    </div>
                    <div class="form-group">
                        <label for="exp-company-${index}">Firm / Company</label>
                        <input id="exp-company-${index}" name="exp-company-${index}" class="form-control" value="${escapeHtml(exp.company)}" oninput="updateExp(${index}, 'company', this.value)" placeholder="e.g. ABC & Associates">
                    </div>
                    <div class="form-group">
                        <label for="exp-link-${index}">Link <span style="font-weight:400;color:var(--text-muted);">(optional — shows a clickable [Link] next to the firm)</span></label>
                        <input id="exp-link-${index}" name="exp-link-${index}" class="form-control" value="${escapeHtml(exp.link)}" oninput="updateExp(${index}, 'link', this.value)" placeholder="e.g. company website or LinkedIn URL">
                    </div>
                    <div class="form-group">
                        <label for="exp-dates-${index}">Duration</label>
                        <input id="exp-dates-${index}" name="exp-dates-${index}" class="form-control" value="${escapeHtml(exp.dates)}" oninput="updateExp(${index}, 'dates', this.value)" placeholder="e.g. Jan 2023 - Present">
                    </div>
                    ${!isMergedChild && !isTitleMergedChild ? `
                    <div class="form-group">
                        <label for="exp-intro-${index}">Intro / Description (optional)</label>
                        <textarea id="exp-intro-${index}" name="exp-intro-${index}" class="form-control" style="min-height:60px" oninput="updateExp(${index}, 'intro', this.value)" placeholder="Short italic intro shown once under the header&#10;e.g. Top-tier CA firm (est. 1928) serving 3000+ clients">${escapeHtml(exp.intro)}</textarea>
                    </div>` : ''}
                    <div class="form-group" data-section="category">
                        <label for="exp-category-${index}">Department / Category (optional)</label>
                        <textarea id="exp-category-${index}" name="exp-category-${index}" class="form-control" style="min-height:78px" oninput="updateExp(${index}, 'category', this.value)" placeholder="Add one department/category per line&#10;e.g. Accounting&#10;Auditing & Assurance">${escapeHtml(htmlToMultilineText(exp.category || ''))}</textarea>
                    </div>
                    <div class="form-group" style="margin-bottom:0">
                        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
                            <label style="margin-bottom:0;" for="exp-bullets-${index}">Key Responsibilities (Bullets)</label>
                            <button type="button" class="btn-mini" onclick="aiRefineExperience(${index})" title="AI refine these bullets">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M12 3l2.09 4.26L19 8l-3.5 3.4L16.18 17 12 14.8 7.82 17 9 11.4 5 8l4.91-.74L12 3z"></path>
                                </svg>
                                AI refine
                            </button>
                        </div>
                        <div class="chip-container" style="margin-bottom:6px">
                            ${AUDIT_VERBS.map(v => `<span class="chip" style="font-size:10px; padding:2px 8px;" onclick="appendBullet(${index}, '${v} ')">${v}</span>`).join('')}
                        </div>
                        <textarea id="exp-bullets-${index}" class="form-control" data-rich-exp-index="${index}" oninput="updateExp(${index}, 'bullets', this.value)" placeholder="Add bullet points with formatting">${escapeHtml(bulletsToRichHTML(exp.bullets || []))}</textarea>
                    </div>
                    ${!isMergedChild ? `
                    <button type="button" class="btn-dashed" style="margin-top:10px; font-size:11px; color:#0369a1; border-color:#bae6fd;" onclick="addSubsectionAfter(${index})" title="Add a subsection under this role (reuses the same title)">
                        + Add Subsection
                    </button>` : ''}
                `;
                container.appendChild(div);
            });
            initSectionInlineRichEditors();
        }

        function renderProjInputs() {
            const container = document.getElementById('proj-container');
            if (!container) return;
            container.innerHTML = '';
            (cvData.projects || []).forEach((proj, index) => {
                const div = document.createElement('div');
                div.className = 'list-item';
                div.innerHTML = `
                    <div class="item-actions">
                        <div class="action-btn" onclick="moveProj(${index}, -1)">▲</div>
                        <div class="action-btn" onclick="moveProj(${index}, 1)">▼</div>
                        <div class="action-btn delete" onclick="removeProj(${index})">×</div>
                    </div>
                    <div class="form-group">
                        <label for="proj-title-${index}">Project Title</label>
                        <input id="proj-title-${index}" name="proj-title-${index}" class="form-control" value="${escapeHtml(proj.title)}" oninput="updateProj(${index}, 'title', this.value)" placeholder="e.g. Parag Milk Foods Ltd">
                    </div>
                    <div class="form-group">
                        <label for="proj-link-${index}">Link <span style="font-weight:400;color:var(--text-muted);">(optional — shows a clickable [Link] next to the title)</span></label>
                        <input id="proj-link-${index}" name="proj-link-${index}" class="form-control" value="${escapeHtml(proj.titleLink)}" oninput="updateProj(${index}, 'titleLink', this.value)" placeholder="e.g. https://drive.google.com/...">
                    </div>
                    <div class="form-group">
                        <label for="proj-description-${index}">Description</label>
                        <input id="proj-description-${index}" name="proj-description-${index}" class="form-control" value="${escapeHtml(proj.description)}" oninput="updateProj(${index}, 'description', this.value)" placeholder="e.g. Valued a leading dairy company">
                    </div>
                    <div class="form-group" style="margin-bottom:0">
                        <label for="proj-bullets-${index}">Key Points (Bullets)</label>
                        <textarea id="proj-bullets-${index}" class="form-control" data-rich-proj-index="${index}" oninput="updateProj(${index}, 'bullets', this.value)" placeholder="Add bullet points with formatting">${escapeHtml(bulletsToRichHTML(proj.bullets || []))}</textarea>
                    </div>
                `;
                container.appendChild(div);
            });
            initSectionInlineRichEditors();
        }

        function renderCertInputs() {
            const container = document.getElementById('cert-container');
            container.innerHTML = '';
            (cvData.certifications || []).forEach((cert, index) => {
                const div = document.createElement('div');
                div.className = 'list-item';
                div.innerHTML = `
                    <div class="item-actions">
                        <div class="action-btn delete" onclick="removeCert(${index})">×</div>
                    </div>
                    <div class="form-group">
                        <label for="cert-name-${index}">Certification Name/ Bullet Point</label>
                        <input id="cert-name-${index}" name="cert-name-${index}" class="form-control" value="${escapeHtml(cert.name)}" oninput="updateCert(${index}, 'name', this.value)" placeholder="e.g. Power BI Course/Cleared CFA Level 1 in first attempt ">
                    </div>
                    <div class="form-group" style="margin-bottom:0">
                        <label for="cert-issuer-${index}">Issuer / Date (optional)</label>
                        <input id="cert-issuer-${index}" name="cert-issuer-${index}" class="form-control" value="${escapeHtml(cert.issuer)}" oninput="updateCert(${index}, 'issuer', this.value)" placeholder="e.g. CFI/2024">
                    </div>
                `;
                container.appendChild(div);
            });
        }

        function formatPhoneInput(input) {
            if (!input) return;
            const val = input.value.trim();
            const digits = val.replace(/[^\d]/g, '');
            if (digits.length === 10 && !val.startsWith('+') && !val.startsWith('0')) {
                input.value = '+91 ' + val;
                if (cvData && cvData.personal) cvData.personal.phone = input.value;
                updateCV();
            }
        }

        // Data Updates
        function updateCV() {
            if (!cvData.personal) cvData.personal = { name: "", tagline: "", contact: "", phone: "", email: "", linkedin: "", location: "", socialLinks: [] };
            cvData.personal.name = document.getElementById('inp-name')?.value || '';
            cvData.personal.tagline = document.getElementById('inp-tagline')?.value || '';
            // Keep legacy free-text contact blank now that separate fields are the source of truth.
            cvData.personal.phone = document.getElementById('inp-phone')?.value || '';
            cvData.personal.email = document.getElementById('inp-email')?.value || '';
            cvData.personal.linkedin = document.getElementById('inp-linkedin')?.value || '';
            cvData.personal.location = document.getElementById('inp-location')?.value || '';
            cvData.personal.highlight1 = document.getElementById('inp-highlight1')?.value || '';
            cvData.personal.highlight2 = document.getElementById('inp-highlight2')?.value || '';
            cvData.personal.highlight3 = document.getElementById('inp-highlight3')?.value || '';
            cvData.personal.contact = '';
            if (summaryQuill) {
                syncSummaryFromEditor();
            } else {
                const rawSummary = document.getElementById('inp-summary').value;
                cvData.summary = sanitizeSummaryHTML(rawSummary);
                document.getElementById('inp-summary').value = cvData.summary;
            }
            if (skillsQuill) {
                syncSkillsFromEditor();
            } else {
                const rawSkills = document.getElementById('inp-skills').value;
                cvData.skills = sanitizeSummaryHTML(rawSkills);
                document.getElementById('inp-skills').value = cvData.skills;
            }

            updateCharCounter('inp-summary', 'summary-counter', 500, getSummaryPlainText().length);
            updateCharCounter('inp-skills', 'skills-counter', 300, getSkillsPlainText().length);

            postToFrame();
            updateProgress();
        }

        // ---------- Optional profile photo ----------
        // The photo is cropped to a passport shape (3:4) and saved inside the CV as a small JPEG, so it follows the
        // draft, saved versions and the account sync like every other field. Templates place it themselves.
        const CV_PHOTO_WIDTH = 270;
        const CV_PHOTO_HEIGHT = 360;
        const CV_PHOTO_MAX_FILE_BYTES = 15 * 1024 * 1024;
        const CV_PHOTO_PATTERN = /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+=*$/i;

        function getCvPhoto() {
            const photo = cvData && cvData.personal ? cvData.personal.photo : '';
            return typeof photo === 'string' && CV_PHOTO_PATTERN.test(photo) ? photo : '';
        }

        function setCvPhotoHint(text, isError) {
            const hint = document.getElementById('cv-photo-hint');
            if (!hint) return;
            hint.textContent = text;
            hint.classList.toggle('is-error', !!isError);
        }

        function renderCvPhotoField() {
            const photo = getCvPhoto();
            const thumb = document.getElementById('cv-photo-thumb');
            const upload = document.getElementById('cv-photo-upload');
            const remove = document.getElementById('cv-photo-remove');
            if (thumb) {
                thumb.style.backgroundImage = photo ? `url("${photo}")` : '';
                thumb.classList.toggle('has-photo', !!photo);
                thumb.setAttribute('aria-label', photo ? 'Change photo' : 'Upload a photo');
            }
            if (upload) upload.textContent = photo ? 'Change photo' : 'Upload photo';
            if (remove) remove.hidden = !photo;
            setCvPhotoHint(photo
                ? 'Shown on every template. Remove it any time.'
                : 'Skip it if you like. Every template makes room for it on its own.');
        }

        function openCvPhotoPicker() {
            const input = document.getElementById('inp-photo');
            if (input) input.click();
        }

        function loadCvPhotoImage(file) {
            return new Promise((resolve, reject) => {
                const url = URL.createObjectURL(file);
                const img = new Image();
                img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
                img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
                img.src = url;
            });
        }

        // Centre-crop to 3:4, keeping a little more of the top of a tall photo, where the face usually is.
        function cropCvPhoto(img) {
            const ratio = CV_PHOTO_WIDTH / CV_PHOTO_HEIGHT;
            const w = img.naturalWidth || img.width;
            const h = img.naturalHeight || img.height;
            let sw = w;
            let sh = h;
            if (w / h > ratio) sw = h * ratio; else sh = w / ratio;
            const sx = (w - sw) / 2;
            const sy = (h - sh) * 0.3;
            const canvas = document.createElement('canvas');
            canvas.width = CV_PHOTO_WIDTH;
            canvas.height = CV_PHOTO_HEIGHT;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
            // Keep it small: the photo travels with every saved version of the CV.
            let quality = 0.85;
            let photo = canvas.toDataURL('image/jpeg', quality);
            while (photo.length > 60000 && quality > 0.5) {
                quality -= 0.1;
                photo = canvas.toDataURL('image/jpeg', quality);
            }
            return photo;
        }

        async function handleCvPhotoFile(input) {
            const file = input && input.files && input.files[0];
            if (input) input.value = '';
            if (!file) return;
            if (file.type && !file.type.startsWith('image/')) {
                setCvPhotoHint('Please choose a photo (JPG or PNG).', true);
                return;
            }
            if (file.size > CV_PHOTO_MAX_FILE_BYTES) {
                setCvPhotoHint('That photo is too large. Please choose one under 15 MB.', true);
                return;
            }
            setCvPhotoHint('Adding your photo…');
            try {
                const img = await loadCvPhotoImage(file);
                const photo = cropCvPhoto(img);
                if (!CV_PHOTO_PATTERN.test(photo)) throw new Error('encode');
                if (!cvData.personal) cvData.personal = { name: "", tagline: "", contact: "", phone: "", email: "", linkedin: "", location: "", socialLinks: [] };
                cvData.personal.photo = photo;
                renderCvPhotoField();
                postToFrame();
            } catch (error) {
                renderCvPhotoField();
                setCvPhotoHint('This photo could not be opened. Please try a JPG or PNG.', true);
            }
        }

        function removeCvPhoto() {
            if (cvData && cvData.personal) delete cvData.personal.photo;
            renderCvPhotoField();
            postToFrame();
        }

        function updateEdu(index, field, value) {
            if (field === 'institute') {
                cvData.education[index][field] = normalizeCategoryHTML(value);
            } else if (field === 'mergedWithPrevious') {
                cvData.education[index].mergedWithPrevious = !!value && index > 0;
            } else {
                cvData.education[index][field] = value;
            }
            normalizeEducationMerges();
            postToFrame();
            if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') renderEduInputs();
        }

        function updateExp(index, field, value) {
            if (field === 'bullets') {
                cvData.experience[index].bullets = richHTMLToBulletArray(value);
            } else if (field === 'category') {
                cvData.experience[index].category = normalizeCategoryHTML(value);
            } else if (field === 'mergedWithPrevious') {
                cvData.experience[index].mergedWithPrevious = !!value && index > 0;
                if (cvData.experience[index].mergedWithPrevious) {
                    cvData.experience[index].titleMergedWithPrevious = false;
                }
            } else if (field === 'titleMergedWithPrevious') {
                cvData.experience[index].titleMergedWithPrevious = !!value && index > 0;
                if (cvData.experience[index].titleMergedWithPrevious) {
                    cvData.experience[index].mergedWithPrevious = false;
                }
            } else {
                cvData.experience[index][field] = value;
            }
            normalizeExperienceMerges();
            postToFrame();
        }

        function appendBullet(index, text) {
            if (!cvData.experience[index]) return;
            if (!Array.isArray(cvData.experience[index].bullets)) cvData.experience[index].bullets = [];
            cvData.experience[index].bullets.push(sanitizeSummaryHTML(text));
            renderExpInputs();
            postToFrame();
        }

        function updateCert(index, field, value) {
            cvData.certifications[index][field] = value;
            postToFrame();
        }

        function addSkill(skill) {
            const currentText = getSkillsPlainText();
            if (currentText.toLowerCase().includes(skill.toLowerCase())) return showToast("Already added");
            const nextText = currentText ? `${currentText}, ${skill}` : skill;
            setSkillsEditorValue(nextText);
            updateCV();
        }

        // List Management
        function addEducation() {
            cvData.education.push({ degree: "", institute: "", year: "", marks: "", mergedWithPrevious: false });
            normalizeEducationMerges();
            renderEduInputs();
            postToFrame();
        }
        function removeEdu(i) {
            if (confirm("Delete entry?")) { cvData.education.splice(i, 1); normalizeEducationMerges(); renderEduInputs(); postToFrame(); }
        }
        function moveEdu(i, dir) {
            if (i + dir < 0 || i + dir >= cvData.education.length) return;
            [cvData.education[i], cvData.education[i + dir]] = [cvData.education[i + dir], cvData.education[i]];
            normalizeEducationMerges();
            renderEduInputs(); postToFrame();
        }
        function mergeEduWithPrevious(i) {
            if (i <= 0 || !cvData.education[i]) return;
            cvData.education[i].mergedWithPrevious = true;
            normalizeEducationMerges();
            renderEduInputs();
            postToFrame();
        }
        function unmergeEdu(i) {
            if (i <= 0 || !cvData.education[i]) return;
            cvData.education[i].mergedWithPrevious = false;
            normalizeEducationMerges();
            renderEduInputs();
            postToFrame();
        }

        function addExperience() {
            cvData.experience.push({ role: "", company: "", dates: "", intro: "", category: "", bullets: [], mergedWithPrevious: false, titleMergedWithPrevious: false });
            normalizeExperienceMerges();
            renderExpInputs();
            postToFrame();
        }
        function removeExp(i) {
            if (confirm("Delete entry?")) { cvData.experience.splice(i, 1); normalizeExperienceMerges(); renderExpInputs(); postToFrame(); }
        }
        function moveExp(i, dir) {
            if (i + dir < 0 || i + dir >= cvData.experience.length) return;
            [cvData.experience[i], cvData.experience[i + dir]] = [cvData.experience[i + dir], cvData.experience[i]];
            normalizeExperienceMerges();
            renderExpInputs(); postToFrame();
        }
        function mergeExpWithPrevious(i) {
            if (i <= 0 || !cvData.experience[i]) return;
            cvData.experience[i].mergedWithPrevious = true;
            cvData.experience[i].titleMergedWithPrevious = false;
            normalizeExperienceMerges();
            renderExpInputs();
            postToFrame();
        }
        function unmergeExp(i) {
            if (i <= 0 || !cvData.experience[i]) return;
            cvData.experience[i].mergedWithPrevious = false;
            normalizeExperienceMerges();
            renderExpInputs();
            postToFrame();
        }
        function mergeExpTitleWithPrevious(i) {
            if (i <= 0 || !cvData.experience[i]) return;
            cvData.experience[i].titleMergedWithPrevious = true;
            cvData.experience[i].mergedWithPrevious = false;
            normalizeExperienceMerges();
            renderExpInputs();
            postToFrame();
        }
        function unmergeExpTitle(i) {
            if (i <= 0 || !cvData.experience[i]) return;
            cvData.experience[i].titleMergedWithPrevious = false;
            normalizeExperienceMerges();
            renderExpInputs();
            postToFrame();
        }
        function addSubsectionAfter(i) {
            const newEntry = { role: "", company: cvData.experience[i]?.company || "", dates: "", intro: "", category: "", bullets: [], mergedWithPrevious: false, titleMergedWithPrevious: true };
            cvData.experience.splice(i + 1, 0, newEntry);
            normalizeExperienceMerges();
            renderExpInputs();
            postToFrame();
        }

        // Social Links Management
        function renderSocialLinks() {
            const container = document.getElementById('social-links-container');
            if (!container) return;
            container.innerHTML = '';
            
            const links = cvData.personal.socialLinks || [];
            links.forEach((link, index) => {
                const div = document.createElement('div');
                div.className = 'list-item';
                div.style.display = 'flex';
                div.style.gap = '5px';
                div.style.alignItems = 'center';
                div.innerHTML = `
                    <div style="flex:1">
                        <input type="text" class="form-control" placeholder="URL (e.g. linkedin.com/in/user)" 
                            value="${escapeHtml(link.url)}" oninput="updateSocialLink(${index}, 'url', this.value)" style="margin-bottom:2px">
                        <input type="text" class="form-control" placeholder="Label (Optional, e.g. LinkedIn)" 
                            value="${escapeHtml(link.label)}" oninput="updateSocialLink(${index}, 'label', this.value)">
                    </div>
                    <div class="action-btn delete" onclick="removeSocialLink(${index})" style="height:auto; align-self:stretch; display:flex; align-items:center;">×</div>
                `;
                container.appendChild(div);
            });
        }

        function addSocialLink() {
            if (!cvData.personal.socialLinks) cvData.personal.socialLinks = [];
            cvData.personal.socialLinks.push({ url: "", label: "" });
            renderSocialLinks();
            postToFrame();
        }

        function removeSocialLink(index) {
            cvData.personal.socialLinks.splice(index, 1);
            renderSocialLinks();
            postToFrame();
        }

        function updateSocialLink(index, field, value) {
            if (!cvData.personal.socialLinks[index]) return;
            cvData.personal.socialLinks[index][field] = value;
            postToFrame();
        }

        function addProject() {
            if (!cvData.projects) cvData.projects = [];
            cvData.projects.push({ title: "", description: "", bullets: [] });
            renderProjInputs();
            postToFrame();
        }
        function removeProj(i) {
            if (confirm("Delete project?")) { cvData.projects.splice(i, 1); renderProjInputs(); postToFrame(); }
        }
        function moveProj(i, dir) {
            if (i + dir < 0 || i + dir >= cvData.projects.length) return;
            [cvData.projects[i], cvData.projects[i + dir]] = [cvData.projects[i + dir], cvData.projects[i]];
            renderProjInputs(); postToFrame();
        }
        function updateProj(index, field, value) {
            if (field === 'bullets') {
                cvData.projects[index].bullets = richHTMLToBulletArray(value);
            } else {
                cvData.projects[index][field] = value;
            }
            postToFrame();
        }
        function addCertification() {
            cvData.certifications.push({ name: "", issuer: "" });
            renderCertInputs();
            postToFrame();
        }
        function removeCert(i) {
            if (confirm("Delete?")) { cvData.certifications.splice(i, 1); renderCertInputs(); postToFrame(); }
        }

        function addCustomSection() {
            if (!cvData.customSections) cvData.customSections = [];
            cvData.customSections.push({
                id: 'custom_' + Date.now(),
                title: 'Custom Section',
                items: ['']
            });
            normalizeSectionOrder();
            renderCustomSectionEditors();
            renderSectionOrderEditor();
            postToFrame();
            saveLocal();
        }

        function removeCustomSection(id) {
            cvData.customSections = (cvData.customSections || []).filter(section => section.id !== id);
            normalizeSectionOrder();
            renderCustomSectionEditors();
            renderSectionOrderEditor();
            postToFrame();
            saveLocal();
        }

        function updateCustomSectionTitle(id, value) {
            const section = (cvData.customSections || []).find(item => item.id === id);
            if (!section) return;
            const prevTitle = section.title || '';
            section.title = value;
            // Keep the section-label text in sync while it still mirrors the title;
            // a label the user customized in the Label panel is left untouched.
            if (cvData.sectionLabels && cvData.sectionLabels[id] &&
                (cvData.sectionLabels[id].text || '') === prevTitle) {
                cvData.sectionLabels[id].text = value;
            }
            renderSectionOrderEditor();
            postToFrame();
            saveLocal();
        }

        function addCustomSectionItem(id) {
            const section = (cvData.customSections || []).find(item => item.id === id);
            if (!section) return;
            section.items.push('');
            renderCustomSectionEditors();
            postToFrame();
            saveLocal();
        }

        function removeCustomSectionItem(id, index) {
            const section = (cvData.customSections || []).find(item => item.id === id);
            if (!section) return;
            section.items.splice(index, 1);
            if (section.items.length === 0) section.items.push('');
            renderCustomSectionEditors();
            postToFrame();
            saveLocal();
        }

        function updateCustomSectionItem(id, index, value) {
            const section = (cvData.customSections || []).find(item => item.id === id);
            if (!section) return;
            section.items[index] = value;
            postToFrame();
            saveLocal();
        }

        // A custom section's id is used inside element ids and onclick handlers, so it may only hold letters, digits,
        // _ and - (an imported CV could carry any text there). Anything else gets a fresh id.
        function safeCustomSectionId(id) {
            const value = String(id || '');
            return /^[A-Za-z0-9_-]{1,64}$/.test(value) ? value : `custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        }

        // Repairs ids saved before the check above (the section order follows the new id).
        function repairCustomSectionIds() {
            (cvData.customSections || []).forEach(section => {
                if (!section || /^[A-Za-z0-9_-]{1,64}$/.test(String(section.id || ''))) return;
                const fresh = safeCustomSectionId('');
                if (Array.isArray(cvData.sectionOrder)) cvData.sectionOrder = cvData.sectionOrder.map(id => (id === section.id ? fresh : id));
                section.id = fresh;
            });
        }

        function renderCustomSectionEditors() {
            const area = document.getElementById('custom-sections-area');
            if (!area) return;
            repairCustomSectionIds();
            area.innerHTML = '';
            (cvData.customSections || []).forEach((section) => {
                const details = document.createElement('details');
                details.open = true;
                details.setAttribute('data-section', section.id || '');
                details.innerHTML = `
                    <summary>
                        <span>${escapeHtml(section.title || 'Custom Section')}</span>
                        <div class="summary-actions">
                            <button class="chip" type="button" onclick="toggleSectionLabelPanel('${section.id}', event)"
                                style="font-size:10px; padding:4px 8px;">Label</button>
                        </div>
                    </summary>
                    <div class="section-body">
                        <div id="section-label-panel-${section.id}" class="table-format-panel-wrap" aria-hidden="true"></div>
                        <div class="form-group">
                            <label for="custom-title-${section.id}">Section Title</label>
                            <input type="text" id="custom-title-${section.id}" name="custom-title-${section.id}" class="form-control" value="${escapeHtml(section.title)}"
                                oninput="updateCustomSectionTitle('${section.id}', this.value)"
                                placeholder="e.g. Languages, Volunteering">
                        </div>
                        <div>
                            ${(section.items || []).map((item, index) => `
                                <div class="list-item">
                                    <div class="item-actions">
                                        <div class="action-btn delete" onclick="removeCustomSectionItem('${section.id}', ${index})">×</div>
                                    </div>
                                    <div class="form-group" style="margin-bottom:0">
                                        <textarea id="custom-item-${section.id}-${index}" name="custom-item-${section.id}-${index}" class="form-control" style="min-height:60px" data-rich-custom-id="${section.id}" data-rich-custom-index="${index}"
                                            oninput="updateCustomSectionItem('${section.id}', ${index}, this.value)"
                                            placeholder="One bullet per line or short item">${escapeHtml(item)}</textarea>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                        <button class="btn-dashed" onclick="addCustomSectionItem('${section.id}')">
                            + Add Item
                        </button>
                        <button class="btn-dashed" style="color:#ef4444; border-color:#fecaca; margin-top:6px;"
                            onclick="removeCustomSection('${section.id}')">
                            Delete Section
                        </button>
                    </div>
                `;
                area.appendChild(details);
            });
            initSectionInlineRichEditors();
        }

        function normalizeSectionOrder() {
            const current = Array.isArray(cvData.sectionOrder) ? cvData.sectionOrder : [];
            const customIds = (cvData.customSections || []).map(section => section.id).filter(Boolean);
            const allowed = [...BASE_SECTION_ORDER, ...customIds];

            const normalized = [];
            current.forEach(id => {
                if (allowed.includes(id) && !normalized.includes(id)) normalized.push(id);
            });
            allowed.forEach(id => {
                if (!normalized.includes(id)) normalized.push(id);
            });

            cvData.sectionOrder = normalized;
        }

        function getSectionLabel(sectionId) {
            if (cvData.sectionTitles && cvData.sectionTitles[sectionId] && cvData.sectionTitles[sectionId].trim()) {
                return cvData.sectionTitles[sectionId].trim();
            }
            if (SECTION_LABELS[sectionId]) return SECTION_LABELS[sectionId];
            const customSection = (cvData.customSections || []).find(section => section.id === sectionId);
            if (customSection) return customSection.title || 'Custom Section';
            return sectionId;
        }

        // In a template with one fixed banner over several sections (Ledger Layout, Hybrid Grid, Structured Grid) those
        // sections have no heading of their own: their Section Title box edits the shared banner instead.
        function staticGroupTitleKey(sectionId) {
            const g = window.__staticTitleGroup;
            return (g && g.members.includes(sectionId)) ? g.id : sectionId;
        }

        function syncStaticGroupTitleInputs() {
            const g = window.__staticTitleGroup;
            ['summary', 'education', 'experience', 'projects', 'certifications', 'achievements', 'leadership', 'interests', 'skills'].forEach(id => {
                const input = document.getElementById(`inp-title-${id}`);
                if (!input) return;
                const label = document.querySelector(`label[for="inp-title-${id}"]`);
                if (input.dataset.defaultPlaceholder === undefined) input.dataset.defaultPlaceholder = input.getAttribute('placeholder') || '';
                if (label && label.dataset.defaultText === undefined) label.dataset.defaultText = label.textContent;
                if (g && g.members.includes(id)) {
                    const value = (cvData.sectionTitles && cvData.sectionTitles[g.id]) || '';
                    if (input !== document.activeElement && input.value !== value) input.value = value;
                    input.setAttribute('placeholder', `Default: ${g.defaultTitle}`);
                    if (label) label.textContent = 'Group Heading (optional) \u2013 shared by this template\u2019s grouped sections';
                } else {
                    input.setAttribute('placeholder', input.dataset.defaultPlaceholder);
                    if (label) label.textContent = label.dataset.defaultText;
                    const own = (cvData.sectionTitles && cvData.sectionTitles[id]) || '';
                    if (input !== document.activeElement && input.value !== own) input.value = own;
                }
            });
        }

        function updateSectionTitle(sectionId, value) {
            if (!cvData.sectionTitles || typeof cvData.sectionTitles !== 'object') cvData.sectionTitles = {};
            cvData.sectionTitles[staticGroupTitleKey(sectionId)] = String(value || '');
            syncStaticGroupTitleInputs();
            saveLocal();
            renderSectionOrderEditor();
            postToFrame();
        }

        function moveSectionOrder(index, direction) {
            normalizeSectionOrder();
            const nextIndex = index + direction;
            if (nextIndex < 0 || nextIndex >= cvData.sectionOrder.length) return;

            const [item] = cvData.sectionOrder.splice(index, 1);
            cvData.sectionOrder.splice(nextIndex, 0, item);
            renderSectionOrderEditor();
            postToFrame();
            saveLocal();
        }

        function moveSectionById(sectionId, direction) {
            normalizeSectionOrder();
            const index = cvData.sectionOrder.indexOf(sectionId);
            if (index < 0) return;
            const nextIndex = index + direction;
            if (nextIndex < 0 || nextIndex >= cvData.sectionOrder.length) return;

            const [item] = cvData.sectionOrder.splice(index, 1);
            cvData.sectionOrder.splice(nextIndex, 0, item);
            renderSectionOrderEditor();
            postToFrame();
            saveLocal();
        }

        function resetSectionOrder() {
            cvData.sectionOrder = [...BASE_SECTION_ORDER, ...(cvData.customSections || []).map(section => section.id).filter(Boolean)];
            normalizeSectionOrder();
            renderSectionOrderEditor();
            postToFrame();
            saveLocal();
        }

        function reorderSectionByDrop(draggedId, targetId, placeAfter) {
            normalizeSectionOrder();
            if (!draggedId || !targetId || draggedId === targetId) return;

            const draggedIndex = cvData.sectionOrder.indexOf(draggedId);
            const targetIndex = cvData.sectionOrder.indexOf(targetId);
            if (draggedIndex < 0 || targetIndex < 0) return;

            const [item] = cvData.sectionOrder.splice(draggedIndex, 1);
            let insertIndex = targetIndex;
            if (placeAfter) insertIndex = targetIndex + (draggedIndex > targetIndex ? 1 : 0);
            else insertIndex = targetIndex - (draggedIndex < targetIndex ? 1 : 0);
            cvData.sectionOrder.splice(Math.max(0, insertIndex), 0, item);

            renderSectionOrderEditor();
            postToFrame();
            saveLocal();
        }

        function toggleReorderDrawer(show) {
            const drawer = document.getElementById('reorder-drawer');
            const overlay = document.getElementById('reorder-overlay');
            if (!drawer || !overlay) return;

            if (show) {
                drawer.classList.add('open');
                overlay.classList.add('open');
                renderSectionOrderEditor();
            } else {
                drawer.classList.remove('open');
                overlay.classList.remove('open');
            }
        }

        function renderReorderDrawer() {
            const list = document.getElementById('reorder-drawer-list');
            if (!list) return;

            normalizeSectionOrder();
            normalizeSectionGroups();
            const groupingSupported = !!window.__sectionGroupingSupported;
            const groupableInOrder = cvData.sectionOrder.filter(isGroupableSectionId);
            list.innerHTML = '';
            cvData.sectionOrder.forEach((sectionId, index) => {
                const row = document.createElement('div');
                row.className = 'reorder-item';
                row.draggable = true;
                row.setAttribute('data-section-id', sectionId);
                const isGroupable = groupingSupported && isGroupableSectionId(sectionId);
                const isGrouped = isGroupable && !!cvData.sectionGroups[sectionId];
                const canGroup = isGroupable && groupableInOrder.indexOf(sectionId) > 0;
                const groupBtn = isGroupable
                    ? `<button class="reorder-group-btn${isGrouped ? ' active' : ''}" onclick="${isGrouped ? `ungroupSection('${sectionId}')` : `groupSectionWithPrevious('${sectionId}')`}" ${(!isGrouped && !canGroup) ? 'disabled' : ''} title="${isGrouped ? 'Ungroup — give this section its own heading' : (canGroup ? 'Group under the heading above' : 'No groupable section above')}">${isGrouped ? 'Ungroup' : 'Group'}</button>`
                    : '';
                row.innerHTML = `
                    <span class="reorder-item-handle">::</span>
                    <span class="reorder-item-label">${escapeHtml(getSectionLabel(sectionId))}${isGrouped ? '<span class="reorder-grouped-tag">grouped</span>' : ''}</span>
                    <span class="reorder-mini-actions">
                        <button class="reorder-mini-btn" onclick="moveSectionOrder(${index}, -1)" ${index > 0 ? '' : 'disabled'} title="Move Up">&#9650;</button>
                        <button class="reorder-mini-btn" onclick="moveSectionOrder(${index}, 1)" ${index < cvData.sectionOrder.length - 1 ? '' : 'disabled'} title="Move Down">&#9660;</button>
                        ${groupBtn}
                    </span>
                `;

                row.addEventListener('dragstart', (e) => {
                    e.dataTransfer.setData('text/plain', sectionId);
                });
                row.addEventListener('dragover', (e) => {
                    e.preventDefault();
                    row.classList.add('drag-over');
                });
                row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
                row.addEventListener('drop', (e) => {
                    e.preventDefault();
                    row.classList.remove('drag-over');
                    const draggedId = e.dataTransfer.getData('text/plain');
                    const rect = row.getBoundingClientRect();
                    const placeAfter = e.clientY > (rect.top + rect.height / 2);
                    reorderSectionByDrop(draggedId, sectionId, placeAfter);
                });

                list.appendChild(row);
            });
        }

        // Override legacy list-only renderer: support optional form list + preview drawer.
        // Move-up/down controls live inside <summary> itself (in the shared
        // .summary-actions row also used by each section's own chip buttons,
        // e.g. "Auto-fill CA Path"/"Label") — created fresh for sections that
        // don't already have one. They must be a <summary> descendant because
        // Chromium's closed-<details> rendering only keeps <summary> itself
        // painted; a sibling row goes invisible (and unreachable) whenever the
        // section is collapsed. See the .summary-actions comment in
        // cv-styles.css for the full explanation.
        function renderInlineSectionReorderControls() {
            normalizeSectionOrder();
            document.querySelectorAll('.editor-content details[data-section]').forEach((details) => {
                const sectionId = details.getAttribute('data-section');
                if (!sectionId || sectionId === 'section-order') return;

                const summary = details.querySelector(':scope > summary');
                if (!summary) return;

                let actions = summary.querySelector(':scope > .summary-actions');
                if (!actions) {
                    actions = document.createElement('div');
                    actions.className = 'summary-actions';
                    summary.appendChild(actions);
                }

                let controls = actions.querySelector('.section-reorder-controls');
                if (!controls) {
                    controls = document.createElement('span');
                    controls.className = 'section-reorder-controls';
                    actions.appendChild(controls);
                }

                const index = cvData.sectionOrder.indexOf(sectionId);
                const canMoveUp = index > 0;
                const canMoveDown = index >= 0 && index < cvData.sectionOrder.length - 1;

                controls.innerHTML = `
                    <button type="button" class="action-btn" onclick="event.stopPropagation(); moveSectionById('${sectionId}', -1)" ${canMoveUp ? '' : 'disabled'} title="Move Up">&#9650;</button>
                    <button type="button" class="action-btn" onclick="event.stopPropagation(); moveSectionById('${sectionId}', 1)" ${canMoveDown ? '' : 'disabled'} title="Move Down">&#9660;</button>
                `;
            });
        }

        function renderSectionOrderEditor() {
            const list = document.getElementById('section-order-list');
            normalizeSectionOrder();

            if (list) {
                list.innerHTML = '';
                cvData.sectionOrder.forEach((sectionId, index) => {
                    const row = document.createElement('div');
                    row.className = 'list-item';
                    row.innerHTML = `
                        <div class="item-actions">
                            <div class="action-btn" onclick="moveSectionOrder(${index}, -1)">&#9650;</div>
                            <div class="action-btn" onclick="moveSectionOrder(${index}, 1)">&#9660;</div>
                        </div>
                        <div class="form-group" style="margin-bottom:0">
                            <div class="form-label-heading" style="margin-bottom:0">${escapeHtml(getSectionLabel(sectionId))}</div>
                        </div>
                    `;
                    list.appendChild(row);
                });
            }

            renderInlineSectionReorderControls();
            renderReorderDrawer();
        }

        function prefillCAEducation(e) {
            e.stopPropagation();
            if (confirm("Replace current education with CA path?")) {
                cvData.education = [
                    { degree: "CA Final", institute: "ICAI", year: "", marks: "", remarks: "" },
                    { degree: "CA Intermediate", institute: "ICAI", year: "", marks: "", remarks: "Both Groups" },
                    { degree: "B.Com", institute: "", year: "", marks: "", remarks: "" },
                    { degree: "Class XII", institute: "CBSE", year: "", marks: "", remarks: "" }
                ];
                renderEduInputs(); updateCV();
            }
        }

        function buildArticleshipEntryFromProfile() {
            const raw = localStorage.getItem('userProfileData');
            if (!raw) return null;
            let p;
            try { p = JSON.parse(raw); } catch(e) { return null; }

            const firmName = (p.articleship_firm_name || '').trim();
            const firmType = (p.articleship_firm_type || '').trim();
            if (!firmName && (!firmType || firmType === 'None')) return null;

            const domain = (p.articleship_domain || '').trim();
            const startMonth = (p.articleship_start_month || '').trim();
            const startYear = String(p.articleship_start_year || '').trim();
            const endMonth = (p.articleship_end_month || '').trim();
            const endYear = String(p.articleship_end_year || '').trim();
            const responsibilities = (p.articleship_responsibilities || '').trim();

            const startPart = [startMonth, startYear].filter(Boolean).join(' ');
            const endPart = endYear ? [endMonth, endYear].filter(Boolean).join(' ') : 'Present';
            const dates = startPart ? `${startPart} – ${endPart}` : '';

            const company = [firmName, firmType && firmType !== 'None' ? firmType : ''].filter(Boolean).join(' | ');

            const bullets = responsibilities
                ? responsibilities.split('\n')
                    .map(line => line.replace(/^[\s\-•●*]+/, '').trim())
                    .filter(Boolean)
                    .map(line => normalizeImportedRichText(line, 'experience'))
                : [];

            return {
                role: 'Article Assistant',
                company,
                dates,
                intro: '',
                category: domain,
                bullets,
                mergedWithPrevious: false,
                titleMergedWithPrevious: false
            };
        }

        function importArticleshipFromProfile(e) {
            if (e) e.stopPropagation();
            const entry = buildArticleshipEntryFromProfile();
            if (!entry) {
                alert('No articleship data found in your profile. Please fill in the Articleship Experience section on your profile page first.');
                return;
            }
            if (cvData.experience.length > 0 && !confirm('This will replace your current experience entries with your profile articleship data. Continue?')) return;
            cvData.experience = [entry];
            normalizeExperienceMerges();
            renderExpInputs();
            postToFrame();
        }

        // Core Utilities
        /**
         * Converts plain text contact info into versatile HTML links
         * Handles emails, LinkedIn/GitHub/naked domains, and phone numbers with '+'
         */
        function autoLink(text) {
            if (!text) return '';
            // Escape HTML but allow our generated tags later
            let escaped = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

            // 1. URLs (including naked professional domains like linkedin.com/in/...)
            // Matches http, https, www, or specific professional domains
            const urlRegex = /\b((?:https?:\/\/|www\.)[^\s<>]+|(?:\w+\.)?(?:linkedin\.com|github\.com|twitter\.com|x\.com|behance\.net|dribbble\.com|medium\.com|portfolio\.me|bit\.ly)[^\s<>]*)\b/gi;
            escaped = escaped.replace(urlRegex, (m) => {
                let href = m;
                if (!/^https?:\/\//i.test(m)) {
                    href = 'https://' + (m.startsWith('www.') ? m : m);
                }
                
                // Clean display text: Remove protocol, www, and trailing slash
                let display = m.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
                if (display.endsWith('/')) display = display.slice(0, -1);
                
                return `<a href="${href}" target="_blank" rel="noopener noreferrer" style="text-decoration:none; color:#2563eb; border-bottom:1px solid rgba(37,99,235,0.45); padding-bottom:1px; font-weight:500;">${display}</a>`;
            });

            // 2. Emails
            const emailRegex = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
            escaped = escaped.replace(emailRegex, (m) => `<a href="mailto:${m}" style="text-decoration:none; color:#2563eb; border-bottom:1px solid rgba(37,99,235,0.45); padding-bottom:1px; font-weight:500;">${m}</a>`);

            // 3. Phone numbers (Handles + prefix, spaces, dashes, parentheses)
            // Simplified to look for international or standard domestic patterns
            const phoneRegex = /(?:\+|00)?(?:\d[ \-\(\)\.]{0,2}){8,}\d/g;
            escaped = escaped.replace(phoneRegex, (m) => {
                const clean = m.replace(/[^\d+]/g, '');
                if (clean.length < 8 || clean.length > 16) return m; // Likely not a phone number if too short/long
                return `<a href="tel:${clean}" style="text-decoration:none; color:#2563eb; border-bottom:1px solid rgba(37,99,235,0.45); padding-bottom:1px; font-weight:500;">${m}</a>`;
            });

            return escaped;
        }

        // Template Sidebar Logic
        const TEMPLATES = [
            { file: 'classic.html', name: 'Classic', accent: '#1e40af', style: 'sans' },
            { file: 'ledger-layout.html', name: 'Ledger Layout', accent: '#0d465f', style: 'ledger' },
            { file: 'structured-grid.html', name: 'Structured Grid', accent: '#2d5294', style: 'royal' },
            { file: 'pill-corporate.html', name: 'Pill Corporate', accent: '#2d5294', style: 'pillcorp' },
            { file: 'hybrid-grid.html', name: 'Hybrid Grid', accent: '#0d465f', style: 'steel' },
            { file: 'corporate-box.html', name: 'Corporate Box', accent: '#003071', style: 'corpbox' },
            { file: 'bordered-grid.html', name: 'Bordered Grid', accent: '#17365d', style: 'corpborder' },
            { file: 'split-ledger.html', name: 'Split Ledger', accent: '#17365d', style: 'serifsplit' },
            { file: 'academic-ledger.html', name: 'Academic Ledger', accent: '#16365d', style: 'academicledger' },
            { file: 'modern-elegant.html', name: 'Modern Elegant', accent: '#4f81bc', style: 'serif' },
            { file: 'grid-layout.html', name: 'Grid Layout', accent: '#059669', style: 'grid' },
            { file: 'professional.html', name: 'Professional', accent: '#374151', style: 'clean' },
            { file: 'corporate.html', name: 'Corporate', accent: '#0369a1', style: 'formal' },
            { file: 'minimalist.html', name: 'Minimalist', accent: '#6b7280', style: 'minimal' },
            { file: 'bold-modern.html', name: 'Bold Modern', accent: '#dc2626', style: 'bold' },
            { file: 'refined-classic.html', name: 'Refined Classic', accent: '#2F557F', style: 'refined' },
            { file: 'modern-bold.html', name: 'Modern Bold', accent: '#2c5d79', style: 'deepblue' },
            { file: 'executive.html', name: 'Executive', accent: '#404040', style: 'dark' },
            { file: 'merit-layout.html', name: 'Merit Layout', accent: '#0f2f63', style: 'merit' },
            { file: 'clean-ledger.html', name: 'Clean Ledger', accent: '#111111', style: 'mono' },
            { file: 'modern-split.html', name: 'Modern Split', accent: '#28535e', style: 'split' },
            { file: 'horizon-split.html', name: 'Horizon Split', accent: '#1f385c', style: 'splitblue' },
            { file: 'professional-banner.html', name: 'Professional Banner', accent: '#155f82', style: 'bluebanner' },
            { file: 'executive-professional.html', name: 'Executive Professional', accent: '#1F4E79', style: 'navypro' },
            { file: 'corporate-grid.html', name: 'Corporate Grid', accent: '#073761', style: 'tealgrid' },
            { file: 'banner-resume.html', name: 'Banner Resume', accent: '#1F487C', style: 'navybanner' },
            { file: 'elegant-grid.html', name: 'Elegant Grid', accent: '#074F6A', style: 'tealserif' },
            { file: 'structured-ledger.html', name: 'Structured Ledger', accent: '#1F487C', style: 'template27' },
            { file: 'classic-ledger.html', name: 'Classic Ledger', accent: '#001F5F', style: 'template28' },
            { file: 'formal-ledger.html', name: 'Formal Ledger', accent: '#1F3760', style: 'template29' },
            { file: 'smart-ledger.html', name: 'Smart Ledger', accent: '#000D53', style: 'template30' },
            { file: 'modern-ledger.html', name: 'Modern Ledger', accent: '#2E5395', style: 'template31' },
            { file: 'standard-ledger.html', name: 'Standard Ledger', accent: '#0E4660', style: 'template32' },
            { file: 'classic-grid.html', name: 'Classic Grid', accent: '#2E5395', style: 'template33' },
            { file: 'profile-sidebar.html', name: 'Profile Sidebar', accent: '#464978', style: 'template34' },
            { file: 'compact-banner.html', name: 'Compact Banner', accent: '#292D2D', style: 'template35' },
            { file: 'dual-columns.html', name: 'Dual Columns', accent: '#292C2C', style: 'template36' },
            { file: 'inset-frame.html', name: 'Inset Frame', accent: '#45497D', style: 'template37' },
            { file: 'clean-rule.html', name: 'Clean Rule', accent: '#0D56C4', style: 'template38' },
            { file: 'continuous-outline.html', name: 'Continuous Outline', accent: '#1F477B', style: 'template39' },
            { file: 'formal-docket.html', name: 'Formal Docket', accent: '#001F5E', style: 'template40' },
            { file: 'open-panel.html', name: 'Open Panel', accent: '#8C8C8C', style: 'template41' },
            { file: 'executive-docket.html', name: 'Executive Docket', accent: '#1B365D', style: 'execdocket' },
            { file: 'tabular-ledger.html', name: 'Tabular Ledger', accent: '#1F4E79', style: 'tabledger' },
            { file: 'grid-docket.html', name: 'Grid Docket', accent: '#002060', style: 'griddocket' },
            { file: 'split-banner.html', name: 'Split Banner', accent: '#002060', style: 'splitbanner' },
            { file: 'wave-grid.html', name: 'Wave Grid', accent: '#002060', style: 'wavegrid' },
            { file: 'side-panel.html', name: 'Side Panel', accent: '#002060', style: 'sidepanel' },
            { file: 'classic-docket.html', name: 'Classic Docket', accent: '#002060', style: 'classicdocket' },
            { file: 'composite-ledger.html', name: 'Composite Ledger', accent: '#002060', style: 'compositeledger' },
            { file: 'dotted-split.html', name: 'Dotted Split', accent: '#002060', style: 'dottedsplit' },
            { file: 'pill-header-split.html', name: 'Pill Header Split', accent: '#0B2046', style: 'pillheader' },
            { file: 'banner-executive-split.html', name: 'Banner Executive Split', accent: '#05436E', style: 'bannerexecutive' },
            { file: 'sidebar-panel-split.html', name: 'Sidebar Panel Split', accent: '#004B87', style: 'sidebarpanel' },
            { file: 'timeline-flow-split.html', name: 'Timeline Flow Split', accent: '#313A4A', style: 'timelineflow' },
            { file: 'executive-header-split.html', name: 'Executive Header Split', accent: '#05436E', style: 'executiveheadersplit' },
            { file: 'bordered-box-ledger.html', name: 'Bordered Box Ledger', accent: '#102B4E', style: 'borderedboxledger' },
            { file: 'matrix-grid-ledger.html', name: 'Matrix Grid Ledger', accent: '#185FA5', style: 'matrixgridledger' },
            { file: 'clean-line-executive.html', name: 'Clean Line Executive', accent: '#0B3052', style: 'cleanlineexecutive' },
            { file: 'minimalist-executive.html', name: 'Minimalist Executive', accent: '#0E2C55', style: 'minimalistexecutive' },
            { file: 'accent-split-summary.html', name: 'Accent Split Summary', accent: '#1A365D', style: 'accentsplitsummary' },
        ];
        const TEMPLATE_COLOR_PRESETS = ['#2b2b2b', '#0f6cbd', '#155e95', '#1f8f63', '#c0392b', '#7b4db3'];

        // ── Template paywall ──────────────────────────────────────────────
        // Bold Modern, Inset Frame and Clean Rule are free for everyone; the rest are premium. The list lives in
        // scripts/program-access.js, the one the export Worker's list must equal (tests/cv-export-worker.test.cjs).
        // An enrollment in an eligible MSC program (not any row in `enrollment`) unlocks all.
        const FREE_TEMPLATES = window.MSCProgramAccess?.FREE_TEMPLATES || ['bold-modern.html', 'inset-frame.html', 'clean-rule.html'];
        const FREE_FALLBACK_TEMPLATE = FREE_TEMPLATES[0];

        // Courses shown in the "unlock" popup. Add the 3rd entry here later.
        const PREMIUM_COURSES = [
            {
                title: 'MSC Industrial Training Program',
                desc: 'Master industrial training requirements for CA candidates with real-world case studies.',
                url: 'https://www.mystudentclub.com/ca-industrial-training-program/'
            },
            {
                title: 'MSC CA Freshers Program',
                desc: 'A comprehensive program for CA freshers to kickstart their career.',
                url: 'https://www.mystudentclub.com/ca-industrial-training-program/'
            }
        ];

        // Entitlement state, resolved asynchronously once Supabase is ready.
        let templateAccess = { checked: false, loggedIn: false, hasAccess: false };
        let landingLoginPromptShown = false;

        function isFreeTemplate(file) {
            return FREE_TEMPLATES.includes(getTemplateRenderFile(file));
        }
        function hasTemplateAccess() {
            return !!templateAccess.hasAccess;
        }
        function isTemplateLocked(file) {
            return !isFreeTemplate(file) && !hasTemplateAccess();
        }

        // Checks login + enrollment via the shared Supabase client, then
        // re-renders the picker and enforces access on the current template.
        async function refreshTemplateAccess() {
            const sb = window.mscSupabase;
            if (!sb) return; // Not ready yet; the ready-event handler will retry.
            try {
                const { data: { session } } = await sb.auth.getSession();
                if (!session || !session.user) {
                    templateAccess = { checked: true, loggedIn: false, hasAccess: false };
                } else {
                    // Session is local/fast — mark logged-in right away so the
                    // feature gates don't misfire during the enrollment lookup.
                    templateAccess = { checked: true, loggedIn: true, hasAccess: false };
                    const { data: rows, error } = await sb
                        .from('enrollment')
                        .select('course')
                        .eq('uuid', session.user.id);
                    if (error) throw error;
                    // The export Worker only honours these programs, so the lock icons must agree with it.
                    const eligible = window.MSCProgramAccess?.isEligibleCourse;
                    templateAccess.hasAccess = (rows || []).some(row => eligible ? eligible(row.course) : Boolean(row.course));
                }
            } catch (e) {
                console.error('Template access check failed:', e);
                // Fail closed: treat as logged-in-no-access so premium stays locked
                // but the builder remains usable with the free templates.
                templateAccess = { checked: true, loggedIn: !!(templateAccess.loggedIn), hasAccess: false };
            }
            enforceTemplateAccess();
            const grid = document.getElementById('template-grid');
            if (grid && grid.children.length) renderTemplateCards();

            // On landing, invite logged-out users to sign in (dismissible).
            if (!templateAccess.loggedIn && !landingLoginPromptShown && !IS_ARTICLESHIP_MODE) {
                landingLoginPromptShown = true;
                openTemplateLoginModal({
                    title: 'Welcome to the MSC CV Builder',
                    text: 'Log in to your MSC account to use AI tools, import, and export your CV. You can keep editing with the free templates in the meantime.'
                });
            }
        }

        // If the active template is premium and the user isn't entitled,
        // silently switch to the free default before it can be used.
        function enforceTemplateAccess() {
            if (!templateAccess.checked || templateAccess.hasAccess) return;
            const select = document.getElementById('template-select');
            if (!select || !isTemplateLocked(select.value)) return;
            const fallback = TEMPLATES.find(t => t.file === FREE_FALLBACK_TEMPLATE);
            select.value = FREE_FALLBACK_TEMPLATE;
            const nameSpan = document.getElementById('current-template-name');
            if (nameSpan && fallback) nameSpan.textContent = fallback.name;
            changeTemplate();
        }

        const TPL_LOGIN_DEFAULTS = {
            title: 'Log in for premium templates',
            text: "This template is part of MSC's premium collection. Sign in to your MSC account to continue."
        };
        // opts.returnHere: the Log in button comes back to this page (keeping its ?import_from_reviewer link).
        // opts.relogin: a CV Worker refused the token this browser still holds. login.html sends anyone with a local
        // session straight on, so the Log in button first signs out on this device only, then opens the login page.
        function openTemplateLoginModal(opts = {}) {
            const titleEl = document.getElementById('tpl-login-title');
            const textEl = document.getElementById('tpl-login-text');
            if (titleEl) titleEl.textContent = opts.title || TPL_LOGIN_DEFAULTS.title;
            if (textEl) textEl.textContent = opts.text || TPL_LOGIN_DEFAULTS.text;
            const link = document.querySelector('#template-login-overlay a[href^="/login.html"]');
            if (link) {
                const here = window.location.pathname + window.location.search;
                link.href = (opts.returnHere || opts.relogin) ? '/login.html?redirect=' + encodeURIComponent(here) : '/login.html';
                link.onclick = opts.relogin ? async (event) => {
                    event.preventDefault();
                    const target = link.href;
                    try { await window.mscSupabase?.auth?.signOut({ scope: 'local' }); } catch (_) { /* open the login anyway */ }
                    window.location.href = target;
                } : null;
            }
            const overlay = document.getElementById('template-login-overlay');
            if (overlay) overlay.classList.add('active');
        }
        function closeTemplateLoginModal() {
            const overlay = document.getElementById('template-login-overlay');
            if (overlay) overlay.classList.remove('active');
        }

        // Gate for login-only features (AI tools, import, export). Returns true
        // when the user may proceed; otherwise shows the login prompt and false.
        function requireLogin(feature) {
            if (templateAccess.loggedIn) return true;
            openTemplateLoginModal({
                title: 'Log in to continue',
                text: `Log in to your MSC account to use ${feature}.`
            });
            return false;
        }

        // Import is login-gated: check before opening the file picker.
        function triggerImport() {
            if (!requireLogin('CV import')) return;
            const input = document.getElementById('file-upload');
            if (input) input.click();
        }
        function openTemplateBuyModal() {
            const list = document.getElementById('tpl-buy-course-list');
            if (list) {
                list.innerHTML = PREMIUM_COURSES.map(c => `
                    <a class="tpl-course-card" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">
                        <span class="tpl-course-icon" aria-hidden="true">
                            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M22 10 12 5 2 10l10 5 10-5z"></path>
                                <path d="M6 12v5c0 1 2.7 3 6 3s6-2 6-3v-5"></path>
                            </svg>
                        </span>
                        <div class="tpl-course-info">
                            <div class="tpl-course-title">${escapeHtml(c.title)}</div>
                            <div class="tpl-course-desc">${escapeHtml(c.desc)}</div>
                        </div>
                        <span class="tpl-course-cta">View<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path></svg></span>
                    </a>
                `).join('');
            }
            const overlay = document.getElementById('template-buy-overlay');
            if (overlay) overlay.classList.add('active');
        }
        function closeTemplateBuyModal() {
            const overlay = document.getElementById('template-buy-overlay');
            if (overlay) overlay.classList.remove('active');
        }

        // Resolve entitlement as soon as the Supabase client is available.
        if (window.mscSupabase) {
            refreshTemplateAccess();
        } else {
            window.addEventListener('msc-supabase-ready', refreshTemplateAccess, { once: true });
        }

        function normalizeHexColor(value) {
            const raw = String(value || '').trim();
            if (!raw) return '';
            const withHash = raw.startsWith('#') ? raw : `#${raw}`;
            const shortMatch = /^#([0-9a-fA-F]{3})$/.exec(withHash);
            if (shortMatch) {
                return `#${shortMatch[1].split('').map(ch => ch + ch).join('')}`.toUpperCase();
            }
            const fullMatch = /^#([0-9a-fA-F]{6})$/.exec(withHash);
            return fullMatch ? `#${fullMatch[1].toUpperCase()}` : '';
        }

        function getThemeAccent() {
            return normalizeHexColor(cvData.themeAccent || '');
        }

        function renderThemeControls() {
            const swatchHost = document.getElementById('template-theme-swatches');
            const picker = document.getElementById('theme-accent-picker');
            const text = document.getElementById('theme-accent-value');
            const chip = document.getElementById('theme-accent-chip');
            const swatchBtn = document.getElementById('current-color-swatch');
            const colorName = document.getElementById('current-color-name');

            const active = getThemeAccent();
            if (swatchHost) {
                swatchHost.innerHTML = TEMPLATE_COLOR_PRESETS.map(color => `
                    <button type="button" class="template-theme-swatch ${active === color.toUpperCase() ? 'active' : ''}" style="background:${color}" title="${color}" onclick="updateThemeAccent('${color}')"></button>
                `).join('');
            }

            const fallbackColor = active || '#2F557F';
            if (picker) picker.value = fallbackColor;
            if (text) text.value = active;
            if (chip) {
                chip.style.color = active || '#64748b';
                chip.style.borderColor = active ? `${active}33` : '#dbe3ef';
                chip.style.background = active ? `${active}14` : '#ffffff';
            }
            if (swatchBtn) {
                swatchBtn.style.background = active || '#2F557F';
                swatchBtn.style.display = active ? 'inline-block' : 'none';
            }
            if (colorName) {
                colorName.textContent = active || 'Default';
            }
        }

        function updateThemeAccent(value) {
            const normalized = normalizeHexColor(value);
            if (!normalized) return;
            cvData.themeAccent = normalized;
            saveLocal();
            renderThemeControls();
            postToFrame();
            renderTemplateCards();
        }

        function updateThemeAccentFromText(value) {
            const normalized = normalizeHexColor(value);
            const text = document.getElementById('theme-accent-value');
            if (text) text.value = value;
            if (!normalized) return;
            updateThemeAccent(normalized);
        }

        function resetThemeAccent() {
            cvData.themeAccent = '';
            saveLocal();
            renderThemeControls();
            postToFrame();
            renderTemplateCards();
        }

        let activeFontCategory = 'all';

        const TEMPLATE_FONTS = [
            { key: '', name: 'Default', category: 'all', family: '', type: 'Template Native', preview: 'Aa Bb Gg 123' },
            // Modern Sans-Serif
            { key: 'Calibri', name: 'Calibri', category: 'sans', family: "Calibri, 'Segoe UI', Arial, sans-serif", type: 'Modern Corporate', preview: 'Aa Bb Gg 123' },
            { key: 'Inter', name: 'Inter', category: 'sans', family: "'Inter', sans-serif", type: 'Contemporary UI', preview: 'Aa Bb Gg 123' },
            { key: 'Roboto', name: 'Roboto', category: 'sans', family: "'Roboto', sans-serif", type: 'Clean Geometric', preview: 'Aa Bb Gg 123' },
            { key: 'Open Sans', name: 'Open Sans', category: 'sans', family: "'Open Sans', sans-serif", type: 'Balanced Neutral', preview: 'Aa Bb Gg 123' },
            { key: 'Lato', name: 'Lato', category: 'sans', family: "'Lato', sans-serif", type: 'Warm Professional', preview: 'Aa Bb Gg 123' },
            { key: 'Montserrat', name: 'Montserrat', category: 'sans', family: "'Montserrat', sans-serif", type: 'Modern Architectural', preview: 'Aa Bb Gg 123' },
            { key: 'Poppins', name: 'Poppins', category: 'sans', family: "'Poppins', sans-serif", type: 'Geometric Clean', preview: 'Aa Bb Gg 123' },
            { key: 'Outfit', name: 'Outfit', category: 'sans', family: "'Outfit', sans-serif", type: 'Premium Tech', preview: 'Aa Bb Gg 123' },
            { key: 'Nunito', name: 'Nunito', category: 'sans', family: "'Nunito', sans-serif", type: 'Soft & Friendly', preview: 'Aa Bb Gg 123' },
            { key: 'Raleway', name: 'Raleway', category: 'sans', family: "'Raleway', sans-serif", type: 'Elegant Modern', preview: 'Aa Bb Gg 123' },
            { key: 'Arial', name: 'Arial', category: 'sans', family: "Arial, Helvetica, sans-serif", type: 'Crisp Neutral', preview: 'Aa Bb Gg 123' },
            { key: 'Trebuchet MS', name: 'Trebuchet MS', category: 'sans', family: "'Trebuchet MS', 'Lucida Sans', sans-serif", type: 'Dynamic Sans', preview: 'Aa Bb Gg 123' },
            { key: 'Century Gothic', name: 'Century Gothic', category: 'sans', family: "'Century Gothic', Arial, sans-serif", type: 'Geometric Standard', preview: 'Aa Bb Gg 123' },
            // Classic & Editorial Serif
            { key: 'Cambria', name: 'Cambria', category: 'serif', family: "Cambria, Georgia, 'Times New Roman', serif", type: 'Executive Serif', preview: 'Aa Bb Gg 123' },
            { key: 'Times New Roman', name: 'Times New Roman', category: 'serif', family: "'Times New Roman', Times, serif", type: 'Classic Formal', preview: 'Aa Bb Gg 123' },
            { key: 'Georgia', name: 'Georgia', category: 'serif', family: "Georgia, 'Times New Roman', serif", type: 'Editorial Serif', preview: 'Aa Bb Gg 123' },
            { key: 'Garamond', name: 'Garamond', category: 'serif', family: "Garamond, 'EB Garamond', Georgia, serif", type: 'Literary Serif', preview: 'Aa Bb Gg 123' },
            { key: 'Merriweather', name: 'Merriweather', category: 'serif', family: "'Merriweather', serif", type: 'High Legibility', preview: 'Aa Bb Gg 123' },
            { key: 'Playfair Display', name: 'Playfair Display', category: 'serif', family: "'Playfair Display', Georgia, serif", type: 'High-Contrast Editorial', preview: 'Aa Bb Gg 123' },
            { key: 'Lora', name: 'Lora', category: 'serif', family: "'Lora', Georgia, serif", type: 'Contemporary Serif', preview: 'Aa Bb Gg 123' },
            { key: 'Libre Baskerville', name: 'Libre Baskerville', category: 'serif', family: "'Libre Baskerville', Georgia, serif", type: 'Traditional British', preview: 'Aa Bb Gg 123' },
            { key: 'PT Serif', name: 'PT Serif', category: 'serif', family: "'PT Serif', Georgia, serif", type: 'Academic Formal', preview: 'Aa Bb Gg 123' },
            { key: 'Palatino', name: 'Palatino', category: 'serif', family: "'Palatino Linotype', 'Book Antiqua', Palatino, serif", type: 'Refined Book Serif', preview: 'Aa Bb Gg 123' },
            { key: 'Cinzel', name: 'Cinzel', category: 'serif', family: "'Cinzel', Georgia, serif", type: 'Classic Roman', preview: 'Aa Bb Gg 123' }
        ];

        function getThemeFont() {
            return String(cvData.themeFont || '').trim();
        }

        function filterFontCategory(cat) {
            activeFontCategory = cat || 'all';
            document.querySelectorAll('.template-font-tab').forEach(tab => {
                tab.classList.toggle('active', tab.getAttribute('data-cat') === activeFontCategory);
            });
            renderFontControls();
        }

        function renderFontControls() {
            const fontGrid = document.getElementById('template-font-grid');
            const current = getThemeFont();
            if (fontGrid) {
                const list = TEMPLATE_FONTS.filter(f => {
                    if (activeFontCategory === 'all') return true;
                    if (!f.key) return true; // Always show Default
                    return f.category === activeFontCategory;
                });

                fontGrid.innerHTML = list.map(f => {
                    const isActive = (f.key.toLowerCase() === current.toLowerCase()) || (!f.key && !current);
                    return `
                        <div class="template-font-card ${isActive ? 'active' : ''}" onclick="updateThemeFont('${f.key}')" style="${f.family ? `font-family:${f.family};` : ''}">
                            <div class="template-font-name" style="${f.family ? `font-family:${f.family};` : ''}">${f.name}</div>
                            <div class="template-font-preview">${f.type} &bull; ${f.preview}</div>
                        </div>
                    `;
                }).join('');
            }

            const fontLabel = document.getElementById('current-font-name');
            if (fontLabel) {
                const match = TEMPLATE_FONTS.find(f => f.key.toLowerCase() === current.toLowerCase());
                fontLabel.textContent = match ? match.name : (current || 'Default');
            }
        }

        function updateThemeFont(key) {
            cvData.themeFont = String(key || '').trim();
            saveLocal();
            renderFontControls();
            postToFrame();
        }

        function resetThemeFont() {
            cvData.themeFont = '';
            saveLocal();
            renderFontControls();
            postToFrame();
        }

        function toggleColorDropdown(event) {
            if (event) event.stopPropagation();
            const fontMenu = document.getElementById('font-dropdown-menu');
            if (fontMenu) fontMenu.classList.remove('open');
            const colorMenu = document.getElementById('color-dropdown-menu');
            if (colorMenu) {
                const isOpen = colorMenu.classList.toggle('open');
                if (isOpen) renderThemeControls();
            }
        }

        function toggleFontDropdown(event) {
            if (event) event.stopPropagation();
            const colorMenu = document.getElementById('color-dropdown-menu');
            if (colorMenu) colorMenu.classList.remove('open');
            const fontMenu = document.getElementById('font-dropdown-menu');
            if (fontMenu) {
                const isOpen = fontMenu.classList.toggle('open');
                if (isOpen) renderFontControls();
            }
        }

        document.addEventListener('click', (e) => {
            if (!e.target.closest('.floater-dropdown-wrap')) {
                const colorMenu = document.getElementById('color-dropdown-menu');
                const fontMenu = document.getElementById('font-dropdown-menu');
                if (colorMenu) colorMenu.classList.remove('open');
                if (fontMenu) fontMenu.classList.remove('open');
            }
        });

        function toggleTemplateSidebar(show) {
            const sidebar = document.getElementById('template-sidebar');
            const overlay = document.getElementById('template-sidebar-overlay');
            if (show) {
                sidebar.classList.add('open');
                overlay.classList.add('open');
                renderTemplateCards();
            } else {
                sidebar.classList.remove('open');
                overlay.classList.remove('open');
            }
        }

        function renderTemplateCards() {
            const grid = document.getElementById('template-grid');
            const currentTemplate = document.getElementById('template-select').value;
            if (IS_ARTICLESHIP_MODE && window.MSCArticleshipStage?.renderTemplateCards?.(grid, currentTemplate)) {
                initLazyLoading();
                return;
            }
            
            const templates = TEMPLATES.filter(t => isArticleshipTemplate(t.file) === IS_ARTICLESHIP_MODE);
            // The free templates come first, in the order FREE_TEMPLATES lists them; the rest keep their order.
            const freeRank = t => { const i = FREE_TEMPLATES.indexOf(getTemplateRenderFile(t.file)); return i === -1 ? FREE_TEMPLATES.length : i; };
            templates.sort((a, b) => freeRank(a) - freeRank(b));
            const groupTitle = t => IS_ARTICLESHIP_MODE ? '' : (isFreeTemplate(t.file) ? 'Free templates' : 'Premium templates');
            let lastGroup = '';
            grid.innerHTML = templates.map(t => {
                const locked = isTemplateLocked(t.file);
                const group = groupTitle(t);
                const heading = group && group !== lastGroup ? `<div class="template-group-title">${group}</div>` : '';
                lastGroup = group || lastGroup;
                return `${heading}
                <div class="template-card ${t.file === currentTemplate ? 'active' : ''} ${locked ? 'locked' : ''}" onclick="selectTemplate('${t.file}', '${t.name}')">
                    <div class="template-card-preview">
                        <iframe data-src="${getTemplateRenderFile(t.file)}" data-template="${t.file}"></iframe>
                        <div class="template-loading" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:12px;color:#9ca3af;">Loading...</div>
                        ${locked ? `
                        <div class="template-lock-scrim"></div>
                        <div class="template-premium-badge">
                            <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                                <rect x="4.5" y="10.5" width="15" height="10" rx="2"></rect>
                                <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"></path>
                            </svg>
                            PREMIUM
                        </div>` : ''}
                    </div>
                    <div class="template-card-name">${t.name}${t.file === 'articleship-classic-academic' ? ' <span class="articleship-pick">My pick</span>' : ''}</div>
                </div>`;
            }).join('');
            
            // Initialize lazy loading after rendering
            initLazyLoading();
        }

        function initLazyLoading() {
            const grid = document.getElementById('template-grid');
            const iframes = grid.querySelectorAll('iframe[data-src]');
            
            const observer = new IntersectionObserver((entries) => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        const iframe = entry.target;
                        if (!iframe.src && iframe.dataset.src) {
                            iframe.src = iframe.dataset.src;
                            iframe.onload = function() {
                                injectPreviewData(this);
                                // Hide loading text
                                const loadingEl = this.parentElement.querySelector('.template-loading');
                                if (loadingEl) loadingEl.style.display = 'none';
                            };
                        }
                        observer.unobserve(iframe);
                    }
                });
            }, {
                root: grid,
                rootMargin: '100px', // Pre-load slightly before visible
                threshold: 0.1
            });
            
            iframes.forEach(iframe => observer.observe(iframe));
        }

        function isRealPhoneValue(phone) {
            if (!phone) return false;
            const trimmed = String(phone).trim();
            if (trimmed === '' || trimmed === '+91' || trimmed === '+91 ') return false;
            const digits = trimmed.replace(/[^\d]/g, '');
            return digits.length > 2;
        }

        function hasItemContent(item) {
            if (!item) return false;
            if (typeof item === 'string') return !!getPlainTextFromHTML(item).trim();
            if (Array.isArray(item)) return item.some(hasItemContent);
            if (typeof item === 'object') {
                return Object.entries(item).some(([key, val]) => {
                    if (key === 'titleMergedWithPrevious' || key === 'mergedWithPrevious') return false;
                    if (typeof val === 'string') return !!getPlainTextFromHTML(val).trim();
                    if (Array.isArray(val)) return val.some(hasItemContent);
                    if (typeof val === 'number') return true;
                    if (typeof val === 'object' && val !== null) return hasItemContent(val);
                    return false;
                });
            }
            return false;
        }

        function hasContentInList(list) {
            if (!Array.isArray(list) || list.length === 0) return false;
            return list.some(hasItemContent);
        }

        function hasUserEnteredData(data) {
            if (!data) return false;
            const p = data.personal || {};
            if ((p.name || '').trim()) return true;
            if ((p.tagline || '').trim()) return true;
            if ((p.contact || '').trim()) return true;
            if (isRealPhoneValue(p.phone)) return true;
            if ((p.email || '').trim()) return true;
            if ((p.linkedin || '').trim()) return true;
            if ((p.location || '').trim()) return true;
            if (Array.isArray(p.socialLinks) && p.socialLinks.some(link => (link && ((link.url || '').trim() || (link.label || '').trim())))) return true;
            if ((p.highlight1 || '').trim() || (p.highlight2 || '').trim() || (p.highlight3 || '').trim()) return true;
            if (getPlainTextFromHTML(data.summary || '').trim()) return true;
            if (getPlainTextFromHTML(data.skills || '').trim()) return true;
            if (hasContentInList(data.education)) return true;
            if (hasContentInList(data.experience)) return true;
            if (hasContentInList(data.projects)) return true;
            if (hasContentInList(data.certifications)) return true;
            if (hasContentInList(data.achievements)) return true;
            if (hasContentInList(data.interests)) return true;
            if (hasContentInList(data.leadership)) return true;
            if (Array.isArray(data.customSections) && data.customSections.some(s => s && ((s.title || '').trim() || hasContentInList(s.items)))) return true;
            return false;
        }

        function applyFormattedContact(payload) {
            let contactParts = [];
            const SEP = '<span class="contact-sep" style="margin: 0 4px; color: inherit;"> | </span>';

            if (payload.personal.phone) contactParts.push(autoLink(payload.personal.phone));
            if (payload.personal.email) contactParts.push(autoLink(payload.personal.email));
            if (payload.personal.linkedin) contactParts.push(autoLink(payload.personal.linkedin));
            if (payload.personal.location) contactParts.push(autoLink(payload.personal.location));

            if (Array.isArray(payload.personal.socialLinks)) {
                payload.personal.socialLinks.forEach(link => {
                    if (link.url) {
                        if (link.label) {
                            let href = link.url;
                            if (!/^https?:\/\//i.test(href)) href = 'https://' + (href.startsWith('www.') ? href : href);
                            contactParts.push(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none; color:#2563eb; border-bottom:1px solid rgba(37,99,235,0.45); padding-bottom:1px; font-weight:500;">${escapeHtml(link.label)}</a>`);
                        } else {
                            contactParts.push(autoLink(link.url));
                        }
                    }
                });
            }

            if (payload.personal.contact) {
                const existingValues = [payload.personal.phone, payload.personal.email, payload.personal.linkedin, payload.personal.location]
                    .filter(Boolean).map(v => v.toLowerCase().trim());

                payload.personal.contact.split(/\|/).forEach(part => {
                    const trimmedPart = part.trim();
                    const lowerPart = trimmedPart.toLowerCase();
                    const isDuplicate = existingValues.some(existing =>
                        lowerPart.includes(existing) || existing.includes(lowerPart)
                    );
                    if (!isDuplicate && trimmedPart) contactParts.push(autoLink(trimmedPart));
                });
            }

            payload.personal.contact = contactParts.join(SEP);
        }

        function buildPreviewPayload(options = {}) {
            const useDemoFallback = !!options.useDemoFallback;
            normalizeSectionOrder();
            const templateFile = options.templateFile || getSelectedTemplateFile();
            const hasDraft = isArticleshipTemplate(templateFile) ? hasArticleshipDraftData(cvData) : hasUserEnteredData(cvData);
            const useArticleshipDemo = useDemoFallback && isArticleshipTemplate(templateFile)
                && (!hasDraft || window.MSCArticleship.hasUnchangedStarterContent(cvData));
            const stageSource = useDemoFallback && IS_ARTICLESHIP_MODE
                ? window.MSCArticleshipStage?.previewSource?.(templateFile) : null;
            const source = stageSource || (useArticleshipDemo
                ? window.MSCArticleship.createStarter(templateFile, getDefaultTableSettings())
                : ((useDemoFallback && !hasDraft) ? DEMO_PREVIEW_DATA : cvData));
            const payload = JSON.parse(JSON.stringify(source));
            const articleshipTemplate = window.MSCArticleship?.getTemplate(templateFile);
            payload.articleshipApplicant = Boolean(articleshipTemplate);
            payload.articleshipGallery = articleshipTemplate?.kind === 'gallery';
            payload.articleshipLayoutName = window.MSCArticleshipStage?.layoutName?.(templateFile) || articleshipTemplate?.name || '';
            if (!payload.sectionOrder || !payload.sectionOrder.length) payload.sectionOrder = [...BASE_SECTION_ORDER];
            if (!payload.personal) payload.personal = { name: "", tagline: "", contact: "", phone: "", email: "", linkedin: "", location: "", socialLinks: [] };
            if (!payload.personal.socialLinks) payload.personal.socialLinks = [];
            payload.themeAccent = normalizeHexColor(payload.themeAccent || cvData.themeAccent || '');
            payload.themeFont = String(payload.themeFont || cvData.themeFont || '').trim();
            window.MSCArticleshipStage?.theme?.(templateFile, payload);
            payload.sectionTitles = (stageSource || useArticleshipDemo) ? (source.sectionTitles || {}) : (cvData.sectionTitles || {});
            applyFormattedContact(payload);
            return payload;
        }

        function injectPreviewData(iframe) {
            try {
                if (iframe.contentWindow) {
                    const payload = buildPreviewPayload({ useDemoFallback: true, templateFile: iframe.dataset.template });
                    iframe.contentWindow.postMessage({ type: 'update-cv', payload }, window.location.origin);
                }
            } catch (e) {
                // Silently fail for cross-origin issues
            }
        }

        function updateTemplatePreviews() {
            const grid = document.getElementById('template-grid');
            if (!grid) return;
            const iframes = grid.querySelectorAll('iframe');
            if (!iframes || !iframes.length) return;
            iframes.forEach(iframe => {
                try {
                    if (iframe.contentWindow && iframe.src) {
                        const payload = buildPreviewPayload({ useDemoFallback: true, templateFile: iframe.dataset.template });
                        iframe.contentWindow.postMessage({ type: 'update-cv', payload }, window.location.origin);
                    }
                } catch (e) {}
            });
        }

        function selectTemplate(file, name) {
            // A template outside the active mode's catalog can never be selected.
            if (isArticleshipTemplate(file) !== IS_ARTICLESHIP_MODE) return;
            // Gate premium templates: don't switch — prompt to log in or unlock.
            if (isTemplateLocked(file)) {
                if (!templateAccess.loggedIn) openTemplateLoginModal();
                else openTemplateBuyModal();
                return;
            }

            const select = document.getElementById('template-select');
            const nameSpan = document.getElementById('current-template-name');

            select.value = file;
            if (nameSpan) nameSpan.textContent = name;
            if (applyArticleshipStarter(file)) {
                ensureCvDataShape();
                normalizeSectionOrder();
                renderEditor();
                updateProgress();
            }
            
            changeTemplate();
            toggleTemplateSidebar(false);
        }

        function postToFrame(options = {}) {
            const skipHistory = !!options.skipHistory;
            const skipSave = !!options.skipSave;
            const frame = document.getElementById('cv-frame');
            if (frame && frame.contentWindow) {
                try {
                    const payload = buildPreviewPayload({ useDemoFallback: false });
                    frame.contentWindow.postMessage({ type: 'update-cv', payload }, window.location.origin);
                } catch (e) {
                    console.error('postToFrame error:', e);
                }
            }
            updateTemplatePreviews();
            if (!skipSave) saveLocal();
            if (!skipHistory) pushUndoStateFromCurrent();
            updateUndoRedoControls();
            window.MSCArticleshipStage?.onChange?.();
        }

        function updateTemplateSpecificPanels() {
            const file = getTemplateRenderFile(getSelectedTemplateFile());
            const panel = document.getElementById('highlights-panel');
            if (panel) panel.style.display = file === 'clean-ledger.html' ? '' : 'none';
        }

        function changeTemplate(options = {}) {
            const select = document.getElementById('template-select');
            const frame = document.getElementById('cv-frame');
            const skipHistory = !!options.skipHistory;
            if (select) cvData.templateFile = select.value || DEFAULT_TEMPLATE_FILE;
            updateTemplateSpecificPanels();
            updateArticleshipEditor();

            document.querySelector('.loading-overlay').classList.add('active');
            window.__educationColumnInfo = null; // the new template reports its own columns
            frame.src = getTemplateRenderFile(select.value);
            syncCurrentTemplateName();
            frame.onload = () => {
                setTimeout(() => {
                    postToFrame({ skipHistory });
                    document.querySelector('.loading-overlay').classList.remove('active');
                }, 400);
            };
        }

        function updateProgress() {
            let filled = 0, total = 7;
            if ((cvData.personal?.name || '').trim()) filled++;
            if (isRealPhoneValue(cvData.personal?.phone) || (cvData.personal?.email || '').trim() || (cvData.personal?.linkedin || '').trim() || (cvData.personal?.location || '').trim() || (cvData.personal?.socialLinks || []).some(link => (link?.url || '').trim())) filled++;
            if (getPlainTextFromHTML(cvData.summary || '').trim()) filled++;
            if (getPlainTextFromHTML(cvData.skills || '').trim()) filled++;
            if (hasContentInList(cvData.education)) filled += 1.5;
            if (hasContentInList(cvData.experience)) filled += 1.5;
            const pct = isArticleshipTemplate()
                ? window.MSCArticleship.getProgress(cvData)
                : Math.min((filled / total) * 100, 100);
            document.getElementById('progress-fill').style.width = pct + '%';
            const percentEl = document.getElementById('progress-percent');
            if (percentEl) percentEl.textContent = `${Math.round(pct)}%`;
        }

        function updateCharCounter(fieldId, counterId, max, explicitLen = null) {
            const len = explicitLen !== null ? explicitLen : document.getElementById(fieldId).value.length;
            const el = document.getElementById(counterId);
            el.innerText = `${len}/${max}`;
            el.className = `char-counter ${len > max ? 'over' : (len > max * 0.9 ? 'limit' : '')}`;
        }

        function showToast(msg) {
            const t = document.getElementById('toast');
            t.innerText = msg;
            t.classList.add('show');
            setTimeout(() => t.classList.remove('show'), 2000);
        }

        function saveLocal() {
            cvData.templateFile = getSelectedTemplateFile();
            writeDraft(cvData);
        }

        function manualSave() {
            saveLocal();
            createSnapshot('manual');
            showToast('Saved');
        }

        function saveJSON() {
            const blob = new Blob([JSON.stringify(cvData, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'cv_data.json';
            a.click();
            showToast("JSON Saved");
        }

        function loadJSON(input) {
            const file = input.files[0];
            if (!file) return;
            if (!requireLogin('CV import')) { input.value = ''; return; }
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    cvData = JSON.parse(e.target.result);
                    if (!cvData.personal) cvData.personal = { name: "", tagline: "", contact: "", phone: "", email: "", linkedin: "", location: "", socialLinks: [] };
                    if (!cvData.personal.socialLinks) cvData.personal.socialLinks = [];
                    if (!cvData.certifications) cvData.certifications = [];
                    if (!cvData.projects) cvData.projects = [];
                    if (!cvData.customSections) cvData.customSections = [];
                    if (!cvData.sectionOrder) cvData.sectionOrder = [...BASE_SECTION_ORDER];
                    normalizeSectionOrder();
                    renderEditor(); updateCV();
                    showToast("Loaded successfully");
                } catch (err) { alert("Invalid File"); }
            };
            reader.readAsText(file);
            input.value = '';
        }

        function resetData() {
            if (confirm("Clear all data?")) {
                cvData = {
                    personal: { name: "", tagline: "", contact: "", phone: "", email: "", linkedin: "", location: "", socialLinks: [] },
                    summary: "",
                    education: [],
                    experience: [],
                    certifications: [],
                    achievements: [],
                    leadership: [],
                    interests: [],
                    skills: "",
                    themeAccent: "",
                    customSections: [],
                    sectionOrder: [...BASE_SECTION_ORDER],
                    tableSettings: getDefaultTableSettings()
                };
                clearDraft();
                renderEditor();
                updateCV();
                showToast('Form cleared. Saved versions preserved.');
            }
        }

async function printCV() {
    return downloadCvFile('pdf');
}

async function downloadDocx() {
    return downloadCvFile('docx');
}

function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);

    try {
        link.click();
    } catch (error) {
        link.remove();
        URL.revokeObjectURL(url);
        throw error;
    }

    // Browsers resolve a synthetic download after the current JavaScript task.
    // Revoking the blob URL immediately makes mobile and embedded browsers try
    // to open an already-invalid URL instead of handing the file to downloads.
    setTimeout(() => link.remove(), 0);
    setTimeout(() => URL.revokeObjectURL(url), 60 * 1000);
}

function toggleDownloadMenu(event, btn) {
    if (event) {
        event.stopPropagation();
    }
    
    const menu = document.getElementById('download-menu-popover');
    if (!menu) return;

    if (menu.classList.contains('active')) {
        menu.classList.remove('active');
        return;
    }

    const rect = btn.getBoundingClientRect();
    
    // Always align the right edge of the popup to the right edge of the button
    // It's much cleaner since usually the Download button is on the right side of the toolbar.
    menu.style.top = (rect.bottom + 8) + 'px';
    
    // Using display off/on to let the DOM calculate min-width before checking width
    menu.style.visibility = 'hidden'; 
    menu.classList.add('active'); 
    
    requestAnimationFrame(() => {
        const menuRect = menu.getBoundingClientRect();
        menu.style.left = (rect.right - menuRect.width) + 'px';
        menu.style.visibility = 'visible';
    });
}

// Close the download popup when clicking outside ANYWHERE
document.addEventListener('click', (e) => {
    const menu = document.getElementById('download-menu-popover');
    if (menu && menu.classList.contains('active') && !menu.contains(e.target)) {
        menu.classList.remove('active');
    }
});

// The export Worker renders the chosen template itself and checks the student's enrollment, so the browser sends the
// template file and the CV data (the same payload the preview gets), plus the signed-in session token. It never
// sends HTML. Premium templates are refused by the Worker unless the token belongs to an enrolled student.
async function getExportAccessToken() {
    try {
        const { data } = await window.mscSupabase.auth.getSession();
        return data?.session?.access_token || '';
    } catch (_) {
        return '';
    }
}

// A failed export tells the student what to do next in the page's own popups, never in a browser alert.
// 403 = the template is premium and this account has no eligible program; 401 = the login expired.
function showExportError(error, extension) {
    const kind = extension === 'docx' ? 'Word' : 'PDF';
    try { closeDocxInfoModal(); } catch (_) { /* the notice is only a courtesy */ }
    const status = error && error.status;
    if (status === 403) { openTemplateBuyModal(); return; }
    // login_unconfirmed: the account is fine but its email is not confirmed yet. Logging in again cannot fix that, so
    // the Worker's own instruction is shown in the error popup below instead of the login box.
    if (status === 401 && !(error && error.code === 'login_unconfirmed')) {
        openTemplateLoginModal({ title: 'Please log in again', text: 'Your login has expired. Log in again to download your CV.', relogin: true });
        return;
    }
    const overlay = document.getElementById('export-error-overlay');
    const title = document.getElementById('export-error-title');
    const text = document.getElementById('export-error-text');
    const message = String((error && error.message) || '').trim();
    if (!overlay || !title || !text) { console.error('Export error popup is missing from the page.'); return; }
    title.textContent = error && error.code === 'login_unconfirmed' ? 'Please confirm your email' : `Could not download your ${kind}`;
    text.textContent = (error && error.code === 'login_unconfirmed')
        ? (message || 'Please confirm your email address, then sign in again.')
        : (status === 429 && !(error && error.code))
        ? 'Our servers are busy right now. Please try again in a minute.'
        : (message && !/^Failed to fetch$|^Load failed$|^NetworkError/i.test(message)
            ? message
            : 'We could not reach the download service. Check your internet connection and try again.');
    overlay.dataset.format = extension;
    overlay.classList.add('active');
    overlay.setAttribute('aria-hidden', 'false');
}

function closeExportErrorModal() {
    const overlay = document.getElementById('export-error-overlay');
    if (!overlay) return;
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
}

function retryExport() {
    const overlay = document.getElementById('export-error-overlay');
    const format = overlay && overlay.dataset.format === 'docx' ? 'docx' : 'pdf';
    closeExportErrorModal();
    downloadCvFile(format);
}

async function downloadCvFile(format = 'pdf') {
    // Hide the dropdown after selection
    const menu = document.getElementById('download-menu-popover');
    if (menu) menu.classList.remove('active');

    // Export is login-gated.
    if (!requireLogin(format === 'docx' ? 'Word export' : 'PDF export')) return;

    if (format === 'docx') {
        openDocxInfoModal();
    }
    
    // Build a clean filename from user's name
    const extension = format === 'docx' ? 'docx' : 'pdf';
    const route = format === 'docx' ? 'docx' : 'pdf';
    const filename = `${toSafeFilename(cvData.personal?.name || 'cv')}.${extension}`;

    // Show loading spinner so the user knows something is happening
    const overlay = document.querySelector('.loading-overlay');
    overlay?.classList.add('active');

    try {
        // ── Step 1: Say which template and which data to render ──────
        const template = getTemplateRenderFile(getSelectedTemplateFile());
        const data = buildPreviewPayload({ useDemoFallback: false });
        // The Articleship stage asks for the CV without its programme header and footer; the preview keeps them.
        window.MSCArticleshipStage?.exportData?.(data);
        const headers = { 'Content-Type': 'application/json' };
        const token = await getExportAccessToken();
        if (token) headers.Authorization = `Bearer ${token}`;
        // A premium template cannot succeed without a session token, and the Worker would answer 403 ("buy this
        // course") for an enrolled student whose login simply expired. Say "log in again" here instead.
        if (!token && typeof isFreeTemplate === 'function' && !isFreeTemplate(getSelectedTemplateFile())) {
            throw Object.assign(new Error('Your login has expired.'), { status: 401 });
        }

        // ── Step 2: POST it to our Cloudflare Worker ─────────────────
        // Includes a retry mechanism to gracefully handle high traffic (429 errors).
        let res;
        let retries = 3;

        while (retries > 0) {
            res = await fetch(`${FILE_WORKER_URL}/${route}`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ template, data, filename }),
            });

            if (res.status === 429) {
                let refusal = null;
                try { refusal = await res.clone().json(); } catch (_) {}
                const code = refusal && refusal.code;
                // Daily limits, "one at a time" and "busy today" won't clear in 3 seconds: show the Worker's sentence now.
                if (code && code !== 'capacity' && code !== 'rate_limited') {
                    throw Object.assign(new Error(refusal.error || refusal.message || 'Please try again later.'), { status: 429, code });
                }
                retries--;
                if (retries === 0) {
                    throw Object.assign(new Error("Servers are currently experiencing high traffic. Please try again in a minute."), { status: 429 });
                }
                // Wait 3 seconds before retrying
                await new Promise(r => setTimeout(r, 3000));
                continue;
            }
            break;
        }

        // ── Step 3: Handle errors from the Worker ────────────────────
        if (!res.ok) {
            let errMsg = `${extension.toUpperCase()} generation failed`;
            let errCode;
            try {
                const errJSON = await res.json();
                if (errJSON && typeof errJSON.error === 'string' && errJSON.error) errMsg = errJSON.error;
                if (errJSON && typeof errJSON.code === 'string') errCode = errJSON.code;
            } catch (_) {}
            throw Object.assign(new Error(errMsg), { status: res.status, code: errCode });
        }

        // ── Step 4: Trigger the download ─────────────────────────────
        // Convert the response to a blob (binary data), create a temporary
        // URL for it, and simulate a link click to start the download.
        const responseBlob = await res.blob();
        if (!responseBlob.size) {
            throw new Error(`${extension.toUpperCase()} generation returned an empty file`);
        }

        // Some WebViews need an explicit MIME type before they will pass the
        // blob to the device's download handler.
        const mimeType = format === 'docx'
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : 'application/pdf';
        const blob = responseBlob.type === mimeType
            ? responseBlob
            : responseBlob.slice(0, responseBlob.size, mimeType);

        triggerBlobDownload(blob, filename);

        showToast(`${extension.toUpperCase()} downloaded!`);
    } catch (e) {
        console.error(`${extension.toUpperCase()} generation error:`, e);
        showExportError(e, extension);
    } finally {
        // Always hide the spinner, even on error
        overlay?.classList.remove('active');
    }
}

        // AI & Import Logic
        // ── AI (cv-maker Worker) ─────────────────────────────────────────────────────────────────────────────
        // The Worker checks every line before answering: complete, finished, truthful and clearly better. If any
        // line fails it answers with an error and NOTHING changes here. Never a half-improved CV.
        const AI_REQUEST_TIMEOUT_MS = 200000;
        let lastAiTips = [];

        function currentAiTemplateFile() {
            return document.getElementById('template-select')?.value || 'classic.html';
        }

        function currentAiTemplateId() {
            const renderFile = getTemplateRenderFile(currentAiTemplateFile());
            return 'template_' + renderFile.replace('cv', '').replace('-', '').replace('.html', '');
        }

        function currentAiPrompt(customPrompt = '') {
            return isArticleshipTemplate(currentAiTemplateFile())
                ? window.MSCArticleship.buildAiPrompt(customPrompt || '')
                : (customPrompt || '');
        }

        // What the AI may read: the CV's text only. No phone, email, links or photo.
        function aiCvContext(data = cvData) {
            const text = value => getPlainTextFromHTML(value || '');
            const list = items => (Array.isArray(items) ? items : []).map(text).filter(Boolean);
            return {
                personal: { name: text(data.personal?.name), tagline: text(data.personal?.tagline) },
                summary: text(data.summary),
                education: (data.education || []).map(e => ({ degree: text(e?.degree), institute: text(e?.institute), year: text(e?.year), marks: text(e?.marks), remarks: text(e?.remarks) })),
                experience: (data.experience || []).map(e => ({ role: text(e?.role), company: text(e?.company), dates: text(e?.dates), category: text(e?.category), intro: text(e?.intro), bullets: list(e?.bullets) })),
                projects: (data.projects || []).map(p => ({ title: text(p?.title), description: text(p?.description), bullets: list(p?.bullets) })),
                certifications: (data.certifications || []).map(c => ({ name: text(c?.name), issuer: text(c?.issuer) })).filter(c => c.name),
                achievements: list(data.achievements),
                leadership: list(data.leadership),
                interests: list(data.interests),
                skills: text(data.skills)
            };
        }

        // The CV Worker (import and AI) needs the student's Supabase login token on every call. The Supabase client
        // may still be loading when the page opens straight into an import, so wait for it briefly.
        async function readCvWorkerToken() {
            if (!window.mscSupabase && typeof window.addEventListener === 'function') {
                await new Promise(resolve => {
                    window.addEventListener('msc-supabase-ready', resolve, { once: true });
                    setTimeout(resolve, 5000);
                });
            }
            if (!window.mscSupabase || typeof getExportAccessToken !== 'function') return '';
            try { return await getExportAccessToken(); } catch (_) { return ''; }
        }

        // After a Worker 401: ask Supabase for a fresh token, once. '' when that is not possible.
        async function refreshCvWorkerToken() {
            try {
                const { data } = await window.mscSupabase.auth.refreshSession();
                return data?.session?.access_token || '';
            } catch (_) {
                return '';
            }
        }

        // Every protected cv-maker call (import and AI) goes through here. The token is read right before the request;
        // without one nothing is sent (the CV never leaves the browser without a login) and the answer is
        // { noToken: true }. A 401 gets one token refresh and one retry, never more.
        async function cvWorkerFetch(path, payload, init = {}) {
            const token = await readCvWorkerToken();
            if (!token) return { response: null, noToken: true };
            const body = JSON.stringify(payload);
            const send = accessToken => fetch(`${WORKER_URL}${path}`, {
                ...init,
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
                body
            });
            let response = await send(token);
            if (response.status === 401) {
                const fresh = await refreshCvWorkerToken();
                if (fresh) response = await send(fresh);
            }
            return { response, noToken: false };
        }

        // Reads a Worker answer without trusting it to be JSON (a gateway can answer with an HTML page). null if not.
        async function readCvWorkerJson(response) {
            let text = '';
            try { text = await response.text(); } catch (_) { return null; }
            try {
                const parsed = JSON.parse(text);
                return parsed && typeof parsed === 'object' ? parsed : null;
            } catch (_) {
                return null;
            }
        }

        // The Worker's own sentence, only when it is plain text (never markup).
        function cvWorkerSentence(res) {
            const sentence = [res?.message, res?.error].find(v => typeof v === 'string' && v.trim() && !/[<>]/.test(v));
            return sentence ? sentence.trim() : '';
        }

        // An import answer that is not JSON (a gateway page, an empty body): a plain sentence instead of markup.
        function cvImportUnreadableMessage(response) {
            if (response.status === 429) return 'The import service is busy right now. Please try again in a minute.';
            return response.ok
                ? 'The import answer could not be read. Please try again.'
                : `The import service is not answering right now (${response.status}). Please try again in a minute.`;
        }

        function cvImportErrorText(error) {
            if (error instanceof TypeError) return 'Could not reach the import service. Check your internet connection and try again.';
            return String(error?.message || 'Please try again.');
        }

        // Set when a 401 opened the login box, so the AI error popup does not cover it.
        let aiLoginPrompted = false;

        async function callCvWorker(path, payload) {
            aiLoginPrompted = false;
            // Old WebViews without AbortController still work, just without the time limit.
            const controller = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = controller ? setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT_MS) : null;
            try {
                const { response, noToken } = await cvWorkerFetch(path, payload, controller ? { signal: controller.signal } : {});
                if (noToken) {
                    setAiBusy(false);
                    aiLoginPrompted = true;
                    openTemplateLoginModal({ title: 'Log in to continue', text: 'Log in to your MSC account to use the AI tools.', returnHere: true });
                    throw Object.assign(new Error('Please log in to use the AI.'), { status: 401 });
                }
                const res = await readCvWorkerJson(response);
                if (response.status === 401) {
                    setAiBusy(false);
                    aiLoginPrompted = true;
                    openTemplateLoginModal({ title: 'Please log in again', text: 'Log in to your MSC account to use the AI tools.', relogin: true });
                    throw Object.assign(new Error(cvWorkerSentence(res) || 'Please log in again to use the AI.'), { status: 401 });
                }
                if (!res) {
                    throw new Error(response.ok
                        ? 'The AI answer could not be read, so nothing was changed. Please try again.'
                        : `The AI is not answering right now (${response.status}), so nothing was changed. Please try again in a minute.`);
                }
                return res;
            } catch (error) {
                if (error?.name === 'AbortError') throw new Error('The AI took too long, so nothing was changed. Please try again.');
                if (error instanceof TypeError) throw new Error('Could not reach the AI. Check your internet connection and try again. Nothing was changed.');
                throw error;
            } finally {
                if (timer) clearTimeout(timer);
            }
        }

        function aiFailureMessage(res, fallback = 'The AI could not finish, so nothing was changed. Please try again.') {
            let message = String(res?.error || res?.message || fallback);
            const lines = Array.isArray(res?.failed_lines) ? res.failed_lines.filter(Boolean) : [];
            if (lines.length) {
                message += `\n\nAdd a little detail to these lines (what you did, for whom, how many), then try again:\n• ${lines.slice(0, 6).join('\n• ')}`;
                if (lines.length > 6) message += `\n• …and ${lines.length - 6} more`;
            }
            return message;
        }

        function setAiBusy(active, message = '', title = 'AI is improving your CV') {
            const overlay = document.querySelector('.loading-overlay');
            const text = document.getElementById('ai-spinner-text');
            if (text) text.textContent = active ? message : '';
            overlay?.classList.toggle('active', !!active);
            const busy = document.getElementById('ai-busy-overlay');
            if (busy) {
                const titleEl = document.getElementById('ai-busy-title');
                const subEl = document.getElementById('ai-busy-sub');
                if (active && titleEl) titleEl.textContent = title;
                if (active && subEl) subEl.textContent = message;
                busy.classList.toggle('open', !!active);
                busy.setAttribute('aria-hidden', active ? 'false' : 'true');
            }
            // Nothing can be clicked, tabbed into or typed while the AI works: its answer is applied to the CV exactly as it
            // was sent. `inert` covers the keyboard (Tab) as well as the mouse; the blur covers browsers without it.
            if (active && document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
            if (active) {
                document.querySelectorAll('body > *:not(#ai-busy-overlay):not(script):not(style)').forEach(el => {
                    if (el.inert) return;
                    el.inert = true;
                    el.setAttribute('data-ai-inert', '');
                });
            } else {
                document.querySelectorAll('[data-ai-inert]').forEach(el => {
                    el.inert = false;
                    el.removeAttribute('data-ai-inert');
                });
            }
            document.body.classList.toggle('ai-busy', !!active);
        }

        function showAiError(title, message) {
            setAiBusy(false);
            if (aiLoginPrompted) { aiLoginPrompted = false; return; } // the login box is already open
            if (typeof showNoticeModal === 'function') showNoticeModal(title, message, true);
            else alert(message);
        }

        // Something the student has to add before the AI can help: no AI call was made, so it is not an AI failure.
        function aiNeedsInput(message) {
            const error = new Error(message);
            error.aiTitle = 'Add a little more first';
            return error;
        }

        const AI_CHANGED_WHILE_WORKING = 'Your CV changed while the AI was working, so nothing was changed. Please run it again.';

        async function refineSection(fieldType, text, customPrompt = '', options = {}) {
            const trimmed = (text || '').trim();
            if (!trimmed) throw new Error('Nothing to refine');
            const payload = {
                text: trimmed,
                field_type: fieldType,
                template_id: currentAiTemplateId(),
                custom_prompt: currentAiPrompt(customPrompt),
                context: aiCvContext()
            };
            if (Number.isInteger(options.sectionIndex)) payload.section_index = options.sectionIndex;
            const res = await callCvWorker('/refine-section', payload);
            if (!res.ok || !res.refined_text) throw new Error(aiFailureMessage(res));
            lastAiTips = Array.isArray(res.tips) ? res.tips : [];
            return res.refined_text;
        }

        const AI_PROMPT_SUGGESTIONS = {
            default: [
                'Make it concise and ATS-friendly',
                'Use stronger action verbs',
                'Improve clarity but keep original meaning'
            ],
            Summary: [
                'Keep it under 60 words',
                'Focus on CA articleship impact',
                'Make it ATS-friendly and concise'
            ],
            Skills: [
                'Group skills by category',
                'Prioritize audit, tax, and compliance skills',
                'Keep clean comma-separated format'
            ],
            Experience: [
                'Add measurable impact where possible',
                'Keep exactly same bullet count',
                'Make each bullet one strong line'
            ],
            Projects: [
                'Highlight outcomes and tools used',
                'Make bullets results-focused',
                'Keep project language concise'
            ],
            Achievements: [
                'Make each point quantifiable',
                'Keep strong achievement-focused wording',
                'Use action-first phrasing'
            ],
            Leadership: [
                'Show ownership and initiative clearly',
                'Keep points concise and outcome-based',
                'Use leadership-oriented language'
            ],
            Interests: [
                'Keep it professional and clean',
                'Shorten each item to one line',
                'Improve readability for recruiters'
            ]
        };

        let aiPromptResolver = null;
        let aiPreviewResolver = null;

        function toPreviewText(value) {
            return String(value || '').replace(/\r/g, '').trim();
        }

        function escapeHtml(value) {
            return String(value || '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        }

        function splitPreviewLines(value) {
            const text = toPreviewText(value);
            if (!text) return [];
            const parts = text.split('\n').map(line => line.trimEnd());
            return parts.length ? parts : [text];
        }

        // Marks the words that changed inside one rewritten line, so the student sees exactly what the AI did.
        // Returns null when the two lines share too little to compare word by word (then the whole line is shown as changed).
        function markChangedWords(beforeLine, afterLine) {
            const a = String(beforeLine || '').split(' ').filter(Boolean);
            const b = String(afterLine || '').split(' ').filter(Boolean);
            const n = a.length;
            const m = b.length;
            if (!n || !m || n * m > 40000) return null;
            const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
            for (let i = n - 1; i >= 0; i--) {
                for (let j = m - 1; j >= 0; j--) {
                    dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
                }
            }
            if (dp[0][0] < Math.max(n, m) * 0.3) return null;
            const keepA = new Array(n).fill(false);
            const keepB = new Array(m).fill(false);
            let i = 0;
            let j = 0;
            while (i < n && j < m) {
                if (a[i] === b[j]) { keepA[i] = true; keepB[j] = true; i++; j++; }
                else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
                else j++;
            }
            const toHtml = (words, keep) => {
                const out = [];
                let run = [];
                const flush = () => { if (run.length) { out.push(`<mark>${run.join(' ')}</mark>`); run = []; } };
                words.forEach((word, idx) => {
                    if (keep[idx]) { flush(); out.push(escapeHtml(word)); }
                    else run.push(escapeHtml(word));
                });
                flush();
                return out.join(' ');
            };
            return { before: toHtml(a, keepA), after: toHtml(b, keepB) };
        }

        // Lines are paired row by row: a kept line sits opposite itself, a rewritten line opposite its rewrite, and a line
        // with no partner (a drafted point) gets a blank spacer opposite it. Both panes then have the same rows.
        function buildLineDiff(beforeText, afterText) {
            const beforeLines = splitPreviewLines(beforeText);
            const afterLines = splitPreviewLines(afterText);
            const n = beforeLines.length;
            const m = afterLines.length;
            const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));

            for (let i = n - 1; i >= 0; i--) {
                for (let j = m - 1; j >= 0; j--) {
                    if (beforeLines[i] === afterLines[j]) dp[i][j] = dp[i + 1][j + 1] + 1;
                    else dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
                }
            }

            const beforeStates = new Array(n).fill('removed');
            const afterStates = new Array(m).fill('added');

            let i = 0;
            let j = 0;
            while (i < n && j < m) {
                if (beforeLines[i] === afterLines[j]) {
                    beforeStates[i] = 'unchanged';
                    afterStates[j] = 'unchanged';
                    i++;
                    j++;
                } else if (dp[i + 1][j] >= dp[i][j + 1]) {
                    i++;
                } else {
                    j++;
                }
            }

            const before = [];
            const after = [];
            i = 0;
            j = 0;
            while (i < n || j < m) {
                if (i < n && j < m && beforeStates[i] === 'unchanged' && afterStates[j] === 'unchanged') {
                    before.push({ line: beforeLines[i], type: 'unchanged' });
                    after.push({ line: afterLines[j], type: 'unchanged' });
                    i++;
                    j++;
                    continue;
                }
                const removed = [];
                const added = [];
                while (i < n && beforeStates[i] !== 'unchanged') removed.push(i++);
                while (j < m && afterStates[j] !== 'unchanged') added.push(j++);
                if (!removed.length && !added.length) {
                    // Cannot happen (matched lines come in equal numbers); never loop forever if it ever did.
                    if (i < n) { before.push({ line: beforeLines[i], type: beforeStates[i] }); after.push({ type: 'spacer' }); i++; }
                    if (j < m) { before.push({ type: 'spacer' }); after.push({ line: afterLines[j], type: afterStates[j] }); j++; }
                    continue;
                }
                const rows = Math.max(removed.length, added.length);
                for (let k = 0; k < rows; k++) {
                    const b = removed[k] !== undefined ? beforeLines[removed[k]] : null;
                    const a = added[k] !== undefined ? afterLines[added[k]] : null;
                    const marks = b !== null && a !== null ? markChangedWords(b, a) : null;
                    before.push(b === null ? { type: 'spacer' } : { line: b, type: 'removed', html: marks ? marks.before : null });
                    after.push(a === null ? { type: 'spacer' } : { line: a, type: 'added', html: marks ? marks.after : null });
                }
            }

            return { before, after };
        }

        function renderDiffPanel(el, entries, emptyLabel) {
            if (!el) return;
            if (!entries.length) {
                el.innerHTML = `<span class="diff-line diff-empty">${escapeHtml(emptyLabel || '(empty)')}</span>`;
                return;
            }
            el.innerHTML = entries.map((entry) => {
                if (entry.type === 'spacer') return '<span class="diff-line diff-spacer" aria-hidden="true"> </span>';
                const cls = entry.type === 'added'
                    ? 'diff-added'
                    : entry.type === 'removed'
                        ? 'diff-removed'
                        : 'diff-unchanged';
                return `<span class="diff-line ${cls}">${entry.html || escapeHtml(entry.line || ' ')}</span>`;
            }).join('');
        }

        // Side by side, the two panes scroll together and every row is as tall as its partner, so "1." is opposite "1."
        // (wrapped lines make the two sides differ in height). Stacked on a phone, they stay independent.
        function diffSideBySide(beforeEl, afterEl) {
            return Math.abs(beforeEl.getBoundingClientRect().left - afterEl.getBoundingClientRect().left) > 40;
        }

        function alignDiffRows(beforeEl, afterEl) {
            if (!beforeEl || !afterEl) return;
            const left = Array.from(beforeEl.children);
            const right = Array.from(afterEl.children);
            [...left, ...right].forEach((row) => { row.style.minHeight = ''; });
            if (left.length !== right.length || !diffSideBySide(beforeEl, afterEl)) return;
            left.forEach((row, idx) => {
                const height = Math.max(row.offsetHeight, right[idx].offsetHeight);
                row.style.minHeight = `${height}px`;
                right[idx].style.minHeight = `${height}px`;
            });
        }

        function linkDiffScroll(beforeEl, afterEl) {
            let busy = false;
            const follow = (from, to) => () => {
                if (busy || !diffSideBySide(beforeEl, afterEl)) return;
                busy = true;
                to.scrollTop = from.scrollTop;
                requestAnimationFrame(() => { busy = false; });
            };
            beforeEl.onscroll = follow(beforeEl, afterEl);
            afterEl.onscroll = follow(afterEl, beforeEl);
            if (!window.__aiDiffResizeBound) {
                window.__aiDiffResizeBound = true;
                window.addEventListener('resize', () => {
                    const open = document.getElementById('ai-preview-overlay');
                    if (open && open.classList.contains('open')) {
                        alignDiffRows(document.getElementById('ai-preview-before'), document.getElementById('ai-preview-after'));
                    }
                });
            }
        }

        function listToPreviewText(items) {
            const arr = Array.isArray(items) ? items : [];
            return arr.map((item, idx) => `${idx + 1}. ${String(item || '').trim()}`).join('\n');
        }

        function setAiPromptSuggestions(sectionLabel = '') {
            const host = document.getElementById('ai-prompt-suggestions');
            if (!host) return;
            host.innerHTML = '';
            const suggestions = AI_PROMPT_SUGGESTIONS[sectionLabel] || AI_PROMPT_SUGGESTIONS.default;
            suggestions.forEach((text) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'ai-prompt-chip';
                btn.textContent = text;
                btn.onclick = () => {
                    const input = document.getElementById('ai-prompt-input');
                    if (!input) return;
                    input.value = input.value ? `${input.value.trim()} ${text}` : text;
                    input.focus();
                };
                host.appendChild(btn);
            });
        }

        function handleAiPromptOverlayClick(event) {
            const overlay = document.getElementById('ai-prompt-overlay');
            if (!overlay) return;
            if (event.target === overlay) closeAiPrompt('cancel');
        }

        function openAiPromptModal(sectionLabel = '') {
            const overlay = document.getElementById('ai-prompt-overlay');
            const input = document.getElementById('ai-prompt-input');
            const title = document.getElementById('ai-prompt-title');
            if (!overlay || !input || !title) return Promise.resolve('');

            const label = sectionLabel ? ` for ${sectionLabel}` : '';
            title.textContent = `Optional AI instruction${label}`;
            input.value = '';
            setAiPromptSuggestions(sectionLabel);

            overlay.classList.add('open');
            overlay.setAttribute('aria-hidden', 'false');

            return new Promise((resolve) => {
                aiPromptResolver = resolve;
                setTimeout(() => input.focus(), 0);
            });
        }

        function closeAiPrompt(action = 'cancel') {
            const overlay = document.getElementById('ai-prompt-overlay');
            const input = document.getElementById('ai-prompt-input');
            if (!overlay || !input) return;
            if (!aiPromptResolver) {
                overlay.classList.remove('open');
                overlay.setAttribute('aria-hidden', 'true');
                return;
            }
            let value = null;
            if (action === 'apply') {
                value = String(input.value || '').trim();
            } else if (action === 'skip') {
                value = '';
            } else {
                value = null;
            }
            const resolve = aiPromptResolver;
            aiPromptResolver = null;
            overlay.classList.remove('open');
            overlay.setAttribute('aria-hidden', 'true');
            resolve(value);
        }

        function submitAiPrompt() {
            closeAiPrompt('apply');
        }

        function skipAiPrompt() {
            closeAiPrompt('skip');
        }

        async function getCustomPrompt(sectionLabel) {
            // AI tools are login-gated. Returning null makes every caller
            // (generateAI + aiRefine*) abort cleanly with no error toast.
            if (!requireLogin('AI tools')) return null;
            return await openAiPromptModal(sectionLabel);
        }

        function handleAiPreviewOverlayClick(event) {
            const overlay = document.getElementById('ai-preview-overlay');
            if (!overlay) return;
            if (event.target === overlay) closeAiPreview(false);
        }

        // check: one line on what was verified; tips: [{ where, tip }] that only the student can act on (real numbers).
        function renderAiPreviewNotes({ check = '', tips = [] } = {}) {
            const el = document.getElementById('ai-preview-notes');
            if (!el) return;
            const list = (Array.isArray(tips) ? tips : []).filter(t => t && t.tip).slice(0, 8);
            if (!check && !list.length) {
                el.hidden = true;
                el.innerHTML = '';
                return;
            }
            el.innerHTML = [
                check ? `<p class="ai-preview-check">${escapeHtml(check)}</p>` : '',
                list.length ? `<p class="ai-preview-tips-title">Make it even stronger (only you can add these):</p><ul class="ai-preview-tips">${list.map(t => `<li>${t.where ? `<strong>${escapeHtml(t.where)}:</strong> ` : ''}${escapeHtml(t.tip)}</li>`).join('')}</ul>` : ''
            ].join('');
            el.hidden = false;
        }

        function aiCheckLine(quality) {
            if (!quality || !quality.passed) return '';
            const parts = [];
            if (quality.improved) parts.push(`${quality.improved} line${quality.improved === 1 ? '' : 's'} rewritten`);
            if (quality.kept_as_is) parts.push(`${quality.kept_as_is} already strong, kept as you wrote ${quality.kept_as_is === 1 ? 'it' : 'them'}`);
            return `✓ Every line checked: ${parts.join(' · ') || 'all lines'}. Nothing invented, nothing dropped.`;
        }

        function openAiPreviewModal({ title, before, after, beforeLabel = 'Before', afterLabel = 'After', notes = null }) {
            const overlay = document.getElementById('ai-preview-overlay');
            const titleEl = document.getElementById('ai-preview-title');
            const beforeEl = document.getElementById('ai-preview-before');
            const afterEl = document.getElementById('ai-preview-after');
            const beforeLabelEl = document.getElementById('ai-preview-before-label');
            const afterLabelEl = document.getElementById('ai-preview-after-label');
            if (!overlay || !titleEl || !beforeEl || !afterEl || !beforeLabelEl || !afterLabelEl) return Promise.resolve(true);

            titleEl.textContent = title || 'Review AI changes';
            beforeLabelEl.textContent = beforeLabel;
            afterLabelEl.textContent = afterLabel;

            const beforeText = toPreviewText(before);
            const afterText = toPreviewText(after);
            const diff = buildLineDiff(beforeText, afterText);
            renderDiffPanel(beforeEl, diff.before, '(empty)');
            renderDiffPanel(afterEl, diff.after, '(empty)');
            renderAiPreviewNotes(notes || {});

            linkDiffScroll(beforeEl, afterEl);
            overlay.classList.add('open');
            overlay.setAttribute('aria-hidden', 'false');
            // Level the rows once the card is laid out (and again if the window is resized).
            requestAnimationFrame(() => alignDiffRows(beforeEl, afterEl));
            beforeEl.scrollTop = 0;
            afterEl.scrollTop = 0;

            return new Promise((resolve) => {
                aiPreviewResolver = resolve;
            });
        }

        function closeAiPreview(accept) {
            const overlay = document.getElementById('ai-preview-overlay');
            if (!overlay) return;
            if (!aiPreviewResolver) {
                overlay.classList.remove('open');
                overlay.setAttribute('aria-hidden', 'true');
                return;
            }
            const resolve = aiPreviewResolver;
            aiPreviewResolver = null;
            overlay.classList.remove('open');
            overlay.setAttribute('aria-hidden', 'true');
            resolve(Boolean(accept));
        }

        function openDocxInfoModal() {
            const overlay = document.getElementById('docx-info-overlay');
            if (overlay) {
                overlay.classList.add('open');
                overlay.setAttribute('aria-hidden', 'false');
            }
        }

        function closeDocxInfoModal() {
            const overlay = document.getElementById('docx-info-overlay');
            if (overlay) {
                overlay.classList.remove('open');
                overlay.setAttribute('aria-hidden', 'true');
            }
        }

        window.addEventListener('keydown', (event) => {
            const overlay = document.getElementById('docx-info-overlay');
            if (overlay && overlay.classList.contains('open')) {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    closeDocxInfoModal();
                }
                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                    event.preventDefault();
                    closeDocxInfoModal();
                }
            }
        });

        window.addEventListener('keydown', (event) => {
            if (!aiPromptResolver) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                closeAiPrompt('cancel');
            }
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                event.preventDefault();
                submitAiPrompt();
            }
        });

        window.addEventListener('keydown', (event) => {
            if (!aiPreviewResolver) return;
            if (event.key === 'Escape') {
                event.preventDefault();
                closeAiPreview(false);
            }
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                event.preventDefault();
                closeAiPreview(true);
            }
        });

        async function aiRefineSummary() {
            try {
                if (!(getSummaryPlainText() || getPlainTextFromHTML(cvData.summary || ''))) throw aiNeedsInput('Write a line or two about yourself first (your qualification, firm and the work you do), then use AI to improve it.');
                const customPrompt = await getCustomPrompt('Summary');
                if (customPrompt === null) return;
                setAiBusy(true, 'Improving your summary and checking it…');
                const originalText = getSummaryPlainText() || getPlainTextFromHTML(cvData.summary || '');
                const refined = await refineSection('summary', originalText, customPrompt);
                const refinedHtml = sanitizeSummaryHTML(convertMarkdownBoldToHTML(refined));
                setAiBusy(false);
                if ((getSummaryPlainText() || getPlainTextFromHTML(cvData.summary || '')) !== originalText) throw new Error(AI_CHANGED_WHILE_WORKING);
                if (getPlainTextFromHTML(refinedHtml) === originalText) return showToast('Your summary already passes every check: no changes needed');
                const approved = await openAiPreviewModal({ title: 'Apply AI changes to Summary?', before: originalText, after: getPlainTextFromHTML(refinedHtml), notes: { tips: lastAiTips } });
                if (!approved) {
                    showToast('AI changes discarded');
                    return;
                }
                cvData.summary = refinedHtml;
                setSummaryEditorValue(cvData.summary);
                updateCV();
                showToast('Summary refined');
            } catch (e) {
                showAiError(e.aiTitle || 'AI could not finish', e.message);
            } finally {
                setAiBusy(false);
            }
        }

        async function aiRefineSkills() {
            try {
                if (!(getSkillsPlainText() || getPlainTextFromHTML(cvData.skills || ''))) throw aiNeedsInput('List a few of your skills first (for example Tally, GST, Excel), then use AI to tidy them.');
                const customPrompt = await getCustomPrompt('Skills');
                if (customPrompt === null) return;
                setAiBusy(true, 'Tidying your skills and checking nothing is lost…');
                const originalText = getSkillsPlainText() || getPlainTextFromHTML(cvData.skills || '');
                const refined = await refineSection('skills', originalText, customPrompt);
                const refinedHtml = sanitizeSummaryHTML(convertMarkdownBoldToHTML(refined));
                setAiBusy(false);
                if ((getSkillsPlainText() || getPlainTextFromHTML(cvData.skills || '')) !== originalText) throw new Error(AI_CHANGED_WHILE_WORKING);
                if (getPlainTextFromHTML(refinedHtml) === originalText) return showToast('Your skills already pass every check: no changes needed');
                const approved = await openAiPreviewModal({ title: 'Apply AI changes to Skills?', before: originalText, after: getPlainTextFromHTML(refinedHtml), notes: { tips: lastAiTips } });
                if (!approved) {
                    showToast('AI changes discarded');
                    return;
                }
                cvData.skills = refinedHtml;
                setSkillsEditorValue(cvData.skills);
                updateCV();
                showToast('Skills refined');
            } catch (e) {
                showAiError(e.aiTitle || 'AI could not finish', e.message);
            } finally {
                setAiBusy(false);
            }
        }

        // The student's non-empty lines, as HTML (to keep) and as text (to send).
        function aiSourceLines(items) {
            const html = (Array.isArray(items) ? items : []).filter(item => getPlainTextFromHTML(item));
            return { html, text: html.map(item => getPlainTextFromHTML(item)) };
        }

        function aiRefinedLines(refined, originalsHtml, sectionType) {
            const lines = String(refined || '').split('\n').map(line => line.trim()).filter(line => getPlainTextFromHTML(line));
            // Same count → line j replaces line j (and keeps the student's formatting if unchanged).
            if (lines.length === originalsHtml.length) return lines.map((line, j) => aiKeepOrReplace(line, originalsHtml[j], sectionType, false));
            return lines.map(line => aiLineToHtml(line, sectionType, false));
        }

        async function aiRefineExperience(index) {
            try {
                if (!cvData.experience || !cvData.experience[index]) throw new Error('Experience not found');
                const source = aiSourceLines(cvData.experience[index].bullets);
                if (!source.text.length) throw aiNeedsInput('Add a few points about this role first, then use AI.');
                const customPrompt = await getCustomPrompt('Experience');
                if (customPrompt === null) return;
                setAiBusy(true, 'Improving these points and checking each one…');
                const refined = await refineSection('experience_bullets', source.text.join('\n'), customPrompt, { sectionIndex: index });
                const refinedLines = aiRefinedLines(refined, source.html, 'experience');
                setAiBusy(false);
                if (JSON.stringify(aiSourceLines(cvData.experience[index]?.bullets).text) !== JSON.stringify(source.text)) throw new Error(AI_CHANGED_WHILE_WORKING);
                if (JSON.stringify(refinedLines.map(line => getPlainTextFromHTML(line))) === JSON.stringify(source.text)) return showToast('These points already pass every check: no changes needed');
                const approved = await openAiPreviewModal({
                    title: 'Apply AI changes to Experience?',
                    before: listToPreviewText(source.text),
                    after: listToPreviewText(refinedLines.map(line => getPlainTextFromHTML(line))),
                    notes: { tips: lastAiTips }
                });
                if (!approved) {
                    showToast('AI changes discarded');
                    return;
                }
                cvData.experience[index].bullets = refinedLines;
                renderExpInputs();
                postToFrame();
                showToast('Experience refined');
            } catch (e) {
                showAiError(e.aiTitle || 'AI could not finish', e.message);
            } finally {
                setAiBusy(false);
            }
        }

        async function aiRefineProjects() {
            try {
                if (!cvData.projects || !cvData.projects.length) throw aiNeedsInput('Add a project with a few points first, then use AI.');
                const customPrompt = await getCustomPrompt('Projects');
                if (customPrompt === null) return;
                setAiBusy(true, 'Improving your project points and checking each one…');
                const beforePreview = [];
                const afterPreview = [];
                const pending = new Map();
                const tips = [];
                // All projects or none: if one fails, the error stops here and nothing is applied.
                for (let i = 0; i < cvData.projects.length; i++) {
                    const proj = cvData.projects[i];
                    const source = aiSourceLines(proj.bullets);
                    if (!source.text.length) continue;
                    const refined = await refineSection('project_bullets', source.text.join('\n'), customPrompt, { sectionIndex: i });
                    const refinedLines = aiRefinedLines(refined, source.html, 'projects');
                    const heading = getPlainTextFromHTML(proj.title || '') || `Project ${i + 1}`;
                    beforePreview.push(`${heading}\n${listToPreviewText(source.text)}`);
                    afterPreview.push(`${heading}\n${listToPreviewText(refinedLines.map(line => getPlainTextFromHTML(line)))}`);
                    pending.set(i, refinedLines);
                    tips.push(...lastAiTips);
                }
                setAiBusy(false);
                if (!pending.size) throw aiNeedsInput('Add a few points to a project first, then use AI.');
                if (beforePreview.join('\n\n') !== cvData.projects.map((proj, i) => pending.has(i) ? `${getPlainTextFromHTML(proj.title || '') || `Project ${i + 1}`}\n${listToPreviewText(aiSourceLines(proj.bullets).text)}` : null).filter(Boolean).join('\n\n')) throw new Error(AI_CHANGED_WHILE_WORKING);
                if (beforePreview.join('\n\n') === afterPreview.join('\n\n')) return showToast('Your project points already pass every check: no changes needed');
                const approved = await openAiPreviewModal({
                    title: 'Apply AI changes to Projects?',
                    before: beforePreview.join('\n\n'),
                    after: afterPreview.join('\n\n'),
                    notes: { tips }
                });
                if (!approved) {
                    showToast('AI changes discarded');
                    return;
                }
                pending.forEach((lines, i) => { if (cvData.projects[i]) cvData.projects[i].bullets = lines; });
                renderProjInputs();
                postToFrame();
                showToast('Projects refined');
            } catch (e) {
                showAiError(e.aiTitle || 'AI could not finish', e.message);
            } finally {
                setAiBusy(false);
            }
        }

        async function aiRefineList(key, fieldType, sectionLabel, containerId, itemLabel) {
            try {
                const source = aiSourceLines(cvData[key]);
                if (!source.text.length) throw aiNeedsInput(`Add your ${sectionLabel.toLowerCase()} first, one per line, then use AI.`);
                const customPrompt = await getCustomPrompt(sectionLabel);
                if (customPrompt === null) return;
                setAiBusy(true, `Improving your ${sectionLabel.toLowerCase()} and checking each line…`);
                const refined = await refineSection(fieldType, source.text.join('\n'), customPrompt);
                const refinedItems = aiRefinedLines(refined, source.html, fieldType);
                setAiBusy(false);
                if (JSON.stringify(aiSourceLines(cvData[key]).text) !== JSON.stringify(source.text)) throw new Error(AI_CHANGED_WHILE_WORKING);
                if (JSON.stringify(refinedItems.map(line => getPlainTextFromHTML(line))) === JSON.stringify(source.text)) return showToast(`Your ${sectionLabel.toLowerCase()} already pass every check: no changes needed`);
                const approved = await openAiPreviewModal({
                    title: `Apply AI changes to ${sectionLabel}?`,
                    before: listToPreviewText(source.text),
                    after: listToPreviewText(refinedItems.map(line => getPlainTextFromHTML(line))),
                    notes: { tips: lastAiTips }
                });
                if (!approved) {
                    showToast('AI changes discarded');
                    return;
                }
                cvData[key] = refinedItems;
                renderListInputs(key, containerId, itemLabel);
                postToFrame();
                showToast(`${sectionLabel} refined`);
            } catch (e) {
                showAiError(e.aiTitle || 'AI could not finish', e.message);
            } finally {
                setAiBusy(false);
            }
        }

        function aiRefineAchievements() { return aiRefineList('achievements', 'achievements', 'Achievements', 'ach-container', 'Achievement'); }
        function aiRefineLeadership() { return aiRefineList('leadership', 'leadership', 'Leadership', 'lead-container', 'Leadership Role'); }
        function aiRefineInterests() { return aiRefineList('interests', 'interests', 'Interests', 'int-container', 'Interest'); }

        // Puts a checked /enhance answer into a copy of the CV. Anything missing → throws, and nothing changes.
        function applyEnhancedCv(base, data) {
            const next = JSON.parse(JSON.stringify(base));
            const drafted = [];
            const missing = what => { throw new Error(`The AI answer was missing ${what}, so nothing was changed. Please try again.`); };
            const text = value => getPlainTextFromHTML(value || '');
            if (!data || typeof data !== 'object') missing('your CV');

            if (typeof data.summary === 'string' && text(data.summary)) next.summary = aiKeepOrReplace(data.summary, base.summary || '', 'summary');
            else if (text(base.summary)) missing('your summary');

            // The Worker answers every role, project and list by position; each line the student wrote must come back.
            const exps = Array.isArray(next.experience) ? next.experience : [];
            if (exps.length && (!Array.isArray(data.experience) || data.experience.length !== exps.length)) missing('part of your experience');
            exps.forEach((exp, i) => {
                const got = data.experience?.[i];
                const source = aiSourceLines(exp?.bullets);
                const lines = (Array.isArray(got?.bullets) ? got.bullets : []).filter(line => text(line));
                const where = [text(exp?.role), text(exp?.company)].filter(Boolean).join(', ') || `Experience ${i + 1}`;
                if (source.text.length) {
                    if (lines.length !== source.text.length) missing(`points for ${where}`);
                    exp.bullets = lines.map((line, j) => aiKeepOrReplace(line, source.html[j], 'experience'));
                } else if (got?.drafted) {
                    if (!lines.length) missing(`points for ${where}`);
                    exp.bullets = lines.map(line => aiLineToHtml(line, 'experience'));
                    drafted.push(where);
                }
            });

            const projs = Array.isArray(next.projects) ? next.projects : [];
            if (projs.length && (!Array.isArray(data.projects) || data.projects.length !== projs.length)) missing('part of your projects');
            projs.forEach((proj, i) => {
                const where = text(proj?.title) || `Project ${i + 1}`;
                const hasLines = text(proj?.description) || aiSourceLines(proj?.bullets).text.length;
                const got = data.projects?.[i];
                if (!got || typeof got !== 'object') {
                    if (hasLines) missing(`points for ${where}`);
                    return;
                }
                if (text(proj?.description)) {
                    if (!text(got.description)) missing(`the description of ${where}`);
                    proj.description = aiKeepOrReplace(got.description, proj.description, 'projects');
                }
                const source = aiSourceLines(proj?.bullets);
                if (source.text.length) {
                    const lines = (Array.isArray(got.bullets) ? got.bullets : []).filter(line => text(line));
                    if (lines.length !== source.text.length) missing(`points for ${where}`);
                    proj.bullets = lines.map((line, j) => aiKeepOrReplace(line, source.html[j], 'projects'));
                }
            });

            [['achievements', 'your achievements'], ['leadership', 'your leadership points'], ['interests', 'your interests']].forEach(([key, label]) => {
                const source = aiSourceLines(base[key]);
                if (!source.text.length) return;
                const lines = (Array.isArray(data[key]) ? data[key] : []).filter(line => text(line));
                if (lines.length !== source.text.length) missing(label);
                next[key] = lines.map((line, j) => aiKeepOrReplace(line, source.html[j], key));
            });

            if (typeof data.skills === 'string' && text(data.skills)) next.skills = aiKeepOrReplace(data.skills, base.skills || '', 'skills');
            else if (text(base.skills)) missing('your skills');

            return { next, drafted };
        }

        async function generateAI() {
            if (!requireLogin('AI Enhance')) return;
            const context = aiCvContext(cvData);
            const hasContent = context.summary || context.skills || context.education.some(e => e.degree || e.institute)
                || context.experience.some(e => e.bullets.length || e.role || e.company) || context.projects.some(p => p.description || p.bullets.length)
                || context.certifications.length || context.achievements.length || context.leadership.length || context.interests.length;
            if (!hasContent) return showAiError('Add some details first', 'Add your education, experience or skills first, then run AI Enhance.');

            try {
                const customPrompt = await getCustomPrompt('AI Enhance');
                if (customPrompt === null) return;
                setAiBusy(true, 'Rewriting every line and checking each one: nothing invented, nothing dropped. This can take a minute or two.', 'AI is improving your whole CV');

                const res = await callCvWorker('/enhance', {
                    cv: context,
                    template_id: currentAiTemplateId(),
                    custom_prompt: currentAiPrompt(customPrompt)
                });
                if (!res.ok || !res.data) throw new Error(aiFailureMessage(res));
                if (JSON.stringify(aiCvContext(cvData)) !== JSON.stringify(context)) throw new Error(AI_CHANGED_WHILE_WORKING);

                const { next, drafted } = applyEnhancedCv(cvData, res.data);
                const beforePreview = buildAiEnhancePreview(cvData);
                const afterPreview = buildAiEnhancePreview(next);
                setAiBusy(false);
                if (beforePreview === afterPreview) {
                    showToast('Every line already passes the checks: no changes needed');
                    return;
                }

                const approved = await openAiPreviewModal({
                    title: 'Apply AI enhancement to your whole CV?',
                    before: beforePreview,
                    after: afterPreview,
                    notes: { check: aiCheckLine(res.quality), tips: res.tips }
                });
                if (!approved) {
                    showToast('AI changes discarded');
                    return;
                }

                // The CV as it was stays one tap away in History, even after more edits (Undo also works at once).
                try { createSnapshot('manual'); } catch (_) { /* history is a convenience, never a blocker */ }
                cvData = next;
                ensureCvDataShape();
                normalizeSectionOrder();
                renderEditor();
                updateProgress();
                postToFrame();
                showToast(drafted.length ? 'AI Enhancement applied: check the drafted points' : 'AI Enhancement applied! (Undo or History brings back the old version)');
            } catch (e) {
                showAiError('AI Enhance could not finish', e.message);
            } finally {
                setAiBusy(false);
            }
        }

        async function handleImageUpload(input) {
            if (!input.files[0]) return;
            if (!requireLogin('CV import')) { input.value = ''; return; }
            const overlay = document.querySelector('.loading-overlay');
            overlay.classList.add('active');

            try {
                const file = input.files[0];
                let images = [];

                if (file.type === 'application/pdf') {
                    const pdfjsLib = window.pdfjsLib;
                    if (!pdfjsLib) throw new Error('PDF.js library not loaded.');
                    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;

                    // Limit to first 3 pages to avoid payload issues
                    const maxPages = Math.min(pdf.numPages, 3);

                    for (let i = 1; i <= maxPages; i++) {
                        const page = await pdf.getPage(i);
                        const viewport = page.getViewport({ scale: 2 });
                        const canvas = document.createElement('canvas');
                        const context = canvas.getContext('2d');
                        canvas.width = viewport.width;
                        canvas.height = viewport.height;
                        await page.render({ canvasContext: context, viewport }).promise;
                        images.push(canvas.toDataURL('image/jpeg', 0.8).split(',')[1]);
                    }
                } else {
                    const base64 = await new Promise((r) => {
                        const reader = new FileReader();
                        reader.onload = () => r(reader.result.split(',')[1]);
                        reader.readAsDataURL(file);
                    });
                    images.push(base64);
                }

                const { response, noToken } = await cvWorkerFetch('/convert', { images: images });
                if (noToken) {
                    openTemplateLoginModal({ title: 'Log in to continue', text: 'Log in to your MSC account to import your CV.', returnHere: true });
                    return;
                }
                const res = await readCvWorkerJson(response);
                if (response.status === 401) {
                    openTemplateLoginModal({ title: 'Please log in again', text: 'Log in to your MSC account to import your CV.', relogin: true });
                    return;
                }
                if (!res) throw new Error(cvImportUnreadableMessage(response));
                if (res.ok && res.data) {
                    cvData = normalizeImportedPayload(res.data);
                    ensureCvDataShape();
                    normalizeSectionOrder();
                    parseLegacyContact(cvData.personal);
                    if (document.getElementById('inp-location') && !cvData.personal.location) {
                        cvData.personal.location = normalizeImportedString(document.getElementById('inp-location').value);
                    }

                    renderEditor();
                    updateProgress();
                    postToFrame();
                    createSnapshot('import');
                    showToast("CV Imported!");
                } else throw new Error(cvWorkerSentence(res) || 'The CV could not be read. Please try again.');
            } catch (e) {
                console.error(e);
                showNoticeModal("Import Failed", "Import failed: " + cvImportErrorText(e), true);
            } finally {
                overlay.classList.remove('active');
                input.value = '';
            }
        }

        // ---- Snapshot History (Local Storage) ----
        // The newest 10 versions, synced to the account (cv-builder/cv-sync.js). A new save pushes out the oldest.
        function loadHistory() {
            history = historySlot ? CV_SYNC.normaliseHistory(historySlot.get(), HISTORY_BYTES).items : [];
            renderHistory();
        }

        function commitHistory(next) {
            if (!historySlot) return;
            historySlot.set(next);
            history = CV_SYNC.normaliseHistory(historySlot.get(), HISTORY_BYTES).items;
        }

        function createSnapshot(source) {
            const snapshot = {
                id: Date.now(),
                at: new Date().toISOString(),
                source,
                title: normalizeImportedString(cvData.personal.name || '') || 'Untitled CV',
                data: JSON.parse(JSON.stringify(cvData))
            };
            // The photo is not versioned: leaving it out keeps all 10 saved versions inside the size limit.
            if (snapshot.data.personal) delete snapshot.data.personal.photo;
            commitHistory(CV_SYNC.withVersion(historySlot ? historySlot.get() : {}, snapshot, HISTORY_BYTES));
            renderHistory();
        }

        function renderHistory() {
            const list = document.getElementById('history-list');
            if (!list) return;

            if (!history.length) {
                list.innerHTML = '<div class="history-empty">Snapshots will appear here as you edit.</div>';
                return;
            }

            list.innerHTML = history.map(s => {
                const d = new Date(s.at);
                const label = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
                    ' · ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
                const safeTitle = (normalizeImportedString(s.title || '') || 'Untitled CV')
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;');
                return `<div class="history-card" data-id="${s.id}" role="button" tabindex="0">
                            <div class="history-main">
                                <div class="history-title">${safeTitle}</div>
                                <div class="history-meta">${label}</div>
                            </div>
                            <button type="button" class="history-delete" data-id="${s.id}" title="Delete this version">×</button>
                        </div>`;
            }).join('');
        }

        function deleteSnapshot(id) {
            const before = history.length;
            if (history.some(h => h.id === id)) {
                commitHistory(CV_SYNC.withoutVersion(historySlot ? historySlot.get() : {}, id));
            }
            if (history.length !== before) {
                renderHistory();
                showToast('Snapshot deleted');
            }
        }

        document.addEventListener('click', (e) => {
            const deleteBtn = e.target.closest('.history-delete');
            if (deleteBtn) {
                const id = Number(deleteBtn.dataset.id);
                if (!isNaN(id)) deleteSnapshot(id);
                return;
            }

            const card = e.target.closest('.history-card');
            if (!card) return;
            const id = Number(card.dataset.id);
            const snap = history.find(h => h.id === id);
            if (!snap) return;

            const currentPhoto = getCvPhoto();
            cvData = JSON.parse(JSON.stringify(snap.data));
            ensureCvDataShape();
            // Saved versions carry no photo; restoring one keeps the photo the student has now.
            if (currentPhoto && !cvData.personal.photo) cvData.personal.photo = currentPhoto;
            renderEditor();
            updateProgress();
            postToFrame();
            resetEditorScrollToTop();
            showToast('Snapshot loaded');
        });

        // ---- Resizable Columns ----
        function initResizeHandle() {
            const handle = document.getElementById('resize-handle');
            const editor = document.querySelector('.editor');
            if (!handle || !editor) return;

            let startX = 0;
            let startWidth = 0;
            const minWidth = 360;
            const maxWidth = 860;

            const onMove = (event) => {
                const clientX = event.touches ? event.touches[0].clientX : event.clientX;
                const dx = clientX - startX;
                let newWidth = startWidth + dx;
                if (newWidth < minWidth) newWidth = minWidth;
                if (newWidth > maxWidth) newWidth = maxWidth;
                editor.style.width = newWidth + 'px';
                editor.style.flex = `0 0 ${newWidth}px`;
                if (event.cancelable) event.preventDefault();
            };

            const stop = () => {
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('touchmove', onMove);
                document.removeEventListener('mouseup', stop);
                document.removeEventListener('touchend', stop);
            };

            const start = (event) => {
                const clientX = event.touches ? event.touches[0].clientX : event.clientX;
                startX = clientX;
                startWidth = editor.getBoundingClientRect().width;
                document.addEventListener('mousemove', onMove);
                document.addEventListener('touchmove', onMove, { passive: false });
                document.addEventListener('mouseup', stop);
                document.addEventListener('touchend', stop);
                if (event.cancelable) event.preventDefault();
            };

            handle.addEventListener('mousedown', start);
            handle.addEventListener('touchstart', start, { passive: false });
        }

        // ========== GUIDED WALKTHROUGH TOUR ==========
        function startTour() {
            const isMobile = window.innerWidth <= 768;
            
            // Build steps dynamically based on device
            const steps = [
                {
                    popover: {
                        title: '👋 Welcome!',
                        description: 'Let\'s take a quick tour to help you create your professional resume.',
                        side: 'center',
                        align: 'center'
                    }
                },
                {
                    element: '.editor-content',
                    popover: {
                        title: '✏️ Edit Your Details',
                        description: 'Fill in your information here. Tap sections to expand and edit all core and custom sections.',
                        side: isMobile ? 'bottom' : 'right',
                        align: 'start'
                    }
                },
                {
                    element: 'button[onclick="triggerImport()"]',
                    popover: {
                        title: '📄 Import Resume',
                        description: 'Already have a CV? Upload an image or PDF to auto-fill using AI.',
                        side: 'bottom',
                        align: 'center'
                    }
                }
            ];
            
            // Preview step - different for mobile vs desktop
            if (isMobile) {
                steps.push({
                    element: '.nav-tab[onclick="switchTab(\'preview\')"]',
                    popover: {
                        title: '👀 Live Preview',
                        description: 'Tap Preview to see your CV live. Template, Layout reorder, and Undo/Redo controls are available there.',
                        side: 'top',
                        align: 'center'
                    }
                });
            } else {
                steps.push({
                    element: '.preview-wrapper',
                    popover: {
                        title: '👀 Live Preview',
                        description: 'See your changes instantly! This is exactly how your CV will look when exported.',
                        side: 'left',
                        align: 'center'
                    }
                });
            }
            
            // Template step - different for mobile
            if (isMobile) {
                steps.push({
                    element: '.nav-tab[onclick="switchTab(\'preview\')"]',
                    popover: {
                        title: '🎨 Choose Template',
                        description: 'In Preview, open Template to browse fully supported designs which you can customize to your needs.',
                        side: 'top',
                        align: 'center'
                    }
                });
            } else {
                steps.push({
                    element: '.template-floater',
                    popover: {
                        title: '🎨 Choose Template',
                        description: 'Browse through all templates and customize the color theme to your liking.',
                        side: 'bottom',
                        align: 'center'
                    }
                });
                steps.push({
                    element: 'button[onclick="toggleReorderDrawer(true)"]',
                    popover: {
                        title: 'Reorder Sections',
                        description: 'Use Layout Reorder to move sections up/down. Your order updates instantly in preview.',
                        side: 'bottom',
                        align: 'center'
                    }
                });
                steps.push({
                    element: '#btn-undo',
                    popover: {
                        title: 'Undo / Redo',
                        description: 'Undo or redo any change globally, including AI enhance, imports, edits, and section order changes.',
                        side: 'bottom',
                        align: 'center'
                    }
                });
            }
            
            // AI Review
            if (isMobile) {
                steps.push({
                    element: '.nav-tab[onclick="switchTab(\'reviewer\')"]',
                    popover: {
                        title: '🤖 AI Review',
                        description: 'Tap Review to get instant AI feedback and score!',
                        side: 'top',
                        align: 'center'
                    }
                });
            } else {
                steps.push({
                    element: 'button[onclick="startReviewFromPreview()"]',
                    popover: {
                        title: '🤖 AI Review',
                        description: 'Get instant AI feedback and suggestions to improve your resume.',
                        side: 'bottom',
                        align: 'center'
                    }
                });
            }
            
            // Download
            steps.push({
                element: 'label.dropdown-trigger',
                popover: {
                    title: '📥 Download',
                    description: 'Choose PDF or DOCX from this dropdown to export your CV.',
                    side: 'bottom',
                    align: 'center'
                }
            });
            
            const driverObj = window.driver.js.driver({
                showProgress: true,
                animate: true,
                allowClose: true,
                overlayClickNext: false,
                stagePadding: 10,
                stageRadius: 12,
                popoverClass: 'cv-tour-popover',
                overlayColor: 'rgba(15, 23, 42, 0.75)',
                progressText: '{{current}} of {{total}}',
                nextBtnText: 'Next →',
                prevBtnText: '← Back',
                doneBtnText: 'Done ✓',
                steps: steps,
                onDestroyStarted: () => {
                    localStorage.setItem('cv_tour_completed', 'true');
                    driverObj.destroy();
                }
            });
            
            driverObj.drive();
        }

        // Auto-start tour for first-time visitors
        document.addEventListener('DOMContentLoaded', function() {
            setTimeout(() => {
                // Don't collide with the landing login prompt shown to logged-out users.
                const loginOpen = document.getElementById('template-login-overlay')?.classList.contains('active');
                if (!localStorage.getItem('cv_tour_completed') && !loginOpen && !IS_ARTICLESHIP_MODE) {
                    startTour();
                }
            }, 1200); // Delay to ensure page is fully loaded
        });

