const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const data = require('../domain-interest-test/domain-interest-data.js');
const engine = require('../domain-interest-test/domain-interest-engine.js');

const ALLOWED_COURSE_HOSTS = new Set([
    'www.theforage.com',
    'corporatefinanceinstitute.com',
    'learn.microsoft.com',
    'learning.sap.com',
    'sqlbolt.com',
    'www.kaggle.com',
    'zerodha.com',
    'pages.stern.nyu.edu',
    'www.youtube.com',
    'www.iasplus.com',
    'boslive.icai.org',
    'idtc.icai.org',
    'www.incometaxindia.gov.in',
    'itatonline.org',
    'tutorial.gst.gov.in',
    'cbic-gst.gov.in',
    'www.investindia.gov.in',
    'www.coursera.org',
    'www.ibbi.gov.in',
    'www.crisilratings.com',
    'www.rbi.org.in'
]);

test('data schema: 10 domains, 5 clusters, 4 stages, 12 fixed questions and complete free upskilling content', () => {
    assert.equal(data.DOMAINS.length, 10);
    assert.equal(data.CLUSTERS.length, 5);
    assert.equal(data.STAGES.length, 4);
    assert.equal(data.QUESTIONS.length, 12);
    assert.ok(data.UNIVERSAL_FREE_COURSES.length >= 4);

    const domainIds = new Set(data.DOMAINS.map(d => d.id));
    assert.equal(domainIds.size, 10, 'domain IDs are unique');

    for (const dom of data.DOMAINS) {
        assert.ok(dom.name && dom.shortName && dom.tagline, `${dom.id} has core text`);
        assert.ok(domainIds.has(dom.backupId) && dom.backupId !== dom.id, `${dom.id} has valid distinct backupId`);
        assert.equal(dom.mondayWork.length, 2, `${dom.id} has 2 Monday work bullets`);
        assert.equal(dom.upskillingAreas.length, 4, `${dom.id} has 4 free upskilling areas`);
        assert.ok(dom.courses.length >= 6, `${dom.id} has at least 6 free courses/resources`);
        assert.equal(dom.sprint.length, 4, `${dom.id} has 4-week checklist`);
        for (const st of data.STAGES) {
            assert.ok(dom.stageNext[st.id], `${dom.id} has stageNext for ${st.id}`);
        }
        const seenUrls = new Set();
        for (const course of dom.courses) {
            const parsed = new URL(course.url);
            assert.equal(parsed.protocol, 'https:', `${course.title} uses HTTPS`);
            assert.ok(ALLOWED_COURSE_HOSTS.has(parsed.hostname), `verified free host for ${course.url}`);
            assert.ok(!seenUrls.has(course.url), `no duplicate course URL in ${dom.id}: ${course.url}`);
            seenUrls.add(course.url);
            assert.ok(course.title && course.provider && course.format && course.whatYouLearn);
        }
    }

    for (const course of data.UNIVERSAL_FREE_COURSES) {
        const parsed = new URL(course.url);
        assert.equal(parsed.protocol, 'https:');
        assert.ok(ALLOWED_COURSE_HOSTS.has(parsed.hostname), `verified universal host: ${course.url}`);
    }

    for (const q of data.QUESTIONS) {
        assert.ok(q.options.length >= 4 && q.options.length <= 6, `${q.id} option count`);
        const keys = new Set(q.options.map(o => o.key));
        assert.equal(keys.size, q.options.length, `${q.id} option keys unique`);
        for (const opt of q.options) {
            assert.ok(opt.text && opt.signal, `${q.id}:${opt.key} has text & signal`);
            for (const domId of Object.keys(opt.weights)) {
                assert.ok(domainIds.has(domId), `${q.id}:${opt.key} references valid domain ${domId}`);
            }
        }
    }
});

