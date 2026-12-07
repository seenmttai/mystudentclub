/* One resource library for every career stage. Premium discovery is names-only. */
(function (global) {
    'use strict';
    const FRESHER_DIR = '/assets/ca-fresher-resources/';
    const INDUSTRIAL_DIR = '/assets/ca-industrial-resources/';
    const editable = (title, directory, stem, priority) => ({
        title, category: 'cv-prep', sort_order: priority,
        viewUrl: directory + stem + '.pdf', downloadUrl: directory + stem + '.docx',
        fileName: stem.replace(/_/g, ' ') + '.docx', format: 'DOCX',
        description: 'An editable Word template, ready to make your own.'
    });
    const pdf = (title, directory, stem, priority) => ({
        title, category: 'interview-guidance', sort_order: priority,
        viewUrl: directory + stem + '.pdf', downloadUrl: directory + stem + '.pdf',
        fileName: stem + '.pdf', format: 'PDF', description: 'Practical guidance to keep your preparation on track.'
    });
    const fresherResources = [
        editable('CV Template 1', FRESHER_DIR, 'CV Template-1', 1),
        editable('CV Template 2', FRESHER_DIR, 'CV Template-2', 2),
        editable('Cover Letter CA Fresher', FRESHER_DIR, 'Cover Letter CA Fresher', 3),
        pdf('Interview Syllabus', FRESHER_DIR, 'Interview Syllabus', 4),
        pdf('Interview Booklet', FRESHER_DIR, 'Interview Booklet', 5)
    ];
    // The free Industrial Training Toolkit. Each `upsell` names the premium collection it leads to; `{n}` becomes the live
    // number of premium resources in that collection (n is the fallback until the catalogue loads).
    const industrialResources = [
        { ...pdf('Industrial Training Roadmap', INDUSTRIAL_DIR, 'Industrial_Training_Roadmap', 1), category: 'application-tricks',
            description: 'When to start, how hiring really works, and the 6 steps from CV to offer letter.',
            upsell: { category: 'More Resources', label: 'MSCIT Guidebook + domain roadmaps' } },
        { ...editable('CV Template 2', INDUSTRIAL_DIR, 'Industrial_Training_CV_Template_2', 2) },
        { ...editable('CV Template 3', INDUSTRIAL_DIR, 'Industrial_Training_CV_Template_1', 3), fileName: 'Industrial Training CV Template 3.docx',
            upsell: { category: 'CV Templates', label: '{n} CV templates + 1:1 CV review', n: 62 } },
        { ...editable('Cover Letter', INDUSTRIAL_DIR, 'Coverletter', 4),
            upsell: { category: 'Cover Letter Templates', label: '{n} cover letter templates', n: 5 } },
        { ...editable('Application Mail Template', INDUSTRIAL_DIR, 'Application_Mail_Template', 5), category: 'application-tricks',
            description: 'The subject line, a 3-paragraph application mail and a LinkedIn referral note.',
            upsell: { category: 'Application & Outreach', label: '7 application mails + follow-up & thank-you mails' } },
        { ...pdf('How to Convince Your Principal', INDUSTRIAL_DIR, 'Principal_Talk_Guide', 6), category: 'application-tricks',
            description: 'When to ask, what to say, and what to do if the answer is no.',
            upsell: { category: 'Registration & Forms', label: 'Principal scripts + Form 104 & 109 kit' } },
        { ...pdf('Interview Syllabus', INDUSTRIAL_DIR, 'Syllabus', 7),
            upsell: { category: 'Interview Preparation', label: '6 domain interview booklets + mock interview' } },
        pdf('Finance Interview Questions', INDUSTRIAL_DIR, 'Finance-interview', 8),
        {
            key: 'hiring-companies', title: 'Industrial Training Hiring Companies List', category: 'application-tricks', sort_order: 9,
            viewUrl: 'https://docs.google.com/spreadsheets/d/1yDCBRaadD_qddFyKYRpesyL8h_E91X1dlzA0PfoEdKM/edit?gid=0#gid=0',
            downloadUrl: 'https://docs.google.com/spreadsheets/d/1yDCBRaadD_qddFyKYRpesyL8h_E91X1dlzA0PfoEdKM/export?format=xlsx&gid=0',
            fileName: 'Industrial Training Hiring Companies List.xlsx', format: 'XLSX', downloadUnavailable: true,
            description: 'Explore hiring companies. Download availability is managed by the sheet owner.',
            upsell: { category: 'Application & Outreach', label: '1,500+ verified HR contacts' }
        }
    ];
    const domainInterestTool = {
        title: 'CA Domain Interest & Free Courses',
        url: '/domain-interest-test/',
        action: 'Take 2-min test',
        description: '12 fixed questions to discover your CA domain interest and get verified free upskilling courses.'
    };
    const commonStageTools = [
        domainInterestTool,
        { title: 'AI CV Builder', url: '/cv-builder/', action: 'Build my CV', description: 'Build a one-page CV in minutes. 3 templates are free.' },
        { title: 'AI CV Reviewer', url: '/cv-reviewer/', action: 'Review my CV', description: 'Upload your CV and get an instant score before you apply.' },
        { title: 'Company Interview Questions', url: '/ca-resource', action: 'Browse questions', description: 'Company-specific interview questions shared by CA candidates.' }
    ];
    // Free tools and sessions shown under the toolkit. Swap the session for the new 2-hour video once it is on YouTube.
    const industrialTools = [
        domainInterestTool,
        { title: 'AI CV Builder', url: '/cv-builder/', action: 'Build my CV', description: 'Build a one-page CV in minutes. 3 templates are free.' },
        { title: 'AI CV Reviewer', url: '/cv-reviewer/', action: 'Review my CV', description: 'Upload your CV and get an instant score before you apply.' },
        { title: 'CA CV Checklist', url: '/cv-checklist', action: 'Open checklist', description: 'Check every line of your CV against what recruiters look for.' },
        { title: 'LinkedIn Note Generator', url: '/linkedin-connection-message', action: 'Write a note', description: 'Write a referral request note for any trainee, senior CA or HR.' },
        { title: 'Interview Question Predictor', url: '/interview-predictor', action: 'Predict questions', description: 'Likely questions for the company and role you are interviewing for.' },
        { title: 'Free Guidance Session', url: 'https://www.youtube.com/watch?v=dMPdv-TrCOE', action: 'Watch on YouTube', video: true, description: 'Everything about CA Industrial Training, by CA Padam Bhansali.' }
    ];
    // "Free toolkit vs the Program": what the paid program adds to each free item. `{n}` counts live as above.
    const industrialCompare = [
        { topic: 'CV', free: '2 CV templates, AI CV Builder and Reviewer', program: '{n} CV templates, company-wise selected CVs and a 1:1 CV review by CA Padam Bhansali', category: 'CV Templates', n: 62 },
        { topic: 'Applying', free: '1 application mail, hiring companies list', program: '7 application mails, follow-up and thank-you mails, MSCIT Automail tool and 1,500+ verified HR contacts', category: 'Application & Outreach' },
        { topic: 'Interviews', free: 'Interview syllabus, finance questions', program: 'FP&A, Investment Banking, Finance, Direct Tax, Indirect Tax and Internal Audit booklets, technical and behavioural questions, a personal mock interview', category: 'Interview Preparation' },
        { topic: 'Principal & ICAI', free: 'How to convince your principal', program: 'Principal scripts, Form 104 & 109 filing guide, stamp paper and consent letter formats', category: 'Registration & Forms' },
        { topic: 'Roadmap', free: 'Industrial Training roadmap, guidance session', program: 'MSCIT Guidebook, domain roadmaps, 6-day masterclass and 9 Excel tests', category: 'More Resources' },
        { topic: 'Support', free: 'WhatsApp community', program: 'Weekly doubt solving with CA Padam Bhansali, exclusive vacancies and referrals', category: null }
    ];
    const programs = {
        'industrial-training': { title: 'MSC Industrial Training Program', url: '/ca-industrial-training-program/', courses: ['industrial-training-mastery', 'industrial-training', 'msc-industrial-training-program', 'ca-industrial-training', 'industrial-training-program', 'msc-ca-industrial-training', 'ca-industrial'] },
        'ca-fresher': { title: 'MSC CA Fresher Program', url: '/msc-ca-fresher-program/', courses: ['msc-ca-freshers-program', 'msc-ca-freshers-program-legacy', 'msc-ca-fresher-program', 'ca-freshers', 'freshers', 'ca-freshers-program', 'msc-ca-freshers'] },
        'articleship': { title: 'MSC Articleship Program', url: '/articleship-program/', courses: ['msc-articleship-program', 'articleship-program', 'articleship', 'articleship-mastery', 'msc-articleship-mastery'] },
        'semi-qualified': { title: 'MSC Industrial Training Program', url: '/ca-industrial-training-program/', courses: ['industrial-training-mastery', 'industrial-training', 'msc-industrial-training-program', 'ca-industrial-training', 'industrial-training-program', 'msc-ca-industrial-training', 'ca-industrial', 'msc-ca-freshers-program', 'msc-ca-fresher-program', 'ca-freshers'] }
    };
    function hasProgramEnrollment(courses, programId, canonicalCourse) {
        const program = programs[programId];
        if (!program) return false;
        return (Array.isArray(courses) ? courses : []).some(entry => {
            const course = String(typeof entry === 'string' ? entry : entry?.course || '').trim().toLowerCase();
            const canonical = typeof canonicalCourse === 'function' ? canonicalCourse(course) : course;
            return program.courses.includes(course) || canonical === program.courses[0];
        });
    }
    const pages = {
        'industrial-training': {
            resources: industrialResources, premiumProgram: 'industrial-training', tools: industrialTools, compare: industrialCompare,
            freeTitle: 'Free Industrial Training Toolkit',
            freeIntro: 'Start with the roadmap, then make the templates yours. Everything here is free.'
        },
        'ca-fresher': { resources: fresherResources, premiumProgram: 'ca-fresher', tools: commonStageTools },
        'articleship': { resources: fresherResources.filter(r => r.category === 'cv-prep').map(r => ({ ...r, title: r.title === 'Cover Letter CA Fresher' ? 'Cover Letter' : r.title })), premiumProgram: 'articleship', tools: commonStageTools },
        'semi-qualified': { resources: fresherResources.map(r => ({ ...r, title: r.title === 'Cover Letter CA Fresher' ? 'Cover Letter' : r.title })), premiumProgram: 'industrial-training', tools: commonStageTools },
        'domain-wise-companies': {
            resources: industrialResources.filter(r => r.key === 'hiring-companies').map(r => ({
                ...r, title: 'Hiring Companies List',
                description: 'Companies hiring CA Industrial Trainees, with location and stipend where shared.'
            })),
            premiumProgram: 'industrial-training',
            freeIntro: 'Open the list, shortlist companies in your domain and start applying.'
        }
    };
    const categories = ['cv-prep', 'interview-guidance', 'application-tricks'];
    const titleCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    const compareResourceTitles = (a, b) => titleCollator.compare(a.title, b.title);
    function organizeResources(freeResources, premiumResources) {
        return {
            free: [...freeResources].sort((a, b) => a.sort_order - b.sort_order || compareResourceTitles(a, b)),
            premium: [...premiumResources].sort((a, b) => a.sort_order - b.sort_order || compareResourceTitles(a, b))
        };
    }
    function searchResources(resources, query) {
        const terms = String(query || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
        return resources.filter(resource => {
            const day = Number.isInteger(resource.day_number) ? 'Day ' + resource.day_number : '';
            const text = [resource.title, resource.group_name, inferResourceGroup(resource), day].join(' ').toLocaleLowerCase();
            return terms.every(term => text.includes(term));
        });
    }

    function cleanFileName(name) {
        let value = String(name || 'Resource');
        for (let i = 0; i < 2; i++) { try { const next = decodeURIComponent(value); if (next === value) break; value = next; } catch (_) { break; } }
        return value.replace(/[\\/\x00-\x1f<>:"|?*]/g, '-').trim() || 'Resource';
    }
    const ordinal = value => (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 100000 ? Number(value) : null;
    const collectionNames = ['CV Templates', 'Cover Letter Templates', 'CV Guidance', 'Application & Outreach', 'Interview Preparation', 'Excel Practice', 'Hiring Companies', 'Registration & Forms', 'Career Tools', 'WhatsApp Communities', 'More Resources'];
    function inferResourceGroup(resource) {
        const source = String(resource.group_name || '').trim();
        if (source && !/^(general(?: resources)?|resources|others?)$/i.test(source)) {
            if (/^(?:industrial )?(?:cv|resume) templates?$/i.test(source)) return 'CV Templates';
            if (/^cover[ -]?letters?(?: templates?)?$/i.test(source)) return 'Cover Letter Templates';
            return source;
        }
        const title = resource.title.toLocaleLowerCase();
        if (/cover[ -]?letter/.test(title)) return 'Cover Letter Templates';
        if (/(?:cv|resume|résumé) templates?/.test(title)) return 'CV Templates';
        if (/whats\s*app/.test(title)) return 'WhatsApp Communities';
        if (/excel/.test(title)) return 'Excel Practice';
        if (/\b(ai|tool|builder|waalaxy)\b|personal cv review/.test(title)) return 'Career Tools';
        if (/cv|resume|résumé|professional summary/.test(title)) return 'CV Guidance';
        if (/mail|application|connection notes|message template|follow.?up/.test(title)) return 'Application & Outreach';
        if (/interview|syllabus|technical (round|topics)/.test(title)) return 'Interview Preparation';
        if (/compan|hiring|list of .*firms/.test(title)) return 'Hiring Companies';
        if (/registration|stamp paper|form \d|consent letter/.test(title)) return 'Registration & Forms';
        return 'More Resources';
    }
    // The 11 "Browse by Categories" tiles. A custom LMS group name falls back to the title rules.
    function resourceCategory(resource) {
        const group = inferResourceGroup(resource);
        return collectionNames.includes(group) ? group : inferResourceGroup({ ...resource, group_name: '' });
    }
    function sanitizeCatalogue(rows, program) {
        const seen = new Set();
        return (Array.isArray(rows) ? rows : []).flatMap(row => {
            if (!row || typeof row !== 'object' || Array.isArray(row) || row.program_type !== program || typeof row.title !== 'string' || !row.title.trim()) return [];
            const title = row.title.trim().slice(0, 300);
            const day_number = ordinal(row.day_number);
            const group_name = typeof row.group_name === 'string' ? row.group_name.trim().slice(0, 120) : '';
            const key = JSON.stringify([day_number, group_name.toLocaleLowerCase(), title.toLocaleLowerCase()]);
            if (seen.has(key)) return [];
            seen.add(key);
            // Only public names and ordering metadata cross this boundary. Never copy file paths.
            return [{ title, premium: true, program, day_number, group_name,
                session_order: ordinal(row.session_order), group_order: ordinal(row.group_order), resource_order: ordinal(row.resource_order),
                category: categories.includes(row.category) ? row.category : 'application-tricks',
                sort_order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 50
            }];
        });
    }
    function groupPremiumResources(resources) {
        const days = new Map();
        const rank = value => value === null || value === undefined ? Number.MAX_SAFE_INTEGER : value;
        for (const resource of resources) {
            const dayNumber = ordinal(resource.day_number);
            const dayKey = dayNumber === null ? 'library' : String(dayNumber);
            if (!days.has(dayKey)) days.set(dayKey, { key: dayKey, day_number: dayNumber, groups: new Map() });
            const day = days.get(dayKey);
            const title = inferResourceGroup(resource);
            const key = JSON.stringify([dayKey, title.toLocaleLowerCase()]);
            if (!day.groups.has(key)) day.groups.set(key, { key, title, resources: [], order: rank(resource.group_order), session: rank(resource.session_order) });
            const group = day.groups.get(key);
            group.resources.push(resource);
            group.order = Math.min(group.order, rank(resource.group_order));
            group.session = Math.min(group.session, rank(resource.session_order));
        }
        const fallbackRank = title => { const n = collectionNames.indexOf(title); return n < 0 ? collectionNames.length : n; };
        return [...days.values()].sort((a,b) => rank(a.day_number) - rank(b.day_number)).map(day => ({
            key: day.key, day_number: day.day_number,
            groups: [...day.groups.values()].sort((a,b) => a.session - b.session || a.order - b.order || fallbackRank(a.title) - fallbackRank(b.title) || titleCollator.compare(a.title,b.title)).map(group => ({
                key: group.key, title: group.title,
                resources: [...group.resources].sort((a,b) => {
                    // Keep numbered template families easy to scan even when a source array was uploaded out of order.
                    if (/templates?/i.test(group.title)) return compareResourceTitles(a,b);
                    return rank(a.session_order) - rank(b.session_order) || rank(a.resource_order) - rank(b.resource_order) || a.sort_order - b.sort_order || compareResourceTitles(a,b);
                })
            }))
        }));
    }
    // Fills "{n}" in an upsell label: the live count when there is one, else the fallback, else the number is dropped.
    function fillCount(label, count, fallback) {
        const n = count > 0 ? count : (Number(fallback) > 0 ? Number(fallback) : null);
        return String(label).replace(/\{n\}\s?/g, n === null ? '' : n + ' ').replace(/^\s+/, '').replace(/^./, c => c.toUpperCase());
    }
    function countInCategory(rows, category) {
        return category === '*' ? rows.length : rows.filter(row => resourceCategory(row) === category).length;
    }
    const exports = { cleanFileName, sanitizeCatalogue, pages, programs, hasProgramEnrollment, compareResourceTitles, organizeResources, searchResources, inferResourceGroup, groupPremiumResources, resourceCategory, fillCount, countInCategory, categoryNames: collectionNames };
    if (typeof module !== 'undefined' && module.exports) module.exports = exports;
    global.MSCResourceLibrary = exports;
    if (typeof document === 'undefined') return;

    let config, stage, premiumRows = [], returnFocus, catalogueLoaded = false, catalogueError = false, userCourses = [];
    let premiumQuery = '', selectedDay = 'all', selectedCategory = 'all', spotlightTimer = null;
    const expandedGroups = new Set();
    const GROUP_PREVIEW_SIZE = 3;
    const element = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    function showError(message) {
        let status = document.getElementById('resource-access-error');
        if (!status) { status = element('div', 'resource-access-error'); status.id = 'resource-access-error'; status.setAttribute('role', 'alert'); document.body.append(status); }
        status.textContent = message;
        clearTimeout(showError.timer);
        showError.timer = setTimeout(() => { status.textContent = ''; }, 8000);
    }
    async function openFree(resource, download) {
        const url = new URL(download ? resource.downloadUrl : resource.viewUrl, global.location.origin);
        if (download) {
            const link = element('a');
            let objectUrl = null;
            if (url.origin === global.location.origin) {
                // Ignore server Content-Disposition filenames (including encoded names).
                // The browser saves this Blob with the readable filename below.
                try {
                    const response = await fetch(url.href, { credentials: 'same-origin' });
                    if (!response.ok || /text\/html/i.test(response.headers.get('content-type') || '')) throw new Error('Unavailable file');
                    const file = await response.blob();
                    if (!file.size) throw new Error('Empty file');
                    objectUrl = URL.createObjectURL(file);
                } catch (_) {
                    throw new Error('This download could not be completed. Please try again.');
                }
            }
            link.href = objectUrl || url.href;
            link.download = cleanFileName(resource.fileName);
            link.dataset.noIntercept = 'true';
            link.rel = 'noopener noreferrer';
            if (url.origin !== global.location.origin) link.target = '_blank';
            link.hidden = true;
            document.body.appendChild(link); link.click(); link.remove();
            if (objectUrl) setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
        } else {
            // Public free resources: open PDFs in the ca-resource reader viewer
            const isPdf = /\.pdf$/i.test(url.pathname) || (url.href.toLowerCase().includes('.pdf') && !url.href.includes('drive.google.com'));
            if (isPdf) {
                global.open('/ca-resource/index.html?pdf=' + encodeURIComponent(url.href), '_blank', 'noopener,noreferrer');
            } else {
                global.open(url.href, '_blank', 'noopener,noreferrer');
            }
        }
    }
    async function freeAction(resource, download) {
        if (userCourses && userCourses.length > 0) {
            return openFree(resource, download);
        }
        if (global.MSCProgramAccess) {
            try {
                const access = await global.MSCProgramAccess.getAccess();
                if (access?.hasAccess || (access?.courses && access.courses.length > 0)) {
                    if (access.courses) userCourses = access.courses;
                    return openFree(resource, download);
                }
            } catch (_) { /* ignore and fallback to collector */ }
        }
        const collector = global.resourceFormCollector;
        if (!collector || typeof collector.checkAndAccess !== 'function') {
            showError('The access form is still loading. Please try again in a moment.'); return;
        }
        try {
            await collector.checkAndAccess(resource.title, download ? resource.downloadUrl : resource.viewUrl, () => openFree(resource, download));
        } catch (_) { showError('We could not open this resource. Please try again.'); }
    }
    function showEnrollment(resource, trigger, access) {
        const programId = stage === 'semi-qualified' ? 'industrial-training' : (resource.program || config.premiumProgram);
        const program = programs[programId] || programs['industrial-training'];
        const modal = document.getElementById('resource-enroll-dialog');
        document.getElementById('resource-enroll-title').textContent = 'Enroll in ' + program.title + ' to Access the Premium Resources';
        document.getElementById('resource-enroll-resource').textContent = resource.title;
        document.getElementById('resource-enroll-link').href = program.url;
        const signInBtn = modal.querySelector('a[href*="/login"]');
        if (signInBtn) {
            signInBtn.hidden = Boolean(access?.loggedIn || access?.user);
        }
        returnFocus = trigger;
        modal.showModal();
    }
    async function checkUserAccess() {
        try {
            if (!global.MSCProgramAccess) return;
            const access = await global.MSCProgramAccess.getAccess();
            if (access && access.courses && access.courses.length > 0) {
                userCourses = access.courses;
                // Enrolled students already have the full kit: no lock lines or "See the Program" band for them.
                if (hasProgramEnrollment(userCourses, config.premiumProgram, global.MSCProgramAccess.canonicalCourse)) document.body.classList.add('resource-program-enrolled');
                renderPremiumResults();
            }
        } catch (_) { /* ignore */ }
    }
    async function premiumAction(resource, trigger, download = false) {
        trigger.disabled = true;
        try {
            if (!global.MSCProgramAccess) throw new Error('Access check unavailable');
            const access = await global.MSCProgramAccess.getAccess();
            if (access.error) throw access.error;
            if (access.courses) userCourses = access.courses;
            const isEnrolled = hasProgramEnrollment(access?.courses, resource.program, global.MSCProgramAccess.canonicalCourse) ||
                (stage === 'semi-qualified' && (hasProgramEnrollment(access?.courses, 'industrial-training', global.MSCProgramAccess.canonicalCourse) || hasProgramEnrollment(access?.courses, 'ca-fresher', global.MSCProgramAccess.canonicalCourse)));
            if (isEnrolled) {
                const actionParam = download ? '&action=download' : '';
                if (resource.viewUrl || resource.url) {
                    const target = (download && resource.downloadUrl) ? resource.downloadUrl : (resource.viewUrl || resource.url);
                    if (download) {
                        const link = element('a');
                        link.href = target;
                        link.download = cleanFileName(resource.fileName || resource.title);
                        link.dataset.noIntercept = 'true';
                        link.rel = 'noopener noreferrer';
                        link.hidden = true;
                        document.body.appendChild(link);
                        link.click();
                        link.remove();
                    } else {
                        global.location.href = '/ca-resource/index.html?pdf=' + encodeURIComponent(target);
                    }
                } else if (resource.fileName) {
                    global.location.href = '/ca-resource/resource/?name=' + encodeURIComponent(resource.fileName) + '&program=' + encodeURIComponent(resource.program || '') + actionParam;
                } else {
                    global.location.href = '/ca-resource/resource/?name=' + encodeURIComponent(resource.title) + '&program=' + encodeURIComponent(resource.program || '') + actionParam;
                }
            } else showEnrollment(resource, trigger, access);
        } catch (_) { showError('We could not check your program access. Please try again.'); }
        finally { trigger.disabled = false; }
    }
    function icon(name) {
        const paths = {
            lock: '<path fill="currentColor" fill-rule="evenodd" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 5a3 3 0 0 1 6 0v3H9V7zm3 6a1.75 1.75 0 0 1 1.75 1.75c0 .64-.34 1.2-.85 1.51l.6 2.24a.5.5 0 0 1-.48.63h-2.04a.5.5 0 0 1-.48-.63l.6-2.24A1.75 1.75 0 0 1 12 13z" clip-rule="evenodd"/>',
            download: '<path d="M12 3v12m-5-5 5 5 5-5M5 16v4h14v-4"/>',
            file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8m-8 4h5"/>',
            search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>'
        };
        const node = element('span', 'resource-icon');
        node.setAttribute('aria-hidden', 'true');
        node.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + paths[name] + '</svg>';
        return node;
    }
    function renderCard(resource, headingLevel = 'h3') {
        const card = element('article', 'resource-card' + (resource.premium ? ' resource-premium' : ''));
        const top = element('div', 'resource-card-top');
        if (resource.premium) {
            const groupType = inferResourceGroup(resource);
            const iconClass = /cv|resume/i.test(groupType) ? 'icon-blue' : /cover/i.test(groupType) ? 'icon-amber' : /excel/i.test(groupType) ? 'icon-green' : /interview/i.test(groupType) ? 'icon-purple' : 'icon-indigo';
            const iconBox = element('div', 'resource-premium-icon ' + iconClass);
            iconBox.append(icon('file'));
            const headerText = element('div', 'resource-premium-header-text');
            headerText.append(element(headingLevel, 'resource-title', resource.title), element('span', 'resource-subtitle', 'Included with Program'));
            top.append(iconBox, headerText);
            card.append(top);

            const programDisplayName = stage === 'semi-qualified'
                ? 'Industrial Training Program'
                : (resource.program || '').toLowerCase().includes('articleship')
                ? 'Articleship Program'
                : (resource.program || '').toLowerCase().includes('semi')
                ? 'Industrial Training Program'
                : (resource.program || '').toLowerCase().includes('fresher')
                ? 'CA Fresher Program'
                : 'Industrial Training Program';

            const isEnrolled = hasProgramEnrollment(userCourses, resource.program, global.MSCProgramAccess?.canonicalCourse) ||
                (stage === 'semi-qualified' && (hasProgramEnrollment(userCourses, 'industrial-training', global.MSCProgramAccess?.canonicalCourse) || hasProgramEnrollment(userCourses, 'ca-fresher', global.MSCProgramAccess?.canonicalCourse)));

            const previewBox = element('div', 'premium-card-preview');
            const previewLines = element('div', 'preview-mock-lines');
            previewLines.innerHTML = '<div class="mock-grid-row"><div class="mock-card-item mock-card-teal"><div class="mock-badge mock-badge-teal"></div><div class="mock-item-body"><div class="mock-avatar"></div><div class="mock-lines"><span></span><span></span></div></div></div><div class="mock-card-item mock-card-doc"><div class="mock-doc-header"><span class="mock-purple-icon"></span><span class="mock-doc-title"></span></div><div class="mock-doc-lines"><span></span><span></span></div></div></div><div class="mock-grid-row"><div class="mock-card-item mock-card-amber"><div class="mock-badge mock-badge-amber"></div><div class="mock-item-body"><div class="mock-avatar amber"></div><div class="mock-lines"><span></span><span></span></div></div></div><div class="mock-card-item mock-card-doc"><div class="mock-doc-lines"><span></span><span></span></div></div></div>';
            const lockOverlay = element('div', 'preview-lock-overlay');

            const actions = element('div', 'resource-actions');
            (resource.downloadUnavailable ? [false] : [true, false]).forEach(download => {
                const label = download ? 'Download Now' : 'Buy Course';
                const visibleLabel = download ? 'Download' : 'View';
                const button = element('button', 'resource-action' + (download ? ' premium-action-download' : ' secondary premium-action-view'));
                if (download) button.append(icon('download'));
                button.append(document.createTextNode(visibleLabel));
                button.type = 'button';
                button.setAttribute('aria-label', label + ': ' + resource.title + ' (premium resource)');
                button.addEventListener('click', () => premiumAction(resource, button, download));
                actions.append(button);
            });

            if (isEnrolled) {
                card.classList.add('premium-unlocked');
                lockOverlay.append(actions);
            } else {
                const lockIconBadge = element('div', 'lock-icon-circle');
                lockIconBadge.append(icon('lock'));
                const lockText = element('div', 'lock-notice-text');
                lockText.innerHTML = '<span>Available with</span><strong>' + programDisplayName + '</strong>';
                lockOverlay.append(lockIconBadge, lockText, actions);
            }
            previewBox.append(previewLines, lockOverlay);
            card.append(previewBox);
        } else {
            const file = element('div', 'resource-file-icon');
            file.append(icon('file'));
            top.append(file, element('span', 'resource-format', resource.downloadUnavailable ? 'GOOGLE SHEET' : resource.format === 'DOCX' ? 'EDITABLE WORD' : resource.format));
            card.append(top, element(headingLevel, 'resource-title', resource.title));
            card.append(element('p', 'resource-description', resource.description));
            const actions = element('div', 'resource-actions');
            (resource.downloadUnavailable ? [false] : [true, false]).forEach(download => {
                const label = resource.downloadUnavailable ? 'Open Google Sheet' : download ? 'Download ' + resource.format : 'Preview';
                const visibleLabel = resource.downloadUnavailable ? 'Open Google Sheet' : download ? 'Download' : 'Preview';
                const button = element('button', 'resource-action' + ((!resource.downloadUnavailable && !download) ? ' secondary' : ''));
                if (download) button.append(icon('download'));
                button.append(document.createTextNode(visibleLabel));
                button.type = 'button';
                button.setAttribute('aria-label', label + ': ' + resource.title);
                button.addEventListener('click', () => freeAction(resource, download));
                actions.append(button);
            });
            card.append(actions);
            if (resource.upsell) card.append(renderUpsell(resource.upsell));
        }
        return card;
    }
    // "In the Program: 62 CV templates + 1:1 CV review →" under a free card. Opens that premium collection below.
    function renderUpsell(upsell) {
        const button = element('button', 'resource-upsell');
        button.type = 'button';
        button.append(icon('lock'), element('span', 'resource-upsell-text'));
        const text = button.querySelector('.resource-upsell-text');
        text.append(element('span', 'resource-upsell-label', 'In the Program: '), element('strong', ''));
        const count = button.querySelector('strong');
        count.dataset.countLabel = upsell.label;
        count.dataset.countCategory = upsell.category;
        if (upsell.n) count.dataset.countFallback = String(upsell.n);
        button.addEventListener('click', () => selectCategory(upsell.category));
        syncCount(count, button);
        return button;
    }
    function syncCount(node, labelled) {
        const live = catalogueLoaded ? countInCategory(premiumRows, node.dataset.countCategory) : 0;
        // The fallback only stands in until the catalogue loads; after that the live count wins, even when it is 0.
        node.textContent = fillCount(node.dataset.countLabel, live, catalogueLoaded ? null : node.dataset.countFallback);
        const owner = labelled || node.closest('.resource-upsell');
        if (owner) owner.setAttribute('aria-label', owner.textContent.trim() + '. Show in Premium Resources');
    }
    function syncCounts() {
        document.querySelectorAll('[data-count-label]').forEach(node => syncCount(node));
    }
    function renderTools(tools) {
        const wrap = element('div', 'resource-tools');
        const head = element('div', 'resource-tools-header');
        const heading = element('h3', '', 'Free tools & sessions');
        heading.id = 'resource-tools-title';
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-labelledby', heading.id);
        head.append(heading, element('p', '', 'Build your CV, check it, write referral notes and prepare for interviews.'));
        const list = element('div', 'resource-tools-list');
        tools.forEach(tool => {
            const link = element('a', 'resource-tool' + (tool.video ? ' resource-tool-video' : ''));
            link.href = tool.url;
            if (/^https?:/i.test(tool.url)) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
            const badge = element('span', 'resource-tool-icon');
            badge.setAttribute('aria-hidden', 'true');
            badge.innerHTML = tool.video
                ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l10.5-6.5z"/></svg>'
                : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4z"/><path d="M19 14l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>';
            const copy = element('span', 'resource-tool-copy');
            copy.append(element('strong', '', tool.title), element('span', 'resource-tool-desc', tool.description), element('span', 'resource-tool-action', tool.action + ' →'));
            link.append(badge, copy);
            list.append(link);
        });
        wrap.append(head, list);
        return wrap;
    }
    // Free toolkit vs the Program, with the way in. Sits between the Free and Premium sections.
    function renderCompare(rows) {
        const program = programs[config.premiumProgram];
        const band = element('aside', 'resource-upgrade');
        band.setAttribute('aria-labelledby', 'resource-upgrade-title');
        const head = element('div', 'resource-upgrade-head');
        const heading = element('h2', '', 'The free toolkit gets you started. The Program gets you the offer.');
        heading.id = 'resource-upgrade-title';
        head.append(element('span', 'resource-upgrade-eyebrow', 'Free toolkit vs ' + program.title), heading);
        const table = element('table', 'resource-upgrade-table');
        const thead = element('thead');
        const headRow = element('tr');
        [['', 'What'], ['Free', 'Free toolkit'], ['Program', program.title]].forEach(([key, label]) => {
            const th = element('th', key ? 'col-' + key.toLowerCase() : '', label);
            th.scope = 'col';
            if (!key) th.className = 'resource-visually-hidden-cell';
            headRow.append(th);
        });
        thead.append(headRow);
        const body = element('tbody');
        rows.forEach(row => {
            const tr = element('tr');
            const topic = element('th', '', row.topic);
            topic.scope = 'row';
            const free = element('td', 'col-free');
            free.dataset.label = 'Free';
            free.append(element('span', '', row.free));
            const paid = element('td', 'col-program');
            paid.dataset.label = 'Program';
            const text = element('span');
            if (/\{n\}/.test(row.program)) {
                text.dataset.countLabel = row.program;
                text.dataset.countCategory = row.category || '*';
                if (row.n) text.dataset.countFallback = String(row.n);
                text.textContent = fillCount(row.program, 0, row.n);
            } else text.textContent = row.program;
            const cell = element('span', 'resource-upgrade-cell');
            cell.append(icon('lock'), text);
            paid.append(cell);
            tr.append(topic, free, paid);
            body.append(tr);
        });
        table.append(thead, body);
        const actions = element('div', 'resource-upgrade-actions');
        const enroll = element('a', 'resource-action resource-upgrade-cta', 'See the Program →');
        enroll.href = program.url;
        const browse = element('button', 'resource-action secondary resource-upgrade-browse');
        browse.type = 'button';
        const browseText = element('span');
        browseText.dataset.countLabel = 'Browse all {n} premium resources';
        browseText.dataset.countCategory = '*';
        browseText.textContent = fillCount(browseText.dataset.countLabel, 0);
        browse.append(browseText);
        browse.addEventListener('click', () => showAllPremium());
        actions.append(enroll, browse);
        band.append(head, table, actions);
        return band;
    }
    function sectionHeader(id, title, count, description) {
        const header = element('div', 'resource-section-header');
        const copy = element('div', 'resource-section-copy');
        const titleRow = element('div', 'resource-section-title');
        const heading = element('h2', '', title);
        heading.id = 'resource-' + id;
        const badge = element('span', 'resource-count', String(count));
        badge.id = 'resource-' + id + '-count';
        badge.setAttribute('aria-label', count + ' resources');
        titleRow.append(heading, badge);
        copy.append(titleRow, element('p', 'resource-section-intro', description));
        header.append(copy);
        const actions = element('div', 'resource-section-actions');
        if (id === 'premium') {
            // "View all" shows the whole premium library: no category, search or day filter, and every collection open.
            // (It used to link to its own heading, so it did nothing. The Free list already shows every free resource.)
            const viewAll = element('a', 'hub-view-link', 'View all →');
            viewAll.href = '#resource-premium';
            viewAll.addEventListener('click', event => { event.preventDefault(); showAllPremium(); });
            actions.append(viewAll);
        }
        header.append(actions);
        return header;
    }
    function renderPremiumResults(focusGroup) {
        const grid = document.getElementById('premium-resources-list');
        if (!grid) return;
        const scoped = selectedCategory === 'all' ? premiumRows : premiumRows.filter(resource => resourceCategory(resource) === selectedCategory);
        const days = groupPremiumResources(scoped);
        const filters = document.getElementById('premium-day-filters');
        const focusedDay = filters.contains(document.activeElement) ? document.activeElement.dataset.day : null;
        const hasDays = days.some(day => day.day_number !== null);
        if (selectedDay !== 'all' && !days.some(day => day.key === selectedDay)) selectedDay = 'all';
        filters.replaceChildren();
        filters.hidden = !hasDays;
        if (hasDays) [{key:'all',label:'All days',count:scoped.length}, ...days.map(day => ({key:day.key,label:day.day_number === null ? 'More resources' : 'Day ' + day.day_number,count:day.groups.reduce((sum,group)=>sum+group.resources.length,0)}))].forEach(day => {
            const button = element('button', 'premium-day-filter'); button.type = 'button'; button.dataset.day = day.key;
            button.setAttribute('aria-pressed', String(selectedDay === day.key));
            button.setAttribute('aria-label',day.label + ', ' + day.count + (day.count===1 ? ' resource' : ' resources'));
            button.append(document.createTextNode(day.label),element('span','',String(day.count)));
            button.addEventListener('click',()=>{selectedDay=day.key;renderPremiumResults();});
            filters.append(button);
            if (focusedDay === day.key) button.focus({preventScroll:true});
        });
        const count = document.getElementById('resource-premium-count');
        count.textContent = catalogueLoaded ? String(premiumRows.length) : '—';
        count.setAttribute('aria-label', catalogueLoaded ? premiumRows.length + ' resources' : (catalogueError ? 'Resource count unavailable' : 'Resource count loading'));
        grid.replaceChildren();
        const searching = Boolean(premiumQuery.trim());
        let matches = 0, collectionCount = 0;
        days.filter(day => selectedDay === 'all' || day.key === selectedDay).forEach((day, dayIndex) => {
            const matchingGroups = day.groups.map(group => ({...group, matching:searchResources(group.resources,premiumQuery)})).filter(group => group.matching.length);
            if (!matchingGroups.length) return;
            const section = element('section','premium-day');
            const dayHeading = element('div','premium-day-heading');
            const heading = element('h3','',day.day_number === null ? (hasDays ? 'More resources' : 'Resource collections') : 'Day ' + day.day_number);
            heading.id = 'premium-day-' + day.key;
            section.setAttribute('aria-labelledby',heading.id);
            const dayCount = matchingGroups.reduce((sum,group)=>sum+group.matching.length,0);
            dayHeading.append(heading,element('p','',matchingGroups.length + (matchingGroups.length===1 ? ' collection' : ' collections') + ' · ' + dayCount + (dayCount===1 ? ' resource' : ' resources')));
            section.append(dayHeading);
            matchingGroups.forEach((group,groupIndex) => {
                matches += group.matching.length; collectionCount++;
                const expanded = expandedGroups.has(group.key);
                const shown = searching || expanded ? group.matching : group.matching.slice(0,GROUP_PREVIEW_SIZE);
                const collection = element('section','premium-collection');
                collection.dataset.group = group.key;
                const collectionId = 'premium-collection-' + dayIndex + '-' + groupIndex;
                const header = element('div','premium-collection-header');
                const copy = element('div','premium-collection-copy');
                const groupHeading = element('h4','',group.title); groupHeading.id = collectionId + '-title';
                collection.setAttribute('aria-labelledby',groupHeading.id);
                copy.append(groupHeading,element('p','',searching ? group.matching.length + ' matching · ' + group.resources.length + ' total' : group.resources.length + (group.resources.length===1 ? ' resource' : ' resources')));
                header.append(copy);
                if (!searching && group.resources.length > GROUP_PREVIEW_SIZE) {
                    const toggle = element('button','premium-group-toggle',expanded ? 'Show less' : 'View all ' + group.resources.length);
                    toggle.type='button'; toggle.dataset.groupToggle=group.key;
                    toggle.setAttribute('aria-expanded',String(expanded)); toggle.setAttribute('aria-controls',collectionId);
                    toggle.setAttribute('aria-label',(expanded ? 'Show less: ' : 'View all ' + group.resources.length + ' ') + group.title + (day.day_number===null ? '' : ' for Day ' + day.day_number));
                    toggle.addEventListener('click',()=>{if(expandedGroups.has(group.key))expandedGroups.delete(group.key);else expandedGroups.add(group.key);renderPremiumResults(group.key);});
                    header.append(toggle);
                }
                const list = element('div','resources-list premium-collection-list'); list.id=collectionId;
                shown.forEach(resource=>list.append(renderCard(resource,'h5')));
                collection.append(header,list);section.append(collection);
            });
            grid.append(section);
        });
        const empty = document.getElementById('premium-resources-empty');
        empty.hidden = matches > 0 || !catalogueLoaded;
        empty.textContent = !premiumRows.length ? 'New program resources will appear here as they are added.'
            : !scoped.length ? 'No premium ' + selectedCategory + ' resources yet. Choose another category.'
            : 'No resources match your search. Try another keyword' + (selectedCategory === 'all' ? '' : ' or tap Show all categories') + (selectedDay === 'all' ? '' : ' or choose All days') + '.';
        const summary = document.getElementById('premium-search-results');
        summary.textContent = !catalogueLoaded ? (catalogueError ? 'Premium library unavailable' : 'Loading resources…') : searching
            ? matches + (matches===1 ? ' match' : ' matches') + (selectedDay==='all' ? '' : ' in ' + (selectedDay==='library' ? 'More resources' : 'Day ' + selectedDay))
            : scoped.length ? matches + (matches===1 ? ' resource · ' : ' resources · ') + collectionCount + (collectionCount===1 ? ' collection' : ' collections') : 'No premium resources added yet';
        document.querySelector('.resource-search-toolbar').hidden = catalogueLoaded && premiumRows.length === 0;
        if (focusGroup) [...grid.querySelectorAll('[data-group-toggle]')].find(button=>button.dataset.groupToggle===focusGroup)?.focus({preventScroll:true});
        updateCategoryUI();
        syncCounts();
    }
    // ─── Discovery hub: category tiles, "All categories" menu, top search and chips ───
    // Categories and their counts are the tiles written in the page, so the menu always matches the tiles.
    function pageCategories() {
        return [...document.querySelectorAll('.category-tile[data-category]')].map(tile => ({
            name: tile.dataset.category,
            count: (tile.querySelector('.tile-content p')?.textContent.match(/\d+/) || [null])[0]
        }));
    }
    // Each tile shows how many resources of this page's own program are in that category, from the same catalogue as the
    // list below (the LMS resources of that course). Not loaded yet: "…". Unavailable: "—".
    function syncTileCounts() {
        const counts = {};
        premiumRows.forEach(row => { const name = resourceCategory(row); counts[name] = (counts[name] || 0) + 1; });
        document.querySelectorAll('.category-tile[data-category]').forEach(tile => {
            const label = tile.querySelector('.tile-content p');
            if (!label) return;
            if (!catalogueLoaded) { label.textContent = catalogueError ? '—' : '…'; return; }
            const count = counts[tile.dataset.category] || 0;
            label.textContent = count === 0 ? 'No resources yet' : count + (count === 1 ? ' resource' : ' resources');
        });
    }
    function updateCategoryUI() {
        syncTileCounts();
        document.querySelectorAll('.category-tile[data-category]').forEach(tile => {
            const name = tile.dataset.category;
            const countText = tile.querySelector('.tile-content p')?.textContent.trim();
            tile.setAttribute('aria-pressed', String(selectedCategory === name));
            tile.setAttribute('aria-label', name + (countText ? ', ' + countText : '') + '. Show in Premium Resources');
        });
        const selectedLabel = document.getElementById('hubCategorySelectedLabel');
        if (selectedLabel) selectedLabel.textContent = selectedCategory === 'all' ? 'All categories' : selectedCategory;
        const bar = document.getElementById('premium-category-filter');
        if (bar) {
            bar.hidden = selectedCategory === 'all';
            const text = bar.querySelector('.premium-category-filter-text');
            if (text && selectedCategory !== 'all') {
                text.replaceChildren(element('span', 'premium-category-filter-badge', 'Premium'), element('strong', '', selectedCategory),
                    document.createTextNode(' · included with the ' + programs[config.premiumProgram].title));
            }
        }
        renderCategoryMenu(pageCategories());
    }
    function renderCategoryMenu(available) {
        const menu = document.getElementById('hub-category-menu');
        if (!menu) return;
        const focusedKey = menu.contains(document.activeElement) ? document.activeElement.dataset.category : null;
        menu.replaceChildren();
        [{ name: 'all', label: 'All categories', count: null }, ...available.map(category => ({ ...category, label: category.name }))].forEach(category => {
            const item = element('button', 'hub-category-menu-item');
            item.type = 'button';
            item.dataset.category = category.name;
            item.setAttribute('role', 'menuitemradio');
            item.setAttribute('aria-checked', String(selectedCategory === category.name));
            item.tabIndex = -1;
            item.append(element('span', '', category.label));
            if (category.count !== null) item.append(element('span', 'hub-category-menu-count', String(category.count)));
            item.addEventListener('click', () => { closeCategoryMenu(); selectCategory(category.name); });
            menu.append(item);
            if (focusedKey === category.name) item.focus({ preventScroll: true });
        });
    }
    function openCategoryMenu() {
        const menu = document.getElementById('hub-category-menu');
        const button = document.getElementById('hubCategoryMenuBtn');
        if (!menu || !button) return;
        menu.hidden = false;
        button.setAttribute('aria-expanded', 'true');
        if (typeof menu.scrollIntoView === 'function') menu.scrollIntoView({ block: 'nearest' });
        const items = [...menu.querySelectorAll('[role="menuitemradio"]')];
        (items.find(item => item.getAttribute('aria-checked') === 'true') || items[0])?.focus({ preventScroll: true });
    }
    function closeCategoryMenu(returnFocus) {
        const menu = document.getElementById('hub-category-menu');
        const button = document.getElementById('hubCategoryMenuBtn');
        if (!menu || menu.hidden) return;
        menu.hidden = true;
        button?.setAttribute('aria-expanded', 'false');
        if (returnFocus) button?.focus({ preventScroll: true });
    }
    function revealPremium(moveFocus = true) {
        const section = document.querySelector('.resource-premium-section');
        if (!section) return;
        const reduceMotion = global.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (typeof section.scrollIntoView === 'function') section.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
        section.classList.remove('resource-premium-spotlight');
        void section.offsetWidth; // restart the highlight when the same tile is clicked twice
        section.classList.add('resource-premium-spotlight');
        clearTimeout(spotlightTimer);
        spotlightTimer = setTimeout(() => section.classList.remove('resource-premium-spotlight'), 2600);
        if (moveFocus) document.getElementById('resource-premium')?.focus({ preventScroll: true });
    }
    function setPremiumQuery(value) {
        premiumQuery = value;
        const premiumInput = document.getElementById('premium-resource-search');
        if (premiumInput) premiumInput.value = value;
        const hubInput = document.getElementById('hub-main-search');
        if (hubInput) hubInput.value = value;
    }
    function selectCategory(name, reveal = true) {
        selectedCategory = name === 'all' || collectionNames.includes(name) ? name : 'all';
        selectedDay = 'all';
        setPremiumQuery('');
        renderPremiumResults();
        if (reveal) revealPremium();
    }
    function showAllPremium() {
        groupPremiumResources(premiumRows).forEach(day => day.groups.forEach(group => expandedGroups.add(group.key)));
        selectCategory('all');
    }
    function searchFromHub(term) {
        selectedCategory = 'all';
        selectedDay = 'all';
        setPremiumQuery(String(term || '').trim());
        renderPremiumResults();
        revealPremium(false); // keep the cursor in the search box the student is typing in
    }
    function setupDiscoveryHub() {
        document.querySelectorAll('.category-tile[data-category]').forEach(tile => {
            tile.setAttribute('role', 'button');
            tile.tabIndex = 0;
            tile.addEventListener('click', () => selectCategory(tile.dataset.category));
            tile.addEventListener('keydown', event => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectCategory(tile.dataset.category); }
            });
        });
        document.querySelector('.resource-categories-hub-section .hub-view-link')?.addEventListener('click', event => { event.preventDefault(); selectCategory('all'); });
        const hubInput = document.getElementById('hub-main-search');
        hubInput?.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); searchFromHub(hubInput.value); } });
        document.getElementById('hubSearchSubmitBtn')?.addEventListener('click', () => searchFromHub(hubInput ? hubInput.value : ''));
        document.querySelectorAll('.hub-chip').forEach(chip => chip.addEventListener('click', () => searchFromHub(chip.dataset.query || chip.textContent)));
        const button = document.getElementById('hubCategoryMenuBtn');
        if (button) {
            const menu = element('div', 'hub-category-menu');
            menu.id = 'hub-category-menu';
            menu.setAttribute('role', 'menu');
            menu.setAttribute('aria-label', 'Resource categories');
            menu.hidden = true;
            button.setAttribute('aria-haspopup', 'menu');
            button.setAttribute('aria-expanded', 'false');
            button.setAttribute('aria-controls', menu.id);
            button.after(menu);
            button.addEventListener('click', () => { if (menu.hidden) openCategoryMenu(); else closeCategoryMenu(); });
            button.addEventListener('keydown', event => { if (event.key === 'ArrowDown') { event.preventDefault(); openCategoryMenu(); } });
            menu.addEventListener('keydown', event => {
                const items = [...menu.querySelectorAll('[role="menuitemradio"]')];
                const index = items.indexOf(document.activeElement);
                if (event.key === 'Escape') { event.preventDefault(); closeCategoryMenu(true); }
                else if (event.key === 'ArrowDown') { event.preventDefault(); items[(index + 1) % items.length]?.focus(); }
                else if (event.key === 'ArrowUp') { event.preventDefault(); items[(index - 1 + items.length) % items.length]?.focus(); }
                else if (event.key === 'Home') { event.preventDefault(); items[0]?.focus(); }
                else if (event.key === 'End') { event.preventDefault(); items[items.length - 1]?.focus(); }
                else if (event.key === 'Tab') closeCategoryMenu();
            });
            document.addEventListener('click', event => { if (!button.parentElement.contains(event.target)) closeCategoryMenu(); });
        }
        updateCategoryUI();
    }
    function renderResources() {
        const container = document.getElementById('resources-container');
        container.replaceChildren();
        const free = element('section', 'resource-section resource-free-section');
        free.setAttribute('aria-labelledby', 'resource-free');
        free.append(sectionHeader('free', config.freeTitle || 'Free Resources', config.resources.length, config.freeIntro || 'Make them yours. Preview a resource or download it to get started.'));
        const freeGrid = element('div', 'resources-list' + (config.tools ? ' resources-list-toolkit' : ''));
        organizeResources(config.resources, []).free.forEach(resource => freeGrid.append(renderCard(resource)));
        free.append(freeGrid);
        if (config.tools?.length) free.append(renderTools(config.tools));

        const premium = element('section', 'resource-section resource-premium-section');
        premium.setAttribute('aria-labelledby', 'resource-premium');
        const program = programs[config.premiumProgram];
        const header = sectionHeader('premium', 'Premium Resources', 0, 'Included with the ' + program.title + '. Enroll to view and download.');
        const enroll = element('a', 'resource-program-link', 'Explore Program →');
        enroll.href = program.url;
        const actions = header.querySelector('.resource-section-actions');
        if (actions) {
            actions.append(enroll);
        } else {
            header.append(enroll);
        }
        premium.append(header);
        const toolbar = element('div', 'resource-search-toolbar');
        const searchLabel = element('label', 'resource-search');
        searchLabel.htmlFor = 'premium-resource-search';
        searchLabel.append(icon('search'), element('span', 'resource-visually-hidden', 'Search premium resources'));
        const input = element('input');
        input.id = 'premium-resource-search';
        input.type = 'search';
        input.placeholder = 'Search templates, topics or resources';
        input.autocomplete = 'off';
        input.addEventListener('input', () => {
            premiumQuery = input.value;
            renderPremiumResults();
        });
        searchLabel.append(input);
        const summary = element('p', 'resource-search-results');
        summary.id = 'premium-search-results';
        summary.setAttribute('role', 'status');
        summary.setAttribute('aria-live', 'polite');
        toolbar.append(searchLabel, summary);
        premium.append(toolbar);
        header.querySelector('h2').tabIndex = -1;
        const categoryBar = element('div', 'premium-category-filter');
        categoryBar.id = 'premium-category-filter';
        categoryBar.hidden = true;
        const categoryText = element('p', 'premium-category-filter-text');
        categoryText.setAttribute('role', 'status');
        const showAll = element('button', 'premium-category-clear', 'Show all categories');
        showAll.type = 'button';
        showAll.addEventListener('click', () => selectCategory('all', false));
        categoryBar.append(categoryText, showAll);
        premium.append(categoryBar);
        const status = document.getElementById('resource-catalog-status');
        premium.append(status);
        const filters = element('div', 'premium-day-filters');
        filters.id = 'premium-day-filters'; filters.setAttribute('role','group'); filters.setAttribute('aria-label','Browse resources by program day'); filters.hidden=true;
        premium.append(filters);
        const grid = element('div', 'premium-resources-list');
        grid.id = 'premium-resources-list';
        const empty = element('p', 'resource-empty');
        empty.id = 'premium-resources-empty';
        empty.hidden = true;
        premium.append(grid, empty);
        container.append(free);
        if (config.compare?.length) container.append(renderCompare(config.compare));
        container.append(premium);
        renderPremiumResults();
    }
    async function loadCatalogue() {
        const status = document.getElementById('resource-catalog-status');
        status.textContent = '';
        try {
            const client = global.supabaseClient || global.getSupabaseClient?.();
            if (!client) throw new Error('Client unavailable');
            let response = await client.rpc('get_public_resource_catalog_v2', { p_program: config.premiumProgram });
            // Older databases keep their existing resource names usable, without invented day labels.
            if (response.error?.code === 'PGRST202') response = await client.rpc('get_public_resource_catalog', { p_program: config.premiumProgram });
            if (response.error) throw response.error;
            premiumRows = sanitizeCatalogue(response.data, config.premiumProgram);
            catalogueLoaded = true;
            catalogueError = false;
            renderPremiumResults();
        } catch (_) {
            catalogueError = true;
            renderPremiumResults();
            status.replaceChildren(document.createTextNode('We could not load the premium library. You can still use every free resource. '));
            const retry = element('button', '', 'Try again');
            retry.type = 'button'; retry.addEventListener('click', loadCatalogue); status.append(retry);
        }
    }
    function init() {
        stage = document.body.dataset.resourceStage;
        config = pages[stage];
        if (!config || !document.getElementById('resources-container')) return;
        renderResources();
        setupDiscoveryHub();
        const modal = document.getElementById('resource-enroll-dialog');
        modal.querySelector('.dialog-close').addEventListener('click', () => modal.close());
        modal.addEventListener('click', e => { if (e.target === modal) { const rect = modal.getBoundingClientRect(); if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) modal.close(); } });
        modal.addEventListener('close', () => returnFocus?.focus());
        loadCatalogue();
        checkUserAccess();
        // A fresh visit/focus picks up materials added in the existing LMS admin.
        let lastRefresh = Date.now();
        global.addEventListener('focus', () => { if (!modal.open && Date.now() - lastRefresh > 60000) { lastRefresh = Date.now(); loadCatalogue(); } });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
