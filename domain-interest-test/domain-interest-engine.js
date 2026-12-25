/* CA Domain Interest Assessment & Free Upskilling Finder — Pure Scoring & URL Engine */
(function (global) {
    'use strict';

    function getData(customData) {
        if (customData) return customData;
        if (typeof global !== 'undefined' && global.MSCDomainInterestData) return global.MSCDomainInterestData;
        if (typeof require === 'function') return require('./domain-interest-data.js');
        throw new Error('MSCDomainInterestData is not loaded');
    }

    function computeMaxScores(data) {
        const d = getData(data);
        const maxScores = {};
        const maxCoreScores = {};
        d.DOMAINS.forEach(dom => {
            maxScores[dom.id] = 0;
            maxCoreScores[dom.id] = 0;
        });
        d.QUESTIONS.forEach(q => {
            d.DOMAINS.forEach(dom => {
                let best = 0;
                q.options.forEach(opt => {
                    const w = (opt.weights && opt.weights[dom.id]) || 0;
                    if (w > best) best = w;
                });
                maxScores[dom.id] += best;
                if (q.core) maxCoreScores[dom.id] += best;
            });
        });
        return { maxScores, maxCoreScores };
    }

    function normalizeStage(stageId, data) {
        const d = getData(data);
        const valid = d.STAGES.find(s => s.id === stageId);
        return valid ? valid.id : d.STAGES[0].id;
    }

    function scoreAssessment(answers, stageId, data) {
        const d = getData(data);
        const stage = normalizeStage(stageId, d);
        const { maxScores, maxCoreScores } = computeMaxScores(d);
        const raw = {};
        const coreRaw = {};
        const signalsByDomain = {};

        d.DOMAINS.forEach(dom => {
            raw[dom.id] = 0;
            coreRaw[dom.id] = 0;
            signalsByDomain[dom.id] = [];
        });

        let answeredCount = 0;
        d.QUESTIONS.forEach(q => {
            const key = answers && answers[q.id];
            if (!key) return;
            const opt = q.options.find(o => o.key === key);
            if (!opt) return;
            answeredCount += 1;
            const weights = opt.weights || {};
            Object.keys(weights).forEach(domId => {
                if (raw[domId] === undefined) return;
                const w = Number(weights[domId]) || 0;
                if (w <= 0) return;
                raw[domId] += w;
                if (q.core) coreRaw[domId] += w;
                signalsByDomain[domId].push({
                    questionId: q.id,
                    weight: w,
                    core: Boolean(q.core),
                    signal: opt.signal
                });
            });
        });

        const ranked = d.DOMAINS.map((dom, index) => {
            const max = maxScores[dom.id] || 1;
            const coreMax = maxCoreScores[dom.id] || 1;
            const pct = Math.min(99, Math.round((raw[dom.id] / max) * 100));
            const corePct = coreRaw[dom.id] / coreMax;
            const topSignals = signalsByDomain[dom.id]
                .slice()
                .sort((a, b) => (b.weight - a.weight) || (Number(b.core) - Number(a.core)))
                .map(item => item.signal)
                .filter((sig, idx, arr) => sig && arr.indexOf(sig) === idx)
                .slice(0, 3);

            return {
                id: dom.id,
                domain: dom,
                raw: raw[dom.id],
                max,
                pct,
                coreRaw: coreRaw[dom.id],
                corePct,
                index,
                reasons: topSignals
            };
        }).sort((a, b) => {
            if (b.pct !== a.pct) return b.pct - a.pct;
            if (Math.abs(b.corePct - a.corePct) > 0.0001) return b.corePct - a.corePct;
            if (b.raw !== a.raw) return b.raw - a.raw;
            return a.index - b.index;
        });

        const scoreById = {};
        ranked.forEach(item => { scoreById[item.id] = item; });

        const clusterScores = d.CLUSTERS.map(cluster => {
            const memberScores = cluster.domains
                .map(id => scoreById[id])
                .filter(Boolean);
            const bestPct = memberScores.reduce((hi, m) => Math.max(hi, m.pct), 0);
            const avgPct = memberScores.length
                ? Math.round(memberScores.reduce((sum, m) => sum + m.pct, 0) / memberScores.length)
                : 0;
            // Blend peak interest (70%) with cluster breadth (30%) for intuitive visual bar
            const pct = Math.round(bestPct * 0.7 + avgPct * 0.3);
            return {
                id: cluster.id,
                name: cluster.name,
                short: cluster.short,
                color: cluster.color,
                pct,
                topDomainId: memberScores.sort((a, b) => b.pct - a.pct)[0]?.id || cluster.domains[0]
            };
        }).sort((a, b) => b.pct - a.pct);

        const primary = ranked[0];
        const secondary = ranked[1];
        const third = ranked[2];
        const naturalBackup = scoreById[primary.domain.backupId] || secondary;

        return {
            stage,
            stageInfo: d.STAGES.find(s => s.id === stage) || d.STAGES[0],
            answeredCount,
            totalQuestions: d.QUESTIONS.length,
            complete: answeredCount === d.QUESTIONS.length,
            ranked,
            scoreById,
            top3: [primary, secondary, third],
            primary,
            secondary,
            third,
            naturalBackup,
            clusters: clusterScores
        };
    }

    function compareDomains(domainIdA, domainIdB, data) {
        const d = getData(data);
        const a = d.DOMAINS.find(item => item.id === domainIdA);
        const b = d.DOMAINS.find(item => item.id === domainIdB);
        if (!a || !b) return null;

        const urlsA = new Set(a.courses.map(c => c.url));
        const sharedCourses = b.courses.filter(c => urlsA.has(c.url));
        const sameCluster = a.cluster === b.cluster;
        const naturalPair = a.backupId === b.id || b.backupId === a.id;

        return {
            a,
            b,
            sameCluster,
            naturalPair,
            sharedCourses,
            overlapNote: naturalPair
                ? 'Natural adjacent pair — strong skill and interview overlap.'
                : sameCluster
                    ? 'Same CA career cluster — core concepts carry over directly.'
                    : 'Cross-cluster pair — gives you two distinct options to test via free simulations.'
        };
    }

    function encodeShareState(stage, answers, data) {
        const d = getData(data);
        const st = normalizeStage(stage, d);
        const seq = d.QUESTIONS.map(q => {
            const key = answers && answers[q.id];
            return (key && q.options.some(o => o.key === key)) ? key : '_';
        }).join('');
        return `r=${encodeURIComponent(st)}.${seq}`;
    }

    function decodeShareState(hashOrQuery, data) {
        const d = getData(data);
        const raw = String(hashOrQuery || '').replace(/^[#?]+/, '');
        const params = new URLSearchParams(raw);
        const token = params.get('r');
        if (!token || !token.includes('.')) return null;
        const [stageRaw, seq] = token.split('.');
        if (!seq || seq.length !== d.QUESTIONS.length) return null;
        const answers = {};
        let validCount = 0;
        for (let i = 0; i < d.QUESTIONS.length; i += 1) {
            const q = d.QUESTIONS[i];
            const ch = seq[i];
            if (q.options.some(o => o.key === ch)) {
                answers[q.id] = ch;
                validCount += 1;
            }
        }
        if (validCount < d.QUESTIONS.length) return null;
        return {
            stage: normalizeStage(stageRaw, d),
            answers
        };
    }

    function scoreRealityCheck(domainId, ratings, data) {
        const d = getData(data);
        const dom = d.DOMAINS.find(item => item.id === domainId);
        if (!dom) return null;

        const checks = Array.isArray(dom.realityChecks) ? dom.realityChecks : [];
        const map = (ratings && typeof ratings === 'object') ? ratings : {};
        let likeCount = 0;
        let dislikeCount = 0;
        let coreLikes = 0;
        let coreDislikes = 0;
        let tradeoffLikes = 0;
        let tradeoffDislikes = 0;

        checks.forEach(item => {
            const val = map[item.id];
            if (val === 'like') {
                likeCount += 1;
                if (item.kind === 'tradeoff') tradeoffLikes += 1;
                else coreLikes += 1;
            } else if (val === 'dislike') {
                dislikeCount += 1;
                if (item.kind === 'tradeoff') tradeoffDislikes += 1;
                else coreDislikes += 1;
            }
        });

        const ratedCount = likeCount + dislikeCount;
        const total = checks.length;
        const fitPct = ratedCount > 0 ? Math.round((likeCount / ratedCount) * 100) : null;

        const altList = (Array.isArray(dom.altDomains) ? dom.altDomains : [])
            .map(entry => {
                const altDom = d.DOMAINS.find(x => x.id === entry.id);
                return altDom ? { id: altDom.id, name: altDom.name, shortName: altDom.shortName, why: entry.why } : null;
            })
            .filter(Boolean);

        let status = 'empty';
        let headline = `Tap Like or Dislike on ${dom.shortName} work realities`;
        let summary = 'Rate at least 3 daily realities above to see whether you genuinely enjoy this domain — not just its title.';
        let suggestedVerdict = null;

        if (ratedCount > 0 && ratedCount < 3) {
            status = 'partial';
            headline = `${ratedCount} of ${total} realities rated — keep going`;
            summary = `Rate ${3 - ratedCount} more statement${3 - ratedCount === 1 ? '' : 's'} to unlock your clear fit verdict for ${dom.shortName}.`;
        } else if (ratedCount >= 3) {
            if (fitPct >= 67 && coreDislikes <= 1) {
                status = 'strong';
                suggestedVerdict = 'like';
                headline = `Strong Fit — You genuinely like ${dom.shortName}`;
                summary = `You liked ${likeCount} of ${ratedCount} real day-to-day moments. Shortlist ${dom.shortName} and start your first free upskilling project below.`;
            } else if (coreLikes >= 2 && tradeoffDislikes >= 2 && fitPct >= 40) {
                status = 'tradeoff_warning';
                suggestedVerdict = 'maybe';
                headline = `You like the work, but watch ${dom.shortName}’s trade-offs`;
                summary = `The core work appeals to you, yet ${tradeoffDislikes} real-world trade-offs gave you pause. Test 1 free simulation below and compare the close alternatives before committing.`;
            } else if (fitPct >= 40) {
                status = 'mixed';
                suggestedVerdict = 'maybe';
                headline = `Mixed Signal — Test ${dom.shortName} before locking in`;
                summary = `You are split (${likeCount} liked vs ${dislikeCount} disliked). Try one 3-hour free simulation below or take the 2-minute interest test to compare against other CA domains.`;
            } else {
                status = 'rethink';
                suggestedVerdict = 'dislike';
                headline = `Good Catch — ${dom.shortName} may drain you`;
                summary = `You disliked ${dislikeCount} of ${ratedCount} day-to-day realities. Better to discover this now — check the alternatives below or take the 2-minute test to find a stronger fit.`;
            }
        }

        return {
            domainId: dom.id,
            total,
            ratedCount,
            likeCount,
            dislikeCount,
            coreLikes,
            coreDislikes,
            tradeoffLikes,
            tradeoffDislikes,
            fitPct,
            status,
            headline,
            summary,
            suggestedVerdict,
            alternatives: altList
        };
    }

    function summarizePreferences(preferences, data) {
        const d = getData(data);
        const map = (preferences && typeof preferences === 'object') ? preferences : {};
        const liked = [];
        const disliked = [];
        const unmarked = [];
        d.DOMAINS.forEach(dom => {
            if (map[dom.id] === 'like') liked.push(dom);
            else if (map[dom.id] === 'dislike') disliked.push(dom);
            else unmarked.push(dom);
        });
        return { liked, disliked, unmarked };
    }

    const ENGINE = {
        computeMaxScores,
        normalizeStage,
        scoreAssessment,
        compareDomains,
        encodeShareState,
        decodeShareState,
        scoreRealityCheck,
        summarizePreferences
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ENGINE;
    }
    global.MSCDomainInterestEngine = ENGINE;
})(typeof window !== 'undefined' ? window : globalThis);