test('scoring fairness: balanced maxScores and every single one of the 10 domains can cleanly win #1', () => {
    const { maxScores } = engine.computeMaxScores(data);
    const values = Object.values(maxScores);
    const spread = Math.max(...values) - Math.min(...values);
    assert.ok(spread <= 3, `maxScores stay balanced across all 10 domains (spread=${spread})`);

    for (const dom of data.DOMAINS) {
        const answers = {};
        for (const q of data.QUESTIONS) {
            let best = q.options[0];
            let bestVal = -Infinity;
            for (const opt of q.options) {
                const w = (opt.weights && opt.weights[dom.id]) || 0;
                const others = Object.entries(opt.weights || {})
                    .filter(([k]) => k !== dom.id)
                    .reduce((sum, [, v]) => sum + v, 0);
                const val = w * 100 - others;
                if (val > bestVal) {
                    bestVal = val;
                    best = opt;
                }
            }
            answers[q.id] = best.key;
        }
        const res = engine.scoreAssessment(answers, 'finalist', data);
        assert.equal(res.complete, true);
        assert.equal(res.primary.id, dom.id, `targeted profile for ${dom.id} wins #1 (got ${res.primary.id})`);
        assert.ok(res.primary.pct > res.secondary.pct, `${dom.id} beats #2 by clean margin`);
        assert.ok(res.primary.reasons.length >= 2, `${dom.id} produces personalised reasons`);
        assert.equal(res.clusters.length, 5);
    }
});

test('shareable URL state roundtrips deterministically and rejects malformed hashes', () => {
    const answers = {};
    data.QUESTIONS.forEach(q => { answers[q.id] = q.options[0].key; });
    const encoded = engine.encodeShareState('articleship', answers, data);
    const decoded = engine.decodeShareState('#' + encoded, data);
    assert.deepEqual(decoded, { stage: 'articleship', answers });

    const r1 = engine.scoreAssessment(answers, 'articleship', data);
    const r2 = engine.scoreAssessment(decoded.answers, decoded.stage, data);
    assert.deepEqual(r1.top3.map(x => [x.id, x.pct]), r2.top3.map(x => [x.id, x.pct]));

    assert.equal(engine.decodeShareState('#r=invalid', data), null);
    assert.equal(engine.decodeShareState('#r=inter.ABC', data), null);
    assert.equal(engine.decodeShareState('#r=inter.ZZZZZZZZZZZZ', data), null);
    assert.equal(engine.decodeShareState('', data), null);
});

