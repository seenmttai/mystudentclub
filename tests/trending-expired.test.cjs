// "Trending Today" sorted by all-time applications, so students saw jobs from April (found and fixed 27 Dec 2026).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('Trending only asks for vacancies from the last 15 days', () => {
  const source = read('scripts/portal3.js');
  const query = source.slice(source.indexOf('const trendingQuery ='), source.indexOf('.limit(8)'));
  assert.match(query, /\.gte\("Created_At", new Date\(Date\.now\(\) - JOB_EXPIRATION_DAYS \* 24 \* 60 \* 60 \* 1000\)/);
  assert.match(query, /excludeHidden/);
});

test('a vacancy older than 15 days is marked Expired', async () => {
  const { isJobExpired, getPostedLabel } = await import('data:text/javascript;base64,' + Buffer.from(read('scripts/date-utils.js')).toString('base64'));
  const ago = d => new Date(Date.now() - d * 864e5).toISOString();
  assert.equal(isJobExpired(ago(14)), false);
  assert.equal(isJobExpired(ago(16)), true);
  assert.equal(isJobExpired(null), false);
  assert.equal(getPostedLabel({ Created_At: ago(16) }), 'Expired');
  assert.equal(getPostedLabel({ Created_At: ago(1) }), 'Posted yesterday');
  assert.match(read('scripts/portal3.js'), /jc-chip-expired">Expired/);
});
