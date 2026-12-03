/**
 * Personal CV Review, MSC CA Fresher Program (page: /msc-ca-fresher-program/personal-cv-review/).
 *
 * Step 1: the student picks the domain and uploads the CV (PDF or Word). The first review comes back at once from the
 * cv-reviewer Worker (route /personal), written by Claude in Padam's review format: what is working, what to change
 * section by section with the rewritten line, what to cut, the three fixes that matter most, and his closing line.
 * Step 2: every later CV (the redraft) goes to the team's queue with the first review attached; Padam and his team
 * reply within a week, and the reply shows here. The page lists every review the student has had.
 *
 * Browser: window.MSCPersonalCvReview (after /scripts/fresher-programme.js and /scripts/fresher-cv-reviewer.js).
 * Node (tests): require('./scripts/fresher-personal-cv-review.js') gives the parsers, the Word reader and the views.
 */
(function (root) {
    'use strict';

    const WORKER_URL = 'https://cv-reviewer.bhansalimanan55.workers.dev/personal';
    const FILE_LIMIT = 5 * 1024 * 1024;
    const PAGE_LIMIT = 3;
    const PAGE_SCALE = 1.5;
    const JPEG_QUALITY = 0.85;
    const TEXT_LIMIT = 20000;
    const NOTE_LIMIT = 500;
    const CHECKLIST_ROW = '/learning-management-system/course?course=msc-ca-freshers-program&session=3&resource=CV+Checklist';
    const REVIEWER_URL = '/cv-reviewer/';
    const CLOSING = ['Make these changes and send me your redrafted CV once done.', 'Hojayega'];
    const HEADINGS = {
        'HEADER': 'Header', 'SUMMARY': 'Summary', 'EDUCATION': 'Education', 'WORK EXPERIENCE': 'Work experience',
        'PROJECTS AND JOB SIMULATIONS': 'Projects and job simulations', 'SKILLS AND OTHER SECTIONS': 'Skills and other sections',
        'FORMATTING': 'Formatting'
    };
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    function reviewer() {
        return root.MSCFresherReviewer || (typeof require === 'function'
            ? (() => { try { return require('./fresher-cv-reviewer.js'); } catch (_) { return null; } })() : null);
    }

    // ---------- Reading the review ----------

    function section(text, name) {
        const report = String(text || '');
        const start = report.indexOf('<<<' + name + '>>>');
        if (start < 0) return null;
        const end = report.indexOf('<<<END_' + name + '>>>', start);
        if (end < 0) return null;
        return report.slice(start + name.length + 6, end).replace(/^\s*\*\*\s*/, '').replace(/\s*\*\*\s*$/, '').trim();
    }

    // The CV Checklist's 24 check ids (the same ids as cv-checklist.json; a test keeps them equal). A point opens with
    // one; inside a sentence the Worker writes the check's words instead, and the page drops any id left there.
    // [name] and [city] are also blanks a student fills, so they stay.
    const CHECK_IDS = ['name', 'mail-phone', 'linkedin', 'city', 'nothing-personal', 'summary', 'education-table', 'attempts',
        'result-awaited', 'remarks', 'firm-line', 'verb-number', 'true-verbs', 'no-client-names', 'domain-first', 'keywords',
        'section-order', 'projects-simulations', 'skills-certificates', 'extracurriculars', 'one-page', 'bullets-and-bold',
        'file-name', 'links-and-text'];
    const INLINE_ID = new RegExp('\\s*\\[(' + CHECK_IDS.filter(id => id !== 'name' && id !== 'city').join('|') + ')\\]', 'g');

    /** Model text shown as plain text: no markdown bold, no stray markers, no check id inside a sentence. */
    function plain(value) {
        return String(value || '').replace(/\*\*/g, '').replace(/<<<?[A-Z_]+>>>?/g, '').replace(INLINE_ID, '')
            .replace(/\s+/g, ' ').replace(/\s+([,.;:])/g, '$1').trim();
    }
    /** A rewrite keeps its words and its blanks ([N], [name], [city]); a check id left in it is dropped. */
    function stripIds(value) {
        return String(value || '').replace(INLINE_ID, '').replace(/\s+([,.;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
    }
    /** A line worth a copy box: at least three letters or digits ("-" alone is not a line to paste). */
    function pasteable(value) {
        return (String(value || '').match(/[A-Za-z0-9]/g) || []).length >= 3;
    }

    /** "3. [firm-line] [verb-number] text" → { n: 3, ids: ['firm-line', 'verb-number'], text: 'text' }. */
    function point(line) {
        const m = /^\s*(?:(\d+)[.)]|[*•-])\s+(.*)$/.exec(String(line || ''));
        if (!m) return null;
        let rest = m[2].replace(/^\*\*\s*/, '');
        const ids = [];
        let tag;
        while ((tag = /^\**\s*\[([a-z-]+)\]\**\s*(?:,|and)?\s*/.exec(rest))) {
            ids.push(tag[1]);
            rest = rest.slice(tag[0].length);
        }
        return { n: m[1] ? Number(m[1]) : null, ids, text: plain(rest) };
    }

    function bullets(body) {
        return String(body || '').split('\n').map(point).filter(p => p && p.text);
    }

    /** CHANGES → [{ heading, points: [{ n, ids, text, rewrites: [..], notes: [..] }] }]. */
    function parseChanges(body) {
        const groups = [];
        let group = null;
        let last = null;
        String(body || '').split('\n').forEach(raw => {
            const line = raw.trim();
            if (!line) return;
            const h = /^#{1,4}\s*(.+?)\s*#*$/.exec(line);
            if (h) {
                const key = plain(h[1]).toUpperCase();
                group = { heading: HEADINGS[key] || plain(h[1]), points: [] };
                groups.push(group);
                last = null;
                return;
            }
            const p = point(line);
            if (p && p.text) {
                if (!group) { group = { heading: '', points: [] }; groups.push(group); }
                last = Object.assign(p, { rewrites: [], notes: [] });
                group.points.push(last);
                return;
            }
            if (!last) return;
            const rw = /^\**\s*Rewrite\s*\**\s*:\s*(.*)$/i.exec(line);
            if (rw) {
                // A rewrite line can carry its condition after the closing quote ("..." Use this verb only if ...).
                // A rewrite can hold two quoted lines ("name" and under it "result line"): one copy box each.
                const body = rw[1].replace(/\*\*/g, '').trim();
                const quoted = [...body.matchAll(/["“]([^"“”]+)["”]/g)];
                if (quoted.length && /^["“]/.test(body)) {
                    quoted.forEach(m => { const line = stripIds(m[1]); if (pasteable(line)) last.rewrites.push(line); });
                    const lastQ = quoted[quoted.length - 1];
                    const after = plain(body.slice(lastQ.index + lastQ[0].length));
                    if (after.replace(/^[.,;:]\s*/, '')) last.notes.push(after.replace(/^[.,;:]\s*/, ''));
                } else if (pasteable(stripIds(body))) {
                    last.rewrites.push(stripIds(plain(body)));
                }
                return;
            }
            last.notes.push(plain(line));
        });
        return groups.filter(g => g.points.length);
    }

    /** The whole first review → the parts the page draws. null when it is not a Personal CV Review. */
    function parseReview(text) {
        const report = String(text || '');
        const changesBody = section(report, 'CHANGES');
        const opening = section(report, 'OPENING');
        if (changesBody === null || opening === null) return null;
        const rv = reviewer();
        const checklist = rv ? rv.parseChecklist(report) : [];
        const cutBody = section(report, 'CUT') || '';
        const topBody = section(report, 'TOP_THREE') || '';
        return {
            checklist,
            pass: checklist.filter(r => r.status === 'PASS').length,
            total: checklist.length,
            opening: plain(opening),
            working: bullets(section(report, 'WORKING')),
            changes: parseChanges(changesBody),
            cut: bullets(cutBody),
            cutNone: /nothing to cut/i.test(cutBody) && !bullets(cutBody).length,
            top: bullets(topBody).slice(0, 3),
            topNone: /nothing left to fix/i.test(topBody) && !bullets(topBody).length,
            closing: CLOSING
        };
    }

    // ---------- Reading a Word file (no library: the zip is read with the browser's own inflate) ----------

    function u16(b, i) { return b[i] | (b[i + 1] << 8); }
    function u32(b, i) { return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0; }

    async function inflateRaw(bytes) {
        const DS = root.DecompressionStream || globalThis.DecompressionStream;
        if (typeof DS !== 'function') throw new Error('inflate unavailable');
        const stream = new Blob([bytes]).stream().pipeThrough(new DS('deflate-raw'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    /** The named entries of a zip (DOCX) file → { name: string } (text, UTF-8). Missing names are left out. */
    async function readZip(buffer, names) {
        const b = new Uint8Array(buffer);
        let eocd = -1;
        for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
            if (u32(b, i) === 0x06054b50) { eocd = i; break; }
        }
        if (eocd < 0) throw new Error('not a zip');
        const count = u16(b, eocd + 10);
        let at = u32(b, eocd + 16);
        const out = {};
        const decoder = new TextDecoder('utf-8');
        for (let k = 0; k < count && at + 46 <= b.length; k++) {
            if (u32(b, at) !== 0x02014b50) break;
            const method = u16(b, at + 10);
            const size = u32(b, at + 20);
            const nameLen = u16(b, at + 28), extraLen = u16(b, at + 30), commentLen = u16(b, at + 32);
            const local = u32(b, at + 42);
            const name = decoder.decode(b.subarray(at + 46, at + 46 + nameLen));
            at += 46 + nameLen + extraLen + commentLen;
            if (!names.includes(name)) continue;
            const start = local + 30 + u16(b, local + 26) + u16(b, local + 28);
            const data = b.subarray(start, start + size);
            out[name] = decoder.decode(method === 0 ? data : method === 8 ? await inflateRaw(data) : new Uint8Array());
        }
        return out;
    }

    function xmlText(value) {
        return String(value).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
            .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
            .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&');
    }

    /** document.xml → the CV's text in reading order: a line a paragraph, a table row on one line with " | " between cells. */
    function docxText(xml) {
        const token = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>|<w:tc\b[^>]*>|<\/w:tc>|<\/w:tr>|<\/w:p>/g;
        let out = '';
        let depth = 0;
        let m;
        while ((m = token.exec(String(xml || '')))) {
            const t = m[0];
            if (m[1] !== undefined) out += xmlText(m[1]);
            else if (t === '<w:tab/>') out += ' ';
            else if (t.startsWith('<w:br')) out += depth ? ' ' : '\n';
            else if (t.startsWith('<w:tc')) depth++;
            else if (t === '</w:tc>') { depth = Math.max(0, depth - 1); out = out.replace(/[ \t]+$/, '') + ' | '; }
            else if (t === '</w:tr>') out = out.replace(/\s*\|\s*$/, '') + '\n';
            else if (t === '</w:p>') out += depth ? ' ' : '\n';
        }
        return out.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, TEXT_LIMIT);
    }

    /**
     * What the Word file says about the page: pages Word counted, page size, fonts, text sizes, pictures. A font or a
     * size is listed only when some text on the page uses it: each run with text takes its own font and size, else its
     * run style's, else its paragraph style's (up the basedOn chain, the default paragraph style when it names none),
     * else the document defaults, else the theme's body font (and Word's 10 pt). Bullet symbol fonts are left out.
     */
    function docxFacts(files) {
        const doc = files['word/document.xml'] || '';
        const styleXml = files['word/styles.xml'] || '';
        const theme = files['word/theme/theme1.xml'] || '';
        const app = files['docProps/app.xml'] || '';
        const pages = (/<Pages>(\d+)<\/Pages>/.exec(app) || [])[1];
        const themeFont = kind => (new RegExp('<a:' + kind + 'Font>\\s*<a:latin typeface="([^"]+)"').exec(theme) || [])[1] || null;
        const rprOf = x => (/<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(x) || [])[1] || '';
        const fontOf = rpr => {
            const ascii = /<w:rFonts\b[^>]*\bw:ascii="([^"]+)"/.exec(rpr);
            if (ascii) return xmlText(ascii[1]).split(/[;,]/)[0].trim();
            const themed = /<w:rFonts\b[^>]*\bw:asciiTheme="(minor|major)/.exec(rpr);
            return themed ? themeFont(themed[1]) : null;
        };
        const sizeOf = rpr => { const m = /<w:sz w:val="(\d+)"/.exec(rpr); return m ? Number(m[1]) / 2 : null; };
        const styles = {};
        let defaultPara = null, defaultRun = null;
        for (const m of styleXml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
            const id = (/w:styleId="([^"]+)"/.exec(m[1]) || [])[1];
            if (!id) continue;
            styles[id] = { basedOn: (/<w:basedOn w:val="([^"]+)"/.exec(m[2]) || [])[1] || null, rpr: rprOf(m[2]) };
            if (/w:default="(1|true)"/.test(m[1]) && /w:type="paragraph"/.test(m[1])) defaultPara = id;
            if (/w:default="(1|true)"/.test(m[1]) && /w:type="character"/.test(m[1])) defaultRun = id;
        }
        const chain = (id, pick) => {
            const seen = new Set();
            while (id && styles[id] && !seen.has(id)) {
                seen.add(id);
                const v = pick(styles[id].rpr);
                if (v != null) return v;
                id = styles[id].basedOn;
            }
            return null;
        };
        const defaults = rprOf((/<w:rPrDefault>[\s\S]*?<\/w:rPrDefault>/.exec(styleXml) || [''])[0]);
        const fonts = new Set();
        const sizes = new Set();
        const chars = new Map();
        for (const p of doc.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
            const pPr = (/<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(p[1]) || [])[1] || '';
            const pStyle = (/<w:pStyle w:val="([^"]+)"/.exec(pPr) || [])[1] || defaultPara || 'Normal';
            const body = p[1].replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, '');
            for (const r of body.matchAll(/<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g)) {
                const text = [...r[1].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map(t => t[1]).join('');
                if (!text.trim()) continue;
                const rpr = rprOf(r[1]);
                const rStyle = (/<w:rStyle w:val="([^"]+)"/.exec(rpr) || [])[1] || defaultRun;
                const font = fontOf(rpr) ?? chain(rStyle, fontOf) ?? chain(pStyle, fontOf) ?? fontOf(defaults) ?? themeFont('minor');
                const size = sizeOf(rpr) ?? chain(rStyle, sizeOf) ?? chain(pStyle, sizeOf) ?? sizeOf(defaults) ?? 10;
                if (font) fonts.add(font);
                sizes.add(size);
                chars.set(size, (chars.get(size) || 0) + text.length);
            }
        }
        ['Symbol', 'Wingdings', 'Webdings', 'OpenSymbol', 'Noto Sans Symbols', 'Segoe UI Symbol'].forEach(f => fonts.delete(f));
        const pg = /<w:pgSz\b[^>]*\bw:w="(\d+)"[^>]*\bw:h="(\d+)"/.exec(doc);
        let pageSize = null;
        if (pg) {
            const w = Math.min(+pg[1], +pg[2]), h = Math.max(+pg[1], +pg[2]);
            pageSize = Math.abs(w - 11906) < 80 && Math.abs(h - 16838) < 80 ? 'A4'
                : Math.abs(w - 12240) < 80 && Math.abs(h - 15840) < 80 ? 'Letter' : 'other';
        }
        return {
            pages: pages ? Number(pages) : null,
            fonts: [...fonts].slice(0, 8),
            sizes: [...sizes].sort((a, b) => a - b).slice(0, 12),
            // The body text size: the size that carries the most characters (the name and headings are larger).
            bodySize: chars.size ? [...chars.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0] : null,
            pageSize,
            images: (doc.match(/<w:drawing\b|<w:pict\b/g) || []).length
        };
    }

    async function readDocx(buffer) {
        const files = await readZip(buffer, ['word/document.xml', 'word/styles.xml', 'word/theme/theme1.xml', 'docProps/app.xml']);
        if (!files['word/document.xml']) throw new Error('not a Word file');
        return { text: docxText(files['word/document.xml']), facts: docxFacts(files) };
    }

    /** What kind of file this is, from its first bytes: 'pdf', 'docx' or null. */
    function sniff(bytes) {
        const b = new Uint8Array(bytes.slice ? bytes.slice(0, 4) : bytes);
        if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'pdf';
        if (b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'docx';
        return null;
    }

    function base64(buffer) {
        const b = new Uint8Array(buffer);
        let s = '';
        for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
        return typeof btoa === 'function' ? btoa(s) : Buffer.from(b).toString('base64');
    }

    // ---------- Dates and labels ----------

    function shortDate(iso) {
        const d = new Date(iso);
        if (isNaN(d)) return '';
        const india = new Date(d.getTime() + 330 * 60000);
        return india.getUTCDate() + ' ' + MONTHS[india.getUTCMonth()];
    }

    /** The history newest first: the redrafts the team has, then the first review. */
    function historyItems(history) {
        const h = history || {};
        const items = (Array.isArray(h.redrafts) ? h.redrafts : []).filter(r => r && r.at).map(r => ({
            kind: 'team', at: r.at, status: r.status === 'Replied' && r.reply ? 'replied' : 'waiting',
            reply: r.status === 'Replied' ? String(r.reply || '') : '', repliedAt: r.replied_at || '',
            domain: r.domain_label || '', fileName: r.file_name || ''
        }));
        items.sort((a, b) => String(b.at).localeCompare(String(a.at)));
        if (h.first && h.first.review) {
            items.push({ kind: 'first', at: h.first.at, status: 'done', review: h.first.review,
                domain: h.first.domain_label || '', fileName: h.first.file_name || '' });
        }
        return items;
    }

    /** Which step the page opens on. */
    function stepOf(history, teamOnly) {
        const items = historyItems(history);
        if (items.some(i => i.kind === 'team' && i.status === 'waiting')) return 'waiting';
        if (items.some(i => i.kind === 'first') || teamOnly) return 'redraft';
        return 'first';
    }

    // ---------- Building the views (DOM, text only: model text never becomes HTML) ----------

    function el(doc, tag, cls, text) {
        const node = doc.createElement(tag);
        if (cls) node.className = cls;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    }

    function liveLink(link) {
        const rv = reviewer();
        return rv && typeof rv.liveLink === 'function' ? rv.liveLink(link) : link;
    }

    function copyButton(doc, text) {
        const button = el(doc, 'button', 'pcr-copy', 'Copy');
        button.type = 'button';
        button.addEventListener('click', () => {
            const done = () => { button.textContent = 'Copied'; setTimeout(() => { button.textContent = 'Copy'; }, 1500); };
            try {
                if (root.navigator && root.navigator.clipboard) root.navigator.clipboard.writeText(text).then(done, () => {});
            } catch (_) { /* no clipboard */ }
        });
        return button;
    }

    function list(doc, tag, cls, items, build) {
        const node = el(doc, tag, cls);
        items.forEach(item => node.appendChild(build(item)));
        return node;
    }

    /** The first review, in his format. */
    function buildReview(doc, text, meta) {
        const r = parseReview(text);
        const card = el(doc, 'article', 'pcr-review');
        const m = meta || {};
        card.appendChild(el(doc, 'p', 'pcr-kicker', 'Written by AI in the format I use'));
        if (!r) {
            card.appendChild(el(doc, 'p', 'pcr-text', 'This review could not be shown. Send your CV again.'));
            return card;
        }
        if (m.domain) card.appendChild(el(doc, 'p', 'pcr-for', 'For ' + m.domain + (m.fileName ? ' · ' + m.fileName : '')));
        if (r.total) {
            const strip = el(doc, 'div', 'pcr-score');
            strip.appendChild(el(doc, 'p', 'pcr-score-text', 'CV Checklist: ' + r.pass + ' of ' + r.total + ' pass'));
            const bar = el(doc, 'div', 'pcr-bar');
            const fill = el(doc, 'span');
            fill.style.width = Math.round(100 * r.pass / r.total) + '%';
            bar.appendChild(fill);
            strip.appendChild(bar);
            const link = liveLink({ label: 'Open the CV Checklist', href: CHECKLIST_ROW });
            if (link) {
                const a = el(doc, 'a', 'pcr-link', link.label);
                a.href = link.href;
                strip.appendChild(a);
            }
            card.appendChild(strip);
        }
        card.appendChild(el(doc, 'p', 'pcr-opening', r.opening));
        if (r.working.length) {
            card.appendChild(el(doc, 'h3', 'pcr-h', 'What is working'));
            card.appendChild(list(doc, 'ul', 'pcr-list', r.working, p => el(doc, 'li', null, p.text)));
        }
        if (r.changes.length) {
            card.appendChild(el(doc, 'h3', 'pcr-h', 'What to change'));
            r.changes.forEach(group => {
                if (group.heading) card.appendChild(el(doc, 'h4', 'pcr-sub', group.heading));
                const ol = el(doc, 'ol', 'pcr-points');
                group.points.forEach(p => {
                    const li = el(doc, 'li');
                    if (p.n) li.value = p.n;
                    li.appendChild(el(doc, 'p', 'pcr-point', p.text));
                    p.rewrites.forEach(line => {
                        const box = el(doc, 'div', 'pcr-rewrite');
                        box.appendChild(el(doc, 'p', null, line));
                        box.appendChild(copyButton(doc, line));
                        li.appendChild(box);
                    });
                    p.notes.forEach(note => li.appendChild(el(doc, 'p', 'pcr-note', note)));
                    ol.appendChild(li);
                });
                card.appendChild(ol);
            });
        }
        card.appendChild(el(doc, 'h3', 'pcr-h', 'What to cut'));
        if (r.cut.length) card.appendChild(list(doc, 'ul', 'pcr-list', r.cut, p => el(doc, 'li', null, p.text)));
        else card.appendChild(el(doc, 'p', 'pcr-text', 'Nothing to cut.'));
        card.appendChild(el(doc, 'h3', 'pcr-h', 'The three fixes that matter most'));
        if (r.top.length) card.appendChild(list(doc, 'ol', 'pcr-top', r.top, p => el(doc, 'li', null, p.text)));
        else card.appendChild(el(doc, 'p', 'pcr-text', 'Nothing left to fix. Send it.'));
        const close = el(doc, 'div', 'pcr-closing');
        close.appendChild(el(doc, 'p', null, r.closing[0]));
        close.appendChild(el(doc, 'p', 'pcr-sign', r.closing[1]));
        card.appendChild(close);
        return card;
    }

    /** A reply from Padam and his team (their text as written, line breaks kept). */
    function buildReply(doc, item) {
        const card = el(doc, 'article', 'pcr-review pcr-team');
        card.appendChild(el(doc, 'p', 'pcr-kicker', 'Written by me and my team'));
        if (item.domain || item.fileName) card.appendChild(el(doc, 'p', 'pcr-for', [item.domain ? 'For ' + item.domain : '', item.fileName].filter(Boolean).join(' · ')));
        String(item.reply || '').split(/\n{2,}/).map(s => s.trim()).filter(Boolean)
            .forEach(par => card.appendChild(el(doc, 'p', 'pcr-reply', par)));
        return card;
    }

    /** The history list: newest first; the newest review open, the rest folded. */
    function buildHistory(doc, history) {
        const items = historyItems(history);
        const wrap = el(doc, 'section', 'pcr-history');
        if (!items.length) return wrap;
        wrap.appendChild(el(doc, 'h2', 'pcr-h2', items.length > 1 ? 'Your reviews' : 'Your review'));
        let openDone = false;
        items.forEach(item => {
            if (item.kind === 'team' && item.status === 'waiting') {
                const row = el(doc, 'div', 'pcr-row pcr-waiting');
                row.appendChild(el(doc, 'p', 'pcr-row-title', (history && history.first ? 'Redraft sent ' : 'CV sent ') + shortDate(item.at)));
                row.appendChild(el(doc, 'p', 'pcr-row-note', 'With me and my team. Our reply comes within a week.'));
                wrap.appendChild(row);
                return;
            }
            const box = el(doc, 'details', 'pcr-row');
            if (!openDone) { box.open = true; openDone = true; }
            const title = item.kind === 'first' ? 'First review · ' + shortDate(item.at) : 'Reply from me and my team · ' + shortDate(item.repliedAt || item.at);
            box.appendChild(el(doc, 'summary', 'pcr-row-title', title));
            box.appendChild(item.kind === 'first'
                ? buildReview(doc, item.review, { at: item.at, domain: item.domain, fileName: item.fileName })
                : buildReply(doc, item));
            wrap.appendChild(box);
        });
        return wrap;
    }

    // ---------- Browser glue ----------

    const state = { history: null, teamOnly: false, busy: false, carried: null, loaded: false, blocked: false, wake: null, lastReview: null,
        cameBack: false };
    // How the page waits for a first review that outlives the request (phone locked, app switched): it asks for the
    // student's reviews every few seconds while the review is being written, and at once when the tab is visible again.
    // staleAfter: seconds after which a review still marked "being written" is taken as lost (the Worker's own work
    // cannot outlive a closed connection by more than 30 s), so the page sends the same request again by itself.
    const timing = { firstPoll: 15000, poll: 5000, giveUp: 120000, staleAfter: 45, failsBeforeDropped: 3, longest: 300000 };

    function $(id) { return root.document.getElementById(id); }

    function nap(ms) {
        return new Promise(resolve => {
            const timer = setTimeout(resolve, ms);
            state.wake = () => { clearTimeout(timer); state.wake = null; resolve(); };
        });
    }

    async function token() {
        try {
            const client = root.supabaseClient;
            const { data } = client ? await client.auth.getSession() : { data: null };
            return data && data.session ? data.session.access_token : null;
        } catch (_) { return null; }
    }

    /** One Worker call. A dropped connection rejects (the caller tells it apart from an answer). */
    async function call(action, payload) {
        const bearer = await token();
        const response = await root.fetch(WORKER_URL, {
            method: 'POST',
            headers: Object.assign({ 'Content-Type': 'application/json' }, bearer ? { Authorization: 'Bearer ' + bearer } : {}),
            body: JSON.stringify(Object.assign({ action }, payload || {}))
        });
        let data = null;
        try { data = await response.json(); } catch (_) { data = null; }
        return Object.assign({ ok: false, error: 'Something went wrong. Please try again.' }, data || {}, { status: response.status });
    }

    function fillDomains(select) {
        const rv = reviewer();
        if (!select || !rv || select.options.length > 1) return;
        rv.domains().forEach(d => {
            const option = root.document.createElement('option');
            option.value = d.slug;
            option.textContent = d.label;
            select.appendChild(option);
        });
        select.value = rv.startDomain() || '';
    }

    function show(id, on) { const node = $(id); if (node) node.hidden = !on; }
    function say(id, text, kind) {
        const node = $(id);
        if (!node) return;
        node.textContent = text || '';
        node.className = 'pcr-msg' + (kind ? ' is-' + kind : '');
        node.hidden = !text;
        // An error shows where the student is looking, also on a small phone.
        if (text && kind === 'error' && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    const STEP2_REDRAFT = { label: 'Step 2', title: 'Send your redraft', file: 'Your redrafted CV', button: 'Send my redraft',
        text: 'Made the changes? Send me the new CV. It reaches me and my team with your first review, and our reply comes within a week, right here.' };
    const STEP2_DIRECT = { label: 'Step 1', title: 'Send me your CV', file: 'Your CV', button: 'Send my CV',
        text: 'This month your CV comes straight to me and my team. Send it here: our reply comes within a week, right here.' };

    function renderAll() {
        // No step until the reviews have loaded: a student with a first review never sees Step 1 by mistake.
        const step = state.loaded ? stepOf(state.history, state.teamOnly) : null;
        show('pcr-step1', step === 'first');
        show('pcr-step2', step === 'redraft');
        show('pcr-wait', step === 'waiting');
        const host = $('pcr-history-host');
        if (host) {
            host.textContent = '';
            if (state.loaded) host.appendChild(buildHistory(root.document, state.history));
        }
        const waiting = historyItems(state.history).find(i => i.kind === 'team' && i.status === 'waiting');
        const hasFirst = !!(state.history && state.history.first);
        if (waiting) say('pcr-wait-text', (hasFirst ? 'Your redraft of ' : 'Your CV of ') + shortDate(waiting.at) + ' is with me and my team. Our reply comes within a week, right here. Send the next one after it.');
        // Past the month's budget a student with no first review sends the CV straight to the team: Step 2 says so in
        // its own words, not as a redraft of a review they never had.
        const direct = step === 'redraft' && !(state.history && state.history.first);
        const words = direct ? STEP2_DIRECT : STEP2_REDRAFT;
        ['label', 'title', 'text', 'file'].forEach(k => {
            const node = $(k === 'file' ? 'pcr-file2-label' : 'pcr-step2-' + k);
            if (node) node.textContent = words[k];
        });
        const send = $('pcr-send');
        if (send && !state.busy) send.textContent = words.button;
        const lede = $('pcr-lede');
        if (lede) {
            if (!state.ledeText) state.ledeText = lede.textContent;
            lede.textContent = direct ? 'Send me your CV. This month it comes straight to me and my team, and we reply within a week.' : state.ledeText;
        }
        if (step === 'redraft' && state.carried) {
            const label = $('pcr-file2-name');
            if (label) label.textContent = state.carried.name;
        }
    }

    async function loadRedrafts() {
        let data;
        try { data = await call('redrafts'); } catch (_) { data = { ok: false }; }
        if (data.ok) {
            state.history = Object.assign({}, state.history, { redrafts: Array.isArray(data.redrafts) ? data.redrafts : [] });
            renderAll();
        } else {
            say('pcr-top-msg', 'Replies from the team did not load this time. Refresh in a minute.', 'error');
        }
    }

    /** The student's reviews: the first review comes at once, the team's rows after it (only for a student who sent one). */
    async function loadHistory() {
        say('pcr-top-msg', '');
        show('pcr-retry', false);
        show('pcr-loading', true);
        let data;
        try { data = await call('history'); } catch (_) { data = { ok: false, status: 0 }; }
        show('pcr-loading', false);
        if (!data.ok) {
            state.blocked = data.status === 403;
            state.loaded = false;
            say('pcr-top-msg', state.blocked ? 'Personal CV Review is part of the MSC CA Fresher Program.' : 'Your reviews did not load.', 'error');
            show('pcr-retry', !state.blocked);
            renderAll();
            return;
        }
        state.loaded = true;
        state.blocked = false;
        state.teamOnly = !!data.team_only;
        state.history = { first: data.first || null, redrafts: (state.history && state.history.redrafts) || [] };
        renderAll();
        if (data.pending && !state.busy) waitForPending();
        if (data.has_redrafts) loadRedrafts();
    }

    function showFirst(first) {
        state.history = Object.assign({}, state.history, { first });
        renderAll();
        const top = $('pcr-history-host');
        if (top && top.scrollIntoView) top.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    /**
     * Ask for the student's reviews until the first one is there. Returns { first } when it is; { stale } when nothing
     * is being written any more (no mark, or one older than timing.staleAfter); { failed } after
     * timing.failsBeforeDropped failed calls in a row (the connection itself is down); null when `ms` have passed.
     */
    async function pollFirst(ms, keepGoing) {
        const until = Date.now() + ms;
        let fails = 0;
        while (Date.now() < until && (!keepGoing || keepGoing())) {
            let data = null;
            try { data = await call('history'); } catch (_) { data = null; }
            if (data && data.ok) {
                fails = 0;
                if (data.first) return { first: data.first };
                if (!data.pending || Number(data.pending_age) > timing.staleAfter) return { stale: true };
            } else if (++fails >= timing.failsBeforeDropped) {
                return { failed: true };
            }
            await nap(timing.poll);
        }
        return null;
    }

    function working(on) {
        show('pcr-form1', !on);
        show('pcr-working', on);
    }

    /** Opened (or came back) while a first review is still being written: wait for it here. */
    async function waitForPending() {
        state.busy = true;
        working(true);
        const stop = ticker('pcr-seconds');
        const r = await pollFirst(timing.giveUp);
        stop();
        working(false);
        state.busy = false;
        if (r && r.first) showFirst(r.first);
        else if (r && r.failed) say('pcr-msg1', DROPPED, 'error');
        else say('pcr-msg1', 'We could not finish your review this time. Please try again in a minute.', 'error');
    }

        async function readFile(file) {
        if (!file) throw Object.assign(new Error('Choose your CV first.'), { user: true });
        if (file.size > FILE_LIMIT) throw Object.assign(new Error('This file is over 5 MB. Save the CV again without pictures.'), { user: true });
        const buffer = await file.arrayBuffer();
        const kind = sniff(buffer);
        if (!kind) throw Object.assign(new Error('Upload your CV as a PDF or a Word (.docx) file.'), { user: true });
        return { file, buffer, kind };
    }

    async function pdfPages(buffer) {
        const lib = root.pdfjsLib;
        if (!lib) throw new Error('pdf reader missing');
        const pdf = await lib.getDocument({ data: buffer.slice(0) }).promise;
        const images = [];
        for (let i = 1; i <= Math.min(pdf.numPages, PAGE_LIMIT); i++) {
            const page = await pdf.getPage(i);
            const viewport = page.getViewport({ scale: PAGE_SCALE });
            const canvas = root.document.createElement('canvas');
            canvas.width = viewport.width;
            canvas.height = viewport.height;
            await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            images.push(canvas.toDataURL('image/jpeg', JPEG_QUALITY));
        }
        let text = '';
        try { text = await reviewer().extractText(pdf); } catch (_) { text = ''; }
        return { images, text };
    }

    function ticker(id) {
        const started = Date.now();
        const node = $(id);
        const tick = () => { if (node) node.textContent = Math.round((Date.now() - started) / 1000) + ' s'; };
        tick();
        const timer = setInterval(tick, 1000);
        return () => clearInterval(timer);
    }

    const DROPPED = 'The connection dropped. Your CV is still here. Tap Get my review again.';

    /**
     * Send the review request and wait for it. While it is out, the page also asks for the student's reviews (after
     * timing.firstPoll, then every timing.poll, and at once when the tab is visible again), and a review found there is
     * shown. While the page's own request is still open, only a review ends the wait: a slow review is never taken for
     * a lost one. A review no longer being written (no mark, or no beat for timing.staleAfter s), or three failed checks
     * in a row, count only once the request has failed, the tab has come back, or the browser says it is offline. Then a
     * stopped review is sent again once by itself (the first request stays in the race: a late answer still wins), and a
     * dead connection gives the message. A `writing` answer (another review of this student's is being written) waits
     * for that review. Returns { first, writing } | { data } | { dropped }.
     */
    function runReview(body) {
        return new Promise(resolve => {
            let done = false, open = 0, resent = false, failedRequest = false, writing = false, lastData = null;
            const started = Date.now();
            const finish = out => { if (!done) { done = true; state.cameBack = false; if (state.wake) state.wake(); resolve(out); } };
            const onAnswer = d => {
                if (done) return;
                if (d && d.ok && d.first) return finish({ first: d.first, writing });
                if (d && d.code === 'pending') return;
                if (d && d.code === 'writing') {
                    writing = true;
                    say('pcr-msg1', 'Your first review is being written. It shows here in a moment.', 'info');
                    return;
                }
                if (d) { lastData = d; if (!open) finish({ data: d }); return; }
                failedRequest = true;
                if (!open && lastData) finish({ data: lastData });
            };
            const send = () => {
                open++;
                call('review', body).then(d => d, () => null).then(d => { open--; onAnswer(d); });
            };
            send();
            (async () => {
                await nap(timing.firstPoll);
                let fails = 0;
                while (!done) {
                    let h = null;
                    try { h = await call('history'); } catch (_) { h = null; }
                    if (done) return;
                    const offline = root.navigator && root.navigator.onLine === false;
                    const mayJudge = (!open && (failedRequest || writing)) || state.cameBack || offline;
                    if (h && h.ok) {
                        fails = 0;
                        if (h.first) return finish({ first: h.first, writing });
                        const stale = !h.pending || Number(h.pending_age) > timing.staleAfter;
                        if (stale && mayJudge) {
                            if (!resent) { resent = true; state.cameBack = false; failedRequest = false; send(); }
                            else if (!open) return finish({ dropped: true });
                        }
                    } else if (++fails >= timing.failsBeforeDropped && mayJudge) {
                        return finish({ dropped: true });
                    }
                    if (Date.now() - started > timing.longest && !open) return finish({ dropped: true });
                    await nap(timing.poll);
                }
            })();
        });
    }

    /** One first-review attempt with the page in its waiting state, for the form and for the network coming back. */
    async function reviewNow(body, file) {
        state.busy = true;
        state.lastReview = { body, file };
        working(true);
        say('pcr-msg1', '');
        const stop = ticker('pcr-seconds');
        try {
            const out = await runReview(body);
            const data = out.data;
            if (out.first) {
                state.lastReview = null;
                // Another review was being written when this CV was sent: that one shows, and this file waits in step 2.
                if (out.writing) state.carried = file;
                say('pcr-msg1', '');
                showFirst(out.first);
            } else if (out.dropped) {
                say('pcr-msg1', DROPPED, 'error');
                // When the phone is back online, send the same request once by itself before the student has to tap.
                if (typeof root.addEventListener === 'function' && !state.onlineArmed) {
                    state.onlineArmed = true;
                    root.addEventListener('online', function retry() {
                        root.removeEventListener('online', retry);
                        state.onlineArmed = false;
                        const last = state.lastReview;
                        if (last && !state.busy && !(state.history && state.history.first)) reviewNow(last.body, last.file);
                    });
                }
            } else if (data.code === 'first_done' || data.code === 'team_only') {
                state.lastReview = null;
                if (data.first) state.history = Object.assign({}, state.history, { first: data.first });
                state.teamOnly = data.code === 'team_only';
                state.carried = file;
                renderAll();
                say('pcr-msg2', data.code === 'first_done'
                    ? 'Your first review is done. This CV goes to me and my team: send it below.'
                    : 'This one goes to me and my team. Send it below; our reply comes within a week.', 'info');
            } else {
                state.lastReview = null;
                say('pcr-msg1', data.error || 'We could not finish your review this time. Please try again in a minute.', 'error');
            }
        } finally {
            stop();
            state.busy = false;
            working(false);
            // The form is back above the message: bring the message into view again.
            const msg = $('pcr-msg1');
            if (msg && !msg.hidden && typeof msg.scrollIntoView === 'function') msg.scrollIntoView({ block: 'nearest' });
        }
    }

    function onVisible() {
        if (root.document.hidden) return;
        state.cameBack = true;
        if (state.wake) state.wake();
    }

    async function getFirstReview(event) {
        if (event) event.preventDefault();
        if (state.busy) return;
        const domain = $('pcr-domain').value;
        say('pcr-msg1', '');
        if (!domain) { say('pcr-msg1', 'Pick the domain this CV is for.', 'error'); return; }
        let picked;
        try { picked = await readFile($('pcr-file1').files[0]); } catch (error) { say('pcr-msg1', error.user ? error.message : 'This file did not open. Save it again and upload it.', 'error'); return; }
        // Reading the file. Only this can mean the file itself is the problem.
        const body = { domain, file_name: picked.file.name, source: picked.kind };
        state.busy = true;
        working(true);
        try {
            if (picked.kind === 'pdf') Object.assign(body, await pdfPages(picked.buffer));
            else Object.assign(body, await readDocx(picked.buffer).then(r => ({ text: r.text, file_facts: r.facts })));
        } catch (_) {
            state.busy = false;
            working(false);
            say('pcr-msg1', 'This file did not open. Save it again as a PDF and upload it.', 'error');
            return;
        }
        await reviewNow(body, picked.file);
    }

    async function sendRedraft(event) {
        if (event) event.preventDefault();
        if (state.busy) return;
        const domain = $('pcr-domain2').value;
        say('pcr-msg2', '');
        if (!domain) { say('pcr-msg2', 'Pick the domain this CV is for.', 'error'); return; }
        let picked;
        try { picked = await readFile($('pcr-file2').files[0] || state.carried); } catch (error) { say('pcr-msg2', error.user ? error.message : 'This file did not open. Save it again and send it.', 'error'); return; }
        state.busy = true;
        const button = $('pcr-send');
        if (button) { button.disabled = true; button.textContent = 'Sending...'; }
        try {
            const note = String($('pcr-note').value || '').slice(0, NOTE_LIMIT);
            const data = await call('submit', { domain, file_name: picked.file.name, file: base64(picked.buffer), note });
            if (data.ok && data.row) {
                const redrafts = (state.history && state.history.redrafts || []).concat([data.row]);
                state.history = Object.assign({}, state.history, { redrafts });
                state.carried = null;
                $('pcr-note').value = '';
                $('pcr-file2').value = '';
                renderAll();
            } else {
                say('pcr-msg2', data.error || 'Sending did not work. Please try again in a few minutes.', 'error');
            }
        } catch (_) {
            say('pcr-msg2', 'Sending did not work. Please try again in a few minutes.', 'error');
        } finally {
            state.busy = false;
            if (button) { button.disabled = false; button.textContent = (state.history && state.history.first) ? STEP2_REDRAFT.button : STEP2_DIRECT.button; }
        }
    }

    function fileLabel(input, label) {
        if (!input || !label) return;
        input.addEventListener('change', () => {
            label.textContent = input.files[0] ? input.files[0].name : 'No file chosen';
            if (input.id === 'pcr-file2') state.carried = null;
        });
    }

    function start() {
        fillDomains($('pcr-domain'));
        fillDomains($('pcr-domain2'));
        ['pcr-domain', 'pcr-domain2'].forEach(id => {
            const sel = $(id);
            if (sel) sel.addEventListener('change', () => {
                try { root.localStorage.setItem('msc.fresher.cvReviewerDomain', sel.value || ''); } catch (_) { /* private mode */ }
                const other = $(id === 'pcr-domain' ? 'pcr-domain2' : 'pcr-domain');
                if (other) other.value = sel.value;
            });
        });
        fileLabel($('pcr-file1'), $('pcr-file1-name'));
        fileLabel($('pcr-file2'), $('pcr-file2-name'));
        const f1 = $('pcr-form1'), f2 = $('pcr-form2');
        if (f1) f1.addEventListener('submit', getFirstReview);
        if (f2) f2.addEventListener('submit', sendRedraft);
        const retry = $('pcr-retry');
        if (retry) retry.addEventListener('click', loadHistory);
        root.document.addEventListener('visibilitychange', onVisible);
        const reviewerLink = liveLink({ href: REVIEWER_URL });
        if (!reviewerLink) show('pcr-quick', false);
        loadHistory();
    }

    function boot() {
        const gate = root.MSCArticleshipGate;
        if (gate && typeof gate.protect === 'function') gate.protect({ programme: 'fresher', onAllow: start });
        else start();
    }

    const api = Object.freeze({
        WORKER_URL, FILE_LIMIT, CLOSING,
        parseReview, parseChanges, point, plain, docxText, docxFacts, readZip, readDocx, sniff, base64, shortDate,
        historyItems, stepOf, buildReview, buildReply, buildHistory, boot, start, CHECK_IDS, timing
    });
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCPersonalCvReview = api;
})(typeof window !== 'undefined' ? window : globalThis);