test('DOM end-to-end flow: landing -> 12 fixed questions -> results -> switcher -> compare -> filters -> checklist -> directory', () => {
    const html = fs.readFileSync(path.join(root, 'domain-interest-test/index.html'), 'utf8');
    const dom = new JSDOM(html, { url: 'https://www.mystudentclub.com/domain-interest-test/', runScripts: 'outside-only' });
    try {
        const win = dom.window;
        const doc = win.document;
        win.scrollTo = () => {};
        win.print = () => {};
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-data.js'), 'utf8'));
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-engine.js'), 'utf8'));
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-app.js'), 'utf8'));
        win.MSCDomainInterestApp.startApp();

        // Landing screen renders with stage selector and primary CTA
        assert.ok(doc.querySelector('[data-action="start-quiz"]'));
        doc.querySelector('[data-action="pick-stage"][data-stage="articleship"]').click();
        assert.equal(doc.querySelector('[data-action="pick-stage"][data-stage="articleship"]').getAttribute('aria-pressed'), 'true');

        // Start 12-question test and answer all 12 questions for FP&A
        doc.querySelector('[data-action="start-quiz"]').click();
        const fpaKeys = ['E', 'B', 'B', 'C', 'B', 'D', 'A', 'A', 'A', 'B', 'B', 'C'];
        for (let i = 0; i < 12; i += 1) {
            const btn = doc.querySelector(`.dit-opt[data-key="${fpaKeys[i]}"]`);
            assert.ok(btn, `question ${i + 1} option ${fpaKeys[i]} exists`);
            btn.click();
            if (i < 11) {
                const next = doc.querySelector('[data-action="next-step"]');
                assert.ok(next && !next.disabled, `next enabled on Q${i + 1}`);
                next.click();
            }
        }
        const finishBtn = doc.querySelector('[data-action="finish-quiz"]');
        assert.ok(finishBtn && !finishBtn.disabled, 'finish button enabled after Q12');
        finishBtn.click();

        // Results dashboard renders FP&A as #1 with free upskilling areas & free courses
        assert.match(doc.querySelector('#dit-res-title').textContent, /FP&A & Business Finance/);
        assert.equal(doc.querySelectorAll('.dit-top3-btn').length, 3);
        assert.equal(doc.querySelectorAll('.dit-cluster-row').length, 5);
        assert.equal(doc.querySelectorAll('.dit-area-card').length, 4);
        assert.ok(doc.querySelectorAll('.dit-course-link[href^="https://"]').length >= 10);
        assert.ok(doc.querySelector('a[href="/ca-resource"]'), 'links to MSC CA Resource for company-specific interview questions');

        // Toggle Compare #1 vs #2
        doc.querySelector('[data-action="toggle-compare"]').click();
        assert.ok(doc.querySelector('.dit-compare-table'), 'compare table renders');

        // Filter free courses by Free Simulation
        doc.querySelector('[data-action="filter-courses"][data-format="Free Simulation"]').click();
        const simCards = doc.querySelectorAll('[aria-labelledby="dit-courses-h"] .dit-courses-grid .dit-course-card');
        assert.ok(simCards.length >= 1, 'filtered Free Simulation cards render');
        assert.ok([...simCards].every(card => card.textContent.includes('Free Simulation')));

        // Tick Week 1 in interactive 4-week sprint checklist and verify persistence
        const cb = doc.querySelector('input[data-action="toggle-sprint"][data-idx="0"]');
        cb.checked = true;
        cb.dispatchEvent(new win.Event('change', { bubbles: true }));
        assert.equal(doc.querySelector('.dit-sprint-progress').textContent, '1 / 4 done');

        // Switch to #2 Backup domain
        const secondBtn = doc.querySelectorAll('.dit-top3-btn')[1];
        secondBtn.click();
        assert.equal(doc.querySelectorAll('.dit-top3-btn')[1].getAttribute('aria-pressed'), 'true');

        // Open All 10 Domains Directory & search "GST"
        doc.querySelector('[data-action="open-directory"]').click();
        assert.equal(doc.querySelectorAll('.dit-dir-card').length, 10);
        const search = doc.querySelector('#dit-dir-search');
        search.value = 'GST';
        search.dispatchEvent(new win.Event('input', { bubbles: true }));
        assert.ok(doc.querySelectorAll('.dit-dir-card').length >= 1 && doc.querySelectorAll('.dit-dir-card').length < 10);

        // Verify unique IDs across rendered DOM
        const ids = [...doc.querySelectorAll('[id]')].map(n => n.id);
        assert.equal(new Set(ids).size, ids.length, 'all rendered IDs stay unique');
    } finally {
        dom.window.close();
    }
});

test('shareable URL hash opens directly onto decoded results screen without retaking test', () => {
    const html = fs.readFileSync(path.join(root, 'domain-interest-test/index.html'), 'utf8');
    const answers = {};
    const dtKeys = ['B', 'C', 'D', 'B', 'A', 'A', 'C', 'D', 'B', 'D', 'D', 'B'];
    data.QUESTIONS.forEach((q, idx) => { answers[q.id] = dtKeys[idx]; });
    const hash = '#' + engine.encodeShareState('finalist', answers, data);

    const dom = new JSDOM(html, {
        url: 'https://www.mystudentclub.com/domain-interest-test/' + hash,
        runScripts: 'outside-only'
    });
    try {
        const win = dom.window;
        win.scrollTo = () => {};
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-data.js'), 'utf8'));
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-engine.js'), 'utf8'));
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-app.js'), 'utf8'));
        win.MSCDomainInterestApp.startApp();

        assert.match(win.document.querySelector('#dit-res-title').textContent, /Direct Tax & International Tax/);
        assert.equal(win.document.querySelector('#dit-stage-switch').value, 'finalist');
    } finally {
        dom.window.close();
    }
});

