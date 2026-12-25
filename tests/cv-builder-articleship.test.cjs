const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const catalog = require('../cv-builder/cv-articleship.js');

const builder = fs.readFileSync(path.join(__dirname, '../cv-builder/cv-script.js'), 'utf8');
const renderer = fs.readFileSync(path.join(__dirname, '../cv-builder/cv-common.js'), 'utf8');

function loadStarterHelpers(data) {
    const select = { options: [], appendChild(option) { this.options.push(option); } };
    const collection = {};
    const sandbox = {
        window: { MSCArticleship: catalog },
        document: {
            getElementById: id => id === 'template-select' ? select : collection,
            createElement: () => ({})
        },
        cvData: structuredClone(data),
        IS_ARTICLESHIP_MODE: true,
        getDefaultTableSettings: () => ({}),
        hasUserEnteredData: value => Boolean(value.personal?.name || value.summary || value.education?.length),
        isArticleshipTemplate: file => Boolean(catalog.getTemplate(file))
    };
    const start = builder.indexOf('function hasArticleshipDraftData');
    const end = builder.indexOf('function updateArticleshipEditor', start);
    vm.runInNewContext(builder.slice(start, end), sandbox);
    return { sandbox, select, collection };
}

test('all 18 J1 applicant situations reuse the existing MSC layouts', () => {
    const situations = catalog.templates.filter(template => template.kind === 'situation');
    assert.deepEqual(situations.map(template => template.name), [
        'Classic Academic', 'Statutory Audit Foundations', 'Direct Tax Practice',
        'GST Reconciliation', 'Academic Highlights', 'Campus Leadership',
        'Accounting Practice', 'Audit & Tax', 'College Projects', 'Community Contribution',
        'Direct Entry Graduate', 'Excel First', 'Financial Analysis', 'IFC Controls',
        'Internal Audit Process', 'Separate Group Results', 'Sport & Responsibility',
        'Writing & Communication'
    ]);
    for (const template of situations) {
        const starter = catalog.createStarter(template.file);
        assert.ok(fs.existsSync(path.join(__dirname, '../cv-builder', catalog.resolveRenderFile(template.file))));
        assert.equal(template.sourceFile, `day-1/cv-templates/${template.name}.docx`);
        assert.deepEqual(starter.experience, []);
        assert.equal(starter.summary, '');
        assert.equal(starter.personal.name, '[First name]');
        assert.equal(starter.personal.phone, '');
        assert.ok(starter.education.some(entry => /CA Intermediate/.test(entry.degree)));
        assert.ok(starter.education.filter(entry => /CA Intermediate/.test(entry.degree)).every(entry => /Attempt/.test(entry.remarks)));
        assert.ok(starter.customSections.some(section => section.title === 'ICITSS'));
        assert.ok(catalog.hasUnchangedStarterContent(starter));
        assert.doesNotMatch(JSON.stringify(starter.personal), /Article Trainee Experience/);
    }
    assert.equal(catalog.resolveRenderFile('classic.html'), 'classic.html');
});

test('the 62 MSC gallery layouts have distinct renderers and matching Day 1 files', () => {
    const layouts = catalog.templates.filter(template => template.kind === 'gallery');
    assert.equal(layouts.length, 62);
    assert.equal(new Set(layouts.map(template => template.renderFile)).size, 62);
    assert.equal(new Set(catalog.templates.map(template => template.file)).size, 80);
    assert.equal(layouts[0].name, 'Classic');
    assert.equal(layouts.at(-1).name, 'Plain ATS');
    layouts.forEach((layout, index) => {
        const stem = layout.name === 'Firm Info' ? 'firm-info' : layout.renderFile.replace(/\.html$/, '');
        assert.equal(layout.sourceFile, `day-1/cv-gallery/${String(index + 1).padStart(2, '0')}-${stem}.docx`);
        assert.equal(catalog.resolveRenderFile(layout.file), layout.renderFile);
        assert.ok(fs.existsSync(path.join(__dirname, '../cv-builder', layout.renderFile)));
        const starter = catalog.createStarter(layout.file);
        assert.match(starter.summary, /Seeking articleship/);
        assert.deepEqual(starter.experience, []);
        assert.ok(starter.education.some(entry => /CA Intermediate/.test(entry.degree) && /Attempt/.test(entry.remarks)));
        assert.ok(starter.skills && starter.leadership.length && starter.certifications.length);
        assert.equal(starter.articleshipGallery, true);
        assert.equal(starter.articleshipLayoutName, layout.name);
        assert.doesNotMatch(JSON.stringify(starter), /Article Trainee Experience|industrial training|audit clients/i);
        assert.ok(catalog.hasUnchangedStarterContent(starter));
    });
});

