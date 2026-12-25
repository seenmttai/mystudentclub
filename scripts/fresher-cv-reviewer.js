/**
 * AI CV Reviewer, CA Fresher Program mode (page: /cv-reviewer/).
 *
 * A student of the CA Fresher Program picks the domain the CV is for. The request then carries the domain and the
 * CV's text, and the reviewer adds three sections to the report: CV_CHECKLIST (the 20 checks of the CV Checklist a
 * reviewer can see, PASS or FAIL), DEFEND_LINES (lines the student could not defend in an interview) and
 * DOMAIN_KEYWORDS (the domain's keywords on the CV and the ones missing). This file draws them as one card at the top
 * of the Audit tab, with the four checks only the student can do in the file. Other students see no change.
 *
 * Browser: window.MSCFresherReviewer (load after /scripts/fresher-programme.js, before cv-reviewer.js).
 * Node (tests): require('./scripts/fresher-cv-reviewer.js') gives the parsers and the card builder.
 */
(function (root) {
    'use strict';

    // Courses that open fresher mode: the programme's slug and the LMS aliases that map to it.
    const COURSES = ['msc-ca-freshers-program', 'msc-ca-fresher-program', 'msc-ca-freshers', 'ca-freshers-program',
        'ca-freshers', 'freshers'];
    const CHECKLIST_URL = '/msc-ca-fresher-program/cv-checklist/cv-checklist.json';
    const CHECKLIST_ROW = '/learning-management-system/course?course=msc-ca-freshers-program&session=3&resource=CV+Checklist';
    const DOMAIN_KEY = 'msc.fresher.cvReviewerDomain';
    const SETTINGS_KEY = 'msc.fresher.settings';
    const TEXT_LIMIT = 20000;

    function programme() {
        return root.MSCFresherProgramme || (typeof require === 'function'
            ? (() => { try { return require('./fresher-programme.js'); } catch (_) { return {}; } })() : {});
    }

    function domains() {
        const list = programme().domains;
        return Array.isArray(list) ? list.filter(d => d && d.slug && d.label) : [];
    }

    function normaliseDomain(value) {
        const slug = String(value || '').trim().toLowerCase();
        if (!slug) return null;
        if (domains().some(d => d.slug === slug)) return slug;
        const aliases = programme().domainAliases || {};
        return Object.prototype.hasOwnProperty.call(aliases, slug) ? aliases[slug] : null;
    }

    function domainLabel(slug) {
        const hit = domains().find(d => d.slug === slug);
        return hit ? hit.label : '';
    }

    // ---------- Reading the report ----------

    function section(text, name) {
        const report = String(text || '');
        const start = report.indexOf('<<<' + name + '>>>');
        if (start < 0) return null;
        const end = report.indexOf('<<<END_' + name + '>>>', start);
        const body = end < 0 ? report.slice(start + name.length + 6) : report.slice(start + name.length + 6, end);
        return body.replace(/^\s*\*\*\s*/, '').replace(/\s*\*\*\s*$/, '').trim();
    }

    /** Drops one pair of wrapping quotes, only when it is the only pair ("a" / "b" keeps its quotes). */
    function unquote(value) {
        const v = String(value || '').trim().replace(/^\*+|\*+$/g, '').trim();
        const m = /^["“]([^"“”]*)["”]$/.exec(v);
        return m ? m[1].trim() : v;
    }

    /** CV_CHECKLIST → [{ id, status: 'PASS'|'FAIL', seen, fix }], in the report's order, one row per id. */
    function parseChecklist(text) {
        const body = section(text, 'CV_CHECKLIST');
        if (body === null) return [];
        const rows = [];
        const seenIds = new Set();
        body.split('\n').forEach(line => {
            const m = /^[\s*>•-]*\**\s*\[([a-z-]+)\]\**\s*:?\s*\**\s*(PASS|FAIL)\b\**\s*(.*)$/i.exec(line);
            if (!m || seenIds.has(m[1])) return;
            seenIds.add(m[1]);
            // Split only before a label: a quoted CV line may itself hold a "|".
            const parts = m[3].replace(/^\s*\|\s*/, '').split(/\s*\|\s*(?=\**\s*(?:Seen|Fix)\s*\**\s*:)/i).filter(Boolean);
            const field = name => {
                const hit = parts.find(p => new RegExp('^\\**\\s*' + name + '\\s*\\**\\s*:', 'i').test(p));
                return hit ? unquote(hit.replace(new RegExp('^\\**\\s*' + name + '\\s*\\**\\s*:', 'i'), '')) : '';
            };
            rows.push({ id: m[1], status: m[2].toUpperCase(), seen: field('Seen'), fix: field('Fix') });
        });
        return rows;
    }

    /** DEFEND_LINES → [{ line, problem, question, fix }] ([] for "None."). */
    function parseDefend(text) {
        const body = section(text, 'DEFEND_LINES');
        if (!body) return [];
        const points = body.split(/<<\s*POINT\s*>>/).slice(1).map(chunk => chunk.split(/<<\s*END_POINT\s*>>/)[0]);
        return points.map(chunk => {
            const field = name => {
                const m = new RegExp('^\\s*[*-]*\\s*\\**' + name + '\\**\\s*:\\s*\\**(.*)$', 'im').exec(chunk);
                return m ? unquote(m[1]) : '';
            };
            return { line: field('Line'), problem: field('Problem'), question: field('Question you will get'), fix: field('Fix') };
        }).filter(p => p.line);
    }

    /** DOMAIN_KEYWORDS → { domain, present: [..], missing: [{ term, where }], close }. */
    function parseKeywords(text) {
        const body = section(text, 'DOMAIN_KEYWORDS');
        if (!body) return null;
        const out = { domain: '', present: [], missing: [], close: '' };
        body.split('\n').map(l => l.trim()).filter(Boolean).forEach(line => {
            const plain = line.replace(/^\*\*([^*]+)\*\*/, '$1');
            let m;
            if ((m = /^\**\s*Domain\s*\**\s*:\s*\**\s*(.+?)\**$/i.exec(plain))) { out.domain = m[1].trim(); return; }
            if ((m = /^\**\s*On your CV\s*\**\s*:\s*\**\s*(.*?)\**$/i.exec(plain))) {
                const v = m[1].trim();
                out.present = /^(none|none yet|-)\.?$/i.test(v) ? [] : v.split(/\s*[,;]\s*/).map(s => s.replace(/\.$/, '')).filter(Boolean);
                return;
            }
            if ((m = /^[*•-]\s*\*\*(.+?)\*\*\s*:?\s*(.*)$/.exec(line))) {
                out.missing.push({ term: m[1].replace(/:$/, '').trim(), where: m[2].trim() });
                return;
            }
            out.close = line.replace(/\*\*/g, '');
        });
        return out;
    }

    /** A saved review row from a fresher review ("fresher-<domain>"): scored on the checklist, kept off the board. */
    function isFresherReviewRow(row) {
        const role = row && (row.target_role !== undefined ? row.target_role : row.review_data && row.review_data.target_role);
        return String(role || '').startsWith('fresher');
    }

    function hasFresherReport(text) {
        return parseChecklist(text).length > 0;
    }

    // ---------- Course links (only to rows that are in the course today) ----------

    function rowIsLive(title) {
        const notLive = programme().rowsNotLive;
        return !(Array.isArray(notLive) && notLive.some(row => row && row.title === title));
    }

    function liveLink(link) {
        if (!link || !link.href) return null;
        const m = /[?&]resource=([^&]+)/.exec(link.href);
        if (m) {
            let title = '';
            try { title = decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (_) { return null; }
            if (!rowIsLive(title)) return null;
        }
        return link;
    }

    // ---------- Building the card ----------

    function el(doc, tag, cls, text) {
        const node = doc.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    }

    /** A list showing its first `keep` items, the rest folded under "Show N more" (keeps the card short on a phone). */
    function foldedList(doc, cls, nodes, keep) {
        const wrap = doc.createDocumentFragment();
        const head = el(doc, 'ul', cls);
        nodes.slice(0, keep).forEach(node => head.appendChild(node));
        wrap.appendChild(head);
        if (nodes.length > keep) {
            const more = el(doc, 'details', 'fcr-more');
            more.appendChild(el(doc, 'summary', null, 'Show ' + (nodes.length - keep) + ' more'));
            const rest = el(doc, 'ul', cls);
            nodes.slice(keep).forEach(node => rest.appendChild(node));
            more.appendChild(rest);
            wrap.appendChild(more);
        }
        return wrap;
    }

    function linkButton(doc, link) {
        const a = el(doc, 'a', 'fcr-link', link.label);
        a.href = link.href;
        return a;
    }

    /**
     * The fresher card for one report, or null when the report has no fresher sections.
     * opts: { checklist: the CV Checklist JSON ({ items }), pages: number of PDF pages (optional) }
     */
    function buildCard(doc, text, opts) {
        const o = opts || {};
        const rows = parseChecklist(text);
        if (!rows.length) return null;
        const items = (o.checklist && Array.isArray(o.checklist.items)) ? o.checklist.items : [];
        const byId = id => items.find(item => item.id === id) || null;
        const reviewerRows = rows.filter(r => !byId(r.id) || !byId(r.id).rubric || byId(r.id).rubric.by === 'reviewer');
        const passed = reviewerRows.filter(r => r.status === 'PASS').length;
        const failed = reviewerRows.filter(r => r.status === 'FAIL');
        const keywords = parseKeywords(text);
        const defend = parseDefend(text);

        const card = el(doc, 'div', 'fcr-card');
        card.id = 'fresherReviewCard';
        const head = el(doc, 'div', 'fcr-head');
        head.appendChild(el(doc, 'p', 'fcr-kicker', 'CA Fresher Program' + (keywords && keywords.domain ? ' · ' + keywords.domain : '')));
        head.appendChild(el(doc, 'h3', 'fcr-title', 'CV Checklist: ' + passed + ' of ' + reviewerRows.length + ' pass'));
        const bar = el(doc, 'div', 'fcr-bar');
        const fill = el(doc, 'span', 'fcr-bar-fill');
        fill.style.width = (reviewerRows.length ? Math.round(passed * 100 / reviewerRows.length) : 0) + '%';
        bar.appendChild(fill);
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', passed + ' of ' + reviewerRows.length + ' checks pass');
        head.appendChild(bar);
        card.appendChild(head);

        // Failed checks first: what to fix, with the course row that fixes it.
        const fixes = el(doc, 'div', 'fcr-block');
        fixes.appendChild(el(doc, 'h4', 'fcr-h', failed.length ? 'Fix these ' + failed.length : 'Every check I can see passes'));
        if (failed.length) {
            const list = el(doc, 'ol', 'fcr-list');
            failed.forEach(row => {
                const item = byId(row.id);
                const li = el(doc, 'li', 'fcr-item fcr-fail');
                li.appendChild(el(doc, 'p', 'fcr-check', item ? item.check : 'Checklist point'));
                if (row.seen) li.appendChild(el(doc, 'p', 'fcr-seen', 'On your CV: ' + row.seen));
                if (row.fix) li.appendChild(el(doc, 'p', 'fcr-fix', 'Fix: ' + row.fix));
                const links = item ? [item.fix].concat(item.also || []).map(liveLink).filter(Boolean) : [];
                if (links.length) {
                    const wrap = el(doc, 'p', 'fcr-links');
                    links.forEach(link => wrap.appendChild(linkButton(doc, link)));
                    li.appendChild(wrap);
                }
                list.appendChild(li);
            });
            fixes.appendChild(list);
        }
        const passedRows = reviewerRows.filter(r => r.status === 'PASS');
        if (passedRows.length) {
            const more = el(doc, 'details', 'fcr-passed');
            more.appendChild(el(doc, 'summary', null, passedRows.length + ' checks pass'));
            const list = el(doc, 'ul', 'fcr-list fcr-list-plain');
            passedRows.forEach(row => {
                const item = byId(row.id);
                list.appendChild(el(doc, 'li', 'fcr-item fcr-pass', item ? item.check : row.id));
            });
            more.appendChild(list);
            fixes.appendChild(more);
        }
        card.appendChild(fixes);

        // Lines the student could not defend.
        const def = el(doc, 'div', 'fcr-block');
        def.appendChild(el(doc, 'h4', 'fcr-h', defend.length ? 'Lines you cannot defend yet (' + defend.length + ')' : 'Lines you cannot defend yet: none'));
        if (defend.length) {
            const items = defend.map(p => {
                const li = el(doc, 'li', 'fcr-item fcr-defend');
                li.appendChild(el(doc, 'p', 'fcr-quote', /^["“]/.test(p.line) ? p.line : '“' + p.line + '”'));
                if (p.problem) li.appendChild(el(doc, 'p', 'fcr-seen', p.problem));
                if (p.question) li.appendChild(el(doc, 'p', 'fcr-question', 'You will be asked: ' + p.question));
                if (p.fix) li.appendChild(el(doc, 'p', 'fcr-fix', 'Fix: ' + p.fix));
                return li;
            });
            def.appendChild(foldedList(doc, 'fcr-list', items, 2));
        }
        card.appendChild(def);

        // The domain's keywords.
        if (keywords) {
            const kw = el(doc, 'div', 'fcr-block');
            kw.appendChild(el(doc, 'h4', 'fcr-h', (keywords.domain || 'Domain') + ' keywords'));
            kw.appendChild(el(doc, 'p', 'fcr-seen', 'On your CV: ' + (keywords.present.length ? keywords.present.join(', ') : 'none yet')));
            if (keywords.missing.length) {
                const items = keywords.missing.map(m => {
                    const li = el(doc, 'li', 'fcr-item');
                    const p = el(doc, 'p', 'fcr-kw');
                    p.appendChild(el(doc, 'strong', null, m.term));
                    if (m.where) p.appendChild(doc.createTextNode(': ' + m.where));
                    li.appendChild(p);
                    return li;
                });
                kw.appendChild(foldedList(doc, 'fcr-list', items, 3));
            }
            if (keywords.close) kw.appendChild(el(doc, 'p', 'fcr-note', keywords.close));
            const link = liveLink({ label: 'Open Keywords by Domain', href: '/learning-management-system/course?course=msc-ca-freshers-program&session=3&resource=Keywords+by+Domain' });
            if (link) {
                const wrap = el(doc, 'p', 'fcr-links');
                wrap.appendChild(linkButton(doc, link));
                kw.appendChild(wrap);
            }
            card.appendChild(kw);
        }

        // The four checks only the student can do in the file.
        const own = items.filter(item => item.rubric && item.rubric.by === 'student');
        if (own.length) {
            const yours = el(doc, 'div', 'fcr-block');
            yours.appendChild(el(doc, 'h4', 'fcr-h', 'Check these ' + own.length + ' in your file'));
            const list = el(doc, 'ul', 'fcr-list fcr-list-plain');
            own.forEach(item => {
                const li = el(doc, 'li', 'fcr-item');
                li.appendChild(el(doc, 'p', 'fcr-check', item.check));
                if (item.id === 'one-page' && Number(o.pages) > 1) {
                    li.appendChild(el(doc, 'p', 'fcr-fix', 'Your PDF has ' + Number(o.pages) + ' pages. Cut it to one.'));
                }
                list.appendChild(li);
            });
            yours.appendChild(list);
            const link = liveLink({ label: 'Open the CV Checklist', href: CHECKLIST_ROW });
            if (link) {
                const wrap = el(doc, 'p', 'fcr-links');
                wrap.appendChild(linkButton(doc, link));
                yours.appendChild(wrap);
            }
            card.appendChild(yours);
        }
        return card;
    }

    /** All text of the PDF (pdf.js document), page by page, for the keyword search. '' when there is no text layer. */
    async function extractText(pdfDocument) {
        if (!pdfDocument || typeof pdfDocument.getPage !== 'function') return '';
        let text = '';
        for (let i = 1; i <= pdfDocument.numPages && text.length < TEXT_LIMIT; i++) {
            const page = await pdfDocument.getPage(i);
            const content = await page.getTextContent();
            text += content.items.map(item => (item.str || '') + (item.hasEOL ? '\n' : ' ')).join('') + '\n';
        }
        return text.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim().slice(0, TEXT_LIMIT);
    }

    // ---------- Browser glue ----------

    const state = { enrolled: false, checklist: null, checklistPromise: null, pages: 0 };

    function storageGet(key) {
        try { return root.localStorage ? root.localStorage.getItem(key) : null; } catch (_) { return null; }
    }
    function storageSet(key, value) {
        try { if (root.localStorage) root.localStorage.setItem(key, value); } catch (_) { /* private mode */ }
    }

    /** The domain to start with: ?domain= in the link, else the last one picked here, else "my domain" of the programme. */
    function startDomain() {
        let fromUrl = null;
        try { fromUrl = new URLSearchParams(root.location.search).get('domain'); } catch (_) { /* no location */ }
        let mine = null;
        try { mine = JSON.parse(storageGet(SETTINGS_KEY) || '{}').data.myDomain; } catch (_) { /* not set */ }
        return normaliseDomain(fromUrl) || normaliseDomain(storageGet(DOMAIN_KEY)) || normaliseDomain(mine) || '';
    }

    function picker() {
        return root.document ? root.document.getElementById('fresherDomainPicker') : null;
    }
    function select() {
        return root.document ? root.document.getElementById('fresherDomainSelect') : null;
    }

    function mountPicker() {
        const sel = select();
        if (!sel || sel.options.length > 1) return;
        domains().forEach(d => {
            const option = root.document.createElement('option');
            option.value = d.slug;
            option.textContent = d.label;
            sel.appendChild(option);
        });
        sel.value = startDomain();
        sel.addEventListener('change', () => storageSet(DOMAIN_KEY, sel.value || ''));
    }

    function loadChecklist() {
        if (state.checklist) return Promise.resolve(state.checklist);
        if (!state.checklistPromise && typeof root.fetch === 'function') {
            state.checklistPromise = root.fetch(CHECKLIST_URL, { cache: 'no-cache' })
                .then(r => (r.ok ? r.json() : null))
                .then(json => { state.checklist = json && Array.isArray(json.items) ? json : null; return state.checklist; })
                .catch(() => null);
        }
        return state.checklistPromise || Promise.resolve(null);
    }

    /** Show the domain picker to a student of the CA Fresher Program (from the page's enrolment check). */
    function setEnrolled(enrolled) {
        state.enrolled = !!enrolled;
        const box = picker();
        if (!box) return;
        if (state.enrolled) { mountPicker(); loadChecklist(); }
        box.hidden = !state.enrolled;
    }

    function chosenDomain() {
        const sel = select();
        return state.enrolled && sel ? normaliseDomain(sel.value) : null;
    }

    /** Extra fields for the review request: {} unless a fresher student picked a domain. */
    async function requestFields(pdfDocument, pageCount) {
        const domain = chosenDomain();
        state.pages = Number(pageCount) || 0;
        if (!domain) return {};
        let text = '';
        try { text = await extractText(pdfDocument); } catch (_) { text = ''; }
        return { mode: 'fresher', fresher_domain: domain, pdf_text: text };
    }

    /**
     * The review ran without the fresher part (the monthly limit put every review on the smallest model): one line
     * where the card goes, so the student does not read the missing score as a broken page or a perfect CV.
     */
    function buildSkipped(doc) {
        const card = el(doc, 'div', 'fcr-card fcr-skipped');
        card.id = 'fresherReviewCard';
        card.appendChild(el(doc, 'p', 'fcr-kicker', 'CA Fresher Program'));
        card.appendChild(el(doc, 'p', 'fcr-note', 'This review ran without your CV Checklist score. Tick the 24 checks yourself on the CV Checklist; the review below still applies.'));
        const link = liveLink({ label: 'Open the CV Checklist', href: CHECKLIST_ROW });
        if (link) {
            const wrap = el(doc, 'p', 'fcr-links');
            wrap.appendChild(linkButton(doc, link));
            card.appendChild(wrap);
        }
        return card;
    }

    function showSkipped() {
        clear();
        const host = root.document && root.document.getElementById('subtab-audit');
        if (host) host.insertBefore(buildSkipped(root.document), host.firstChild);
    }

    function clear() {
        const old = root.document && root.document.getElementById('fresherReviewCard');
        if (old && old.parentNode) old.parentNode.removeChild(old);
    }

    /** Draw the card above the Audit tab's sections (does nothing for a report without fresher sections). */
    function render(text, pages) {
        clear();
        if (!root.document || !hasFresherReport(text)) return;
        const host = root.document.getElementById('subtab-audit');
        if (!host) return;
        // The page count belongs to the review just run; a review reopened from history has none.
        const pageCount = pages === undefined ? state.pages : pages;
        state.pages = 0;
        const draw = checklist => {
            clear();
            const card = buildCard(root.document, text, { checklist, pages: pageCount });
            if (card) host.insertBefore(card, host.firstChild);
        };
        draw(state.checklist);
        if (!state.checklist) loadChecklist().then(json => { if (json) draw(json); });
    }

    const api = Object.freeze({
        COURSES, CHECKLIST_URL, TEXT_LIMIT,
        domains, normaliseDomain, domainLabel,
        parseChecklist, parseDefend, parseKeywords, hasFresherReport, isFresherReviewRow, liveLink, buildCard, extractText,
        setEnrolled, requestFields, render, clear, loadChecklist, startDomain, buildSkipped, showSkipped
    });
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherReviewer = api;
})(typeof window !== 'undefined' ? window : globalThis);
