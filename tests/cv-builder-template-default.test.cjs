// Adapted from canonical master tests/cv-builder-template-default.test.cjs for the mobile CV builder.
// Mobile keeps a hidden #template-select; Classic must be the first/default option and the preview iframe default,
// and a saved template (state.templateFile) must win over the Classic fallback.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const html = read('cv-builder/index.html');
const script = read('cv-builder/cv-script.js');

test('Classic is the first template option and the preview default', () => {
    const select = html.match(/<select id="template-select"[^>]*>\s*<option value="([^"]+)"/);
    assert.ok(select, 'template select should exist');
    assert.equal(select[1], 'classic.html');
    assert.match(html, /<iframe id="cv-frame" src="classic\.html"><\/iframe>/);
});

test('selected template falls back to Classic', () => {
    assert.match(script, /function getSelectedTemplateFile\(\) \{\s*return document\.getElementById\('template-select'\)\?\.value \|\| 'classic\.html';/);
});

test('a saved template preference wins over the Classic default', () => {
    assert.match(script, /const rawTemplate = state\.templateFile \|\| 'classic\.html';/);
});

// ---- free templates first ----

test('the picker lists the three free templates first under a Free heading, then the rest', () => {
    const start = script.indexOf('// Bold Modern, Inset Frame and Clean Rule are the free templates');
    const end = script.indexOf('function initLazyLoading', start);
    assert.notEqual(start, -1, 'template picker should exist');
    const grid = { innerHTML: '' };
    const sandbox = {
        TEMPLATES: ['classic.html', 'ledger-layout.html', 'bold-modern.html', 'professional.html', 'inset-frame.html', 'clean-rule.html']
            .map(file => ({ file, name: file.replace('.html', '') })),
        IS_ARTICLESHIP_MODE: false,
        window: {},
        document: { getElementById: id => (id === 'template-grid' ? grid : { value: 'classic.html' }) },
        isArticleshipTemplate: () => false,
        getTemplateRenderFile: file => file,
        initLazyLoading() {},
    };
    vm.runInNewContext(`${script.slice(start, end)}\nthis.renderTemplateCards = renderTemplateCards;`, sandbox);
    sandbox.renderTemplateCards();
    const order = [...grid.innerHTML.matchAll(/selectTemplate\('([^']+)'|class="template-group-title">([^<]+)</g)].map(m => m[1] || m[2]);
    assert.deepEqual(order, ['Free templates', 'bold-modern.html', 'inset-frame.html', 'clean-rule.html',
        'Premium templates', 'classic.html', 'ledger-layout.html', 'professional.html']);
});

test('the builder\'s free list equals the shared access script\'s', () => {
    const shared = fs.readFileSync(path.join(root, 'scripts', 'program-access.js'), 'utf8');
    const names = text => [...text.matchAll(/'([^']+\.html)'/g)].map(match => match[1]).sort();
    const sharedFree = names(shared.match(/const FREE_TEMPLATES = Object\.freeze\(\[([^\]]+)\]\)/)[1]);
    const builderFree = names(script.match(/const FREE_TEMPLATES = [^\[]*\[([^\]]+)\]/)[1]);
    assert.deepEqual(builderFree, sharedFree);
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