test('reality check schema: all 10 domains define workRhythm, likes, dislikes, 6 checks (3 core + 3 tradeoff) and 2 alternatives', () => {
    const domainIds = new Set(data.DOMAINS.map(d => d.id));
    const checkIds = new Set();
    for (const dom of data.DOMAINS) {
        assert.ok(dom.workRhythm && dom.workRhythm.hours && dom.workRhythm.busy && dom.workRhythm.travel, `${dom.id} has workRhythm`);
        assert.ok(Array.isArray(dom.likes) && dom.likes.length >= 3, `${dom.id} has >=3 likes`);
        assert.ok(Array.isArray(dom.dislikes) && dom.dislikes.length >= 3, `${dom.id} has >=3 dislikes`);
        assert.equal(dom.realityChecks.length, 6, `${dom.id} has 6 reality checks`);
        const cores = dom.realityChecks.filter(c => c.kind === 'core').length;
        const tradeoffs = dom.realityChecks.filter(c => c.kind === 'tradeoff').length;
        assert.equal(cores, 3, `${dom.id} has 3 core checks`);
        assert.equal(tradeoffs, 3, `${dom.id} has 3 tradeoff checks`);
        for (const c of dom.realityChecks) {
            assert.ok(c.id && c.text, `${dom.id} check has id & text`);
            assert.ok(!checkIds.has(c.id), `unique realityCheck id ${c.id}`);
            checkIds.add(c.id);
        }
        assert.equal(dom.altDomains.length, 2, `${dom.id} has 2 altDomains`);
        for (const alt of dom.altDomains) {
            assert.ok(domainIds.has(alt.id) && alt.id !== dom.id, `${dom.id} alt ${alt.id} is valid distinct domain`);
            assert.ok(alt.why && alt.why.length >= 15, `${dom.id} alt ${alt.id} has explanation`);
        }
    }
});

test('engine scoreRealityCheck and summarizePreferences handle strong, tradeoff_warning, mixed, rethink and edge cases', () => {
    assert.equal(engine.scoreRealityCheck('unknown-id', {}, data), null);

    const empty = engine.scoreRealityCheck('ib', {}, data);
    assert.equal(empty.status, 'empty');
    assert.equal(empty.fitPct, null);

    const partial = engine.scoreRealityCheck('ib', { 'ib-1': 'like', 'ib-4': 'dislike' }, data);
    assert.equal(partial.status, 'partial');
    assert.equal(partial.ratedCount, 2);

    const strong = engine.scoreRealityCheck('fpa', {
        'fpa-1': 'like', 'fpa-2': 'like', 'fpa-3': 'like', 'fpa-4': 'like', 'fpa-5': 'dislike'
    }, data);
    assert.equal(strong.status, 'strong');
    assert.equal(strong.fitPct, 80);
    assert.equal(strong.suggestedVerdict, 'like');

    // Likes all 3 core IB tasks, dislikes all 3 lifestyle tradeoffs -> tradeoff_warning
    const tradeoffWarn = engine.scoreRealityCheck('ib', {
        'ib-1': 'like', 'ib-2': 'like', 'ib-3': 'like',
        'ib-4': 'dislike', 'ib-5': 'dislike', 'ib-6': 'dislike'
    }, data);
    assert.equal(tradeoffWarn.status, 'tradeoff_warning');
    assert.equal(tradeoffWarn.alternatives.length, 2);

    // Dislikes 2 core tasks even though likes tradeoffs -> should NOT be 'strong'
    const coreDislikeGuard = engine.scoreRealityCheck('sa', {
        'sa-1': 'dislike', 'sa-2': 'dislike', 'sa-3': 'like',
        'sa-4': 'like', 'sa-5': 'like', 'sa-6': 'like'
    }, data);
    assert.equal(coreDislikeGuard.status, 'mixed');

    const rethink = engine.scoreRealityCheck('ib', {
        'ib-1': 'dislike', 'ib-2': 'dislike', 'ib-4': 'dislike', 'ib-5': 'dislike', 'ib-3': 'like'
    }, data);
    assert.equal(rethink.status, 'rethink');
    assert.equal(rethink.suggestedVerdict, 'dislike');

    const prefSum = engine.summarizePreferences({ fpa: 'like', ib: 'dislike', bad: 'like' }, data);
    assert.deepEqual(prefSum.liked.map(d => d.id), ['fpa']);
    assert.deepEqual(prefSum.disliked.map(d => d.id), ['ib']);
    assert.equal(prefSum.unmarked.length, 8);
});

