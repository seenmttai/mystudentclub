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

    const ENGINE = {
        computeMaxScores,
        normalizeStage,
        scoreAssessment,
        compareDomains,
        encodeShareState,
        decodeShareState
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ENGINE;
    }
    global.MSCDomainInterestEngine = ENGINE;
})(typeof window !== 'undefined' ? window : globalThis);
