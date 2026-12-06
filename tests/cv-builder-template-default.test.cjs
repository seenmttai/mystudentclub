const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'cv-builder', 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'cv-builder', 'cv-script.js'), 'utf8');

function loadPreferredTemplateFile() {
    const start = script.indexOf('function getPreferredTemplateFile');
    const end = script.indexOf('\n        function getSelectedTemplateFile', start);
    assert.notEqual(start, -1, 'template preference helper should exist');
    assert.notEqual(end, -1, 'template preference helper boundary should exist');

    const sandbox = { DEFAULT_TEMPLATE_FILE: 'classic.html' };
    vm.runInNewContext(`${script.slice(start, end)}\nthis.getPreferredTemplateFile = getPreferredTemplateFile;`, sandbox);
    return sandbox.getPreferredTemplateFile;
}

test('Classic is the explicit markup default', () => {
    assert.match(html, /<option value="classic\.html" selected>Classic<\/option>/);
    assert.match(html, /<iframe id="cv-frame" src="classic\.html"><\/iframe>/);
});

test('a saved template preference wins over the Classic default', () => {
    const getPreferredTemplateFile = loadPreferredTemplateFile();
    const available = ['classic.html', 'ledger-layout.html'];

    assert.equal(getPreferredTemplateFile(undefined, available), 'classic.html');
    assert.equal(getPreferredTemplateFile('ledger-layout.html', available), 'ledger-layout.html');
    assert.equal(getPreferredTemplateFile('missing.html', available), 'classic.html');
});

// ---- free templates first, and who counts as enrolled ----

function loadPicker({ access = { hasAccess: false }, current = 'classic.html' } = {}) {
    const start = script.indexOf('function renderTemplateCards()');
    const end = script.indexOf('function initLazyLoading', start);
    assert.notEqual(start, -1, 'template picker should exist');
    const grid = { innerHTML: '' };
    const templates = ['classic.html', 'ledger-layout.html', 'bold-modern.html', 'professional.html', 'inset-frame.html', 'clean-rule.html']
        .map(file => ({ file, name: file.replace('.html', ''), accent: '#000', style: 'x' }));
    const isFree = file => ['bold-modern.html', 'inset-frame.html', 'clean-rule.html'].includes(file);
    const sandbox = {
        TEMPLATES: templates,
        FREE_TEMPLATES: ['bold-modern.html', 'inset-frame.html', 'clean-rule.html'],
        IS_ARTICLESHIP_MODE: false,
        window: {},
        document: { getElementById: id => (id === 'template-grid' ? grid : { value: current }) },
        isArticleshipTemplate: () => false,
        getTemplateRenderFile: file => file,
        initLazyLoading() {},
        isFreeTemplate: isFree,
        isTemplateLocked: file => !isFree(file) && !access.hasAccess,
    };
    vm.runInNewContext(`${script.slice(start, end)}\nthis.renderTemplateCards = renderTemplateCards;`, sandbox);
    sandbox.renderTemplateCards();
    return grid.innerHTML;
}

