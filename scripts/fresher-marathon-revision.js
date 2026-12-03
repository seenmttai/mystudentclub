/**
 * MSC CA Fresher Program: 48-Hour Marathon Revision & Pre-Interview Cockpit
 * (/msc-ca-fresher-program/marathon-revision/).
 *
 * Three high-speed tabs:
 *  1) Rapid-Fire Spaced-Repetition Flashcards (200 cards across 10 decks, keyboard + touch, Revise Again re-queue)
 *  2) 48-Hour Countdown Plan (4 phases: 48h out, 24h out, Night Before 9-11 PM, Morning Of)
 *  3) 15-Minute Video Call & Desk Setup + 5 Instant Emergency Rescue Scripts
 *
 * Persisted via MSCArticleshipProgress.open('fresher-marathon', ...) with localStorage fallback.
 * Browser: window.MSCFresherMarathonRevision.start(). Node (tests): require('./scripts/fresher-marathon-revision.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherMarathonRevision = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const TOOL = 'fresher-marathon';
    const DATA_URL = '/msc-ca-fresher-program/marathon-revision/flashcards.json';
    const FALLBACK_KEY = 'msc.fresher.marathon.fallback';

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    // ---------------- Pure Logic (Node-testable) ----------------

    function defaultState() {
        return {
            cards: {},       // { [cardId]: 'got' | 'again' }
            countdown: {},   // { [itemId]: true }
            setup: {},       // { [itemId]: true }
            rescues: {},     // { [scriptId]: true }
            activeDeck: 'all',
        };
    }

    function mergeState(localData, remoteData) {
        const a = Object.assign(defaultState(), localData || {});
        const b = Object.assign(defaultState(), remoteData || {});
        const cards = Object.assign({}, b.cards || {});
        Object.keys(a.cards || {}).forEach(id => {
            const av = a.cards[id];
            const bv = cards[id];
            if (av === 'got' || bv === 'got') cards[id] = 'got';
            else if (av === 'again' || bv === 'again') cards[id] = 'again';
        });
        const mergeChecks = (x, y) => {
            const out = Object.assign({}, y || {});
            Object.keys(x || {}).forEach(k => { if (x[k]) out[k] = true; });
            return out;
        };
        return {
            cards,
            countdown: mergeChecks(a.countdown, b.countdown),
            setup: mergeChecks(a.setup, b.setup),
            rescues: mergeChecks(a.rescues, b.rescues),
            activeDeck: a.activeDeck || b.activeDeck || 'all',
        };
    }

    function cardStatus(state, cardId) {
        const s = state && state.cards ? state.cards[cardId] : null;
        return s === 'got' || s === 'again' ? s : 'unseen';
    }

    function computeStats(cards, state) {
        const list = Array.isArray(cards) ? cards : [];
        let got = 0;
        let again = 0;
        for (let i = 0; i < list.length; i++) {
            const st = cardStatus(state, list[i].id);
            if (st === 'got') got++;
            else if (st === 'again') again++;
        }
        const total = list.length;
        const unseen = total - got - again;
        const pct = total ? Math.round((got / total) * 100) : 0;
        return { total, got, again, unseen, pct };
    }

    function deckStats(cards, deckId, state) {
        const subset = deckId === 'all' ? (cards || []) : (cards || []).filter(c => c.deck === deckId);
        return computeStats(subset, state);
    }

    function filterCards(cards, state, opts) {
        const o = opts || {};
        const deck = o.deck || 'all';
        const mode = o.filterMode || 'all'; // 'all' | 'again' | 'unseen'
        const q = String(o.query || '').trim().toLowerCase();
        return (cards || []).filter(c => {
            if (deck !== 'all' && c.deck !== deck) return false;
            const st = cardStatus(state, c.id);
            if (mode === 'again' && st !== 'again') return false;
            if (mode === 'unseen' && st !== 'unseen') return false;
            if (q) {
                const hay = (c.tag + ' ' + c.front + ' ' + c.back + ' ' + c.trap + ' ' + c.say_it).toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    function shuffleList(items, rng) {
        const arr = items.slice();
        const rand = typeof rng === 'function' ? rng : Math.random;
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            const tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
        }
        return arr;
    }

    /**
     * Spaced-repetition helper: inserts cardId 3-4 steps ahead in queueIds (never immediately adjacent if length > 2).
     */
    function requeueAhead(queueIds, currentIndex, cardId) {
        const next = queueIds.slice();
        if (next.length <= 1) return next;
        const insertAt = Math.min(next.length, currentIndex + 4);
        // Avoid duplicating if the exact card is already queued shortly ahead
        const upcoming = next.slice(currentIndex + 1, insertAt + 1);
        if (!upcoming.includes(cardId)) {
            next.splice(insertAt, 0, cardId);
        }
        return next;
    }

    function countChecks(items, checkMap) {
        const list = Array.isArray(items) ? items : [];
        let done = 0;
        for (let i = 0; i < list.length; i++) {
            if (checkMap && checkMap[list[i].id]) done++;
        }
        return { done, total: list.length, pct: list.length ? Math.round((done / list.length) * 100) : 0 };
    }

    // ---------------- Storage Adapter (MSCArticleshipProgress + fallback) ----------------

    function createAdapter() {
        const prog = root.MSCArticleshipProgress || null;
        if (prog && typeof prog.open === 'function') {
            let myDomain = null;
            try { myDomain = prog.getMyDomain(); } catch (_) {}
            const store = prog.open(TOOL, { defaults: defaultState(), merge: mergeState });
            return {
                get: () => Object.assign(defaultState(), store.get()),
                update: fn => store.update(fn),
                subscribe: fn => store.subscribe(fn),
                myDomain,
                hasSync: true,
            };
        }
        const load = () => {
            try {
                const raw = root.localStorage && root.localStorage.getItem(FALLBACK_KEY);
                return Object.assign(defaultState(), raw ? JSON.parse(raw) : {});
            } catch (_) {
                return defaultState();
            }
        };
        let mem = load();
        return {
            get: () => JSON.parse(JSON.stringify(mem)),
            update: fn => {
                const copy = JSON.parse(JSON.stringify(mem));
                const next = fn(copy) || copy;
                mem = next;
                try { if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(mem)); } catch (_) {}
                return mem;
            },
            subscribe: () => () => {},
            myDomain: null,
            hasSync: false,
        };
    }

    // ---------------- Browser UI ----------------

    function start() {
        const mount = root.document && root.document.getElementById('mr-app');
        if (!mount) return;

        const gate = root.MSCArticleshipGate;
        const gateReady = gate && typeof gate.protect === 'function'
            ? gate.protect()
            : (root.document.documentElement.classList.remove('ap-gated'), Promise.resolve({ state: 'allow' }));

        const adapter = createAdapter();
        let data = null;
        let cardMap = {};
        let deckMap = {};

        const ui = {
            tab: 'flashcards',         // 'flashcards' | 'countdown' | 'setup'
            deck: 'all',
            filterMode: 'all',         // 'all' | 'again' | 'unseen'
            query: '',
            shuffled: false,
            viewMode: 'study',         // 'study' | 'list'
            queue: [],                 // ordered list of card IDs for current study session
            index: 0,
            flipped: false,
            sessionDone: false,
            phaseFilter: 'all',
            confirmReset: false,
        };

        let toastTimer = null;
        let resetTimer = null;
        let touchStartX = 0;
        let touchStartY = 0;

        function showToast(msg) {
            const old = root.document.querySelector('.mr-toast');
            if (old) old.remove();
            const el = root.document.createElement('div');
            el.className = 'mr-toast';
            el.setAttribute('role', 'status');
            el.textContent = msg;
            root.document.body.appendChild(el);
            if (toastTimer) clearTimeout(toastTimer);
            toastTimer = setTimeout(() => el.remove(), 2400);
        }

        function rebuildQueue(keepCurrentId) {
            if (!data) return;
            const state = adapter.get();
            const matched = filterCards(data.cards, state, {
                deck: ui.deck,
                filterMode: ui.filterMode,
                query: ui.query,
            });
            let ids = matched.map(c => c.id);
            if (ui.shuffled) ids = shuffleList(ids);
            ui.queue = ids;
            ui.sessionDone = false;
            ui.flipped = false;
            if (keepCurrentId) {
                const pos = ids.indexOf(keepCurrentId);
                ui.index = pos >= 0 ? pos : 0;
            } else {
                ui.index = 0;
            }
        }

        function currentCard() {
            if (!ui.queue.length || ui.index < 0 || ui.index >= ui.queue.length) return null;
            return cardMap[ui.queue[ui.index]] || null;
        }

        function rateCard(cardId, rating, fromStudy) {
            adapter.update(s => {
                s.cards = s.cards || {};
                s.cards[cardId] = rating;
                return s;
            });

            if (!fromStudy) {
                if (ui.filterMode === 'again' && rating === 'got') {
                    ui.queue = ui.queue.filter(id => id !== cardId);
                    if (ui.index >= ui.queue.length) ui.index = Math.max(0, ui.queue.length - 1);
                } else if (ui.filterMode === 'unseen') {
                    ui.queue = ui.queue.filter(id => id !== cardId);
                    if (ui.index >= ui.queue.length) ui.index = Math.max(0, ui.queue.length - 1);
                }
                render();
                return;
            }

            if (rating === 'again') {
                // Spaced repetition: re-queue 3-4 cards ahead so student actually re-tests it
                ui.queue = requeueAhead(ui.queue, ui.index, cardId);
                showToast('Flagged Revise Again — re-queued a few cards ahead');
                if (ui.index + 1 < ui.queue.length) {
                    ui.index += 1;
                    ui.flipped = false;
                } else {
                    ui.flipped = false;
                    ui.sessionDone = true;
                }
            } else {
                // Rated 'got'
                if (ui.filterMode === 'again' || ui.filterMode === 'unseen') {
                    // Remove mastered/seen card from the filtered queue
                    ui.queue.splice(ui.index, 1);
                    ui.flipped = false;
                    if (!ui.queue.length) {
                        ui.sessionDone = true;
                    } else if (ui.index >= ui.queue.length) {
                        ui.index = 0;
                    }
                } else {
                    if (ui.index + 1 < ui.queue.length) {
                        ui.index += 1;
                        ui.flipped = false;
                    } else {
                        ui.flipped = false;
                        ui.sessionDone = true;
                    }
                }
            }
            render();
        }

        function stepCard(delta) {
            if (!ui.queue.length) return;
            ui.sessionDone = false;
            const next = ui.index + delta;
            if (next < 0 || next >= ui.queue.length) return;
            ui.index = next;
            ui.flipped = false;
            render();
        }

        function toggleFlip() {
            if (!currentCard() || ui.sessionDone) return;
            ui.flipped = !ui.flipped;
            render();
        }

        function renderCockpit(state) {
            const overall = computeStats(data.cards, state);
            const allCountdownItems = (data.countdown_phases || []).reduce((acc, p) => acc.concat(p.items || []), []);
            const cdStats = countChecks(allCountdownItems, state.countdown);
            const setupStats = countChecks(data.desk_setup, state.setup);

            return (
                '<section class="mr-cockpit' + (overall.pct >= 100 ? ' is-complete' : '') + '" aria-label="Revision mastery progress">' +
                '<div class="mr-meter-top">' +
                '<div class="mr-meter-title">' +
                '<span class="mr-meter-count">' + overall.got + ' / ' + overall.total + ' Mastered</span>' +
                '<span class="mr-meter-pct">' + overall.pct + '%</span>' +
                '</div>' +
                '<div class="mr-stat-pills">' +
                '<span class="mr-stat-pill is-got">Got It: ' + overall.got + '</span>' +
                '<span class="mr-stat-pill is-again">Revise Again: ' + overall.again + '</span>' +
                '<span class="mr-stat-pill">Unseen: ' + overall.unseen + '</span>' +
                '<span class="mr-stat-pill is-teal">48h Plan: ' + cdStats.done + '/' + cdStats.total + '</span>' +
                '<span class="mr-stat-pill is-teal">Desk: ' + setupStats.done + '/' + setupStats.total + '</span>' +
                '</div>' +
                '</div>' +
                '<div class="mr-meter-bar" role="progressbar" aria-valuenow="' + overall.got + '" aria-valuemin="0" aria-valuemax="' + overall.total + '">' +
                '<span style="width:' + overall.pct + '%"></span>' +
                '</div>' +
                '</section>'
            );
        }

        function renderFlashcardsTab(state) {
            const overall = computeStats(data.cards, state);
            const activeDeckObj = ui.deck === 'all' ? null : deckMap[ui.deck];

            // Deck pills
            const deckBtns = [
                '<button type="button" class="mr-deck-btn' + (ui.deck === 'all' ? ' is-active' : '') + '" data-deck="all">' +
                'All Decks <span class="mr-deck-cnt">' + overall.got + '/' + overall.total + '</span></button>'
            ];
            (data.decks || []).forEach(d => {
                const st = deckStats(data.cards, d.id, state);
                const isTarget = adapter.myDomain && Array.isArray(d.domains) && d.domains.includes(adapter.myDomain) && d.group === 'Domain';
                deckBtns.push(
                    '<button type="button" class="mr-deck-btn' +
                    (ui.deck === d.id ? ' is-active' : '') +
                    (isTarget ? ' is-target' : '') +
                    '" data-deck="' + esc(d.id) + '">' +
                    (isTarget ? '★ ' : '') + esc(d.short) +
                    ' <span class="mr-deck-cnt">' + st.got + '/' + st.total + '</span></button>'
                );
            });

            // Count 'again' inside current deck selection (ignoring filterMode so badge stays useful)
            const deckAgainCount = filterCards(data.cards, state, { deck: ui.deck, filterMode: 'again', query: ui.query }).length;
            const deckUnseenCount = filterCards(data.cards, state, { deck: ui.deck, filterMode: 'unseen', query: ui.query }).length;

            // Main stage or list
            let stageHtml = '';
            if (ui.viewMode === 'list') {
                const seen = {};
                const listCards = [];
                ui.queue.forEach(id => {
                    if (!seen[id] && cardMap[id]) {
                        seen[id] = true;
                        listCards.push(cardMap[id]);
                    }
                });
                if (!listCards.length) {
                    stageHtml = renderEmptyStage(deckAgainCount);
                } else {
                    stageHtml = '<div class="mr-scan-list">' + listCards.map((c, idx) => {
                        const st = cardStatus(state, c.id);
                        const dObj = deckMap[c.deck];
                        return (
                            '<article class="mr-scan-card' + (st === 'got' ? ' is-got' : (st === 'again' ? ' is-again' : '')) + '">' +
                            '<div class="mr-scan-head">' +
                            '<span class="mr-tag">' + esc(c.tag) + '</span>' +
                            '<span class="mr-deck-tag">' + esc(dObj ? dObj.short : c.deck) + '</span>' +
                            '<span class="mr-card-status' + (st === 'got' ? ' st-got' : (st === 'again' ? ' st-again' : '')) + '">#' + (idx + 1) + ' · ' +
                            (st === 'got' ? 'Got It' : (st === 'again' ? 'Revise Again' : 'New')) + '</span>' +
                            '</div>' +
                            '<h3 class="mr-scan-q">' + esc(c.front) + '</h3>' +
                            '<p class="mr-scan-a">' + esc(c.back) + '</p>' +
                            '<div class="mr-scan-actions">' +
                            '<button type="button" class="mr-mini-btn' + (st === 'again' ? ' is-active-again' : '') + '" data-list-rate="again" data-cid="' + esc(c.id) + '">Revise Again</button>' +
                            '<button type="button" class="mr-mini-btn' + (st === 'got' ? ' is-active-got' : '') + '" data-list-rate="got" data-cid="' + esc(c.id) + '">Got It ✓</button>' +
                            '</div>' +
                            '</article>'
                        );
                    }).join('') + '</div>';
                }
            } else if (ui.sessionDone) {
                const currentDeckSt = deckStats(data.cards, ui.deck, state);
                stageHtml = (
                    '<div class="mr-empty">' +
                    '<h3>' + (ui.filterMode === 'again' ? 'Revise-Again Queue Cleared!' : 'Deck Pass Complete!') + '</h3>' +
                    '<p>' + esc(activeDeckObj ? activeDeckObj.name : 'All 10 Decks') + ': ' +
                    currentDeckSt.got + ' of ' + currentDeckSt.total + ' mastered' +
                    (currentDeckSt.again ? ' · ' + currentDeckSt.again + ' still flagged to revise.' : ' — clean sweep!') + '</p>' +
                    '<div class="mr-empty-actions">' +
                    (currentDeckSt.again > 0
                        ? '<button type="button" class="ap-btn" id="mr-drill-again">Drill Revise Again (' + currentDeckSt.again + ')</button>'
                        : '') +
                    '<button type="button" class="ap-btn is-secondary" id="mr-restart-pass">Run Deck Again</button>' +
                    (ui.deck !== 'all' ? '<button type="button" class="ap-btn is-secondary" id="mr-next-deck">Next Deck →</button>' : '') +
                    '</div></div>'
                );
            } else {
                const card = currentCard();
                if (!card) {
                    stageHtml = renderEmptyStage(deckAgainCount);
                } else {
                    const st = cardStatus(state, card.id);
                    const dObj = deckMap[card.deck];
                    const statusLabel = st === 'got' ? 'Got It ✓' : (st === 'again' ? 'Revise Again' : 'New');
                    const statusCls = st === 'got' ? ' st-got' : (st === 'again' ? ' st-again' : '');

                    stageHtml = (
                        '<div class="mr-stage-wrap">' +
                        '<div class="mr-stage-meta">' +
                        '<span class="mr-pos">Card ' + (ui.index + 1) + ' of ' + ui.queue.length + '</span>' +
                        '<span>' + (ui.shuffled ? 'Shuffled · ' : '') + (ui.flipped ? 'Answer Shown' : 'Question') + '</span>' +
                        '</div>' +
                        '<div class="mr-card' + (st === 'got' ? ' is-got' : (st === 'again' ? ' is-again' : '')) + '" id="mr-flashcard" tabindex="0" role="button" aria-pressed="' + (ui.flipped ? 'true' : 'false') + '" aria-label="Flashcard. Click or press Space to flip.">' +
                        '<div class="mr-card-top">' +
                        '<span class="mr-tag">' + esc(card.tag) + '</span>' +
                        '<span class="mr-deck-tag">' + esc(dObj ? dObj.name : card.deck) + '</span>' +
                        '<span class="mr-card-status' + statusCls + '">' + statusLabel + '</span>' +
                        '</div>' +
                        (ui.flipped
                            ? '<div class="mr-answer-wrap">' +
                              '<p class="mr-q-mini">' + esc(card.front) + '</p>' +
                              '<div><p class="mr-face-label">Spoken-Ready Answer</p><p class="mr-answer">' + esc(card.back) + '</p></div>' +
                              '<div class="mr-callout is-trap"><strong>Watch the Trap</strong>' + esc(card.trap) + '</div>' +
                              '<div class="mr-callout is-say"><strong>How to Say It</strong>' + esc(card.say_it) + '</div>' +
                              '</div>'
                            : '<div>' +
                              '<p class="mr-face-label">Interviewer Asks</p>' +
                              '<h2 class="mr-question">' + esc(card.front) + '</h2>' +
                              '</div>' +
                              '<div class="mr-flip-cue"><span>Tap card or press Space to reveal answer</span><span>Flip →</span></div>'
                        ) +
                        '</div>' +
                        '<div class="mr-dock">' +
                        '<div class="mr-rate-row">' +
                        '<button type="button" class="mr-act-btn is-again" id="mr-mark-again">1 · Revise Again</button>' +
                        '<button type="button" class="mr-act-btn is-got" id="mr-mark-got">2 · Got It ✓</button>' +
                        '</div>' +
                        '<div class="mr-nav-row">' +
                        '<button type="button" class="mr-nav-btn" id="mr-prev"' + (ui.index <= 0 ? ' disabled' : '') + '>← Prev</button>' +
                        '<button type="button" class="mr-nav-btn" id="mr-flip-btn">' + (ui.flipped ? 'Show Question' : 'Flip Card') + '</button>' +
                        '<button type="button" class="mr-nav-btn" id="mr-next"' + (ui.index >= ui.queue.length - 1 ? ' disabled' : '') + '>Next →</button>' +
                        '</div>' +
                        '</div>' +
                        '<p class="mr-kbd-hint">' +
                        '<span class="mr-kbd">Space</span> Flip &nbsp;·&nbsp; ' +
                        '<span class="mr-kbd">1</span> Revise Again &nbsp;·&nbsp; ' +
                        '<span class="mr-kbd">2</span> Got It &nbsp;·&nbsp; ' +
                        '<span class="mr-kbd">←</span> <span class="mr-kbd">→</span> Step &nbsp;·&nbsp; ' +
                        '<span class="mr-kbd">S</span> Shuffle' +
                        '</p>' +
                        '</div>'
                    );
                }
            }

            // Compact 10-deck mastery bars below stage
            const deckOverview = (
                '<details class="ap-cl-example" style="margin-top:8px;">' +
                '<summary>All 10 Decks Mastery Breakdown (' + overall.got + ' / ' + overall.total + ')</summary>' +
                '<div class="mr-deck-grid">' +
                (data.decks || []).map(d => {
                    const st = deckStats(data.cards, d.id, state);
                    return (
                        '<button type="button" class="mr-deck-row" data-deck="' + esc(d.id) + '">' +
                        '<div class="mr-deck-row-info">' +
                        '<div class="mr-deck-row-name">' + esc(d.name) + '</div>' +
                        '<div class="mr-deck-row-bar' + (st.pct >= 100 ? ' is-done' : '') + '"><span style="width:' + st.pct + '%"></span></div>' +
                        '</div>' +
                        '<span class="mr-deck-row-num">' + st.got + '/' + st.total + (st.again ? ' · ' + st.again + ' flag' : '') + '</span>' +
                        '</button>'
                    );
                }).join('') +
                '</div>' +
                '</details>'
            );

            return (
                '<div class="mr-decks-wrap">' +
                '<div class="mr-decks-label"><span>Choose Deck (10 Decks · 200 Cards)</span>' +
                (adapter.myDomain ? '<span class="mr-domain-hint">★ Highlighted for your target domain</span>' : '') +
                '</div>' +
                '<div class="mr-decks" role="group" aria-label="Flashcard decks">' + deckBtns.join('') + '</div>' +
                (activeDeckObj ? '<p class="mr-deck-desc">' + esc(activeDeckObj.desc) + '</p>' : '') +
                '</div>' +

                '<div class="mr-controls">' +
                '<input type="search" class="mr-search" id="mr-search" value="' + esc(ui.query) + '" aria-label="Search flashcards" placeholder="Search Ind AS, Sec 206, 74A, WACC, MPBF, TMAY...">' +
                '<div class="mr-ctrl-row">' +
                '<button type="button" class="mr-pill-btn is-amber' + (ui.filterMode === 'again' ? ' is-on' : '') + '" id="mr-only-again">Revise Again Only (' + deckAgainCount + ')</button>' +
                '<button type="button" class="mr-pill-btn is-teal' + (ui.filterMode === 'unseen' ? ' is-on' : '') + '" id="mr-only-unseen">Unseen (' + deckUnseenCount + ')</button>' +
                '<button type="button" class="mr-pill-btn' + (ui.shuffled ? ' is-on' : '') + '" id="mr-shuffle">' + (ui.shuffled ? 'Shuffled ✓' : 'Shuffle') + '</button>' +
                '<button type="button" class="mr-pill-btn' + (ui.viewMode === 'list' ? ' is-on' : '') + '" id="mr-view-toggle">' + (ui.viewMode === 'list' ? 'Study Mode' : 'Quick Scan') + '</button>' +
                '</div>' +
                '</div>' +

                stageHtml +
                deckOverview
            );
        }

        function renderEmptyStage(deckAgainCount) {
            let title = 'No matching cards';
            let body = 'Clear your search or switch filter to view all cards in this deck.';
            if (ui.filterMode === 'again' && deckAgainCount === 0) {
                title = 'Zero cards flagged to Revise Again';
                body = 'Tap "1 · Revise Again" on any tricky card while studying to build your focused last-minute drill queue.';
            } else if (ui.filterMode === 'unseen') {
                title = 'You have seen every card here!';
                body = 'Switch to All Cards or Revise Again Only to keep drilling.';
            }
            return (
                '<div class="mr-empty">' +
                '<h3>' + esc(title) + '</h3>' +
                '<p>' + esc(body) + '</p>' +
                '<div class="mr-empty-actions">' +
                '<button type="button" class="ap-btn" id="mr-clear-filters">Show All Cards in Deck</button>' +
                '</div></div>'
            );
        }

        function renderCountdownTab(state) {
            const phases = data.countdown_phases || [];
            const allItems = phases.reduce((acc, p) => acc.concat(p.items || []), []);
            const totalSt = countChecks(allItems, state.countdown);

            const filterBtns = [
                '<button type="button" class="mr-pill-btn' + (ui.phaseFilter === 'all' ? ' is-on' : '') + '" data-phase="all">All 4 Phases (' + totalSt.done + '/' + totalSt.total + ')</button>'
            ];
            phases.forEach(p => {
                const pst = countChecks(p.items, state.countdown);
                filterBtns.push(
                    '<button type="button" class="mr-pill-btn' + (ui.phaseFilter === p.id ? ' is-on' : '') + '" data-phase="' + esc(p.id) + '">' +
                    esc(p.badge) + ' (' + pst.done + '/' + pst.total + ')</button>'
                );
            });

            const shown = ui.phaseFilter === 'all' ? phases : phases.filter(p => p.id === ui.phaseFilter);

            const cardsHtml = shown.map(p => {
                const pst = countChecks(p.items, state.countdown);
                const complete = pst.total > 0 && pst.done === pst.total;
                const itemsHtml = (p.items || []).map(item => {
                    const checked = Boolean(state.countdown && state.countdown[item.id]);
                    return (
                        '<label class="mr-check-item' + (checked ? ' is-done' : '') + '">' +
                        '<input type="checkbox" data-cd-check="' + esc(item.id) + '"' + (checked ? ' checked' : '') + '>' +
                        '<span class="mr-check-body">' +
                        '<span class="mr-check-title">' + esc(item.title) + '</span>' +
                        '<span class="mr-check-detail">' + esc(item.detail) + '</span>' +
                        '</span></label>'
                    );
                }).join('');

                return (
                    '<section class="mr-phase-card' + (complete ? ' is-complete' : '') + '">' +
                    '<div class="mr-phase-head">' +
                    '<span class="mr-phase-badge">' + esc(p.badge) + '</span>' +
                    '<span class="mr-phase-cnt">' + pst.done + ' / ' + pst.total + (complete ? ' Done ✓' : ' Done') + '</span>' +
                    '</div>' +
                    '<h2 class="mr-phase-title">' + esc(p.title) + '</h2>' +
                    '<p class="mr-phase-sub">' + esc(p.subtitle) + '</p>' +
                    '<div class="mr-phase-rule">' + esc(p.rule) + '</div>' +
                    '<div class="mr-check-list">' + itemsHtml + '</div>' +
                    (p.jump_deck
                        ? '<div class="mr-phase-foot"><button type="button" class="mr-pill-btn is-teal is-on" data-jump-deck="' + esc(p.jump_deck) + '">' + esc(p.jump_label || 'Open Flashcards') + ' →</button></div>'
                        : '') +
                    '</section>'
                );
            }).join('');

            return (
                '<div class="mr-section-bar">' +
                '<div class="mr-ctrl-row">' + filterBtns.join('') + '</div>' +
                '</div>' +
                cardsHtml
            );
        }

        function renderSetupTab(state) {
            const setupItems = data.desk_setup || [];
            const setupSt = countChecks(setupItems, state.setup);
            const scripts = data.rescue_scripts || [];
            const rescueSt = countChecks(scripts, state.rescues);

            const setupHtml = (
                '<section class="mr-setup-card">' +
                '<div class="mr-phase-head">' +
                '<span class="mr-phase-badge">15 Minutes Before Joining</span>' +
                '<span class="mr-phase-cnt">' + setupSt.done + ' / ' + setupSt.total + ' Ready</span>' +
                '</div>' +
                '<h2 class="mr-phase-title">Video Call &amp; Desk Setup</h2>' +
                '<p class="mr-phase-sub">Clear every check 15 minutes before the call so zero preventable glitches rattle your focus.</p>' +
                (setupSt.done === setupSt.total && setupSt.total > 0
                    ? '<div class="mr-green-banner">All ' + setupSt.total + ' desk checks are green. Take three slow breaths, smile, and join — Hojayega!</div>'
                    : '') +
                '<div class="mr-setup-grid">' +
                setupItems.map((item, idx) => {
                    const checked = Boolean(state.setup && state.setup[item.id]);
                    return (
                        '<label class="mr-check-item' + (checked ? ' is-done' : '') + '">' +
                        '<input type="checkbox" data-setup-check="' + esc(item.id) + '"' + (checked ? ' checked' : '') + '>' +
                        '<span class="mr-check-body">' +
                        '<span class="mr-check-title">' + (idx + 1) + '. ' + esc(item.title) + '</span>' +
                        '<span class="mr-check-detail">' + esc(item.detail) + '</span>' +
                        '</span></label>'
                    );
                }).join('') +
                '</div>' +
                '<div class="mr-phase-foot">' +
                '<button type="button" class="mr-pill-btn" id="mr-clear-setup">Uncheck All for Next Interview</button>' +
                '</div>' +
                '</section>'
            );

            const jumpPills = scripts.map(sc =>
                '<a class="mr-pill-btn" href="#' + esc(sc.id) + '" style="text-decoration:none;">' + esc(sc.badge) + '</a>'
            ).join('');

            const scriptsHtml = (
                '<section>' +
                '<div class="mr-section-bar">' +
                '<h2 class="ap-h2" style="margin:4px 0;">5 Instant Emergency Rescue Scripts</h2>' +
                '<span class="mr-phase-cnt">' + rescueSt.done + ' / ' + rescueSt.total + ' Practised Aloud</span>' +
                '</div>' +
                '<div class="mr-rescue-jump">' + jumpPills + '</div>' +
                '<div class="mr-rescue-list">' +
                scripts.map((sc, idx) => {
                    const done = Boolean(state.rescues && state.rescues[sc.id]);
                    return (
                        '<article class="mr-rescue-card' + (done ? ' is-practised' : '') + '" id="' + esc(sc.id) + '">' +
                        '<div class="mr-rescue-head">' +
                        '<span class="mr-rescue-badge">Rescue ' + (idx + 1) + ' · ' + esc(sc.badge) + '</span>' +
                        (done ? '<span class="mr-stat-pill is-got">Practised Aloud ✓</span>' : '') +
                        '</div>' +
                        '<h3 class="mr-rescue-title">' + esc(sc.title) + '</h3>' +
                        '<p class="mr-rescue-mindset"><strong>3-Second Mindset:</strong> ' + esc(sc.mindset) + '</p>' +
                        '<blockquote class="mr-rescue-quote">' + esc(sc.say) + '</blockquote>' +
                        '<p class="mr-rescue-next"><strong>Next Move:</strong> ' + esc(sc.followup) + '</p>' +
                        '<p class="mr-rescue-avoid"><strong>Avoid:</strong> ' + esc(sc.avoid) + '</p>' +
                        '<div class="mr-rescue-actions">' +
                        '<button type="button" class="mr-pill-btn is-teal' + (done ? ' is-on' : '') + '" data-rescue-done="' + esc(sc.id) + '">' + (done ? 'Practised Aloud ✓' : 'Mark Practised Aloud') + '</button>' +
                        '<button type="button" class="mr-pill-btn" data-copy-rescue="' + esc(sc.id) + '">Copy Exact Wording</button>' +
                        '</div>' +
                        '</article>'
                    );
                }).join('') +
                '</div>' +
                '</section>'
            );

            return setupHtml + scriptsHtml;
        }

        function render() {
            if (!data) return;
            const state = adapter.get();
            const allCountdownItems = (data.countdown_phases || []).reduce((acc, p) => acc.concat(p.items || []), []);
            const cdSt = countChecks(allCountdownItems, state.countdown);
            const setupSt = countChecks(data.desk_setup, state.setup);

            const tabBtn = (id, label, sub) =>
                '<button type="button" class="mr-tab' + (ui.tab === id ? ' is-active' : '') + '" role="tab" aria-selected="' + (ui.tab === id ? 'true' : 'false') + '" data-tab="' + id + '">' +
                '<span>' + esc(label) + '</span>' +
                '<span class="mr-tab-sub">' + esc(sub) + '</span>' +
                '</button>';

            let tabBody = '';
            if (ui.tab === 'flashcards') tabBody = renderFlashcardsTab(state);
            else if (ui.tab === 'countdown') tabBody = renderCountdownTab(state);
            else tabBody = renderSetupTab(state);

            mount.innerHTML =
                '<div class="mr-hero">' +
                '<p class="mr-day">Day 6 · Interviews</p>' +
                '<h1 class="ap-title">48-Hour Marathon Revision &amp; <span class="ap-mark">Cockpit</span></h1>' +
                '<p class="mr-hero-sub">' + esc(data.subtitle) + '</p>' +
                '</div>' +

                renderCockpit(state) +

                '<div class="mr-tabs" role="tablist" aria-label="Cockpit sections">' +
                tabBtn('flashcards', 'Flashcards', '200 · 10 Decks') +
                tabBtn('countdown', '48-Hour Plan', cdSt.done + '/' + cdSt.total + ' Checked') +
                tabBtn('setup', 'Desk & Rescues', setupSt.done + '/' + setupSt.total + ' + 5 Scripts') +
                '</div>' +

                tabBody +

                '<div class="mr-foot-tools">' +
                '<span>Your mastery progress saves automatically across sessions.</span>' +
                '<div class="mr-ctrl-row">' +
                '<button type="button" class="mr-pill-btn" id="mr-print">Print Current View</button>' +
                '<button type="button" class="mr-reset-btn" id="mr-reset-all">' +
                (ui.confirmReset ? 'Tap Again to Confirm Full Reset' : 'Reset Flashcard Progress') +
                '</button>' +
                '</div>' +
                '</div>';
        }

        // ---------------- Event Delegation ----------------

        mount.addEventListener('click', e => {
            const tab = e.target.closest('[data-tab]');
            if (tab) {
                ui.tab = tab.getAttribute('data-tab');
                render();
                return;
            }

            const deckBtn = e.target.closest('[data-deck]');
            if (deckBtn) {
                const deckId = deckBtn.getAttribute('data-deck');
                ui.deck = deckId;
                adapter.update(s => { s.activeDeck = deckId; return s; });
                rebuildQueue(null);
                render();
                return;
            }

            const jumpBtn = e.target.closest('[data-jump-deck]');
            if (jumpBtn) {
                const deckId = jumpBtn.getAttribute('data-jump-deck');
                ui.tab = 'flashcards';
                ui.deck = deckId;
                ui.filterMode = 'all';
                ui.viewMode = 'study';
                adapter.update(s => { s.activeDeck = deckId; return s; });
                rebuildQueue(null);
                render();
                if (root.scrollTo) root.scrollTo({ top: 0, behavior: 'smooth' });
                return;
            }

            if (e.target.id === 'mr-only-again') {
                ui.filterMode = ui.filterMode === 'again' ? 'all' : 'again';
                rebuildQueue(null);
                render();
                return;
            }

            if (e.target.id === 'mr-only-unseen') {
                ui.filterMode = ui.filterMode === 'unseen' ? 'all' : 'unseen';
                rebuildQueue(null);
                render();
                return;
            }

            if (e.target.id === 'mr-shuffle') {
                ui.shuffled = !ui.shuffled;
                rebuildQueue(null);
                showToast(ui.shuffled ? 'Deck shuffled' : 'Back to deck order');
                render();
                return;
            }

            if (e.target.id === 'mr-view-toggle') {
                ui.viewMode = ui.viewMode === 'list' ? 'study' : 'list';
                render();
                return;
            }

            if (e.target.id === 'mr-clear-filters') {
                ui.filterMode = 'all';
                ui.query = '';
                rebuildQueue(null);
                render();
                return;
            }

            if (e.target.closest('#mr-flashcard') || e.target.id === 'mr-flip-btn') {
                toggleFlip();
                return;
            }

            if (e.target.id === 'mr-mark-again') {
                const c = currentCard();
                if (c) rateCard(c.id, 'again', true);
                return;
            }

            if (e.target.id === 'mr-mark-got') {
                const c = currentCard();
                if (c) rateCard(c.id, 'got', true);
                return;
            }

            if (e.target.id === 'mr-prev') {
                stepCard(-1);
                return;
            }

            if (e.target.id === 'mr-next') {
                stepCard(1);
                return;
            }

            if (e.target.id === 'mr-drill-again') {
                ui.filterMode = 'again';
                rebuildQueue(null);
                render();
                return;
            }

            if (e.target.id === 'mr-restart-pass') {
                rebuildQueue(null);
                render();
                return;
            }

            if (e.target.id === 'mr-next-deck') {
                const decks = data.decks || [];
                const curIdx = decks.findIndex(d => d.id === ui.deck);
                const nextDeck = decks[(curIdx + 1) % decks.length];
                if (nextDeck) {
                    ui.deck = nextDeck.id;
                    ui.filterMode = 'all';
                    adapter.update(s => { s.activeDeck = nextDeck.id; return s; });
                    rebuildQueue(null);
                    render();
                }
                return;
            }

            const listRate = e.target.closest('[data-list-rate]');
            if (listRate) {
                const cid = listRate.getAttribute('data-cid');
                const val = listRate.getAttribute('data-list-rate');
                rateCard(cid, val, false);
                return;
            }

            const phaseBtn = e.target.closest('[data-phase]');
            if (phaseBtn) {
                ui.phaseFilter = phaseBtn.getAttribute('data-phase');
                render();
                return;
            }

            if (e.target.id === 'mr-clear-setup') {
                adapter.update(s => { s.setup = {}; return s; });
                showToast('Desk checklist reset for your next interview');
                render();
                return;
            }

            const rescueDone = e.target.closest('[data-rescue-done]');
            if (rescueDone) {
                const id = rescueDone.getAttribute('data-rescue-done');
                adapter.update(s => {
                    s.rescues = s.rescues || {};
                    s.rescues[id] = !s.rescues[id];
                    return s;
                });
                render();
                return;
            }

            const copyBtn = e.target.closest('[data-copy-rescue]');
            if (copyBtn) {
                const id = copyBtn.getAttribute('data-copy-rescue');
                const found = (data.rescue_scripts || []).find(sc => sc.id === id);
                if (found && root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
                    root.navigator.clipboard.writeText(found.say)
                        .then(() => showToast('Rescue wording copied'))
                        .catch(() => showToast('Select and copy the quote above'));
                } else {
                    showToast('Select and copy the quote above');
                }
                return;
            }

            if (e.target.id === 'mr-print') {
                if (root.print) root.print();
                return;
            }

            if (e.target.id === 'mr-reset-all') {
                if (!ui.confirmReset) {
                    ui.confirmReset = true;
                    render();
                    if (resetTimer) clearTimeout(resetTimer);
                    resetTimer = setTimeout(() => { ui.confirmReset = false; render(); }, 4200);
                    return;
                }
                ui.confirmReset = false;
                if (resetTimer) clearTimeout(resetTimer);
                adapter.update(s => { s.cards = {}; return s; });
                ui.filterMode = 'all';
                rebuildQueue(null);
                showToast('Flashcard mastery progress reset');
                render();
            }
        });

        mount.addEventListener('change', e => {
            const cd = e.target.closest('[data-cd-check]');
            if (cd) {
                const id = cd.getAttribute('data-cd-check');
                adapter.update(s => {
                    s.countdown = s.countdown || {};
                    s.countdown[id] = cd.checked;
                    return s;
                });
                render();
                return;
            }
            const ds = e.target.closest('[data-setup-check]');
            if (ds) {
                const id = ds.getAttribute('data-setup-check');
                adapter.update(s => {
                    s.setup = s.setup || {};
                    s.setup[id] = ds.checked;
                    return s;
                });
                render();
            }
        });

        mount.addEventListener('input', e => {
            if (e.target.id === 'mr-search') {
                const pos = e.target.selectionStart;
                ui.query = e.target.value;
                rebuildQueue(null);
                render();
                const input = root.document.getElementById('mr-search');
                if (input) {
                    input.focus();
                    try { input.setSelectionRange(pos, pos); } catch (_) {}
                }
            }
        });

        // Mobile touch swipe left/right on flashcard
        mount.addEventListener('touchstart', e => {
            if (!e.target.closest('#mr-flashcard') || !e.touches || !e.touches.length) return;
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
        }, { passive: true });

        mount.addEventListener('touchend', e => {
            if (!e.target.closest('#mr-flashcard') || !e.changedTouches || !e.changedTouches.length) return;
            const dx = e.changedTouches[0].clientX - touchStartX;
            const dy = e.changedTouches[0].clientY - touchStartY;
            if (Math.abs(dx) > 58 && Math.abs(dy) < 46) {
                if (dx < 0) stepCard(1);
                else stepCard(-1);
            }
        }, { passive: true });

        // Keyboard shortcuts: Space flip, 1 Revise Again, 2 Got It, Left/Right step, S shuffle
        root.document.addEventListener('keydown', e => {
            if (!data || ui.tab !== 'flashcards' || ui.viewMode !== 'study') return;
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable)) return;

            if (e.code === 'Space' || e.key === ' ' || (e.key === 'Enter' && e.target && e.target.id === 'mr-flashcard')) {
                e.preventDefault();
                toggleFlip();
            } else if (e.key === '1') {
                const c = currentCard();
                if (c && !ui.sessionDone) { e.preventDefault(); rateCard(c.id, 'again', true); }
            } else if (e.key === '2') {
                const c = currentCard();
                if (c && !ui.sessionDone) { e.preventDefault(); rateCard(c.id, 'got', true); }
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                stepCard(-1);
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                stepCard(1);
            } else if (e.key === 's' || e.key === 'S') {
                e.preventDefault();
                ui.shuffled = !ui.shuffled;
                rebuildQueue(null);
                showToast(ui.shuffled ? 'Deck shuffled' : 'Back to deck order');
                render();
            }
        });

        adapter.subscribe(() => render());

        Promise.all([
            fetch(DATA_URL).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
            gateReady,
        ])
            .then(([json]) => {
                data = json;
                cardMap = {};
                deckMap = {};
                (data.cards || []).forEach(c => { cardMap[c.id] = c; });
                (data.decks || []).forEach(d => { deckMap[d.id] = d; });
                const saved = adapter.get();
                if (saved.activeDeck && (saved.activeDeck === 'all' || deckMap[saved.activeDeck])) {
                    ui.deck = saved.activeDeck;
                }
                rebuildQueue(null);
                render();
            })
            .catch(() => {
                mount.innerHTML = '<div class="ap-card">Could not load the revision flashcards right now. Refresh the page and try again.</div>';
            });
    }

    return {
        TOOL,
        defaultState,
        mergeState,
        cardStatus,
        computeStats,
        deckStats,
        filterCards,
        shuffleList,
        requeueAhead,
        countChecks,
        start,
    };
});
