document.addEventListener('DOMContentLoaded', () => {
    const supabase = window.supabaseClient
        || (typeof getSupabaseClient === 'function' ? getSupabaseClient() : null)
        || (window.supabase ? window.supabase.createClient('https://auth.mystudentclub.com', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Iml6c2dnZHRkaWFjeGRzampuY2RxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Mzg1OTEzNjUsImV4cCI6MjA1NDE2NzM2NX0.FVKBJG-TmXiiYzBDjGIRBM2zg-DYxzNP--WM6q2UMt0', { auth: { storageKey: 'sb-izsggdtdiacxdsjjncdq-auth-token' } }) : null);
    if (typeof pdfjsLib !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js`;
    }

    // HLS streaming base URL for industrial training
    // HLS streaming base URLs with QUIC fallback
    const QUIC_BASE_URL = 'https://zerohop.bhansalimanan55.workers.dev';
    const TCP_BASE_URL = 'https://norm.skirro.com';

    let state = {
        menuActive: false, sidebarActive: false, courseSlug: null, user: null, isEnrolled: false,
        course: { title: '', description: '', thumbnail: '', progress: 0 }, courseSections: [],
        currentVideoId: null, activeTab: 'overview', comments: [],
        errorLogCount: 0,
        videoStartTimes: {},
        currentResource: null, previewType: null, isViewerVisible: false, pdfDoc: null,
        pdfCurrentPage: 1, pdfTotalPages: 1, isFullscreen: false, isPlaying: false,
        retryCount: 0, maxRetries: 5,
        plyrPlayer: null,
        hlsInstance: null,  // HLS.js instance for streaming
        // --- View Limit Tracking ---
        watchData: {},
        watchTrackingTimer: null,
        watchLastTime: 0,
        watchSessionActive: false
    };

    const courses = {
        'industrial-training-mastery': {
            title: 'MSC Industrial Training Program',
            description: 'Master industrial training requirements for CA candidates with real-world case studies.',
            thumbnail: '../assets/courseimg-industrial.png'
        },
        'msc-ca-freshers-program': {
            title: 'MSC CA Fresher Program',
            description: 'Choose your domain, build your CV, apply, prepare for tests and interviews, use AI, and accept the right offer.',
            thumbnail: '../assets/courseimg-fresher.png',
            dayTitles: ['Start Here', 'Choose Your Domain', 'Your CV', 'Applying', 'LinkedIn and Referrals',
                'Tests and Group Discussion', 'Interviews', 'ICAI Campus Placement', 'Offer and Joining', 'AI and Special Tracks'],
            // New-style course, like Articleship: compact rows, copyable reader, no template canvas.
            compactResources: true,
            templateCanvas: false
        },
        // The earlier batch (Nov 2025 to Mar 2026): their seven sessions as they bought them, moved here at the relaunch.
        'msc-ca-freshers-program-legacy': {
            title: 'MSC CA Freshers Program (2025-26 batch)',
            description: 'A comprehensive program for CA freshers to kickstart their career.',
            thumbnail: '../assets/courseimg-fresher.png'
        },
        'msc-articleship-program': {
            title: 'MSC Articleship Program',
            description: 'Build your CV, apply to firms, prepare for interviews and start your articleship.',
            thumbnail: '../assets/articleship-course-main.png',
            dayTitles: ['Start here', 'Crafting the Perfect CV', 'Applying the Right Way', 'Using LinkedIn',
                'Cracking Interviews', 'Domain Guidance', 'Registration Formalities'],
            // Phone-first rows: no repeated format notes, and links open without a dead Download button.
            compactResources: true,
            // v3: rows flagged `copy` open in the copyable reader; no "Templates" group opens the canvas viewer.
            templateCanvas: false
        }
    };

    const slugAliases = {
        'industrial-training': 'industrial-training-mastery',
        'ca-industrial-training': 'industrial-training-mastery',
        'msc-industrial-training-program': 'industrial-training-mastery',
        'industrial-training-program': 'industrial-training-mastery',
        'msc-ca-industrial-training': 'industrial-training-mastery',
        'ca-freshers': 'msc-ca-freshers-program',
        'freshers': 'msc-ca-freshers-program',
        'ca-freshers-program': 'msc-ca-freshers-program',
        'msc-ca-freshers': 'msc-ca-freshers-program',
        'articleship': 'msc-articleship-program',
        'articleship-program': 'msc-articleship-program',
        'articleship-mastery': 'msc-articleship-program',
        'msc-articleship-mastery': 'msc-articleship-program'
    };

    const DOMElements = {
        app: document.getElementById('app'),
        hamburgerMenu: document.getElementById('hamburger-menu'),
        navLinks: document.getElementById('nav-links'),
        userDisplayName: document.getElementById('user-display-name'),
        profileDropdown: document.getElementById('profile-dropdown'),
        profileDropdownName: document.getElementById('profile-dropdown-name'),
        profileDropdownEmail: document.getElementById('profile-dropdown-email'),
        logoutButton: document.getElementById('logout-button'),
        enrollmentModal: document.getElementById('enrollment-modal'),
        enrollCourseThumbnail: document.getElementById('enroll-course-thumbnail'),
        enrollCourseTitle: document.getElementById('enroll-course-title'),
        enrollRedirectBtn: document.getElementById('enroll-redirect-btn'),
        loadingEnrollmentScreen: document.getElementById('loading-enrollment-screen'),
        coursePageContent: document.getElementById('course-page-content'),
        courseHeaderBanner: document.getElementById('course-header-banner'),
        courseTitle: document.getElementById('course-title'),
        courseDescription: document.getElementById('course-description'),
        totalVideosMeta: document.getElementById('total-videos-meta'),
        totalVideosCount: document.getElementById('total-videos-count'),
        loadingVideosMeta: document.getElementById('loading-videos-meta'),
        courseProgressMeta: document.getElementById('course-progress-meta'),
        courseSidebar: document.getElementById('course-sidebar'),
        sidebarCloseBtn: document.getElementById('sidebar-close-btn'),
        sidebarProgressBar: document.getElementById('sidebar-progress-bar'),
        sidebarProgressText: document.getElementById('sidebar-progress-text'),
        courseModulesContainer: document.getElementById('course-modules-container'),
        loadingVideosSidebar: document.getElementById('loading-videos-sidebar'),
        sidebarToggleBtn: document.getElementById('sidebar-toggle-btn'),
        videoSectionContainer: document.getElementById('video-section-container'),
        noVideoSelectedPlaceholder: document.getElementById('no-video-selected-placeholder'),
        videoPlayerContainer: document.getElementById('video-player-container'),
        videoPlayer: document.getElementById('video-player'),
        videoLoadingOverlay: document.getElementById('video-loading-overlay'),
        noVideoMessagePlayer: document.getElementById('no-video-message-player'),
        prevVideoBtn: document.getElementById('prev-video-btn'),
        nextVideoBtn: document.getElementById('next-video-btn'),
        videoCounter: document.getElementById('video-counter'),
        sessionTitle: document.getElementById('session-title'),
        prevVideoBtn: document.getElementById('prev-video-btn'),
        nextVideoBtn: document.getElementById('next-video-btn'),
        videoCounter: document.getElementById('video-counter'),
        courseTabsContainer: document.getElementById('course-tabs-container'),
        tabContents: {
            overview: document.getElementById('tab-content-overview'),
            resources: document.getElementById('tab-content-resources'),
            discussion: document.getElementById('tab-content-discussion'),
            report: document.getElementById('tab-content-report')
        },
        newCommentInput: document.getElementById('new-comment-input'),
        postCommentBtn: document.getElementById('post-comment-btn'),
        commentsLoader: document.getElementById('comments-loader'),
        commentListContainer: document.getElementById('comment-list-container'),
        reportDescriptionInput: document.getElementById('report-description-input'),
        submitReportBtn: document.getElementById('submit-report-btn'),
        resourceViewerModal: document.getElementById('resource-viewer-modal'),
        viewerContent: document.getElementById('viewer-content'),
        resourceViewerTitle: document.getElementById('resource-viewer-title'),
        viewerFullscreenBtn: document.getElementById('viewer-fullscreen-btn'),
        viewerCloseBtn: document.getElementById('viewer-close-btn'),
        viewerLoadingScreen: document.getElementById('viewer-loading-screen'),
        pdfViewerContainer: document.getElementById('pdf-viewer-container'),
        csvViewerContainer: document.getElementById('csv-viewer-container'),
        csvTable: document.getElementById('csv-preview-table'),
        csvSearchInput: document.getElementById('csv-search-input'),
        csvInfoBar: document.getElementById('csv-info-bar'),
        pdfCanvas: document.getElementById('pdf-canvas'),
        pdfPrevPage: document.getElementById('pdf-prev-page'),
        pdfNextPage: document.getElementById('pdf-next-page'),
        pdfPageInfo: document.getElementById('pdf-page-info'),
        viewerDownloadBtn: document.getElementById('viewer-download-btn'),
        viewerHeaderDownloadBtn: document.getElementById('viewer-header-download-btn'),
        viewerHeaderDownloadText: document.getElementById('viewer-header-download-text'),
        viewerOpenExternalBtn: document.getElementById('viewer-open-external-btn'),
        iframeViewerContainer: document.getElementById('iframe-viewer-container'),
        resourceIframe: document.getElementById('resource-iframe'),
        footer: document.getElementById('footer'),
        noDownloadPopup: document.getElementById('no-download-popup'),
        closeNoDownloadBtn: document.getElementById('close-no-download-btn'),
        // View limit elements
        videoLockedOverlay: document.getElementById('video-locked-overlay'),
        watchTimeBadge: document.getElementById('watch-time-badge'),
        watchTimeBadgeText: document.getElementById('watch-time-badge-text')
    };

    const getResourceIcon = (type) => {
        const iconMap = {
            pdf: 'fas fa-file-pdf', image: 'fas fa-file-image', doc: 'fas fa-file-word',
            docx: 'fas fa-file-word', txt: 'fas fa-file-alt', external_link: 'fas fa-external-link-alt',
            video: 'fas fa-file-video', archive: 'fas fa-file-archive', spreadsheet: 'fas fa-file-excel',
            xlsx: 'fas fa-file-excel', csv: 'fas fa-file-csv'
        };
        return iconMap[type ? type.toLowerCase() : ''] || 'fas fa-file';
    };

    const getResourceFromElement = (el) => {
        try {
            const resAttr = el.dataset.resource;
            if (!resAttr || resAttr === 'undefined') return null;
            if (resAttr.startsWith('%')) {
                return JSON.parse(decodeURIComponent(resAttr));
            }
            return JSON.parse(resAttr);
        } catch (e) {
            console.error("Error parsing resource dataset", e);
            return null;
        }
    };

    const isGoogleSheetResource = (resource) => {
        if (!resource) return false;
        const url = String(resource.url || resource.view_storage_path || resource.download_storage_path || '').toLowerCase();
        const type = String(resource.type || '').toLowerCase();
        const title = String(resource.title || '').toLowerCase();

        return url.includes('docs.google.com/spreadsheets') ||
            url.includes('drive.google.com/spreadsheets') ||
            url.includes('spreadsheets/d/') ||
            type === 'spreadsheet' ||
            type === 'sheets' ||
            type === 'gsheet' ||
            // The old title rule names a Google Sheet row; a file row of the same title (the fresher course's list) is a file.
            (title.includes('hiring companies list') && Boolean(resource.url));
    };

    const getSheetPreviewUrl = (url) => {
        if (!url) return url;
        // A "/copy" link opens Google's "Make a copy?" prompt; rewriting it to /edit would open the master instead.
        if (/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]+\/copy\b/.test(url)) return url;
        const match = url.match(/\/d\/([a-zA-Z0-9-_]+)/);
        if (!match) return url;
        const sheetId = match[1];
        const gidMatch = url.match(/[#&]gid=([0-9]+)/);
        const gid = gidMatch ? gidMatch[1] : '';
        return `https://docs.google.com/spreadsheets/d/${sheetId}/edit${gid ? '#gid=' + gid : ''}`;
    };

    const isDocxPreviewResource = (resource) => {
        const type = String(resource?.type || '').toLowerCase();
        const hasPreview = resource?.view_storage_path && resource.view_storage_path !== 'None' && String(resource.view_storage_path).trim() !== '';
        const hasDownload = resource?.download_storage_path && resource.download_storage_path !== 'None' && String(resource.download_storage_path).trim() !== '';
        return type === 'docx' && hasPreview && hasDownload;
    };

    const isCsvPreviewResource = (resource) => {
        const type = String(resource?.type || '').toLowerCase();
        const viewPath = String(resource?.view_storage_path || '').toLowerCase();
        const hasPreview = viewPath && viewPath !== 'none' && viewPath.trim() !== '';
        const hasDownload = resource?.download_storage_path && resource.download_storage_path !== 'None' && String(resource.download_storage_path).trim() !== '';
        return (type === 'csv' || viewPath.endsWith('.csv')) && hasPreview && hasDownload;
    };

    // A row whose only file is an Excel workbook opens in the in-page sheet viewer, with Download beside it (scripts/excel-sheet-view.js).
    const excelSheets = () => (typeof window !== 'undefined' && window.MSCExcelSheets) || null;
    const isExcelViewerResource = (resource) => Boolean(excelSheets()?.isExcelViewerRow(resource));
    const isExcelDownloadResource = (resource) =>
        String(resource?.view_storage_path || '').toLowerCase().endsWith('.csv') &&
        Boolean(excelSheets()?.isExcelPath(resource?.download_storage_path));

    const isCompactResourceCourse = () => Boolean(courses[state.courseSlug]?.compactResources);

    const getResourceViewLabel = (resource) => {
        if (resource?.type === 'external_link' && isCompactResourceCourse()) return 'Open';
        if (isGoogleSheetResource(resource)) return 'View Sheet';
        if (isDocxPreviewResource(resource)) return 'Preview PDF';
        if (isExcelDownloadResource(resource)) return 'Preview Excel';
        if (isCsvPreviewResource(resource)) return 'Preview CSV';
        if (isExcelViewerResource(resource)) return 'Preview Excel';
        return 'View';
    };

    const articleshipLms = () => (typeof window !== 'undefined' && window.MSCArticleshipLms) || null;
    // The new-style course this page is on (Articleship or the relaunched CA Fresher), else null. A phone can keep an
    // older /scripts/articleship-lms.js in its cache (it had no programmeFor): then the two new-style courses still count
    // (so their enrolment gate stays closed) and every other course (Industrial Training) still gets its Days list.
    const lmsProgramme = (slug) => {
        const lms = articleshipLms();
        if (!lms) return null;
        if (typeof lms.programmeFor === 'function') return lms.programmeFor(slug);
        return slug === 'msc-articleship-program' || slug === 'msc-ca-freshers-program' ? {} : null;
    };

    const getResourceDownloadLabel = (resource) => {
        const isGSheet = typeof isGoogleSheetResource === 'function' && isGoogleSheetResource(resource);
        if (isCompactResourceCourse() && articleshipLms() && !isGSheet &&
            !/\.zip$/i.test(String(resource?.download_storage_path || '')) && resource?.type !== 'zip') {
            return articleshipLms().downloadLabel(resource);
        }
        if (isGSheet) return 'Download Excel';
        if (isDocxPreviewResource(resource)) return 'Download DOCX';
        const dlPath = String(resource?.download_storage_path || '').toLowerCase();
        if (dlPath.endsWith('.xlsx') || dlPath.endsWith('.xls')) return 'Download Excel';
        if (dlPath.endsWith('.zip') || resource?.type === 'zip') return 'Download ZIP (for laptop)';
        if (dlPath.endsWith('.csv') || resource?.type === 'csv') return 'Download CSV';
        return 'Download';
    };

    const isDirectRedirectSheetResource = (resource) => {
        if (!resource) return false;
        const title = String(resource.title || '').toLowerCase();
        return title.includes('automail');
    };

    const getResourceFormatNote = (resource) => {
        if (isCompactResourceCourse()) return '';
        if (typeof isGoogleSheetResource === 'function' && isGoogleSheetResource(resource)) {
            return 'Opens Google Sheet. Download exports as Excel (.xlsx).';
        }
        if (isDocxPreviewResource(resource)) {
            return 'PDF preview available. Download returns the original DOCX file.';
        }
        if (isExcelDownloadResource(resource)) return 'Preview every sheet here. Download the Excel file to edit it.';
        if (isCsvPreviewResource(resource)) {
            const dlPath = String(resource?.download_storage_path || '').toLowerCase();
            if (dlPath.endsWith('.xlsx') || dlPath.endsWith('.xls')) {
                return 'Preview shows one sheet. Download the Excel file for every sheet.';
            }
            return 'CSV preview available. Download returns the file.';
        }
        if (isExcelViewerResource(resource)) return 'Preview opens here. Download the Excel file to edit it.';
        return '';
    };

    const getResourceViewerSubtitle = (resource, type) => {
        if (type === 'xlsx') return 'Preview only. Download the Excel file to edit it and keep the formulas.';
        if (isGoogleSheetResource(resource) && type === 'iframe') {
            return 'Interactive sheet preview. Download exports the file as Excel (.xlsx).';
        }
        if (isDocxPreviewResource(resource) && type === 'pdf') {
            return 'Previewing the PDF version. Use download to get the original DOCX file.';
        }
        if (type === 'csv' && resource?.download_storage_path && resource.download_storage_path !== 'None') {
            const dlPath = String(resource.download_storage_path).toLowerCase();
            if (dlPath.endsWith('.xlsx') || dlPath.endsWith('.xls')) {
                return 'This preview shows one sheet. Download the Excel file for every sheet.';
            }
            return 'CSV preview available. Use download to get the file.';
        }
        return '';
    };

    const updateLearningStreak = () => {
        const today = new Date().toDateString();
        const lastActivity = localStorage.getItem('lastLearningActivity');
        if (lastActivity !== today) {
            localStorage.setItem('lastLearningActivity', today);
            const currentStreak = parseInt(localStorage.getItem('learningStreak') || '0');
            localStorage.setItem('learningStreak', (currentStreak + 1).toString());
        }
    };

    const findVideoById = (videoId) => {
        for (const section of state.courseSections) {
            const foundVideo = section.videos.find(v => v.id === videoId);
            if (foundVideo) return foundVideo;
        }
        return null;
    };

    // --- Fresher Study Cockpit helpers (strictly scoped to msc-ca-freshers-program) ---
    const isFresherCockpit = () => state.courseSlug === 'msc-ca-freshers-program';

    const FRESHER_DOMAINS = [
        ['', 'All 18 Domains'],
        ['sa', 'Statutory Audit'],
        ['ia', 'Internal Audit'],
        ['ra', 'Risk Advisory & IT Audit'],
        ['fo', 'Forensic'],
        ['dt', 'Direct Tax'],
        ['tp', 'Transfer Pricing'],
        ['mt', 'M&A & International Tax'],
        ['gst', 'GST & Indirect Tax'],
        ['fr', 'Reporting & Controllership'],
        ['fpa', 'FP&A & Business Finance'],
        ['cr', 'Banking, Credit & Treasury'],
        ['fdd', 'Financial Due Diligence'],
        ['val', 'Valuation'],
        ['ib', 'Investment Banking'],
        ['er', 'Equity Research'],
        ['fa', 'Fund Accounting'],
        ['mc', 'Management Consulting'],
        ['erp', 'SAP & ERP Consulting']
    ];

    const loadJsonStore = (key, fallback) => {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) { return fallback; }
    };

    const saveJsonStore = (key, val) => {
        try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { }
    };

    const readSharedFresherDomain = () => {
        try {
            if (window.MSCArticleshipProgress && typeof window.MSCArticleshipProgress.getMyDomain === 'function') {
                const shared = window.MSCArticleshipProgress.getMyDomain();
                if (shared) return shared;
            }
        } catch (e) { }
        try { return localStorage.getItem('msc_fresher_domain_v1') || ''; } catch (e) { return ''; }
    };

    const writeSharedFresherDomain = (slug) => {
        try { localStorage.setItem('msc_fresher_domain_v1', slug || ''); } catch (e) { }
        try {
            if (window.MSCArticleshipProgress) {
                if (slug && typeof window.MSCArticleshipProgress.setMyDomain === 'function') {
                    window.MSCArticleshipProgress.setMyDomain(slug);
                } else if (!slug && typeof window.MSCArticleshipProgress.settings === 'function') {
                    window.MSCArticleshipProgress.settings().update(d => { d.myDomain = null; return d; });
                }
            }
        } catch (e) { }
    };

    const fresherCockpitState = {
        done: loadJsonStore('msc_fresher_res_done_v1', {}),
        stars: loadJsonStore('msc_fresher_res_star_v1', {}),
        stage: (function () { try { return localStorage.getItem('msc_fresher_stage_v1') || 'all'; } catch (e) { return 'all'; } })(),
        domain: readSharedFresherDomain(),
        filter: 'all',
        scope: 'day'
    };

    window.addEventListener('storage', (ev) => {
        if (!isFresherCockpit()) return;
        if (ev.key === 'msc.fresher.settings' || ev.key === 'msc_fresher_domain_v1') {
            const nextDom = readSharedFresherDomain();
            if (nextDom !== fresherCockpitState.domain) {
                fresherCockpitState.domain = nextDom;
                renderTabsAndContent();
            }
        }
    });

    const resKey = (dayNum, title) => `d${dayNum}::${String(title || '').trim().toLowerCase()}`;

    const isResDone = (dayNum, title) => Boolean(fresherCockpitState.done[resKey(dayNum, title)]);
    const isResStarred = (dayNum, title) => Boolean(fresherCockpitState.stars[resKey(dayNum, title)]);

    const toggleResDone = (dayNum, title) => {
        const k = resKey(dayNum, title);
        if (fresherCockpitState.done[k]) delete fresherCockpitState.done[k];
        else fresherCockpitState.done[k] = true;
        saveJsonStore('msc_fresher_res_done_v1', fresherCockpitState.done);
        updateCourseProgress();
        renderCourseModules();
        renderTabsAndContent();
    };

    const toggleResStar = (dayNum, title) => {
        const k = resKey(dayNum, title);
        if (fresherCockpitState.stars[k]) delete fresherCockpitState.stars[k];
        else fresherCockpitState.stars[k] = true;
        saveJsonStore('msc_fresher_res_star_v1', fresherCockpitState.stars);
        renderTabsAndContent();
    };

    const getResourceKind = (resource) => {
        if (!resource) return 'tool';
        if (resource.type === 'xlsx' || isExcelViewerResource(resource)) return 'xlsx';
        if (resource.type === 'pdf') return 'pdf';
        return 'tool';
    };

    const resourceMatchesDomain = (resource, domainCode) => {
        if (!domainCode || !resource) return false;
        if (Array.isArray(resource.domains) && resource.domains.includes(domainCode)) return true;
        return false;
    };

    const resourceMatchesStage = (resource, stage) => {
        if (!stage || stage === 'all' || !resource) return false;
        return Array.isArray(resource.stage) && resource.stage.includes(stage);
    };

    const escapeHtml = (str) => String(str || '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const updateCourseProgress = () => {
        if (isFresherCockpit()) {
            let totalRes = 0;
            let doneRes = 0;
            state.courseSections.forEach(section => {
                section.videos.forEach(video => {
                    (video.resources || []).forEach(r => {
                        totalRes++;
                        if (isResDone(section.day_number, r.title)) doneRes++;
                    });
                });
            });
            const progress = totalRes > 0 ? Math.round((doneRes / totalRes) * 100) : 0;
            state.course.progress = progress;
            const label = totalRes > 0 ? `${doneRes}/${totalRes} Done (${progress}%)` : '0% Complete';
            DOMElements.courseProgressMeta.textContent = label;
            DOMElements.sidebarProgressText.textContent = label;
            DOMElements.sidebarProgressBar.style.width = `${progress}%`;
            const sidebarCertContainer = document.getElementById('sidebar-certificate-container');
            const certBtn = document.getElementById('download-certificate-btn');
            if (sidebarCertContainer && certBtn) {
                sidebarCertContainer.style.display = 'block';
                certBtn.classList.remove('locked');
                certBtn.disabled = false;
                certBtn.innerHTML = '<i class="fas fa-certificate"></i> <span>Download Certificate</span>';
                const lockMsg = sidebarCertContainer.querySelector('.cert-lock-msg');
                if (lockMsg) lockMsg.style.display = 'none';
            }
            return;
        }
        let totalCount = 0;
        let completedCount = 0;
        state.courseSections.forEach(section => {
            section.videos.forEach(video => {
                totalCount++;
                if (video.completed) completedCount++;
            });
        });
        const progress = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
        state.course.progress = progress;
        DOMElements.courseProgressMeta.textContent = `${progress}% Complete`;
        DOMElements.sidebarProgressText.textContent = `${progress}% Complete`;
        DOMElements.sidebarProgressBar.style.width = `${progress}%`;
        if (state.courseSlug === 'industrial-training-mastery' || state.courseSlug === 'msc-ca-freshers-program') {
            const sidebarCertContainer = document.getElementById('sidebar-certificate-container');
            const certBtn = document.getElementById('download-certificate-btn');

            if (sidebarCertContainer && certBtn) {
                sidebarCertContainer.style.display = 'block';

                certBtn.classList.remove('locked');
                certBtn.disabled = false;
                certBtn.innerHTML = '<i class="fas fa-certificate"></i> <span>Download Certificate</span>';

                const lockMsg = sidebarCertContainer.querySelector('.cert-lock-msg');
                if (lockMsg) lockMsg.style.display = 'none';
            }
        }
    };

    const saveVideoProgress = () => {
        const completedVideos = {};
        state.courseSections.forEach(section => {
            section.videos.forEach(video => {
                if (video.completed) {
                    completedVideos[video.id] = true;
                }
            });
        });
        const existingData = localStorage.getItem(`courseVideos_${state.courseSlug}`);
        let mergedData = {};
        if (existingData) {
            try {
                mergedData = JSON.parse(existingData);
            } catch (e) { }
        }
        const newData = { ...mergedData, ...completedVideos };
        localStorage.setItem(`courseVideos_${state.courseSlug}`, JSON.stringify(newData));
    };

    const WATCH_LIMIT_MULTIPLIER = 2;
    const CLOUD_SYNC_INTERVAL_MS = 60 * 1000;
    const CLOUD_OVERRIDE_THRESHOLD = 120;
    const BADGE_SHOW_THRESHOLD = 30 * 60;

    const saveLocalWatchTime = (videoId) => {
        if (!state.user || videoId === null || videoId === undefined) return;
        const key = `wt_${state.courseSlug}_${videoId}_${state.user.id}`;
        const data = state.watchData[videoId];
        if (data) localStorage.setItem(key, String(data.localSeconds));
    };

    /** Load local watch seconds from localStorage */
    const loadLocalWatchTime = (videoId) => {
        if (!state.user || videoId === null || videoId === undefined) return 0;
        const key = `wt_${state.courseSlug}_${videoId}_${state.user.id}`;
        return parseFloat(localStorage.getItem(key) || '0');
    };

    /** Fetch cloud watch-time for ALL videos of this course in one query */
    const fetchWatchTimeForCourse = async () => {
        if (!state.user) return;
        try {
            const { data, error } = await supabase
                .from('video_watch_time')
                .select('video_id, watched_seconds')
                .eq('user_id', state.user.id)
                .eq('course_slug', state.courseSlug);

            if (error) throw error;
            if (data) {
                data.forEach(row => {
                    const vid = row.video_id;
                    const cloud = parseFloat(row.watched_seconds) || 0;
                    const local = loadLocalWatchTime(vid);

                    // Cloud override: if local > cloud by threshold, trust cloud (admin reset)
                    const trusted = (local - cloud >= CLOUD_OVERRIDE_THRESHOLD) ? cloud : local;

                    if (!state.watchData[vid]) state.watchData[vid] = { localSeconds: 0, cloudSeconds: 0, limitSeconds: 0 };
                    state.watchData[vid].cloudSeconds = cloud;
                    state.watchData[vid].localSeconds = trusted;

                    // Sync corrected value back to localStorage
                    saveLocalWatchTime(vid);
                });
            }
        } catch (e) {
            console.warn('fetchWatchTimeForCourse failed:', e);
        }
    };

    /** Upsert current local watch-time to Supabase for a specific video */
    const flushWatchTimeToSupabase = async (videoId) => {
        if (!state.user || videoId === null || videoId === undefined) return;
        const data = state.watchData[videoId];
        if (!data) return;
        try {
            await supabase.from('video_watch_time').upsert({
                user_id: state.user.id,
                user_email: state.user.email,
                course_slug: state.courseSlug,
                video_id: videoId,
                watched_seconds: Math.round(data.localSeconds * 100) / 100,
                updated_at: new Date().toISOString()
            }, { onConflict: 'user_id,course_slug,video_id' });
            data.cloudSeconds = data.localSeconds;
        } catch (e) {
            console.warn('flushWatchTimeToSupabase failed:', e);
        }
    };

    /** Returns true if the video has exceeded its watch-time limit */
    const isVideoViewLimitLocked = (videoId) => {
        const data = state.watchData[videoId];
        if (!data || data.limitSeconds <= 0) return false;
        return data.localSeconds >= data.limitSeconds;
    };

    /** Show the locked overlay on the video player */
    const showLockedOverlay = () => {
        if (DOMElements.videoLockedOverlay) DOMElements.videoLockedOverlay.style.display = 'flex';
        if (DOMElements.watchTimeBadge) DOMElements.watchTimeBadge.style.display = 'none';
    };

    /** Hide the locked overlay */
    const hideLockedOverlay = () => {
        if (DOMElements.videoLockedOverlay) DOMElements.videoLockedOverlay.style.display = 'none';
    };

    /** Format seconds as MM:SS or HH:MM:SS */
    const formatWatchTime = (secs) => {
        const s = Math.max(0, Math.floor(secs));
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60).toString().padStart(2, '0');
        const sec = (s % 60).toString().padStart(2, '0');
        return h > 0 ? `${h}:${m}:${sec}` : `${m}:${sec}`;
    };

    /** Update the watch-time remaining badge */
    const updateWatchTimeBadge = (videoId) => {
        const data = state.watchData[videoId];
        if (!data || data.limitSeconds <= 0 || !DOMElements.watchTimeBadge) return;
        const remaining = data.limitSeconds - data.localSeconds;
        if (remaining <= BADGE_SHOW_THRESHOLD && remaining > 0) {
            DOMElements.watchTimeBadgeText.textContent = formatWatchTime(remaining);
            DOMElements.watchTimeBadge.style.display = 'flex';
        } else {
            DOMElements.watchTimeBadge.style.display = 'none';
        }
    };

    /** Stop all active watch-tracking (timers + listeners) */
    const stopWatchTracking = async (flush = true) => {
        state.watchSessionActive = false;
        if (state.watchTrackingTimer) {
            clearInterval(state.watchTrackingTimer);
            state.watchTrackingTimer = null;
        }
        if (flush && state.currentVideoId !== null && state.currentVideoId !== undefined) {
            await flushWatchTimeToSupabase(state.currentVideoId);
        }
    };

    /** Start watch-tracking for the currently active video */
    const startWatchTracking = (videoId) => {
        state.watchSessionActive = true;
        state.watchLastTime = DOMElements.videoPlayer ? DOMElements.videoPlayer.currentTime : 0;

        // 1-minute cloud sync interval
        if (state.watchTrackingTimer) clearInterval(state.watchTrackingTimer);
        state.watchTrackingTimer = setInterval(() => {
            if (state.watchSessionActive && state.currentVideoId) {
                flushWatchTimeToSupabase(state.currentVideoId);
            }
        }, CLOUD_SYNC_INTERVAL_MS);
    };

    /** Called on every timeupdate event — accumulates delta into localSeconds */
    const onWatchTimeUpdate = () => {
        const videoId = state.currentVideoId;
        if (videoId === null || videoId === undefined || !state.watchSessionActive) return;
        const video = DOMElements.videoPlayer;
        if (!video) return;

        const currentTime = video.currentTime;
        const delta = currentTime - state.watchLastTime;
        state.watchLastTime = currentTime;

        // Only count forward playback (ignore seeks backward)
        if (delta > 0 && delta < 5) { // ignore large jumps (seeks)
            if (!state.watchData[videoId]) {
                state.watchData[videoId] = { localSeconds: 0, cloudSeconds: 0, limitSeconds: 0 };
            }
            state.watchData[videoId].localSeconds += delta;
            saveLocalWatchTime(videoId);
            updateWatchTimeBadge(videoId);

            // Check if limit crossed mid-session — do NOT lock now, just stop tracking
            if (isVideoViewLimitLocked(videoId)) {
                state.watchSessionActive = false;
                if (DOMElements.watchTimeBadge) DOMElements.watchTimeBadge.style.display = 'none';
                flushWatchTimeToSupabase(videoId);
            }
        }
    };

    /** Unified helper called whenever video metadata (duration) is loaded */
    const handleVideoMetadata = (video) => {
        const videoId = state.currentVideoId;
        if (videoId === null || videoId === undefined || !video) return;

        const duration = video.duration;
        if (duration && !isNaN(duration)) {
            if (!state.watchData[videoId]) {
                state.watchData[videoId] = {
                    localSeconds: loadLocalWatchTime(videoId),
                    cloudSeconds: 0,
                    limitSeconds: 0
                };
            }
            state.watchData[videoId].limitSeconds = duration * WATCH_LIMIT_MULTIPLIER;

            // Check lock — if already over limit, show overlay on new open
            if (isVideoViewLimitLocked(videoId)) {
                if (video.currentTime < 2) {
                    video.pause();
                    DOMElements.videoLoadingOverlay.style.display = 'none';
                    showLockedOverlay();
                    if (state.plyrPlayer) {
                        try { state.plyrPlayer.pause(); } catch (e) { }
                    }
                    return;
                }
            }

            // Start tracking
            startWatchTracking(videoId);
            updateWatchTimeBadge(videoId);
        }
    };

    const markVideoCompleted = () => {
        if (state.currentVideoId === null || state.currentVideoId === undefined) return;
        const videoToMark = findVideoById(state.currentVideoId);
        if (videoToMark && !videoToMark.completed) {
            videoToMark.completed = true;
            saveVideoProgress();
            updateCourseProgress();
            updateLearningStreak();
            renderCourseModules();
        }
    };

    const renderCourseModules = () => {
        DOMElements.courseModulesContainer.innerHTML = '';
        if (state.courseSections.length === 0) {
            DOMElements.courseModulesContainer.innerHTML = `
                <div class="empty-content">
                    <i class="fas fa-video-slash"></i>
                    <p>No content available for this course yet.</p>
                </div>`;
            return;
        }

        const totalResCount = state.courseSections.reduce((acc, d) =>
            acc + d.videos.reduce((s, v) => s + (Array.isArray(v.resources) ? v.resources.length : 0), 0), 0);
        const getEl = (id) => (typeof document !== 'undefined' && typeof document.getElementById === 'function') ? document.getElementById(id) : null;
        const _isFresher = typeof isFresherCockpit === 'function' && isFresherCockpit();
        const searchWrap = getEl('sidebar-search-wrap');
        const searchInput = getEl('lms-resource-search');
        if (searchWrap) {
            searchWrap.style.display = totalResCount >= 25 ? 'block' : 'none';
            if (searchInput && !searchInput._mscWired) {
                searchInput._mscWired = true;
                searchInput.addEventListener('input', () => renderCourseModules());
            }
        }
        const query = (searchInput && searchInput.value ? searchInput.value : '').trim().toLowerCase();
        let matchedModules = 0;

        state.courseSections.forEach((day, dayIndex) => {
            const dayResourceCount = day.videos.reduce((s, v) => s + (Array.isArray(v.resources) ? v.resources.length : 0), 0);
            const dayDoneCount = _isFresher
                ? day.videos.reduce((s, v) => s + (Array.isArray(v.resources) ? v.resources.filter(r => isResDone(day.day_number, r.title)).length : 0), 0)
                : 0;
            const isDayCompleted = _isFresher
                ? (dayResourceCount > 0 && dayDoneCount === dayResourceCount)
                : day.videos.every(v => v.completed);
            const isDaySelected = day.videos.some(v => v.id === state.currentVideoId);
            const dayMatches = query && String(day.title || '').toLowerCase().includes(query);

            let sessionsHTML = '';
            let dayHasMatch = dayMatches;
            let dayMatchCount = 0;
            day.videos.forEach(video => {
                const isVideoCompleted = video.completed;
                const isVideoSelected = video.id === state.currentVideoId;

                let resourcesHTML = '';
                if (video.resources && video.resources.length > 0) {
                    const filtered = query && !dayMatches
                        ? video.resources.filter(r =>
                            String(r.title || '').toLowerCase().includes(query) ||
                            String(r.group || '').toLowerCase().includes(query) ||
                            String(r.meta || '').toLowerCase().includes(query))
                        : video.resources;
                    if (filtered.length > 0) {
                        dayHasMatch = true;
                        dayMatchCount += filtered.length;
                    }
                    const groups = {};
                    filtered.forEach(res => {
                        const groupKey = res.group || 'General Resources';
                        if (!groups[groupKey]) groups[groupKey] = [];
                        groups[groupKey].push(res);
                    });

                    if (filtered.length > 0) {
                        resourcesHTML += '<div class="sidebar-resource-list">';
                        for (const groupName in groups) {
                            if (groupName !== 'General Resources') {
                                resourcesHTML += `<h5 class="sidebar-resource-group-title">${groupName}</h5>`;
                            }
                            groups[groupName].forEach(resource => {
                                const safeResourceStr = encodeURIComponent(JSON.stringify(resource));
                                const doneCls = _isFresher && isResDone(day.day_number, resource.title) ? ' is-done' : '';
                                const iconCls = doneCls ? 'fas fa-check-circle' : getResourceIcon(resource.type);
                                resourcesHTML += `
                                    <div class="resource-item-sidebar${doneCls}" data-resource="${safeResourceStr}">
                                        <span class="resource-icon-sidebar"><i class="${iconCls}"></i></span>
                                        <span class="resource-title-sidebar">${resource.title}</span>
                                    </div>`;
                            });
                        }
                        resourcesHTML += '</div>';
                    }
                }

                // On the Fresher Study Cockpit (1 session per Day), clicking the Day header directly selects & opens it,
                // so omit the redundant "Open Day N" sub-row.
                const omitRedundantSubRow = _isFresher && day.videos.length === 1;
                if (omitRedundantSubRow) {
                    sessionsHTML += resourcesHTML;
                } else {
                    const sessionLabel = isCompactResourceCourse() && (day.title === video.title || String(day.title).endsWith(' · ' + video.title))
                        ? `Open Day ${day.day_number}` : video.title;
                    sessionsHTML += `
                        <div class="sub-video-item ${isVideoSelected ? 'active' : ''} ${isVideoCompleted ? 'completed' : ''}" data-video-id="${video.id}">
                            <div class="sub-video-header">
                                <i class="fas ${isVideoCompleted ? 'fa-check-circle' : 'fa-play-circle'}"></i>
                                <span>${sessionLabel}</span>
                            </div>
                        </div>
                        ${resourcesHTML}
                    `;
                }
            });

            if (query && !dayHasMatch) return;
            matchedModules++;
            const isExpanded = query ? true : day.expanded;
            const infoLabel = (query && !dayMatches && dayMatchCount > 0)
                ? `${dayMatchCount} ${dayMatchCount === 1 ? 'Match' : 'Matches'}`
                : (_isFresher && dayDoneCount > 0
                    ? `${dayDoneCount}/${dayResourceCount} Done`
                    : (_isFresher && day.videos.length > 1
                        ? `${day.videos.length} Videos · ${dayResourceCount} Items`
                        : (isCompactResourceCourse() && day.videos.length === 1 && dayResourceCount > 0
                            ? `${dayResourceCount} ${dayResourceCount === 1 ? 'Item' : 'Items'}`
                            : `${day.videos.length} Session${day.videos.length !== 1 ? 's' : ''}`)));

            const moduleDiv = document.createElement('div');
            moduleDiv.className = 'course-module';
            moduleDiv.innerHTML = `
                <div class="module-header ${isDaySelected ? 'active' : ''} ${isDayCompleted ? 'completed' : ''}" data-day-index="${dayIndex}">
                    <div class="module-title-container">
                        <i class="fas ${isDayCompleted ? 'fa-check-circle' : 'fa-play-circle'}"></i>
                        <h4>${day.title}</h4>
                    </div>
                    <div class="module-info">
                        <span>${infoLabel}</span>
                        <i class="fas ${isExpanded ? 'fa-chevron-up' : 'fa-chevron-down'}"></i>
                    </div>
                </div>
                <div class="module-content ${isExpanded ? 'expanded' : ''}">
                    ${sessionsHTML}
                </div>
            `;
            DOMElements.courseModulesContainer.appendChild(moduleDiv);
        });

        if (query && matchedModules === 0) {
            DOMElements.courseModulesContainer.innerHTML = `
                <div class="empty-content" style="padding: 1.5rem 1rem;">
                    <i class="fas fa-search"></i>
                    <p>No resources match "${query.replace(/[<>&"]/g, '')}".</p>
                </div>`;
            return;
        }

        DOMElements.courseModulesContainer.querySelectorAll('.module-header').forEach(el => {
            el.addEventListener('click', (e) => {
                const dayIndex = parseInt(el.dataset.dayIndex);
                if (!isNaN(dayIndex)) {
                    const dayObj = state.courseSections[dayIndex];
                    if (isFresherCockpit() && dayObj && dayObj.videos.length >= 1) {
                        const isInsideDay = dayObj.videos.some(v => v.id === state.currentVideoId);
                        if (!isInsideDay) {
                            dayObj.expanded = true;
                            selectVideo(dayObj.videos[0].id);
                        } else {
                            dayObj.expanded = !dayObj.expanded;
                            renderCourseModules();
                        }
                        return;
                    }
                    state.courseSections[dayIndex].expanded = !state.courseSections[dayIndex].expanded;
                    renderCourseModules();
                }
            });
        });

        DOMElements.courseModulesContainer.querySelectorAll('.sub-video-item').forEach(el => {
            el.addEventListener('click', (e) => {
                const videoId = parseInt(el.dataset.videoId);
                if (!isNaN(videoId)) {
                    selectVideo(videoId);
                }
            });
        });

        DOMElements.courseModulesContainer.querySelectorAll('.resource-item-sidebar').forEach(el => {
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                const resource = getResourceFromElement(el);
                if (resource) handleResourceClick(resource);
            });
        });
    };

    // Resolve a title from enrolled course rows; query strings never supply a bucket path or PDF URL.
    const getArticleshipResourceTarget = () => {
        const lms = articleshipLms();
        if (!lms || !lmsProgramme(state.courseSlug) || !state.user || !state.isEnrolled) return null;
        const params = new URLSearchParams(window.location.search);
        const rawSession = params.get('session') || '';
        if (!/^[1-9]\d{0,5}$/.test(rawSession)) return null;
        const video = findVideoById(Number(rawSession));
        if (!video) return null;
        const title = params.get('resource');
        // Only a programme PDF (articleship-program-v<N>/day-<d>/… or fresher-program-v<N>/day-<d>/…) of an enrolled
        // row; never a path from the URL. A title that matches no such row (not uploaded yet, renamed, a tool row or a
        // day-one file) still opens its Day's session.
        const resource = title ? video.resources?.find(item => item.title === title &&
            lms.isProgrammePdfPath(item.view_storage_path, state.courseSlug)) || null : null;
        const rawPage = params.get('page') || '1';
        const page = /^[1-9]\d{0,5}$/.test(rawPage) ? Number(rawPage) : 1;
        // A row of this Day that is not a programme PDF (a tool, an Excel sheet): the Day opens on its row, scrolled to.
        const row = title && !resource ? video.resources?.find(item => item.title === title) || null : null;
        return { video, resource, page, row };
    };

    // Scroll a deep-linked row (tool or download) into view on the Resources tab and flash it once.
    const highlightResourceRow = (title) => {
        const container = DOMElements.tabContents.resources;
        if (!container || !title) return;
        const item = [...container.querySelectorAll('.resource-item')]
            .find(li => (li.querySelector('.resource-title')?.textContent || '').trim() === title);
        if (!item) return;
        const group = item.closest('details');
        if (group) group.open = true;
        const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        item.classList.remove('resource-item-target');
        void item.offsetWidth; // restart the flash on a second deep link to the same row
        item.classList.add('resource-item-target');
        requestAnimationFrame(() => item.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' }));
        setTimeout(() => item.classList.remove('resource-item-target'), 2600);
    };

    const loadVideoProgress = async () => {
        const savedVideos = localStorage.getItem(`courseVideos_${state.courseSlug}`);
        if (savedVideos) {
            try {
                const completedVideos = JSON.parse(savedVideos);
                state.courseSections.forEach(section => {
                    section.videos.forEach(video => {
                        if (completedVideos[video.id] === true) video.completed = true;
                    });
                });
            } catch (e) { console.error("Error parsing progress", e); }
        }
        updateCourseProgress();

        // Fetch cloud watch-time data before selecting first video
        await fetchWatchTimeForCourse();

        const target = getArticleshipResourceTarget();
        if (target) {
            await selectVideo(target.video.id);
            if (state.user && state.isEnrolled) {
                setActiveTab('resources');
                if (target.resource && articleshipLms()?.copyMode(target.resource)) {
                    // A copyable row opens in the reader in place of this page, so Back returns to the tool that linked here.
                    await openCopyResource(target.resource, target.page, { deepLink: true });
                } else if (target.resource) {
                    await openResourceViewer(target.resource, 'pdf', target.page);
                } else if (target.row) {
                    highlightResourceRow(target.row.title);
                }
            }
            return;
        }
        const lastVideoId = localStorage.getItem(`lastVideoId_${state.courseSlug}`);
        if (lastVideoId && findVideoById(parseInt(lastVideoId))) {
            selectVideo(parseInt(lastVideoId));
        } else if (state.courseSections.length > 0 && state.courseSections[0].videos.length > 0) {
            selectVideo(state.courseSections[0].videos[0].id);
        }
    };

    const logFrontendError = async (message, stack, source) => {
        if (typeof window.reportFrontendError === 'function') {
            window.reportFrontendError(message, stack, source);
        }
    };

    const loadCourseVideos = async () => {
        DOMElements.loadingVideosMeta.style.display = 'flex';
        DOMElements.loadingVideosSidebar.style.display = 'block';
        try {
            const { data: videoMetadata, error: metadataError } = await supabase
                .from('videos').select('video_number, title, description, day_number, resources, industrial_training_path')
                .eq('course', state.courseSlug).order('day_number', { ascending: true })
                .order('video_number', { ascending: true });

            if (metadataError) throw metadataError;

            const videosByDay = {};
            if (videoMetadata && videoMetadata.length > 0) {
                videoMetadata.forEach(meta => {
                    const tsPathRaw = meta.industrial_training_path;
                    const tsPath = (tsPathRaw && tsPathRaw.trim().toLowerCase() !== 'none') ? tsPathRaw.trim() : null;

                    const day = (meta.day_number !== undefined && meta.day_number !== null) ? meta.day_number : 1;
                    let parsedResources = [];
                    if (meta.resources) {
                        if (typeof meta.resources === 'string') {
                            try { parsedResources = JSON.parse(meta.resources); } catch (e) { console.warn("Error parsing resources", e); }
                        } else if (Array.isArray(meta.resources)) {
                            parsedResources = meta.resources;
                        }
                    }

                    if (!videosByDay[day]) videosByDay[day] = [];
                    videosByDay[day].push({
                        id: meta.video_number,
                        fileName: null,
                        hlsPath: tsPath,
                        title: meta.title || `Content for Day ${day}`,
                        description: meta.description || '',
                        resources: parsedResources,
                        completed: false
                    });
                });
            }

            state.courseSections = Object.keys(videosByDay).map(dayNum => {
                const dayVideos = videosByDay[dayNum];
                const mainVideo = dayVideos[0] || {};
                const parsedDay = parseInt(dayNum);
                return {
                    day_number: parsedDay,
                    title: courses[state.courseSlug]?.dayTitles?.[parsedDay]
                        ? `Day ${parsedDay} · ${courses[state.courseSlug].dayTitles[parsedDay]}`
                        : mainVideo.title || (parsedDay === 0 ? 'Day 0' : `Day ${parsedDay}`),
                    expanded: parsedDay === 1 || parsedDay === 0, videos: dayVideos, mainVideo: mainVideo
                };
            }).sort((a, b) => a.day_number - b.day_number);

            const totalVideos = videoMetadata ? videoMetadata.length : 0;
            if (totalVideos > 0) {
                if (typeof isFresherCockpit === 'function' && isFresherCockpit()) {
                    const totalRes = state.courseSections.reduce((acc, s) => acc + s.videos.reduce((a, v) => a + (v.resources ? v.resources.length : 0), 0), 0);
                    DOMElements.totalVideosCount.textContent = `${state.courseSections.length} Days · ${totalRes} Resources`;
                    document.title = 'MSC CA Fresher Program | My Student Club LMS';
                    document.body.classList.add('fresher-lms-active');
                    fresherCockpitState.domain = readSharedFresherDomain();
                } else {
                    DOMElements.totalVideosCount.textContent = `${totalVideos} Sessions`;
                }
                DOMElements.totalVideosMeta.style.display = 'flex';
            }
            try {
                await loadVideoProgress();
            } catch (progressError) {
                // Progress, watch time or opening the last session failed: the Days list must still show.
                logFrontendError(progressError.message, progressError.stack, 'loadCourseVideos:progress');
            }
            renderCourseModules();
        } catch (error) {
            logFrontendError(error.message, error.stack, 'loadCourseVideos');
        } finally {
            DOMElements.loadingVideosMeta.style.display = 'none';
            DOMElements.loadingVideosSidebar.style.display = 'none';
        }
    };

    const getDeviceUuid = () => {
        const UUID_KEY = 'msc_lms_device_uuid';
        try {
            let uuid = localStorage.getItem(UUID_KEY);

            if (!uuid) {
                const cookieMatch = document.cookie.match(new RegExp('(?:^|; )' + UUID_KEY + '=([^;]*)'));
                if (cookieMatch && cookieMatch[1]) {
                    uuid = decodeURIComponent(cookieMatch[1]);
                }
            }

            if (!uuid) {
                uuid = sessionStorage.getItem(UUID_KEY);
            }

            if (!uuid) {
                if (typeof crypto !== 'undefined' && crypto.randomUUID) {
                    uuid = crypto.randomUUID();
                } else {
                    uuid = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 11);
                }
            }

            try { localStorage.setItem(UUID_KEY, uuid); } catch (e) { }
            try { sessionStorage.setItem(UUID_KEY, uuid); } catch (e) { }
            try {
                const maxAge = 60 * 60 * 24 * 730; // 2 years
                document.cookie = `${UUID_KEY}=${encodeURIComponent(uuid)}; path=/; max-age=${maxAge}; SameSite=Lax`;
            } catch (e) { }

            return uuid;
        } catch (e) {
            return 'dev_fallback_' + Math.random().toString(36).substring(2, 11);
        }
    };

    const getCoarseHardwareProfile = () => {
        const ua = navigator.userAgent || '';

        let os = 'UnknownOS';
        if (/windows/i.test(ua)) os = 'Win';
        else if (/macintosh|mac os x/i.test(ua)) os = 'Mac';
        else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
        else if (/android/i.test(ua)) os = 'Android';
        else if (/linux/i.test(ua)) os = 'Linux';

        let browser = 'UnknownBrowser';
        if (/edg/i.test(ua)) browser = 'Edge';
        else if (/chrome|crios/i.test(ua)) browser = 'Chrome';
        else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
        else if (/safari/i.test(ua) && !/chrome/i.test(ua)) browser = 'Safari';
        else if (/opera|opr/i.test(ua)) browser = 'Opera';

        let deviceType = 'Desktop';
        if (/mobile/i.test(ua)) deviceType = 'Mobile';
        if (/ipad|tablet/i.test(ua)) deviceType = 'Tablet';

        const screenW = screen.width || 0;
        const screenH = screen.height || 0;
        const maxDim = Math.round(Math.max(screenW, screenH) / 100) * 100;
        const minDim = Math.round(Math.min(screenW, screenH) / 100) * 100;
        const normRes = `${maxDim}x${minDim}`;

        const cores = navigator.hardwareConcurrency || 0;
        const touch = navigator.maxTouchPoints || 0;
        const lang = (navigator.language || '').slice(0, 2);

        let tz = '';
        try {
            tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        } catch (e) { }

        const profileStr = `${os}_${browser}_${deviceType}_${normRes}_c${cores}_t${touch}_${lang}_${tz}`;

        let hash = 0;
        for (let i = 0; i < profileStr.length; i++) {
            const char = profileStr.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash = hash & hash;
        }

        return {
            os,
            browser,
            deviceType,
            normRes,
            profileStr,
            hashStr: 'CFP_' + Math.abs(hash)
        };
    };

    const getDeviceFingerprint = () => {
        const STORAGE_KEY = 'msc_lms_device_fp';
        try {
            const stored = localStorage.getItem(STORAGE_KEY);
            if (stored && stored.startsWith('FP_')) {
                return stored;
            }

            const uuid = getDeviceUuid();
            const coarse = getCoarseHardwareProfile();
            const fp = `FP_${uuid}_${coarse.hashStr}`;

            try { localStorage.setItem(STORAGE_KEY, fp); } catch (e) { }
            return fp;
        } catch (e) {
            const uuid = getDeviceUuid();
            return `FP_${uuid}_CFP_FALLBACK`;
        }
    };

    const checkDeviceLimit = async () => {
        const hostname = window.location.hostname;
        if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '192.168.56.1' || hostname.startsWith('192.168.') || hostname.startsWith('10.') || hostname.startsWith('172.')) {
            return true;
        }
        const MAX_ALLOWED_DEVICES = 2;
        try {
            if (!state.user || !state.user.id) return true;
            const currentFp = getDeviceFingerprint();
            const currentUuid = getDeviceUuid();
            const currentCoarse = getCoarseHardwareProfile();

            // Fetch registered devices for this user
            const { data: devices, error } = await supabase
                .from('user_devices')
                .select('fingerprint')
                .eq('user_id', state.user.id);

            if (error) return true;

            const registeredFingerprints = devices ? devices.map(d => d.fingerprint) : [];

            // 1. Exact fingerprint match
            if (registeredFingerprints.includes(currentFp)) {
                return true;
            }

            // 2. Check if current device persistent UUID matches any existing registered fingerprint
            const isUuidMatched = registeredFingerprints.some(fp => fp.includes(currentUuid));
            if (isUuidMatched) {
                return true;
            }

            // 3. Coarse hardware profile match (same OS + Browser + DeviceType + coarse resolution)
            const isCoarseMatched = registeredFingerprints.some(fp => {
                if (fp.includes(currentCoarse.hashStr)) return true;
                if (fp.includes(currentCoarse.os) && fp.includes(currentCoarse.browser)) return true;
                return false;
            });

            if (isCoarseMatched) {
                return true;
            }

            // 4. Register new device if under MAX_ALLOWED_DEVICES
            if (registeredFingerprints.length < MAX_ALLOWED_DEVICES) {
                const { error: insertError } = await supabase
                    .from('user_devices')
                    .insert({ user_id: state.user.id, fingerprint: currentFp });

                if (insertError) {
                    if (insertError.code === '23505') {
                        return true;
                    }
                    return true; // Don't block on insert errors
                }
                return true;
            }

            // More than MAX_ALLOWED_DEVICES registered
            return false;
        } catch (err) {
            console.warn("Device verification failed gracefully:", err);
            // Graceful degradation: allow user access on check failure
            return true;
        }
    };

    // The earlier Fresher batch (Nov 2025 to Mar 2026) was moved to its own course at the relaunch. One of them who
    // opens the old link (bookmark, welcome mail, the app's last course) and is not in this batch lands on their own
    // course instead of "not enrolled". Returns that URL, or null.
    const earlierBatchUrl = (slug, courses, pathname) => {
        if (slug !== 'msc-ca-freshers-program') return null;
        const held = (courses || []).map(course => String(course || '').trim().toLowerCase());
        if (!held.includes('msc-ca-freshers-program-legacy')) return null;
        return (pathname || '/learning-management-system/course') + '?course=msc-ca-freshers-program-legacy';
    };

    const checkEnrollment = async () => {
        try {
            const { data: enrollments, error } = await supabase
                .from('enrollment')
                .select('course')
                .eq('uuid', state.user.id);

            const isMatch = !error && (enrollments || []).some(e => {
                const enrolled = (e.course || '').trim().toLowerCase();
                const normalizedEnrolled = slugAliases[enrolled] || enrolled;
                return normalizedEnrolled === state.courseSlug || enrolled === state.courseSlug;
            });

            const moved = !error && !isMatch && earlierBatchUrl(state.courseSlug, (enrollments || []).map(e => e.course), window.location.pathname);
            if (moved) {
                window.location.replace(moved);
                return;
            }
            if (error || !isMatch) {
                state.isEnrolled = false;
                DOMElements.enrollmentModal.style.display = 'flex';
            } else {
                state.isEnrolled = true;
                DOMElements.enrollmentModal.style.display = 'none';

                // Perform device limit check
                const isDeviceAllowed = await checkDeviceLimit();
                if (!isDeviceAllowed) {
                    const deviceLimitModal = document.getElementById('device-limit-modal');
                    if (deviceLimitModal) {
                        deviceLimitModal.style.display = 'flex';

                        // Setup contact support redirect
                        const supportBtn = document.getElementById('device-limit-support-btn');
                        if (supportBtn) {
                            supportBtn.addEventListener('click', () => {
                                window.location.href = 'https://www.mystudentclub.com/contact';
                            });
                        }
                    }
                    return;
                }

                if (DOMElements.loadingEnrollmentScreen) {
                    DOMElements.loadingEnrollmentScreen.style.display = 'none';
                }
                DOMElements.coursePageContent.style.display = 'block';
                if (DOMElements.footer) DOMElements.footer.style.display = 'block';
                await loadCourseVideos();
            }
        } catch (error) {
            console.error('Enrollment verification failed:', error);
            state.isEnrolled = false;
            DOMElements.enrollmentModal.style.display = 'flex';
        } finally {
            if (DOMElements.loadingEnrollmentScreen) {
                DOMElements.loadingEnrollmentScreen.style.display = 'none';
            }
        }
    };



    const loadDynamicBanner = async () => {
        try {
            // Fetch the most recent active banner
            const { data: banners, error } = await supabase
                .from('course_banner')
                .select('*')
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (error || !banners || !banners.heading) return;

            const bannerDiv = document.getElementById('course-dynamic-banner');
            bannerDiv.innerHTML = `
                <div class="stylish-banner">
                    <div class="banner-content">
                        <span class="banner-text">${banners.heading}</span>
                        ${banners.link ? `<a href="${banners.link}" class="banner-link">Learn More <i class="fas fa-arrow-right"></i></a>` : ''}
                    </div>
                </div>
            `;
            bannerDiv.style.display = 'block';
        } catch (err) {
            console.warn("Dynamic banner load failed", err);
        }
    };

    const checkAuth = async () => {
        let session = null;
        try {
            const res = await supabase.auth.getSession();
            session = res?.data?.session;
        } catch (e) {
            console.warn("getSession error:", e);
        }

        if (!session && window.__mscSession) {
            session = window.__mscSession;
        }

        if (!session) {
            try {
                const userRes = await supabase.auth.getUser();
                if (userRes?.data?.user) {
                    session = { user: userRes.data.user };
                }
            } catch (e) {}
        }

        if (session && session.user) {
            state.user = session.user;
            if (DOMElements.userDisplayName) DOMElements.userDisplayName.textContent = session.user.user_metadata?.first_name || session.user.email.split('@')[0];
            if (DOMElements.profileDropdownName) DOMElements.profileDropdownName.textContent = session.user.user_metadata?.full_name || session.user.email.split('@')[0];
            if (DOMElements.profileDropdownEmail) DOMElements.profileDropdownEmail.textContent = session.user.email;
            await checkEnrollment();
            await loadDynamicBanner();
        } else {
            const storageKey = 'sb-izsggdtdiacxdsjjncdq-auth-token';
            const stored = localStorage.getItem(storageKey);
            if (!stored) {
                const returnUrl = encodeURIComponent(window.location.pathname + window.location.search);
                window.location.href = `/login.html?redirect=${returnUrl}`;
            }
        }
    };

    const fetchComments = async () => {
        if (!state.currentVideoId) return;
        DOMElements.commentsLoader.style.display = 'block';
        DOMElements.commentListContainer.innerHTML = '';
        try {
            const { data, error } = await supabase.from('video_comments').select('*')
                .eq('course_slug', state.courseSlug).eq('video_id', state.currentVideoId.toString())
                .order('created_at', { ascending: false });

            if (error) throw error;
            state.comments = data || [];
            if (state.comments.length === 0) {
                DOMElements.commentListContainer.innerHTML = `<div style="color: #64748b; font-style: italic;">No comments yet. Be the first to start the discussion!</div>`;
            } else {
                state.comments.forEach(comment => {
                    const commentEl = document.createElement('div');
                    commentEl.className = 'comment-item';
                    commentEl.innerHTML = `
                        <div class="comment-header">
                            <span class="comment-author">${comment.user_email.split('@')[0]}</span>
                            <span class="comment-date">${new Date(comment.created_at).toLocaleDateString()}</span>
                        </div>
                        <div class="comment-body">${comment.content}</div>`;
                    DOMElements.commentListContainer.appendChild(commentEl);
                });
            }
        } catch (error) {
            console.error('Error fetching comments:', error);
        } finally {
            DOMElements.commentsLoader.style.display = 'none';
        }
    };

    const initializePlyr = (qualityConfig = null) => {
        // Plyr cleanup is now handled in selectVideo before calling this function

        const options = {
            controls: ['play-large', 'rewind', 'play', 'fast-forward', 'progress', 'current-time', 'mute', 'volume', 'settings', 'fullscreen'],
            settings: ['speed'],
            speed: { selected: 1, options: [0.5, 0.75, 1, 1.25, 1.5, 2] },
            seekTime: 10,
            keyboard: { focused: true, global: true },
            tooltips: { controls: true, seek: true },
            hideControls: true,
            clickToPlay: true,
            resetOnEnd: false
        };

        if (qualityConfig) {
            options.settings.push('quality');
            options.quality = qualityConfig;
            options.i18n = { qualityLabel: { 0: 'Auto' } };
            // Add labels for resolutions
            qualityConfig.options.forEach(opt => {
                if (opt !== 0) options.i18n.qualityLabel[opt] = `${opt}p`;
            });
        }

        state.plyrPlayer = new Plyr(DOMElements.videoPlayer, options);

        // Re-attach event listeners
        state.plyrPlayer.on('play', () => {
            state.isPlaying = true;
            // Resume tracking on play (e.g. after pause)
            if (state.currentVideoId && !state.watchSessionActive) {
                state.watchLastTime = DOMElements.videoPlayer ? DOMElements.videoPlayer.currentTime : 0;
                state.watchSessionActive = true;
            }
        });
        state.plyrPlayer.on('pause', () => {
            state.isPlaying = false;
            state.watchSessionActive = false;
            flushWatchTimeToSupabase(state.currentVideoId);
        });
        state.plyrPlayer.on('timeupdate', onWatchTimeUpdate);
        state.plyrPlayer.on('ended', markVideoCompleted);
        state.plyrPlayer.on('ended', () => {
            state.watchSessionActive = false;
            flushWatchTimeToSupabase(state.currentVideoId);
        });
        state.plyrPlayer.on('loadedmetadata', () => handleVideoMetadata(DOMElements.videoPlayer));
        state.plyrPlayer.on('ready', () => handleVideoMetadata(DOMElements.videoPlayer));
        state.plyrPlayer.on('enterfullscreen', () => { state.isFullscreen = true; });
        state.plyrPlayer.on('exitfullscreen', () => { state.isFullscreen = false; });
    };



    const selectVideo = async (videoId) => {
        // Flush watch time for previous video before switching
        await stopWatchTracking(true);

        state.retryCount = 0;
        DOMElements.videoLoadingOverlay.style.display = 'flex';
        state.currentVideoId = videoId;

        DOMElements.noVideoSelectedPlaceholder.style.display = 'none';
        DOMElements.videoSectionContainer.style.display = 'block';
        hideLockedOverlay();
        if (DOMElements.watchTimeBadge) DOMElements.watchTimeBadge.style.display = 'none';

        const currentVideo = findVideoById(videoId);

        // --- Check view limit BEFORE loading the video ---
        // Initialise watchData entry for this video from localStorage
        if (!state.watchData[videoId]) {
            state.watchData[videoId] = {
                localSeconds: loadLocalWatchTime(videoId),
                cloudSeconds: 0,
                limitSeconds: 0   // will be set after loadedmetadata
            };
        }

        // Cleanup in correct order: Plyr first, then HLS
        if (state.plyrPlayer) {
            state.plyrPlayer.destroy();
            state.plyrPlayer = null;
        }
        if (state.hlsInstance) {
            state.hlsInstance.destroy();
            state.hlsInstance = null;
        }

        // Re-query video element after Plyr destruction (Plyr may have replaced/moved it)
        DOMElements.videoPlayer = document.getElementById('video-player');
        DOMElements.videoPlayer.removeAttribute('src');
        DOMElements.videoPlayer.load(); // Stop previous video buffering

        // Check if video has HLS path (industrial training) or regular file
        if (currentVideo && !currentVideo.hlsPath && !currentVideo.fileName) {
            try {
                const { data: rpcData } = await supabase.rpc('get_video_link', {
                    course_name_param: state.courseSlug,
                    video_number_param: videoId
                });
                if (rpcData) {
                    currentVideo.fileName = rpcData.trim();
                }
            } catch (e) {
                console.warn("RPC video link load error:", e);
            }
        }

        if (currentVideo && (currentVideo.hlsPath || currentVideo.fileName)) {
            DOMElements.videoPlayerContainer.style.display = 'block';
            DOMElements.noVideoMessagePlayer.style.display = 'none';

            if (currentVideo.hlsPath) {
                // HLS streaming for industrial training with Happy Eyeballs logic
                const HLS_DOMAINS = {
                    SKIRRO_V2: 'https://skirrov2.com',
                    ONE_SKIRRO_V2: 'https://one.skirrov2.com',
                    TWO_SKIRRO_V2: 'https://two.skirrov2.com',
                    THREE_SKIRRO_V2: 'https://three.skirrov2.com',
                    FOUR_SKIRRO_V2: 'https://four.skirrov2.com',
                    FIVE_SKIRRO_V2: 'https://five.skirrov2.com',
                    SKIRRO: 'https://skirro-main.com',
                    ZEROHOP: 'https://zerohop.bhansalimanan55.workers.dev',
                    NORM: 'https://norm.skirro.com'
                };

                // Current active domain, defaults to SKIRRO_V2
                let activeHlsDomain = HLS_DOMAINS.SKIRRO_V2;

                // Sorted list of domains by speed (fastest first)
                // Default order until race completes
                let sortedHlsDomains = [
                    HLS_DOMAINS.SKIRRO_V2,
                    HLS_DOMAINS.ONE_SKIRRO_V2,
                    HLS_DOMAINS.TWO_SKIRRO_V2,
                    HLS_DOMAINS.THREE_SKIRRO_V2,
                    HLS_DOMAINS.FOUR_SKIRRO_V2,
                    HLS_DOMAINS.FIVE_SKIRRO_V2,
                    HLS_DOMAINS.SKIRRO,
                    HLS_DOMAINS.ZEROHOP
                ];

                // Stats for TTFB tracking
                let domainStats = {};
                Object.values(HLS_DOMAINS).forEach(d => {
                    domainStats[d] = { totalTtfb: 0, count: 0, avgTtfb: 0, failures: 0 };
                });
                let consecutiveStatsFailures = 0;
                let isRelaxedMode = false;

                const getUrlWithActiveDomain = (url) => {
                    try {
                        const urlObj = new URL(url);
                        // If the URL matches one of our domains, replace it with the active one
                        if (Object.values(HLS_DOMAINS).some(d => url.startsWith(d))) {
                            const activeUrlObj = new URL(activeHlsDomain);
                            urlObj.hostname = activeUrlObj.hostname;
                            urlObj.protocol = activeUrlObj.protocol;
                            return urlObj.toString();
                        }
                        return url;
                    } catch (e) {
                        return url;
                    }
                };

                const switchDomainOnLag = () => {
                    const oldDomain = activeHlsDomain;

                    if (sortedHlsDomains.length === 0) {
                        activeHlsDomain = HLS_DOMAINS.NORM;
                    } else {
                        // RELAXED MODE CHECK:
                        // If we have cycled through all domains and they all failed strict check (or seem slow),
                        // switch to the "Best Average" domain and relax the timeout.
                        if (!isRelaxedMode && consecutiveStatsFailures >= sortedHlsDomains.length) {
                            console.warn("All domains failing strict 1.5s check. Entering RELAXED MODE.");
                            isRelaxedMode = true;

                            let bestDomain = null;
                            let minAvg = Infinity;

                            sortedHlsDomains.forEach(d => {
                                const stats = domainStats[d];
                                if (stats && stats.count > 0 && stats.avgTtfb < minAvg) {
                                    minAvg = stats.avgTtfb;
                                    bestDomain = d;
                                }
                            });

                            if (bestDomain) {
                                activeHlsDomain = bestDomain;
                                console.log(`Relaxed Mode: Switching to best average domain: ${bestDomain} (Avg: ${minAvg.toFixed(0)}ms)`);
                                return; // Done switching
                            }
                        }

                        // Normal Cyclical Switch
                        let currentIndex = sortedHlsDomains.indexOf(activeHlsDomain);
                        let nextIndex = (currentIndex + 1) % sortedHlsDomains.length;
                        if (currentIndex === -1) nextIndex = 0;

                        activeHlsDomain = sortedHlsDomains[nextIndex];
                    }
                    console.log(`Lag detected. Switching domain from ${oldDomain} to ${activeHlsDomain}`);
                };

                const startHls = (initialBaseUrl) => {
                    // Start with the passed URL, but effective domain will be set by race
                    activeHlsDomain = initialBaseUrl;

                    // Race and Sort domains
                    const runDynamicRace = () => {
                        const domains = [
                            HLS_DOMAINS.SKIRRO_V2,
                            HLS_DOMAINS.ONE_SKIRRO_V2,
                            HLS_DOMAINS.TWO_SKIRRO_V2,
                            HLS_DOMAINS.THREE_SKIRRO_V2,
                            HLS_DOMAINS.FOUR_SKIRRO_V2,
                            HLS_DOMAINS.FIVE_SKIRRO_V2,
                            HLS_DOMAINS.SKIRRO,
                            HLS_DOMAINS.ZEROHOP
                        ];

                        const newSortedList = [];
                        let firstWinnerFound = false;

                        domains.forEach(domain => {
                            fetch(domain, { method: 'HEAD', mode: 'no-cors' })
                                .then(() => {
                                    // Success - Push to list in order of arrival
                                    newSortedList.push(domain);

                                    // If this is the FIRST one to return, it's our winner (fastest)
                                    if (!firstWinnerFound) {
                                        firstWinnerFound = true;
                                        console.log(`Fastest domain found: ${domain}`);
                                        if (activeHlsDomain !== domain) {
                                            activeHlsDomain = domain;
                                            console.log(`Switching active domain to: ${domain}`);
                                        }
                                        // Immediately likely to be the only one for a split second, so enable it
                                        sortedHlsDomains = [domain];
                                    } else {
                                        // As others return, update the full list
                                        sortedHlsDomains = [...newSortedList];
                                    }
                                })
                                .catch((e) => {
                                    console.warn(`Domain ${domain} unreachable/failed`, e);
                                    // Do NOT add to list.
                                });
                        });
                    };

                    // Start the race in background
                    runDynamicRace();

                    const hlsUrl = `${activeHlsDomain}/${encodeURIComponent(currentVideo.hlsPath)}/master.m3u8`;

                    if (Hls.isSupported()) {
                        if (state.hlsInstance) {
                            state.hlsInstance.destroy();
                        }

                        // Configure HLS with xhrSetup to use the active domain
                        state.hlsInstance = new Hls({
                            maxBufferLength: 30,
                            startLevel: -1,
                            xhrSetup: function (xhr, url) {
                                // Rewrite URL to use the currently active domain
                                const newUrl = getUrlWithActiveDomain(url);
                                if (newUrl !== url) {
                                    xhr.open('GET', newUrl, true);
                                }
                            }
                        });



                        // TTFB Monitoring (Strict 20s as per user request)
                        let ttfbTimer = null;
                        let ttfbStartTime = 0;
                        let strictThreshold = 20000; // 20s Strict default

                        // In Relaxed Mode, give more time based on average
                        if (isRelaxedMode) {
                            const stats = domainStats[activeHlsDomain];
                            if (stats && stats.avgTtfb > 0) {
                                strictThreshold = Math.max(1500, stats.avgTtfb * 1.5);
                            } else {
                                strictThreshold = 3000;
                            }
                            console.log(`Relaxed Mode active. Strict Threshold increased to ${strictThreshold.toFixed(0)}ms`);
                        }

                        state.hlsInstance.on(Hls.Events.FRAG_LOADING, () => {
                            ttfbStartTime = performance.now();
                            if (ttfbTimer) clearTimeout(ttfbTimer);

                            ttfbTimer = setTimeout(() => {
                                const elapsed = performance.now() - ttfbStartTime;
                                console.warn(`Strict TTFB Timeout! Domain ${activeHlsDomain} took >${strictThreshold}ms. Switching...`);

                                consecutiveStatsFailures++;
                                state.hlsInstance.stopLoad(); // Abort
                                switchDomainOnLag();
                                state.hlsInstance.startLoad(); // Restart on new domain
                            }, strictThreshold);
                        });

                        state.hlsInstance.on(Hls.Events.FRAG_LOAD_PROGRESS, () => {
                            // First byte received, clear strict TTFB timer (1.5s)
                            if (ttfbTimer) {
                                clearTimeout(ttfbTimer);
                                ttfbTimer = null;
                            }


                        });




                        state.hlsInstance.on(Hls.Events.FRAG_LOADED, (event, data) => {
                            if (ttfbTimer) { clearTimeout(ttfbTimer); ttfbTimer = null; }

                            // Update Stats
                            if (data.stats) {
                                const ttfb = data.stats.tfirst - data.stats.trequest;
                                const stats = domainStats[activeHlsDomain];
                                if (stats) {
                                    stats.totalTtfb += ttfb;
                                    stats.count++;
                                    stats.avgTtfb = stats.totalTtfb / stats.count;
                                }
                            }

                            // If successful in strict mode, reset failure count
                            if (!isRelaxedMode) {
                                consecutiveStatsFailures = 0;
                            }
                        });



                        state.hlsInstance.loadSource(hlsUrl);
                        state.hlsInstance.attachMedia(DOMElements.videoPlayer);

                        state.hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
                            DOMElements.videoLoadingOverlay.style.display = 'none';

                            let qualityConfig = null;

                            // Update Plyr quality options with HLS levels
                            if (state.hlsInstance.levels.length > 0) {
                                const levels = state.hlsInstance.levels;
                                const availableQualities = levels.map(l => l.height);
                                // Get unique qualities sorted descending, add 0 for Auto
                                const uniqueQualities = [...new Set(availableQualities)].sort((a, b) => b - a);
                                const qualityOptions = [0, ...uniqueQualities]; // 0 = Auto

                                qualityConfig = {
                                    default: 0,
                                    options: qualityOptions,
                                    forced: true,
                                    onChange: (quality) => {
                                        if (state.hlsInstance) {
                                            if (quality === 0) {
                                                state.hlsInstance.currentLevel = -1;
                                            } else {
                                                const idx = state.hlsInstance.levels.findIndex(l => l.height === quality);
                                                if (idx !== -1) state.hlsInstance.currentLevel = idx;
                                            }
                                        }
                                    }
                                };
                            }

                            // Initialize Plyr now that we have quality options
                            initializePlyr(qualityConfig);
                            try {
                                const playPromise = state.plyrPlayer.play();
                                if (playPromise) {
                                    playPromise.catch(e => {
                                        // Ignore autoplay policies and aborts
                                        if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') {
                                            console.warn("Autoplay failed", e);
                                        }
                                    });
                                }
                            } catch (e) { }
                        });

                        state.hlsInstance.on(Hls.Events.ERROR, (event, data) => {
                            if (data.fatal) {
                                console.error('HLS Fatal Error:', data);

                                // Handle Network Errors with our Specific Lag Logic
                                if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                                    console.warn("Network error detected (lag/timeout). Checking fallback logic...");

                                    // Check if this is a fatal network error that might require NORM
                                    // We only switch to NORM if we've cycled through primaries and still have issues? 
                                    // OR simpler: if we get a strict network error, we can try switching to NORM if
                                    // we are desperate. But user said "only use it when error happens from network(quic error mainly)"

                                    const isFatalNetwork = data.fatal || data.response?.code === 0 || data.response?.code === 404;

                                    if (isFatalNetwork &&
                                        (activeHlsDomain === HLS_DOMAINS.SKIRRO_V2 ||
                                            activeHlsDomain === HLS_DOMAINS.SKIRRO ||
                                            activeHlsDomain === HLS_DOMAINS.ZEROHOP)) {

                                        // If we are seeing fatal network errors, we might want to try NORM
                                        // But let's stick to the cycle first. If the cycle brings us back to start 
                                        // repeatedly, maybe then NORM?
                                        // For now, let's keep the simple cycle for lag, 
                                        // BUT if we are *explicitly* told to use Norm for fatal network errors:

                                        // Let's rely on switchDomainOnLag() to cycle through primaries.
                                        // If we want to use Norm, we'd need to track failures. 
                                        // Given the request "remove norm... and only use it when error happens from network",
                                        // we can add a check here.

                                        // If we are already on a fallback and failing -> NORM?
                                        // Let's stick to the loop for now unless we can confirm ALL failed.
                                        // Since we can't easily track global state across reloads without more vars,
                                        // we will just treat network error as "lag" and switch to next primary.

                                        switchDomainOnLag();
                                        state.hlsInstance.startLoad();
                                        return;
                                    }

                                    // If we are ALREADY on NORM and erroring, what then?
                                    if (activeHlsDomain === HLS_DOMAINS.NORM) {
                                        // Loop back to start
                                        activeHlsDomain = HLS_DOMAINS.SKIRRO_V2;
                                        state.hlsInstance.startLoad();
                                        return;
                                    }

                                    switchDomainOnLag();
                                    state.hlsInstance.startLoad();
                                    return;
                                }

                                switch (data.type) {
                                    case Hls.ErrorTypes.MEDIA_ERROR:
                                        state.hlsInstance.recoverMediaError();
                                        break;
                                    default:
                                        state.hlsInstance.destroy();
                                        break;
                                }
                            }
                        });
                    } else if (DOMElements.videoPlayer.canPlayType('application/vnd.apple.mpegurl')) {
                        // Safari native HLS logic
                        // Note: Safari Native doesn't support the background domain switching easily
                        // We will just use the initial URL and simple error fallback

                        DOMElements.videoPlayer.src = hlsUrl;
                        initializePlyr(null);

                        const onError = (e) => {
                            console.warn("Safari Native HLS error", e);
                            // Simple toggle for Safari native if it fails completely
                            if (activeHlsDomain === HLS_DOMAINS.ZEROHOP) {
                                startHls(HLS_DOMAINS.SKIRRO);
                            }
                        };
                        DOMElements.videoPlayer.addEventListener('error', onError, { once: true });

                        try {
                            const p = state.plyrPlayer.play();
                            if (p) p.catch(e => { if (e.name !== 'NotAllowedError') console.warn(e); });
                        } catch (e) { }
                    }
                };

                // Start with QUIC/Default
                startHls(QUIC_BASE_URL);

            } else {
                // Regular MP4 streaming — use native video player (no Plyr)
                // Native player has its own loading spinner; hide our custom HTML overlay immediately
                DOMElements.videoLoadingOverlay.style.display = 'none';
                DOMElements.videoPlayer.setAttribute('controls', '');
                DOMElements.videoPlayer.src = `https://advertisement.bhansalimanan55.workers.dev/stream/${encodeURIComponent(currentVideo.fileName)}`;
                DOMElements.videoPlayer.load();
                DOMElements.videoPlayer.addEventListener('ended', markVideoCompleted, { once: true });
                DOMElements.videoPlayer.addEventListener('loadedmetadata', () => handleVideoMetadata(DOMElements.videoPlayer), { once: true });
            }
        } else {
            DOMElements.videoPlayerContainer.style.display = 'none';
            DOMElements.noVideoMessagePlayer.style.display = isCompactResourceCourse() ? 'none' : 'block';
            DOMElements.videoLoadingOverlay.style.display = 'none';
        }

        const _isFresherSel = typeof isFresherCockpit === 'function' && isFresherCockpit();
        const currentDayObjForTab = Array.isArray(state.courseSections)
            ? state.courseSections.find(s => Array.isArray(s.videos) && s.videos.some(v => v.id === currentVideo?.id))
            : null;
        const fresherDayHasResources = _isFresherSel && Boolean(
            currentDayObjForTab && currentDayObjForTab.videos.some(v => Array.isArray(v.resources) && v.resources.length > 0)
        );
        const resourceSession = fresherDayHasResources || (
            isCompactResourceCourse() && currentVideo?.resources?.length &&
            !currentVideo.hlsPath && !currentVideo.fileName
        );
        if (_isFresherSel) {
            fresherCockpitState.filter = 'all';
            fresherCockpitState.scope = 'day';
        }
        setActiveTab(resourceSession ? 'resources' : 'overview');
        renderTabsAndContent();

        if (window.innerWidth < 768) {
            DOMElements.courseSidebar.classList.remove('active');
        }
        localStorage.setItem(`lastVideoId_${state.courseSlug}`, videoId);
        fetchComments();
        updateNavButtons();
        updateVideoCounter();
        renderCourseModules();
    };

    const renderTabsAndContent = () => {
        const currentVideo = findVideoById(state.currentVideoId);
        if (!currentVideo) return;

        const _isFresherTab = typeof isFresherCockpit === 'function' && isFresherCockpit();
        const currentDayObj = Array.isArray(state.courseSections)
            ? state.courseSections.find(s => Array.isArray(s.videos) && s.videos.some(v => v.id === currentVideo.id))
            : null;
        const fresherDayResources = _isFresherTab && currentDayObj
            ? currentDayObj.videos.flatMap(v => (v.resources || []).map(r => ({ resource: r, videoId: v.id })))
            : (currentVideo.resources || []).map(r => ({ resource: r, videoId: currentVideo.id }));
        const hasResourcesForTab = fresherDayResources.length > 0;

        DOMElements.courseTabsContainer.innerHTML = '';
        const tabs = ['overview', 'resources', 'discussion', 'report'];
        tabs.forEach(tabId => {
            const btn = document.createElement('button');
            btn.className = 'tab-btn';
            btn.textContent = tabId === 'report' ? (isCompactResourceCourse() ? 'Report issue' : 'Report an Issue') : tabId.charAt(0).toUpperCase() + tabId.slice(1);
            btn.dataset.tab = tabId;

            if (tabId === 'resources' && !hasResourcesForTab) {
                return;
            }

            if (tabId === state.activeTab) {
                btn.classList.add('active');
            }
            btn.addEventListener('click', () => setActiveTab(tabId));
            DOMElements.courseTabsContainer.appendChild(btn);
        });

        DOMElements.tabContents.overview.innerHTML = currentVideo.description
            ? `<h3>Day Summary</h3><p>${currentVideo.description.replace(/\n/g, '<br>')}</p>${_isFresherTab && hasResourcesForTab ? '<p style="margin-top:1rem;"><button type="button" class="fresher-next-btn" id="overview-go-resources-btn"><i class="fas fa-folder-open"></i> Open Day Resources</button></p>' : ''}`
            : '<p>No description available for this session.</p>';
        const goResBtn = (typeof document !== 'undefined' && typeof document.getElementById === 'function') ? document.getElementById('overview-go-resources-btn') : null;
        if (goResBtn) goResBtn.addEventListener('click', () => setActiveTab('resources'));

        DOMElements.tabContents.resources.innerHTML = '';
        if (hasResourcesForTab) {
            if (_isFresherTab) {
                const currentDayNum = currentDayObj ? currentDayObj.day_number : 0;
                const currentDayTitle = currentDayObj ? currentDayObj.title : currentVideo.title;

                const dayResList = fresherDayResources.map(x => ({ resource: x.resource, dayNum: currentDayNum, dayTitle: currentDayTitle, videoId: x.videoId }));
                const allResList = [];
                state.courseSections.forEach(sec => {
                    sec.videos.forEach(v => {
                        (v.resources || []).forEach(r => {
                            allResList.push({ resource: r, dayNum: sec.day_number, dayTitle: sec.title, videoId: v.id });
                        });
                    });
                });

                const dayDone = dayResList.filter(x => isResDone(x.dayNum, x.resource.title)).length;
                const dayPct = dayResList.length > 0 ? Math.round((dayDone / dayResList.length) * 100) : 0;
                const dayPdfCount = dayResList.filter(x => getResourceKind(x.resource) === 'pdf').length;
                const dayToolCount = dayResList.filter(x => getResourceKind(x.resource) === 'tool').length;
                const dayXlsxCount = dayResList.filter(x => getResourceKind(x.resource) === 'xlsx').length;
                const totalSaved = allResList.filter(x => isResStarred(x.dayNum, x.resource.title)).length;

                const nextUnfinished = dayResList.find(x => !isResDone(x.dayNum, x.resource.title))
                    || allResList.find(x => !isResDone(x.dayNum, x.resource.title))
                    || null;

                const useAllScope = fresherCockpitState.scope === 'all' && fresherCockpitState.filter !== 'all';
                const pool = useAllScope ? allResList : dayResList;
                const activeFilter = fresherCockpitState.filter;
                const activeStage = fresherCockpitState.stage;
                const activeDomain = fresherCockpitState.domain;

                const filteredEntries = pool.filter(entry => {
                    const kind = getResourceKind(entry.resource);
                    if (activeFilter === 'tool') return kind === 'tool';
                    if (activeFilter === 'pdf') return kind === 'pdf';
                    if (activeFilter === 'xlsx') return kind === 'xlsx';
                    if (activeFilter === 'remaining') return !isResDone(entry.dayNum, entry.resource.title);
                    if (activeFilter === 'saved') return isResStarred(entry.dayNum, entry.resource.title);
                    return true;
                });

                const statPills = [];
                if (dayPdfCount) statPills.push(`<span class="fresher-stat-pill"><i class="fas fa-book-open"></i> ${dayPdfCount} ${dayPdfCount === 1 ? 'Guide' : 'Guides'}</span>`);
                if (dayToolCount) statPills.push(`<span class="fresher-stat-pill"><i class="fas fa-bolt"></i> ${dayToolCount} ${dayToolCount === 1 ? 'Tool' : 'Tools'}</span>`);
                if (dayXlsxCount) statPills.push(`<span class="fresher-stat-pill"><i class="fas fa-table"></i> ${dayXlsxCount} ${dayXlsxCount === 1 ? 'Sheet' : 'Sheets'}</span>`);

                const domainOpts = FRESHER_DOMAINS.map(([code, label]) =>
                    `<option value="${code}"${activeDomain === code ? ' selected' : ''}>${escapeHtml(label)}</option>`
                ).join('');

                const multiRecBar = (currentDayObj && currentDayObj.videos.length > 1)
                    ? `<div class="fresher-recording-switcher" role="group" aria-label="Session recordings for this Day">
                            <span class="fresher-ctrl-label"><i class="fas fa-play-circle"></i> Recordings</span>
                            ${currentDayObj.videos.map((v, idx) => `<button type="button" class="fresher-rec-btn${v.id === currentVideo.id ? ' active' : ''}" data-rec-video="${v.id}">${idx + 1}. ${escapeHtml(v.title)}</button>`).join('')}
                       </div>`
                    : '';

                let cockpitHTML = `
                    <div class="fresher-day-banner" id="fresher-day-banner">
                        <div class="fresher-day-banner-top">
                            <div class="fresher-day-title-row">
                                <span class="fresher-day-kicker">${escapeHtml(currentDayTitle)}${currentVideo.fileName ? ' · <span class="fresher-rec-pill"><i class="fas fa-video"></i> Previous Batch Recording</span>' : ''}</span>
                                ${currentVideo.description ? `<p class="fresher-day-goal">${escapeHtml(currentVideo.description)}</p>` : ''}
                            </div>
                            ${nextUnfinished ? `<button type="button" class="fresher-next-btn" id="fresher-next-up-btn" data-next-day="${nextUnfinished.dayNum}" data-next-video="${nextUnfinished.videoId}" data-next-title="${escapeHtml(nextUnfinished.resource.title)}"><i class="fas fa-arrow-right"></i> <span>Next: ${escapeHtml(nextUnfinished.resource.title.length > 34 ? nextUnfinished.resource.title.slice(0, 33) + '…' : nextUnfinished.resource.title)}</span></button>` : `<span class="fresher-stat-pill" style="background:#dcfce7;border-color:#86efac;color:#166534;"><i class="fas fa-check-circle"></i> All ${allResList.length} done</span>`}
                        </div>
                        ${multiRecBar}
                        <div class="fresher-day-stats">
                            ${statPills.join('')}
                            <span class="fresher-stat-pill"><i class="fas fa-check-circle" style="color:#16a34a;"></i> ${dayDone}/${dayResList.length} Done (${dayPct}%)</span>
                            <div class="fresher-day-mini-bar" aria-hidden="true"><div class="fresher-day-mini-fill" style="width:${dayPct}%"></div></div>
                        </div>
                    </div>
                    <div class="fresher-cockpit-bar" id="fresher-cockpit-bar">
                        <div class="fresher-personalise-row">
                            <span class="fresher-ctrl-label">Your Stage</span>
                            <div class="fresher-stage-group" role="group" aria-label="Stage filter">
                                <button type="button" class="fresher-stage-btn${activeStage === 'all' ? ' active' : ''}" data-stage="all">All</button>
                                <button type="button" class="fresher-stage-btn${activeStage === 'pre-result' ? ' active' : ''}" data-stage="pre-result">Pre-Result</button>
                                <button type="button" class="fresher-stage-btn${activeStage === 'qualified' ? ' active' : ''}" data-stage="qualified">Qualified CA</button>
                            </div>
                            <span class="fresher-ctrl-label" style="margin-left:0.3rem;">Target Domain</span>
                            <select id="fresher-domain-select" class="fresher-domain-select" aria-label="Target domain">${domainOpts}</select>
                            <a class="fresher-doubt-pill" href="/msc-ca-fresher-program/placement-doubt-solver/" target="_blank" rel="noopener"><i class="fas fa-comments"></i> <span>Ask Doubt Solver</span></a>
                        </div>
                        <div class="fresher-filter-row" role="group" aria-label="Resource filters">
                            <button type="button" class="fresher-chip${activeFilter === 'all' ? ' active' : ''}" data-filter="all">All (${dayResList.length})</button>
                            <button type="button" class="fresher-chip${activeFilter === 'tool' ? ' active' : ''}" data-filter="tool"><i class="fas fa-bolt"></i> Tools</button>
                            <button type="button" class="fresher-chip${activeFilter === 'pdf' ? ' active' : ''}" data-filter="pdf"><i class="fas fa-file-pdf"></i> Guides</button>
                            <button type="button" class="fresher-chip${activeFilter === 'xlsx' ? ' active' : ''}" data-filter="xlsx"><i class="fas fa-file-excel"></i> Excel</button>
                            <button type="button" class="fresher-chip${activeFilter === 'remaining' ? ' active' : ''}" data-filter="remaining"><i class="far fa-circle"></i> Remaining</button>
                            <button type="button" class="fresher-chip${activeFilter === 'saved' ? ' active' : ''}" data-filter="saved"><i class="fas fa-star"></i> Saved (${totalSaved})</button>
                            ${activeFilter !== 'all' ? `<button type="button" class="fresher-chip is-scope${useAllScope ? ' active' : ''}" id="fresher-scope-toggle">${useAllScope ? 'Showing All 10 Days' : 'Search All 10 Days'}</button>` : ''}
                        </div>
                    </div>`;

                const groups = {};
                filteredEntries.forEach(entry => {
                    const groupKey = useAllScope
                        ? `Day ${entry.dayNum} · ${entry.resource.group || 'Resources'}`
                        : (entry.resource.group || 'General Resources');
                    if (!groups[groupKey]) groups[groupKey] = [];
                    groups[groupKey].push(entry);
                });

                let resourcesHTML = cockpitHTML;
                if (filteredEntries.length === 0) {
                    const emptyMsg = activeFilter === 'saved'
                        ? 'No saved resources yet. Tap the star button on any guide, sheet or tool to pin it here.'
                        : (activeFilter === 'remaining'
                            ? 'Everything in this view is marked done.'
                            : 'No items of this type in this Day. Tap "Search All 10 Days" to view across the full programme.');
                    resourcesHTML += `<div class="empty-content" style="padding:1.5rem 1rem;"><i class="fas fa-filter"></i><p>${emptyMsg}</p></div>`;
                } else {
                    for (const groupName in groups) {
                        resourcesHTML += `<div class="resource-group"><h4 class="resource-group-title">${escapeHtml(groupName)}</h4><ul class="resource-list">`;
                        groups[groupName].forEach(({ resource, dayNum }) => {
                            const viewLabel = getResourceViewLabel(resource);
                            const downloadLabel = getResourceDownloadLabel(resource);
                            const safeResourceStr = encodeURIComponent(JSON.stringify(resource));
                            const hasViewTarget = Boolean(resource.url) || resource.type === 'external_link' || isExcelViewerResource(resource) ||
                                Boolean(resource.view_storage_path && resource.view_storage_path !== 'None' && String(resource.view_storage_path).trim() !== '');
                            const hasDownload = Boolean(resource.download_storage_path && resource.download_storage_path !== 'None' && String(resource.download_storage_path).trim() !== '');
                            const done = isResDone(dayNum, resource.title);
                            const starred = isResStarred(dayNum, resource.title);
                            const domainHit = resourceMatchesDomain(resource, activeDomain);
                            const stageHit = resourceMatchesStage(resource, activeStage);
                            const itemCls = [
                                'resource-item',
                                done ? 'is-done' : '',
                                domainHit ? 'is-domain-match' : '',
                                stageHit ? 'is-stage-match' : ''
                            ].filter(Boolean).join(' ');

                            const badges = [];
                            if (domainHit) badges.push('<span class="res-badge is-domain"><i class="fas fa-bullseye"></i> Your Domain</span>');
                            if (stageHit) badges.push(`<span class="res-badge is-stage">${activeStage === 'pre-result' ? 'Pre-Result Priority' : 'Post-Result Priority'}</span>`);
                            if (resource.meta) badges.push(`<span class="res-badge is-meta">${escapeHtml(resource.meta)}</span>`);
                            if (useAllScope) badges.push(`<span class="res-badge is-day">Day ${dayNum}</span>`);

                            resourcesHTML += `
                                <li class="${itemCls}">
                                    <button type="button" class="res-done-btn${done ? ' is-done' : ''}" data-day="${dayNum}" data-title="${escapeHtml(resource.title)}" aria-label="${done ? 'Mark undone' : 'Mark done'}" title="${done ? 'Marked done' : 'Mark done'}"><i class="fas fa-check"></i></button>
                                    <span class="resource-icon"><i class="${getResourceIcon(resource.type)}"></i></span>
                                    <div class="resource-meta">
                                        <span class="resource-title">${escapeHtml(resource.title)}</span>
                                        ${badges.length ? `<div class="res-badges">${badges.join('')}</div>` : ''}
                                    </div>
                                    <div class="resource-actions">
                                        <button type="button" class="res-star-btn${starred ? ' is-starred' : ''}" data-day="${dayNum}" data-title="${escapeHtml(resource.title)}" aria-label="${starred ? 'Remove bookmark' : 'Save bookmark'}" title="${starred ? 'Saved' : 'Save for quick access'}"><i class="${starred ? 'fas' : 'far'} fa-star"></i></button>
                                        ${hasViewTarget ? `<button class="resource-btn resource-btn-view" data-resource="${safeResourceStr}"><i class="fas fa-eye"></i> ${viewLabel}</button>` : ''}
                                        ${hasDownload ? `<button class="resource-btn resource-btn-download" data-resource="${safeResourceStr}"><i class="fas fa-download"></i> ${downloadLabel}</button>` : ''}
                                    </div>
                                </li>`;
                        });
                        resourcesHTML += `</ul></div>`;
                    }
                }

                DOMElements.tabContents.resources.innerHTML = resourcesHTML;

                DOMElements.tabContents.resources.querySelectorAll('.fresher-rec-btn[data-rec-video]').forEach(btn => {
                    btn.addEventListener('click', async () => {
                        const targetVid = parseInt(btn.dataset.recVideo);
                        if (!isNaN(targetVid) && targetVid !== state.currentVideoId) {
                            await selectVideo(targetVid);
                        }
                    });
                });

                const nextBtn = document.getElementById('fresher-next-up-btn');
                if (nextBtn) {
                    nextBtn.addEventListener('click', async () => {
                        const targetVid = parseInt(nextBtn.dataset.nextVideo);
                        const targetTitle = nextBtn.dataset.nextTitle;
                        if (fresherCockpitState.filter !== 'all') {
                            fresherCockpitState.filter = 'all';
                            fresherCockpitState.scope = 'day';
                        }
                        if (!isNaN(targetVid) && targetVid !== state.currentVideoId) {
                            await selectVideo(targetVid);
                        } else {
                            renderTabsAndContent();
                        }
                        setActiveTab('resources');
                        highlightResourceRow(targetTitle);
                    });
                }

                DOMElements.tabContents.resources.querySelectorAll('.fresher-stage-btn').forEach(btn => {
                    btn.addEventListener('click', () => {
                        fresherCockpitState.stage = btn.dataset.stage || 'all';
                        try { localStorage.setItem('msc_fresher_stage_v1', fresherCockpitState.stage); } catch (e) { }
                        renderTabsAndContent();
                    });
                });

                const domSel = document.getElementById('fresher-domain-select');
                if (domSel) {
                    domSel.addEventListener('change', () => {
                        fresherCockpitState.domain = domSel.value || '';
                        writeSharedFresherDomain(fresherCockpitState.domain);
                        renderTabsAndContent();
                    });
                }

                DOMElements.tabContents.resources.querySelectorAll('.fresher-chip[data-filter]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const nextF = btn.dataset.filter || 'all';
                        fresherCockpitState.filter = nextF;
                        if (nextF === 'all') fresherCockpitState.scope = 'day';
                        else if (nextF === 'saved') fresherCockpitState.scope = 'all';
                        renderTabsAndContent();
                    });
                });

                const scopeBtn = document.getElementById('fresher-scope-toggle');
                if (scopeBtn) {
                    scopeBtn.addEventListener('click', () => {
                        fresherCockpitState.scope = fresherCockpitState.scope === 'all' ? 'day' : 'all';
                        renderTabsAndContent();
                    });
                }

                DOMElements.tabContents.resources.querySelectorAll('.res-done-btn').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        toggleResDone(parseInt(btn.dataset.day), btn.dataset.title);
                    });
                });

                DOMElements.tabContents.resources.querySelectorAll('.res-star-btn').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        toggleResStar(parseInt(btn.dataset.day), btn.dataset.title);
                    });
                });

                DOMElements.tabContents.resources.querySelectorAll('.resource-btn-view').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const resource = getResourceFromElement(btn);
                        if (resource) handleResourceClick(resource);
                    });
                });
                DOMElements.tabContents.resources.querySelectorAll('.resource-btn-download').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const resource = getResourceFromElement(btn);
                        if (resource) downloadResource(resource);
                    });
                });
                return;
            }
            const groups = {};
            currentVideo.resources.forEach(res => {
                const groupKey = res.group || 'General Resources';
                if (!groups[groupKey]) groups[groupKey] = [];
                groups[groupKey].push(res);
            });

            let resourcesHTML = '';
            for (const groupName in groups) {
                const collapsible = isCompactResourceCourse() && groupName === 'Templates' && groups[groupName].length > 12;
                resourcesHTML += collapsible ? `<details class="resource-group resource-template-group"><summary class="resource-group-title">Templates (${groups[groupName].length})</summary>` : `<div class="resource-group">`;
                if (!collapsible && (groupName !== 'General Resources' || Object.keys(groups).length > 1)) {
                    resourcesHTML += `<h4 class="resource-group-title">${groupName}</h4>`;
                }
                resourcesHTML += `<ul class="resource-list">`;
                groups[groupName].forEach(resource => {
                    const viewLabel = getResourceViewLabel(resource);
                    const downloadLabel = getResourceDownloadLabel(resource);
                    const formatNote = getResourceFormatNote(resource);
                    const safeResourceStr = encodeURIComponent(JSON.stringify(resource));
                    const hasViewTarget = Boolean(resource.url) || resource.type === 'external_link' || isExcelViewerResource(resource) ||
                        Boolean(resource.view_storage_path && resource.view_storage_path !== 'None' && String(resource.view_storage_path).trim() !== '');
                    // Compact rows with only a file to download (e.g. the Excel test) show just the Download button.
                    const showView = hasViewTarget || !isCompactResourceCourse();
                    resourcesHTML += `
                        <li class="resource-item">
                            <span class="resource-icon"><i class="${getResourceIcon(resource.type)}"></i></span>
                            <div class="resource-meta">
                                <span class="resource-title">${resource.title}</span>
                                ${formatNote ? `<span class="resource-format-note">${formatNote}</span>` : ''}
                            </div>
                            <div class="resource-actions">
                                ${showView ? `<button class="resource-btn resource-btn-view" data-resource="${safeResourceStr}"><i class="fas fa-eye"></i> ${viewLabel}</button>` : ''}
                                ${(resource.download_storage_path && resource.download_storage_path !== 'None' && String(resource.download_storage_path).trim() !== '') ?
                            `<button class="resource-btn resource-btn-download" data-resource="${safeResourceStr}"><i class="fas fa-download"></i> ${downloadLabel}</button>` :
                            (isCompactResourceCourse() ? '' :
                            `<span class="resource-btn resource-btn-download disabled"><i class="fas fa-download"></i> ${downloadLabel}</span>`)
                        }
                            </div>
                        </li>`;
                });
                resourcesHTML += collapsible ? `</ul></details>` : `</ul></div>`;
            }
            DOMElements.tabContents.resources.innerHTML = resourcesHTML;

            DOMElements.tabContents.resources.querySelectorAll('.resource-btn-view').forEach(btn => {
                btn.addEventListener('click', () => {
                    const resource = getResourceFromElement(btn);
                    if (resource) handleResourceClick(resource);
                });
            });
            DOMElements.tabContents.resources.querySelectorAll('.resource-btn-download').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const resource = getResourceFromElement(btn);
                    if (resource) downloadResource(resource);
                });
            });
        }
    };

    const setActiveTab = (tabId) => {
        // A session with no resources has no Resources tab (a Day whose rows are not out yet, or a deep link to it):
        // open its Overview instead of an empty panel with no tab selected.
        if (tabId === 'resources') {
            const current = typeof findVideoById === 'function' ? findVideoById(state.currentVideoId) : null;
            const currentDay = typeof isFresherCockpit === 'function' && isFresherCockpit() && current && Array.isArray(state.courseSections)
                ? state.courseSections.find(s => Array.isArray(s.videos) && s.videos.some(v => v.id === current.id))
                : null;
            const hasAnyDayRes = currentDay
                ? currentDay.videos.some(v => Array.isArray(v.resources) && v.resources.length > 0)
                : Boolean(current && Array.isArray(current.resources) && current.resources.length > 0);
            if (current && !hasAnyDayRes) tabId = 'overview';
        }
        state.activeTab = tabId;
        DOMElements.courseTabsContainer.querySelectorAll('.tab-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tab === tabId);
        });
        Object.keys(DOMElements.tabContents).forEach(key => {
            DOMElements.tabContents[key].style.display = key === tabId ? 'block' : 'none';
        });
    };

    const getAdjacentVideo = (direction) => {
        if (state.currentVideoId === null || state.currentVideoId === undefined) return null;
        const allVideos = [];
        state.courseSections.forEach(section => {
            section.videos.forEach(v => allVideos.push(v));
        });
        const currentIndex = allVideos.findIndex(video => video.id === state.currentVideoId);
        if (currentIndex === -1) return null;
        if (direction === 'previous' && currentIndex > 0) return allVideos[currentIndex - 1];
        if (direction === 'next' && currentIndex < allVideos.length - 1) return allVideos[currentIndex + 1];
        return null;
    };

    const updateNavButtons = () => {
        if (isCompactResourceCourse()) {
            DOMElements.prevVideoBtn.querySelector('span').textContent = 'Previous session';
            DOMElements.nextVideoBtn.querySelector('span').textContent = 'Next session';
        }
        DOMElements.prevVideoBtn.disabled = getAdjacentVideo('previous') === null;
        DOMElements.nextVideoBtn.disabled = getAdjacentVideo('next') === null;
    };

    const updateVideoCounter = () => {
        if (state.currentVideoId === null || state.currentVideoId === undefined) {
            DOMElements.videoCounter.textContent = '';
            DOMElements.videoCounter.style.display = 'none';
            return;
        }
        const section = state.courseSections.find(s => s.videos.some(v => v.id === state.currentVideoId));
        if (section) {
            const currentVideoIndex = section.videos.findIndex(v => v.id === state.currentVideoId) + 1;
            const sessionText = section.videos.length > 1 ? ` - Session ${currentVideoIndex}/${section.videos.length}` : '';
            const totalDays = state.courseSections.filter(s => s.day_number > 0).length;
            const compact = isCompactResourceCourse();
            if (DOMElements.sessionTitle) {
                const sessionName = section.videos[currentVideoIndex - 1].title;
                // One session per Day: a session named like its Day is not repeated under the Day title.
                const repeatsDay = section.title === sessionName || String(section.title).endsWith(' · ' + sessionName);
                DOMElements.sessionTitle.textContent = compact && !repeatsDay ? sessionName : '';
                DOMElements.sessionTitle.hidden = !compact || repeatsDay;
            }
            DOMElements.videoCounter.textContent = compact ? section.title : section.day_number === 0
                ? `Day 0${sessionText}`
                : `Day ${section.day_number} of ${totalDays}${sessionText}`;
            DOMElements.videoCounter.style.display = 'inline-block';
        } else {
            DOMElements.videoCounter.style.display = 'none';
        }
    };

    // Helper to check if a resource belongs to the "Cracking Interviews" section
    const isFromCrackingInterviewsSection = (resource) => {
        if (state.courseSlug !== 'msc-ca-freshers-program') return false;
        for (const section of state.courseSections) {
            if (section.mainVideo && section.mainVideo.resources) {
                const hasResource = section.mainVideo.resources.some(r => r.title === resource.title && r.type === resource.type);
                if (hasResource && section.title && section.title.toLowerCase().includes('cracking interview')) {
                    return true;
                }
            }
        }
        return false;
    };

    // Copyable rows (V3 §0.3, P6): the copyable reader, or the browser's own PDF viewer when the row says "browser".
    const openCopyResource = async (resource, page = 1, { deepLink = false } = {}) => {
        const lms = articleshipLms();
        try {
            const { data, error } = await supabase.storage
                .from(lms.bucketFor(resource.view_storage_path))
                .createSignedUrl(resource.view_storage_path, 300);
            if (error) throw error;
            const target = lms.copyTarget(resource, data.signedUrl, page);
            if (deepLink) window.location.replace(target);
            else window.location.href = target;
        } catch (err) {
            console.error('Error opening copyable resource:', err);
            alert('Could not open the resource. Please try again.');
        }
    };

    const handleResourceClick = async (resource) => {
        if (articleshipLms()?.copyMode(resource)) {
            await openCopyResource(resource, Number.isSafeInteger(resource.page) ? resource.page : 1);
            return;
        }
        if (typeof isGoogleSheetResource === 'function' && isGoogleSheetResource(resource)) {
            const redirectUrl = getSheetPreviewUrl(resource.url || resource.view_storage_path) || resource.url;
            if (redirectUrl) {
                window.open(redirectUrl, '_blank');
            } else {
                alert("Invalid Sheet URL");
            }
            return;
        }

        if (resource.type === 'external_link' && resource.url) {
            if (state.courseSlug === 'msc-articleship-program' || state.courseSlug === 'msc-ca-freshers-program') {
                const sitePath = String(resource.url).replace(/^https:\/\/(?:www\.)?mystudentclub\.com(?=\/)/i, '');
                if (articleshipLms()?.isSameOriginToolUrl(sitePath) || sitePath.startsWith('/msc-ca-fresher-program/')) {
                    window.location.href = sitePath;
                    return;
                }
            }
            window.open(resource.url, '_blank');
            return;
        }
        if (resource.view_storage_path && resource.view_storage_path !== 'None') {
            const path = resource.view_storage_path.toLowerCase();
            if (path.endsWith('.csv')) {
                await openResourceViewer(resource, isExcelDownloadResource(resource) ? 'xlsx' : 'csv');
            } else if (resource.group && resource.group.toLowerCase().includes('template') &&
                courses[state.courseSlug]?.templateCanvas !== false) {
                // Templates (CV, Cover Letter, etc.) use the inline modal viewer (switched off for compact courses)
                await openResourceViewer(resource, 'pdf', Number.isSafeInteger(resource.page) ? resource.page : 1);
            } else {
                // All other PDFs open in the ca-resource viewer (stay in WebView for mobile compact courses)
                const stayInWebView = state.courseSlug === 'msc-articleship-program' || state.courseSlug === 'msc-ca-freshers-program';
                const newWindow = stayInWebView ? null : window.open('', '_blank');
                if (newWindow) {
                    newWindow.document.write('<p style="font-family: sans-serif; text-align: center; margin-top: 20%; color: #64748b;">Loading resource preview...</p>');
                }

                try {
                    const { data: viewData, error: viewError } = await supabase.storage
                        .from(articleshipLms()?.bucketFor(resource.view_storage_path) || 'industrial-training-mastery-resources')
                        .createSignedUrl(resource.view_storage_path, 300);
                    if (viewError) throw viewError;

                    let dlUrl = '';
                    if (resource.download_storage_path && resource.download_storage_path !== 'None') {
                        const { data: dlData, error: dlError } = await supabase.storage
                            .from(articleshipLms()?.bucketFor(resource.download_storage_path) || 'industrial-training-mastery-resources')
                            .createSignedUrl(resource.download_storage_path, 300, { download: true });
                        if (!dlError && dlData) {
                            dlUrl = dlData.signedUrl;
                        }
                    }

                    const proxyUrl = `https://pdf-proxy-viewer.bhansalimanan55.workers.dev/?url=${encodeURIComponent(viewData.signedUrl)}`;
                    let viewerUrl = `/ca-resource/?pdf=${encodeURIComponent(proxyUrl)}`;
                    if (dlUrl) {
                        viewerUrl += `&dl=${encodeURIComponent(dlUrl)}`;
                    }
                    if (isDocxPreviewResource(resource)) {
                        viewerUrl += '&preview=docx';
                    }

                    if (stayInWebView) {
                        window.location.href = viewerUrl;
                    } else if (newWindow) {
                        newWindow.location.href = viewerUrl;
                    } else {
                        window.open(viewerUrl, '_blank');
                    }
                } catch (err) {
                    console.error('Error generating PDF link:', err);
                    if (newWindow) newWindow.close();
                    alert('Could not open the resource. Please try again.');
                }
            }
            return;
        }
        if (isExcelViewerResource(resource)) {
            await openResourceViewer(resource, 'xlsx');
            return;
        }
        downloadResource(resource);
    };

    const downloadResource = async (resource) => {
        let path = resource.download_storage_path;
        if (!path || path === 'None') {
            DOMElements.noDownloadPopup.classList.add('active');
            return;
        }
        try {
            const { data, error } = await supabase.storage.from(articleshipLms()?.bucketFor(path) || 'industrial-training-mastery-resources').createSignedUrl(path, 300);
            if (error) throw error;
            const response = await fetch(data.signedUrl);
            if (!response.ok) throw new Error('Network response was not ok.');
            const blob = await response.blob();
            const filename = path.split('/').pop() || 'download';
            if (window.flutter_inappwebview && typeof window.flutter_inappwebview.callHandler === 'function') {
                const reader = new FileReader();
                reader.readAsDataURL(blob);
                reader.onloadend = function () {
                    const base64Content = reader.result.split(',')[1];
                    window.flutter_inappwebview.callHandler('blobToBase64Handler', base64Content, filename)
                        .then(result => console.log("Saved to app"))
                        .catch(err => {
                            console.error("App save failed:", err);
                            alert("The app could not save the file to your device storage.");
                        });
                };
            } else {
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url; a.download = filename;
                document.body.appendChild(a); a.click();
                window.URL.revokeObjectURL(url); a.remove();
            }
        } catch (err) {
            console.error('Download error:', err);
            alert('Could not download the file. Please try again.');
        }
    };

    const generateCertificate = async () => {
        if (!state.user) {
            alert('Please log in to download the certificate.');
            return;
        }

        const resolveStudentName = () => {
            let name = state.user.user_metadata?.full_name || state.user.email.split('@')[0];
            try {
                const localProfile = localStorage.getItem('userProfileData');
                if (localProfile) {
                    const parsed = JSON.parse(localProfile);
                    if (parsed.full_name) name = parsed.full_name;
                    else if (parsed.name) name = parsed.name;
                    else if (parsed.first_name && parsed.last_name) name = `${parsed.first_name} ${parsed.last_name}`;
                }
            } catch (e) { /* ignore */ }
            return name;
        };

        const renderToPdf = (imgDataUrl, fmt) => {
            const { jsPDF } = window.jspdf;
            const doc = new jsPDF({ orientation: 'landscape', unit: 'px', format: [842, 595] });
            const width = doc.internal.pageSize.getWidth();
            const height = doc.internal.pageSize.getHeight();
            doc.addImage(imgDataUrl, fmt, 0, 0, width, height);

            const studentName = resolveStudentName();
            const completionTime = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
            doc.setFontSize(45);
            doc.setFont('times', 'bold');
            doc.setTextColor(0, 0, 0);
            doc.text(studentName.toUpperCase(), width / 1.9, height * 0.50, { align: 'center' });

            doc.setFontSize(14);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(0, 0, 0);
            doc.text(`${completionTime}`, width * 0.68, height * 0.82, { align: 'center' });

            const prefix = state.courseSlug === 'msc-ca-freshers-program' ? 'MSC_CA_Fresher_Certificate' : 'Certificate';
            doc.save(`${studentName.replace(/\s+/g, '_')}_${prefix}.pdf`);
        };

        const loadAsPng = (src) => new Promise((resolve, reject) => {
            const im = new Image();
            im.crossOrigin = 'Anonymous';
            im.onload = () => {
                try {
                    const c = document.createElement('canvas');
                    c.width = im.naturalWidth || 1684;
                    c.height = im.naturalHeight || 1190;
                    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
                    resolve(c.toDataURL('image/png'));
                } catch (err) { reject(err); }
            };
            im.onerror = reject;
            im.src = src;
        });

        try {
            const sources = state.courseSlug === 'msc-ca-freshers-program'
                ? ['/assets/certificate-fresher.webp', '/assets/certificate_template.png', '../assets/certificate_template.png']
                : ['/assets/certificate_template.png', '../assets/certificate_template.png', '../assets/certificate_template.jpg'];
            let dataUrl = null;
            for (const src of sources) {
                try { dataUrl = await loadAsPng(src); break; } catch (_) { /* try next */ }
            }
            if (!dataUrl) {
                alert('Certificate template could not be loaded. Please try again.');
                return;
            }
            renderToPdf(dataUrl, 'PNG');
        } catch (e) {
            console.error('Certificate generation failed', e);
            alert('Failed to generate certificate. Please try again.');
        }
    };

    let csvTooltipElement = null;
    const attachCsvTooltipListener = (tableEl) => {
        if (!tableEl) return;
        if (!csvTooltipElement) {
            csvTooltipElement = document.getElementById('csv-floating-tooltip');
            if (!csvTooltipElement) {
                csvTooltipElement = document.createElement('div');
                csvTooltipElement.id = 'csv-floating-tooltip';
                csvTooltipElement.className = 'csv-floating-tooltip';
                document.body.appendChild(csvTooltipElement);
            }
        }

        if (tableEl._hasTooltipListener) return;
        tableEl._hasTooltipListener = true;

        const updatePos = (e) => {
            if (!csvTooltipElement || !csvTooltipElement.classList.contains('active')) return;
            const gap = 12;
            let x = e.clientX + gap;
            let y = e.clientY + gap;
            csvTooltipElement.style.left = '0px';
            csvTooltipElement.style.top = '0px';
            const rect = csvTooltipElement.getBoundingClientRect();
            if (x + rect.width > window.innerWidth - 12) {
                x = e.clientX - rect.width - gap;
            }
            if (y + rect.height > window.innerHeight - 12) {
                y = e.clientY - rect.height - gap;
            }
            csvTooltipElement.style.left = Math.max(8, x) + 'px';
            csvTooltipElement.style.top = Math.max(8, y) + 'px';
        };

        tableEl.addEventListener('mouseover', (e) => {
            const cell = e.target.closest('td, th');
            if (!cell || cell.classList.contains('csv-row-num')) {
                if (csvTooltipElement) csvTooltipElement.classList.remove('active');
                return;
            }
            const text = (cell.textContent || '').trim();
            if (!text) {
                if (csvTooltipElement) csvTooltipElement.classList.remove('active');
                return;
            }
            csvTooltipElement.textContent = text;
            csvTooltipElement.classList.add('active');
            updatePos(e);
        });

        tableEl.addEventListener('mousemove', updatePos);

        tableEl.addEventListener('mouseleave', () => {
            if (csvTooltipElement) csvTooltipElement.classList.remove('active');
        });
    };

    const isColumnEmpty = (dataRows, colIdx) => {
        return dataRows.length > 0 && dataRows.every(r => !r[colIdx] || String(r[colIdx]).trim() === '');
    };

    const normalizeCsvData = (rawRows) => {
        if (!rawRows || rawRows.length === 0) return { banner: null, headerRow: [], dataRows: [] };

        // 1. Clean and filter out completely empty rows
        let rows = rawRows.filter(row => Array.isArray(row) && row.some(cell => String(cell || '').trim() !== ''));
        if (rows.length === 0) return { banner: null, headerRow: [], dataRows: [] };

        // 2. Find max columns and pad rows
        let maxCols = Math.max(...rows.map(r => r.length));
        rows = rows.map(r => {
            const copy = [...r];
            while (copy.length < maxCols) copy.push('');
            return copy.map(cell => String(cell ?? '').trim());
        });

        // 3. Auto-detect if any column contains pipe-separated values
        const pipeSplitCols = {};
        for (let c = 0; c < maxCols; c++) {
            let pipeCount = 0;
            let totalNonEmpty = 0;
            let maxSplits = 1;

            for (let r = 0; r < rows.length; r++) {
                const val = rows[r][c];
                if (val) {
                    totalNonEmpty++;
                    if (val.includes('|')) {
                        pipeCount++;
                        const count = val.split('|').length;
                        if (count > maxSplits) maxSplits = count;
                    }
                }
            }

            if (totalNonEmpty > 0 && pipeCount >= Math.min(2, totalNonEmpty) && (pipeCount / totalNonEmpty >= 0.35)) {
                pipeSplitCols[c] = maxSplits;
            }
        }

        // Expand rows where pipe columns exist
        if (Object.keys(pipeSplitCols).length > 0) {
            rows = rows.map(r => {
                const newRow = [];
                for (let c = 0; c < r.length; c++) {
                    if (pipeSplitCols[c]) {
                        const parts = r[c] ? r[c].split('|').map(s => s.trim()) : [];
                        const needed = pipeSplitCols[c];
                        for (let p = 0; p < needed; p++) {
                            newRow.push(p < parts.length ? parts[p] : '');
                        }
                    } else {
                        newRow.push(r[c]);
                    }
                }
                return newRow;
            });
        }

        // 4. Detect Section Title / Banner Row in row 0
        let bannerTitle = null;
        let headerRowIndex = 0;

        const row0NonEmpty = rows[0].filter(c => c !== '');
        if (rows.length > 1 && row0NonEmpty.length === 1 && (rows[0][0] !== '' || rows[0].findIndex(c => c !== '') === 0)) {
            bannerTitle = rows[0].find(c => c !== '') || null;
            headerRowIndex = 1;
        }

        let headerRow = [...(rows[headerRowIndex] || [])];
        let dataRows = rows.slice(headerRowIndex + 1).map(r => [...r]);

        // 5. Header Realignment: Detect columns whose header is one line below (in dataRows[0])
        if (dataRows.length > 0) {
            for (let c = 0; c < headerRow.length; c++) {
                if (!headerRow[c] && dataRows[0][c]) {
                    const firstVal = dataRows[0][c];
                    // If it's a header title (not a date format or pure numeric value)
                    const isDateOrPureNumber = /^\d{4}-\d{2}-\d{2}$|^\d+(\.\d+)?$/.test(firstVal);
                    if (!isDateOrPureNumber) {
                        // Promote to headerRow
                        headerRow[c] = firstVal;
                        // Shift column values up in dataRows
                        for (let r = 0; r < dataRows.length - 1; r++) {
                            dataRows[r][c] = dataRows[r + 1][c] || '';
                        }
                        dataRows[dataRows.length - 1][c] = '';
                    }
                }
            }
        }

        // 6. STRIP ALL 100% EMPTY COLUMNS
        const keptCols = [];
        for (let c = 0; c < headerRow.length; c++) {
            const headerHasText = headerRow[c] && String(headerRow[c]).trim() !== '';
            const dataHasText = dataRows.some(r => r[c] && String(r[c]).trim() !== '');
            if (headerHasText || dataHasText) {
                keptCols.push(c);
            }
        }

        headerRow = keptCols.map(c => headerRow[c] || '');
        dataRows = dataRows.map(r => keptCols.map(c => r[c] ?? ''));

        return {
            banner: bannerTitle,
            headerRow,
            dataRows
        };
    };

    // Draws rows of text in the spreadsheet viewer: a CSV file, or one sheet of a workbook. extra.info replaces the row count.
    const renderCsvTable = (rawData, extra = {}) => {
        const table = DOMElements.csvTable || DOMElements.csvViewerContainer.querySelector('table');
        const scrollEl = document.getElementById('csv-table-scroll');
        table.innerHTML = '';

        // Show the container first so layout is established
        DOMElements.csvViewerContainer.style.display = 'flex';
        // Hide loading only after we have the DOM ready
        DOMElements.viewerLoadingScreen.style.display = 'none';

        const existingEmpty = scrollEl ? scrollEl.querySelector('.csv-empty-state') : null;
        if (existingEmpty) existingEmpty.remove();

        if (!rawData || rawData.length === 0) {
            table.style.display = 'none';
            if (scrollEl) {
                const emptyDiv = document.createElement('div');
                emptyDiv.className = 'csv-empty-state';
                emptyDiv.innerHTML = '<i class="fas fa-table"></i><span>No data found in this CSV file.</span>';
                scrollEl.appendChild(emptyDiv);
            }
            if (DOMElements.csvInfoBar) DOMElements.csvInfoBar.textContent = '0 rows';
            return;
        }

        // Normalize CSV data: split pipes, detect banner title, strip empty columns
        const { banner, headerRow, dataRows } = normalizeCsvData(rawData);

        table.style.display = '';
        const headerCols = headerRow.length;
        const rowCount = dataRows.length;

        // Build <thead>
        const thead = document.createElement('thead');

        if (banner) {
            const bannerTr = document.createElement('tr');
            bannerTr.className = 'csv-banner-row';
            const bannerTh = document.createElement('th');
            bannerTh.colSpan = headerCols + 1; // +1 for row number
            bannerTh.innerHTML = `<span class="csv-banner-badge"><i class="fas fa-layer-group"></i> ${banner}</span>`;
            bannerTr.appendChild(bannerTh);
            thead.appendChild(bannerTr);
        }

        const headerTr = document.createElement('tr');
        if (banner) headerTr.className = 'csv-has-banner';

        // Row number header cell
        const thNum = document.createElement('th');
        thNum.className = 'csv-row-num';
        thNum.textContent = '#';
        headerTr.appendChild(thNum);

        headerRow.forEach((colName) => {
            const th = document.createElement('th');
            th.textContent = colName || '';
            headerTr.appendChild(th);
        });
        thead.appendChild(headerTr);
        table.appendChild(thead);

        // Build <tbody>
        const tbody = document.createElement('tbody');
        dataRows.forEach((rowVals, rIdx) => {
            const tr = document.createElement('tr');
            // Row number cell
            const tdNum = document.createElement('td');
            tdNum.className = 'csv-row-num';
            tdNum.textContent = rIdx + 1;
            tr.appendChild(tdNum);

            const filled = rowVals.filter(c => c && String(c).trim() !== '');
            const nextRowVals = rIdx + 1 < dataRows.length ? dataRows[rIdx + 1] : null;
            const nextHasNumbers = nextRowVals && nextRowVals.some(v => /^\d+[\.\)]/.test(String(v || '').trim()));

            if (filled.length === 1 && filled[0].length > 3 && !/^\d+[\.\)]/.test(filled[0]) && !/^\d+(\.\d+)?$/.test(filled[0])) {
                tr.classList.add('csv-section-title-row');
            } else if (filled.length >= 1 && (filled.some(v => v.toLowerCase() === 'section' || v.toLowerCase() === 'skills tested' || v.toLowerCase() === 'suggested time') || (nextHasNumbers && !/^\d+[\.\)]/.test(filled[0])))) {
                tr.classList.add('csv-sub-header-row');
            }

            for (let c = 0; c < headerCols; c++) {
                const td = document.createElement('td');
                const cellVal = c < rowVals.length ? (rowVals[c] ?? '') : '';
                td.textContent = cellVal;
                td.dataset.raw = cellVal;
                tr.appendChild(td);
            }
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);

        // Update info bar
        if (DOMElements.csvInfoBar) {
            DOMElements.csvInfoBar.textContent = extra.info || `${rowCount.toLocaleString()} row${rowCount !== 1 ? 's' : ''} · ${headerCols} col${headerCols !== 1 ? 's' : ''}`;
        }

        // Scroll to top on fresh load
        if (scrollEl) scrollEl.scrollTop = 0;
        attachCsvTooltipListener(table);
    };

    // The sheet tabs of a workbook; a single sheet shows no tabs.
    const renderSheetTabs = (names, activeIndex, onPick) => {
        const scrollEl = document.getElementById('csv-table-scroll');
        if (!scrollEl || !scrollEl.parentNode) return;
        let bar = document.getElementById('csv-sheet-tabs');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'csv-sheet-tabs';
            bar.className = 'csv-sheet-tabs';
            bar.setAttribute('role', 'tablist');
            scrollEl.parentNode.insertBefore(bar, scrollEl);
        }
        bar.innerHTML = '';
        if (names.length < 2) { bar.style.display = 'none'; return; }
        bar.style.display = 'flex';
        names.forEach((name, index) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'csv-sheet-tab' + (index === activeIndex ? ' active' : '');
            btn.setAttribute('role', 'tab');
            btn.setAttribute('aria-selected', String(index === activeIndex));
            btn.textContent = name;
            btn.addEventListener('click', () => { if (index !== activeIndex) onPick(index); });
            bar.appendChild(btn);
        });
    };

    let xlsxLibPromise = null;
    // SheetJS loads only when a student opens a workbook.
    const ensureXlsxLib = () => {
        if (typeof window !== 'undefined' && window.XLSX) return Promise.resolve(window.XLSX);
        if (!xlsxLibPromise) {
            xlsxLibPromise = new Promise((resolve, reject) => {
                const el = document.createElement('script');
                el.src = excelSheets().SHEETJS_URL;
                el.onload = () => (window.XLSX ? resolve(window.XLSX) : reject(new Error('Excel reader did not start')));
                el.onerror = () => { xlsxLibPromise = null; el.remove(); reject(new Error('Could not load the Excel reader')); };
                document.head.appendChild(el);
            });
        }
        return xlsxLibPromise;
    };

    const excelGrid = () => (typeof window !== 'undefined' && window.MSCExcelGrid) || null;

    let exceljsLibPromise = null;
    // ExcelJS (the styles) loads only when a workbook is opened.
    const ensureExcelJsLib = () => {
        if (typeof window !== 'undefined' && window.ExcelJS) return Promise.resolve(window.ExcelJS);
        if (!exceljsLibPromise) {
            exceljsLibPromise = new Promise((resolve, reject) => {
                const el = document.createElement('script');
                el.src = excelSheets().EXCELJS_URL;
                el.onload = () => (window.ExcelJS ? resolve(window.ExcelJS) : reject(new Error('Style reader did not start')));
                el.onerror = () => { exceljsLibPromise = null; el.remove(); reject(new Error('Could not load the style reader')); };
                document.head.appendChild(el);
            });
        }
        return exceljsLibPromise;
    };

    const excelGridHost = () => document.getElementById('csv-table-scroll') || DOMElements.csvViewerContainer;

    // Takes the Excel-look grid and its sheet tabs out of the viewer, and gives the plain table back.
    const hideExcelGrid = () => {
        const wrap = document.getElementById('xl-grid-wrap');
        if (wrap) wrap.remove();
        const tabs = document.getElementById('xl-sheet-tabs');
        if (tabs) tabs.remove();
        const host = excelGridHost();
        const csvTable = host && host.querySelector('table.csv-preview-table');
        if (csvTable) csvTable.style.display = '';
    };

    // Sheet tabs at the bottom, as in Excel.
    const renderGridTabs = (names, activeIndex, onPick, host) => {
        let bar = document.getElementById('xl-sheet-tabs');
        if (!bar) {
            bar = document.createElement('div');
            bar.id = 'xl-sheet-tabs';
            bar.className = 'xl-sheet-tabs';
            bar.setAttribute('role', 'tablist');
        }
        host.appendChild(bar);
        bar.innerHTML = '';
        names.forEach((name, index) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'xl-sheet-tab' + (index === activeIndex ? ' active' : '');
            btn.setAttribute('role', 'tab');
            btn.setAttribute('aria-selected', String(index === activeIndex));
            btn.textContent = name;
            btn.addEventListener('click', () => { if (index !== activeIndex) onPick(index); });
            bar.appendChild(btn);
        });
    };

    // The workbook as an Excel-look grid: each cell's colours, fonts, borders, merges, widths and frozen panes.
    // Returns false (and leaves the viewer untouched) when it cannot be built, so the caller shows the plain table.
    const showExcelGrid = async (XLSX, buffer, resource, path) => {
        const grid = excelGrid();
        if (!grid || !/\.xlsx$/i.test(String(path))) return false;
        let models;
        try {
            const ExcelJS = await ensureExcelJsLib();
            const excelWorkbook = await new ExcelJS.Workbook().xlsx.load(buffer.slice(0));
            models = grid.buildModels(XLSX, XLSX.read(buffer, { type: 'array' }), excelWorkbook);
        } catch (err) {
            console.warn('Excel-look grid unavailable, showing the plain table instead.', err);
            return false;
        }
        if (!models.length) return false;
        // The student may have closed the viewer, or opened another file, while this one loaded.
        if (state.currentResource !== resource || state.previewType !== 'xlsx') return true;
        const host = excelGridHost();
        const csvTable = host.querySelector('table.csv-preview-table');
        if (csvTable) csvTable.style.display = 'none';
        DOMElements.csvViewerContainer.style.display = document.getElementById('csv-table-scroll') ? 'flex' : 'block';
        DOMElements.viewerLoadingScreen.style.display = 'none';
        const show = (index) => {
            const previous = document.getElementById('xl-grid-wrap');
            if (previous) previous.remove();
            const model = models[index];
            const wrap = document.createElement('div');
            wrap.id = 'xl-grid-wrap';
            wrap.className = 'xl-grid-wrap';
            const drawn = grid.renderGrid(document, model);
            wrap.appendChild(drawn.table);
            host.appendChild(wrap);
            grid.applyFreeze(drawn.table, model, drawn.visibleCols);
            if (DOMElements.csvSearchInput) DOMElements.csvSearchInput.value = '';
            if (DOMElements.csvInfoBar) {
                DOMElements.csvInfoBar.textContent = model.truncated
                    ? `First ${model.rows.toLocaleString()} of ${model.total.toLocaleString()} rows · ${model.cols} cols`
                    : `${model.rows.toLocaleString()} row${model.rows !== 1 ? 's' : ''} · ${model.cols} col${model.cols !== 1 ? 's' : ''}`;
            }
            renderGridTabs(models.map(item => item.name), index, show, host);
            host.scrollTop = 0;
        };
        show(0);
        return true;
    };

    const showCsvGrid = (rows) => {
        const grid = excelGrid();
        if (!grid || !Array.isArray(rows) || !rows.length) return false;
        const model = grid.buildCsvModel(rows);
        const host = excelGridHost();
        const table = host.querySelector('table.csv-preview-table');
        if (table) table.style.display = 'none';
        const wrap = document.createElement('div');
        wrap.id = 'xl-grid-wrap';
        wrap.className = 'xl-grid-wrap';
        wrap.appendChild(grid.renderGrid(document, model).table);
        host.appendChild(wrap);
        DOMElements.csvViewerContainer.style.display = 'flex';
        DOMElements.viewerLoadingScreen.style.display = 'none';
        if (DOMElements.csvInfoBar) DOMElements.csvInfoBar.textContent = model.truncated
            ? `First ${model.rows} of ${model.total} rows · ${model.cols} cols`
            : `${model.rows} rows · ${model.cols} cols`;
        return true;
    };

    // Opens the workbook of a row in the sheet viewer: every visible sheet, as tabs.
    const openExcelWorkbook = async (resource) => {
        if (!excelSheets()) throw new Error('Excel viewer is unavailable');
        const path = resource.download_storage_path;
        const [XLSX, signed] = await Promise.all([
            ensureXlsxLib(),
            supabase.storage.from(articleshipLms()?.bucketFor(path) || 'industrial-training-mastery-resources').createSignedUrl(path, 300)
        ]);
        if (signed.error) throw signed.error;
        const response = await fetch(signed.data.signedUrl);
        if (!response.ok) throw new Error('Network response was not ok.');
        const buffer = await response.arrayBuffer();
        // The Excel-look grid first (colours, merges, widths); the plain table when it cannot be built.
        if (await showExcelGrid(XLSX, buffer, resource, path)) return;
        const sheets = excelSheets().workbookToSheets(XLSX, buffer);
        // The student may have closed the viewer, or opened another file, while this one loaded.
        if (state.currentResource !== resource || state.previewType !== 'xlsx') return;
        if (!sheets.length) {
            renderCsvTable([]);
            renderSheetTabs([], 0, () => {});
            return;
        }
        const show = (index) => {
            const sheet = sheets[index];
            if (DOMElements.csvSearchInput) DOMElements.csvSearchInput.value = '';
            renderCsvTable(sheet.rows, sheet.truncated ? { info: `First ${sheet.rows.length.toLocaleString()} of ${sheet.total.toLocaleString()} rows` } : {});
            renderSheetTabs(sheets.map(item => item.name), index, show);
        };
        show(0);
    };

    const openResourceViewer = async (resource, type, initialPage = 1) => {
        if (lmsProgramme(state.courseSlug) && (!state.user || !state.isEnrolled)) return;
        state.pdfDoc = null; state.csvData = null; state.pdfCurrentPage = 1; state.pdfTotalPages = 1;
        const ctx = DOMElements.pdfCanvas.getContext('2d');
        ctx.clearRect(0, 0, DOMElements.pdfCanvas.width, DOMElements.pdfCanvas.height);

        DOMElements.viewerLoadingScreen.style.display = 'flex';
        DOMElements.resourceViewerModal.classList.add('visible');
        state.currentResource = resource;
        state.previewType = type;
        DOMElements.resourceViewerTitle.textContent = resource.title;
        const viewerSubtitle = document.getElementById('resource-viewer-subtitle');
        if (viewerSubtitle) {
            viewerSubtitle.textContent = getResourceViewerSubtitle(resource, type);
            viewerSubtitle.style.display = viewerSubtitle.textContent ? 'block' : 'none';
        }

        DOMElements.pdfViewerContainer.style.display = 'none';
        DOMElements.csvViewerContainer.style.display = 'none';
        DOMElements.iframeViewerContainer.style.display = 'none';
        const sheetTabBar = document.getElementById('csv-sheet-tabs');
        if (sheetTabBar) sheetTabBar.style.display = 'none';
        hideExcelGrid();

        const pdfPrev = document.getElementById('pdf-prev-page');
        const pdfInfo = document.getElementById('pdf-page-info');
        const pdfNext = document.getElementById('pdf-next-page');

        const hasDl = Boolean(resource.download_storage_path && resource.download_storage_path !== 'None' && String(resource.download_storage_path).trim() !== '');

        if (type === 'iframe') {
            if (pdfPrev) pdfPrev.style.display = 'none';
            if (pdfInfo) pdfInfo.style.display = 'none';
            if (pdfNext) pdfNext.style.display = 'none';
            if (DOMElements.viewerOpenExternalBtn && resource.url) {
                DOMElements.viewerOpenExternalBtn.href = isGoogleSheetResource(resource) ? getSheetPreviewUrl(resource.url) : resource.url;
                DOMElements.viewerOpenExternalBtn.style.display = 'inline-flex';
            }
            DOMElements.resourceViewerModal.querySelector('.resource-viewer-controls').style.display = 'flex';
        } else if (type === 'pdf') {
            if (pdfPrev) pdfPrev.style.display = 'inline-block';
            if (pdfInfo) pdfInfo.style.display = 'inline';
            if (pdfNext) pdfNext.style.display = 'inline-block';
            if (DOMElements.viewerOpenExternalBtn) DOMElements.viewerOpenExternalBtn.style.display = 'none';
            DOMElements.resourceViewerModal.querySelector('.resource-viewer-controls').style.display = 'flex';
        } else if (type === 'csv' || type === 'xlsx') {
            if (pdfPrev) pdfPrev.style.display = 'none';
            if (pdfInfo) pdfInfo.style.display = 'none';
            if (pdfNext) pdfNext.style.display = 'none';
            if (DOMElements.viewerOpenExternalBtn) DOMElements.viewerOpenExternalBtn.style.display = 'none';
            DOMElements.resourceViewerModal.querySelector('.resource-viewer-controls').style.display = hasDl ? 'flex' : 'none';
        } else {
            if (DOMElements.viewerOpenExternalBtn) DOMElements.viewerOpenExternalBtn.style.display = 'none';
            DOMElements.resourceViewerModal.querySelector('.resource-viewer-controls').style.display = hasDl ? 'flex' : 'none';
        }

        if (DOMElements.viewerHeaderDownloadBtn) {
            DOMElements.viewerHeaderDownloadBtn.style.display = hasDl ? 'inline-flex' : 'none';
            if (DOMElements.viewerHeaderDownloadText) {
                DOMElements.viewerHeaderDownloadText.textContent = getResourceDownloadLabel(resource);
            }
        }

        if (DOMElements.viewerDownloadBtn) {
            DOMElements.viewerDownloadBtn.style.display = hasDl ? 'inline-flex' : 'none';
            DOMElements.viewerDownloadBtn.innerHTML = `<i class="fas fa-download"></i> ${getResourceDownloadLabel(resource)}`;
        }

        try {
            if (type === 'iframe') {
                const redirectUrl = getSheetPreviewUrl(resource.url || resource.view_storage_path) || resource.url;
                if (redirectUrl) {
                    window.open(redirectUrl, '_blank');
                } else {
                    alert("Invalid Sheet URL");
                }
                closeResourceViewer();
                return;
            }

            if (type === 'xlsx') {
                try {
                    await openExcelWorkbook(resource);
                } catch (error) {
                    if (!isExcelDownloadResource(resource)) throw error;
                    console.warn('Workbook preview unavailable; opening CSV preview:', error);
                    await openResourceViewer(resource, 'csv');
                }
                return;
            }

            const { data, error } = await supabase.storage.from(articleshipLms()?.bucketFor(resource.view_storage_path) || 'industrial-training-mastery-resources').createSignedUrl(resource.view_storage_path, 300);
            if (error) throw error;
            const response = await fetch(`https://pdf-proxy-viewer.bhansalimanan55.workers.dev/?url=${encodeURIComponent(data.signedUrl)}`);
            if (!response.ok) throw new Error(`Failed to fetch from proxy: ${response.status}`);

            if (type === 'pdf') {
                const pdfData = await response.arrayBuffer();
                state.pdfDoc = await pdfjsLib.getDocument(pdfData).promise;
                state.pdfTotalPages = state.pdfDoc.numPages;
                DOMElements.pdfViewerContainer.style.display = 'block';
                const requestedPage = Number.isSafeInteger(initialPage) ? initialPage : 1;
                await renderPdfPage(Math.max(1, Math.min(state.pdfTotalPages, requestedPage)));
            } else if (type === 'csv') {
                const csvText = await response.text();
                // Reset search input and info bar before rendering
                if (DOMElements.csvSearchInput) {
                    DOMElements.csvSearchInput.value = '';
                }
                if (DOMElements.csvInfoBar) DOMElements.csvInfoBar.textContent = '';

                Papa.parse(csvText, {
                    skipEmptyLines: true,
                    complete: function (results) {
                        if (state.currentResource === resource && state.previewType === 'csv' && !showCsvGrid(results.data)) renderCsvTable(results.data);
                    },
                    error: function (err) {
                        console.error("CSV Parse Error:", err);
                        DOMElements.csvViewerContainer.style.display = 'flex';
                        DOMElements.viewerLoadingScreen.style.display = 'none';
                        const table = DOMElements.csvTable || DOMElements.csvViewerContainer.querySelector('table');
                        const scrollEl = document.getElementById('csv-table-scroll');
                        if (table) table.style.display = 'none';
                        if (scrollEl) {
                            const existingEmpty = scrollEl.querySelector('.csv-empty-state');
                            if (existingEmpty) existingEmpty.remove();
                            const errorDiv = document.createElement('div');
                            errorDiv.className = 'csv-empty-state csv-error';
                            errorDiv.innerHTML = '<i class="fas fa-exclamation-circle"></i><span>Could not parse the CSV file. It may be malformed.</span>';
                            scrollEl.appendChild(errorDiv);
                        }
                    }
                });
                // Do NOT set display here — it's set inside complete/error callbacks
                // to prevent flash of loading → empty → content
            }
        } catch (err) {
            alert("Could not load the resource for viewing.");
            closeResourceViewer();
        } finally {
            // CSV hides the loading screen inside its PapaParse callbacks
            if (state.previewType !== 'csv' && state.previewType !== 'xlsx') {
                DOMElements.viewerLoadingScreen.style.display = 'none';
            }
        }
    };

    const renderPdfPage = async (num) => {
        if (!state.pdfDoc) return;
        state.pdfCurrentPage = num;
        const page = await state.pdfDoc.getPage(num);
        const canvas = DOMElements.pdfCanvas;
        const ctx = canvas.getContext('2d');
        const viewport = page.getViewport({ scale: 1.5 });
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        await page.render({ canvasContext: ctx, viewport: viewport }).promise;
        drawWatermark(canvas, ctx);

        DOMElements.pdfPageInfo.textContent = `Page ${state.pdfCurrentPage} of ${state.pdfTotalPages}`;
        DOMElements.pdfPrevPage.disabled = state.pdfCurrentPage <= 1;
        DOMElements.pdfNextPage.disabled = state.pdfCurrentPage >= state.pdfTotalPages;
    };

    const drawWatermark = (canvas, ctx) => {
        const watermarkText = state.user ? state.user.email : 'MyStudentClub';
        ctx.font = '20px Arial'; ctx.fillStyle = 'rgba(0, 0, 0, 0.1)';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const x_step = 250, y_step = 150;
        ctx.save();
        for (let y = y_step / 2; y < canvas.height; y += y_step) {
            for (let x = x_step / 2; x < canvas.width; x += x_step) {
                ctx.save(); ctx.translate(x, y); ctx.rotate(-Math.PI / 4);
                ctx.fillText(watermarkText, 0, 0); ctx.restore();
            }
        }
        ctx.restore();
    };

    const closeResourceViewer = () => {
        if (state.isFullscreen) toggleFullscreen();
        DOMElements.resourceViewerModal.classList.remove('visible');
        DOMElements.resourceIframe.src = 'about:blank';
        DOMElements.resourceViewerModal.querySelector('.resource-viewer-controls').style.display = 'flex';
        const viewerSubtitle = document.getElementById('resource-viewer-subtitle');
        if (viewerSubtitle) {
            viewerSubtitle.textContent = '';
            viewerSubtitle.style.display = 'none';
        }
        if (DOMElements.csvSearchInput) DOMElements.csvSearchInput.value = '';
        if (DOMElements.csvInfoBar) DOMElements.csvInfoBar.textContent = '';
        if (csvTooltipElement) csvTooltipElement.classList.remove('active');
        state.pdfDoc = null; state.currentResource = null; state.previewType = null;
    };

    const updateFullscreenButtonUI = () => {
        const icon = DOMElements.viewerFullscreenBtn.querySelector('i');
        if (icon) {
            if (state.isFullscreen) {
                icon.classList.remove('fa-expand');
                icon.classList.add('fa-compress');
            } else {
                icon.classList.remove('fa-compress');
                icon.classList.add('fa-expand');
            }
        }
    };

    const toggleFullscreen = () => {
        const viewer = DOMElements.viewerContent;
        const hasNativeFullscreen = !!(viewer.requestFullscreen || viewer.webkitRequestFullscreen);

        if (hasNativeFullscreen) {
            if (viewer.requestFullscreen) {
                if (!document.fullscreenElement) {
                    viewer.requestFullscreen().catch(err => {
                        console.warn(`Error attempting to enable full-screen mode: ${err.message}`);
                    });
                } else {
                    document.exitFullscreen();
                }
            } else if (viewer.webkitRequestFullscreen) {
                if (!document.webkitFullscreenElement) {
                    viewer.webkitRequestFullscreen();
                } else {
                    document.webkitExitFullscreen();
                }
            }
        } else {
            // Pseudo fullscreen fallback for iPhone / iOS Safari
            const isPseudo = viewer.classList.toggle('pseudo-fullscreen');
            state.isFullscreen = isPseudo;
            updateFullscreenButtonUI();
        }
    };

    const formatTime = (timeInSeconds) => {
        if (isNaN(timeInSeconds)) return '00:00';
        const time = Math.max(0, timeInSeconds);
        const hours = Math.floor(time / 3600);
        const minutes = Math.floor((time % 3600) / 60).toString().padStart(2, '0');
        const seconds = Math.floor(time % 60).toString().padStart(2, '0');
        return hours > 0 ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
    };

    const attemptReload = () => {
        if (state.retryCount < state.maxRetries) {
            state.retryCount++;
            const delay = Math.pow(2, state.retryCount) * 1000;
            setTimeout(() => {
                DOMElements.videoLoadingOverlay.style.display = 'flex';
                const currentTime = DOMElements.videoPlayer.currentTime;
                DOMElements.videoPlayer.load();
                const p = DOMElements.videoPlayer.play();
                if (p !== undefined) {
                    p.then(() => {
                        DOMElements.videoPlayer.currentTime = currentTime;
                    }).catch(() => { });
                }
            }, delay);
        } else {
            alert("Failed to load the video after multiple attempts. Please check your connection or try again later.");
        }
    };

    const setupEventListeners = () => {
        DOMElements.hamburgerMenu.addEventListener('click', () => DOMElements.navLinks.classList.toggle('active'));
        DOMElements.logoutButton.addEventListener('click', async () => {
            await supabase.auth.signOut();
            window.location.href = '/login.html';
        });

        DOMElements.enrollRedirectBtn.addEventListener('click', () => {
            window.location.href = '/learning-management-system/';
        });

        if (DOMElements.downloadCertificateBtn) {
            DOMElements.downloadCertificateBtn.addEventListener('click', generateCertificate);
        }

        DOMElements.sidebarToggleBtn.addEventListener('click', () => DOMElements.courseSidebar.classList.add('active'));
        DOMElements.sidebarCloseBtn.addEventListener('click', () => DOMElements.courseSidebar.classList.remove('active'));

        DOMElements.prevVideoBtn.addEventListener('click', () => {
            flushWatchTimeToSupabase(state.currentVideoId);
            const v = getAdjacentVideo('previous'); if (v) selectVideo(v.id);
        });
        DOMElements.nextVideoBtn.addEventListener('click', () => {
            flushWatchTimeToSupabase(state.currentVideoId);
            const v = getAdjacentVideo('next'); if (v) selectVideo(v.id);
        });

        // Flush watch time on tab hide / browser minimize (abrupt close safety net)
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden' && state.currentVideoId) {
                state.watchSessionActive = false;
                flushWatchTimeToSupabase(state.currentVideoId);
            }
            if (document.visibilityState === 'visible' && state.isPlaying && state.currentVideoId) {
                state.watchLastTime = DOMElements.videoPlayer ? DOMElements.videoPlayer.currentTime : 0;
                state.watchSessionActive = true;
            }
        });

        DOMElements.postCommentBtn.addEventListener('click', async () => {
            const content = DOMElements.newCommentInput.value.trim();
            if (!content || !state.user) return;
            DOMElements.postCommentBtn.disabled = true; DOMElements.postCommentBtn.textContent = 'Posting...';
            try {
                const { data, error } = await supabase.from('video_comments').insert({
                    course_slug: state.courseSlug, video_id: state.currentVideoId.toString(),
                    user_id: state.user.id, user_email: state.user.email, content: content
                }).select();
                if (error) throw error;
                DOMElements.newCommentInput.value = '';
                await fetchComments();
            } catch (error) {
                alert('Failed to post comment. Please try again.');
            } finally {
                DOMElements.postCommentBtn.disabled = false; DOMElements.postCommentBtn.textContent = 'Post';
            }
        });

        DOMElements.submitReportBtn.addEventListener('click', async () => {
            const description = DOMElements.reportDescriptionInput.value.trim();
            if (!description || !state.user) return;
            DOMElements.submitReportBtn.disabled = true; DOMElements.submitReportBtn.textContent = 'Submitting...';
            try {
                const { error } = await supabase.from('course_reports').insert({
                    user_id: state.user.id, course_slug: state.courseSlug, description, page_url: window.location.href
                });
                if (error) throw error;
                alert('Report submitted successfully. We will look into it.');
                DOMElements.reportDescriptionInput.value = '';
                setActiveTab('overview');
            } catch (error) {
                alert('Failed to submit report.');
            } finally {
                DOMElements.submitReportBtn.disabled = false; DOMElements.submitReportBtn.textContent = 'Submit Report';
            }
        });

        DOMElements.viewerCloseBtn.addEventListener('click', closeResourceViewer);
        DOMElements.viewerFullscreenBtn.addEventListener('click', toggleFullscreen);
        DOMElements.pdfPrevPage.addEventListener('click', () => { if (state.pdfCurrentPage > 1) renderPdfPage(state.pdfCurrentPage - 1); });
        DOMElements.pdfNextPage.addEventListener('click', () => { if (state.pdfCurrentPage < state.pdfTotalPages) renderPdfPage(state.pdfCurrentPage + 1); });
        DOMElements.viewerDownloadBtn.addEventListener('click', () => { if (state.currentResource) downloadResource(state.currentResource) });
        if (DOMElements.viewerHeaderDownloadBtn) {
            DOMElements.viewerHeaderDownloadBtn.addEventListener('click', () => { if (state.currentResource) downloadResource(state.currentResource); });
        }

        // Synchronize state and UI when native fullscreen is entered/exited
        document.addEventListener('fullscreenchange', () => {
            state.isFullscreen = !!document.fullscreenElement;
            updateFullscreenButtonUI();
        });
        document.addEventListener('webkitfullscreenchange', () => {
            state.isFullscreen = !!document.webkitFullscreenElement;
            updateFullscreenButtonUI();
        });

        if (DOMElements.closeNoDownloadBtn) {
            DOMElements.closeNoDownloadBtn.addEventListener('click', () => {
                DOMElements.noDownloadPopup.classList.remove('active');
            });
        }

        const video = DOMElements.videoPlayer;

        // Keep loading overlay logic
        video.addEventListener('loadedmetadata', () => {
            DOMElements.videoLoadingOverlay.style.display = 'none';
            state.retryCount = 0;
            const virtualStartTime = state.videoStartTimes[state.currentVideoId] || 0;
            if (virtualStartTime > 0 && video.currentTime < virtualStartTime) {
                video.currentTime = virtualStartTime;
            }
            handleVideoMetadata(video);
        });
        video.addEventListener('waiting', () => DOMElements.videoLoadingOverlay.style.display = 'flex');
        video.addEventListener('playing', () => DOMElements.videoLoadingOverlay.style.display = 'none');

        // Error handling with retry
        video.addEventListener('error', () => {
            if (video.error && (video.error.code === 2 || video.error.code === 3 || video.error.code === 4)) {
                DOMElements.videoLoadingOverlay.style.display = 'flex';
                setTimeout(() => { attemptReload(); }, 2000);
            } else {
                DOMElements.videoLoadingOverlay.style.display = 'none';
            }
        });

        window.onerror = (msg, url, line, col, error) => {
            logFrontendError(msg, error ? error.stack : `Line: ${line}, Col: ${col}`, url);
        };
        window.addEventListener('unhandledrejection', (event) => {
            let errorMessage = 'Unhandled Promise Rejection';
            let errorStack = '';
            if (event.reason) {
                if (typeof event.reason === 'object') {
                    errorMessage = event.reason.message || JSON.stringify(event.reason);
                    errorStack = event.reason.stack || '';
                } else {
                    errorMessage = String(event.reason);
                }
            }
            logFrontendError(errorMessage, errorStack, 'Promise Rejection');
        });
    };

    const init = async () => {
        const urlParams = new URLSearchParams(window.location.search);
        let rawSlug = (urlParams.get('course') || '').trim().toLowerCase().replace(/\/+$/, '');
        if (slugAliases[rawSlug]) {
            rawSlug = slugAliases[rawSlug];
        }
        state.courseSlug = rawSlug;
        document.body.classList.toggle('articleship-course', isCompactResourceCourse());
        if (!state.courseSlug || !courses[state.courseSlug]) {
            window.location.href = '/learning-management-system/';
            return;
        }
        state.course = { ...courses[state.courseSlug], progress: 0 };

        DOMElements.courseTitle.textContent = state.course.title;
        DOMElements.courseDescription.textContent = state.course.description;
        DOMElements.courseHeaderBanner.style.background = `linear-gradient(rgba(0, 0, 0, 0.55), rgba(0, 0, 0, 0.55)), url('${state.course.thumbnail}')`;
        DOMElements.courseHeaderBanner.style.backgroundSize = 'cover';
        DOMElements.courseHeaderBanner.style.backgroundPosition = 'center';

        DOMElements.enrollCourseTitle.textContent = state.course.title;
        DOMElements.enrollCourseThumbnail.src = state.course.thumbnail;

        setupEventListeners();
        await checkAuth();

        supabase.auth.onAuthStateChange(async (event, session) => {
            if (event === 'SIGNED_OUT') {
                window.location.href = '/login.html';
                return;
            }
            if (session && session.user) {
                state.user = session.user;
                if (DOMElements.userDisplayName) DOMElements.userDisplayName.textContent = session.user.user_metadata?.first_name || session.user.email.split('@')[0];
                if (DOMElements.profileDropdownName) DOMElements.profileDropdownName.textContent = session.user.user_metadata?.full_name || session.user.email;
                if (DOMElements.profileDropdownEmail) DOMElements.profileDropdownEmail.textContent = session.user.email;
                if (!state.isEnrolled) await checkEnrollment();
            }
        });
    };

    init();
});

