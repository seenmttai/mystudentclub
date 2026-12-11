/* CA Domain Interest Assessment & Free Upskilling Finder — UI Controller */
(function (global) {
    'use strict';

    const STORAGE_KEY = 'msc_domain_interest_v1';

    function esc(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function readStorage() {
        try {
            const raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : {};
        } catch (_) {
            return {};
        }
    }

    function writeStorage(patch) {
        try {
            if (!global.localStorage) return;
            const prev = readStorage();
            global.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...prev, ...patch }));
        } catch (_) {
            /* storage unavailable */
        }
    }

    function startApp(options) {
        const opts = options || {};
        const data = opts.data || global.MSCDomainInterestData;
        const engine = opts.engine || global.MSCDomainInterestEngine;
        const root = opts.root || (typeof document !== 'undefined' && document.getElementById('dit-app'));
        if (!data || !engine || !root) return null;

        const saved = readStorage();
        const urlDecoded = typeof global.location !== 'undefined'
            ? (engine.decodeShareState(global.location.hash, data) || engine.decodeShareState(global.location.search, data))
            : null;
        const urlParams = typeof global.location !== 'undefined'
            ? new URLSearchParams(String(global.location.search || ''))
            : new URLSearchParams();
        const directDomainParam = urlParams.get('domain');
        const directDomain = data.DOMAINS.find(d => d.id === directDomainParam);

        const isPlainObj = v => Boolean(v && typeof v === 'object' && !Array.isArray(v));
        const state = {
            view: urlDecoded ? 'results' : (directDomain ? 'explore-domain' : 'landing'),
            stage: engine.normalizeStage((urlDecoded && urlDecoded.stage) || saved.stage || 'inter', data),
            answers: urlDecoded ? { ...urlDecoded.answers } : (isPlainObj(saved.answers) ? { ...saved.answers } : {}),
            step: 0,
            activeDomainId: directDomain ? directDomain.id : null,
            enteredViaSkip: Boolean(directDomain),
            courseFilter: 'All',
            showCompare: false,
            dirQuery: '',
            dirCluster: 'all',
            sprintTicks: isPlainObj(saved.sprintTicks) ? { ...saved.sprintTicks } : {},
            realityRatings: isPlainObj(saved.realityRatings) ? { ...saved.realityRatings } : {},
            domainPrefs: isPlainObj(saved.domainPrefs) ? { ...saved.domainPrefs } : {},
            autoTimer: null
        };

        let toastTimer = null;
        function showToast(message) {
            let el = document.getElementById('dit-toast');
            if (!el) {
                el = document.createElement('div');
                el.id = 'dit-toast';
                el.className = 'dit-toast';
                el.setAttribute('role', 'status');
                el.setAttribute('aria-live', 'polite');
                document.body.appendChild(el);
            }
            el.textContent = message;
            el.hidden = false;
            clearTimeout(toastTimer);
            toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
        }

        function persist() {
            writeStorage({
                stage: state.stage,
                answers: state.answers,
                sprintTicks: state.sprintTicks,
                realityRatings: state.realityRatings,
                domainPrefs: state.domainPrefs
            });
        }

        function hasCompletedSavedTest() {
            return data.QUESTIONS.every(q => Boolean(state.answers[q.id]));
        }

        function scrollTopSmooth() {
            if (typeof global.scrollTo === 'function') {
                try { global.scrollTo(0, 0); } catch (_) { /* ignore */ }
            }
        }

        function getShareUrl() {
            const hash = '#' + engine.encodeShareState(state.stage, state.answers, data);
            if (typeof global.location === 'undefined') return hash;
            return global.location.origin + global.location.pathname + hash;
        }

        function getDomainShareUrl(domainId) {
            const query = '?domain=' + encodeURIComponent(domainId);
            if (typeof global.location === 'undefined') return query;
            return global.location.origin + global.location.pathname + query;
        }

        function updateHashForResults() {
            if (typeof global.history !== 'undefined' && typeof global.history.replaceState === 'function') {
                try {
                    const hash = '#' + engine.encodeShareState(state.stage, state.answers, data);
                    global.history.replaceState(null, '', global.location.pathname + hash);
                } catch (_) { /* ignore */ }
            }
        }

        function updateUrlForDomain(domainId) {
            if (typeof global.history !== 'undefined' && typeof global.history.replaceState === 'function') {
                try {
                    global.history.replaceState(null, '', global.location.pathname + '?domain=' + encodeURIComponent(domainId));
                } catch (_) { /* ignore */ }
            }
        }

        function clearUrlParams() {
            if (typeof global.history !== 'undefined' && typeof global.history.replaceState === 'function') {
                try {
                    global.history.replaceState(null, '', global.location.pathname);
                } catch (_) { /* ignore */ }
            }
        }

        function renderFresherBanner(dom) {
            const subline = dom
                ? `Targeting ${dom.shortName}? This program has helped 1000s of newly qualified CAs land Big 4 & top corporate roles — domain clarity, ATS CV, applications & technical interviews.`
                : 'This program has helped 1000s of newly qualified CAs land Big 4 & top corporate roles — domain clarity, ATS CV, applications & technical interviews.';

            return `
              <a class="dit-fresher-banner dit-no-print" href="/msc-ca-fresher-program/" data-testid="ca-fresher-banner" aria-label="MSC CA Fresher Program: view program">
                <span class="dit-fpb-body">
                  <span class="dit-fpb-eyebrow">MSC CA Fresher Program</span>
                  <span class="dit-fpb-title">Launch Your <em>CA Fresher</em> Career</span>
                  <span class="dit-fpb-sub">${esc(subline)}</span>
                  <span class="dit-fpb-steps" aria-label="What the program covers">
                    <span>Domain</span>
                    <span>ATS CV</span>
                    <span>Applications</span>
                    <span>Interviews</span>
                  </span>
                </span>
                <span class="dit-fpb-cta">View Program
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
                </span>
              </a>
            `;
        }

        function renderWorkRhythm(dom) {
            if (!dom || !dom.workRhythm) return '';
            return `
              <div class="dit-rhythm-strip" aria-label="Typical work rhythm">
                <div class="dit-rhythm-item">
                  <span class="dit-rhythm-label">Typical Hours</span>
                  <span class="dit-rhythm-val">${esc(dom.workRhythm.hours)}</span>
                </div>
                <div class="dit-rhythm-item">
                  <span class="dit-rhythm-label">Busy Season</span>
                  <span class="dit-rhythm-val">${esc(dom.workRhythm.busy)}</span>
                </div>
                <div class="dit-rhythm-item">
                  <span class="dit-rhythm-label">Travel</span>
                  <span class="dit-rhythm-val">${esc(dom.workRhythm.travel)}</span>
                </div>
              </div>
            `;
        }

        function renderPrefButtons(domId) {
            const pref = state.domainPrefs[domId] || null;
            return `
              <div class="dit-verdict-bar dit-no-print" role="group" aria-label="Mark whether this domain fits you">
                <button type="button" class="dit-verdict-btn dit-verdict-like${pref === 'like' ? ' active' : ''}" data-action="set-domain-pref" data-domain="${esc(domId)}" data-pref="like" aria-pressed="${pref === 'like' ? 'true' : 'false'}">
                  ${pref === 'like' ? '✓ Shortlisted' : '👍 Shortlist (Like)'}
                </button>
                <button type="button" class="dit-verdict-btn dit-verdict-dislike${pref === 'dislike' ? ' active' : ''}" data-action="set-domain-pref" data-domain="${esc(domId)}" data-pref="dislike" aria-pressed="${pref === 'dislike' ? 'true' : 'false'}">
                  ${pref === 'dislike' ? '✕ Ruled Out' : '👎 Not for Me'}
                </button>
              </div>
            `;
        }

        function renderPrefSummaryBar() {
            const summary = engine.summarizePreferences(state.domainPrefs, data);
            if (!summary.liked.length && !summary.disliked.length) return '';
            return `
              <div class="dit-pref-summary dit-no-print" aria-label="Your shortlisted and ruled out domains">
                ${summary.liked.length ? `
                  <div class="dit-pref-group">
                    <span class="dit-pref-tag dit-pref-tag-like">Shortlisted (${summary.liked.length}):</span>
                    <div class="dit-pref-chips">
                      ${summary.liked.map(d => `
                        <button type="button" class="dit-pref-chip dit-pref-chip-like" data-action="skip-to-domain" data-domain="${esc(d.id)}">${esc(d.shortName)}</button>
                      `).join('')}
                    </div>
                  </div>
                ` : ''}
                ${summary.disliked.length ? `
                  <div class="dit-pref-group">
                    <span class="dit-pref-tag dit-pref-tag-dislike">Not for Me (${summary.disliked.length}):</span>
                    <div class="dit-pref-chips">
                      ${summary.disliked.map(d => `
                        <button type="button" class="dit-pref-chip dit-pref-chip-dislike" data-action="skip-to-domain" data-domain="${esc(d.id)}">${esc(d.shortName)}</button>
                      `).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>
            `;
        }

        function renderRealityCheckSection(dom, isFromTest) {
            const ratings = state.realityRatings[dom.id] || {};
            const rc = engine.scoreRealityCheck(dom.id, ratings, data);
            if (!rc) return '';
            const pref = state.domainPrefs[dom.id] || null;

            const badgeText = rc.ratedCount > 0
                ? `${rc.ratedCount} / ${rc.total} Rated · ${rc.fitPct}% Liked`
                : '60-Second Reality Check';

            return `
              <section class="dit-section dit-reality-section" aria-labelledby="dit-reality-h">
                <div class="dit-section-head">
                  <div>
                    <h2 id="dit-reality-h">What You’ll Like vs Dislike in ${esc(dom.shortName)}</h2>
                    <p class="dit-section-lead">Skip the hype — see the real highs, real trade-offs, and test your gut feel on 6 day-to-day moments.</p>
                  </div>
                  <div class="dit-reality-head-meta dit-no-print">
                    <span class="dit-badge ${rc.status === 'strong' ? 'dit-badge-free' : (rc.status === 'rethink' ? 'dit-badge-warn' : 'dit-badge-core')}">${esc(badgeText)}</span>
                    ${rc.ratedCount > 0 ? `
                      <button type="button" class="dit-btn dit-btn-ghost dit-btn-sm" data-action="reset-reality" data-domain="${esc(dom.id)}">Reset</button>
                    ` : ''}
                  </div>
                </div>

                <div class="dit-reality-cols">
                  <div class="dit-like-card">
                    <h3>What You’ll Likely Enjoy</h3>
                    <ul>
                      ${(dom.likes || []).map(line => `<li>${esc(line)}</li>`).join('')}
                    </ul>
                  </div>
                  <div class="dit-dislike-card">
                    <h3>What Might Drain You (Think Twice)</h3>
                    <ul>
                      ${(dom.dislikes || []).map(line => `<li>${esc(line)}</li>`).join('')}
                    </ul>
                  </div>
                </div>

                <div class="dit-check-wrap dit-no-print">
                  <div class="dit-check-intro">
                    <strong>Test Your Fit in 30 Seconds:</strong> Tap <em>Like</em> or <em>Dislike</em> on these 6 real ${esc(dom.shortName)} work moments to see if this domain genuinely suits you.
                  </div>
                  <div class="dit-check-list">
                    ${(dom.realityChecks || []).map(item => {
                        const val = ratings[item.id] || null;
                        const kindLabel = item.kind === 'tradeoff' ? 'Real Trade-off' : 'Core Work';
                        return `
                          <div class="dit-check-row${val ? ' rated-' + val : ''}">
                            <div class="dit-check-copy">
                              <span class="dit-check-kind dit-check-kind-${esc(item.kind)}">${kindLabel}</span>
                              <span class="dit-check-text">${esc(item.text)}</span>
                            </div>
                            <div class="dit-check-actions" role="group" aria-label="Rate: ${esc(item.text)}">
                              <button type="button" class="dit-check-btn dit-check-like${val === 'like' ? ' active' : ''}" data-action="rate-reality" data-domain="${esc(dom.id)}" data-check="${esc(item.id)}" data-val="like" aria-pressed="${val === 'like' ? 'true' : 'false'}">👍 Like</button>
                              <button type="button" class="dit-check-btn dit-check-dislike${val === 'dislike' ? ' active' : ''}" data-action="rate-reality" data-domain="${esc(dom.id)}" data-check="${esc(item.id)}" data-val="dislike" aria-pressed="${val === 'dislike' ? 'true' : 'false'}">👎 Dislike</button>
                            </div>
                          </div>
                        `;
                    }).join('')}
                  </div>

                  <div class="dit-fit-verdict dit-fit-${esc(rc.status)}" aria-live="polite">
                    <div class="dit-fit-top">
                      <strong>${esc(rc.headline)}</strong>
                      ${rc.ratedCount > 0 ? `
                        <span class="dit-fit-counts">${rc.likeCount} Liked · ${rc.dislikeCount} Disliked</span>
                      ` : ''}
                    </div>
                    ${rc.ratedCount > 0 ? `
                      <div class="dit-fit-meter" role="progressbar" aria-valuenow="${rc.fitPct}" aria-valuemin="0" aria-valuemax="100" aria-label="Domain reality check fit percentage">
                        <div class="dit-fit-meter-fill" style="width:${Math.max(4, rc.fitPct)}%"></div>
                      </div>
                    ` : ''}
                    <p class="dit-fit-summary">${esc(rc.summary)}</p>

                    ${rc.status === 'strong' ? `
                      <div class="dit-actions">
                        ${pref !== 'like' ? `
                          <button type="button" class="dit-btn dit-btn-primary dit-btn-sm" data-action="set-domain-pref" data-domain="${esc(dom.id)}" data-pref="like">✓ Save ${esc(dom.shortName)} to Shortlist</button>
                        ` : ''}
                        <a class="dit-btn dit-btn-secondary dit-btn-sm" href="#dit-areas-h">Jump to Free Upskilling Plan ↓</a>
                      </div>
                    ` : ''}

                    ${(rc.status === 'tradeoff_warning' || rc.status === 'mixed' || rc.status === 'rethink') ? `
                      ${rc.alternatives.length ? `
                        <div class="dit-alt-wrap">
                          <span class="dit-alt-label">Compare closer alternatives instead:</span>
                          <div class="dit-alt-grid">
                            ${rc.alternatives.map(alt => `
                              <button type="button" class="dit-alt-card" data-action="${isFromTest ? 'select-domain' : 'skip-to-domain'}" data-domain="${esc(alt.id)}">
                                <strong>Check ${esc(alt.shortName)} →</strong>
                                <span>${esc(alt.why)}</span>
                              </button>
                            `).join('')}
                          </div>
                        </div>
                      ` : ''}
                      <div class="dit-actions" style="margin-top:12px;">
                        ${rc.status === 'rethink' && pref !== 'dislike' ? `
                          <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" data-action="set-domain-pref" data-domain="${esc(dom.id)}" data-pref="dislike">👎 Mark ${esc(dom.shortName)} as Not for Me</button>
                        ` : ''}
                        ${!isFromTest ? `
                          <button type="button" class="dit-btn dit-btn-primary dit-btn-sm" data-action="start-quiz">Not Sure? Take 2-Min Full Test →</button>
                        ` : ''}
                      </div>
                    ` : ''}
                  </div>
                </div>
              </section>
            `;
        }

        function renderLanding() {
            const hasSaved = hasCompletedSavedTest();
            const partialCount = Object.keys(state.answers).filter(k => Boolean(state.answers[k])).length;
            const prefSummary = engine.summarizePreferences(state.domainPrefs, data);

            root.innerHTML = `
              <section class="dit-hero" aria-labelledby="dit-hero-title">
                <span class="dit-eyebrow">Free CA Student Resource · My Student Club</span>
                <h1 id="dit-hero-title">Discover Your <span class="dit-accent">CA Domain</span> &amp; Free Upskilling Plan</h1>
                <p class="dit-lead">Take a 2-minute 12-question test to discover your best-fit CA domains — or skip the test and pick your target domain directly to see what you’ll genuinely like, what might drain you, and 100% free courses.</p>
                <div class="dit-pills">
                  <span class="dit-pill"><span class="dit-pill-dot"></span>12 Fixed Questions · ~2 Min</span>
                  <span class="dit-pill"><span class="dit-pill-dot purple"></span>Skip &amp; Test Any Target Domain</span>
                  <span class="dit-pill"><span class="dit-pill-dot green"></span>100% Free Courses &amp; Simulations</span>
                </div>

                <div class="dit-stage-block">
                  <span class="dit-stage-label" id="dit-stage-heading">Where are you in your CA journey? (tailors your next steps)</span>
                  <div class="dit-stage-grid" role="group" aria-labelledby="dit-stage-heading">
                    ${data.STAGES.map(s => `
                      <button type="button" class="dit-stage-btn" data-action="pick-stage" data-stage="${esc(s.id)}" aria-pressed="${state.stage === s.id ? 'true' : 'false'}">
                        <strong>${esc(s.label)}</strong>
                        <span>${esc(s.hint)}</span>
                      </button>
                    `).join('')}
                  </div>
                </div>

                <div class="dit-actions">
                  <button type="button" class="dit-btn dit-btn-primary" data-action="start-quiz">
                    ${partialCount > 0 && !hasSaved ? `Continue Test (${partialCount}/${data.QUESTIONS.length}) →` : 'Start Free 12-Question Test →'}
                  </button>
                  <button type="button" class="dit-btn dit-btn-secondary" data-action="open-directory">
                    Skip Test &amp; Pick Target Domain →
                  </button>
                  ${hasSaved ? `
                    <button type="button" class="dit-btn dit-btn-secondary" data-action="open-saved-results">View My Saved Plan</button>
                  ` : ''}
                </div>

                <div class="dit-skip-bar" aria-labelledby="dit-skip-heading">
                  <div class="dit-skip-head">
                    <span class="dit-skip-label" id="dit-skip-heading">Already have a target domain? Skip the test &amp; check what you’ll like vs dislike:</span>
                    ${(prefSummary.liked.length || prefSummary.disliked.length) ? `
                      <span class="dit-skip-tally">
                        ${prefSummary.liked.length ? `👍 ${prefSummary.liked.length} shortlisted` : ''}
                        ${prefSummary.liked.length && prefSummary.disliked.length ? ' · ' : ''}
                        ${prefSummary.disliked.length ? `👎 ${prefSummary.disliked.length} ruled out` : ''}
                      </span>
                    ` : ''}
                  </div>
                  <div class="dit-skip-chips">
                    ${data.DOMAINS.map(dom => {
                        const pref = state.domainPrefs[dom.id];
                        const mark = pref === 'like' ? '✓ ' : (pref === 'dislike' ? '✕ ' : '');
                        const cls = pref === 'like' ? ' pref-like' : (pref === 'dislike' ? ' pref-dislike' : '');
                        return `
                          <button type="button" class="dit-skip-chip${cls}" data-action="skip-to-domain" data-domain="${esc(dom.id)}">
                            ${mark}${esc(dom.shortName)}
                          </button>
                        `;
                    }).join('')}
                  </div>
                </div>
              </section>

              ${renderFresherBanner(null)}

              <section class="dit-preview-strip" aria-label="What this free resource gives you">
                <article class="dit-preview-card">
                  <span class="dit-preview-num">1</span>
                  <h2>Take the Test or Pick Directly</h2>
                  <p>Get your Top 3 matches from 12 simple questions — or skip straight to any target domain to gut-check what you’ll love and hate about it.</p>
                </article>
                <article class="dit-preview-card">
                  <span class="dit-preview-num">2</span>
                  <h2>Honest Likes, Dislikes &amp; Skills</h2>
                  <p>See real work hours, busy seasons, dealbreakers, prioritized upskilling areas and a synthetic mini-project to put on your CV.</p>
                </article>
                <article class="dit-preview-card">
                  <span class="dit-preview-num">3</span>
                  <h2>Verified 100% Free Courses</h2>
                  <p>Direct links to Forage Big 4 / IB simulations, Microsoft Learn, CFI, SAP Learning, Prof. Damodaran, ICAI BoS &amp; official portals.</p>
                </article>
              </section>
            `;
        }

        function renderQuiz() {
            const q = data.QUESTIONS[state.step];
            const total = data.QUESTIONS.length;
            const selectedKey = state.answers[q.id] || null;
            const answeredCount = data.QUESTIONS.filter(item => Boolean(state.answers[item.id])).length;
            const progressPct = Math.round(((state.step + (selectedKey ? 1 : 0)) / total) * 100);
            const isLast = state.step === total - 1;
            const allDone = answeredCount === total;

            root.innerHTML = `
              <section class="dit-quiz-card" aria-labelledby="dit-q-heading">
                <div class="dit-progress-top">
                  <span class="dit-part-badge">Part ${q.part} of 4 · ${esc(q.partTitle)}</span>
                  <span class="dit-counter">Question ${state.step + 1} of ${total}</span>
                </div>
                <div class="dit-bar-track" role="progressbar" aria-valuenow="${progressPct}" aria-valuemin="0" aria-valuemax="100" aria-label="Assessment progress">
                  <div class="dit-bar-fill" style="width:${progressPct}%"></div>
                </div>
                <div class="dit-dots" aria-label="Jump to answered questions">
                  ${data.QUESTIONS.map((item, idx) => {
                      const isAns = Boolean(state.answers[item.id]);
                      const isCur = idx === state.step;
                      const maxReach = Math.min(total - 1, answeredCount);
                      const disabled = idx > maxReach && !isAns && !isCur;
                      return `<button type="button" class="dit-dot${isCur ? ' current' : (isAns ? ' answered' : '')}" data-action="jump-step" data-step="${idx}" aria-label="Question ${idx + 1}" ${isCur ? 'aria-current="step"' : ''} ${disabled ? 'disabled' : ''}>${idx + 1}</button>`;
                  }).join('')}
                </div>

                <h1 class="dit-q-title" id="dit-q-heading">${state.step + 1}. ${esc(q.prompt)}</h1>

                <div class="dit-options" role="radiogroup" aria-labelledby="dit-q-heading">
                  ${q.options.map((opt, idx) => {
                      const isSel = selectedKey === opt.key;
                      return `
                        <button type="button" class="dit-opt${isSel ? ' selected' : ''}" role="radio" aria-checked="${isSel ? 'true' : 'false'}" data-action="pick-option" data-qid="${esc(q.id)}" data-key="${esc(opt.key)}" data-idx="${idx}">
                          <span class="dit-opt-key">${esc(opt.key)}</span>
                          <span class="dit-opt-text">${esc(opt.text)}</span>
                        </button>
                      `;
                  }).join('')}
                </div>

                <div class="dit-quiz-foot">
                  <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" data-action="prev-step">
                    ${state.step === 0 ? '← Back to Start' : '← Previous'}
                  </button>
                  <span class="dit-kbd-hint">Tip: press A–${q.options[q.options.length - 1].key} or 1–${q.options.length}</span>
                  ${isLast ? `
                    <button type="button" class="dit-btn dit-btn-primary dit-btn-sm" data-action="finish-quiz" ${allDone ? '' : 'disabled'}>
                      See My Domain &amp; Free Plan →
                    </button>
                  ` : `
                    <button type="button" class="dit-btn dit-btn-primary dit-btn-sm" data-action="next-step" ${selectedKey ? '' : 'disabled'}>
                      Next →
                    </button>
                  `}
                </div>
              </section>

              <div class="dit-quiz-skip-bar">
                <span>Already have a target domain in mind?</span>
                <button type="button" class="dit-inline-link" data-action="open-directory">Skip test &amp; pick your target domain →</button>
              </div>
            `;
        }

        function renderDomainPlanSections(dom, stageInfo, isFromTest, result) {
            const formats = ['All', 'Free Course', 'Free Simulation', 'Official Portal', 'Free Lectures'];
            const availableFormats = formats.filter(fmt => fmt === 'All' || dom.courses.some(c => c.format === fmt));
            if (!availableFormats.includes(state.courseFilter)) state.courseFilter = 'All';
            const visibleCourses = state.courseFilter === 'All'
                ? dom.courses
                : dom.courses.filter(c => c.format === state.courseFilter);

            const ticks = state.sprintTicks[dom.id] || {};
            const doneCount = dom.sprint.filter((_, idx) => Boolean(ticks[idx])).length;
            const backupDom = data.DOMAINS.find(d => d.id === dom.backupId);

            return `
              ${renderRealityCheckSection(dom, isFromTest)}

              ${renderFresherBanner(dom)}

              <section class="dit-section" aria-labelledby="dit-snapshot-h">
                <div class="dit-section-head">
                  <div>
                    <h2 id="dit-snapshot-h">Inside ${esc(dom.name)}</h2>
                    <p class="dit-section-lead">Monday-morning reality, recruiters and your smart adjacent backup.</p>
                  </div>
                  ${backupDom ? `
                    <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm dit-no-print" data-action="${isFromTest ? 'select-domain' : 'skip-to-domain'}" data-domain="${esc(backupDom.id)}">
                      Natural Backup: ${esc(backupDom.shortName)} →
                    </button>
                  ` : ''}
                </div>
                <div class="dit-snapshot-grid">
                  <div class="dit-snapshot-card">
                    <h3>What You Actually Do</h3>
                    <ul>
                      ${dom.mondayWork.map(line => `<li>${esc(line)}</li>`).join('')}
                    </ul>
                  </div>
                  <div class="dit-snapshot-card">
                    <h3>Who Hires &amp; Entry Titles</h3>
                    <p>${esc(dom.whoHires)}</p>
                    <div class="dit-tags">
                      ${dom.entryTitles.map(t => `<span class="dit-tag">${esc(t)}</span>`).join('')}
                    </div>
                  </div>
                </div>
                ${backupDom ? `
                  <div class="dit-tip-banner dit-tip-brand">
                    <strong>Ek Domain, Ek Backup (${esc(dom.shortName)} + ${esc(backupDom.shortName)}):</strong> ${esc(dom.backupWhy)}
                  </div>
                ` : ''}
              </section>

              <section class="dit-section" aria-labelledby="dit-areas-h">
                <div class="dit-section-head">
                  <div>
                    <h2 id="dit-areas-h">Free Upskilling Areas for ${esc(dom.shortName)}</h2>
                    <p class="dit-section-lead">Learn in this order — each skill includes one free proof-of-work project to show recruiters.</p>
                  </div>
                </div>
                <div class="dit-areas-grid">
                  ${dom.upskillingAreas.map(area => {
                      const cls = area.priority === 'Start First' ? 'dit-badge-start'
                          : area.priority === 'Core Skill' ? 'dit-badge-core' : 'dit-badge-edge';
                      return `
                        <article class="dit-area-card">
                          <div class="dit-area-top">
                            <span class="dit-badge ${cls}">${esc(area.priority)}</span>
                            <span class="dit-hours">Est. ${esc(area.hours)}</span>
                          </div>
                          <h3>${esc(area.title)}</h3>
                          <p class="dit-area-why">${esc(area.why)}</p>
                          <div class="dit-project-box">
                            <strong>Free Mini-Project:</strong> ${esc(area.project)}
                          </div>
                        </article>
                      `;
                  }).join('')}
                </div>
              </section>

              <section class="dit-section" aria-labelledby="dit-courses-h">
                <div class="dit-section-head">
                  <div>
                    <h2 id="dit-courses-h">Verified 100% Free Courses &amp; Simulations</h2>
                    <p class="dit-section-lead">Test your interest with free, high-signal resources before paying for any paid bootcamp.</p>
                  </div>
                  <span class="dit-badge dit-badge-free">${dom.courses.length} Free Resources</span>
                </div>

                <div class="dit-filter-bar" role="group" aria-label="Filter free courses by format">
                  ${availableFormats.map(fmt => `
                    <button type="button" class="dit-filter-chip" data-action="filter-courses" data-format="${esc(fmt)}" aria-pressed="${state.courseFilter === fmt ? 'true' : 'false'}">${esc(fmt)}</button>
                  `).join('')}
                </div>

                <div class="dit-courses-grid">
                  ${visibleCourses.map(c => `
                    <article class="dit-course-card">
                      <div class="dit-course-badges">
                        <span class="dit-badge dit-badge-free">100% Free</span>
                        <span class="dit-badge dit-badge-core">${esc(c.format)}</span>
                        ${c.certificate ? '<span class="dit-badge dit-badge-edge">Free Certificate</span>' : ''}
                      </div>
                      <h3>${esc(c.title)}</h3>
                      <div class="dit-course-meta">${esc(c.provider)} · ${esc(c.duration)}</div>
                      <p class="dit-course-desc">${esc(c.whatYouLearn)}</p>
                      <a class="dit-course-link" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">
                        Start Free Resource ↗
                      </a>
                    </article>
                  `).join('')}
                </div>

                <div class="dit-tip-banner">
                  <strong>CV &amp; Interview Tip:</strong> ${esc(dom.cvTip)}
                </div>
              </section>

              <section class="dit-section" aria-labelledby="dit-sprint-h">
                <div class="dit-section-head">
                  <div>
                    <h2 id="dit-sprint-h">Your 4-Week Free Upskilling Checklist</h2>
                    <p class="dit-section-lead">Tick off each week as you go — your progress saves automatically on this device.</p>
                  </div>
                  <div class="dit-sprint-progress" aria-live="polite">${doneCount} / ${dom.sprint.length} done</div>
                </div>
                <div class="dit-sprint-list">
                  ${dom.sprint.map((stepText, idx) => {
                      const isDone = Boolean(ticks[idx]);
                      return `
                        <label class="dit-sprint-item${isDone ? ' checked' : ''}">
                          <input type="checkbox" data-action="toggle-sprint" data-domain="${esc(dom.id)}" data-idx="${idx}" ${isDone ? 'checked' : ''}>
                          <span>${esc(stepText)}</span>
                        </label>
                      `;
                  }).join('')}
                </div>
              </section>

              <section class="dit-section" aria-labelledby="dit-univ-h">
                <div class="dit-section-head">
                  <div>
                    <h2 id="dit-univ-h">Universal Free Skills Every CA Needs</h2>
                    <p class="dit-section-lead">Add these free foundational modules alongside any domain above.</p>
                  </div>
                </div>
                <div class="dit-courses-grid">
                  ${data.UNIVERSAL_FREE_COURSES.map(c => `
                    <article class="dit-course-card">
                      <div class="dit-course-badges">
                        <span class="dit-badge dit-badge-free">${esc(c.skill)}</span>
                        <span class="dit-badge dit-badge-core">${esc(c.format)}</span>
                        ${c.certificate ? '<span class="dit-badge dit-badge-edge">Free Certificate</span>' : ''}
                      </div>
                      <h3>${esc(c.title)}</h3>
                      <div class="dit-course-meta">${esc(c.provider)} · ${esc(c.duration)}</div>
                      <p class="dit-course-desc">${esc(c.takeaway)}</p>
                      <a class="dit-course-link" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">
                        Open Free Course ↗
                      </a>
                    </article>
                  `).join('')}
                </div>
              </section>

              <section class="dit-section dit-no-print" aria-labelledby="dit-msc-tools-h">
                <div class="dit-section-head">
                  <div>
                    <h2 id="dit-msc-tools-h">Next Free Steps on My Student Club</h2>
                    <p class="dit-section-lead">Turn your upskilling into real interview shortlists.</p>
                  </div>
                </div>
                <div class="dit-tools-grid">
                  <a class="dit-tool-link" href="/ca-resource">
                    <strong>Company-Specific Interview Questions</strong>
                    <span>Check exact questions asked by Big 4s, banks and corporates on MSC CA Resource.</span>
                    <em>Open CA Resource →</em>
                  </a>
                  <a class="dit-tool-link" href="/cv-builder/">
                    <strong>Free AI CV Builder</strong>
                    <span>Add your upskilling projects and simulations cleanly into a one-page CA resume.</span>
                    <em>Build My CV →</em>
                  </a>
                  <a class="dit-tool-link" href="/cv-reviewer/">
                    <strong>Free AI CV Reviewer</strong>
                    <span>Upload your updated CV and get an instant recruiter-style review before applying.</span>
                    <em>Review My CV →</em>
                  </a>
                  <a class="dit-tool-link" href="${esc(stageInfo.resourceUrl)}">
                    <strong>${esc(stageInfo.resourceLabel)}</strong>
                    <span>Templates, roadmaps, application mails and hiring company lists for ${esc(stageInfo.short)}.</span>
                    <em>Open Free Toolkit →</em>
                  </a>
                </div>
              </section>

              <div class="dit-program-band dit-no-print">
                <div>
                  <h3>Want live mentorship, domain booklets &amp; recruiter outreach?</h3>
                  <p>Explore the ${esc(stageInfo.programLabel)} once you have locked your domain with the free plan above.</p>
                </div>
                <div class="dit-actions">
                  <a class="dit-btn dit-btn-primary dit-btn-sm" href="${esc(stageInfo.programUrl)}">Explore ${esc(stageInfo.programLabel)} →</a>
                  <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" data-action="open-directory">Explore All 10 Domains</button>
                </div>
              </div>

              <p class="dit-signoff">Hojayega.</p>
            `;
        }

        function renderResults() {
            const result = engine.scoreAssessment(state.answers, state.stage, data);
            if (!state.activeDomainId || !result.scoreById[state.activeDomainId]) {
                state.activeDomainId = result.primary.id;
            }
            const activeScore = result.scoreById[state.activeDomainId];
            const dom = activeScore.domain;
            const stageInfo = result.stageInfo;
            const rankIdx = result.ranked.findIndex(r => r.id === dom.id);
            const rankLabel = rankIdx === 0 ? 'Your #1 Domain Interest Match'
                : rankIdx === 1 ? 'Your #2 Strong Backup Match'
                : rankIdx === 2 ? 'Your #3 Explore Match'
                : `Exploring Domain (#${rankIdx + 1} Match)`;
            const comparison = engine.compareDomains(result.primary.id, result.secondary.id, data);

            root.innerHTML = `
              <div class="dit-toolbar dit-no-print">
                <div class="dit-toolbar-group">
                  <label for="dit-stage-switch" class="dit-counter">Stage:</label>
                  <select id="dit-stage-switch" class="dit-stage-select" data-action="change-stage">
                    ${data.STAGES.map(s => `<option value="${esc(s.id)}" ${state.stage === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
                  </select>
                </div>
                <div class="dit-toolbar-group">
                  <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" data-action="copy-link">Copy Result Link</button>
                  <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" data-action="share-whatsapp">Share on WhatsApp</button>
                  <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" data-action="print-plan">Save / Print PDF</button>
                  <button type="button" class="dit-btn dit-btn-ghost dit-btn-sm" data-action="retake-quiz">Retake Test</button>
                </div>
              </div>

              <section class="dit-result-hero" aria-labelledby="dit-res-title">
                <div class="dit-result-hero-top">
                  <div>
                    <div class="dit-result-kicker">${esc(rankLabel)}</div>
                    <h1 id="dit-res-title">${esc(dom.name)}</h1>
                    <p class="dit-result-tagline">${esc(dom.tagline)}</p>
                  </div>
                  <div class="dit-match-badge">
                    <div class="dit-match-pct">${activeScore.pct}%</div>
                    <div class="dit-match-sub">Interest Match</div>
                  </div>
                </div>

                ${renderPrefButtons(dom.id)}

                ${activeScore.reasons.length ? `
                  <div class="dit-why-box">
                    <h2>Why your answers pointed here</h2>
                    <ul class="dit-why-list">
                      ${activeScore.reasons.map(r => `<li>Because ${esc(r)}.</li>`).join('')}
                    </ul>
                  </div>
                ` : ''}

                ${renderWorkRhythm(dom)}

                <div class="dit-stage-next">
                  <strong>Next move for ${esc(stageInfo.short)}:</strong> ${esc(dom.stageNext[state.stage] || dom.stageNext.inter)}
                </div>
              </section>

              <div class="dit-summary-grid">
                <section class="dit-panel" aria-labelledby="dit-top3-h">
                  <div class="dit-panel-head">
                    <div>
                      <h2 id="dit-top3-h">Your Top 3 CA Domains</h2>
                      <p class="dit-panel-sub">Tap any domain to switch your reality check &amp; free upskilling plan below.</p>
                    </div>
                    <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm dit-no-print" data-action="toggle-compare" aria-expanded="${state.showCompare ? 'true' : 'false'}">
                      ${state.showCompare ? 'Hide Compare' : 'Compare #1 vs #2'}
                    </button>
                  </div>
                  <div class="dit-top3-list">
                    ${result.top3.map((item, i) => {
                        const lbl = i === 0 ? '#1 Primary' : i === 1 ? '#2 Backup' : '#3 Explore';
                        return `
                          <button type="button" class="dit-top3-btn" data-action="select-domain" data-domain="${esc(item.id)}" aria-pressed="${state.activeDomainId === item.id ? 'true' : 'false'}">
                            <span class="dit-rank-tag">${lbl}</span>
                            <span>
                              <span class="dit-top3-name">${esc(item.domain.name)}</span>
                              <span class="dit-top3-meta">${esc(item.domain.upskillingAreas[0].title)} · ${item.domain.courses.length} free courses</span>
                            </span>
                            <span class="dit-top3-pct">${item.pct}%</span>
                          </button>
                        `;
                    }).join('')}
                  </div>
                </section>

                <section class="dit-panel" aria-labelledby="dit-cluster-h">
                  <div class="dit-panel-head">
                    <div>
                      <h2 id="dit-cluster-h">Your 5-Cluster Interest Map</h2>
                      <p class="dit-panel-sub">Where your natural CA strengths lean across all tracks.</p>
                    </div>
                  </div>
                  <div class="dit-clusters">
                    ${result.clusters.map(cl => `
                      <div class="dit-cluster-row">
                        <div class="dit-cluster-top">
                          <span>${esc(cl.name)}</span>
                          <span>${cl.pct}%</span>
                        </div>
                        <div class="dit-cluster-track">
                          <div class="dit-cluster-fill" style="width:${Math.max(4, cl.pct)}%;background:${esc(cl.color)}"></div>
                        </div>
                      </div>
                    `).join('')}
                  </div>
                </section>
              </div>

              ${state.showCompare && comparison ? `
                <section class="dit-panel dit-compare" aria-labelledby="dit-cmp-h">
                  <div class="dit-panel-head">
                    <h2 id="dit-cmp-h">Side-by-Side: ${esc(comparison.a.shortName)} vs ${esc(comparison.b.shortName)}</h2>
                  </div>
                  <table class="dit-compare-table">
                    <thead>
                      <tr>
                        <th>Factor</th>
                        <th>#1 · ${esc(comparison.a.name)}</th>
                        <th>#2 · ${esc(comparison.b.name)}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th>Core Work</th>
                        <td>${esc(comparison.a.tagline)}</td>
                        <td>${esc(comparison.b.tagline)}</td>
                      </tr>
                      <tr>
                        <th>Who Hires</th>
                        <td>${esc(comparison.a.whoHires)}</td>
                        <td>${esc(comparison.b.whoHires)}</td>
                      </tr>
                      <tr>
                        <th>Start First (Free)</th>
                        <td>${esc(comparison.a.upskillingAreas.slice(0, 2).map(x => x.title).join(' · '))}</td>
                        <td>${esc(comparison.b.upskillingAreas.slice(0, 2).map(x => x.title).join(' · '))}</td>
                      </tr>
                      <tr>
                        <th>Top Free Course</th>
                        <td>${esc(comparison.a.courses[0].title)} (${esc(comparison.a.courses[0].provider)})</td>
                        <td>${esc(comparison.b.courses[0].title)} (${esc(comparison.b.courses[0].provider)})</td>
                      </tr>
                    </tbody>
                  </table>
                  <p class="dit-compare-note">${esc(comparison.overlapNote)}</p>
                </section>
              ` : ''}

              ${renderDomainPlanSections(dom, stageInfo, true, result)}
            `;
        }

        function renderExploreDomain() {
            const dom = data.DOMAINS.find(d => d.id === state.activeDomainId) || data.DOMAINS[0];
            const stageInfo = data.STAGES.find(s => s.id === state.stage) || data.STAGES[0];
            const hasSaved = hasCompletedSavedTest();

            root.innerHTML = `
              <div class="dit-toolbar dit-no-print">
                <div class="dit-toolbar-group">
                  <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" data-action="open-directory">← All 10 Domains</button>
                  <select id="dit-stage-switch" class="dit-stage-select" data-action="change-stage" aria-label="Select CA stage">
                    ${data.STAGES.map(s => `<option value="${esc(s.id)}" ${state.stage === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}
                  </select>
                </div>
                <div class="dit-toolbar-group">
                  <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" data-action="copy-domain-link" data-domain="${esc(dom.id)}">Copy Link</button>
                  <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" data-action="print-plan">Save / Print PDF</button>
                  ${hasSaved ? `<button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" data-action="open-saved-results">My Test Results</button>` : ''}
                  <button type="button" class="dit-btn dit-btn-primary dit-btn-sm" data-action="start-quiz">Take 2-Min Interest Test →</button>
                </div>
              </div>

              <div class="dit-switcher-bar dit-no-print" aria-label="Switch target domain">
                <span class="dit-switcher-label">Target Domain:</span>
                <div class="dit-switcher-pills">
                  ${data.DOMAINS.map(item => {
                      const isCur = item.id === dom.id;
                      const pref = state.domainPrefs[item.id];
                      const mark = pref === 'like' ? '✓ ' : (pref === 'dislike' ? '✕ ' : '');
                      const prefCls = pref === 'like' ? ' pref-like' : (pref === 'dislike' ? ' pref-dislike' : '');
                      return `
                        <button type="button" class="dit-switcher-pill${isCur ? ' current' : ''}${prefCls}" data-action="skip-to-domain" data-domain="${esc(item.id)}" aria-pressed="${isCur ? 'true' : 'false'}">
                          ${mark}${esc(item.shortName)}
                        </button>
                      `;
                  }).join('')}
                </div>
              </div>

              ${renderPrefSummaryBar()}

              <section class="dit-result-hero" aria-labelledby="dit-exp-title">
                <div class="dit-result-hero-top">
                  <div>
                    <div class="dit-result-kicker">${state.enteredViaSkip ? 'Target Domain Reality Check · Skipped Test' : 'Target Domain Explorer · Free Upskilling Guide'}</div>
                    <h1 id="dit-exp-title">${esc(dom.name)}</h1>
                    <p class="dit-result-tagline">${esc(dom.tagline)}</p>
                  </div>
                </div>
                ${renderPrefButtons(dom.id)}
                ${renderWorkRhythm(dom)}
                <div class="dit-stage-next">
                  <strong>Next move for ${esc(stageInfo.short)}:</strong> ${esc(dom.stageNext[state.stage] || dom.stageNext.inter)}
                </div>
              </section>

              ${renderDomainPlanSections(dom, stageInfo, false, null)}
            `;

            const pillsEl = root.querySelector('.dit-switcher-pills');
            const curPill = pillsEl && pillsEl.querySelector('.dit-switcher-pill.current');
            if (pillsEl && curPill && pillsEl.scrollWidth > pillsEl.clientWidth) {
                pillsEl.scrollLeft = Math.max(0, curPill.offsetLeft - Math.round((pillsEl.clientWidth - curPill.offsetWidth) / 2));
            }
        }

        function renderDirectory() {
            const q = state.dirQuery.trim().toLowerCase();
            const filtered = data.DOMAINS.filter(dom => {
                if (state.dirCluster !== 'all' && dom.cluster !== state.dirCluster) return false;
                if (!q) return true;
                const hay = [
                    dom.name, dom.tagline, dom.whoHires,
                    ...(dom.likes || []),
                    ...(dom.dislikes || []),
                    ...dom.entryTitles,
                    ...dom.upskillingAreas.map(a => a.title),
                    ...dom.courses.map(c => c.title + ' ' + c.provider)
                ].join(' ').toLowerCase();
                return hay.includes(q);
            });

            root.innerHTML = `
              <section class="dit-section" aria-labelledby="dit-dir-h">
                <div class="dit-section-head">
                  <div>
                    <span class="dit-eyebrow" style="margin-bottom:8px;">Skip the Test · Direct Target Domain Picker</span>
                    <h1 id="dit-dir-h" style="margin:0;font-size:clamp(1.4rem,3vw,1.9rem);color:var(--dit-ink);font-weight:800;">Pick Your Target CA Domain</h1>
                    <p class="dit-section-lead">Select any domain to figure out what you’ll genuinely like, what might drain you, and unlock its 100% free upskilling plan.</p>
                  </div>
                  <div class="dit-actions">
                    <button type="button" class="dit-btn dit-btn-ghost dit-btn-sm" data-action="go-landing">← Back to Start</button>
                    ${hasCompletedSavedTest() ? `<button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" data-action="open-saved-results">My Test Results</button>` : ''}
                    <button type="button" class="dit-btn dit-btn-primary dit-btn-sm" data-action="start-quiz">Take 12-Question Test →</button>
                  </div>
                </div>

                ${renderPrefSummaryBar()}

                <div class="dit-dir-controls">
                  <input type="search" id="dit-dir-search" class="dit-search-input" placeholder="Search domain, skill or free course (e.g. Power BI, GST, Valuation, SAP)" value="${esc(state.dirQuery)}" aria-label="Search domains and free courses">
                </div>

                <div class="dit-filter-bar" role="group" aria-label="Filter domains by career cluster">
                  <button type="button" class="dit-filter-chip" data-action="filter-dir-cluster" data-cluster="all" aria-pressed="${state.dirCluster === 'all' ? 'true' : 'false'}">All Clusters (10)</button>
                  ${data.CLUSTERS.map(cl => `
                    <button type="button" class="dit-filter-chip" data-action="filter-dir-cluster" data-cluster="${esc(cl.id)}" aria-pressed="${state.dirCluster === cl.id ? 'true' : 'false'}">${esc(cl.name)}</button>
                  `).join('')}
                </div>

                <div class="dit-dir-grid">
                  ${filtered.length ? filtered.map(dom => {
                      const pref = state.domainPrefs[dom.id];
                      const ratings = state.realityRatings[dom.id] || {};
                      const rc = engine.scoreRealityCheck(dom.id, ratings, data);
                      return `
                        <article class="dit-dir-card${pref ? ' dit-dir-pref-' + pref : ''}">
                          <div class="dit-course-badges">
                            <span class="dit-badge dit-badge-free">${dom.courses.length} Free Courses</span>
                            <span class="dit-badge dit-badge-core">${dom.upskillingAreas.length} Skill Areas</span>
                            ${pref === 'like' ? '<span class="dit-badge dit-badge-free">✓ Shortlisted</span>' : ''}
                            ${pref === 'dislike' ? '<span class="dit-badge dit-badge-warn">✕ Not for Me</span>' : ''}
                            ${rc && rc.ratedCount > 0 ? `<span class="dit-badge dit-badge-start">${rc.fitPct}% Reality Fit</span>` : ''}
                          </div>
                          <h3>${esc(dom.name)}</h3>
                          <p>${esc(dom.tagline)}</p>
                          ${(dom.likes && dom.likes[0]) || (dom.dislikes && dom.dislikes[0]) ? `
                            <div class="dit-dir-peek">
                              ${dom.likes && dom.likes[0] ? `<div class="dit-peek-like"><strong>Like:</strong> ${esc(dom.likes[0])}</div>` : ''}
                              ${dom.dislikes && dom.dislikes[0] ? `<div class="dit-peek-dislike"><strong>Watch out:</strong> ${esc(dom.dislikes[0])}</div>` : ''}
                            </div>
                          ` : ''}
                          <button type="button" class="dit-btn dit-btn-secondary dit-btn-sm" style="margin-top:auto;" data-action="explore-domain" data-domain="${esc(dom.id)}">
                            Check Likes, Dislikes &amp; Free Plan →
                          </button>
                        </article>
                      `;
                  }).join('') : '<p class="dit-section-lead">No domains match that search. Try clearing the search box.</p>'}
                </div>
              </section>

              ${renderFresherBanner(null)}
            `;
        }

        function render() {
            clearTimeout(state.autoTimer);
            if (state.view === 'landing') renderLanding();
            else if (state.view === 'quiz') renderQuiz();
            else if (state.view === 'results') renderResults();
            else if (state.view === 'explore-domain') renderExploreDomain();
            else if (state.view === 'directory') renderDirectory();
        }

        root.addEventListener('click', event => {
            const btn = event.target.closest('[data-action]');
            if (!btn) return;
            const action = btn.getAttribute('data-action');

            if (action === 'go-landing') {
                state.view = 'landing';
                clearUrlParams();
                render();
                scrollTopSmooth();
                return;
            }
            if (action === 'pick-stage') {
                state.stage = engine.normalizeStage(btn.getAttribute('data-stage'), data);
                persist();
                render();
                return;
            }
            if (action === 'start-quiz') {
                const firstUnanswered = data.QUESTIONS.findIndex(q => !state.answers[q.id]);
                state.step = firstUnanswered === -1 ? 0 : firstUnanswered;
                if (firstUnanswered === -1) state.answers = {};
                state.enteredViaSkip = false;
                state.view = 'quiz';
                render();
                scrollTopSmooth();
                return;
            }
            if (action === 'open-saved-results') {
                state.view = 'results';
                state.activeDomainId = null;
                state.enteredViaSkip = false;
                updateHashForResults();
                render();
                scrollTopSmooth();
                return;
            }
            if (action === 'open-directory') {
                state.view = 'directory';
                clearUrlParams();
                render();
                scrollTopSmooth();
                return;
            }
            if (action === 'explore-domain' || action === 'skip-to-domain') {
                const domId = btn.getAttribute('data-domain');
                if (!data.DOMAINS.some(d => d.id === domId)) return;
                state.activeDomainId = domId;
                state.courseFilter = 'All';
                state.enteredViaSkip = true;
                state.view = 'explore-domain';
                updateUrlForDomain(domId);
                render();
                scrollTopSmooth();
                return;
            }
            if (action === 'rate-reality') {
                const domId = btn.getAttribute('data-domain');
                const checkId = btn.getAttribute('data-check');
                const val = btn.getAttribute('data-val');
                if (!domId || !checkId || (val !== 'like' && val !== 'dislike')) return;
                if (!isPlainObj(state.realityRatings[domId])) state.realityRatings[domId] = {};
                if (state.realityRatings[domId][checkId] === val) {
                    delete state.realityRatings[domId][checkId];
                } else {
                    state.realityRatings[domId][checkId] = val;
                }
                persist();
                render();
                const refocused = root.querySelector(`[data-action="rate-reality"][data-check="${checkId}"][data-val="${val}"]`);
                if (refocused) refocused.focus({ preventScroll: true });
                return;
            }
            if (action === 'reset-reality') {
                const domId = btn.getAttribute('data-domain');
                if (domId && state.realityRatings[domId]) {
                    delete state.realityRatings[domId];
                    persist();
                    render();
                    showToast('Reality check cleared');
                }
                return;
            }
            if (action === 'set-domain-pref') {
                const domId = btn.getAttribute('data-domain');
                const pref = btn.getAttribute('data-pref');
                if (!domId || (pref !== 'like' && pref !== 'dislike')) return;
                const dom = data.DOMAINS.find(d => d.id === domId);
                if (state.domainPrefs[domId] === pref) {
                    delete state.domainPrefs[domId];
                    showToast('Selection cleared');
                } else {
                    state.domainPrefs[domId] = pref;
                    showToast(pref === 'like'
                        ? `${dom ? dom.shortName : 'Domain'} added to your shortlist`
                        : `${dom ? dom.shortName : 'Domain'} marked as Not for Me`);
                }
                persist();
                render();
                const refocused = root.querySelector(`[data-action="set-domain-pref"][data-domain="${domId}"][data-pref="${pref}"]`);
                if (refocused) refocused.focus({ preventScroll: true });
                return;
            }
            if (action === 'pick-option') {
                const qid = btn.getAttribute('data-qid');
                const key = btn.getAttribute('data-key');
                const wasAnswered = Boolean(state.answers[qid]);
                state.answers[qid] = key;
                persist();
                const isLast = state.step === data.QUESTIONS.length - 1;
                render();
                if (!wasAnswered && !isLast) {
                    state.autoTimer = setTimeout(() => {
                        state.step += 1;
                        render();
                    }, 210);
                }
                return;
            }
            if (action === 'prev-step') {
                clearTimeout(state.autoTimer);
                if (state.step === 0) state.view = 'landing';
                else state.step -= 1;
                render();
                return;
            }
            if (action === 'next-step') {
                clearTimeout(state.autoTimer);
                if (state.step < data.QUESTIONS.length - 1) {
                    state.step += 1;
                    render();
                }
                return;
            }
            if (action === 'jump-step') {
                clearTimeout(state.autoTimer);
                const idx = Number(btn.getAttribute('data-step'));
                if (Number.isInteger(idx) && idx >= 0 && idx < data.QUESTIONS.length) {
                    state.step = idx;
                    render();
                }
                return;
            }
            if (action === 'finish-quiz') {
                if (!hasCompletedSavedTest()) return;
                state.view = 'results';
                state.activeDomainId = null;
                state.enteredViaSkip = false;
                state.courseFilter = 'All';
                state.showCompare = false;
                updateHashForResults();
                render();
                scrollTopSmooth();
                return;
            }
            if (action === 'select-domain') {
                state.activeDomainId = btn.getAttribute('data-domain');
                state.courseFilter = 'All';
                render();
                scrollTopSmooth();
                return;
            }
            if (action === 'toggle-compare') {
                state.showCompare = !state.showCompare;
                render();
                return;
            }
            if (action === 'filter-courses') {
                state.courseFilter = btn.getAttribute('data-format') || 'All';
                render();
                return;
            }
            if (action === 'filter-dir-cluster') {
                state.dirCluster = btn.getAttribute('data-cluster') || 'all';
                render();
                return;
            }
            if (action === 'retake-quiz') {
                state.answers = {};
                state.step = 0;
                state.activeDomainId = null;
                state.enteredViaSkip = false;
                state.showCompare = false;
                state.view = 'quiz';
                persist();
                render();
                scrollTopSmooth();
                return;
            }
            if (action === 'copy-link') {
                const url = getShareUrl();
                if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
                    global.navigator.clipboard.writeText(url).then(() => showToast('Result link copied!')).catch(() => showToast('Copy from address bar'));
                } else {
                    showToast('Link ready in address bar');
                }
                return;
            }
            if (action === 'copy-domain-link') {
                const domId = btn.getAttribute('data-domain') || state.activeDomainId;
                const url = getDomainShareUrl(domId);
                if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
                    global.navigator.clipboard.writeText(url).then(() => showToast('Target domain link copied!')).catch(() => showToast('Copy from address bar'));
                } else {
                    showToast('Link ready in address bar');
                }
                return;
            }
            if (action === 'share-whatsapp') {
                const res = engine.scoreAssessment(state.answers, state.stage, data);
                const url = getShareUrl();
                const text = `My CA Domain Interest Match on My Student Club: ${res.primary.domain.name} (${res.primary.pct}% match, Backup: ${res.secondary.domain.shortName}). Check your domain + free courses here: ${url}`;
                global.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener,noreferrer');
                return;
            }
            if (action === 'print-plan') {
                if (typeof global.print === 'function') global.print();
            }
        });

        root.addEventListener('change', event => {
            const target = event.target;
            const action = target && target.getAttribute('data-action');
            if (action === 'change-stage') {
                state.stage = engine.normalizeStage(target.value, data);
                persist();
                if (state.view === 'results') updateHashForResults();
                render();
            } else if (action === 'toggle-sprint') {
                const domId = target.getAttribute('data-domain');
                const idx = Number(target.getAttribute('data-idx'));
                if (!state.sprintTicks[domId]) state.sprintTicks[domId] = {};
                state.sprintTicks[domId][idx] = Boolean(target.checked);
                persist();
                render();
            }
        });

        root.addEventListener('input', event => {
            if (event.target && event.target.id === 'dit-dir-search') {
                state.dirQuery = event.target.value;
                const pos = event.target.selectionStart;
                render();
                const restored = document.getElementById('dit-dir-search');
                if (restored) {
                    restored.focus();
                    if (typeof pos === 'number') restored.setSelectionRange(pos, pos);
                }
            }
        });

        document.addEventListener('keydown', event => {
            if (state.view !== 'quiz') return;
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            const tag = event.target && event.target.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

            const q = data.QUESTIONS[state.step];
            if (!q) return;
            const upper = String(event.key || '').toUpperCase();
            let chosen = null;
            if (/^[A-F]$/.test(upper)) {
                chosen = q.options.find(o => o.key === upper);
            } else if (/^[1-6]$/.test(upper)) {
                chosen = q.options[Number(upper) - 1];
            }
            if (chosen) {
                event.preventDefault();
                const btn = root.querySelector(`.dit-opt[data-key="${chosen.key}"]`);
                if (btn) btn.click();
                return;
            }
            if (event.key === 'ArrowLeft') {
                const prev = root.querySelector('[data-action="prev-step"]');
                if (prev) prev.click();
            } else if (event.key === 'ArrowRight' || event.key === 'Enter') {
                if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
                const next = root.querySelector('[data-action="next-step"], [data-action="finish-quiz"]');
                if (next && !next.disabled) next.click();
            }
        });

        render();
        return { state, render, getShareUrl, getDomainShareUrl };
    }

    const APP = { startApp };
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = APP;
    }
    global.MSCDomainInterestApp = APP;
})(typeof window !== 'undefined' ? window : globalThis);