test('CA Fresher Program banner appears across landing, target domain, results & directory (hidden in quiz) with evergreen copy', () => {
    const html = fs.readFileSync(path.join(root, 'domain-interest-test/index.html'), 'utf8');
    const dom = new JSDOM(html, { url: 'https://www.mystudentclub.com/domain-interest-test/', runScripts: 'outside-only' });
    try {
        const win = dom.window;
        const doc = win.document;
        win.scrollTo = () => {};
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-data.js'), 'utf8'));
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-engine.js'), 'utf8'));
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-app.js'), 'utf8'));
        win.MSCDomainInterestApp.startApp();

        function assertValidBanner(expectedDomainSnippet) {
            const banner = doc.querySelector('[data-testid="ca-fresher-banner"]');
            assert.ok(banner, 'CA Fresher Program banner renders');
            assert.equal(banner.getAttribute('href'), '/msc-ca-fresher-program/');
            assert.ok(banner.classList.contains('dit-no-print'), 'banner hides in print PDF');
            const text = banner.textContent;
            assert.match(text, /MSC CA Fresher Program/i);
            assert.match(text, /Launch Your CA Fresher Career/i);
            assert.match(text, /Domain/);
            assert.match(text, /ATS CV/);
            assert.match(text, /Applications/);
            assert.match(text, /Interviews/);
            // Evergreen rules: no stale price, registration open/closed, or retired personal CV review
            assert.doesNotMatch(text, /₹|2,?799|2,?999|1,?999/i);
            assert.doesNotMatch(text, /personal cv review|1:1 cv review/i);
            assert.doesNotMatch(text, /registration closed|registrations open/i);
            if (expectedDomainSnippet) {
                assert.match(text, new RegExp(expectedDomainSnippet, 'i'));
            }
        }

        // 1. Landing
        assertValidBanner(null);

        // 2. Quiz (must NOT distract during Q1-Q12, must offer skip link)
        doc.querySelector('[data-action="start-quiz"]').click();
        assert.equal(doc.querySelector('[data-testid="ca-fresher-banner"]'), null);
        assert.ok(doc.querySelector('.dit-quiz-skip-bar [data-action="open-directory"]'), 'quiz shows skip-to-domain link');

        // 3. Directory (via quiz skip link)
        doc.querySelector('.dit-quiz-skip-bar [data-action="open-directory"]').click();
        assertValidBanner(null);

        // 4. Target domain view
        doc.querySelector('[data-action="explore-domain"][data-domain="fpa"]').click();
        assertValidBanner('FP&A');
    } finally {
        dom.window.close();
    }
});

