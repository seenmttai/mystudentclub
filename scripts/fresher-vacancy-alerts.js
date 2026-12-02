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

        /** Keywords match on " title " (padded, lower case), so the domain master's keywords such as "TP " keep their meaning. */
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

        /**
         * A post's domains, split by where they come from: `primary` from its Category and "Primary Domain", `secondary`
         * from "Secondary Domain" only (a post can match through either, but only a primary match names the domain).
         */
        function postDomainSets(post) {
            const title = post.Job_Title || '';
            const ids = labels => uniq(labels.filter(Boolean).flatMap(label => labelDomains(label, title)));
            const primary = ids([post.Category, post['Primary Domain']]);
            const secondary = ids([post['Secondary Domain']]).filter(id => !primary.includes(id));
            return { primary: domainIds.filter(id => primary.includes(id)), secondary: domainIds.filter(id => secondary.includes(id)) };
        }

        /** Domain ids of a post (primary and secondary together), in screen order. */
        function postDomains(post) {
            const sets = postDomainSets(post);
            return domainIds.filter(id => sets.primary.includes(id) || sets.secondary.includes(id));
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

        /** A typed home town: letters, spaces, dots and dashes, at most rules.home_town_max; '' when unusable or already a listed city. */
        function homeTown(value) {
            const t = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
            if (!t || t.length > rules.home_town_max || !/^[A-Za-z][A-Za-z .-]*$/.test(t) || t.length < 3) return '';
            return cityByAlias(t) ? '' : t;
        }
        function homeTownMatches(prefs, post) {
            if (!prefs.home_town) return false;
            const re = new RegExp(`(^|[^a-z])${escapeRe(norm(prefs.home_town))}([^a-z]|$)`);
            return re.test(norm(post.Location));
        }

        function normalisePrefs(raw) {
            const p = raw || {};
            const pick = (list, allowed, max) => uniq((Array.isArray(list) ? list : []).filter(v => allowed.includes(v))).slice(0, max);
            const flag = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
            return {
                is_on: flag(p.is_on, true),
                domains: pick(p.domains, domainIds, rules.max_domains),
                cities: pick(p.cities, cityNames, rules.max_cities),
                employer_types: pick(p.employer_types, employerIds, employerIds.length),
                home_town: homeTown(p.home_town),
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
            if (!prefs.cities.length && !prefs.home_town && !prefs.include_pan_india && !prefs.include_remote) return 'need_city';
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
            if (homeTownMatches(prefs, post)) return true;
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
        // The portal groups several openings in one row titled "3 Statutory Audit roles"; the next such row from the same
        // company ("4 Statutory Audit roles") is the same listing, so the count is left out of the key.
        const GROUPED = /^\d+\s+(.+?)\s+roles?$/i;
        function dedupeKey(post) {
            const company = norm(post.company_key || post.Company);
            const title = String(post.Job_Title || '').trim();
            const grouped = GROUPED.exec(title);
            return grouped ? `${company}|group:${norm(grouped[1])}` : `${company}|${norm(title)}`;
        }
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
                const key = dedupeKey(post);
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
            const v = Math.round((rupees / 100000) * 100) / 100;
            return String(v);
        };

        // Pay as a post states it. Read from the post's "CTC Range" first, then from its Description (read only to find
        // this phrase; the description itself is never shown). pay_min/pay_max are used only when they differ: the
        // trigger that fills them keeps the LOW end of a stated range in both, so a single figure from them is not a CTC.
        const NUM = '(\\d+(?:\\.\\d+)?)';
        const LAKH = '(?:lpa|lakhs?|lacs?|l\\b)';
        const RS = '(?:₹|rs\\.?|inr)?\\s*';
        const DASH = '\\s*(?:–|—|-|to)\\s*';
        const MONTHLY = /^\s*(?:\/-\s*)?(?:per\s*month|\/\s*month|p\.?\s*m\.?(?![a-z])|a\s*month|monthly|pm\b)/i;
        const RANGE_LAKH = new RegExp(`${RS}${NUM}\\s*(?:${LAKH})?${DASH}${RS}${NUM}\\s*${LAKH}`, 'i');
        const RANGE_RUPEES = new RegExp(`${RS}(\\d{1,2}(?:,\\d{2})*,\\d{3}|\\d{5,8})\\s*(?:\\/-)?${DASH}${RS}(\\d{1,2}(?:,\\d{2})*,\\d{3}|\\d{5,8})\\s*(?:\\/-)?`, 'i');
        const ONE_LAKH = new RegExp(`${RS}${NUM}\\s*${LAKH}`, 'i');
        const ONE_RUPEE = new RegExp(`${RS}(\\d{1,3}(?:,\\d{2,3})+|\\d{4,6})\\s*(?:\\/-)?`, 'gi');
        // "up to", "maximum", "max", "not more than" anywhere in the same clause, up to 40 characters before the
        // figure ("Maximum CTC is approximately Rs 12 LPA").
        const UP_TO = /\b(?:up\s*to|upto|max(?:imum)?|not\s*more\s*than)\b/i;
        function upToBefore(s, at) {
            const before = s.slice(Math.max(0, at - 40), at);
            const clause = before.split(/[.;!?]\s/).pop();
            return UP_TO.test(clause);
        }

        /** [low, high, upTo, monthly] in rupees a year from a line of text, or null. */
        function payFromText(raw) {
            const s = String(raw || '').replace(/\s+/g, ' ');
            if (!s) return null;
            const found = [];
            let m = RANGE_LAKH.exec(s);
            if (m) found.push({ at: m.index, pay: [Number(m[1]) * 100000, Number(m[2]) * 100000, false, false] });
            m = RANGE_RUPEES.exec(s);
            if (m) {
                let lo = Number(m[1].replace(/,/g, ''));
                let hi = Number(m[2].replace(/,/g, ''));
                const tail = s.slice(m.index + m[0].length);
                // A month's pay: said so, or too small to be a year's CTC for a qualified CA.
                const monthly = MONTHLY.test(tail) || hi < 200000;
                if (monthly) { lo *= 12; hi *= 12; }
                found.push({ at: m.index, pay: [lo, hi, false, monthly] });
            }
            m = ONE_LAKH.exec(s);
            if (m) found.push({ at: m.index, pay: [Number(m[1]) * 100000, Number(m[1]) * 100000, upToBefore(s, m.index), false], single: true });
            // A single monthly figure: "₹90,000 per month", "Rs 30,000 pm".
            for (const one of s.matchAll(ONE_RUPEE)) {
                const v = Number(one[1].replace(/,/g, ''));
                if (v < 5000 || v > 500000 || !MONTHLY.test(s.slice(one.index + one[0].length))) continue;
                found.push({ at: one.index, pay: [v * 12, v * 12, upToBefore(s, one.index), true], single: true });
                break;
            }
            if (!found.length) return null;
            // The first pay phrase in the text; a range wins over a single figure that is part of it.
            found.sort((x, y) => x.at - y.at || (x.single ? 1 : 0) - (y.single ? 1 : 0));
            return found[0].pay;
        }

        function payRupees(post) {
            const fromRange = payFromText(post['CTC Range']);
            if (fromRange) return fromRange;
            const fromText = payFromText(post.Description);
            if (fromText) return fromText;
            const lo = Number(post.pay_min) || 0;
            const hi = Number(post.pay_max) || 0;
            if (lo && hi && lo < hi) return [lo, hi, false, false];
            return null;
        }

        /**
         * "₹7.2–9 lakh", "₹10 lakh" or "up to ₹12 lakh", a year; null when the post states no pay, or a yearly figure
         * under the floor (a month's pay typed as the CTC) or over the ceiling. A figure the post marks as monthly is
         * shown as its year (×12) whatever its size: the floor is only for unmarked figures.
         */
        function payText(post) {
            const pay = payRupees(post);
            if (!pay) return null;
            let [lo, hi, upTo, monthly] = pay;
            if (lo > hi) [lo, hi] = [hi, lo];
            if ((!monthly && lo < rules.pay_floor_rupees) || hi > rules.pay_ceiling_rupees) return null;
            const a = lakh(lo);
            const b = lakh(hi);
            if (upTo && a === b) return fill(text.pay_up_to, { a: b });
            return a === b ? fill(text.pay_one, { a }) : fill(text.pay_range, { a, b });
        }

        function jobUrl(post) {
            return `${rules.jobs_url}?id=${encodeURIComponent(post.id)}&type=fresher`;
        }

        /**
         * Where the vacancy is, as this student should read it: their own city first ("Kolkata + 2 more"), their typed
         * home town, else why it reached them ("Pan India (Bengaluru)", "Remote"). Without a setting: the post's cities.
         */
        function placeText(post, prefs) {
            const cities = postCities(post);
            const more = (first, n) => (n > 0 ? fill(text.place_more, { city: first, n }) : first);
            if (prefs && prefs.cities && prefs.cities.length) {
                const own = cities.filter(c => prefs.cities.includes(c));
                if (own.length) return more(own[0], cities.length - 1);
            }
            if (prefs && homeTownMatches(prefs, post)) {
                return more(prefs.home_town, cities.length);
            }
            const where = cities.length ? more(cities[0], cities.length - 1) : String(post.Location || '').split(',')[0].trim();
            if (prefs && prefs.include_remote && isRemote(post)) return where && !/remote/i.test(where) ? fill(text.place_own, { label: text.place_remote, city: where }) : text.place_remote;
            if (isPanIndia(post)) return where && !panIndia.has(norm(where)) ? fill(text.place_own, { label: text.place_pan, city: where }) : text.place_pan;
            return where || text.place_pan;
        }

        /** "4 pm", "12:30 pm" in IST. */
        function istTime(moment) {
            const d = new Date(Number(moment) + IST_MS);
            const h = d.getUTCHours();
            const m = d.getUTCMinutes();
            const h12 = h % 12 === 0 ? 12 : h % 12;
            return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
        }

        /** "Today, 12 pm", "Yesterday, 4 pm", "3 days ago": the same calendar a heading uses (IST). */
        function postedText(post, now) {
            const at = Date.parse(post.Created_At);
            const days = Math.round((Date.parse(`${istDate(now)}T00:00:00Z`) - Date.parse(`${istDate(at)}T00:00:00Z`)) / DAY_MS);
            if (days <= 0) return fill(text.posted_today, { time: istTime(at) });
            if (days === 1) return fill(text.posted_yesterday, { time: istTime(at) });
            return fill(text.posted_days, { n: days });
        }

        function deadlineText(post) {
            if (!post.deadline) return null;
            const d = new Date(`${post.deadline}T00:00:00Z`);
            if (Number.isNaN(d.getTime())) return null;
            const label = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
            return fill(text.apply_by, { date: label });
        }

        /** "also Statutory Audit" when the post reached this student only through its secondary domain, else null. */
        function secondaryTag(post, prefs) {
            if (!prefs || !prefs.domains) return null;
            const sets = postDomainSets(post);
            if (sets.primary.some(d => prefs.domains.includes(d))) return null;
            const via = sets.secondary.find(d => prefs.domains.includes(d));
            return via ? fill(text.also_domain, { domain: domainById[via].name }) : null;
        }

        /** One vacancy as the page and the mail show it, for this student's setting. */
        function item(post, now, prefs) {
            return {
                id: post.id,
                company: String(post.Company || '').trim(),
                role: String(post.Job_Title || '').trim(),
                city: placeText(post, prefs),
                place: placeText(post, prefs),
                tag: secondaryTag(post, prefs),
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

        /** The one domain every item matched as its primary domain, or null (then the push names no domain). */
        function sharedDomain(prefs, posts) {
            const per = posts.map(p => postDomainSets(p).primary.filter(d => prefs.domains.includes(d)));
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
            // The same ten-capped list the page's "New today" shows.
            const n = result.items.length;
            const first = result.items[0];
            const domain = sharedDomain(prefs, result.items);
            const title = domain
                ? fill(n === 1 ? text.push_title_one : text.push_title_many, { n, domain: domain.name })
                : fill(n === 1 ? text.push_title_mixed_one : text.push_title_mixed, { n });
            const more = n > 1 ? fill(text.push_more, { n: n - 1 }) : '';
            const company = String(first.Company || '').trim();
            // Only the student's own city here ("Deloitte India in Kolkata and 4 more"): a second "+ n more" for the
            // post's other cities would read as more vacancies. The card and the mail keep "Kolkata + 2 more".
            const place = placeText(first, prefs).replace(/ \+ \d+ more$/, '');
            // "Triolt Energy (Pan India) and 4 more", never "in Pan India" / "in Remote".
            const label = [text.place_pan, text.place_remote].find(l => place === l || place.startsWith(`${l} (`));
            const description = label
                ? fill(text.push_body_label, { company, place: label, more })
                : fill(text.push_body, { company, city: place, more });
            return {
                topic: topicFor(alertKey),
                title,
                description,
                link: pageUrl({ day: istDate(now || Date.now()) }),
            };
        }

        /** The mail for one student's day, as the msc-mail outbox payload. */
        function mailPayload(prefs, result, alertKey, now) {
            if (!result.total) return null;
            const items = result.items.map(post => item(post, now, prefs));
            const n = items.length;
            // Like the push: a domain is named only when every item matched it as its primary domain.
            const domain = sharedDomain(prefs, result.items);
            const subject = n === 1
                ? fill(text.mail_subject_one, { role: items[0].role, company: items[0].company })
                : domain
                    ? fill(text.mail_subject_many, { n, domain: domain.name })
                    : fill(text.mail_subject_mixed, { n });
            return {
                subject,
                intro: text.mail_intro,
                items,
                total: result.total,
                more: result.total > n ? fill(text.mail_more, { n: result.total - n }) : '',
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
            postDomainSets,
            placeText,
            dedupeKey,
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
            payFromText,
            postedText,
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