test('the firm-info layout asks for the target firm without inventing past employment', () => {
    const starter = catalog.createStarter('articleship-layout-modern-elegant');
    const firm = starter.customSections.find(section => section.title === 'Target firm');
    assert.ok(firm);
    assert.deepEqual(firm.items, ['[Firm] | [Team] | [Office] | Available from [date]']);
    assert.deepEqual(starter.experience, []);
    assert.ok(starter.sectionOrder.indexOf(firm.id) < starter.sectionOrder.indexOf('education'));
});

test('the two-column gallery keeps one native custom-section title', () => {
    const source = fs.readFileSync(path.join(__dirname, '../cv-builder/dual-columns.html'), 'utf8');
    const start = source.indexOf('function fixUniversalAndCustomSectionHeaders');
    const end = source.indexOf('function moveCertificationsUnderProjects', start);
    let removed = 0;
    let hasNativeTitle = true;
    const list = { classList: { remove() {}, contains: () => true } };
    const wrapper = {
        querySelector(selector) {
            if (selector === '[data-list]') return list;
            if (selector === ':scope > .section-head') return {};
            if (selector === ':scope > .section-head > .section-title') return hasNativeTitle ? {} : null;
            return null;
        },
        querySelectorAll: () => [{ remove() { removed += 1; } }]
    };
    const sandbox = {
        document: { querySelector: selector => selector.includes('data-custom-section-root') ? wrapper : null }
    };
    vm.runInNewContext(source.slice(start, end), sandbox);
    const data = { articleshipGallery: true, customSections: [{ id: 'icitss', title: 'ICITSS' }] };
    sandbox.fixUniversalAndCustomSectionHeaders(data);
    assert.equal(removed, 1);
    removed = 0;
    sandbox.fixUniversalAndCustomSectionHeaders({ ...data, articleshipGallery: false });
    assert.equal(removed, 0, 'the existing general CV rendering is unchanged');
    hasNativeTitle = false;
    sandbox.fixUniversalAndCustomSectionHeaders(data);
    assert.equal(removed, 0, 'a generic title stays until its native replacement exists');
});

test('layouts without result columns still show the supplied Inter marks and attempt', () => {
    const appended = [];
    const fields = { marks: [], remarks: [] };
    const education = {
        querySelectorAll(selector) {
            if (selector === 'th' || selector === 'table') return [];
            return fields[selector.match(/data-field="(\w+)"/)[1]];
        },
        appendChild(element) { appended.push(element); }
    };
    const sandbox = {
        stripTags: value => value.replace(/<[^>]*>/g, ''),
        document: {
            querySelectorAll: () => [],
            querySelector: () => education,
            createElement: () => ({
                style: {}, children: [], setAttribute() {},
                appendChild(element) { this.children.push(element); }
            })
        }
    };
    const start = renderer.indexOf('function renderArticleshipAcademicResults');
    const end = renderer.indexOf('function renderArticleshipBranding', start);
    vm.runInNewContext(renderer.slice(start, end), sandbox);
    const data = {
        articleshipGallery: true,
        education: [{ degree: 'CA Intermediate — both groups', marks: '412 / 600', remarks: '2' }]
    };
    for (const degree of ['CA Intermediate — both groups', 'CA Inter — both groups']) {
        appended.length = 0;
        data.education[0].degree = degree;
        sandbox.renderArticleshipAcademicResults(data);
        assert.equal(appended[0].children[0].textContent, `${degree} | Marks: 412 / 600 | Remarks: 2`);
    }

    appended.length = 0;
    fields.marks.push({ textContent: '412 / 600', getClientRects: () => [{}] });
    fields.remarks.push({ textContent: '2', getClientRects: () => [{}] });
    sandbox.renderArticleshipAcademicResults(data);
    assert.equal(appended.length, 0, 'a complete native table does not get duplicate result lines');
});

test('renamed J1 formats retain saved template selections', () => {
    assert.equal(catalog.getTemplate('articleship-minimal-split').name, 'Academic Highlights');
    assert.equal(catalog.getTemplate('articleship-leadership-split').name, 'Campus Leadership');
    const starter = catalog.createStarter('articleship-leadership-split');
    starter.summary = 'My saved objective from an earlier draft.';
    starter.personal.name = 'Your edited name';
    const { sandbox, select } = loadStarterHelpers(starter);
    const before = JSON.stringify(sandbox.cvData);
    sandbox.initializeArticleshipTemplates();
    assert.ok(select.options.some(option => option.value === starter.templateFile));
    assert.equal(JSON.stringify(sandbox.cvData), before);
});