test('the three free templates come first under a Free heading, then the premium ones', () => {
    const html = loadPicker();
    const order = [...html.matchAll(/selectTemplate\('([^']+)'|class="template-group-title">([^<]+)</g)].map(m => m[1] || m[2]);
    assert.deepEqual(order, ['Free templates', 'bold-modern.html', 'inset-frame.html', 'clean-rule.html',
        'Premium templates', 'classic.html', 'ledger-layout.html', 'professional.html']);
});

test('only premium cards are locked for a student without an eligible program, and none for an enrolled one', () => {
    const locked = html => [...html.matchAll(/class="template-card [^"]*?(locked)?" onclick="selectTemplate\('([^']+)'/g)]
        .filter(m => /locked/.test(m[0].split('onclick')[0])).map(m => m[2]);
    assert.deepEqual(locked(loadPicker()), ['classic.html', 'ledger-layout.html', 'professional.html']);
    assert.deepEqual(locked(loadPicker({ access: { hasAccess: true } })), []);
});

test('the builder unlocks premium only for the programs the export Worker accepts', async () => {
    const access = fs.readFileSync(path.join(root, 'scripts', 'program-access.js'), 'utf8');
    const start = script.indexOf('async function refreshTemplateAccess()');
    const end = script.indexOf('// If the active template is premium', start);
    assert.notEqual(start, -1);
    const run = async courses => {
        const window = {};
        vm.runInNewContext(access, { window });
        const sandbox = {
            window: Object.assign(window, {
                mscSupabase: {
                    auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
                    from: () => ({ select: () => ({ eq: async () => ({ data: courses.map(course => ({ course })), error: null }) }) }),
                },
            }),
            templateAccess: {}, landingLoginPromptShown: true, IS_ARTICLESHIP_MODE: false,
            enforceTemplateAccess() {}, document: { getElementById: () => null },
            console: { error() {} }, openTemplateLoginModal() {},
        };
        vm.runInNewContext(`${script.slice(start, end)}\nthis.refreshTemplateAccess = refreshTemplateAccess;`, sandbox);
        await sandbox.refreshTemplateAccess();
        return sandbox.templateAccess.hasAccess;
    };
    assert.equal(await run(['some-unrelated-course']), false, 'an unrelated enrollment does not unlock premium');
    assert.equal(await run([]), false);
    assert.equal(await run(['msc-ca-freshers-program']), true);
    assert.equal(await run(['msc-ca-freshers-program-legacy']), true, 'the legacy Fresher batch has the same access');
    assert.equal(await run(['industrial-training']), true, 'a legacy purchase slug still counts');
});

test('the free templates show the headline on its own line under the name', () => {
    for (const file of ['bold-modern.html', 'inset-frame.html', 'clean-rule.html']) {
        const page = fs.readFileSync(path.join(root, 'cv-builder', file), 'utf8');
        const name = page.indexOf('data-field="name"');
        const tagline = page.indexOf('data-field="tagline"');
        const contact = page.search(/id="contact-block"|class="contact-line"/);
        assert.ok(tagline > name, `${file} should render the headline`);
        assert.ok(tagline < contact, `${file} should put the headline above the contact row`);
    }
    const bold = fs.readFileSync(path.join(root, 'cv-builder', 'bold-modern.html'), 'utf8');
    assert.doesNotMatch(bold, /tagline-separator/, 'Bold Modern no longer tacks the headline on after a bullet');
});

test('Classic centres the name on the photo instead of sitting at the bottom of the header', () => {
    const classic = fs.readFileSync(path.join(root, 'cv-builder', 'classic.html'), 'utf8');
    assert.match(classic, /\.cv-has-photo \.header\s*\{[^}]*align-items:\s*center/);
});

test('Bold Modern hides the whole Education section when there are no entries', () => {
    const common = fs.readFileSync(path.join(root, 'cv-builder', 'cv-common.js'), 'utf8');
    assert.match(common, /groupedEduContainer\.innerHTML = '';\s*(\/\/[^\n]*\n\s*)?toggleSectionElement\(groupedEduContainer, false\)/);
    assert.match(common, /groupedEduContainer\.innerHTML = html;\s*toggleSectionElement\(groupedEduContainer, true\)/);
});

test('Inset Frame LinkedIn and phone are links, like the email', () => {
    const inset = fs.readFileSync(path.join(root, 'cv-builder', 'inset-frame.html'), 'utf8');
    assert.match(inset, /id="ci-linkedin-link" href="#" target="_blank" rel="noopener noreferrer"/);
    assert.match(inset, /id="ci-phone-link" href="#"/);
    assert.match(inset, /phoneLink\.href = dial \? 'tel:' \+ dial : '#'/);
    assert.match(inset, /linkedinLink\.href = linkedin \?/);
});