test('skip-the-test flow: pick target domain -> likes/dislikes reality check -> rethink & switch -> shortlist persistence -> ?domain= URL', () => {
    const html = fs.readFileSync(path.join(root, 'domain-interest-test/index.html'), 'utf8');
    const dom = new JSDOM(html, { url: 'https://www.mystudentclub.com/domain-interest-test/', runScripts: 'outside-only' });
    try {
        const win = dom.window;
        const doc = win.document;
        win.scrollTo = () => {};
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-data.js'), 'utf8'));
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-engine.js'), 'utf8'));
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-app.js'), 'utf8'));
        win.MSCDomainInterestApp.startApp();

        // Landing has 10 quick-pick target domain chips
        assert.equal(doc.querySelectorAll('.dit-skip-chip').length, 10);

        // Click Investment Banking chip to skip test directly
        doc.querySelector('.dit-skip-chip[data-domain="ib"]').click();
        assert.match(doc.querySelector('#dit-exp-title').textContent, /Investment Banking & Equity Research/);
        assert.equal(win.location.search, '?domain=ib');
        assert.equal(doc.querySelectorAll('.dit-like-card li').length, 4);
        assert.equal(doc.querySelectorAll('.dit-dislike-card li').length, 4);
        assert.equal(doc.querySelectorAll('.dit-check-row').length, 6);
        assert.equal(doc.querySelectorAll('.dit-rhythm-item').length, 3);

        // Rate 3 core tasks Like + 3 tradeoffs Dislike -> tradeoff_warning with alternatives
        ['ib-1', 'ib-2', 'ib-3'].forEach(id => {
            doc.querySelector(`[data-action="rate-reality"][data-check="${id}"][data-val="like"]`).click();
        });
        ['ib-4', 'ib-5', 'ib-6'].forEach(id => {
            doc.querySelector(`[data-action="rate-reality"][data-check="${id}"][data-val="dislike"]`).click();
        });
        assert.ok(doc.querySelector('.dit-fit-verdict.dit-fit-tradeoff_warning'), 'detects likes work / dislikes tradeoffs');
        assert.equal(doc.querySelectorAll('.dit-alt-card').length, 2);

        // Mark IB as Not for Me
        doc.querySelector('.dit-verdict-bar [data-action="set-domain-pref"][data-pref="dislike"]').click();
        assert.ok(doc.querySelector('.dit-pref-summary .dit-pref-chip-dislike'), 'ruled out domain appears in summary bar');

        // Jump straight to suggested alternative FP&A
        doc.querySelector('.dit-alt-card[data-domain="fpa"]').click();
        assert.match(doc.querySelector('#dit-exp-title').textContent, /FP&A & Business Finance/);
        assert.equal(win.location.search, '?domain=fpa');

        // Like 4 realities -> strong fit -> save to shortlist
        ['fpa-1', 'fpa-2', 'fpa-3', 'fpa-4'].forEach(id => {
            doc.querySelector(`[data-action="rate-reality"][data-check="${id}"][data-val="like"]`).click();
        });
        assert.ok(doc.querySelector('.dit-fit-verdict.dit-fit-strong'), 'detects strong fit');
        doc.querySelector('.dit-fit-verdict [data-action="set-domain-pref"][data-pref="like"]').click();
        assert.ok(doc.querySelector('.dit-pref-summary .dit-pref-chip-like'), 'shortlisted domain appears in summary bar');

        // Verify Reset clears ratings for FP&A
        doc.querySelector('[data-action="reset-reality"][data-domain="fpa"]').click();
        assert.ok(doc.querySelector('.dit-fit-verdict.dit-fit-empty'));

        // Verify unique IDs on explore-domain
        const ids = [...doc.querySelectorAll('[id]')].map(n => n.id);
        assert.equal(new Set(ids).size, ids.length, 'all IDs stay unique on explore-domain');

        // Return to directory -> shortlist & ruled-out badges show
        doc.querySelector('[data-action="open-directory"]').click();
        assert.ok(doc.querySelector('.dit-dir-card.dit-dir-pref-like'), 'directory highlights shortlisted domain');
        assert.ok(doc.querySelector('.dit-dir-card.dit-dir-pref-dislike'), 'directory highlights ruled-out domain');
    } finally {
        dom.window.close();
    }
});

test('direct ?domain=val URL opens target domain reality check directly without taking test', () => {
    const html = fs.readFileSync(path.join(root, 'domain-interest-test/index.html'), 'utf8');
    const dom = new JSDOM(html, {
        url: 'https://www.mystudentclub.com/domain-interest-test/?domain=val',
        runScripts: 'outside-only'
    });
    try {
        const win = dom.window;
        win.scrollTo = () => {};
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-data.js'), 'utf8'));
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-engine.js'), 'utf8'));
        win.eval(fs.readFileSync(path.join(root, 'domain-interest-test/domain-interest-app.js'), 'utf8'));
        win.MSCDomainInterestApp.startApp();

        assert.match(win.document.querySelector('#dit-exp-title').textContent, /Valuation & Financial Due Diligence/);
        assert.ok(win.document.querySelector('[data-testid="ca-fresher-banner"]'));
        assert.equal(win.document.querySelectorAll('.dit-check-row').length, 6);
    } finally {
        dom.window.close();
    }
});
