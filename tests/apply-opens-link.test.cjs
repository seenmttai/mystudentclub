const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

// Apply Now pressed while the link was still loading: the student was recorded as applied, then
// "unlocked is not defined" showed and the hirer's link never opened (live 7-9 Dec 2026). The handler
// must open the link it just loaded, `details.applicationId`.
const source = fs.readFileSync(path.resolve(__dirname, '..', 'scripts', 'portal3.js'), 'utf8');

function handlerSource() {
  const start = source.indexOf('const handleUnlockAndApply = async');
  assert.ok(start >= 0, 'portal3.js should define handleUnlockAndApply');
  const end = source.indexOf('friendlyApplicationLoadError(error)', start);
  assert.ok(end > start, 'handleUnlockAndApply should show a friendly error');
  return source.slice(start, end);
}

test('Apply Now opens the link it just loaded, not an undefined variable', () => {
  const body = handlerSource();
  assert.match(body, /const details = await loadApplicationDetails\(job\)/);
  assert.match(body, /openApplyLinks\(details\.applicationId,/);
  assert.doesNotMatch(body, /\bunlocked\b/, 'nothing named `unlocked` exists in this handler');
});
