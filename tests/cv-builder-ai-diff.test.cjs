const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

// The before/after review card: rows are paired, so "1." sits opposite "1." and a rewritten line shows which words changed.
const builder = fs.readFileSync(path.join(__dirname, '../cv-builder/cv-script.js'), 'utf8');
const start = builder.indexOf('function toPreviewText');
const end = builder.indexOf('function diffSideBySide', start);
assert.ok(start > 0 && end > start, 'diff helpers not found in cv-script.js');
const sandbox = {};
vm.runInNewContext(builder.slice(start, end) + '\nthis.api = { buildLineDiff, markChangedWords, renderDiffPanel, splitPreviewLines };', sandbox);
const { buildLineDiff, markChangedWords, renderDiffPanel } = sandbox.api;

test('a rewritten line shows only the changed words as marked, and the unchanged words stay plain', () => {
    const m = markChangedWords('Evaluated the effectiveness of internal control systems', 'Evaluated internal control systems across financial processes');
    assert.ok(m);
    assert.match(m.before, /^Evaluated <mark>the effectiveness of<\/mark> internal control systems$/);
    assert.match(m.after, /^Evaluated internal control systems <mark>across financial processes<\/mark>$/);
});

test('two lines that share almost nothing are not word-marked (the whole line is the change)', () => {
    assert.equal(markChangedWords('Led statutory audits', 'Coordinated with clients and cross functional teams to gather data'), null);
});

test('words are escaped, never injected as HTML', () => {
    const m = markChangedWords('Audited <b>books</b> of Mehta & Co for FY25', 'Audited the books of Mehta & Co for FY25');
    assert.ok(!/<b>/.test(m.before + m.after));
    assert.match(m.before, /&lt;b&gt;books&lt;\/b&gt;/);
});

test('both sides always have the same number of rows, in the same order', () => {
    const before = 'Summary:\nOld summary line\n\nExperience:\n1. Did vouching\n2. Prepared reports\n\nSkills:\nExcel';
    const after = 'Summary:\nA new, stronger summary line\n\nExperience:\n1. Vouched expenses\n2. Prepared reports\n3. Drafted point\n\nSkills:\nExcel';
    const d = buildLineDiff(before, after);
    assert.equal(d.before.length, d.after.length);
    d.before.forEach((row, i) => {
        if (row.type === 'unchanged') assert.equal(d.after[i].line, row.line, 'a kept line sits opposite itself');
    });
    const kept = d.before.filter(r => r.type === 'unchanged').map(r => r.line);
    assert.ok(kept.includes('2. Prepared reports') && kept.includes('Excel') && kept.includes('Skills:'));
    const i = d.before.findIndex(r => r.line === '1. Did vouching');
    assert.equal(d.after[i].line, '1. Vouched expenses', 'a rewrite sits opposite the line it replaces');
    const drafted = d.after.findIndex(r => r.line === '3. Drafted point');
    assert.equal(d.before[drafted].type, 'spacer', 'a new point has a blank spacer opposite it');
});

test('a CV with no before text still renders (every row is new)', () => {
    const d = buildLineDiff('', 'Summary:\nHello there\nSkills:\nExcel');
    assert.equal(d.before.length, d.after.length);
    assert.ok(d.before.every(r => r.type === 'spacer'));
    assert.equal(JSON.stringify(d.after.map(r => r.type)), JSON.stringify(['added', 'added', 'added', 'added']));
});

test('the panel draws spacers as hidden blank rows and changed words inside the line', () => {
    const el = { innerHTML: '' };
    renderDiffPanel(el, [{ type: 'spacer' }, { type: 'added', line: 'x', html: 'Led <mark>big</mark> audits' }, { type: 'unchanged', line: 'a & b' }], '(empty)');
    assert.match(el.innerHTML, /diff-spacer" aria-hidden="true"/);
    assert.match(el.innerHTML, /diff-added">Led <mark>big<\/mark> audits</);
    assert.match(el.innerHTML, /diff-unchanged">a &amp; b</);
});

test('the review card keeps rows level and links the two scroll panes', () => {
    assert.match(builder, /requestAnimationFrame\(\(\) => alignDiffRows\(beforeEl, afterEl\)\)/);
    assert.match(builder, /linkDiffScroll\(beforeEl, afterEl\)/);
});
