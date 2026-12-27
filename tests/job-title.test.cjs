// The cards read job.Role, a column that never existed, so every vacancy said "Professional" (found 22 Nov, fixed 27 Dec 2026).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const load = () => import('data:text/javascript;base64,' + Buffer.from(read('scripts/job-title.js')).toString('base64'));

test('a vacancy shows its own title, tidied', async () => {
  const { plainJobTitle, jobTitleHtml } = await load();
  assert.equal(jobTitleHtml({ Job_Title: 'Chief Financial Officer (CFO)' }, 'Fresher Jobs'), 'Chief Financial Officer (CFO)');
  assert.equal(plainJobTitle({ Job_Title: 'Walk-in || Chartered Accountant' }), 'Walk-in – Chartered Accountant');
  assert.equal(plainJobTitle({ Job_Title: '  #Hiring  Tax\nAssociate - ' }), 'Hiring Tax Associate');
  const long = plainJobTitle({ Job_Title: 'Manager Accounts '.repeat(12) });
  assert.ok(long.length <= 91 && long.endsWith('…'));
});

test('no title falls back to the portal label', async () => {
  const { jobTitleHtml } = await load();
  assert.equal(jobTitleHtml({}, 'Industrial Training Job Portal'), 'Industrial Trainee');
  assert.equal(jobTitleHtml({ Job_Title: null }, 'Articleship Jobs'), 'Articleship');
  assert.equal(jobTitleHtml({ Job_Title: ' - ' }, 'Fresher Jobs'), 'Professional');
});

test('a title from an outside post can never add HTML to the page', async () => {
  const { jobTitleHtml } = await load();
  assert.equal(jobTitleHtml({ Job_Title: '<img src=x onerror=alert(1)> "A" & B' }, 'Fresher Jobs'),
    '&lt;img src=x onerror=alert(1)&gt; &quot;A&quot; &amp; B');
  // Fancy full-width brackets turn into real ones when tidied, so tidying must come before escaping.
  assert.ok(!jobTitleHtml({ Job_Title: '＜script＞x＜/script＞' }, 'Fresher Jobs').includes('<'));
});

for (const file of ['scripts/portal3.js', 'scripts/history.js', 'scripts/portal-email.js']) {
  test(`${file} asks for Job_Title and no longer reads the missing Role column`, () => {
    const source = read(file);
    assert.doesNotMatch(source, /job\.Role\b/);
    assert.match(source, /jobTitleHtml\(job, /);
    const lists = source.match(/'id, Company, [^']*'/g) || [];
    assert.ok(lists.length > 0 && lists.every(l => l.startsWith("'id, Company, Job_Title, ")), lists.join('\n'));
  });
}

test('searching by job title works', () => {
  assert.match(read('scripts/portal3.js'), /`Job_Title\.ilike\.%\$\{flexibleTerm\}%`/);
  assert.match(read('scripts/portal-email.js'), /Job_Title\.ilike\."%\$\{flexibleTerm\}%"/);
});

test('a firm is found without its "&", "and" or dots', async () => {
  const { sameWords } = await load();
  assert.ok(sameWords('UCC & ASSOCIATES LLP Direct Tax', 'ucc associates'));
  assert.ok(sameWords('UCC & ASSOCIATES LLP', 'ucc and associates'));
  assert.ok(sameWords('J. Singh & Associates', 'j singh & assoc'));
  assert.ok(!sameWords('Team Accounting', 'm&a'));
  assert.ok(!sameWords('Tata Motors', 'motors tata'));
  assert.ok(!sameWords('Tata Motors', '&'));
  assert.match(read('scripts/portal3.js'), /sameWords\(structuredText, kwClean\)/);
});
