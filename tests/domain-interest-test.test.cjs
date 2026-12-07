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