test('the Articleship link starts a fresh applicant CV and leaves existing drafts intact', () => {
    const fresh = loadStarterHelpers({ personal: {}, education: [] });
    fresh.sandbox.initializeArticleshipTemplates();
    assert.equal(fresh.select.options.length, catalog.templates.length);
    assert.equal(fresh.sandbox.cvData.templateFile, catalog.templates[0].file);
    assert.deepEqual(Array.from(fresh.sandbox.cvData.experience), []);

    const draft = { personal: { name: 'Your name' }, summary: 'My own objective.', templateFile: 'classic.html' };
    const existing = loadStarterHelpers(draft);
    existing.sandbox.initializeArticleshipTemplates();
    assert.equal(JSON.stringify(existing.sandbox.cvData), JSON.stringify(draft));
});

test('changing an untouched starter keeps personal edits and loads the chosen domain', () => {
    const starter = catalog.createStarter(catalog.templates[0].file);
    starter.personal.name = 'Your edited name';
    // Quill normalizes the empty objective as soon as the editor loads.
    starter.summary = `<p>${starter.summary}</p>`;
    const { sandbox } = loadStarterHelpers(starter);
    const target = catalog.templates.find(template => template.name === 'Direct Tax Practice');
    assert.equal(sandbox.applyArticleshipStarter(target.file), true);
    assert.equal(sandbox.cvData.personal.name, 'Your edited name');
    assert.equal(sandbox.cvData.projects[0].title, '[Income-tax computation case]');
});

test('Articleship seeding preserves drafts with only a location, highlight or other personal field', () => {
    for (const personal of [
        { location: 'Your city' },
        { highlight1: 'Your academic result' },
        { highlight2: 'Your project' },
        { highlight3: 'Your activity' },
        { socialLinks: [{ label: 'Your portfolio', url: '' }] },
        { preferredLocation: 'Your preferred city' }
    ]) {
        const draft = { personal, templateFile: 'classic.html' };
        const { sandbox } = loadStarterHelpers(draft);
        const before = JSON.stringify(sandbox.cvData);
        sandbox.initializeArticleshipTemplates();
        assert.equal(JSON.stringify(sandbox.cvData), before);
        assert.equal(sandbox.applyArticleshipStarter(catalog.templates[0].file), false);
        assert.equal(JSON.stringify(sandbox.cvData), before);
    }
});

test('a Work Simulation line added before there was any CV is not a draft; the student\'s own certificates are', () => {
    // The Work Simulation page writes { certifications: [{ name: <line>, issuer: '' }] } into cv_maker_data (its
    // INTEGRATION.md §5); the articleship stage then opens its blank starter and keeps the line (stage.js blankCv).
    const logic = require('../scripts/articleship-cv-builder.js');
    const sandbox = {
        window: { MSCArticleship: catalog, MSCArticleshipCvBuilder: logic },
        hasUserEnteredData: value => Boolean(value.personal?.name || value.summary || value.certifications?.length)
    };
    const start = builder.indexOf('function hasArticleshipDraftData');
    vm.runInNewContext(builder.slice(start, builder.indexOf('function initializeArticleshipTemplates', start)), sandbox);
    const line = 'GST Work Simulation, MSC Articleship Program | Nov 2026: Prepared GSTR-1 for 18 invoices';
    assert.equal(sandbox.hasArticleshipDraftData({ certifications: [{ name: line, issuer: '' }] }), false);
    assert.equal(sandbox.hasArticleshipDraftData({ certifications: [{ name: line, issuer: '' }, { name: 'Tally Prime course | Jan 2026', issuer: '' }] }), true,
        'an outside certificate the student typed is a draft');
    assert.equal(sandbox.hasArticleshipDraftData({ personal: { name: 'Kirti Joshi' }, certifications: [{ name: line, issuer: '' }] }), true);
});