/**
 * csvFilterRows — global, called by the search input's oninput handler.
 * Shows/hides rows, highlights matching cells and exact matching words.
 * Excludes row numbers from matching so row indices are not falsely matched.
 */
function csvFilterRows(query) {
    // An Excel-look grid on screen searches its own rows.
    const xlGrid = document.getElementById('xl-grid');
    if (xlGrid && window.MSCExcelGrid) {
        const text = (query || '').trim();
        const found = window.MSCExcelGrid.filterGrid(xlGrid, text);
        const clear = document.getElementById('csv-search-clear-btn');
        if (clear) clear.style.display = text ? 'flex' : 'none';
        const bar = document.getElementById('csv-info-bar');
        if (bar) bar.textContent = text ? `${found.visible} of ${found.total} rows (${found.matches} match${found.matches !== 1 ? 'es' : ''})` : `${found.total} rows`;
        return;
    }
    const table = document.getElementById('csv-preview-table');
    const infoBar = document.getElementById('csv-info-bar');
    if (!table) return;

    const rows = table.querySelectorAll('tbody tr');
    const q = (query || '').trim();
    const qLower = q.toLowerCase();
    let visibleCount = 0;
    let matchCount = 0;
    const totalCount = rows.length;

    const escapeRegex = (s) => s.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = q ? new RegExp(`(${escapeRegex(q)})`, 'gi') : null;

    rows.forEach(row => {
        const dataCells = row.querySelectorAll('td:not(.csv-row-num)');
        if (!q) {
            row.classList.remove('csv-row-hidden', 'csv-row-match');
            dataCells.forEach(cell => {
                cell.classList.remove('csv-cell-match');
                const raw = cell.dataset.raw !== undefined ? cell.dataset.raw : cell.textContent;
                cell.textContent = raw;
            });
            visibleCount++;
        } else {
            let rowMatched = false;
            dataCells.forEach(cell => {
                const raw = cell.dataset.raw !== undefined ? cell.dataset.raw : cell.textContent;
                if (!cell.dataset.raw) cell.dataset.raw = raw;

                if (raw && raw.toLowerCase().includes(qLower)) {
                    rowMatched = true;
                    matchCount++;
                    cell.classList.add('csv-cell-match');
                    cell.innerHTML = raw.replace(regex, '<mark class="csv-highlight">$1</mark>');
                } else {
                    cell.classList.remove('csv-cell-match');
                    cell.textContent = raw;
                }
            });

            if (rowMatched) {
                row.classList.remove('csv-row-hidden');
                row.classList.add('csv-row-match');
                visibleCount++;
            } else {
                row.classList.add('csv-row-hidden');
                row.classList.remove('csv-row-match');
            }
        }
    });

    const clearBtn = document.getElementById('csv-search-clear-btn');
    if (clearBtn) {
        clearBtn.style.display = q ? 'flex' : 'none';
    }

    if (infoBar) {
        const colMatch = table.querySelector('thead tr') ? (table.querySelector('thead tr').cells.length - 1) : 0;
        if (q) {
            infoBar.textContent = `${visibleCount} of ${totalCount} row${totalCount !== 1 ? 's' : ''} (${matchCount} match${matchCount !== 1 ? 'es' : ''}) · ${colMatch} cols`;
        } else {
            infoBar.textContent = `${totalCount} row${totalCount !== 1 ? 's' : ''} · ${colMatch} cols`;
        }
    }
}

function clearCsvSearch() {
    const input = document.getElementById('csv-search-input');
    const clearBtn = document.getElementById('csv-search-clear-btn');
    if (input) {
        input.value = '';
        csvFilterRows('');
        input.focus();
    }
    if (clearBtn) clearBtn.style.display = 'none';
}
