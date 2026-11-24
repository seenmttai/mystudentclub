/**
 * MSC CA Fresher Program: Vacancy Alerts, the matcher.
 * One module for the alert page (browser) and the daily digest (workers/job-digest-worker): which "Fresher Jobs"
 * posts match a student's domains, cities and employer types, and what the daily push and mail say.
 * Every name, label map and word comes from msc-ca-fresher-program/vacancy-alerts/vacancy-alerts.json (generated
 * from the programme's domain master); nothing here types a domain name.
 *
 * Browser: window.MSCFresherVacancyAlerts.create(config). Node and the Worker: require / import this file.
 */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MSCFresherVacancyAlerts = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
    'use strict';

    const IST_MS = 330 * 60 * 1000;
    const DAY_MS = 24 * 60 * 60 * 1000;

    const norm = value => String(value == null ? '' : value).trim().toLowerCase().replace(/\s+/g, ' ');
    const escapeRe = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const uniq = list => Array.from(new Set(list));
    const fill = (template, vars) => String(template).replace(/\{(\w+)\}/g, (_, key) => (vars[key] == null ? '' : String(vars[key])));

    function create(config) {
        if (!config || !Array.isArray(config.domains)) throw new Error('vacancy-alerts config missing');
        const rules = config.rules;
        const text = config.text;
        const domainIds = config.domains.map(d => d.id);
        const domainById = Object.fromEntries(config.domains.map(d => [d.id, d]));
        const employerIds = config.employer_types.map(e => e.id);
        const cityList = config.cities.hubs.concat(config.cities.others);
        const cityNames = cityList.map(c => c.name);
        const cityMatchers = cityList.map(c => ({
            name: c.name,
            res: c.aliases.map(a => new RegExp(`(^|[^a-z])${escapeRe(a)}([^a-z]|$)`)),
        }));
        const panIndia = new Set(config.cities.pan_india);
        const remoteRes = config.cities.remote.map(a => new RegExp(`(^|[^a-z])${escapeRe(a)}([^a-z]|$)`));

        // ---- what a post is ----

        /** Keywords match on " title " (padded, lower case), so F.03 keywords such as "TP " keep their meaning. */
        function splitDomain(key, title) {
            const hay = ` ${norm(title)} `;
            for (const rule of config.splits[key] || []) {
                if ('else' in rule) return rule.else;
                if (rule.any.some(word => hay.includes(word.toLowerCase()))) return rule.domain;
            }
            return null;
        }

        function labelDomains(label, title) {
            const target = config.post_labels[norm(label)];
            if (!target) return [];
            if (Array.isArray(target)) return target;
            const id = splitDomain(target.split, title);
            return id ? [id] : [];
        }

        /** Domain ids of a post, from its Category, "Primary Domain" and "Secondary Domain" labels (union). */
        function postDomains(post) {
            const title = post.Job_Title || '';
            const labels = [post.Category, post['Primary Domain'], post['Secondary Domain']].filter(Boolean);
            const ids = uniq(labels.flatMap(label => labelDomains(label, title)));
            return domainIds.filter(id => ids.includes(id));
        }

        function postCities(post) {
            const hay = norm(post.Location);
            if (!hay) return [];
            return cityMatchers.filter(c => c.res.some(re => re.test(hay))).map(c => c.name);
        }

        function isPanIndia(post) {
            if (post.is_pan_india === true) return true;
            if (postCities(post).length) return false;
            const parts = norm(post.Location).split(/\s*[,/;|]\s*/).filter(Boolean);
            return parts.length > 0 && parts.every(part => panIndia.has(part));
        }

        function isRemote(post) {
            if (norm(post.work_mode) === 'remote') return true;
            const hay = norm(post.Location);
            return remoteRes.some(re => re.test(hay));
        }

        /** Candidate employer-type ids; [] = the post does not say. */
        function postEmployerTypes(post) {
            const label = post.employer_type || post['Company Type'];
            return label ? (config.portal_employer_types[norm(label)] || []) : [];
        }

        function yoeOf(post) {
            const n = Number(post.yoe);
            return post.yoe === null || post.yoe === undefined || post.yoe === '' || Number.isNaN(n) ? null : n;
        }

        /** Fresher posts only, ever: "Experienced" rows and hidden rows never reach a fresher. */
        function isFresherPost(post, freshersOnly) {
            if (!post || post.hidden === true) return false;
            if (post.Experience !== rules.fresher_experience) return false;
            const yoe = yoeOf(post);
            if (freshersOnly) return (yoe === null || yoe <= rules.freshers_only_max_yoe) && post.pqe_required !== true;
            return yoe === null || yoe <= rules.fresher_max_yoe;
        }

        // ---- the student's setting ----

        function normalisePrefs(raw) {
            const p = raw || {};
            const pick = (list, allowed, max) => uniq((Array.isArray(list) ? list : []).filter(v => allowed.includes(v))).slice(0, max);
            const flag = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
            return {
                is_on: flag(p.is_on, true),
                domains: pick(p.domains, domainIds, rules.max_domains),
                cities: pick(p.cities, cityNames, rules.max_cities),
                employer_types: pick(p.employer_types, employerIds, employerIds.length),
                include_pan_india: flag(p.include_pan_india, true),
                include_remote: flag(p.include_remote, true),
                freshers_only: flag(p.freshers_only, false),
                by_push: flag(p.by_push, true),
                by_mail: flag(p.by_mail, true),
            };
        }

        /** The first problem with a setting, as a text key, or null. */
        function problem(prefs) {
            if (!prefs.domains.length) return 'need_domain';
            if (!prefs.cities.length && !prefs.include_pan_india && !prefs.include_remote) return 'need_city';
            if (!prefs.by_push && !prefs.by_mail) return 'need_channel';
            return null;
        }

        const splitList = value => (Array.isArray(value) ? value : String(value || '').split(','))
            .map(v => String(v).trim()).filter(Boolean);

        /**
         * A first setting from the MSC profile: the Role Fit Quiz's domain, backup and cities when it has saved them,
         * else the profile's preferred domains, locations and company types.
         */
        function prefsFromProfile(profile) {
            const p = profile || {};
            let domains = [];
            const quiz = [p.fresher_domain, p.fresher_backup_domain].filter(Boolean);
            if (quiz.length) domains = quiz;
            else domains = splitList(p.preferred_domains).flatMap(v => config.profile_domains[v] || []);
            let cities = Array.isArray(p.fresher_cities) && p.fresher_cities.length ? p.fresher_cities : [];
            if (!cities.length) {
                const raw = splitList(p.preferred_locations);
                cities = raw.map(v => config.profile_cities[v] || cityByAlias(v)).filter(Boolean);
            }
            const types = splitList(p.preferred_company_type).flatMap(v => config.profile_company_types[v] || []);
            const prefs = normalisePrefs({
                domains,
                cities: cities.filter(c => cityNames.includes(c)),
                employer_types: uniq(types),
            });
            return prefs;
        }

        function cityByAlias(value) {
            const hay = norm(value);
            const hit = cityMatchers.find(c => c.res.some(re => re.test(hay)));
            return hit ? hit.name : null;
        }

        // ---- matching ----

        function placeMatches(prefs, post) {
            if (prefs.cities.length && postCities(post).some(c => prefs.cities.includes(c))) return true;
            if (prefs.include_pan_india && isPanIndia(post)) return true;
            if (prefs.include_remote && isRemote(post)) return true;
            return false;
        }

        function employerMatches(prefs, post) {
            if (!prefs.employer_types.length) return true;
            const types = postEmployerTypes(post);
            return !types.length || types.some(t => prefs.employer_types.includes(t));
        }

        function matches(prefs, post) {
            if (!isFresherPost(post, prefs.freshers_only)) return false;
            if (!postDomains(post).some(d => prefs.domains.includes(d))) return false;
            return placeMatches(prefs, post) && employerMatches(prefs, post);
        }

        const timeOf = post => Date.parse(post.Created_At);
        const newestFirst = (a, b) => (timeOf(b) - timeOf(a)) || (Number(b.id) - Number(a.id));

        /**
         * The matching posts created after `from` and up to `through` (Dates or ms), newest first, one per company and
         * role (a re-post of the same role counts once), at most `limit` (default: the daily ten).
         */
        function digest(prefs, posts, from, through, limit) {
            const lo = Number(from);
            const hi = Number(through);
            const seen = new Set();
            const all = [];
            for (const post of posts.slice().sort(newestFirst)) {
                const t = timeOf(post);
                if (!(t > lo && t <= hi)) continue;
                if (!matches(prefs, post)) continue;
                const key = `${norm(post.company_key || post.Company)}|${norm(post.Job_Title)}`;
                if (seen.has(key)) continue;
                seen.add(key);
                all.push(post);
            }
            const max = limit || rules.max_items;
            return { items: all.slice(0, max), total: all.length };
        }

        /** The day's window: (yesterday's cut-off, today's cut-off]. The cut-off is 08:00 IST less the settle minute. */
        function cutoff(now) {
            const t = Number(now instanceof Date ? now.getTime() : now);
            const [h, m] = rules.cutoff_ist.split(':').map(Number);
            const offset = (h * 60 + m - rules.settle_minutes) * 60 * 1000;
            const istDay = Math.floor((t + IST_MS) / DAY_MS) * DAY_MS;
            let cut = istDay - IST_MS + offset;
            if (cut > t) cut -= DAY_MS;
            return new Date(cut);
        }

        function windowFor(now) {
            const through = cutoff(now);
            return { from: new Date(through.getTime() - rules.window_hours * 60 * 60 * 1000), through };
        }

        /** IST calendar date (YYYY-MM-DD) of a moment. */
        function istDate(moment) {
            return new Date(Number(moment instanceof Date ? moment.getTime() : moment) + IST_MS).toISOString().slice(0, 10);
        }

        // ---- what a student sees ----

        const lakh = rupees => {
            const v = Math.round((rupees / 100000) * 10) / 10;
            return String(v).replace(/\.0$/, '');
        };

        function payRupees(post) {
            const range = String(post['CTC Range'] || '');
            let m = range.match(/(\d+(?:\.\d+)?)\s*(?:–|-|to)\s*₹?\s*(\d+(?:\.\d+)?)\s*(?:lpa|lakhs?|l\b)/i);
            if (m) return [Number(m[1]) * 100000, Number(m[2]) * 100000];
            m = range.match(/([\d,]{7,9})\s*(?:–|-|to)\s*₹?\s*([\d,]{7,9})/);
            if (m) return [Number(m[1].replace(/,/g, '')), Number(m[2].replace(/,/g, ''))];
            m = range.match(/(\d+(?:\.\d+)?)\s*(?:lpa|lakhs?)/i);
            if (m) return [Number(m[1]) * 100000, Number(m[1]) * 100000];
            const lo = Number(post.pay_min) || null;
            const hi = Number(post.pay_max) || lo;
            if (lo || hi) return [lo || hi, hi];
            return null;
        }

        /** "₹7.2–9 lakh" or "₹10 lakh", or null when the post states no pay or a figure that cannot be a year's CTC. */
        function payText(post) {
            const pay = payRupees(post);
            if (!pay) return null;
            let [lo, hi] = pay;
            if (lo > hi) [lo, hi] = [hi, lo];
            if (lo < rules.pay_floor_rupees || hi > rules.pay_ceiling_rupees) return null;
            const a = lakh(lo);
            const b = lakh(hi);
            return a === b ? fill(text.pay_one, { a }) : fill(text.pay_range, { a, b });
        }

        function jobUrl(post) {
            return `${rules.jobs_url}?id=${encodeURIComponent(post.id)}&type=fresher`;
        }

        function cityText(post) {
            const cities = postCities(post);
            if (cities.length) return cities.slice(0, 2).join(', ');
            const loc = String(post.Location || '').split(',')[0].trim();
            return loc || 'India';
        }

        function postedText(post, now) {
            const days = Math.round((Date.parse(`${istDate(now)}T00:00:00Z`) - Date.parse(`${istDate(Date.parse(post.Created_At))}T00:00:00Z`)) / DAY_MS);
            if (days <= 0) return text.posted_today;
            if (days === 1) return text.posted_yesterday;
            return fill(text.posted_days, { n: days });
        }

        function deadlineText(post) {
            if (!post.deadline) return null;
            const d = new Date(`${post.deadline}T00:00:00Z`);
            if (Number.isNaN(d.getTime())) return null;
            const label = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
            return fill(text.apply_by, { date: label });
        }

        /** One vacancy as the page and the mail show it. */
        function item(post, now) {
            return {
                id: post.id,
                company: String(post.Company || '').trim(),
                role: String(post.Job_Title || '').trim(),
                city: cityText(post),
                pay: payText(post),
                posted: postedText(post, now || Date.now()),
                deadline: deadlineText(post),
                experience: yoeOf(post) === 1 ? text.up_to_one_year : null,
                url: jobUrl(post),
            };
        }

        function domainNames(ids) {
            return ids.map(id => (domainById[id] ? domainById[id].name : id));
        }

        /** The one domain all the items share, or null. */
        function sharedDomain(prefs, posts) {
            const per = posts.map(p => postDomains(p).filter(d => prefs.domains.includes(d)));
            const first = per[0] || [];
            const common = first.filter(d => per.every(list => list.includes(d)));
            return common.length ? domainById[common[0]] : null;
        }

        function pageUrl(params) {
            const q = new URLSearchParams(params || {}).toString();
            return q ? `${rules.page_url}?${q}` : rules.page_url;
        }

        function topicFor(alertKey) {
            return `${rules.topic_prefix}${String(alertKey).toLowerCase()}`;
        }

        /** The push for one student's day: one message to their own topic, opening the alerts page. */
        function pushMessage(prefs, result, alertKey, now) {
            if (!result.total) return null;
            const n = result.total;
            const first = result.items[0];
            const domain = sharedDomain(prefs, result.items);
            const title = domain
                ? fill(n === 1 ? text.push_title_one : text.push_title_many, { n, domain: domain.name })
                : fill(text.push_title_mixed, { n });
            const more = n > 1 ? fill(text.push_more, { n: n - 1 }) : '';
            return {
                topic: topicFor(alertKey),
                title,
                description: fill(text.push_body, { company: String(first.Company || '').trim(), city: cityText(first), more }),
                link: pageUrl({ day: istDate(now || Date.now()) }),
            };
        }

        /** The mail for one student's day, as the msc-mail outbox payload. */
        function mailPayload(prefs, result, alertKey, now) {
            if (!result.total) return null;
            const n = result.total;
            const items = result.items.map(post => item(post, now));
            const subject = n === 1
                ? fill(text.mail_subject_one, { role: items[0].role, company: items[0].company })
                : fill(text.mail_subject_many, { n, domains: domainNames(prefs.domains.slice(0, 2)).join(' and ') });
            return {
                subject,
                intro: text.mail_intro,
                items,
                total: n,
                more: n > items.length ? fill(text.mail_more, { n: n - items.length }) : '',
                settings_url: pageUrl(),
                settings_label: text.mail_settings,
                off_url: pageUrl({ off: alertKey }),
                off_label: text.mail_off,
            };
        }

        return {
            config,
            norm,
            labelDomains,
            postDomains,
            postCities,
            isPanIndia,
            isRemote,
            postEmployerTypes,
            isFresherPost,
            normalisePrefs,
            problem,
            prefsFromProfile,
            matches,
            digest,
            cutoff,
            windowFor,
            istDate,
            payText,
            item,
            pushMessage,
            mailPayload,
            topicFor,
            pageUrl,
            domainNames,
        };
    }

    return { create };
});