test('closing and reopening the mobile template sheet restores both moved controls', () => {
    class Node {
        constructor(name) { this.name = name; this.children = []; this.parentElement = null; }
        append(node) {
            node.remove();
            this.children.push(node);
            node.parentElement = this;
        }
        remove() {
            if (!this.parentElement) return;
            const siblings = this.parentElement.children;
            siblings.splice(siblings.indexOf(this), 1);
            this.parentElement = null;
        }
        before(node) {
            node.remove();
            const parent = this.parentElement;
            parent.children.splice(parent.children.indexOf(this), 0, node);
            node.parentElement = parent;
        }
        replaceWith(node) { this.before(node); this.remove(); }
        replaceChildren() { for (const child of [...this.children]) child.remove(); }
    }
    const home = new Node('sidebar');
    const controls = new Node('collection');
    const color = new Node('color');
    const grid = new Node('grid');
    for (const node of [controls, color, grid]) home.append(node);
    const content = new Node('sheet content');
    const sandbox = {
        content,
        sheet: { dataset: {} },
        document: { createComment: () => new Node('placeholder'), getElementById: () => null }
    };
    const preview = fs.readFileSync(path.join(__dirname, '../cv-builder/cv-preview.js'), 'utf8');
    const start = preview.indexOf('let lastPanPoint = null;');
    const end = preview.indexOf('function showUnavailable', start);
    assert.ok(start >= 0 && end > start);
    vm.runInNewContext(preview.slice(start, end), sandbox);
    for (let cycle = 0; cycle < 2; cycle++) {
        assert.equal(sandbox.moveIntoSheet(controls), true);
        assert.equal(sandbox.moveIntoSheet(grid), true);
        assert.deepEqual(content.children.map(node => node.name), ['collection', 'grid']);
        sandbox.restoreContent();
        assert.deepEqual(home.children.map(node => node.name), ['collection', 'color', 'grid']);
        assert.deepEqual(content.children, []);
    }
});

test('Articleship thumbnails show a personal-only draft without replacing it with sample content', () => {
    const draft = {
        personal: { preferredLocation: 'Your preferred city' },
        education: [],
        templateFile: 'classic.html'
    };
    const { sandbox } = loadStarterHelpers(draft);
    Object.assign(sandbox, {
        normalizeSectionOrder() {},
        getSelectedTemplateFile: () => sandbox.cvData.templateFile,
        BASE_SECTION_ORDER: ['education'],
        normalizeHexColor: value => value,
        applyFormattedContact() {},
        DEMO_PREVIEW_DATA: { personal: { name: 'Sample CV' } }
    });
    const start = builder.indexOf('function buildPreviewPayload');
    const end = builder.indexOf('function injectPreviewData', start);
    vm.runInNewContext(builder.slice(start, end), sandbox);
    const before = JSON.stringify(sandbox.cvData);
    const payload = sandbox.buildPreviewPayload({ useDemoFallback: true, templateFile: catalog.templates[0].file });
    assert.equal(payload.personal.preferredLocation, draft.personal.preferredLocation);
    assert.equal(payload.personal.name, undefined);
    assert.equal(JSON.stringify(sandbox.cvData), before);
});

test('changing the layout preserves a CV after the student edits its content', () => {
    const starter = catalog.createStarter(catalog.templates[0].file);
    starter.education[0].marks = 'Your result';
    const { sandbox } = loadStarterHelpers(starter);
    const before = JSON.stringify(sandbox.cvData);
    assert.equal(sandbox.applyArticleshipStarter(catalog.templates[1].file), false);
    assert.equal(JSON.stringify(sandbox.cvData), before);
    assert.equal(catalog.getTemplate(catalog.templates[0].file).starter.education[0].marks, '[Marks / maximum]');
});

test('Articleship progress ignores placeholders and accepts evidence without prior employment', () => {
    const starter = catalog.createStarter(catalog.templates[0].file);
    assert.equal(catalog.getProgress(starter), 0);
    for (const template of catalog.templates) {
        assert.ok(catalog.getProgress(catalog.createStarter(template.file)) < 20);
    }
    const completed = {
        personal: { name: 'Your name', email: 'yourname@example.com' },
        summary: 'Seeking statutory audit articleship.',
        skills: 'Excel: lookups and PivotTables.',
        education: [{ degree: 'CA Intermediate', institute: 'ICAI', year: 'Your session', marks: 'Your result' }],
        certifications: [{ name: 'Your completed course', issuer: 'Your provider' }],
        experience: []
    };
    assert.equal(catalog.getProgress(completed), 100);
});

