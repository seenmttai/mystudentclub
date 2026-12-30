        // Constants & Data
        const CA_SKILLS = ["Statutory Audit", "Tax Audit", "Internal Audit", "GST", "TDS", "Ind AS", "Excel", "Tally", "SAP", "Bank Audit"];
        const CA_DEGREES = ["CA Final", "CA Intermediate", "B.Com", "Class XII", "Class X"];
        const AUDIT_VERBS = ["Executed", "Analyzed", "Prepared", "Reviewed", "Led", "Verified"];
        const BASE_SECTION_ORDER = ['summary', 'education', 'experience', 'projects', 'certifications', 'achievements', 'leadership', 'interests', 'skills'];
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
                // The mobile builder has no template paywall: every design is open.
                isLocked: () => false,
                accessChecked: () => true,
                gallery: () => (window.MSCArticleship?.templates || []).filter(template => template.kind === 'gallery'),
                openTemplates: () => toggleTemplateSidebar(true),
                closeTemplates: () => toggleTemplateSidebar(false),
                renderCards: () => renderTemplateCards(),
                syncName: () => syncCurrentTemplateName(),
                setFont: key => { cvData.themeFont = String(key || ''); postToFrame(); },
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
            customSections: [],
            sectionOrder: [...BASE_SECTION_ORDER],
            tableSettings: getDefaultTableSettings(),
            sectionLabels: {},
            sectionTitles: {},
            sectionGroups: {}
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
                    role: "Article Trainee",
                    company: "Firm Name",
                    dates: "Aug 2024 - Present",
                    category: "GST & Compliance",
                    bullets: [
                        "Handled preparation and filing of GSTR-1 and GSTR-3B for multi-industry clients with timely compliance.",
                        "Performed monthly ITC reconciliations and maintained inward/outward registers for GSTR-9 and GSTR-9C readiness.",
                        "Supported GST departmental audits with documentation, reconciliations, and notice tracking."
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

        // The mobile page has no Supabase client of its own. A signed-in student gets the site's shared client (the same
        // one the other mobile pages use, with the session the app or browser already holds); a signed-out one loads nothing.
        async function whenSyncClient(timeoutMs) {
            if (syncClient()) return syncClient();
            if (!CV_SYNC.sessionUserId()) return null;
            try {
                await Promise.race([
                    loadAssets([{ type: 'script', src: '/scripts/supabase.js' }, { type: 'script', src: '/scripts/supabase-init.js' }]),
                    new Promise((resolve, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs))
                ]);
                if (typeof window.getSupabaseClient === 'function') return window.getSupabaseClient();
            } catch (_) { /* the device copy keeps working */ }
            return syncClient();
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
        function startBuilder() {
            if ('scrollRestoration' in window.history) {
                window.history.scrollRestoration = 'manual';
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
            if (window.resolveTemplateFile && cvData.templateFile) cvData.templateFile = window.resolveTemplateFile(cvData.templateFile);
            cvData = CV_MODE_API.normaliseDraft(CV_MODE, cvData, {
                normal: Array.from(document.querySelectorAll('#template-select option')).map(option => option.value),
                articleship: (window.MSCArticleship?.templates || []).map(template => template.file),
                articleshipDefault: window.MSCArticleship?.getTemplate('articleship-layout-classic') ? 'articleship-layout-classic' : undefined
            });
            initializeArticleshipTemplates();
            const initialSelect = document.getElementById('template-select');
            const rawInitialTemplate = cvData.templateFile || initialSelect?.value || 'classic.html';
            const initialTemplate = window.resolveTemplateFile ? window.resolveTemplateFile(rawInitialTemplate) : rawInitialTemplate;
            cvData.templateFile = Array.from(initialSelect?.options || []).some(option => option.value === initialTemplate) ? initialTemplate : 'classic.html';
            if (initialSelect) initialSelect.value = cvData.templateFile;
            const initialFrame = document.getElementById('cv-frame');
            if (initialFrame) initialFrame.src = getTemplateRenderFile(cvData.templateFile);
            syncCurrentTemplateName();
            ensureCvDataShape();
            normalizeSectionOrder();
            loadHistory();

            if (localStorage.getItem('import_cv_images') || window.location.search.includes('import=reviewer')) {
                handleReviewerImport();
            }

            initSummaryEditor();
            initSkillsEditor();
            renderEditor();
            updateArticleshipEditor();
            renderCustomSectionEditors();
            updateProgress();
            initializeUndoRedoHistory();
            initUndoRedoShortcuts();
            updateUndoRedoControls();

            const frame = document.getElementById('cv-frame');
            if (frame) {
                frame.onload = () => setTimeout(postToFrame, 300);
                // Listen for frame saying it's ready (fix for white screen on reload)
                window.addEventListener('message', (e) => {
                    if (e.data && e.data.type === 'cv-frame-ready') {
                        postToFrame();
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
                    if (entry && entry.host && entry.host.parentNode) entry.host.parentNode.removeChild(entry.host);
                    inlineRichEditors.delete(key);
                }
            });
        }

        function initInlineRichEditor(textarea, editorKey, onChange, options = {}) {
            if (!textarea || typeof Quill === 'undefined') return;
            if (inlineRichEditors.has(editorKey)) return;
            const allowOrderedList = options.allowOrderedList !== false;

            const host = document.createElement('div');
            host.className = 'summary-rich-editor inline-rich-editor';
            textarea.parentNode.insertBefore(host, textarea);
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

            let isSyncing = true;
            quill.clipboard.dangerouslyPasteHTML(sanitizeSummaryHTML(textarea.value || ''));
            isSyncing = false;

            quill.on('text-change', () => {
                if (isSyncing) return;
                const sanitized = sanitizeSummaryHTML(quill.root.innerHTML);
                textarea.value = sanitized;
                if (typeof onChange === 'function') onChange(sanitized);
            });

            inlineRichEditors.set(editorKey, { textarea, quill, host });
        }

        function initSectionInlineRichEditors() {
            cleanupInlineRichEditors();

            document.querySelectorAll('textarea[data-rich-list-key][data-rich-list-index]').forEach((textarea) => {
                const key = textarea.getAttribute('data-rich-list-key');
                const idx = Number(textarea.getAttribute('data-rich-list-index'));
                if (!key || Number.isNaN(idx)) return;
                initInlineRichEditor(textarea, `list:${key}:${idx}`, (value) => updateListItem(key, idx, value), { allowOrderedList: false });
            });

            document.querySelectorAll('textarea[data-rich-custom-id][data-rich-custom-index]').forEach((textarea) => {
                const id = textarea.getAttribute('data-rich-custom-id');
                const idx = Number(textarea.getAttribute('data-rich-custom-index'));
                if (!id || Number.isNaN(idx)) return;
                initInlineRichEditor(textarea, `custom:${id}:${idx}`, (value) => updateCustomSectionItem(id, idx, value), { allowOrderedList: false });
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
                .replace(/\u00a0/g, ' ')
                .replace(/\s+/g, ' ')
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
                    institute: normalizeImportedString(item?.institute || item?.institution || ''),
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
                    category: normalizeCategoryHTML(htmlToMultilineText(item?.category || '')),
                    bullets: applyBoldToBulletList(item?.bullets || [], 'experience'),
                    mergedWithPrevious: !!item?.mergedWithPrevious && index > 0,
                    titleMergedWithPrevious: !!item?.titleMergedWithPrevious && index > 0 && !item?.mergedWithPrevious
                })).filter(item => Object.values(item).some(v => Array.isArray(v) ? v.length : normalizeImportedString(getPlainTextFromHTML(v))));
            }

            if (Array.isArray(incoming.projects)) {
                normalized.projects = incoming.projects.map(item => ({
                    title: normalizeImportedString(item?.title || ''),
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
                    customSections: [],
                    sectionOrder: [...BASE_SECTION_ORDER],
                    tableSettings: getDefaultTableSettings(),
                    sectionLabels: {},
                    sectionTitles: {},
                    sectionGroups: {}
                };
            }
            if (!cvData.personal) cvData.personal = { name: "", tagline: "", contact: "", phone: "", email: "", linkedin: "", location: "", socialLinks: [] };
            if (!Array.isArray(cvData.personal.socialLinks)) cvData.personal.socialLinks = [];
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
            cvData.personal.name = normalizeImportedString(cvData.personal.name || '');
            cvData.personal.tagline = normalizeImportedString(cvData.personal.tagline || '');
            cvData.personal.contact = normalizeImportedString(cvData.personal.contact || '');
            cvData.personal.phone = normalizeImportedString(cvData.personal.phone || '');
            cvData.personal.email = normalizeImportedString(cvData.personal.email || '');
            cvData.personal.linkedin = normalizeImportedString(cvData.personal.linkedin || '');
            cvData.personal.location = normalizeImportedString(cvData.personal.location || '');
            cvData.education = cvData.education.map(item => {
                const entry = item && typeof item === 'object' ? item : {};
                return {
                    ...entry,
                    degree: normalizeImportedString(entry.degree || ''),
                    institute: normalizeImportedString(entry.institute || entry.institution || ''),
                    year: normalizeImportedString(entry.year || ''),
                    marks: normalizeImportedString(entry.marks || ''),
                    remarks: normalizeImportedString(entry.remarks || '')
                };
            });
            cvData.experience = cvData.experience.map((item, index) => {
                const entry = item && typeof item === 'object' ? item : {};
                return {
                    ...entry,
                    role: normalizeImportedString(entry.role || ''),
                    company: normalizeImportedString(entry.company || ''),
                    dates: normalizeImportedString(entry.dates || ''),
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

        function getSelectedTemplateFile() {
            return document.getElementById('template-select')?.value || 'classic.html';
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
            const rawTemplate = state.templateFile || 'classic.html';
            const targetTemplate = window.resolveTemplateFile ? window.resolveTemplateFile(rawTemplate) : rawTemplate;
            if (select) select.value = targetTemplate;
            syncCurrentTemplateName();

            renderEditor();
            updateProgress();
            setEditorScrollTop(preservedScrollTop);

            const frame = document.getElementById('cv-frame');
            const renderFile = getTemplateRenderFile(targetTemplate);
            cvData.templateFile = targetTemplate;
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
                toggleReviewer(false);
                document.body.className = 'view-reviewer';
                document.querySelectorAll('.nav-tab').forEach(el => el.classList.remove('active'));
                const navTabs = document.querySelectorAll('.nav-tab');
                if (navTabs[1]) navTabs[1].classList.add('active');

                if (typeof postToFrame === 'function') {
                    postToFrame();
                }

                const triggerReview = () => {
                    if (window.cvReviewerEmbedded && typeof window.cvReviewerEmbedded.openReview === 'function') {
                        window.cvReviewerEmbedded.openReview();
                        return true;
                    }
                    return false;
                };

                if (!triggerReview()) {
                    const loadingSection = document.getElementById('reviewerLoading');
                    if (loadingSection) loadingSection.style.display = 'block';
                    let attempts = 0;
                    const interval = setInterval(() => {
                        attempts++;
                        if (triggerReview() || attempts > 60) {
                            clearInterval(interval);
                        }
                    }, 50);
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
        window.switchTab = switchTab;

        function toggleReviewer(show) {
            const overlay = document.getElementById('reviewer-overlay');
            if (overlay) {
                if (show) overlay.classList.add('active');
                else overlay.classList.remove('active');
            }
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
                            <label class="table-format-label">
                                <input type="checkbox" ${config?.visible === false ? '' : 'checked'} onchange="toggleEducationColumnVisibility('${key}', this.checked)">
                                <span>${meta.label}</span>
                            </label>
                        </div>
                        <div class="table-format-controls">
                            <input class="table-format-range" type="range" min="${meta.min}" max="${meta.max}" value="${width}" ${disabledAttr}
                                oninput="updateEducationColumnWidth('${key}', this.value, true)" onchange="updateEducationColumnWidth('${key}', this.value)">
                            <input class="table-format-number" type="number" min="${meta.min}" max="${meta.max}" value="${width}" ${disabledAttr}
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
                        <label>Key Points (Bullets)</label>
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
            cvData.education.forEach((edu, index) => {
                const div = document.createElement('div');
                div.className = 'list-item';
                div.innerHTML = `
                    <div class="item-actions">
                        <div class="action-btn" onclick="moveEdu(${index}, -1)">▲</div>
                        <div class="action-btn" onclick="moveEdu(${index}, 1)">▼</div>
                        <div class="action-btn delete" onclick="removeEdu(${index})">×</div>
                    </div>
                    <div class="form-group">
                        <label>Degree / Exam</label>
                        <div class="chip-container" style="margin-bottom:6px">
                            ${CA_DEGREES.map(d => `<span class="chip" onclick="updateEdu(${index}, 'degree', '${d}')">${d}</span>`).join('')}
                        </div>
                        <input class="form-control" value="${escapeHtml(edu.degree)}" oninput="updateEdu(${index}, 'degree', this.value)" placeholder="e.g. CA Intermediate">
                    </div>
                    <div class="form-group">
                        <label>Institute / Board</label>
                        <input class="form-control" value="${escapeHtml(edu.institute)}" oninput="updateEdu(${index}, 'institute', this.value)" placeholder="e.g. ICAI">
                    </div>
                    <div style="display:flex; gap:10px;">
                        <div class="form-group" style="flex:1">
                            <label>Year</label>
                            <input class="form-control" value="${escapeHtml(edu.year)}" oninput="updateEdu(${index}, 'year', this.value)" placeholder="2023">
                        </div>
                        <div class="form-group" style="flex:1">
                            <label>Marks / Grade</label>
                            <input class="form-control" value="${escapeHtml(edu.marks)}" oninput="updateEdu(${index}, 'marks', this.value)" placeholder="65%">
                        </div>
                    </div>
                    <div class="form-group" style="margin-bottom:0">
                        <label>Remarks</label>
                        <input class="form-control" value="${escapeHtml(edu.remarks)}" oninput="updateEdu(${index}, 'remarks', this.value)" placeholder="Optional (e.g. AIR 50)">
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
                    ? 'Show this title again'
                    : (canTitleMergeWithPrevious ? 'Reuse the previous title but keep a separate subsection' : 'First stint cannot title-merge backward');
                const titleMergeStyle = !isTitleMergedChild && !canTitleMergeWithPrevious ? 'opacity:.35;pointer-events:none;' : '';
                const titleMergeLabel = isTitleMergedChild ? 'Show Title' : 'Title Merge';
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
                        <label>Role</label>
                        <input class="form-control" value="${escapeHtml(exp.role)}" oninput="updateExp(${index}, 'role', this.value)" placeholder="e.g. Articled Assistant">
                    </div>
                    <div class="form-group">
                        <label>Firm / Company</label>
                        <input class="form-control" value="${escapeHtml(exp.company)}" oninput="updateExp(${index}, 'company', this.value)" placeholder="e.g. ABC & Associates">
                    </div>
                    <div class="form-group">
                        <label>Duration</label>
                        <input class="form-control" value="${escapeHtml(exp.dates)}" oninput="updateExp(${index}, 'dates', this.value)" placeholder="e.g. Jan 2023 - Present">
                    </div>
                    <div class="form-group" data-section="category">
                        <label>Department / Category (optional)</label>
                        <textarea class="form-control" style="min-height:78px" oninput="updateExp(${index}, 'category', this.value)" placeholder="Add one department/category per line&#10;e.g. Accounting&#10;Auditing & Assurance">${escapeHtml(htmlToMultilineText(exp.category || ''))}</textarea>
                    </div>
                    <div class="form-group" style="margin-bottom:0">
                        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
                            <label style="margin-bottom:0;">Key Responsibilities (Bullets)</label>
                            <button type="button" class="btn-mini" onclick="aiRefineExperience(${index})" title="AI refine these bullets">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M12 3l2.09 4.26L19 8l-3.5 3.4L16.18 17 12 14.8 7.82 17 9 11.4 5 8l4.91-.74L12 3z"></path>
                                </svg>
                                AI refine
                            </button>
                        </div>
                        <div class="chip-container" style="margin-bottom:6px">
                            ${AUDIT_VERBS.map(v => `<span class="chip" onclick="appendBullet(${index}, '${v} ')">${v}</span>`).join('')}
                        </div>
                        <textarea id="exp-bullets-${index}" class="form-control" data-rich-exp-index="${index}" oninput="updateExp(${index}, 'bullets', this.value)" placeholder="Add bullet points with formatting">${escapeHtml(bulletsToRichHTML(exp.bullets || []))}</textarea>
                    </div>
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
                        <label>Project Title</label>
                        <input class="form-control" value="${escapeHtml(proj.title)}" oninput="updateProj(${index}, 'title', this.value)" placeholder="e.g. Parag Milk Foods Ltd">
                    </div>
                    <div class="form-group">
                        <label>Description</label>
                        <input class="form-control" value="${escapeHtml(proj.description)}" oninput="updateProj(${index}, 'description', this.value)" placeholder="e.g. Valued a leading dairy company">
                    </div>
                    <div class="form-group" style="margin-bottom:0">
                        <label>Key Points (Bullets)</label>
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
                        <label>Certification Name/ Bullet Point</label>
                        <input class="form-control" value="${escapeHtml(cert.name)}" oninput="updateCert(${index}, 'name', this.value)" placeholder="e.g. Power BI Course/Cleared CFA Level 1 in first attempt ">
                    </div>
                    <div class="form-group" style="margin-bottom:0">
                        <label>Issuer / Date (optional)</label>
                        <input class="form-control" value="${escapeHtml(cert.issuer)}" oninput="updateCert(${index}, 'issuer', this.value)" placeholder="e.g. CFI/2024">
                    </div>
                `;
                container.appendChild(div);
            });
        }

        // Data Updates
        function updateCV() {
            parseLegacyContact(cvData.personal);
            cvData.personal.name = document.getElementById('inp-name').value;
            cvData.personal.tagline = document.getElementById('inp-tagline').value;
            // Keep legacy free-text contact blank now that separate fields are the source of truth.
            cvData.personal.phone = document.getElementById('inp-phone').value;
            cvData.personal.email = document.getElementById('inp-email').value;
            cvData.personal.linkedin = document.getElementById('inp-linkedin').value;
            cvData.personal.location = document.getElementById('inp-location').value;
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
            cvData.education[index][field] = value;
            postToFrame();
            if (document.activeElement.tagName !== 'INPUT') renderEduInputs(); // Re-render only if clicked chip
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
            cvData.education.push({ degree: "", institute: "", year: "", marks: "" });
            renderEduInputs();
            postToFrame();
        }
        function removeEdu(i) {
            if (confirm("Delete entry?")) { cvData.education.splice(i, 1); renderEduInputs(); postToFrame(); }
        }
        function moveEdu(i, dir) {
            if (i + dir < 0 || i + dir >= cvData.education.length) return;
            [cvData.education[i], cvData.education[i + dir]] = [cvData.education[i + dir], cvData.education[i]];
            renderEduInputs(); postToFrame();
        }

        function addExperience() {
            cvData.experience.push({ role: "", company: "", dates: "", category: "", bullets: [], mergedWithPrevious: false, titleMergedWithPrevious: false });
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
            section.title = value;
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
                    <summary>${escapeHtml(section.title || 'Custom Section')}</summary>
                    <div class="section-body">
                        <div class="form-group">
                            <label>Section Title</label>
                            <input type="text" class="form-control" value="${escapeHtml(section.title)}"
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
                                        <label>Key Points (Bullets)</label>
                                        <textarea class="form-control" style="min-height:60px" data-rich-custom-id="${section.id}" data-rich-custom-index="${index}"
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
        function renderInlineSectionReorderControls() {
            normalizeSectionOrder();
            document.querySelectorAll('.editor-content details[data-section]').forEach((details) => {
                const sectionId = details.getAttribute('data-section');
                if (!sectionId || sectionId === 'section-order' || sectionId === 'personal') return;

                const summary = details.querySelector(':scope > summary');
                if (!summary) return;

                summary.style.display = 'flex';
                summary.style.alignItems = 'center';
                summary.style.gap = '8px';

                let controls = summary.querySelector('.section-reorder-controls');
                if (!controls) {
                    controls = document.createElement('span');
                    controls.className = 'section-reorder-controls';
                    controls.style.marginLeft = 'auto';
                    controls.style.display = 'inline-flex';
                    controls.style.gap = '4px';
                    summary.appendChild(controls);
                }

                const index = cvData.sectionOrder.indexOf(sectionId);
                const canMoveUp = index > 0;
                const canMoveDown = index >= 0 && index < cvData.sectionOrder.length - 1;

                controls.innerHTML = `
                    <button type="button" class="section-reorder-btn" onclick="event.stopPropagation(); moveSectionById('${sectionId}', -1)" ${canMoveUp ? '' : 'disabled'} title="Move Up">&#9650;</button>
                    <button type="button" class="section-reorder-btn" onclick="event.stopPropagation(); moveSectionById('${sectionId}', 1)" ${canMoveDown ? '' : 'disabled'} title="Move Down">&#9660;</button>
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
                            <label style="margin-bottom:0">${escapeHtml(getSectionLabel(sectionId))}</label>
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
        const TEMPLATES = [...(window.CV_TEMPLATE_CATALOG || [])];
        const templateSelect = document.getElementById('template-select');
        if (templateSelect && TEMPLATES.length) {
            const rawTemplate = templateSelect.value || 'classic.html';
            const currentTemplate = window.resolveTemplateFile ? window.resolveTemplateFile(rawTemplate) : rawTemplate;
            templateSelect.innerHTML = TEMPLATES
                .map(template => `<option value="${template.file}">${template.name}</option>`)
                .join('');
            templateSelect.value = TEMPLATES.some(template => template.file === currentTemplate)
                ? currentTemplate
                : TEMPLATES[0].file;
        }
        const TEMPLATE_COLOR_PRESETS = ['#2b2b2b', '#0f6cbd', '#155e95', '#1f8f63', '#c0392b', '#7b4db3'];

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
            if (!swatchHost || !picker || !text) return;

            const active = getThemeAccent();
            swatchHost.innerHTML = TEMPLATE_COLOR_PRESETS.map(color => `
                <button type="button" class="template-theme-swatch ${active === color.toUpperCase() ? 'active' : ''}" style="background:${color}" title="${color}" onclick="updateThemeAccent('${color}')"></button>
            `).join('');

            const fallbackColor = active || '#2F557F';
            picker.value = fallbackColor;
            text.value = active;
            if (chip) {
                chip.style.color = active || '#64748b';
                chip.style.borderColor = active ? `${active}33` : '#dbe3ef';
                chip.style.background = active ? `${active}14` : '#ffffff';
            }
        }

        function updateThemeAccent(value) {
            const normalized = normalizeHexColor(value);
            if (!normalized) return;
            cvData.themeAccent = normalized;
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
            renderThemeControls();
            postToFrame();
            renderTemplateCards();
        }

        function toggleTemplateSidebar(show) {
            const sidebar = document.getElementById('template-sidebar');
            const overlay = document.getElementById('template-sidebar-overlay');
            if (show) {
                sidebar.classList.add('open');
                overlay.classList.add('open');
                renderThemeControls();
                renderTemplateCards();
            } else {
                sidebar.classList.remove('open');
                overlay.classList.remove('open');
            }
        }

        // Bold Modern, Inset Frame and Clean Rule are the free templates; the export Worker exports any other template
        // only for an enrolled student. The list lives in scripts/program-access.js and must equal the Worker's.
        const FREE_TEMPLATES = window.MSCProgramAccess?.FREE_TEMPLATES || ['bold-modern.html', 'inset-frame.html', 'clean-rule.html'];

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
            const groupTitle = t => IS_ARTICLESHIP_MODE ? '' : (freeRank(t) < FREE_TEMPLATES.length ? 'Free templates' : 'Premium templates');
            let lastGroup = '';
            grid.innerHTML = templates.map(t => {
                const group = groupTitle(t);
                const heading = group && group !== lastGroup ? `<div class="template-group-title">${group}</div>` : '';
                lastGroup = group || lastGroup;
                return `${heading}
                <div class="template-card ${t.file === currentTemplate ? 'active' : ''}" onclick="selectTemplate('${t.file}', '${t.name}')">
                    <div class="template-card-preview">
                        <iframe data-src="${getTemplateRenderFile(t.file)}" data-template="${t.file}"></iframe>
                        <div class="template-loading" style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:12px;color:#9ca3af;">Loading...</div>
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

        function hasContentInList(list) {
            return (list || []).some(item => {
                if (typeof item === 'string') return !!item.trim();
                if (item && typeof item === 'object') {
                    return Object.values(item).some(value => typeof value === 'string' ? !!value.trim() : !!value);
                }
                return !!item;
            });
        }

        function hasUserEnteredData(data) {
            if (!data) return false;
            const p = data.personal || {};
            if ((p.name || '').trim()) return true;
            if ((p.tagline || '').trim()) return true;
            if ((p.contact || '').trim()) return true;
            if ((p.phone || '').trim()) return true;
            if ((p.email || '').trim()) return true;
            if ((p.linkedin || '').trim()) return true;
            if (Array.isArray(p.socialLinks) && p.socialLinks.some(link => (link.url || '').trim() || (link.label || '').trim())) return true;
            if (getPlainTextFromHTML(data.summary || '').trim()) return true;
            if ((data.skills || '').trim()) return true;
            if (hasContentInList(data.education)) return true;
            if (hasContentInList(data.experience)) return true;
            if (hasContentInList(data.projects)) return true;
            if (hasContentInList(data.certifications)) return true;
            if (hasContentInList(data.achievements)) return true;
            if (hasContentInList(data.interests)) return true;
            if (hasContentInList(data.leadership)) return true;
            if (Array.isArray(data.customSections) && data.customSections.some(s => (s.title || '').trim() || hasContentInList(s.items))) return true;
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
            const fromSource = Boolean(stageSource || useArticleshipDemo);
            payload.sectionTitles = fromSource ? (source.sectionTitles || {}) : (cvData.sectionTitles || {});
            payload.sectionGroups = fromSource ? (source.sectionGroups || {}) : (cvData.sectionGroups || {});
            payload.sectionLabels = fromSource ? (source.sectionLabels || {}) : (cvData.sectionLabels || {});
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

        function selectTemplate(file, name) {
            // A template outside the active mode's catalog can never be selected.
            if (isArticleshipTemplate(file) !== IS_ARTICLESHIP_MODE) return;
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
            if (!skipSave) saveLocal();
            if (!skipHistory) pushUndoStateFromCurrent();
            updateUndoRedoControls();
            window.syncPreviewControls?.();
            window.MSCArticleshipStage?.onChange?.();
        }

        function changeTemplate(options = {}) {
            const select = document.getElementById('template-select');
            const frame = document.getElementById('cv-frame');
            const skipHistory = !!options.skipHistory;

            cvData.templateFile = select.value || 'classic.html';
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
            if (cvData.personal.name) filled++;
            if ((cvData.personal.phone || '').trim() || (cvData.personal.email || '').trim() || (cvData.personal.linkedin || '').trim() || (cvData.personal.location || '').trim() || (cvData.personal.socialLinks || []).some(link => (link?.url || '').trim())) filled++;
            if (getPlainTextFromHTML(cvData.summary || '')) filled++;
            if (getPlainTextFromHTML(cvData.skills || '')) filled++;
            if (cvData.education.length) filled += 1.5;
            if (cvData.experience.length) filled += 1.5;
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

        async function saveJSON() {
            const blob = new Blob([JSON.stringify(cvData, null, 2)], { type: 'application/json' });
            await deliverDownloadedBlob(blob, 'cv_data.json');
            showToast("JSON Saved");
        }

        function loadJSON(input) {
            const file = input.files[0];
            if (!file) return;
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
    
    // Using visibility hidden while active to measure accurate rendered dimensions
    menu.style.visibility = 'hidden'; 
    menu.classList.add('active'); 
    
    requestAnimationFrame(() => {
        const menuRect = menu.getBoundingClientRect();
        const padding = 10;
        
        // Prefer aligning with button's left edge
        let targetLeft = rect.left;
        
        // If aligning left causes right edge to overflow screen, align to button's right edge instead
        if (targetLeft + menuRect.width > window.innerWidth - padding) {
            targetLeft = rect.right - menuRect.width;
        }
        
        // Ensure menu never clips outside viewport bounds on either side
        targetLeft = Math.max(padding, Math.min(targetLeft, window.innerWidth - menuRect.width - padding));
        
        // Vertical placement: default below button; flip above if space below is too tight
        let targetTop = rect.bottom + 8;
        if (targetTop + menuRect.height > window.innerHeight - padding && (rect.top - menuRect.height - 8) > 0) {
            targetTop = rect.top - menuRect.height - 8;
        }
        
        menu.style.left = targetLeft + 'px';
        menu.style.top = targetTop + 'px';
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
// sends HTML. Premium templates are refused by the Worker unless the token belongs to an enrolled student. This page
// loads the site's shared client only for a signed-in student (whenSyncClient), so a signed-out student sends no token.
async function getExportAccessToken() {
    // Wait long enough for the login client on a slow phone. A signed-out student has no client and no token (fine for
    // the free templates). A signed-in student whose client did not load in time must retry, not be told to enrol.
    const client = await whenSyncClient(8000);
    if (!client) {
        if (typeof CV_SYNC !== 'undefined' && CV_SYNC.sessionUserId && CV_SYNC.sessionUserId()) {
            throw new Error('We could not check your login. Check your internet connection and try again.');
        }
        return '';
    }
    try {
        const { data } = await client.auth.getSession();
        return data?.session?.access_token || '';
    } catch (_) {
        return '';
    }
}

// ── Login for the CV Workers (cv-maker, cv-reviewer), shared by the Builder and the embedded CV review ──
// The session is the page's shared one: the stored session the app injects into the WebView (or the browser holds)
// and the site's shared Supabase client. Every protected request reads its token here, right before it is sent.
// { token } when signed in; { token: '' } when signed out; { token: '', timedOut: true } when a stored session
// exists but the client could not be loaded in time (the student should retry, not be told to sign in).
async function readCvWorkerToken() {
    try {
        const token = typeof getExportAccessToken === 'function' ? await getExportAccessToken() : '';
        return { token: token || '', timedOut: false };
    } catch (_) {
        return { token: '', timedOut: true };
    }
}

// After a Worker 401: one fresh token from the shared client. '' when that is not possible.
async function refreshCvWorkerToken() {
    try {
        const client = await whenSyncClient(8000);
        if (!client) return '';
        const { data } = await client.auth.refreshSession();
        return data?.session?.access_token || '';
    } catch (_) {
        return '';
    }
}

// A notice with its own buttons (the page's notice popup has only Dismiss). actions: [{ label, onClick, primary }].
function showCvActionNotice(title, text, actions) {
    document.getElementById('cvActionNoticeOverlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'cvActionNoticeOverlay';
    overlay.className = 'trial-modal-overlay active';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.zIndex = '100000';
    const card = document.createElement('div');
    card.className = 'trial-modal';
    const heading = document.createElement('h3');
    heading.textContent = title;
    const body = document.createElement('p');
    body.style.whiteSpace = 'pre-line';
    body.textContent = text;
    card.append(heading, body);
    const close = () => overlay.remove();
    (actions || []).forEach(action => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = action.label;
        button.style.cssText = `margin-top:0.75rem;width:100%;border-radius:12px;font-weight:600;padding:0.85rem;cursor:pointer;${action.primary ? 'background:#0f172a;color:#fff;border:none;' : 'background:#fff;color:#0f172a;border:1px solid #cbd5e1;'}`;
        button.onclick = () => { close(); if (action.onClick) action.onClick(); };
        card.appendChild(button);
    });
    overlay.appendChild(card);
    const onBackdrop = (actions || []).find(action => action.onDismiss)?.onDismiss;
    overlay.addEventListener('click', event => { if (event.target === overlay) { close(); if (onBackdrop) onBackdrop(); } });
    document.body.appendChild(overlay);
}

// A missing or refused login only shows a message (Aniket, 13 Dec 2026): the builder never opens a login screen,
// never redirects and never signs the session out, so the CV and any unsaved edits stay exactly as they are. In the app
// the WebView keeps the app's own session; on the mobile site the student logs in from the menu as usual.
function askCvLogin(text, { title, onDismiss } = {}) {
    showCvActionNotice(title || 'Please log in again', text, [
        { label: 'OK', primary: true, onClick: onDismiss, onDismiss }
    ]);
}

// The login could not be checked in time (slow phone or network): offer Try again instead of a false sign-in prompt.
function showCvLoginTimeout(onRetry, onDismiss) {
    showCvActionNotice('Could not check your login',
        'We could not check your login in time. Check your internet connection and try again.', [
            { label: 'Try again', primary: true, onClick: onRetry },
            { label: 'Close', onClick: onDismiss, onDismiss }
        ]);
}

// The embedded CV review (a module script) uses the same session, login and notices.
window.mscCvAuth = { readToken: readCvWorkerToken, refreshToken: refreshCvWorkerToken, askLogin: askCvLogin, loginTimeout: showCvLoginTimeout };

// A failed export tells the student what to do next in the page's own notice popup, never in a browser alert.
// 403 = the template is premium and this account has no eligible program; 401 = the login expired.
function showExportError(error, extension) {
    const kind = extension === 'docx' ? 'Word' : 'PDF';
    const status = error && error.status;
    const message = String((error && error.message) || '').trim();
    if (status === 403) {
        // Closing the notice opens the template picker, where the free templates are listed first.
        showNoticeModal('Premium template', 'This template is part of our premium collection. Enrol in an MSC program to download it, or switch to a free template: Bold Modern, Inset Frame or Clean Rule.', true,
            () => { if (typeof toggleTemplateSidebar === 'function') toggleTemplateSidebar(true); });
    } else if (status === 401 && error && error.code === 'login_unconfirmed') {
        // The account is fine but its email is not confirmed: logging in again cannot fix that. Show the Worker's step.
        showNoticeModal('Please confirm your email', message || 'Please confirm your email address, then sign in again.');
    } else if (status === 401) {
        showNoticeModal('Please log in again', 'Your login has expired. Log in again to download your CV.');
    } else if (status === 429 && !(error && error.code)) {
        showNoticeModal(`Could not download your ${kind}`, 'Our servers are busy right now. Please try again in a minute.');
    } else {
        showNoticeModal(`Could not download your ${kind}`, message && !/^Failed to fetch$|^Load failed$|^NetworkError/i.test(message)
            ? message
            : 'We could not reach the download service. Check your internet connection and try again.');
    }
}

async function downloadCvFile(format = 'pdf') {
    // Hide the dropdown after selection
    const menu = document.getElementById('download-menu-popover');
    if (menu) menu.classList.remove('active');
    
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
        // A premium template cannot succeed without a session token, and the Worker would answer 403 ("enrol in a
        // program") for an enrolled student whose login expired. Ask them to log in instead.
        if (!token && typeof FREE_TEMPLATES !== 'undefined' && !FREE_TEMPLATES.includes(template)) {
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

        // ── Step 4: Deliver to Flutter or the browser ────────────────
        const blob = await res.blob();
        await deliverDownloadedBlob(blob, filename);

        showToast(`${extension.toUpperCase()} downloaded!`);
    } catch (e) {
        console.error(`${extension.toUpperCase()} generation error:`, e);
        showExportError(e, extension);
    } finally {
        // Always hide the spinner, even on error
        overlay?.classList.remove('active');
    }
}

function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const result = String(reader.result || '');
            const separator = result.indexOf(',');
            if (separator < 0) {
                reject(new Error('Could not encode the downloaded file.'));
                return;
            }
            resolve(result.slice(separator + 1));
        };
        reader.onerror = () => reject(reader.error || new Error('Could not read the downloaded file.'));
        reader.onabort = () => reject(new Error('Reading the downloaded file was cancelled.'));
        reader.readAsDataURL(blob);
    });
}

async function deliverDownloadedBlob(blob, filename) {
    const nativeBridge = window.flutter_inappwebview;
    if (nativeBridge && typeof nativeBridge.callHandler === 'function') {
        const base64 = await blobToBase64(blob);
        await nativeBridge.callHandler('blobToBase64Handler', base64, filename);
        return;
    }

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    try {
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
    } finally {
        link.remove();
        // Give the browser time to begin reading the blob before releasing it.
        setTimeout(() => URL.revokeObjectURL(url), 60000);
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

        const AI_LOGIN_TEXT = 'Please log in to your MSC account to use the AI. Nothing was changed.';
        const AI_RELOGIN_TEXT = 'Please log in again to use the AI. Nothing was changed.';

        // Early login gate for the AI tools and import (each request still reads its own token right before it is sent).
        // Returns true when the student is signed in. onRetry: what "Try again" runs when the login check timed out.
        async function ensureAiLogin(text = AI_LOGIN_TEXT, onRetry = null) {
            const { token, timedOut } = await readCvWorkerToken();
            if (token) return true;
            if (timedOut) showCvLoginTimeout(onRetry);
            else askCvLogin(text);
            return false;
        }

        // Every protected cv-maker call (import and AI) goes through here. The token is read right before the request;
        // without one nothing is sent (the CV never leaves the device without a login): { noToken, timedOut }.
        // A 401 gets one token refresh and one retry, never more.
        async function cvWorkerFetch(path, payload, init = {}) {
            const { token, timedOut } = await readCvWorkerToken();
            if (!token) return { response: null, noToken: true, timedOut };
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
            return { response, noToken: false, timedOut: false };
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

        // Set when the login notice opened, so the AI error popup does not replace it.
        let aiLoginPrompted = false;

        async function callCvWorker(path, payload) {
            aiLoginPrompted = false;
            // Old WebViews without AbortController still work, just without the time limit.
            const controller = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = controller ? setTimeout(() => controller.abort(), AI_REQUEST_TIMEOUT_MS) : null;
            try {
                const { response, noToken, timedOut } = await cvWorkerFetch(path, payload, controller ? { signal: controller.signal } : {});
                if (noToken) {
                    setAiBusy(false);
                    aiLoginPrompted = true;
                    if (timedOut) showCvLoginTimeout(null);
                    else askCvLogin(AI_LOGIN_TEXT);
                    throw Object.assign(new Error(AI_LOGIN_TEXT), { status: 401 });
                }
                const res = await readCvWorkerJson(response);
                if (response.status === 401) {
                    setAiBusy(false);
                    aiLoginPrompted = true;
                    // Still refused after one token refresh: show the Worker's sentence; the CV is left untouched.
                    const sentence = cvWorkerSentence(res) || AI_RELOGIN_TEXT;
                    askCvLogin(sentence);
                    throw Object.assign(new Error(sentence), { status: 401 });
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
            // was sent. `inert` covers the keyboard (Tab) as well as the mouse; the blur covers WebViews without it.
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
            if (aiLoginPrompted) { aiLoginPrompted = false; return; } // the login notice is already open
            if (typeof showNoticeModal === 'function') showNoticeModal(title, message, true);
            else alert(message);
        }

        async function aiSectionConsent() {
            // Login gate for every section AI tool (they all come through here before calling the Worker).
            if (!(await ensureAiLogin())) {
                aiLoginPrompted = true;
                throw Object.assign(new Error(AI_LOGIN_TEXT), { status: 401 });
            }
            if (!window.MscAiConsent || !await window.MscAiConsent.request({
                feature: 'AI Writing Assistant',
                data: 'the CV section you selected'
            })) throw new Error('AI processing permission was not granted.');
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
            const opts = typeof options === 'boolean' ? { approvedBatch: options } : (options || {});
            if (!opts.approvedBatch && (!window.MscAiConsent || !await window.MscAiConsent.request({
                feature: 'AI Writing Assistant',
                data: 'the CV section you selected'
            }))) throw new Error('AI processing permission was not granted.');
            const payload = {
                text: trimmed,
                field_type: fieldType,
                template_id: currentAiTemplateId(),
                custom_prompt: currentAiPrompt(customPrompt),
                context: aiCvContext()
            };
            if (Number.isInteger(opts.sectionIndex)) payload.section_index = opts.sectionIndex;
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
                await aiSectionConsent();
                setAiBusy(true, 'Improving your summary and checking it…');
                const originalText = getSummaryPlainText() || getPlainTextFromHTML(cvData.summary || '');
                const refined = await refineSection('summary', originalText, customPrompt, { approvedBatch: true });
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
                await aiSectionConsent();
                setAiBusy(true, 'Tidying your skills and checking nothing is lost…');
                const originalText = getSkillsPlainText() || getPlainTextFromHTML(cvData.skills || '');
                const refined = await refineSection('skills', originalText, customPrompt, { approvedBatch: true });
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
                await aiSectionConsent();
                setAiBusy(true, 'Improving these points and checking each one…');
                const refined = await refineSection('experience_bullets', source.text.join('\n'), customPrompt, { sectionIndex: index, approvedBatch: true });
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
                await aiSectionConsent();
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
                    const refined = await refineSection('project_bullets', source.text.join('\n'), customPrompt, { sectionIndex: i, approvedBatch: true });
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
                await aiSectionConsent();
                setAiBusy(true, `Improving your ${sectionLabel.toLowerCase()} and checking each line…`);
                const refined = await refineSection(fieldType, source.text.join('\n'), customPrompt, { approvedBatch: true });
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

        function showEditorLoader(show, title = 'Importing & Parsing CV...', sub = 'Extracting sections, contact info, and education with AI...') {
            const overlay = document.getElementById('editor-loading-overlay');
            if (!overlay) return;
            const titleEl = document.getElementById('editor-loader-title');
            const subEl = document.getElementById('editor-loader-sub');
            if (titleEl && title) titleEl.textContent = title;
            if (subEl && sub) subEl.textContent = sub;
            if (show) {
                overlay.classList.add('active');
                overlay.setAttribute('aria-hidden', 'false');
            } else {
                overlay.classList.remove('active');
                overlay.setAttribute('aria-hidden', 'true');
            }
        }
        window.showEditorLoader = showEditorLoader;

        async function generateAI() {
            const context = aiCvContext(cvData);
            const hasContent = context.summary || context.skills || context.education.some(e => e.degree || e.institute)
                || context.experience.some(e => e.bullets.length || e.role || e.company) || context.projects.some(p => p.description || p.bullets.length)
                || context.certifications.length || context.achievements.length || context.leadership.length || context.interests.length;
            if (!hasContent) return showAiError('Add some details first', 'Add your education, experience or skills first, then run AI Enhance.');
            if (!(await ensureAiLogin(AI_LOGIN_TEXT, generateAI))) return;

            try {
                const customPrompt = await getCustomPrompt('AI Enhance');
                if (customPrompt === null) return;
                if (!window.MscAiConsent || !await window.MscAiConsent.request({
                    feature: 'AI CV Enhancement',
                    data: 'all filled sections of your CV'
                })) return;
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
            if (!(await ensureAiLogin('Please log in to your MSC account to import your CV. Nothing was changed.'))) { input.value = ''; return; }
            const overlay = document.querySelector('.loading-overlay');
            if (overlay) overlay.classList.add('active');
            showEditorLoader(true, "Importing & Parsing CV...", "Processing your document and preparing for AI extraction...");

            try {
                const file = input.files[0];
                let images = [];

                if (file.type === 'application/pdf') {
                    showEditorLoader(true, "Processing PDF Document...", "Rendering pages for AI text extraction...");
                    const pdfjsLib = await import('https://esm.sh/pdfjs-dist@4.8.69');
                    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://esm.sh/pdfjs-dist@4.8.69/build/pdf.worker.js';
                    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;

                    // Limit to first 3 pages to avoid payload issues
                    const maxPages = Math.min(pdf.numPages, 3);

                    for (let i = 1; i <= maxPages; i++) {
                        showEditorLoader(true, "Processing PDF Document...", `Rendering page ${i} of ${maxPages}...`);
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
                    showEditorLoader(true, "Processing Image...", "Preparing image for AI analysis...");
                    const base64 = await new Promise((r) => {
                        const reader = new FileReader();
                        reader.onload = () => r(reader.result.split(',')[1]);
                        reader.readAsDataURL(file);
                    });
                    images.push(base64);
                }

                if (!window.MscAiConsent || !await window.MscAiConsent.request({
                    feature: 'AI CV Import',
                    data: 'your CV pages'
                })) return;
                showEditorLoader(true, "AI Parsing in Progress...", "Extracting your experience, education, and skills with AI...");
                const { response, noToken, timedOut } = await cvWorkerFetch('/convert', { images: images });
                if (noToken) {
                    if (timedOut) showCvLoginTimeout(null);
                    else askCvLogin('Please log in to your MSC account to import your CV. Nothing was changed.');
                    return;
                }
                const res = await readCvWorkerJson(response);
                if (response.status === 401) {
                    askCvLogin(cvWorkerSentence(res) || 'Please log in again to import your CV. Nothing was changed.');
                    return;
                }
                if (!res) throw new Error(cvImportUnreadableMessage(response));
                if (res.ok && res.data) {
                    showEditorLoader(true, "Applying Imported Data...", "Populating editor fields with your CV details...");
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
                alert("Import failed: " + cvImportErrorText(e));
            } finally {
                if (overlay) overlay.classList.remove('active');
                showEditorLoader(false);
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
            let steps = [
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
                    element: 'button[onclick="document.getElementById(\'file-upload\').click()"]',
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
                    element: '.nav-tab[onclick*="reviewer"]',
                    popover: {
                        title: '🤖 AI Review',
                        description: 'Tap Review to get instant AI feedback and score!',
                        side: 'top',
                        align: 'center'
                    }
                });
            } else {
                const reviewEl = document.querySelector('button[onclick="startReviewFromPreview()"]');
                if (reviewEl) {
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
            }
            
            // Download
            steps.push({
                element: '.dropdown-trigger',
                popover: {
                    title: '📥 Download',
                    description: 'Choose PDF or DOCX from this dropdown to export your CV.',
                    side: 'bottom',
                    align: 'center'
                }
            });

            // Keep only steps where element exists in DOM
            steps = steps.filter(s => !s.element || document.querySelector(s.element));
            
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
                if (!localStorage.getItem('cv_tour_completed') && !IS_ARTICLESHIP_MODE) {
                    startTour();
                }
            }, 1200); // Delay to ensure page is fully loaded
        });

        function showNoticeModal(title, message, isError = true, onDismiss = null) {
            let overlay = document.getElementById('noticeModalOverlay');
            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'noticeModalOverlay';
                overlay.className = 'trial-modal-overlay';
                overlay.innerHTML = `
                    <div class="trial-modal">
                        <button class="trial-modal-close" id="cbNoticeModalClose" type="button" aria-label="Close">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                        </button>
                        <span class="trial-modal-emblem" id="cbNoticeModalEmblem" aria-hidden="true" style="background: rgba(239, 68, 68, 0.1); color: #ef4444;">
                            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                        </span>
                        <h3 id="cbNoticeModalTitle">Notice</h3>
                        <p id="cbNoticeModalText"></p>
                        <button type="button" class="trial-modal-cta" id="cbNoticeModalBtn" style="margin-top: 1.5rem; background: #0f172a; width: 100%; border-radius: 12px; font-weight: 600; padding: 0.85rem; color: #fff; border: none; cursor: pointer;">
                            Dismiss
                        </button>
                    </div>
                `;
                document.body.appendChild(overlay);
            }

            // The page's own notice markup (index.html, shared with the CV reviewer) uses the noticeModal* ids; the copy
            // built above uses cbNoticeModal*. Fill whichever one is on the page.
            const byId = (name) => document.getElementById('cb' + name[0].toUpperCase() + name.slice(1)) || document.getElementById(name);
            const titleEl = byId('noticeModalTitle');
            const textEl = byId('noticeModalText');
            const btnEl = byId('noticeModalBtn');
            const closeEl = byId('noticeModalClose');
            const emblem = byId('noticeModalEmblem');

            if (titleEl) titleEl.textContent = title;
            if (textEl) textEl.textContent = message;

            if (emblem) {
                emblem.style.background = isError ? 'rgba(239, 68, 68, 0.1)' : 'rgba(37, 99, 235, 0.1)';
                emblem.style.color = isError ? '#ef4444' : '#2563eb';
            }

            overlay.classList.add('active');

            const dismiss = () => {
                overlay.classList.remove('active');
                if (onDismiss) onDismiss();
            };

            if (btnEl) btnEl.onclick = dismiss;
            if (closeEl) closeEl.onclick = dismiss;
        }

        // The CV images the Reviewer left on this device, and the account that left them (import_cv_owner).
        function clearStagedReviewerImport() {
            localStorage.removeItem('import_cv_images');
            localStorage.removeItem('import_cv_filename');
            localStorage.removeItem('import_cv_owner');
        }

        function leaveReviewerImport({ discard = false } = {}) {
            if (discard) clearStagedReviewerImport();
            window.history.replaceState({}, document.title, window.location.pathname);
        }

        async function handleReviewerImport() {
            const storedImages = localStorage.getItem('import_cv_images');
            if (!storedImages) return;
            // The images stay on the device, so the import runs again on the next visit after signing in.
            if (!(await ensureAiLogin('Please sign in to your MSC account to import your CV. Your CV is kept on this device until then.', handleReviewerImport))) return;

            // The images were left by the Reviewer on this device. Import them only into the account that reviewed them;
            // if that is unknown or another account, the student decides.
            const userId = CV_SYNC.sessionUserId() || '';
            const owner = localStorage.getItem('import_cv_owner') || '';
            if (!userId || owner !== userId) {
                const choice = await new Promise(resolve => showCvActionNotice(
                    owner ? 'This CV belongs to another account' : 'Import this CV?',
                    owner
                        ? 'The CV waiting on this device was reviewed while a different MSC account was signed in. Import it into the account you are using now, or discard it?'
                        : 'A CV from the CV Reviewer is waiting on this device, but we cannot tell which account reviewed it. Import it into the account you are using now, or discard it?',
                    [
                        { label: 'Import into this account', primary: true, onClick: () => resolve('import') },
                        { label: 'Discard it', onClick: () => resolve('discard'), onDismiss: () => resolve('close') }
                    ]));
                if (choice !== 'import' || !userId) {
                    leaveReviewerImport({ discard: choice === 'discard' });
                    return;
                }
                localStorage.setItem('import_cv_owner', userId);
            }

            if (!window.MscAiConsent || !await window.MscAiConsent.request({
                feature: 'AI CV Import',
                data: 'your CV pages'
            })) return;

            let images;
            try { images = JSON.parse(storedImages); } catch (_) { images = null; }
            if (!Array.isArray(images) || !images.length) {
                clearStagedReviewerImport();
                leaveReviewerImport();
                showNoticeModal('Import Failed', 'The CV saved from the reviewer could not be read. Please send it from the CV Reviewer again.');
                return;
            }

            showImportLoadingOverlay();

            try {
                const { response, noToken, timedOut } = await cvWorkerFetch('/convert', { images: images });
                if (noToken) {
                    if (timedOut) showCvLoginTimeout(handleReviewerImport);
                    else askCvLogin('Please log in to your MSC account to import your CV. Your CV is kept on this device until then.');
                    return;
                }
                // Still refused after one token refresh: a message only; the images stay for the next try.
                if (response.status === 401) {
                    askCvLogin('Please log in again to import your CV. Your CV is kept on this device until then.');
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
                    
                    cvData.templateFile = 'classic.html';
                    const templateSelect = document.getElementById('template-select');
                    if (templateSelect) {
                        templateSelect.value = 'classic.html';
                    }
                    if (typeof syncCurrentTemplateName === 'function') {
                        syncCurrentTemplateName();
                    }
                    
                    writeDraft(cvData);
                    clearStagedReviewerImport();

                    window.history.replaceState({}, document.title, window.location.pathname);
                    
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
                // The staged CV stays on this device unless the student discards it: Try again runs the import once more.
                const recoverable = e instanceof TypeError || !!e?.recoverable;
                showCvActionNotice('Import Failed',
                    'Failed to import CV: ' + cvImportErrorText(e) + (recoverable ? '' : '\n\nYour CV is still saved on this device.'), [
                        { label: 'Try again', primary: true, onClick: () => handleReviewerImport() },
                        { label: 'Discard this CV', onClick: () => leaveReviewerImport({ discard: true }), onDismiss: () => leaveReviewerImport() }
                    ]);
            } finally {
                hideImportLoadingOverlay();
            }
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

