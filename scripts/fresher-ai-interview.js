/**
 * MSC CA Fresher Program: AI Interview Bot (/msc-ca-fresher-program/ai-interview-bot/).
 * Works 100% offline/zero-API via deterministic synonym-cluster concept matcher, STAR structure analyser,
 * real-time Red-Flag Blunder Detector, Mentor Coaching Callout, filler-word & spoken-length engine,
 * 5 Company Rapid-Fire tracks + 18 CA Fresher Domains, Web Speech API (SpeechRecognition + SpeechSynthesis),
 * live timer, instant scorecard, adaptive follow-up probe, session report card & transcript download.
 * Also supports clean optional upgrade via window.MSCFresherInterviewConfig = { workerUrl: '...' }.
 *
 * Browser: window.MSCFresherInterviewBot.start(). Node (tests): require('./scripts/fresher-ai-interview.js').
 */
(function (root, factory) {
    'use strict';
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherInterviewBot = api;
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
    'use strict';

    const TOOL = 'ai-interview-bot';
    const DATA_URL = '/msc-ca-fresher-program/ai-interview-bot/question-bank.json';
    const FALLBACK_KEY = 'msc.fresher.ai-interview-bot.fallback';

    const esc = v => String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    const STRUCT_CUES = [
        'first', 'second', 'third', 'finally', 'because', 'therefore', 'for example', 'for instance',
        'specifically', 'however', 'whereas', 'compared to', 'result', 'step', 'on day', 'start with',
    ];

    const DEFAULT_COMPANY_TRACKS = [
        { id: 'any', name: 'Any Company (All Tracks)', short: 'Any Company', examples: 'Mix across all CA fresher employers' },
        { id: 'big4', name: 'Big 4 India & Global (USI / GDS / AC / KGS)', short: 'Big 4 India & Global', examples: 'Deloitte, EY, KPMG, PwC, USI, GDS, AC, KGS' },
        { id: 'global-banks', name: 'Global Banks (GS / Macquarie / JPM / MS)', short: 'Global Banks', examples: 'Goldman Sachs Controllers, Macquarie, JPMorgan, Morgan Stanley, Barclays, HSBC' },
        { id: 'it-gcc', name: 'IT & GCCs (Wipro GFL / Accenture / Genpact)', short: 'IT & GCCs', examples: 'Wipro GFL & Cohorts, Accenture, Genpact, WNS, Infosys, Capgemini' },
        { id: 'consulting-deals', name: 'Deals, Valuation & IB (Kroll / WhiteOak / FDD)', short: 'Deals, Valuation & IB', examples: 'Kroll, WhiteOak, Big 4 FDD & Valuations, Boutique IB, Consulting' },
        { id: 'indian-banks-corp', name: 'Indian Banks & Corporates', short: 'Indian Banks & Corporates', examples: 'ICICI Bank, Axis Bank, HDFC Bank, ITC, Reliance, HUL, Flipkart, Hindalco' },
    ];

    const HR_CLICHES = [
        'hardworking', 'hard-working', 'hard working', 'perfectionist', 'team player',
        'fast learner', 'quick learner', 'self-motivated', 'sincere and dedicated',
        'detail-oriented', 'quick grasp', 'multitasking',
    ];

    const CONCRETE_PROOF_RE = /(\d|%|₹|\blakh\b|\bcrore\b|\bmillion\b|\b(two|three|four|five|six|seven|eight|nine|ten)\s+(hours?|days?|weeks?|months?|years?|clients?|audits?|teams?|firms?|rounds?|people|members)\b)/i;
    const EXAMPLE_CUE_RE = /\b(for example|for instance|specifically|when i|during my|reconciled|automated|built|saved|reduced|identified|led a|audit of|client in|workbook|model)\b/i;
    const APOLOGY_RE = /\b(i am sorry|i'm sorry|so sorry|apologise|apologize|failed badly|was weak|i was weak|no excuse|ashamed|embarrassed|unfortunately i failed|my bad luck)\b/i;
    const BADMOUTH_RE = /\b(toxic|didn'?t teach|did not teach|bad principal|worst firm|wasted my|waste of time|useless firm|useless articleship|nothing left to learn|audit is boring|tax is boring|horrible culture|pathetic firm|my principal refused|small[- ]size firm|just a small firm)\b/i;

    // ---------------- Pure Deterministic Evaluation Engine ----------------

    function wordCount(text) {
        const cleaned = String(text || '').trim();
        return cleaned ? cleaned.split(/\s+/).length : 0;
    }

    function escapeRegex(str) {
        return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    const SELF_NEGATED_RE = /^(no |not |never |don'?t |didn'?t |can'?t |cannot |won'?t |without |zero |neither )/i;
    const PRECEDING_NEG_RE = /\b(never|not|don'?t|do not|cannot|can'?t|won'?t|wouldn'?t|shouldn'?t|avoid|stop|rather than)\s+(?:[a-z]+\s+){0,2}$/i;

    function matchRedFlagPattern(lowText, phrase) {
        const needle = String(phrase || '').toLowerCase().trim();
        if (!needle) return false;
        const re = /^[a-z0-9\s'-]+$/.test(needle)
            ? new RegExp('(^|[^a-z0-9])(' + escapeRegex(needle) + ')(?=[^a-z0-9]|$)', 'gi')
            : new RegExp('(' + escapeRegex(needle) + ')', 'gi');
        const selfNeg = SELF_NEGATED_RE.test(needle);
        let m;
        while ((m = re.exec(lowText)) !== null) {
            const matchIdx = m.index + (m[1] && m[2] ? m[1].length : 0);
            const matchedText = m[2] || m[1] || needle;
            const before = lowText.slice(Math.max(0, matchIdx - 28), matchIdx);
            const after = lowText.slice(matchIdx + matchedText.length, matchIdx + matchedText.length + 14);
            if (!selfNeg && PRECEDING_NEG_RE.test(before)) continue;
            if (!selfNeg && /^\s+only if\b/i.test(after)) continue;
            return true;
        }
        return false;
    }

    function detectFillers(text, fillerList) {
        const low = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9'\s-]/g, ' ') + ' ';
        const found = [];
        let total = 0;
        (fillerList || []).forEach(f => {
            const needle = f.toLowerCase().trim();
            if (!needle) return;
            const re = new RegExp('\\b' + escapeRegex(needle) + '\\b', 'g');
            const matches = low.match(re);
            if (matches && matches.length) {
                total += matches.length;
                found.push({ word: f, count: matches.length });
            }
        });
        return { total, found };
    }

    function detectRedFlags(questionObj, answerText, wordCnt) {
        const raw = String(answerText || '').trim();
        const low = raw.toLowerCase();
        const wc = typeof wordCnt === 'number' ? wordCnt : wordCount(raw);
        const [minW, maxW] = (questionObj && questionObj.ideal_words) || [45, 145];
        const qText = String((questionObj && questionObj.question) || '');
        const flags = [];
        const seen = new Set();

        function pushFlag(code, severity, label, trigger, fix, penalty) {
            const key = code + '|' + label.toLowerCase();
            if (seen.has(key)) return;
            seen.add(key);
            flags.push({ code, severity, label, trigger: trigger || '', fix, penalty: penalty || 0 });
        }

        // 1. Apologising / Over-defending attempts or background
        const apolMatch = raw.match(APOLOGY_RE);
        const bareSorry = !apolMatch && /\bsorry\b/i.test(raw) && !/\bnot sorry\b/i.test(raw);
        if (apolMatch || bareSorry) {
            pushFlag(
                'apology',
                'high',
                'Apologetic / Over-Defensive Tone',
                apolMatch ? '"' + apolMatch[0] + '"' : '"sorry"',
                'Drop apologies and self-doubt. State the exact facts calmly in one line, name the habit you changed, and pivot straight to your technical proof.',
                6
            );
        }

        // 2. Badmouthing previous firm, principal, or domain
        const badMatch = raw.match(BADMOUTH_RE);
        if (badMatch) {
            pushFlag(
                'badmouth',
                'high',
                'Badmouthing Past Firm, Principal, or Domain',
                '"' + badMatch[0] + '"',
                'Never run down your firm, principal, or past domain — the interviewer may have trained there. Frame it as a mid-size or boutique practice and pivot positively to what you want to deepen next.',
                6
            );
        }

        // 3. Generic cliché HR fluff with zero example or metric (plus fake perfectionist weakness)
        const clicheHits = HR_CLICHES.filter(c => matchRedFlagPattern(low, c));
        const hasProof = CONCRETE_PROOF_RE.test(raw) || EXAMPLE_CUE_RE.test(low);
        const isWeaknessQ = /weakness|not hire|flaw/i.test(qText);
        if (isWeaknessQ && matchRedFlagPattern(low, 'perfectionist')) {
            pushFlag(
                'fake-weakness',
                'high',
                'Fake Strength Disguised as Weakness',
                '"perfectionist"',
                'Panels instantly reject "perfectionist" as a fake weakness. Name one genuine, narrow, non-fatal habit and the concrete fix you already built.',
                5
            );
        } else if (clicheHits.length > 0 && !hasProof) {
            pushFlag(
                'cliche',
                'medium',
                'Generic HR Cliché Without Concrete Proof',
                clicheHits.slice(0, 2).map(h => '"' + h + '"').join(', '),
                'Cut empty adjectives like "' + clicheHits[0] + '". Use Padam\'s rule: Claim -> 1 real example with a number -> why it helps this desk.',
                3
            );
        }

        // 4. Answer way too short (< 25 words) or rambling monologue (> 280 words)
        if (wc < 25 && minW >= 30) {
            pushFlag(
                'too-short',
                'high',
                'Answer Too Short (' + wc + ' words)',
                wc + ' words',
                'Under 25 words sounds underprepared or evasive. Expand to ' + minW + '–' + maxW + ' words with 2–3 numbered points and one concrete example.',
                5
            );
        } else if (wc > 280) {
            const structHits = STRUCT_CUES.filter(c => low.includes(c)).length;
            pushFlag(
                'rambling',
                'medium',
                structHits < 2 ? 'Unstructured Rambling Monologue (' + wc + ' words)' : 'Answer Too Long (' + wc + ' words)',
                wc + ' words',
                'Interview panels tune out past 90 seconds (~180 words). Lead with your main point first, tighten backstory, and leave room for follow-up probes.',
                4
            );
        }

        // 5. Missing quantification/proof on behavioural STAR questions
        if (questionObj && questionObj.requires_star && wc >= 25 && !CONCRETE_PROOF_RE.test(raw)) {
            pushFlag(
                'no-metric',
                'medium',
                'Missing Quantification on STAR Story',
                'No numbers, %, ₹, or time saved',
                'Add at least one verifiable number (₹ amount, hours saved, client count, days ahead of deadline, or team size) so your STAR result lands with weight.',
                3
            );
        }

        // 6. Question-specific red_flags from question-bank.json
        const qFlags = (questionObj && Array.isArray(questionObj.red_flags)) ? questionObj.red_flags : [];
        qFlags.forEach((rf, idx) => {
            if (typeof rf === 'string') {
                if (matchRedFlagPattern(low, rf)) {
                    pushFlag(
                        'q-rf-' + idx,
                        'high',
                        'Question-Specific Trap Triggered',
                        '"' + rf + '"',
                        'Avoid this classic trap phrase — check Padam\'s Mentor Tip and Model Answer below for the clean framing.',
                        5
                    );
                }
            } else if (rf && Array.isArray(rf.patterns)) {
                const hit = rf.patterns.find(p => matchRedFlagPattern(low, p));
                if (hit) {
                    pushFlag(
                        'q-rf-' + idx,
                        'high',
                        rf.label || 'Question-Specific Trap Triggered',
                        '"' + hit + '"',
                        rf.fix || 'Avoid this trap phrasing — see Padam\'s Mentor Tip below.',
                        5
                    );
                }
            }
        });

        const rawPenalty = flags.reduce((acc, item) => acc + (item.penalty || 0), 0);
        const penalty = Math.min(15, rawPenalty);
        return { flags, penalty };
    }

    function evaluateAnswer(questionObj, answerText, elapsedSec, bankMeta) {
        const raw = String(answerText || '').trim();
        const low = raw.toLowerCase();
        const wc = wordCount(raw);
        const concepts = (questionObj && questionObj.key_concepts) || [];
        const matched = [];
        const missed = [];

        concepts.forEach(c => {
            const hit = (c.terms || []).some(term => {
                const t = String(term).toLowerCase();
                return low.includes(t);
            });
            if (hit) matched.push(c.label);
            else missed.push(c.label);
        });

        // 1. Technical / Key Concept Coverage (0–40)
        const conceptRatio = concepts.length ? (matched.length / concepts.length) : 1;
        const conceptScore = wc < 8 ? 0 : Math.round(conceptRatio * 40);

        // 2. Structure & Clarity (0–25)
        let structScore = 0;
        let starReport = null;
        if (wc >= 15) {
            const sentences = raw.split(/[.!?]+/).filter(s => s.trim().length > 4).length;
            const cueHits = STRUCT_CUES.filter(c => low.includes(c)).length;
            const hasNumbers = /\d/.test(raw);
            structScore = Math.min(25,
                (sentences >= 2 ? 8 : 4) +
                Math.min(9, cueHits * 3) +
                (hasNumbers ? 4 : 0) +
                (wc >= 40 ? 4 : 0)
            );
        }
        if (questionObj && questionObj.requires_star && bankMeta && bankMeta.star_markers) {
            const sm = bankMeta.star_markers;
            const hasS = (sm.situation || []).some(w => low.includes(w));
            const hasA = (sm.action || []).some(w => low.includes(w));
            const hasR = (sm.result || []).some(w => low.includes(w));
            starReport = { situation: hasS, action: hasA, result: hasR };
            const starPts = (hasS ? 8 : 0) + (hasA ? 9 : 0) + (hasR ? 8 : 0);
            structScore = Math.round((structScore + starPts) / 2);
        }

        // 3. Spoken Length & Pacing (0–20)
        const [minW, maxW] = (questionObj && questionObj.ideal_words) || [45, 145];
        let lengthScore = 0;
        let lengthFeedback = '';
        if (wc < 15) {
            lengthScore = 3;
            lengthFeedback = 'Too brief (' + wc + ' words). Aim for ' + minW + '–' + maxW + ' words with concrete proof.';
        } else if (wc < minW) {
            lengthScore = Math.round(12 * (wc / minW));
            lengthFeedback = 'Slightly short (' + wc + ' words). Expand slightly to hit ' + minW + '–' + maxW + ' words.';
        } else if (wc <= maxW + 25) {
            lengthScore = 20;
            lengthFeedback = 'Crisp spoken length (' + wc + ' words, ' + Math.round(elapsedSec || 0) + 's).';
        } else {
            lengthScore = 13;
            lengthFeedback = 'A bit long (' + wc + ' words). Panels tune out after ~90 seconds — tighten filler sentences.';
        }

        // 4. Filler Words & Crisp Delivery (0–15)
        const fillers = detectFillers(raw, (bankMeta && bankMeta.filler_words) || []);
        const fillerScore = wc < 10 ? 5 : Math.max(0, 15 - fillers.total * 3);

        // 5. Real-Time Red-Flag Blunder Detection
        const rfResult = detectRedFlags(questionObj, raw, wc);

        const rawTotal = conceptScore + structScore + lengthScore + fillerScore;
        const totalScore = Math.min(100, Math.max(0, rawTotal - rfResult.penalty));
        const band = totalScore >= 80 ? 'Interview-Ready'
            : totalScore >= 62 ? 'Strong Foundation'
                : totalScore >= 42 ? 'Needs Tightening'
                    : 'Rehearse Again';

        const probe = conceptRatio >= 0.65 ? questionObj.followup_strong : questionObj.followup_weak;
        const mentorTip = (questionObj && (questionObj.mentor_tip || questionObj.padam_tip)) || '';

        return {
            totalScore,
            band,
            dimensions: {
                concepts: { score: conceptScore, max: 40 },
                structure: { score: structScore, max: 25 },
                pacing: { score: lengthScore, max: 20 },
                delivery: { score: fillerScore, max: 15 },
            },
            wordCount: wc,
            elapsedSec: Math.round(elapsedSec || 0),
            matched,
            missed,
            fillers,
            redFlags: rfResult.flags,
            redFlagPenalty: rfResult.penalty,
            starReport,
            lengthFeedback,
            probe,
            mentorTip,
        };
    }

    // ---------------- Question Selection & Company Tracks ----------------

    function getCompanyTracks(bank) {
        return (bank && Array.isArray(bank.company_tracks) && bank.company_tracks.length)
            ? bank.company_tracks
            : DEFAULT_COMPANY_TRACKS;
    }

    function matchesCompanyTrack(q, trackId) {
        if (!trackId || trackId === 'any') return true;
        if (!q || !q.company_track) return false;
        if (Array.isArray(q.company_track)) return q.company_track.includes(trackId);
        return q.company_track === trackId;
    }

    function shuffleCopy(arr) {
        const copy = arr.slice();
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const tmp = copy[i]; copy[i] = copy[j]; copy[j] = tmp;
        }
        return copy;
    }

    function getAllQuestions(bank) {
        if (!bank || !bank.banks) return [];
        const b = bank.banks;
        const out = [];
        const seen = new Set();
        function addList(list) {
            (list || []).forEach(q => {
                if (q && q.id && !seen.has(q.id)) {
                    seen.add(q.id);
                    out.push(q);
                }
            });
        }
        addList(b['company-rapid']);
        addList(b.screening);
        addList(b['hr-panel']);
        addList(b['campus-pressure']);
        if (b.domains) {
            Object.keys(b.domains).forEach(dk => addList(b.domains[dk]));
        }
        return out;
    }

    function getCompanyTrackQuestions(bank, companyTrackId) {
        const all = getAllQuestions(bank);
        if (!companyTrackId || companyTrackId === 'any') return all;
        return all.filter(q => matchesCompanyTrack(q, companyTrackId));
    }

    function dedupeQuestions(list) {
        const seen = new Set();
        const out = [];
        (list || []).forEach(q => {
            if (q && q.id && !seen.has(q.id)) {
                seen.add(q.id);
                out.push(q);
            }
        });
        return out;
    }

    function pickSessionQuestions(bank, modeId, domainId, companyTrackId, requestedCount) {
        const track = companyTrackId || 'any';
        const defaultLimit = modeId === 'screening' ? 6 : (modeId === 'company-rapid' ? 5 : 8);
        const limit = (typeof requestedCount === 'number' && requestedCount > 0) ? requestedCount : defaultLimit;

        if (modeId === 'company-rapid') {
            const rapidBank = (bank.banks && bank.banks['company-rapid']) || [];
            if (track === 'any') {
                // Balanced cross-company rapid-fire mix
                const byTrack = {};
                rapidBank.forEach(q => {
                    const t = q.company_track || 'other';
                    if (!byTrack[t]) byTrack[t] = [];
                    byTrack[t].push(q);
                });
                const keys = shuffleCopy(Object.keys(byTrack));
                const picked = [];
                let round = 0;
                while (picked.length < limit && round < 10) {
                    keys.forEach(k => {
                        if (picked.length < limit && byTrack[k][round]) picked.push(byTrack[k][round]);
                    });
                    round += 1;
                }
                return dedupeQuestions(picked).slice(0, limit);
            }
            // Specific Company Track: flagship company-rapid Qs first (Q1 anchored), then track-matched tech + HR traps
            const flagship = rapidBank.filter(q => matchesCompanyTrack(q, track));
            const trackAll = getCompanyTrackQuestions(bank, track).filter(q => !flagship.some(f => f.id === q.id));
            const head = flagship.length ? [flagship[0]] : [];
            const flagshipRest = flagship.length > 1 ? shuffleCopy(flagship.slice(1)) : [];
            const combined = dedupeQuestions(head.concat(flagshipRest, shuffleCopy(trackAll)));
            return combined.slice(0, limit);
        }

        let pool = [];
        if (modeId === 'screening') pool = (bank.banks && bank.banks.screening) || [];
        else if (modeId === 'hr-panel') pool = (bank.banks && bank.banks['hr-panel']) || [];
        else if (modeId === 'campus-pressure') pool = (bank.banks && bank.banks['campus-pressure']) || [];
        else if (modeId === 'domain-tech') {
            pool = (bank.banks && bank.banks.domains && bank.banks.domains[domainId])
                || (bank.banks && bank.banks.domains && bank.banks.domains.sa)
                || [];
        }

        if (track !== 'any') {
            const primaryMatched = pool.filter(q => matchesCompanyTrack(q, track));
            const primaryOther = pool.filter(q => !matchesCompanyTrack(q, track));
            let combined;
            if (modeId === 'domain-tech') {
                // Keep strictly within the chosen CA domain, prioritising track-relevant items first
                combined = primaryMatched.length
                    ? [primaryMatched[0]].concat(shuffleCopy(primaryMatched.slice(1)), shuffleCopy(primaryOther))
                    : [pool[0]].concat(shuffleCopy(pool.slice(1)));
            } else {
                // Prioritise mode questions matching the track, then flagship company-rapid Qs for that track, then rest of mode
                const flagship = ((bank.banks && bank.banks['company-rapid']) || []).filter(q => matchesCompanyTrack(q, track));
                const head = primaryMatched.length ? [primaryMatched[0]] : (pool.length ? [pool[0]] : []);
                const mid = shuffleCopy(primaryMatched.slice(1).concat(flagship.slice(0, Math.max(2, Math.floor(limit / 2)))));
                combined = dedupeQuestions(head.concat(mid, shuffleCopy(primaryOther)));
            }
            return dedupeQuestions(combined).slice(0, limit);
        }

        // Standard Any-Company flow: keep Question 1 anchored, shuffle rest gently
        if (pool.length <= limit) return pool.slice();
        const head = pool[0];
        const rest = shuffleCopy(pool.slice(1));
        return [head].concat(rest.slice(0, limit - 1));
    }

    function buildTranscriptText(session) {
        const lines = [
            'MSC CA FRESHER PROGRAM — MOCK INTERVIEW REPORT CARD',
            '====================================================',
            'Mode: ' + session.modeTitle
                + (session.domainName ? ' (' + session.domainName + ')' : '')
                + (session.companyTrackName ? ' · Track: ' + session.companyTrackName : ''),
            'Date: ' + new Date(session.finishedAt || Date.now()).toLocaleString('en-IN'),
            'Overall Score: ' + session.avgScore + '/100 (' + session.grade + ')',
            '',
        ];
        (session.turns || []).forEach((t, idx) => {
            lines.push('Q' + (idx + 1) + ': ' + t.question.question);
            lines.push('Your Answer (' + t.eval.wordCount + ' words, ' + t.eval.elapsedSec + 's):');
            lines.push(t.answer);
            lines.push('Score: ' + t.eval.totalScore + '/100 | Matched: ' + (t.eval.matched.join(', ') || 'None') + ' | Missed: ' + (t.eval.missed.join(', ') || 'None'));
            if (t.eval.redFlags && t.eval.redFlags.length) {
                lines.push('Red-Flag Blunders Caught (' + t.eval.redFlags.length + '):');
                t.eval.redFlags.forEach(rf => {
                    lines.push('  - [' + rf.label + '] Fix: ' + rf.fix);
                });
            }
            if (t.probeAnswer) {
                lines.push('Follow-up Probe: ' + t.eval.probe);
                lines.push('Your Follow-up: ' + t.probeAnswer);
            }
            const tip = t.question.mentor_tip || t.question.padam_tip;
            if (tip) lines.push("Padam's Mentor Tip: " + tip);
            lines.push("Padam's Spoken Model Answer:");
            lines.push(t.question.model_answer);
            lines.push('----------------------------------------------------');
        });
        lines.push('Want company-specific interview questions? Visit https://www.mystudentclub.com/ca-resource');
        return lines.join('\n');
    }

    // Optional live Worker hook (zero cost by default; only runs if explicitly configured)
    async function evaluateWithOptionalWorker(questionObj, answerText, elapsedSec, bankMeta) {
        const localEval = evaluateAnswer(questionObj, answerText, elapsedSec, bankMeta);
        const cfg = root.MSCFresherInterviewConfig;
        if (!cfg || !cfg.workerUrl) return localEval;
        try {
            const resp = await fetch(cfg.workerUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ question: questionObj.question, answer: answerText, concepts: questionObj.key_concepts }),
            });
            if (!resp.ok) return localEval;
            const live = await resp.json();
            if (live && typeof live.totalScore === 'number') return Object.assign({}, localEval, live);
        } catch (_) {}
        return localEval;
    }

    // ---------------- Storage Adapter ----------------

    function createAdapter() {
        const prog = root.MSCArticleshipProgress || null;
        if (prog && typeof prog.open === 'function') {
            let myDomain = null;
            try { myDomain = prog.getMyDomain(); } catch (_) {}
            const store = prog.open(TOOL, { defaults: { history: [] } });
            return {
                get: () => store.get(),
                update: fn => store.update(fn),
                myDomain: myDomain || 'sa',
            };
        }
        let mem = { history: [] };
        try {
            const raw = root.localStorage && root.localStorage.getItem(FALLBACK_KEY);
            if (raw) mem = Object.assign({ history: [] }, JSON.parse(raw));
        } catch (_) {}
        return {
            get: () => JSON.parse(JSON.stringify(mem)),
            update: fn => {
                const copy = JSON.parse(JSON.stringify(mem));
                mem = fn(copy) || copy;
                try { if (root.localStorage) root.localStorage.setItem(FALLBACK_KEY, JSON.stringify(mem)); } catch (_) {}
                return mem;
            },
            myDomain: 'sa',
        };
    }

    // ---------------- Browser UI Controller ----------------

    function formatClock(sec) {
        const s = Math.max(0, Math.floor(sec || 0));
        return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    }

    function start() {
        const mount = root.document && root.document.getElementById('ib-app');
        if (!mount) return;
        const gate = root.MSCArticleshipGate;
        const gateReady = gate && typeof gate.protect === 'function'
            ? gate.protect()
            : (root.document.documentElement.classList.remove('ap-gated'), Promise.resolve({ state: 'allow' }));

        const adapter = createAdapter();
        const SpeechRec = root.SpeechRecognition || root.webkitSpeechRecognition || null;
        const synth = root.speechSynthesis || null;

        let bank = null;
        let state = {
            screen: 'lobby',        // 'lobby' | 'interview' | 'report'
            selectedMode: 'screening',
            selectedDomain: adapter.myDomain || 'sa',
            selectedCompanyTrack: 'any',
            selectedCount: 6,
            ttsOn: Boolean(synth),
            questions: [],
            qIdx: 0,
            turns: [],
            currentAnswer: '',
            currentEval: null,
            showProbeBox: false,
            probeAnswer: '',
            elapsedSec: 0,
            recording: false,
            recordingField: 'main',
            micNotice: '',
            finishedSession: null,
        };

        let timerHandle = null;
        let recInstance = null;

        function stopTimer() {
            if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
        }
        function startTimer() {
            stopTimer();
            state.elapsedSec = 0;
            timerHandle = setInterval(() => {
                state.elapsedSec += 1;
                const el = root.document.getElementById('ib-timer');
                if (el && state.questions[state.qIdx]) {
                    const ideal = state.questions[state.qIdx].ideal_seconds || 60;
                    el.textContent = formatClock(state.elapsedSec) + ' / ' + ideal + 's target';
                    el.classList.toggle('is-over', state.elapsedSec > ideal + 25);
                }
            }, 1000);
        }

        function stopVoice() {
            if (recInstance) { try { recInstance.stop(); } catch (_) {} recInstance = null; }
            state.recording = false;
        }

        function speakText(text) {
            if (!state.ttsOn || !synth) return;
            try {
                synth.cancel();
                const u = new SpeechSynthesisUtterance(String(text || ''));
                u.lang = 'en-IN';
                u.rate = 0.98;
                const voices = synth.getVoices ? synth.getVoices() : [];
                const indian = voices.find(v => /en-IN/i.test(v.lang)) || voices.find(v => /en/i.test(v.lang));
                if (indian) u.voice = indian;
                synth.speak(u);
            } catch (_) {}
        }

        function toggleMic(targetField) {
            if (!SpeechRec) {
                state.micNotice = 'Voice recognition is not supported on this browser — type your spoken answer cleanly below.';
                render();
                return;
            }
            if (state.recording) {
                stopVoice();
                render();
                return;
            }
            try {
                if (synth) synth.cancel();
                const rec = new SpeechRec();
                rec.lang = 'en-IN';
                rec.continuous = true;
                rec.interimResults = true;
                const baseText = targetField === 'probe' ? state.probeAnswer : state.currentAnswer;
                let finalChunk = baseText ? baseText.trim() + ' ' : '';

                rec.onresult = ev => {
                    let interim = '';
                    for (let i = ev.resultIndex; i < ev.results.length; i++) {
                        const seg = ev.results[i][0].transcript;
                        if (ev.results[i].isFinal) finalChunk += seg + ' ';
                        else interim += seg;
                    }
                    const combined = (finalChunk + interim).trim();
                    if (targetField === 'probe') {
                        state.probeAnswer = combined;
                        const ta = root.document.getElementById('ib-probe-ta');
                        if (ta) ta.value = combined;
                    } else {
                        state.currentAnswer = combined;
                        const ta = root.document.getElementById('ib-answer-ta');
                        if (ta) ta.value = combined;
                        const wm = root.document.getElementById('ib-word-meta');
                        if (wm) wm.textContent = wordCount(combined) + ' words spoken';
                    }
                };
                rec.onerror = () => {
                    state.recording = false;
                    state.micNotice = 'Mic unavailable or permission denied — continue cleanly by typing below.';
                    render();
                };
                rec.onend = () => {
                    if (state.recording) { state.recording = false; render(); }
                };
                recInstance = rec;
                state.recording = true;
                state.recordingField = targetField || 'main';
                state.micNotice = '';
                rec.start();
                render();
            } catch (_) {
                state.recording = false;
                state.micNotice = 'Could not access microphone — type your spoken answer below.';
                render();
            }
        }

        function launchSession() {
            stopVoice();
            const modeMeta = bank.modes.find(m => m.id === state.selectedMode) || bank.modes[0];
            const domMeta = state.selectedMode === 'domain-tech'
                ? bank.domains.find(d => d.id === state.selectedDomain)
                : null;
            const tracks = getCompanyTracks(bank);
            const trackMeta = tracks.find(t => t.id === state.selectedCompanyTrack) || tracks[0];
            state.questions = pickSessionQuestions(
                bank,
                state.selectedMode,
                state.selectedDomain,
                state.selectedCompanyTrack,
                state.selectedCount
            );
            state.qIdx = 0;
            state.turns = [];
            state.currentAnswer = '';
            state.currentEval = null;
            state.showProbeBox = false;
            state.probeAnswer = '';
            state.micNotice = '';
            state.modeTitle = modeMeta.title;
            state.domainName = domMeta ? domMeta.name : '';
            state.companyTrackName = trackMeta && trackMeta.id !== 'any' ? trackMeta.short : '';
            state.screen = 'interview';
            startTimer();
            render();
            if (state.questions[0]) speakText(state.questions[0].question);
        }

        function finishSession() {
            stopTimer();
            stopVoice();
            if (synth) try { synth.cancel(); } catch (_) {}
            const turns = state.turns;
            const avg = turns.length ? Math.round(turns.reduce((a, t) => a + t.eval.totalScore, 0) / turns.length) : 0;
            const grade = avg >= 80 ? 'Interview-Ready' : (avg >= 62 ? 'Strong Foundation' : (avg >= 42 ? 'Needs Tightening' : 'Rehearse Again'));
            const summary = {
                id: 'sess-' + Date.now(),
                modeId: state.selectedMode,
                modeTitle: state.modeTitle,
                domainName: state.domainName,
                companyTrackName: state.companyTrackName,
                avgScore: avg,
                grade,
                count: turns.length,
                finishedAt: Date.now(),
                turns,
            };
            state.finishedSession = summary;
            adapter.update(s => {
                s.history = s.history || [];
                s.history.unshift({
                    id: summary.id,
                    modeTitle: summary.modeTitle,
                    domainName: summary.domainName,
                    companyTrackName: summary.companyTrackName,
                    avgScore: summary.avgScore,
                    grade: summary.grade,
                    count: summary.count,
                    date: new Date().toISOString().slice(0, 10),
                });
                s.history = s.history.slice(0, 15);
                return s;
            });
            state.screen = 'report';
            render();
        }

        function companionToolsHtml() {
            return (
                '<section class="ib-companion" aria-label="Companion Live MSC Interview Tools">' +
                '<p class="ib-companion-label">Companion Live MSC Tools</p>' +
                '<div class="ib-companion-grid">' +
                '<a class="ib-companion-card" href="https://www.mystudentclub.com/ai-interview.html" target="_blank" rel="noopener">' +
                '<div class="ib-companion-copy">' +
                '<span class="ib-companion-badge">Webcam + Voice</span>' +
                '<strong>Live Camera + Voice AI Mock Interview</strong>' +
                '<p>Practise on webcam with live voice scoring once you finish drilling questions here.</p>' +
                '</div>' +
                '<span class="ib-companion-go">Open →</span>' +
                '</a>' +
                '<a class="ib-companion-card" href="https://www.mystudentclub.com/interview-predictor.html" target="_blank" rel="noopener">' +
                '<div class="ib-companion-copy">' +
                '<span class="ib-companion-badge">CV + Company</span>' +
                '<strong>CV-Based Question Predictor</strong>' +
                '<p>Upload your CV + target company to predict bespoke questions before your interview.</p>' +
                '</div>' +
                '<span class="ib-companion-go">Open →</span>' +
                '</a>' +
                '</div>' +
                '</section>'
            );
        }

        function trackLabelFor(trackId) {
            const tracks = getCompanyTracks(bank);
            const found = tracks.find(t => t.id === trackId);
            return found ? found.short : '';
        }

        function renderLobby() {
            const hist = (adapter.get().history || []);
            const tracks = getCompanyTracks(bank);
            const activeTrack = tracks.find(t => t.id === state.selectedCompanyTrack) || tracks[0];
            const trackCount = state.selectedCompanyTrack === 'any'
                ? bank.stats.total_questions
                : getCompanyTrackQuestions(bank, state.selectedCompanyTrack).length;

            const modeCards = bank.modes.map(m => {
                const isFeatured = m.id === 'company-rapid';
                return (
                    '<button type="button" class="ib-mode-card' +
                    (state.selectedMode === m.id ? ' is-selected' : '') +
                    (isFeatured ? ' is-featured' : '') +
                    '" data-mode="' + esc(m.id) + '">' +
                    '<span class="ib-mode-badge' + (isFeatured ? ' is-accent' : '') + '">' + esc(m.badge) + '</span>' +
                    '<h2>' + esc(m.title) + '</h2>' +
                    '<p>' + esc(m.desc) + '</p>' +
                    '</button>'
                );
            }).join('');

            const domSelect = state.selectedMode === 'domain-tech'
                ? '<div class="ib-field"><label for="ib-dom-select">Pick Your CA Fresher Domain (All 18 Available)</label>' +
                  '<select class="ib-select" id="ib-dom-select">' +
                  bank.domains.map(d => '<option value="' + esc(d.id) + '"' + (d.id === state.selectedDomain ? ' selected' : '') + '>' + esc(d.name) + ' (' + esc(d.group) + ')</option>').join('') +
                  '</select></div>'
                : '';

            const companySelect =
                '<div class="ib-field">' +
                '<label for="ib-company-select">Company Rapid-Fire Track (Tune to Tomorrow\'s Interview)</label>' +
                '<select class="ib-select" id="ib-company-select">' +
                tracks.map(t => {
                    const cnt = t.id === 'any'
                        ? bank.stats.total_questions
                        : getCompanyTrackQuestions(bank, t.id).length;
                    return '<option value="' + esc(t.id) + '"' + (t.id === state.selectedCompanyTrack ? ' selected' : '') + '>' +
                        esc(t.name) + ' (' + cnt + ' Qs)</option>';
                }).join('') +
                '</select></div>';

            const countSelect =
                '<div class="ib-field">' +
                '<label for="ib-count-select">Mock Length</label>' +
                '<select class="ib-select" id="ib-count-select">' +
                '<option value="5"' + (state.selectedCount === 5 ? ' selected' : '') + '>5 Questions (Quick 10-Min Rapid-Fire)</option>' +
                '<option value="6"' + (state.selectedCount === 6 ? ' selected' : '') + '>6 Questions (HR Screening Pace)</option>' +
                '<option value="8"' + (state.selectedCount === 8 ? ' selected' : '') + '>8 Questions (Standard Panel)</option>' +
                '<option value="10"' + (state.selectedCount === 10 ? ' selected' : '') + '>10 Questions (Full Company Panel)</option>' +
                '</select></div>';

            const quickChips =
                '<div class="ib-track-chips" role="group" aria-label="Quick Company Track Filters">' +
                tracks.map(t =>
                    '<button type="button" class="ib-track-chip' + (state.selectedCompanyTrack === t.id ? ' is-active' : '') + '" data-track="' + esc(t.id) + '">' +
                    esc(t.short) + '</button>'
                ).join('') +
                '</div>' +
                '<p class="ib-track-hint"><b>Focus:</b> ' + esc(activeTrack.examples) + ' · <span>' + trackCount + ' tailored questions ready</span></p>';

            const histHtml = hist.length
                ? '<section style="margin-top:20px;"><h2 class="ap-h2" style="margin-top:0;">Recent Mock Sessions</h2><div class="ib-history-grid">' +
                  hist.map(h =>
                      '<div class="ib-hist-row"><div><b>' + esc(h.modeTitle) +
                      (h.domainName ? ' · ' + esc(h.domainName) : '') +
                      (h.companyTrackName ? ' · ' + esc(h.companyTrackName) : '') + '</b>' +
                      '<span style="display:block;font-size:12px;color:#64748b;">' + esc(h.date) + ' · ' + h.count + ' questions</span></div>' +
                      '<span class="ib-mode-badge">' + h.avgScore + '/100 · ' + esc(h.grade) + '</span></div>'
                  ).join('') + '</div></section>'
                : '';

            const startLabel = state.selectedCompanyTrack !== 'any'
                ? 'Start ' + state.selectedCount + '-Question ' + activeTrack.short + ' Mock →'
                : 'Start ' + state.selectedCount + '-Question Mock Interview →';

            return (
                '<div>' +
                '<p class="ib-day">Day 6 · Interviews</p>' +
                '<h1 class="ap-title">AI Interview <span class="ap-mark">Bot</span></h1>' +
                '<p class="ap-lede">' + esc(bank.subtitle) + '</p>' +
                '<div class="ib-callout">' +
                '<div><strong>' + esc(bank.ca_resource_title) + '</strong><p>' + esc(bank.ca_resource_body) + '</p></div>' +
                '<a class="ib-callout-cta" href="' + esc(bank.ca_resource_url) + '" target="_blank" rel="noopener">Open Company Questions →</a>' +
                '</div>' +

                '<div class="ib-modes">' + modeCards + '</div>' +

                '<div class="ib-setup-box">' +
                '<div class="ib-setup-grid">' +
                companySelect +
                countSelect +
                '</div>' +
                quickChips +
                domSelect +
                '<div class="ib-toggles-row">' +
                (synth ? '<label class="ib-switch"><input type="checkbox" id="ib-tts-toggle"' + (state.ttsOn ? ' checked' : '') + '> Read interviewer questions aloud (Voice TTS)</label>' : '') +
                '<span style="font-size:12.5px;color:#64748b;">' + (SpeechRec ? '🎙️ Voice input + typing ready' : '⌨️ Clean text practice ready') + ' · ' + bank.stats.total_questions + ' transcript-trained CA fresher questions loaded</span>' +
                '</div>' +
                '<div><button type="button" class="ib-btn is-teal" id="ib-start-btn" style="width:100%;">' + esc(startLabel) + '</button></div>' +
                '</div>' +
                companionToolsHtml() +
                histHtml +
                '</div>'
            );
        }

        function renderInterview() {
            const qObj = state.questions[state.qIdx];
            if (!qObj) return '';
            const total = state.questions.length;
            const ideal = qObj.ideal_seconds || 60;
            const [minW, maxW] = qObj.ideal_words || [45, 145];
            const ev = state.currentEval;
            const qTrackLabel = trackLabelFor(qObj.company_track);
            const qCompanyTags = Array.isArray(qObj.company_tags) && qObj.company_tags.length
                ? qObj.company_tags.slice(0, 3).join(' · ')
                : '';

            let evalHtml = '';
            if (ev) {
                const circCls = ev.totalScore >= 75 ? ' is-great' : (ev.totalScore < 50 ? ' is-low' : '');
                const nailedHtml = ev.matched.length
                    ? ev.matched.map(m => '<span class="ib-ctag is-hit">✓ ' + esc(m) + '</span>').join('')
                    : '<span class="ib-coach-empty">No core rubric concepts matched yet — check the missed concepts and Padam\'s Model Answer below.</span>';
                const missedHtml = ev.missed.length
                    ? ev.missed.map(m => '<span class="ib-ctag is-miss">○ Probe Risk: ' + esc(m) + '</span>').join('')
                    : '<span class="ib-ctag is-hit">✓ Full rubric coverage — ready for the strong follow-up probe!</span>';

                const starHtml = ev.starReport
                    ? '<div class="ib-star-row"><b>STAR Proof Check:</b> ' +
                      '<span class="ib-ctag ' + (ev.starReport.situation ? 'is-hit' : 'is-miss') + '">' + (ev.starReport.situation ? '✓' : '○') + ' Situation</span> ' +
                      '<span class="ib-ctag ' + (ev.starReport.action ? 'is-hit' : 'is-miss') + '">' + (ev.starReport.action ? '✓' : '○') + ' Action</span> ' +
                      '<span class="ib-ctag ' + (ev.starReport.result ? 'is-hit' : 'is-miss') + '">' + (ev.starReport.result ? '✓' : '○') + ' Result</span></div>'
                    : '';

                const fillerNote = ev.fillers.total > 0
                    ? 'Detected ' + ev.fillers.total + ' filler word' + (ev.fillers.total > 1 ? 's' : '') + ': ' + ev.fillers.found.map(f => '"' + f.word + '" (' + f.count + ')').join(', ')
                    : 'Zero verbal filler clutter detected — crisp delivery!';

                const redFlagsHtml = (ev.redFlags && ev.redFlags.length)
                    ? '<div class="ib-rf-box">' +
                      '<div class="ib-rf-head">' +
                      '<strong>⚠ Red-Flag Blunder' + (ev.redFlags.length > 1 ? 's' : '') + ' Caught (' + ev.redFlags.length + ')</strong>' +
                      '<span class="ib-rf-pen">−' + ev.redFlagPenalty + ' pts penalty</span>' +
                      '</div>' +
                      '<div class="ib-rf-list">' +
                      ev.redFlags.map(rf =>
                          '<div class="ib-rf-item is-' + esc(rf.severity) + '">' +
                          '<div class="ib-rf-title"><span class="ib-rf-pill">' + (rf.severity === 'high' ? 'RED FLAG' : 'WATCH OUT') + '</span> ' +
                          '<b>' + esc(rf.label) + '</b>' +
                          (rf.trigger ? ' <span class="ib-rf-trig">Caught: ' + esc(rf.trigger) + '</span>' : '') +
                          '</div>' +
                          '<p class="ib-rf-fix"><b>Exact Fix:</b> ' + esc(rf.fix) + '</p>' +
                          '</div>'
                      ).join('') +
                      '</div></div>'
                    : '<div class="ib-rf-clean">✓ <b>Zero Red-Flag Blunders Caught</b> — no apologies, firm badmouthing, unproven clichés, or trap phrases detected.</div>';

                const tipText = ev.mentorTip || qObj.mentor_tip || qObj.padam_tip || '';

                evalHtml =
                    '<div class="ib-scorecard">' +
                    '<div class="ib-score-head">' +
                    '<div class="ib-score-circle' + circCls + '">' + ev.totalScore + '</div>' +
                    '<div><strong style="font-size:18px;color:#06152F;">' + esc(ev.band) + '</strong>' +
                    (ev.redFlagPenalty > 0 ? ' <span class="ib-rf-pen" style="vertical-align:middle;">−' + ev.redFlagPenalty + ' red-flag pts</span>' : '') +
                    '<p style="margin:3px 0 0;font-size:13.5px;color:#475569;">' + esc(ev.lengthFeedback) + ' · ' + esc(fillerNote) + '</p></div>' +
                    '</div>' +

                    '<div class="ib-dims">' +
                    '<div class="ib-dim"><span>Key Concepts</span><b>' + ev.dimensions.concepts.score + '/' + ev.dimensions.concepts.max + '</b></div>' +
                    '<div class="ib-dim"><span>Structure</span><b>' + ev.dimensions.structure.score + '/' + ev.dimensions.structure.max + '</b></div>' +
                    '<div class="ib-dim"><span>Length &amp; Pace</span><b>' + ev.dimensions.pacing.score + '/' + ev.dimensions.pacing.max + '</b></div>' +
                    '<div class="ib-dim"><span>Crisp Delivery</span><b>' + ev.dimensions.delivery.score + '/' + ev.dimensions.delivery.max + '</b></div>' +
                    '</div>' +

                    '<section class="ib-coach-panel" aria-label="Mentor Coaching Callout">' +
                    '<div class="ib-coach-kicker">Mentor Coaching Callout</div>' +

                    '<div class="ib-coach-block">' +
                    '<p class="ib-coach-sub">1. What You Nailed</p>' +
                    '<div class="ib-concept-list">' + nailedHtml + '</div>' +
                    starHtml +
                    '</div>' +

                    '<div class="ib-coach-block">' +
                    '<p class="ib-coach-sub">2. What an Interviewer Will Probe Next</p>' +
                    '<div class="ib-concept-list" style="margin-bottom:8px;">' + missedHtml + '</div>' +
                    '<div class="ib-probe-banner"><b>Live Follow-Up Probe:</b> ' + esc(ev.probe) +
                    (state.showProbeBox
                        ? '<div style="margin-top:8px;display:grid;gap:8px;">' +
                          (SpeechRec ? '<div><button type="button" class="ib-mic-btn' + (state.recording && state.recordingField === 'probe' ? ' is-rec' : '') + '" id="ib-probe-mic-btn" style="min-height:34px;font-size:12.5px;padding:4px 12px;">' + (state.recording && state.recordingField === 'probe' ? '⏹ Stop Follow-Up Mic' : '🎙️ Speak Follow-Up') + '</button></div>' : '') +
                          '<textarea class="ib-textarea" id="ib-probe-ta" style="min-height:74px;" placeholder="Type or speak your quick 20-second response to this follow-up...">' + esc(state.probeAnswer) + '</textarea></div>'
                        : '<div style="margin-top:8px;"><button type="button" class="ib-btn" id="ib-open-probe" style="min-height:34px;font-size:12.5px;padding:4px 12px;">Answer Follow-Up Probe</button></div>') +
                    '</div>' +
                    '</div>' +

                    '<div class="ib-coach-block">' +
                    '<p class="ib-coach-sub">3. Red-Flag Blunder Check</p>' +
                    redFlagsHtml +
                    '</div>' +

                    '<div class="ib-coach-block">' +
                    '<p class="ib-coach-sub">4. Padam\'s Mentor Tip &amp; Clean Model Answer</p>' +
                    '<div class="ib-tip" style="margin-bottom:10px;"><b>Padam\'s Tip:</b> ' + esc(tipText) + '</div>' +
                    '<div class="ib-model-box"><h4>Spoken Model Answer</h4>' + esc(qObj.model_answer) + '</div>' +
                    '</div>' +
                    '</section>' +

                    '<div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;">' +
                    '<button type="button" class="ib-btn" id="ib-retry-q">Re-record / Retry Question</button>' +
                    '<button type="button" class="ib-btn is-teal" id="ib-next-q">' + (state.qIdx + 1 < total ? 'Next Question (' + (state.qIdx + 2) + '/' + total + ') →' : 'View Final Report Card →') + '</button>' +
                    '</div>' +
                    '</div>';
            }

            return (
                '<div>' +
                '<div class="ib-room-bar">' +
                '<div class="ib-room-pills">' +
                '<span class="ib-room-pill">' + esc(state.modeTitle) +
                (state.domainName ? ' · ' + esc(state.domainName) : '') +
                (state.companyTrackName ? ' · ' + esc(state.companyTrackName) : '') + '</span>' +
                '<span class="ib-room-pill">Q ' + (state.qIdx + 1) + ' of ' + total + '</span>' +
                '</div>' +
                '<div class="ib-room-pills">' +
                '<span class="ib-timer" id="ib-timer">' + formatClock(state.elapsedSec) + ' / ' + ideal + 's target</span>' +
                (synth ? '<button type="button" class="ib-room-pill" id="ib-toggle-tts-live" style="border:0;color:#fff;cursor:pointer;">' + (state.ttsOn ? '🔊 Voice On' : '🔇 Muted') + '</button>' : '') +
                '<button type="button" class="ib-room-pill" id="ib-quit-room" style="border:0;color:#fff;cursor:pointer;">Exit</button>' +
                '</div></div>' +

                '<div class="ib-interviewer">' +
                '<div class="ib-q-meta"><span class="ib-q-diff">' + esc(qObj.difficulty) + '</span>' +
                (qTrackLabel ? '<span class="ib-q-track">' + esc(qTrackLabel) + (qCompanyTags ? ' · ' + esc(qCompanyTags) : '') + '</span>' : '') +
                '<span>Target: ~' + ideal + ' sec (' + minW + '–' + maxW + ' words)</span>' +
                (qObj.requires_star ? '<span class="ib-q-diff" style="background:#fef3c7;color:#92400e;">STAR Story</span>' : '') +
                (synth ? '<button type="button" class="ib-btn" id="ib-replay-q" style="min-height:28px;padding:2px 10px;font-size:12px;margin-left:auto;">▶ Replay Audio</button>' : '') +
                '</div>' +
                '<h2 class="ib-q-text">' + esc(qObj.question) + '</h2>' +
                '</div>' +

                (!ev
                    ? '<div class="ib-composer">' +
                      '<div class="ib-mic-bar">' +
                      '<button type="button" class="ib-mic-btn' + (state.recording ? ' is-rec' : '') + '" id="ib-mic-btn">' +
                      (state.recording ? '⏹ Stop Recording' : '🎙️ Speak Your Answer') + '</button>' +
                      '<span class="ib-word-meta" id="ib-word-meta">' + wordCount(state.currentAnswer) + ' words</span>' +
                      '</div>' +
                      (state.micNotice ? '<p style="margin:0;font-size:12.5px;color:#b45309;">' + esc(state.micNotice) + '</p>' : '') +
                      '<textarea class="ib-textarea" id="ib-answer-ta" placeholder="Speak with the mic button above or type your spoken answer here just as you would say it in the interview room...">' + esc(state.currentAnswer) + '</textarea>' +
                      '<div class="ib-compose-foot">' +
                      '<button type="button" class="ib-btn" id="ib-skip-q">Skip Question</button>' +
                      '<button type="button" class="ib-btn is-teal" id="ib-submit-ans">Submit &amp; Score Answer →</button>' +
                      '</div></div>'
                    : evalHtml) +
                '</div>'
            );
        }

        function renderReport() {
            const s = state.finishedSession;
            if (!s) return '';
            const allMissed = [];
            const allRedFlags = [];
            let totalFillers = 0;
            s.turns.forEach(t => {
                totalFillers += t.eval.fillers.total;
                t.eval.missed.forEach(m => allMissed.push(m));
                (t.eval.redFlags || []).forEach(rf => allRedFlags.push(rf.label));
            });

            const turnCards = s.turns.map((t, idx) =>
                '<div class="ib-rep-item">' +
                '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:6px;">' +
                '<strong style="font-size:15px;color:#06152F;">Q' + (idx + 1) + '. ' + esc(t.question.question) + '</strong>' +
                '<span class="ib-mode-badge">' + t.eval.totalScore + '/100</span></div>' +
                '<p style="margin:4px 0;font-size:13.5px;color:#334155;"><b>Your answer (' + t.eval.wordCount + 'w, ' + t.eval.elapsedSec + 's):</b> ' + esc(t.answer) + '</p>' +
                (t.eval.redFlags && t.eval.redFlags.length
                    ? '<div class="ib-concept-list" style="margin:6px 0;">' +
                      t.eval.redFlags.map(rf => '<span class="ib-ctag is-miss">⚠ ' + esc(rf.label) + '</span>').join('') +
                      '</div>'
                    : '') +
                '<div class="ib-model-box" style="margin-top:8px;"><h4>Padam\'s Model Answer</h4>' + esc(t.question.model_answer) + '</div>' +
                '</div>'
            ).join('');

            return (
                '<div>' +
                '<p class="ib-day">Mock Interview Complete</p>' +
                '<h1 class="ap-title">Session <span class="ap-mark">Report Card</span></h1>' +

                '<div class="ib-scorecard" style="margin:14px 0;">' +
                '<div class="ib-score-head">' +
                '<div class="ib-score-circle' + (s.avgScore >= 75 ? ' is-great' : (s.avgScore < 50 ? ' is-low' : '')) + '">' + s.avgScore + '</div>' +
                '<div><strong style="font-size:20px;color:#06152F;">' + esc(s.grade) + ' · ' + esc(s.modeTitle) +
                (s.domainName ? ' (' + esc(s.domainName) + ')' : '') +
                (s.companyTrackName ? ' · ' + esc(s.companyTrackName) : '') + '</strong>' +
                '<p style="margin:4px 0 0;font-size:14px;color:#475569;">Answered ' + s.count + ' questions · Red flags caught: ' + allRedFlags.length + ' · Filler words: ' + totalFillers + ' · Missed concepts: ' + allMissed.length + '</p></div>' +
                '</div>' +
                (allRedFlags.length
                    ? '<div><p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#991b1b;text-transform:uppercase;">Fix These Red-Flag Habits Before Your Real Interview</p>' +
                      '<div class="ib-concept-list">' + [...new Set(allRedFlags)].slice(0, 8).map(rf => '<span class="ib-ctag is-miss">⚠ ' + esc(rf) + '</span>').join('') + '</div></div>'
                    : '<div class="ib-rf-clean">✓ <b>Zero Red-Flag Blunders Across the Entire Session</b> — sharp, composed delivery.</div>') +
                (allMissed.length
                    ? '<div><p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;">Revise These Missed Concepts Next</p>' +
                      '<div class="ib-concept-list">' + [...new Set(allMissed)].slice(0, 12).map(m => '<span class="ib-ctag is-miss">' + esc(m) + '</span>').join('') + '</div></div>'
                    : '<div class="ib-tip"><b>Padam\'s Note:</b> Clean sweep — you hit every core concept across this session. Hojayega!</div>') +
                '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
                '<button type="button" class="ib-btn is-teal" id="ib-dl-transcript">Download Full Transcript (.txt)</button>' +
                '<button type="button" class="ib-btn is-navy" id="ib-new-session">Start Another Mock Round</button>' +
                '</div>' +
                '</div>' +

                '<div class="ib-callout">' +
                '<div><strong>' + esc(bank.ca_resource_title) + '</strong><p>' + esc(bank.ca_resource_body) + '</p></div>' +
                '<a class="ib-callout-cta" href="' + esc(bank.ca_resource_url) + '" target="_blank" rel="noopener">Open Company Questions →</a>' +
                '</div>' +

                companionToolsHtml() +

                '<div class="ib-report-list">' + turnCards + '</div>' +
                '</div>'
            );
        }

        function render() {
            if (!bank) return;
            if (state.screen === 'lobby') mount.innerHTML = renderLobby();
            else if (state.screen === 'interview') mount.innerHTML = renderInterview();
            else mount.innerHTML = renderReport();
        }

        mount.addEventListener('click', async e => {
            const modeBtn = e.target.closest('[data-mode]');
            if (modeBtn) {
                const nextMode = modeBtn.getAttribute('data-mode');
                state.selectedMode = nextMode;
                if (nextMode === 'screening') state.selectedCount = 6;
                else if (nextMode === 'company-rapid') state.selectedCount = 5;
                else state.selectedCount = 8;
                render();
                return;
            }
            const trackChip = e.target.closest('[data-track]');
            if (trackChip) {
                state.selectedCompanyTrack = trackChip.getAttribute('data-track');
                render();
                return;
            }
            if (e.target.id === 'ib-start-btn') { launchSession(); return; }
            if (e.target.id === 'ib-mic-btn') { toggleMic('main'); return; }
            if (e.target.id === 'ib-probe-mic-btn') { toggleMic('probe'); return; }
            if (e.target.id === 'ib-replay-q') {
                const qObj = state.questions[state.qIdx];
                if (qObj) speakText(qObj.question);
                return;
            }
            if (e.target.id === 'ib-toggle-tts-live') {
                state.ttsOn = !state.ttsOn;
                if (!state.ttsOn && synth) try { synth.cancel(); } catch (_) {}
                render();
                return;
            }
            if (e.target.id === 'ib-quit-room') {
                stopTimer(); stopVoice();
                if (synth) try { synth.cancel(); } catch (_) {}
                state.screen = 'lobby';
                render();
                return;
            }
            if (e.target.id === 'ib-submit-ans') {
                const ta = root.document.getElementById('ib-answer-ta');
                if (ta) state.currentAnswer = ta.value;
                if (wordCount(state.currentAnswer) < 5) {
                    state.micNotice = 'Speak or type at least one full sentence before scoring.';
                    render();
                    return;
                }
                stopVoice();
                stopTimer();
                const qObj = state.questions[state.qIdx];
                state.currentEval = await evaluateWithOptionalWorker(qObj, state.currentAnswer, state.elapsedSec, bank);
                render();
                if (state.ttsOn && state.currentEval.probe) speakText(state.currentEval.probe);
                return;
            }
            if (e.target.id === 'ib-skip-q') {
                stopVoice();
                if (state.qIdx + 1 < state.questions.length) {
                    state.qIdx += 1;
                    state.currentAnswer = '';
                    state.currentEval = null;
                    state.showProbeBox = false;
                    state.probeAnswer = '';
                    startTimer();
                    render();
                    speakText(state.questions[state.qIdx].question);
                } else {
                    finishSession();
                }
                return;
            }
            if (e.target.id === 'ib-open-probe') {
                state.showProbeBox = true;
                render();
                return;
            }
            if (e.target.id === 'ib-retry-q') {
                state.currentEval = null;
                state.showProbeBox = false;
                state.probeAnswer = '';
                startTimer();
                render();
                return;
            }
            if (e.target.id === 'ib-next-q') {
                const probeTa = root.document.getElementById('ib-probe-ta');
                if (probeTa) state.probeAnswer = probeTa.value;
                state.turns.push({
                    question: state.questions[state.qIdx],
                    answer: state.currentAnswer,
                    eval: state.currentEval,
                    probeAnswer: state.probeAnswer.trim(),
                });
                if (state.qIdx + 1 < state.questions.length) {
                    state.qIdx += 1;
                    state.currentAnswer = '';
                    state.currentEval = null;
                    state.showProbeBox = false;
                    state.probeAnswer = '';
                    startTimer();
                    render();
                    speakText(state.questions[state.qIdx].question);
                } else {
                    finishSession();
                }
                return;
            }
            if (e.target.id === 'ib-dl-transcript' && state.finishedSession) {
                const txt = buildTranscriptText(state.finishedSession);
                const blob = new Blob([txt], { type: 'text/plain;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = root.document.createElement('a');
                a.href = url;
                a.download = 'msc-mock-interview-transcript.txt';
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                return;
            }
            if (e.target.id === 'ib-new-session') {
                state.screen = 'lobby';
                render();
            }
        });

        mount.addEventListener('change', e => {
            if (e.target.id === 'ib-dom-select') { state.selectedDomain = e.target.value; }
            if (e.target.id === 'ib-company-select') { state.selectedCompanyTrack = e.target.value; render(); }
            if (e.target.id === 'ib-count-select') { state.selectedCount = parseInt(e.target.value, 10) || 8; render(); }
            if (e.target.id === 'ib-tts-toggle') { state.ttsOn = e.target.checked; }
        });

        mount.addEventListener('input', e => {
            if (e.target.id === 'ib-answer-ta') {
                state.currentAnswer = e.target.value;
                const wm = root.document.getElementById('ib-word-meta');
                if (wm) wm.textContent = wordCount(state.currentAnswer) + ' words';
            }
            if (e.target.id === 'ib-probe-ta') state.probeAnswer = e.target.value;
        });

        Promise.all([
            fetch(DATA_URL).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
            gateReady,
        ])
            .then(([json]) => { bank = json; render(); })
            .catch(() => {
                mount.innerHTML = '<div class="ap-card">Could not load the mock interview bank right now. Refresh the page and try again.</div>';
            });
    }

    return {
        TOOL,
        wordCount,
        detectFillers,
        detectRedFlags,
        evaluateAnswer,
        getCompanyTracks,
        getCompanyTrackQuestions,
        pickSessionQuestions,
        buildTranscriptText,
        start,
    };
});