test('AI Enhance retains the Worker contract with applicant context', async () => {
    const template = catalog.templates.find(template => template.name === 'GST Reconciliation');
    let request;
    const sandbox = {
        window: { MSCArticleship: catalog, MscAiConsent: { request: async () => true } },
        document: { getElementById: () => ({ value: template.file }) },
        WORKER_URL: 'https://example.invalid',
        getTemplateRenderFile: file => catalog.resolveRenderFile(file),
        isArticleshipTemplate: file => Boolean(catalog.getTemplate(file)),
        getPlainTextFromHTML: value => String(value || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        cvData: {
            personal: { name: 'Riya Shah', tagline: 'CA Intermediate', email: 'riya@example.com', phone: '+91 90000 00000', linkedin: 'linkedin.com/in/riya' },
            summary: '<p>My own objective.</p>',
            education: [{ degree: 'CA Intermediate', institute: 'ICAI', year: '2025', marks: '' }],
            experience: [{ role: '[Role]', company: '[Organisation]', dates: '[Dates]', intro: '', bullets: ['Explained [topic] to [audience].', ''] }],
            projects: [], certifications: [], achievements: [], leadership: [], interests: [], skills: 'GST, Excel'
        },
        setTimeout, clearTimeout, AbortController,
        fetch: async (url, options) => {
            request = { url, ...JSON.parse(options.body) };
            return { ok: true, json: async () => ({ ok: true, refined_text: 'Supplied facts, shortened.' }) };
        }
    };
    // The Worker helpers (template id, Articleship prompt, CV context, timed fetch) live just above refineSection.
    const start = builder.indexOf('// ── AI (cv-maker Worker)');
    const end = builder.indexOf('const AI_PROMPT_SUGGESTIONS', start);
    assert.notEqual(start, -1);
    vm.runInNewContext(builder.slice(start, end), sandbox);
    assert.equal(await sandbox.refineSection('summary', 'My own objective.', 'Keep it short.'), 'Supplied facts, shortened.');
    assert.equal(request.url, 'https://example.invalid/refine-section');
    assert.equal(request.field_type, 'summary');
    assert.equal(request.template_id, 'template_classic');
    assert.equal(request.text, 'My own objective.');
    assert.match(request.custom_prompt, /seeking their first articleship/);
    assert.match(request.custom_prompt, /Do not invent/);
    assert.match(request.custom_prompt, /square-bracket placeholders unchanged/);
    assert.match(request.custom_prompt, /Keep it short\./);
    // The rest of the CV goes along as context (so the AI can use the student's facts), never their contact details.
    assert.equal(request.context.personal.name, 'Riya Shah');
    assert.equal(request.context.summary, 'My own objective.');
    assert.deepEqual(request.context.experience[0].bullets, ['Explained [topic] to [audience].']);
    for (const secret of ['riya@example.com', '90000', 'linkedin.com']) assert.ok(!JSON.stringify(request).includes(secret), secret);
});
test('separate group results preserve each group session, marks and attempt field', () => {
    const starter = catalog.createStarter('articleship-separate-group-results');
    const groups = starter.education.filter(entry => /CA Intermediate/.test(entry.degree));
    assert.deepEqual(groups.map(entry => entry.degree), ['CA Intermediate — Group I', 'CA Intermediate — Group II']);
    for (const group of groups) {
        assert.equal(group.year, '[Session / year]');
        assert.equal(group.marks, '[Marks / maximum]');
        assert.equal(group.remarks, '[Attempt number]');
    }
});


test('the programme header and footer show in the preview and are left out when the export asks for no branding', () => {
    const { JSDOM } = require('jsdom');
    const start = renderer.indexOf('function renderArticleshipBranding');
    const end = renderer.indexOf('function syncDocumentTitle', start);
    assert.notEqual(start, -1);
    assert.notEqual(end, -1);
    const dom = new JSDOM('<!doctype html><body><div id="cv-page"><h1>Riya Shah</h1></div></body>', { runScripts: 'outside-only' });
    dom.window.eval(`function getPageContainer() { return document.getElementById('cv-page') || document.querySelector('.cv-page'); }\n${renderer.slice(start, end)}`);
    const brand = () => dom.window.document.querySelectorAll('[data-msc-program-brand]').length;

    dom.window.renderArticleshipBranding({ articleshipApplicant: true, articleshipLayoutName: 'Design 1' });
    assert.equal(brand(), 2, 'the preview keeps both lines');

    dom.window.renderArticleshipBranding({ articleshipApplicant: true, articleshipLayoutName: 'Design 1', omitProgramBrand: true });
    assert.equal(brand(), 0, 'the export carries neither line');
    assert.ok(dom.window.document.body.classList.contains('msc-articleship-print'), 'the A4 print rules still apply');

    dom.window.renderArticleshipBranding({ omitProgramBrand: true });
    assert.equal(brand(), 0, 'a normal CV is untouched');
});
