/**
 * MSC CA Fresher Program: Ask MSC · Placement Doubt & Answer Solver
 * (/msc-ca-fresher-program/placement-doubt-solver/)
 *
 * Fuzzy + synonym search over 160 mentor Q&As, 8 situation filters, 10 category tabs,
 * saved bookmarks synced via MSCArticleshipProgress (with device fallback), copy-answer,
 * related-question navigation, and deep links to matching LMS tools.
 *
 * Browser: window.MSCFresherDoubtSolver.start(). Node tests: require('./scripts/fresher-doubt-solver.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherDoubtSolver = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const TOOL_ID = 'fresher-doubt-solver';
    const DATA_URL = '/msc-ca-fresher-program/placement-doubt-solver/doubts-kb.json';
    const REL_DATA_URL = './doubts-kb.json';
    const FALLBACK_KEY = 'msc.fresher.doubt-solver.fallback';

    const POPULAR_QUERIES = [
        '4 attempts',
        'zero calls',
        'expected CTC',
        'dummy articleship',
        'EPF 3000',
        'ICAI campus consent',
        'Dubai visit visa',
        'WFH'
    ];

    // Bidirectional true-synonym groups (kept tight so searches stay laser-precise)
    const SYNONYM_GROUPS = [
        ['salary', 'ctc', 'inhand', 'package', 'pay', 'compensation', 'takehome'],
        ['negotiate', 'negotiation', 'hike', 'counteroffer'],
        ['epf', 'pf', 'provident', '3000', '25000'],
        ['dummy', 'small', 'weak', 'tier3', 'thin'],
        ['abroad', 'dubai', 'gulf', 'saudi', 'uae', 'riyadh', 'aed', 'dirham', 'overseas', 'foreign'],
        ['calls', 'shortlist', 'shortlisted', 'responses', 'unplaced', 'ghosted'],
        ['attempts', 'attempt', 'multiple', 'fail', 'failed'],
        ['wfh', 'remote', 'hybrid', 'married', 'women', 'maternity'],
        ['pwd', 'disability', 'diversity', 'returnship'],
        ['big4', 'ey', 'deloitte', 'kpmg', 'pwc', 'usi', 'gds', 'srbc', 'bsr', 'kgs'],
        ['campus', 'icai', 'consent', 'consents', 'centre', 'center', 'orientation', '66th'],
        ['bond', 'bonds', 'clawback', 'backout', 'renege'],
        ['notice', 'probation', 'relieving', 'bgv'],
        ['gst', 'idt', 'itc', 'gstr', 'rcm'],
        ['fpa', 'controllership', 'business-finance'],
        ['ib', 'investment-banking', 'buy-side', 'equity-research'],
        ['membership', 'form2', 'cop', 'prefix', 'ssp'],
        ['english', 'versant', 'communication', 'vernacular', 'pearson', 'amcat'],
        ['psychometric', 'shl', 'mettl', 'aon', 'sjt'],
        ['gd', 'extempore', 'group-discussion'],
        ['coldmail', 'automail', 'bcc', 'followup'],
        ['goldman', 'gs'],
        ['whiteoak', 'buy-side'],
        ['kroll', 'dcf', 'valuation'],
        ['wipro', 'gfl', 'cohorts'],
        ['rank', 'ranker', 'air', 'spike']
    ];

    // Secondary situation enrichment so multi-angle doubts also surface cleanly under related situations
    const SECONDARY_SITUATIONS = {
        'attempts': [
            'pre-one-group-left-or-fail', 'camp-recruiter-excel-backend', 'camp-zero-shortlists-recovery',
            'dom-big4-india-vs-global', 'tech-whiteoak-investment-prep', 'apply-sixty-apps-zero-calls',
            'camp-smaller-centre-strategy', 'off-dubai-job-hunt-visit-visa'
        ],
        'abroad-wfh': [
            'dom-transfer-pricing-ma-tax', 'dom-big4-india-vs-global', 'dom-internal-audit-vs-risk-it',
            'li-open-to-work-green-banner', 'li-boolean-post-search', 'dom-faas-cmaas-cfo-advisory',
            'hr-relocation-and-shift-timings', 'cv-age-photo-dob-address'
        ]
    };

    const STOP_WORDS = new Set([
        'a', 'an', 'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'to', 'of', 'in', 'on', 'for',
        'at', 'by', 'with', 'about', 'as', 'into', 'from', 'or', 'and', 'but', 'if', 'my', 'me', 'i',
        'we', 'you', 'your', 'our', 'they', 'their', 'it', 'its', 'this', 'that', 'these', 'those',
        'can', 'could', 'should', 'would', 'will', 'do', 'does', 'did', 'have', 'has', 'had', 'what',
        'when', 'where', 'which', 'who', 'whom', 'how', 'why', 'get', 'got', 'getting', 'give', 'take'
    ]);

    const SYN_MAP = (function buildSynMap() {
        const map = Object.create(null);
        SYNONYM_GROUPS.forEach(group => {
            group.forEach(word => {
                const k = word.toLowerCase();
                if (!map[k]) map[k] = new Set();
                group.forEach(other => {
                    const o = other.toLowerCase();
                    if (o !== k) map[k].add(o);
                });
            });
        });
        return map;
    })();

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    function normalizeText(str) {
        return String(str || '')
            .toLowerCase()
            .replace(/fp\s*&\s*a/g, 'fpa')
            .replace(/form\s+2\b/g, 'form2')
            .replace(/big\s+4\b/g, 'big4')
            .replace(/tier[\s-]+3\b/g, 'tier3')
            .replace(/in[\s-]+hand/g, 'inhand')
            .replace(/take[\s-]+home/g, 'takehome')
            .replace(/cold[\s-]+(?:e?mail)s?/g, 'coldmail')
            .replace(/follow[\s-]+ups?/g, 'followup')
            .replace(/back[\s-]+out/g, 'backout')
            .replace(/walk[\s-]+ins?/g, 'walkin')
            .replace(/ind\s+as/g, 'indas')
            .replace(/business\s+finance/g, 'business-finance')
            .replace(/investment\s+banking/g, 'investment-banking')
            .replace(/equity\s+research/g, 'equity-research')
            .replace(/group\s+discussion/g, 'group-discussion')
            .replace(/buy[\s-]+side/g, 'buy-side')
            .replace(/[^\w₹&+\-\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function hasToken(paddedText, tok) {
        if (!tok) return false;
        if (tok.length <= 3) {
            return paddedText.indexOf(' ' + tok + ' ') !== -1;
        }
        // Prefix-word match avoids matching 'mail' inside 'blackmail' while still matching 'attempt' -> 'attempts'
        return paddedText.indexOf(' ' + tok) !== -1;
    }

    function tokenize(str) {
        const norm = normalizeText(str);
        if (!norm) return [];
        const raw = norm.split(' ').filter(Boolean);
        const kept = raw.filter(t => t.length >= 2 && !STOP_WORDS.has(t));
        return kept.length ? kept : raw;
    }

    function levenshtein(a, b) {
        if (a === b) return 0;
        const la = a.length, lb = b.length;
        if (Math.abs(la - lb) > 2) return 3;
        const prev = new Array(lb + 1);
        const curr = new Array(lb + 1);
        for (let j = 0; j <= lb; j++) prev[j] = j;
        for (let i = 1; i <= la; i++) {
            curr[0] = i;
            let rowMin = i;
            for (let j = 1; j <= lb; j++) {
                const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
                curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
                if (curr[j] < rowMin) rowMin = curr[j];
            }
            if (rowMin > 2) return 3;
            for (let j = 0; j <= lb; j++) prev[j] = curr[j];
        }
        return prev[lb];
    }

    function buildIndex(doubts) {
        return (doubts || []).map(d => {
            const qNorm = normalizeText(d.question);
            const tagNorms = (d.tags || []).map(normalizeText);
            const tagsJoined = tagNorms.join(' ');
            const vNorm = normalizeText(d.verdict);
            const pNorm = normalizeText((d.playbook || []).join(' '));
            const tNorm = normalizeText((d.trap || '') + ' ' + (d.risk_note || ''));
            const qTokens = new Set(qNorm.split(' ').concat(tagsJoined.split(' ')).filter(Boolean));
            return {
                entry: d,
                qNorm,
                qPad: ' ' + qNorm + ' ',
                tagNorms,
                tagsJoined,
                tagsPad: ' ' + tagsJoined + ' ',
                vPad: ' ' + vNorm + ' ',
                pPad: ' ' + pNorm + ' ',
                tPad: ' ' + tNorm + ' ',
                qTokens: Array.from(qTokens)
            };
        });
    }

    function scoreItem(indexed, rawQuery, tokens) {
        const qNormFull = normalizeText(rawQuery);
        let score = 0;
        let matchedCount = 0;
        let matchedDirect = 0;

        if (qNormFull.length >= 3) {
            if (indexed.qNorm.includes(qNormFull)) score += 140;
            if (indexed.tagNorms.some(t => t === qNormFull)) score += 125;
            else if (indexed.tagsJoined.includes(qNormFull)) score += 75;
            if (indexed.vPad.includes(qNormFull)) score += 45;
        }

        for (let i = 0; i < tokens.length; i++) {
            const tok = tokens[i];
            let tokScore = 0;

            if (hasToken(indexed.qPad, tok)) tokScore += 42;
            if (indexed.tagNorms.some(t => t === tok)) tokScore += 40;
            else if (hasToken(indexed.tagsPad, tok)) tokScore += 28;
            if (hasToken(indexed.vPad, tok)) tokScore += 18;
            if (hasToken(indexed.pPad, tok)) tokScore += 8;
            if (hasToken(indexed.tPad, tok)) tokScore += 5;

            // Fuzzy typo tolerance on question & tag vocabulary
            if (tokScore === 0 && tok.length >= 4) {
                const maxDist = tok.length >= 7 ? 2 : 1;
                for (let j = 0; j < indexed.qTokens.length; j++) {
                    const vocab = indexed.qTokens[j];
                    if (vocab.length >= 4 && levenshtein(tok, vocab) <= maxDist) {
                        tokScore = 18;
                        break;
                    }
                }
            }

            if (tokScore > 0) {
                matchedCount++;
                matchedDirect++;
                score += tokScore;
            } else {
                // Synonym expansion fallback (word-boundary safe)
                const syns = SYN_MAP[tok];
                if (syns) {
                    let bestSyn = 0;
                    syns.forEach(s => {
                        if (hasToken(indexed.qPad, s)) bestSyn = Math.max(bestSyn, 16);
                        else if (hasToken(indexed.tagsPad, s)) bestSyn = Math.max(bestSyn, 15);
                        else if (hasToken(indexed.vPad, s)) bestSyn = Math.max(bestSyn, 8);
                    });
                    if (bestSyn > 0) {
                        matchedCount++;
                        score += bestSyn;
                    }
                }
            }
        }

        // Strongly reward matching ALL query tokens directly
        if (tokens.length > 1) {
            if (matchedDirect === tokens.length) score += 60;
            else if (matchedCount === tokens.length) score += 30;
            else if (matchedCount < Math.ceil(tokens.length * 0.5)) score = 0;
        }

        return score;
    }

    function matchesSituation(entry, sitId) {
        if (!sitId) return 1;
        if (entry.situation === sitId) return 2;
        const extras = SECONDARY_SITUATIONS[sitId];
        if (extras && extras.indexOf(entry.id) !== -1) return 1;
        return 0;
    }

    function filterDoubts(indexedList, opts) {
        const query = (opts && opts.query ? String(opts.query) : '').trim();
        const category = (opts && opts.category) || 'all';
        const situation = (opts && opts.situation) || '';
        const savedSet = (opts && opts.savedSet) || new Set();
        const tokens = query ? tokenize(query) : [];

        const out = [];
        for (let i = 0; i < indexedList.length; i++) {
            const idx = indexedList[i];
            const d = idx.entry;

            if (category === 'saved') {
                if (!savedSet.has(d.id)) continue;
            } else if (category !== 'all' && d.category !== category) {
                continue;
            }

            const sitRank = matchesSituation(d, situation);
            if (situation && sitRank === 0) continue;

            if (tokens.length > 0) {
                const sc = scoreItem(idx, query, tokens);
                if (sc <= 0) continue;
                out.push({ entry: d, score: sc + (sitRank === 2 ? 12 : 0), order: i });
            } else {
                out.push({ entry: d, score: sitRank * 100, order: i });
            }
        }

        out.sort((a, b) => (b.score - a.score) || (a.order - b.order));
        return out.map(x => x.entry);
    }

    function highlightQuestion(text, query) {
        const safe = esc(text);
        const q = String(query || '').trim();
        if (q.length < 2) return safe;
        const words = Array.from(new Set(
            q.toLowerCase().split(/\s+/).filter(w => w.length >= 3 && !STOP_WORDS.has(w))
        ));
        if (!words.length) return safe;
        const pattern = words
            .map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('|');
        try {
            return safe.replace(new RegExp('(' + pattern + ')', 'gi'), '<mark>$1</mark>');
        } catch (_) {
            return safe;
        }
    }

    function formatPlainAnswer(d) {
        const lines = [
            'Q: ' + d.question,
            '',
            'Verdict: ' + d.verdict,
            '',
            'Playbook:'
        ];
        (d.playbook || []).forEach((step, idx) => {
            lines.push((idx + 1) + '. ' + step);
        });
        lines.push('');
        lines.push('Trap to avoid: ' + d.trap);
        if (d.risk_note) {
            lines.push('');
            lines.push('Risk note: ' + d.risk_note);
        }
        return lines.join('\n');
    }

    // ---------------- Storage Adapter (MSCArticleshipProgress + device fallback) ----------------

    function createStore() {
        const defaults = { bookmarks: [] };
        try {
            if (root.MSCArticleshipProgress && typeof root.MSCArticleshipProgress.open === 'function') {
                return root.MSCArticleshipProgress.open(TOOL_ID, { defaults });
            }
        } catch (_) { /* fallback below */ }

        const mem = { data: { bookmarks: [] } };
        try {
            const storage = root.localStorage;
            const raw = storage && storage.getItem(FALLBACK_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && Array.isArray(parsed.bookmarks)) mem.data.bookmarks = parsed.bookmarks;
            }
        } catch (_) { /* ignore */ }

        return {
            get: () => ({ bookmarks: mem.data.bookmarks.slice() }),
            update(fn) {
                const next = fn({ bookmarks: mem.data.bookmarks.slice() }) || mem.data;
                mem.data = { bookmarks: Array.isArray(next.bookmarks) ? next.bookmarks.slice() : [] };
                try {
                    if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(mem.data));
                } catch (_) { /* ignore */ }
                return mem.data;
            },
            subscribe: () => () => {}
        };
    }

    // ---------------- UI Icons ----------------

    const SEARCH_SVG = '<svg class="ds-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>';
    const CHEV_SVG = '<svg class="ds-chev-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>';

    // ---------------- Browser App ----------------

    function start() {
        const doc = root.document;
        const mount = doc && doc.getElementById('ds-app');
        if (!mount) return;

        const gate = root.MSCArticleshipGate;
        const gateReady = gate && typeof gate.protect === 'function'
            ? gate.protect({ programme: 'fresher' })
            : (doc.documentElement.classList.remove('ap-gated'), Promise.resolve({ state: 'allow' }));

        const store = createStore();
        let data = null;
        let indexed = [];
        let byId = Object.create(null);
        let catMap = Object.create(null);
        let sitMap = Object.create(null);

        const ui = {
            query: '',
            category: 'all',
            situation: '',
            openIds: new Set(),
            flashId: ''
        };

        let toastEl = null;
        let toastTimer = null;

        function showToast(msg) {
            if (!toastEl) {
                toastEl = doc.createElement('div');
                toastEl.className = 'ds-toast';
                toastEl.setAttribute('role', 'status');
                toastEl.setAttribute('aria-live', 'polite');
                doc.body.appendChild(toastEl);
            }
            toastEl.textContent = msg;
            toastEl.classList.add('is-show');
            clearTimeout(toastTimer);
            toastTimer = setTimeout(() => toastEl.classList.remove('is-show'), 2200);
        }

        function getSavedSet() {
            const st = store.get();
            return new Set(Array.isArray(st && st.bookmarks) ? st.bookmarks : []);
        }

        function toggleBookmark(id) {
            let added = false;
            store.update(st => {
                const list = Array.isArray(st.bookmarks) ? st.bookmarks.slice() : [];
                const pos = list.indexOf(id);
                if (pos === -1) {
                    list.push(id);
                    added = true;
                } else {
                    list.splice(pos, 1);
                }
                st.bookmarks = list;
                return st;
            });
            showToast(added ? 'Saved to your ★ bookmarks' : 'Removed from saved answers');
            render();
        }

        function copyAnswer(id) {
            const item = byId[id];
            if (!item) return;
            const text = formatPlainAnswer(item);
            if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
                root.navigator.clipboard.writeText(text)
                    .then(() => showToast('Answer & steps copied'))
                    .catch(() => fallbackCopy(text));
            } else {
                fallbackCopy(text);
            }
        }

        function fallbackCopy(text) {
            try {
                const ta = doc.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                doc.body.appendChild(ta);
                ta.select();
                doc.execCommand('copy');
                doc.body.removeChild(ta);
                showToast('Answer & steps copied');
            } catch (_) {
                showToast('Copy not supported on this browser');
            }
        }

        function renderCard(d, savedSet) {
            const isOpen = ui.openIds.has(d.id);
            const isSaved = savedSet.has(d.id);
            const isFlash = ui.flashId === d.id;
            const cat = catMap[d.category];
            const sit = d.situation ? sitMap[d.situation] : null;
            const panelId = 'ds-panel-' + d.id;

            let bodyHtml = '';
            if (isOpen) {
                const stepsHtml = (d.playbook || []).map(step => '<li>' + esc(step) + '</li>').join('');
                const riskHtml = d.risk_note
                    ? '<div class="ds-risk"><span class="ds-box-kicker">Grey-zone &amp; Risk Note</span><p>' + esc(d.risk_note) + '</p></div>'
                    : '';
                const toolHtml = d.next_tool
                    ? '<a class="ds-action-btn is-tool" href="' + esc(d.next_tool.url) + '">' + esc(d.next_tool.label) + ' →</a>'
                    : '';

                const relItems = (d.related || []).map(rid => byId[rid]).filter(Boolean);
                const relHtml = relItems.length
                    ? '<div class="ds-related"><h4 class="ds-subhead">Related doubts</h4><div class="ds-related-chips">' +
                      relItems.map(r => '<button type="button" class="ds-rel-chip" data-jump="' + esc(r.id) + '">' + esc(r.question) + '</button>').join('') +
                      '</div></div>'
                    : '';

                bodyHtml =
                    '<div class="ds-card-body" id="' + esc(panelId) + '">' +
                        '<div class="ds-verdict">' +
                            '<span class="ds-box-kicker">Padam’s Direct Verdict</span>' +
                            '<p>' + esc(d.verdict) + '</p>' +
                        '</div>' +
                        '<div class="ds-playbook">' +
                            '<h4 class="ds-subhead">Step-by-step playbook</h4>' +
                            '<ol class="ds-steps">' + stepsHtml + '</ol>' +
                        '</div>' +
                        '<div class="ds-trap">' +
                            '<span class="ds-box-kicker">Trap to avoid</span>' +
                            '<p>' + esc(d.trap) + '</p>' +
                        '</div>' +
                        riskHtml +
                        '<div class="ds-card-actions">' +
                            '<button type="button" class="ds-action-btn" data-copy="' + esc(d.id) + '">Copy answer</button>' +
                            '<button type="button" class="ds-action-btn' + (isSaved ? ' is-saved' : '') + '" data-save="' + esc(d.id) + '" aria-pressed="' + (isSaved ? 'true' : 'false') + '">' + (isSaved ? '★ Saved' : '☆ Save answer') + '</button>' +
                            toolHtml +
                        '</div>' +
                        relHtml +
                    '</div>';
            }

            const showSitBadge = sit && (!cat || sit.label.toLowerCase() !== cat.short.toLowerCase());

            return (
                '<article class="ds-card' + (isOpen ? ' is-open' : '') + (isFlash ? ' is-flash' : '') + '" id="q-' + esc(d.id) + '" data-qid="' + esc(d.id) + '">' +
                    '<div class="ds-card-head">' +
                        '<button type="button" class="ds-card-trigger" data-toggle="' + esc(d.id) + '" aria-expanded="' + (isOpen ? 'true' : 'false') + '" aria-controls="' + esc(panelId) + '">' +
                            '<div class="ds-meta-row">' +
                                (cat ? '<span class="ds-badge is-cat">' + esc(cat.short) + '</span>' : '') +
                                (showSitBadge ? '<span class="ds-badge is-sit">' + esc(sit.label) + '</span>' : '') +
                                (d.risk_note ? '<span class="ds-badge is-risk-tag">Risk note</span>' : '') +
                            '</div>' +
                            '<h3 class="ds-q-title">' + highlightQuestion(d.question, ui.query) + '</h3>' +
                            '<p class="ds-q-teaser">' + esc(d.verdict) + '</p>' +
                        '</button>' +
                        '<div class="ds-head-controls">' +
                            '<button type="button" class="ds-star-btn' + (isSaved ? ' is-saved' : '') + '" data-save="' + esc(d.id) + '" aria-label="' + (isSaved ? 'Remove bookmark' : 'Bookmark answer') + '" aria-pressed="' + (isSaved ? 'true' : 'false') + '" title="' + (isSaved ? 'Saved' : 'Save answer') + '">' + (isSaved ? '★' : '☆') + '</button>' +
                            '<button type="button" class="ds-chev-btn" data-toggle="' + esc(d.id) + '" aria-label="' + (isOpen ? 'Collapse answer' : 'Expand answer') + '" aria-expanded="' + (isOpen ? 'true' : 'false') + '">' + CHEV_SVG + '</button>' +
                        '</div>' +
                    '</div>' +
                    bodyHtml +
                '</article>'
            );
        }

        let shellReady = false;

        function ensureShell() {
            if (shellReady || !data) return;
            const total = data.doubts.length;
            mount.innerHTML =
                '<section class="ds-hero">' +
                    '<div class="ds-hero-copy">' +
                        '<h1 class="ap-title">Ask MSC · <span class="ap-mark">Placement Doubt Solver</span></h1>' +
                        '<p class="ap-lede">' + esc(data.subtitle) + '</p>' +
                    '</div>' +
                    '<div class="ds-hero-stats">' +
                        '<span class="ds-stat-pill">' + total + ' Mentor Answers · 10 Topics</span>' +
                        '<span id="ds-saved-pill-wrap"></span>' +
                    '</div>' +
                '</section>' +

                '<section class="ds-search-card" aria-label="Search and filter doubts">' +
                    '<div class="ds-search-box">' +
                        SEARCH_SVG +
                        '<input id="ds-search" class="ds-search-input" type="search" autocomplete="off" spellcheck="false" aria-label="Search placement doubts" placeholder="Type your doubt — e.g. 4 attempts, zero calls, expected CTC, dummy articleship, bond, Dubai, WFH…">' +
                        '<button id="ds-clear-btn" type="button" class="ds-search-clear ap-hidden" data-clear-search="1" aria-label="Clear search">×</button>' +
                    '</div>' +
                    '<div id="ds-popular-wrap"></div>' +
                    '<div id="ds-situations-wrap"></div>' +
                '</section>' +

                '<nav class="ds-tabs-wrap" aria-label="Doubt categories">' +
                    '<div id="ds-tabs" class="ds-tabs" role="tablist"></div>' +
                '</nav>' +

                '<div id="ds-dynamic-body" class="ds-app"></div>' +

                '<section class="ds-footer-strip" aria-label="Weekly live doubt session">' +
                    '<div class="ds-footer-copy">' +
                        '<span class="ds-footer-kicker">Still have a live doubt?</span>' +
                        '<h2>Bring your exact offer, CV, or call to the weekly live doubt session</h2>' +
                        '<p>Stuck between two offers, an awkward HR call, or a special situation not listed above? Join your batch WhatsApp group for weekly live doubt-solving links and daily CA fresher vacancies. Hojayega.</p>' +
                    '</div>' +
                    '<a class="ds-footer-btn" href="/msc-ca-fresher-program/join-your-groups/">Open Join Your Groups →</a>' +
                '</section>';
            shellReady = true;
        }

        function render() {
            if (!data) return;
            ensureShell();

            const savedSet = getSavedSet();
            const total = data.doubts.length;

            // Keep input value synced without destroying focus or mobile keyboard
            const inp = doc.getElementById('ds-search');
            if (inp && inp.value !== ui.query) inp.value = ui.query;
            const clearBtn = doc.getElementById('ds-clear-btn');
            if (clearBtn) clearBtn.classList.toggle('ap-hidden', !ui.query);

            // Compute filtered results
            const results = filterDoubts(indexed, {
                query: ui.query,
                category: ui.category,
                situation: ui.situation,
                savedSet
            });

            // Compute live category counts given current query + situation
            const baseForCats = filterDoubts(indexed, {
                query: ui.query,
                category: 'all',
                situation: ui.situation,
                savedSet
            });
            const catCounts = Object.create(null);
            let savedMatches = 0;
            baseForCats.forEach(d => {
                catCounts[d.category] = (catCounts[d.category] || 0) + 1;
                if (savedSet.has(d.id)) savedMatches++;
            });

            // Compute live situation counts given current query + category
            const sitCounts = Object.create(null);
            data.situations.forEach(s => {
                sitCounts[s.id] = filterDoubts(indexed, {
                    query: ui.query,
                    category: ui.category,
                    situation: s.id,
                    savedSet
                }).length;
            });

            const activeFilters = Boolean(ui.query.trim() || ui.situation || ui.category !== 'all');
            const anyOpenInView = results.some(d => ui.openIds.has(d.id));

            // Update saved pill
            const savedWrap = doc.getElementById('ds-saved-pill-wrap');
            if (savedWrap) {
                savedWrap.innerHTML =
                    '<button type="button" class="ds-stat-pill is-saved' + (ui.category === 'saved' ? ' is-active' : '') + '" data-cat="' + (ui.category === 'saved' ? 'all' : 'saved') + '">★ ' + savedSet.size + ' Saved</button>';
            }

            // Update popular query chips
            const popWrap = doc.getElementById('ds-popular-wrap');
            if (popWrap) {
                popWrap.innerHTML = !ui.query.trim()
                    ? '<div class="ds-popular-row"><span class="ds-popular-lbl">Try:</span>' +
                      POPULAR_QUERIES.map(q => '<button type="button" class="ds-pop-chip" data-pop="' + esc(q) + '">' + esc(q) + '</button>').join('') +
                      '</div>'
                    : '';
            }

            // Update 8 Situation pills
            const sitsWrap = doc.getElementById('ds-situations-wrap');
            if (sitsWrap) {
                const sitsHtml = data.situations.map(s => {
                    const active = ui.situation === s.id;
                    return (
                        '<button type="button" class="ds-sit-btn' + (active ? ' is-active' : '') + '" data-sit="' + esc(s.id) + '" aria-pressed="' + (active ? 'true' : 'false') + '" title="' + esc(s.desc) + '">' +
                            '<span>' + esc(s.label) + '</span>' +
                            '<span class="ds-sit-count">' + (sitCounts[s.id] || 0) + '</span>' +
                        '</button>'
                    );
                }).join('');
                sitsWrap.innerHTML =
                    '<p class="ds-section-label"><span>My Situation (1-tap filter)</span>' +
                        (ui.situation ? '<button type="button" class="ds-mini-btn is-reset" data-sit="">Clear situation</button>' : '') +
                    '</p>' +
                    '<div class="ds-situations">' + sitsHtml + '</div>';
            }

            // Update 10 Category tabs + All + Saved
            const tabsEl = doc.getElementById('ds-tabs');
            if (tabsEl) {
                tabsEl.innerHTML = [
                    '<button type="button" class="ds-tab' + (ui.category === 'all' ? ' is-active' : '') + '" data-cat="all" role="tab" aria-selected="' + (ui.category === 'all' ? 'true' : 'false') + '">All Doubts <span class="ds-tab-cnt">' + baseForCats.length + '</span></button>',
                    '<button type="button" class="ds-tab is-saved-tab' + (ui.category === 'saved' ? ' is-active' : '') + '" data-cat="saved" role="tab" aria-selected="' + (ui.category === 'saved' ? 'true' : 'false') + '">★ Saved <span class="ds-tab-cnt">' + savedMatches + '</span></button>'
                ].concat(data.categories.map(c => {
                    const active = ui.category === c.id;
                    return '<button type="button" class="ds-tab' + (active ? ' is-active' : '') + '" data-cat="' + esc(c.id) + '" role="tab" aria-selected="' + (active ? 'true' : 'false') + '">' + esc(c.short) + ' <span class="ds-tab-cnt">' + (catCounts[c.id] || 0) + '</span></button>';
                })).join('');
            }

            // Category description banner when a single category is active
            let catBannerHtml = '';
            if (ui.category !== 'all' && ui.category !== 'saved' && catMap[ui.category]) {
                const c = catMap[ui.category];
                catBannerHtml = '<div class="ds-cat-banner"><h2>' + esc(c.label) + '</h2><p>' + esc(c.desc) + '</p></div>';
            } else if (ui.category === 'saved') {
                catBannerHtml = '<div class="ds-cat-banner"><h2>★ Your Saved Answers</h2><p>Keep the scripts, pay calculations, and rules you want to revise before calls and interviews.</p></div>';
            }

            // Status summary line
            let statusText = 'Showing <strong>' + results.length + '</strong> of ' + total + ' mentor answers';
            if (ui.query.trim()) statusText += ' for <strong>“' + esc(ui.query.trim()) + '”</strong>';
            if (ui.situation && sitMap[ui.situation]) statusText += ' · <strong>' + esc(sitMap[ui.situation].label) + '</strong>';
            if (ui.category === 'saved') statusText += ' · <strong>★ Saved</strong>';
            else if (ui.category !== 'all' && catMap[ui.category]) statusText += ' · <strong>' + esc(catMap[ui.category].short) + '</strong>';

            // Results list or empty rescue
            let listHtml = '';
            if (results.length > 0) {
                listHtml = '<section class="ds-list" aria-label="Mentor answers">' +
                    results.map(d => renderCard(d, savedSet)).join('') +
                    '</section>';
            } else if (ui.category === 'saved' && savedSet.size === 0) {
                listHtml =
                    '<div class="ds-empty">' +
                        '<h3>No saved answers yet</h3>' +
                        '<p>Tap the ☆ star on any doubt card to bookmark scripts, numbers, or rules you want to revise right before an HR call or interview.</p>' +
                        '<button type="button" class="ap-btn" data-reset="1">Browse all ' + total + ' doubts</button>' +
                    '</div>';
            } else {
                const chipsHtml = POPULAR_QUERIES.map(q =>
                    '<button type="button" class="ds-pop-chip" data-pop="' + esc(q) + '">' + esc(q) + '</button>'
                ).join('');
                listHtml =
                    '<div class="ds-empty">' +
                        '<h3>No exact match for that search</h3>' +
                        '<p>Try a shorter keyword like <strong>attempts</strong>, <strong>ctc</strong>, <strong>campus</strong>, <strong>dummy</strong>, or <strong>dubai</strong> — or bring your specific case to the weekly live doubt session.</p>' +
                        '<div class="ds-popular-row" style="justify-content:center">' + chipsHtml + '</div>' +
                        '<div class="ds-toolbar-actions">' +
                            '<button type="button" class="ap-btn is-secondary" data-reset="1">Reset filters</button>' +
                            '<a class="ap-btn" href="/msc-ca-fresher-program/join-your-groups/">Ask in live doubt session →</a>' +
                        '</div>' +
                    '</div>';
            }

            const bodyEl = doc.getElementById('ds-dynamic-body');
            if (bodyEl) {
                bodyEl.innerHTML =
                    '<div class="ds-toolbar">' +
                        '<div class="ds-status">' + statusText + '</div>' +
                        '<div class="ds-toolbar-actions">' +
                            (results.length > 0 && results.length <= 25
                                ? '<button type="button" class="ds-mini-btn" data-expand-toggle="1">' + (anyOpenInView ? 'Collapse all' : 'Expand all') + '</button>'
                                : (anyOpenInView ? '<button type="button" class="ds-mini-btn" data-collapse-all="1">Collapse open</button>' : '')) +
                            (activeFilters ? '<button type="button" class="ds-mini-btn is-reset" data-reset="1">Reset all</button>' : '') +
                        '</div>' +
                    '</div>' +
                    catBannerHtml +
                    listHtml;
            }
        }

        function jumpToQuestion(id) {
            if (!byId[id]) return;
            ui.query = '';
            ui.situation = '';
            ui.category = 'all';
            ui.openIds.add(id);
            ui.flashId = id;
            try { root.history.replaceState(null, '', '#q=' + encodeURIComponent(id)); } catch (_) {}
            render();
            const card = doc.getElementById('q-' + id);
            if (card && typeof card.scrollIntoView === 'function') {
                card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            setTimeout(() => {
                if (ui.flashId === id) {
                    ui.flashId = '';
                    const el = doc.getElementById('q-' + id);
                    if (el) el.classList.remove('is-flash');
                }
            }, 1600);
        }

        mount.addEventListener('click', e => {
            const clearBtn = e.target.closest('[data-clear-search]');
            if (clearBtn) {
                ui.query = '';
                render();
                const inp = doc.getElementById('ds-search');
                if (inp) inp.focus();
                return;
            }

            const popBtn = e.target.closest('[data-pop]');
            if (popBtn) {
                ui.query = popBtn.getAttribute('data-pop') || '';
                ui.category = 'all';
                render();
                const inp = doc.getElementById('ds-search');
                if (inp) { inp.focus(); try { inp.setSelectionRange(ui.query.length, ui.query.length); } catch (_) {} }
                return;
            }

            const sitBtn = e.target.closest('[data-sit]');
            if (sitBtn) {
                const nextSit = sitBtn.getAttribute('data-sit') || '';
                ui.situation = ui.situation === nextSit ? '' : nextSit;
                render();
                return;
            }

            const catBtn = e.target.closest('[data-cat]');
            if (catBtn) {
                ui.category = catBtn.getAttribute('data-cat') || 'all';
                render();
                return;
            }

            const resetBtn = e.target.closest('[data-reset]');
            if (resetBtn) {
                ui.query = '';
                ui.situation = '';
                ui.category = 'all';
                render();
                return;
            }

            const saveBtn = e.target.closest('[data-save]');
            if (saveBtn) {
                e.stopPropagation();
                toggleBookmark(saveBtn.getAttribute('data-save'));
                return;
            }

            const copyBtn = e.target.closest('[data-copy]');
            if (copyBtn) {
                copyAnswer(copyBtn.getAttribute('data-copy'));
                return;
            }

            const jumpBtn = e.target.closest('[data-jump]');
            if (jumpBtn) {
                jumpToQuestion(jumpBtn.getAttribute('data-jump'));
                return;
            }

            const expandToggle = e.target.closest('[data-expand-toggle]');
            if (expandToggle) {
                const savedSet = getSavedSet();
                const current = filterDoubts(indexed, { query: ui.query, category: ui.category, situation: ui.situation, savedSet });
                const anyOpen = current.some(d => ui.openIds.has(d.id));
                if (anyOpen) {
                    current.forEach(d => ui.openIds.delete(d.id));
                } else {
                    current.forEach(d => ui.openIds.add(d.id));
                }
                render();
                return;
            }

            const collapseAll = e.target.closest('[data-collapse-all]');
            if (collapseAll) {
                ui.openIds.clear();
                render();
                return;
            }

            const toggleBtn = e.target.closest('[data-toggle]');
            if (toggleBtn) {
                const id = toggleBtn.getAttribute('data-toggle');
                if (ui.openIds.has(id)) {
                    ui.openIds.delete(id);
                } else {
                    ui.openIds.add(id);
                    try { root.history.replaceState(null, '', '#q=' + encodeURIComponent(id)); } catch (_) {}
                }
                render();
            }
        });

        mount.addEventListener('input', e => {
            if (e.target && e.target.id === 'ds-search') {
                ui.query = e.target.value;
                render();
            }
        });

        doc.addEventListener('keydown', e => {
            if (e.key === '/' && doc.activeElement && doc.activeElement.tagName !== 'INPUT' && doc.activeElement.tagName !== 'TEXTAREA') {
                const inp = doc.getElementById('ds-search');
                if (inp) {
                    e.preventDefault();
                    inp.focus();
                }
            } else if (e.key === 'Escape' && ui.query && doc.activeElement && doc.activeElement.id === 'ds-search') {
                ui.query = '';
                render();
                const inp = doc.getElementById('ds-search');
                if (inp) inp.focus();
            }
        });

        if (typeof store.subscribe === 'function') {
            store.subscribe(() => render());
        }

        function loadKb() {
            return fetch(DATA_URL)
                .then(r => (r.ok ? r.json() : fetch(REL_DATA_URL).then(r2 => { if (!r2.ok) throw new Error('HTTP ' + r2.status); return r2.json(); })))
                .catch(() => fetch(REL_DATA_URL).then(r2 => { if (!r2.ok) throw new Error('HTTP ' + r2.status); return r2.json(); }));
        }

        Promise.all([loadKb(), gateReady])
            .then(([kb]) => {
                data = kb;
                indexed = buildIndex(kb.doubts);
                byId = Object.create(null);
                (kb.doubts || []).forEach(d => { byId[d.id] = d; });
                catMap = Object.create(null);
                (kb.categories || []).forEach(c => { catMap[c.id] = c; });
                sitMap = Object.create(null);
                (kb.situations || []).forEach(s => { sitMap[s.id] = s; });

                // Support deep-linking straight to a specific doubt via #q=<id>
                const hash = String(root.location && root.location.hash || '');
                const m = hash.match(/^#q=([a-z0-9-]+)$/i);
                if (m && byId[m[1]]) {
                    ui.openIds.add(m[1]);
                    ui.flashId = m[1];
                } else if (kb.doubts && kb.doubts.length) {
                    // Open the first high-signal doubt by default so the mentor answer format is immediately clear
                    ui.openIds.add(kb.doubts[0].id);
                }

                render();

                if (m && byId[m[1]]) {
                    const card = doc.getElementById('q-' + m[1]);
                    if (card && typeof card.scrollIntoView === 'function') {
                        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }
                }
            })
            .catch(() => {
                mount.innerHTML = '<div class="ap-card">Could not load the Placement Doubt Solver right now. Refresh the page and try again.</div>';
            });
    }

    return {
        TOOL_ID,
        normalizeText,
        tokenize,
        levenshtein,
        buildIndex,
        filterDoubts,
        highlightQuestion,
        formatPlainAnswer,
        start
    };
});
