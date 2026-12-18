/* CA Domain Interest Assessment & Free Upskilling Finder — Data Module
   All external course/simulation URLs are verified 100% free to access. */
(function (global) {
    'use strict';

    const STAGES = [
        {
            id: 'inter',
            label: 'CA Inter / Pre-Articleship',
            short: 'CA Inter',
            hint: 'Choosing an articleship domain',
            resourceUrl: '/articleship-resources',
            resourceLabel: 'Free Articleship Resources',
            programUrl: '/articleship-program/',
            programLabel: 'MSC Articleship Program'
        },
        {
            id: 'articleship',
            label: 'Articleship / Pre-Industrial Training',
            short: 'Articleship / IT',
            hint: 'Exploring Industrial Training or upskilling alongside articleship',
            resourceUrl: '/ca-industrial-training-resources',
            resourceLabel: 'Free Industrial Training Toolkit',
            programUrl: '/ca-industrial-training-program/',
            programLabel: 'MSC Industrial Training Program'
        },
        {
            id: 'finalist',
            label: 'CA Finalist / Newly Qualified CA',
            short: 'CA Final / Fresher',
            hint: 'Locking primary + backup domain for campus & off-campus',
            resourceUrl: '/ca-fresher-training-resources',
            resourceLabel: 'Free CA Fresher Resources',
            programUrl: '/msc-ca-fresher-program/',
            programLabel: 'MSC CA Freshers Program'
        },
        {
            id: 'semi',
            label: 'Semi-Qualified CA / Exploring',
            short: 'Semi-Qualified',
            hint: 'Building job-ready skills to land a strong finance role',
            resourceUrl: '/semi-qualified-ca-resources',
            resourceLabel: 'Free Semi-Qualified CA Resources',
            programUrl: '/ca-industrial-training-program/',
            programLabel: 'MSC Industrial Training Program'
        }
    ];

    const CLUSTERS = [
        { id: 'assurance', name: 'Assurance & Risk', short: 'Assurance', color: '#4f46e5', domains: ['sa', 'ia'] },
        { id: 'tax', name: 'Taxation & Law', short: 'Taxation', color: '#0284c7', domains: ['dt', 'gst'] },
        { id: 'corpfin', name: 'Corporate Finance', short: 'Corp Finance', color: '#059669', domains: ['fpa', 'fr'] },
        { id: 'deals', name: 'Deals & Markets', short: 'Deals & IB', color: '#7c3aed', domains: ['ib', 'val'] },
        { id: 'bfsi_tech', name: 'Banking & Finance Tech', short: 'Banking & Tech', color: '#d97706', domains: ['bank', 'tech'] }
    ];

    const UNIVERSAL_FREE_COURSES = [
        {
            id: 'univ-excel-cfi',
            skill: 'Excel 365 for Finance',
            title: 'Excel Fundamentals — Formulas for Finance',
            provider: 'Corporate Finance Institute (CFI)',
            format: 'Free Course',
            duration: '3–4 hrs',
            certificate: true,
            url: 'https://corporatefinanceinstitute.com/course/excel-fundamentals-formulas-for-finance/',
            takeaway: 'Master XLOOKUP, INDEX-MATCH, SUMIFS, PivotTables and fast keyboard shortcuts.'
        },
        {
            id: 'univ-excel-forage',
            skill: 'Excel Automation',
            title: 'Excel Skills for Business Finance',
            provider: 'Forage',
            format: 'Free Simulation',
            duration: '3–4 hrs',
            certificate: true,
            url: 'https://www.theforage.com/simulations/forage/sponsored-content-excel-skills-for-busi-xue7',
            takeaway: 'Clean raw finance datasets, automate summaries and build clean management tables.'
        },
        {
            id: 'univ-powerbi-ms',
            skill: 'Power BI & Dashboards',
            title: 'Get Started with Microsoft Data Analytics (PL-300 Path)',
            provider: 'Microsoft Learn',
            format: 'Free Course',
            duration: '6–8 hrs',
            certificate: false,
            url: 'https://learn.microsoft.com/en-us/training/paths/data-analytics-microsoft/',
            takeaway: 'Power BI Desktop is free; learn data cleaning, star schemas and visual storytelling.'
        },
        {
            id: 'univ-sqlbolt',
            skill: 'SQL for Finance Data',
            title: 'Interactive SQL Lessons (Browser-Based)',
            provider: 'SQLBolt',
            format: 'Free Course',
            duration: '3–5 hrs',
            certificate: false,
            url: 'https://sqlbolt.com/',
            takeaway: 'Write SELECT, JOIN, GROUP BY and aggregations directly in your browser — zero setup.'
        }
    ];

    const DOMAINS = [
        {
            id: 'sa',
            name: 'Statutory Audit & Assurance',
            shortName: 'Statutory Audit',
            cluster: 'assurance',
            tagline: 'Check whether a company’s financial statements tell the true and fair story.',
            mondayWork: [
                'Test revenue, inventory, receivables and fixed assets against invoices, bank statements and Ind AS / AS rules.',
                'Prepare clean Excel audit workpapers, verify Schedule III disclosures and clear senior review notes.'
            ],
            whoHires: 'Big 4 India & Global Delivery Centres (USI / GDS / AC / KGS), Big 6, Top-20 & Mid-size CA Firms',
            entryTitles: ['Audit Article', 'Audit Associate', 'Assurance Executive', 'Global Audit Analyst'],
            backupId: 'fr',
            backupWhy: 'Audit and Financial Reporting share the exact same Ind AS / Schedule III engine — one checks the books, the other builds them.',
            stageNext: {
                inter: 'Target a statutory audit team at a Big 4, Big 6, or strong mid-size firm; start with one Forage audit simulation before firm interviews.',
                articleship: 'If you are in audit, pick up one full area end-to-end (revenue or receivables) and sharpen Ind AS 115/116 for corporate Industrial Training.',
                finalist: 'Apply to both India practice and Big 4 Global Delivery Centres; know Ind AS 115, 116, CARO 2020 and cut-off testing cold.',
                semi: 'Build strong Excel reconciliation and IFRS/US GAAP basics — Big 4 Global Delivery Centres actively hire semi-qualified talent.'
            },
            cvTip: 'List completed Forage simulations under "Projects & Job Simulations" (never under Work Experience) and check company-specific audit rounds on MSC CA Resource.',
            workRhythm: {
                hours: '9:30 AM – 7:30 PM (11+ hrs in audit season)',
                busy: 'Apr–Jun (listed) & Jul–Sep (tax / unlisted audits)',
                travel: 'Client offices & stock counts (low in Big 4 GCCs)'
            },
            likes: [
                'Seeing how an entire business works end-to-end through its financial statements',
                'Keeps the widest exit doors open — FDD, Controllership, FP&A or Big 4 Global',
                'Working across multiple industries, clients and CFO teams early in your career',
                'Clear annual promotion ladder and the highest fresher hiring volume across India'
            ],
            dislikes: [
                'Heavy documentation — half the job is evidencing every check for review notes',
                'Long evenings & occasional weekends during Apr–Jun (up to Sep in mid-size firms)',
                'Checking historical books rather than making forward-looking business decisions',
                'Client-site travel and physical inventory counts in India practice teams'
            ],
            realityChecks: [
                { id: 'sa-1', kind: 'core', text: 'Checking revenue, inventory & bank records against Ind AS / Schedule III to spot misstatements' },
                { id: 'sa-2', kind: 'core', text: 'Rotating across different companies and industries every few months instead of one desk' },
                { id: 'sa-3', kind: 'core', text: 'Starting in a switchable foundation that opens exits into FDD, Reporting or FP&A later' },
                { id: 'sa-4', kind: 'tradeoff', text: 'Maintaining detailed Excel workpapers, tick-marks and clearing manager/partner review notes' },
                { id: 'sa-5', kind: 'tradeoff', text: 'Putting in late evenings and peak sprints during Apr–Jun / tax audit season' },
                { id: 'sa-6', kind: 'tradeoff', text: 'Travelling to client offices or factories for walkthroughs and year-end stock counts' }
            ],
            altDomains: [
                { id: 'fr', why: 'Same Ind AS depth inside one company, with steadier hours and less travel.' },
                { id: 'val', why: 'Apply financial-statement analysis to live M&A deals instead of annual audits.' }
            ],
            upskillingAreas: [
                {
                    title: 'Ind AS, IFRS & Schedule III Disclosures',
                    priority: 'Start First',
                    hours: '10–12 hrs',
                    why: 'Every audit interview tests Revenue (Ind AS 115), Leases (Ind AS 116), Impairment (Ind AS 36) and CARO 2020 clauses.',
                    project: 'Pick one listed company’s Annual Report and write a 1-page note checking its revenue recognition, contingent liabilities and audit report key audit matters.'
                },
                {
                    title: 'Excel Audit Workpapers & Cut-Off Testing',
                    priority: 'Start First',
                    hours: '6–8 hrs',
                    why: '70%+ of your daily work is reconciling ledgers, testing samples, ageing schedules and clearing tie-outs in Excel.',
                    project: 'Create a dummy sales cut-off & debtors ageing workbook using XLOOKUP, SUMIFS and PivotTables (no real client data).'
                },
                {
                    title: 'Audit Sampling, Assertions & RoMM',
                    priority: 'Core Skill',
                    hours: '5–6 hrs',
                    why: 'Interviewers test practical audit logic: materiality, existence vs completeness assertions and substantive analytical procedures.',
                    project: 'Build a 1-page Audit Program template for Cash & Bank and Trade Receivables listing assertions, risks and test steps.'
                },
                {
                    title: 'US GAAP vs IFRS Basics (for Global Delivery)',
                    priority: 'Standout Edge',
                    hours: '5–6 hrs',
                    why: 'Big 4 Global Delivery Centres (Deloitte USI, EY GDS, PwC AC, KPMG KGS) work heavily on US/UK files.',
                    project: 'Make a 1-page cheat sheet of the 8 biggest differences between Ind AS / IFRS and US GAAP (LIFO, R&D, leases, reversals).'
                }
            ],
            courses: [
                {
                    title: 'PwC US Audit Job Simulation',
                    provider: 'Forage · PwC',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/pwc-us/audit-w3fr',
                    whatYouLearn: 'Practice purchasing-cycle testing, process walkthroughs and clear audit workpaper documentation.'
                },
                {
                    title: 'KPMG Audit & Assurance Job Simulation',
                    provider: 'Forage · KPMG',
                    format: 'Free Simulation',
                    duration: '3–5 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/kpmg-ca/audit-assurance-el6n',
                    whatYouLearn: 'Review trial balances, perform control & substantive testing and apply audit Excel formulas.'
                },
                {
                    title: 'EY Audit Job Simulation',
                    provider: 'Forage · EY',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/ey/audit-k5kl',
                    whatYouLearn: 'Work through data-driven audit evidence checks and real client risk observations.'
                },
                {
                    title: 'IAS Plus — Free IFRS & Ind AS Standards Guides',
                    provider: 'Deloitte IAS Plus',
                    format: 'Official Portal',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://www.iasplus.com/en',
                    whatYouLearn: 'Crisp standard-by-standard summaries, illustrative financial statements and IFRS vs US GAAP comparisons.'
                },
                {
                    title: 'ICAI BoS Knowledge Portal (Auditing & FR Lectures)',
                    provider: 'ICAI',
                    format: 'Free Lectures',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://boslive.icai.org/',
                    whatYouLearn: 'Free ICAI Board of Studies lectures, Standards on Auditing summaries and Ind AS educational material.'
                },
                {
                    title: 'Excel Fundamentals — Formulas for Finance',
                    provider: 'CFI',
                    format: 'Free Course',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://corporatefinanceinstitute.com/course/excel-fundamentals-formulas-for-finance/',
                    whatYouLearn: 'Fast lookups, error-free reconciliations and clean workpaper shortcuts.'
                }
            ],
            sprint: [
                'Week 1: Finish the PwC US Audit simulation on Forage and save a neat summary of what you tested.',
                'Week 2: Master XLOOKUP, SUMIFS, PivotTables and ageing formulas using the CFI free Excel course.',
                'Week 3: Read one listed company’s Independent Auditor’s Report (KAMs + CARO) and Ind AS 115/116 notes on IAS Plus.',
                'Week 4: Complete the KPMG Audit simulation and revise your top 15 audit interview questions on MSC CA Resource.'
            ]
        },
        {
            id: 'ia',
            name: 'Internal Audit, Risk & Forensic',
            shortName: 'Internal Audit & Risk',
            cluster: 'assurance',
            tagline: 'Find broken processes, control gaps, vendor leaks and fraud red flags before they cost crores.',
            mondayWork: [
                'Walk through Procure-to-Pay, Order-to-Cash or HR processes, test IFC / SOX controls and spot revenue or vendor leakages.',
                'Run duplicate-payment / Benford analytics in Excel and write crisp audit observations (Issue → Root Cause → Impact → Fix).'
            ],
            whoHires: 'Big 4 Risk Consulting / Forensics, Grant Thornton, BDO, Protiviti, Listed Corporates & Global Bank GCCs',
            entryTitles: ['Internal Audit Article', 'Risk Advisory Analyst', 'GRC / SOX Associate', 'Forensic Analyst'],
            backupId: 'sa',
            backupWhy: 'Internal Audit and Statutory Audit both build strong control judgment — you can pivot across firms and corporate IA teams smoothly.',
            stageNext: {
                inter: 'Read how Procure-to-Pay and Order-to-Cash cycles actually work; finish Goldman Sachs Internal Audit or EY Forensics on Forage before interviews.',
                articleship: 'Document at least 3 quantified cost-saving or control-fix observations from your work; learn Power Query for large ledger analytics.',
                finalist: 'Prepare 2–3 real process-gap case studies (Issue, Root Cause, Impact, Recommendation) and brush up on IFC, SOX and ITGC basics.',
                semi: 'Combine Excel/Power Query anomaly checks with SOX/RCM knowledge — risk consulting teams value hands-on data testing.'
            },
            cvTip: 'Frame every risk project around business impact (e.g., "flagged duplicate vendor payouts") rather than just saying "conducted internal audit".',
            workRhythm: {
                hours: '9:30 AM – 7:00 PM (steadier than Statutory Audit)',
                busy: 'Quarter-end audit committee & SOX testing cycles',
                travel: 'Moderate–High (client sites, plants & branches)'
            },
            likes: [
                'Digging into how real operations run (P2P, O2C, payroll, supply chain) and plugging leaks',
                'Talking directly to plant heads, process owners and CXOs instead of only ledgers',
                'Steadier year-round hours than Statutory Audit (no brutal Apr–Jun crunch)',
                'Strong forensic & data analytics angle — catching duplicate payments, fraud and control gaps'
            ],
            dislikes: [
                'Lots of walkthroughs, flowcharts, RCMs and report drafting — repetitive if you hate checklists',
                'Frequent travel to outstation plants, warehouses or branches in firm and corporate IA',
                'Harder to pivot into pure finance (FP&A / IB) later — IA mainly leads to more Risk / IA',
                'Process owners can get defensive when your audit report flags gaps in their team’s work'
            ],
            realityChecks: [
                { id: 'ia-1', kind: 'core', text: 'Sitting with operations teams to map how procurement, billing or inventory really works' },
                { id: 'ia-2', kind: 'core', text: 'Testing sample transactions and writing crisp Issue → Root Cause → Fix observations' },
                { id: 'ia-3', kind: 'core', text: 'Running full-ledger Excel/analytics tests to catch duplicate payouts or fraud red flags' },
                { id: 'ia-4', kind: 'tradeoff', text: 'Documenting Risk & Control Matrices (RCMs), walkthrough narratives and SOX evidence' },
                { id: 'ia-5', kind: 'tradeoff', text: 'Travelling outstation to plants, depots or client offices for 1–2 weeks at a stretch' },
                { id: 'ia-6', kind: 'tradeoff', text: 'Building a specialist Risk & Controls career rather than a core financial-modeling track' }
            ],
            altDomains: [
                { id: 'fpa', why: 'Work closely with business teams on margins & growth instead of compliance reviews.' },
                { id: 'tech', why: 'Fix broken finance processes with SAP, Power BI and automation instead of audit checklists.' }
            ],
            upskillingAreas: [
                {
                    title: 'Business Process Cycles & Risk-Control Matrix (RCM)',
                    priority: 'Start First',
                    hours: '8–10 hrs',
                    why: 'Every IA interview asks you to walk through P2P (Procure-to-Pay), O2C (Order-to-Cash) and R2R and identify 5 risks + controls.',
                    project: 'Build a 1-page P2P Risk & Control Matrix (Vendor Onboarding → PO → GRN → 3-Way Match → Payment) in Excel.'
                },
                {
                    title: 'Forensic Red-Flag Data Analytics in Excel',
                    priority: 'Start First',
                    hours: '6–8 hrs',
                    why: 'Modern internal auditors test 100% of vendor/expense dumps for split POs, weekend postings, round-figure entries and ghost vendors.',
                    project: 'Use dummy payment data in Excel to flag duplicate invoices, same bank-account vendors and threshold-splitting POs.'
                },
                {
                    title: 'IT General Controls (ITGC) & Digital Assurance',
                    priority: 'Core Skill',
                    hours: '6–8 hrs',
                    why: 'Access reviews, Segregation of Duties (SoD) and change-management testing are the fastest-growing risk seats in Big 4 & GCCs.',
                    project: 'Draft a 1-page SoD conflict checklist (e.g., why the person creating a vendor master must not approve vendor payments).'
                },
                {
                    title: 'Executive Observation Writing (3C / Root Cause)',
                    priority: 'Standout Edge',
                    hours: '4–5 hrs',
                    why: 'Partners and Audit Committees judge IA talent on how cleanly you write Criteria, Condition, Cause, Consequence and Corrective Action.',
                    project: 'Write 3 crisp sample audit observations on a single slide deck — clear title, quantified risk and practical owner action.'
                }
            ],
            courses: [
                {
                    title: 'Goldman Sachs Internal Audit Job Simulation',
                    provider: 'Forage · Goldman Sachs',
                    format: 'Free Simulation',
                    duration: '2–3 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/goldman-sachs/internal-audit-j8c6',
                    whatYouLearn: 'Assess control environments, identify operational risks and communicate audit findings clearly.'
                },
                {
                    title: 'EY Forensic & Integrity Services Simulation',
                    provider: 'Forage · EY',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/ey/forensics-g8l7',
                    whatYouLearn: 'Spot fraud indicators, analyze evidence trails and structure forensic investigation notes.'
                },
                {
                    title: 'EY Technology Risk (IT Audit) Simulation',
                    provider: 'Forage · EY',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/ey/technology-risk-ydqh',
                    whatYouLearn: 'Evaluate IT controls, access risks and system governance across enterprise processes.'
                },
                {
                    title: 'PwC US Digital Assurance & Transparency',
                    provider: 'Forage · PwC',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/pwc-us/digital-assurance-transparency-9rtv',
                    whatYouLearn: 'Combine risk controls, data integrity checks and technology assurance workflows.'
                },
                {
                    title: 'Deloitte Australia Data Analytics Simulation',
                    provider: 'Forage · Deloitte',
                    format: 'Free Simulation',
                    duration: '2–3 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/deloitte-au/data-analytics-s5zy',
                    whatYouLearn: 'Inspect anomalies in raw operational datasets and present root-cause insights.'
                },
                {
                    title: 'Power Query for Ledger & Anomaly Cleaning',
                    provider: 'Microsoft Learn',
                    format: 'Free Course',
                    duration: '3–4 hrs',
                    certificate: false,
                    url: 'https://learn.microsoft.com/en-us/power-query/power-query-what-is-power-query',
                    whatYouLearn: 'Clean and merge large vendor/expense tables automatically without slow manual formulas.'
                }
            ],
            sprint: [
                'Week 1: Complete Goldman Sachs Internal Audit on Forage and map out a P2P Risk & Control Matrix in Excel.',
                'Week 2: Finish EY Forensics simulation and practice spotting split-PO and duplicate-invoice red flags.',
                'Week 3: Explore IT controls via EY Technology Risk simulation and learn basic SoD conflicts.',
                'Week 4: Write 3 sample management audit observations and practice IA case questions on MSC CA Resource.'
            ]
        },
        {
            id: 'dt',
            name: 'Direct Tax & International Tax',
            shortName: 'Direct Tax',
            cluster: 'tax',
            tagline: 'Interpret tax statutes, structure transactions cleanly and defend client positions in assessments.',
            mondayWork: [
                'Compute corporate taxable income, verify TDS provisions, reconcile Form 26AS / AIS and draft tax memos.',
                'Research case laws, prepare replies to scrutiny notices, and analyze cross-border DTAA or Transfer Pricing adjustments.'
            ],
            whoHires: 'Big 4 Tax (CIT / International Tax / Transfer Pricing / M&A Tax), Tax Boutiques (Dhruva, Lakshmikumaran), CA Firms & Corporate Tax Teams',
            entryTitles: ['Direct Tax Article', 'Tax Consultant', 'Transfer Pricing Analyst', 'M&A Tax Associate'],
            backupId: 'gst',
            backupWhy: 'Direct Tax and GST share statutory interpretation, notice drafting and litigation craft — corporate tax desks value dual-tax thinkers.',
            stageNext: {
                inter: 'Track the latest Budget amendments and build a habit of reading real Income-tax sections directly on incometaxindia.gov.in.',
                articleship: 'Get fluent in BOTH Income-tax Act, 2025 (Tax Year 2026–27) and the 1961 Act for older assessment years — it gives you a massive edge.',
                finalist: 'Put your 3 strongest tax deliverables directly in your email body; practice defending one clear legal opinion on grey-area tax cases.',
                semi: 'Learn corporate tax computation, TDS verification and US/global tax basics — Big 4 Global Tax centres hire strongly year-round.'
            },
            cvTip: 'In tax interviews, always cite official sources (incometaxindia.gov.in, ITAT Online, Indian Kanoon) — never say "WhatsApp groups or Google".',
            workRhythm: {
                hours: '9:30 AM – 7:00 PM (US tax GCCs run evening shifts)',
                busy: 'Jul–Oct (tax audits & ITRs) + quarter-end TDS',
                travel: 'Low (desk-based work & local hearings)'
            },
            likes: [
                'Sharp legal puzzles — interpreting sections, DTAA treaties and winning case-law arguments',
                'High specialist respect and strong long-term independent practice or partner upside',
                'Minimal outstation travel compared to audit or consulting',
                'Transfer Pricing & M&A Tax blend law with global economics and deal structuring'
            ],
            dislikes: [
                'Long hours reading statutes, drafting technical memos and writing detailed submissions',
                'Compliance crunch every Jul–Oct (tax audits, ITRs) and quarter-end TDS deadlines',
                'Fewer in-house corporate seats — switching from pure tax into FP&A/IB takes extra proof',
                'Annual Budget and Finance Act amendments mean constant re-reading of evolving law'
            ],
            realityChecks: [
                { id: 'dt-1', kind: 'core', text: 'Reading Income-tax sections, DTAA clauses and ITAT rulings to defend a client’s position' },
                { id: 'dt-2', kind: 'core', text: 'Structuring cross-border transactions, ESOPs or corporate M&A tax implications cleanly' },
                { id: 'dt-3', kind: 'core', text: 'Doing desk-based research & drafting with almost zero outstation client travel' },
                { id: 'dt-4', kind: 'tradeoff', text: 'Writing long technical memos, TP documentation and replies to scrutiny notices' },
                { id: 'dt-5', kind: 'tradeoff', text: 'Handling recurring return and tax-audit deadline crunches every Jul–Oct' },
                { id: 'dt-6', kind: 'tradeoff', text: 'Going deep into a specialist tax track rather than broad corporate finance or markets' }
            ],
            altDomains: [
                { id: 'gst', why: 'Faster commercial & supply-chain tax puzzles with more in-house corporate seats.' },
                { id: 'fr', why: 'Technical Ind AS / IFRS standards interpretation without tax-return compliance seasons.' }
            ],
            upskillingAreas: [
                {
                    title: 'Dual-Law Mapping: Income-tax Act 2025 vs 1961',
                    priority: 'Start First',
                    hours: '10–12 hrs',
                    why: 'With Tax Year 2026–27 running under the Income-tax Act, 2025 while earlier years run under the 1961 Act, clean dual-law clarity sets you apart.',
                    project: 'Create a 2-page comparative tracker of the 15 most-tested corporate provisions (TDS, depreciation, capital gains, MAT, assessments) across both Acts.'
                },
                {
                    title: 'Corporate Tax Computation & 6-Point TDS Checks',
                    priority: 'Start First',
                    hours: '6–8 hrs',
                    why: 'Every DT desk expects hands-on comfort with P&L-to-Taxable-Income reconciliations, disallowances, deferred tax and TDS accuracy.',
                    project: 'Build a clean Excel corporate tax computation workbook starting from Net Profit with disallowance schedules and MAT check.'
                },
                {
                    title: 'Case-Law Research & Notice Reply Drafting',
                    priority: 'Core Skill',
                    hours: '6–8 hrs',
                    why: 'Strong tax professionals write crisp Facts → Issue → Statutory Provision → Judicial Precedents → Prayer submissions.',
                    project: 'Pick 2 landmark ITAT/High Court rulings on ITAT Online or Indian Kanoon and summarize each in a sharp 150-word client memo.'
                },
                {
                    title: 'International Tax, DTAA & Transfer Pricing Basics',
                    priority: 'Standout Edge',
                    hours: '6–8 hrs',
                    why: 'Cross-border Permanent Establishment (PE), withholding tax and Arm’s Length Price (ALP) methods open the highest-paying tax desks.',
                    project: 'Write a 1-page note comparing the 5 Transfer Pricing methods (CUP, RPM, CPM, TNMM, PSM) with one Indian business example each.'
                }
            ],
            courses: [
                {
                    title: 'PwC US Tax Job Simulation',
                    provider: 'Forage · PwC',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/pwc-us/tax-l9rj',
                    whatYouLearn: 'Map a chart of accounts, identify book-to-tax adjustments and compute corporate taxable income.'
                },
                {
                    title: 'KPMG Career Catalyst: Tax Simulation',
                    provider: 'Forage · KPMG',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/kpmg-us/tax-b0hl',
                    whatYouLearn: 'Research tax rules, prepare technical client writing and build supporting Excel tax schedules.'
                },
                {
                    title: 'PwC Switzerland Corporate Tax Simulation',
                    provider: 'Forage · PwC',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/pwc-ch/corporate-tax-hmom',
                    whatYouLearn: 'Analyze cross-border corporate tax implications and summarize advisory findings cleanly.'
                },
                {
                    title: 'Income Tax Department — Official Acts, Rules & Tutorials',
                    provider: 'Govt of India',
                    format: 'Official Portal',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://www.incometaxindia.gov.in/',
                    whatYouLearn: 'Read live sections, CBDT circulars, notifications and official return-filing tutorials directly from source.'
                },
                {
                    title: 'ITAT Online & Indian Kanoon — Judicial Research Lab',
                    provider: 'ITAT Online',
                    format: 'Official Portal',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://itatonline.org/',
                    whatYouLearn: 'Study real tribunal decisions and learn how tax counsels frame legal arguments.'
                },
                {
                    title: 'ICAI BoS Knowledge Portal (Direct & Intl Tax)',
                    provider: 'ICAI',
                    format: 'Free Lectures',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://boslive.icai.org/',
                    whatYouLearn: 'Free ICAI revision lectures, statutory updates and International Taxation study modules.'
                }
            ],
            sprint: [
                'Week 1: Build your 15-section Income-tax Act 2025 vs 1961 quick reference table from incometaxindia.gov.in.',
                'Week 2: Complete the PwC US Tax simulation on Forage and build a clean corporate tax computation sheet in Excel.',
                'Week 3: Read 3 recent corporate tax rulings on ITAT Online / Indian Kanoon and write a 1-page sample legal memo.',
                'Week 4: Finish KPMG Tax simulation and review company-wise Direct Tax interview questions on MSC CA Resource.'
            ]
        },
        {
            id: 'gst',
            name: 'GST & Indirect Tax',
            shortName: 'GST & Indirect Tax',
            cluster: 'tax',
            tagline: 'Solve real-time supply-chain tax puzzles across GST, Input Tax Credit, Customs and litigation.',
            mondayWork: [
                'Reconcile purchase registers against GSTR-2B / IMS, check blocked credits (s. 17(5)) and verify place-of-supply & HSN rules.',
                'Draft replies to GST intimations / show-cause notices and advise manufacturing or e-commerce teams on Customs & state incentives.'
            ],
            whoHires: 'Big 4 Indirect Tax, Tax Law Firms (LKS, ELP, Khaitan), Mid-size CA Firms & Large Manufacturing / FMCG / E-Com Corporates',
            entryTitles: ['GST / IDT Article', 'Indirect Tax Consultant', 'GST Compliance & Advisory Analyst', 'Customs & Trade Associate'],
            backupId: 'dt',
            backupWhy: 'Pairing GST with Direct Tax makes you far more hireable for corporate Tax Manager roles and independent practice.',
            stageNext: {
                inter: 'Read ICAI IDTC sector handbooks and walk through live GST return tutorials on tutorial.gst.gov.in before firm interviews.',
                articleship: 'Go beyond routine GSTR-1/3B filing — volunteer for ITC reconciliations, notice replies, Customs or Power Query automation.',
                finalist: 'Master GSTR-2B reconciliation, Inverted Duty Structure, Customs valuation and recent GST Council amendments; keep an eye on UAE/Saudi VAT transferability.',
                semi: 'Combine GST compliance accuracy with Excel Power Query reconciliation — companies urgently need people who can reconcile 50,000+ invoice lines fast.'
            },
            cvTip: 'Write clean corporate terms: "ITC reconciliation (GSTR-2B vs books)" and "GST litigation support" instead of generic "filed GST returns".',
            workRhythm: {
                hours: '9:30 AM – 7:00 PM',
                busy: 'Monthly return window (10th–20th) & annual GSTR-9/9C',
                travel: 'Low (mostly office & local departmental hearings)'
            },
            likes: [
                'Fast-moving commercial law tied directly to live supply chains, FMCG, e-commerce & manufacturing',
                'Practical blend of Excel reconciliations (2B vs books), advisory and litigation drafting',
                'Growing in-house Indirect Tax seats at large Indian corporates and MNCs',
                'Low outstation travel and direct cash-flow impact (unlocking blocked ITC or refunds)'
            ],
            dislikes: [
                'Relentless monthly rhythm — GSTR-1/3B/2B deadlines repeat every single month',
                'Frequent GST Council circulars, notifications and portal glitches to keep tracking',
                'Pure GST background makes pivoting into FP&A, Valuation or IB harder later',
                'Chasing vendors and internal branches for missing invoices or ITC mismatches gets tiring'
            ],
            realityChecks: [
                { id: 'gst-1', kind: 'core', text: 'Solving live supply-chain tax questions on ITC eligibility, place of supply and Customs' },
                { id: 'gst-2', kind: 'core', text: 'Drafting replies to GST show-cause notices (DRC-01) and tracking High Court orders' },
                { id: 'gst-3', kind: 'core', text: 'Reconciling large purchase registers against GSTR-2B / IMS in Excel to recover credit' },
                { id: 'gst-4', kind: 'tradeoff', text: 'Working around tight monthly GST filing deadlines (10th–20th) every 30 days' },
                { id: 'gst-5', kind: 'tradeoff', text: 'Chasing vendors and internal teams to fix invoice mismatches on the GST portal' },
                { id: 'gst-6', kind: 'tradeoff', text: 'Specialising deeply in indirect tax rather than financial modeling or corporate finance' }
            ],
            altDomains: [
                { id: 'dt', why: 'Deep tax advisory & treaty research on annual/quarterly cycles instead of monthly filings.' },
                { id: 'fpa', why: 'Partner with supply chain & e-commerce teams on margins and pricing instead of tax filings.' }
            ],
            upskillingAreas: [
                {
                    title: 'Automated GSTR-2B vs Books ITC Reconciliation',
                    priority: 'Start First',
                    hours: '6–8 hrs',
                    why: 'Manual VLOOKUP breaks on 50,000+ invoices; Power Query reconciliation is a massive real-world differentiator in IDT teams.',
                    project: 'Use Microsoft Power Query on dummy purchase & GSTR-2B CSVs to auto-bucket Matched, Mismatched, Missing-in-2B and Ineligible ITC.'
                },
                {
                    title: 'Supply, Place of Supply, Valuation & Blocked Credit',
                    priority: 'Start First',
                    hours: '8–10 hrs',
                    why: '90% of GST advisory and interview cases revolve around s. 7 Supply, s. 16–17 ITC eligibility, RCM and Place of Supply.',
                    project: 'Create a 1-page industry GST flow map (e.g., E-commerce or Manufacturing) showing input credits, RCM triggers and common errors.'
                },
                {
                    title: 'GST Notice Replies, Appeals & Customs / FTP',
                    priority: 'Core Skill',
                    hours: '6–8 hrs',
                    why: 'Litigation and Customs / Foreign Trade Policy (RoDTEP, Advance Authorisation, EPCG) carry higher pay and advisory depth than pure filing.',
                    project: 'Draft a sample point-wise reply to a GSTR-3B vs GSTR-2B discrepancy intimation citing law, reconciliations and case principles.'
                },
                {
                    title: 'State Industrial Policies & PLI Incentives',
                    priority: 'Standout Edge',
                    hours: '4–5 hrs',
                    why: 'Big 4 IDT advisory teams advise large greenfield projects on Central PLI and State SGST reimbursement incentives.',
                    project: 'Read 2 state industrial policies on investindia.gov.in (e.g., Maharashtra & Gujarat) and summarize key SGST/capital subsidies.'
                }
            ],
            courses: [
                {
                    title: 'ICAI Indirect Taxes Committee — Free Handbooks & Background Material',
                    provider: 'ICAI IDTC',
                    format: 'Official Portal',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://idtc.icai.org/',
                    whatYouLearn: 'Authoritative ICAI background material on GST, sector guides, FAQs and free webinar archives.'
                },
                {
                    title: 'GST Portal Official Step-by-Step User Guides',
                    provider: 'GSTN',
                    format: 'Official Portal',
                    duration: '3–5 hrs',
                    certificate: false,
                    url: 'https://tutorial.gst.gov.in/',
                    whatYouLearn: 'Hands-on walkthroughs of GST registration, returns, ITC ledgers, refunds and IMS workflows.'
                },
                {
                    title: 'CBIC Official GST & Customs Circulars / Manuals',
                    provider: 'CBIC · Govt of India',
                    format: 'Official Portal',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://cbic-gst.gov.in/index.html',
                    whatYouLearn: 'Read live CGST/IGST notifications, Customs tariff rules and CBIC clarification circulars.'
                },
                {
                    title: 'Ryan Transaction Tax Consulting Simulation',
                    provider: 'Forage · Ryan',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/ryan/transaction-tax-consulting-b245',
                    whatYouLearn: 'Practice indirect/transaction tax review, refund identification and client advisory communication.'
                },
                {
                    title: 'Microsoft Power Query for Automated Reconciliations',
                    provider: 'Microsoft Learn',
                    format: 'Free Course',
                    duration: '3–4 hrs',
                    certificate: false,
                    url: 'https://learn.microsoft.com/en-us/power-query/power-query-what-is-power-query',
                    whatYouLearn: 'Automate high-volume invoice matching and GSTR-2B vs purchase-register reconciliations.'
                },
                {
                    title: 'Invest India — Central PLI & State Incentives Portal',
                    provider: 'Invest India',
                    format: 'Official Portal',
                    duration: '2–3 hrs',
                    certificate: false,
                    url: 'https://www.investindia.gov.in/',
                    whatYouLearn: 'Explore live state SGST incentives and sector PLI schemes tested in Big 4 IDT advisory interviews.'
                }
            ],
            sprint: [
                'Week 1: Download the latest ICAI IDTC GST Background Material and revise Supply, Place of Supply and s. 16/17 ITC.',
                'Week 2: Learn Power Query via Microsoft Learn and build a working dummy GSTR-2B vs Purchase Register reconciliation.',
                'Week 3: Complete the Ryan Transaction Tax simulation on Forage and read 2 recent CBIC circulars.',
                'Week 4: Study 2 State policies on Invest India and practice GST/Customs interview questions on MSC CA Resource.'
            ]
        },
        {
            id: 'fpa',
            name: 'FP&A & Business Finance',
            shortName: 'FP&A & Business Finance',
            cluster: 'corpfin',
            tagline: 'Act as the CEO/CFO’s co-pilot — turn live numbers into budgets, margin fixes and growth decisions.',
            mondayWork: [
                'Build monthly MIS decks, explain why revenue or gross margin moved (Price–Volume–Mix bridge) and track burn/cash.',
                'Partner with sales, supply chain or product teams to price new launches, evaluate capex ROI and run rolling forecasts.'
            ],
            whoHires: 'FMCG (HUL, ITC, P&G), Consumer Tech (Flipkart, Amazon, Zomato, Swiggy), MNCs, Startups & Global GCCs',
            entryTitles: ['Industrial Trainee — Business Finance', 'FP&A Analyst', 'Commercial Finance Associate', 'Finance Management Trainee'],
            backupId: 'fr',
            backupWhy: 'FP&A and Financial Reporting sit side by side in every CFO org — strong accounting fundamentals make corporate switches seamless.',
            stageNext: {
                inter: 'During articleship, pay attention to WHY client margins moved (not just vouching) and start building Excel + Power BI muscle early.',
                articleship: 'This is the #1 Industrial Training domain! Build one interactive Power BI dashboard + a clean PVM variance sheet on dummy data.',
                finalist: 'Prepare 2–3 business-case variance stories, master Power BI + Excel 365 + basic SQL, and research your target company’s unit economics.',
                semi: 'Startups and fintechs hire heavily on practical Excel, Power BI and SQL execution — ship a clean synthetic P&L dashboard portfolio.'
            },
            cvTip: 'Keep Power BI and Excel dashboards strictly on synthetic/public data (never real client data) and hyperlink a clean portfolio visual on your CV.',
            workRhythm: {
                hours: '9:30 AM – 7:00 PM (US GCCs run afternoon–late evening)',
                busy: 'Month-end MIS (days 1–7) & Annual Plan (Jan–Mar)',
                travel: 'Low'
            },
            likes: [
                'Closest finance seat to real business decisions — pricing, margins, launches and CEO/CFO decks',
                'Forward-looking strategy & forecasting instead of only auditing historical numbers',
                'Broadest corporate exits — CFO track, Strategy, Revenue Ops and Startup Finance',
                'Balanced corporate lifestyle outside month-end MIS week and annual budgeting season'
            ],
            dislikes: [
                'Half the job is chasing sales, ops and accounting teams for clean numbers before MIS lock',
                'Less technical Ind AS or tax-law depth — you barely use CA Final DT/Audit theory daily',
                'Some GCC FP&A roles are narrow variance reporting or run on US afternoon/evening shifts',
                'Sudden ad-hoc CFO data pulls at 6 PM ahead of next morning’s leadership review'
            ],
            realityChecks: [
                { id: 'fpa-1', kind: 'core', text: 'Investigating why gross margin dipped this month using Price–Volume–Mix bridges in Excel' },
                { id: 'fpa-2', kind: 'core', text: 'Partnering with sales, marketing or category heads on discounts, pricing and capex ROI' },
                { id: 'fpa-3', kind: 'core', text: 'Turning raw Excel sheets into crisp 5-slide CFO / board presentation decks' },
                { id: 'fpa-4', kind: 'tradeoff', text: 'Following up repeatedly with business & accounting teams who send late or messy inputs' },
                { id: 'fpa-5', kind: 'tradeoff', text: 'Handling urgent ad-hoc leadership requests during month-end MIS and Jan–Mar budgeting' },
                { id: 'fpa-6', kind: 'tradeoff', text: 'Letting go of deep Ind AS / tax-law technicality in favour of commercial business judgment' }
            ],
            altDomains: [
                { id: 'fr', why: 'Corporate balance with deeper Ind AS / technical accounting ownership.' },
                { id: 'val', why: 'Deeper financial modeling & company valuation without monthly MIS chasing.' }
            ],
            upskillingAreas: [
                {
                    title: 'Monthly MIS, Budgeting & Variance Waterfalls (PVM)',
                    priority: 'Start First',
                    hours: '8–10 hrs',
                    why: 'Every FP&A interview tests Budget vs Actual analysis, Price–Volume–Mix bridges, working capital days and contribution margin.',
                    project: 'Build a 12-month dummy FMCG/D2C P&L tracker in Excel showing Budget vs Actuals, MoM/YoY % and a Price–Volume–Mix waterfall chart.'
                },
                {
                    title: 'Power BI Desktop & Executive Storytelling',
                    priority: 'Start First',
                    hours: '12–15 hrs',
                    why: 'Power BI Desktop is 100% free and the #1 differentiator for Indian corporate FP&A & Industrial Training shortlists.',
                    project: 'Publish an interactive 2-page Power BI Profitability & Margin Dashboard using clean public/synthetic retail data.'
                },
                {
                    title: 'Excel 365 — Power Query, Dynamic Arrays & Sensitivity',
                    priority: 'Core Skill',
                    hours: '6–8 hrs',
                    why: 'Real business-finance Excel tests run on messy multi-tab sales dumps under strict 45–60 minute timers.',
                    project: 'Build a clean Query Sheet + Pivot + Slicer summary analyzing sales by region, SKU margin and top-10 customer concentration.'
                },
                {
                    title: 'SQL for High-Volume Business Data',
                    priority: 'Standout Edge',
                    hours: '6–8 hrs',
                    why: 'Excel hits limits on e-commerce/fintech transaction logs (50L+ rows); basic SQL JOINs and GROUP BY unlock consumer-tech roles.',
                    project: 'Complete SQLBolt and write 5 finance SQL queries (monthly GMV, cohort retention, discount %, city-wise gross margin).'
                }
            ],
            courses: [
                {
                    title: 'Microsoft Power BI Data Analyst Free Path (PL-300)',
                    provider: 'Microsoft Learn',
                    format: 'Free Course',
                    duration: '10–14 hrs',
                    certificate: false,
                    url: 'https://learn.microsoft.com/en-us/training/paths/data-analytics-microsoft/',
                    whatYouLearn: 'Official free Microsoft modules covering Power BI data prep, modelling, DAX basics and dashboards.'
                },
                {
                    title: 'Tata Data Visualisation for Business Insights',
                    provider: 'Forage · Tata',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/tata/data-visualisation-p5xo',
                    whatYouLearn: 'Frame CXO business questions, design decision-ready visuals and present clear commercial takeaways.'
                },
                {
                    title: '3-Statement Financial Modeling (Free Course)',
                    provider: 'CFI',
                    format: 'Free Course',
                    duration: '4–5 hrs',
                    certificate: true,
                    url: 'https://corporatefinanceinstitute.com/course/3-statement-modeling/',
                    whatYouLearn: 'Link Income Statement, Balance Sheet and Cash Flow dynamically for rolling forecasts.'
                },
                {
                    title: 'Excel Data Visualization & Dashboards',
                    provider: 'CFI',
                    format: 'Free Course',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://corporatefinanceinstitute.com/course/dashboards-and-data-visualization/',
                    whatYouLearn: 'Turn raw spreadsheets into board-ready charts, bridges and interactive MIS views.'
                },
                {
                    title: 'Forage Excel Skills for Business Finance',
                    provider: 'Forage',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/forage/sponsored-content-excel-skills-for-busi-xue7',
                    whatYouLearn: 'Clean messy finance files, run formula checks and build practical business summaries.'
                },
                {
                    title: 'SQLBolt — Interactive SQL Tutorial',
                    provider: 'SQLBolt',
                    format: 'Free Course',
                    duration: '3–5 hrs',
                    certificate: false,
                    url: 'https://sqlbolt.com/',
                    whatYouLearn: 'Practice real SQL filtering, joins and aggregations right inside your browser.'
                }
            ],
            sprint: [
                'Week 1: Complete CFI 3-Statement Modeling + build a dummy Budget vs Actual & PVM variance sheet in Excel.',
                'Week 2: Follow Microsoft Learn’s Power BI path and install free Power BI Desktop on Windows.',
                'Week 3: Finish Tata Data Visualisation on Forage and build a clean 2-page synthetic P&L Power BI dashboard.',
                'Week 4: Finish SQLBolt lessons 1–12 and practice FP&A / Business Finance company questions on MSC CA Resource.'
            ]
        },
        {
            id: 'fr',
            name: 'Financial Reporting & Controllership',
            shortName: 'Controllership & R2R',
            cluster: 'corpfin',
            tagline: 'Own the books, Ind AS / IFRS accounting policy, month-end close and IPO-grade reporting.',
            mondayWork: [
                'Run month-end / quarter-end close (accruals, provisions, BRS, fixed-asset roll-forwards and inter-company eliminations).',
                'Draft technical Ind AS / IFRS memos (Leases, Revenue, Financial Instruments), prepare consolidated FS and handle statutory auditors.'
            ],
            whoHires: 'Listed Corporates, Global Bank & MNC GCCs (Goldman Sachs, JPMorgan, Shell), Big 4 Accounting Advisory (FAAS / CMAAS)',
            entryTitles: ['Controllers Analyst', 'R2R / Financial Reporting Executive', 'Accounting Advisory (FAAS) Associate', 'Assistant Manager — Accounts'],
            backupId: 'sa',
            backupWhy: 'Controllership and Statutory Audit are two sides of the same coin — strong Ind AS fluency lets you target both corporates and Big 4 FAAS.',
            stageNext: {
                inter: 'Build rock-solid Accounting Standards & Ind AS fundamentals; target strong statutory audit or corporate accounting exposure.',
                articleship: 'Look for Industrial Training in Controllership / R2R at global banks or MNCs; learn month-end close checklists and SAP FI concepts.',
                finalist: 'Target Corporate Controllership, Global Bank Controllers and Big 4 FAAS/CMAAS; drill Ind AS 115, 116, 109, 103 and Consolidation.',
                semi: 'MNC Global Capability Centres (GCCs) hire strongly for Record-to-Report (R2R) roles when you show clean Excel close & reconciliation skill.'
            },
            cvTip: 'Be honest about ERP exposure: if you used Tally in articleship, explain the accounting flow cleanly and study SAP FI concepts — never fake SAP T-codes.',
            workRhythm: {
                hours: '9:30 AM – 6:30 PM outside close week',
                busy: 'First 5 working days each month, quarter-ends & year-end audit',
                travel: 'Low (rare plant visits in manufacturing)'
            },
            likes: [
                'Predictable corporate hours and structured monthly/quarterly closing calendar',
                'High technical respect — owning Ind AS / IFRS policy, consolidations and IPO-grade books',
                'Clear path to Financial Controller, VP Finance and statutory CFO leadership',
                'Almost zero outstation travel compared to Big 4 audit or consulting'
            ],
            dislikes: [
                'Intense first 5 working days of every month (close crunch) plus quarter-end pressure',
                'Narrow R2R / shared-services seats get repetitive if you only own one recurring journal',
                'Less glamorous than IB/FP&A — focus is accuracy, controls and clean audit sign-offs',
                'Moving back from industry into a Big 4 firm later is hard (easy the other way round)'
            ],
            realityChecks: [
                { id: 'fr-1', kind: 'core', text: 'Owning clean month-end close, reconciliations, provisions and consolidated financials' },
                { id: 'fr-2', kind: 'core', text: 'Writing technical Ind AS / IFRS memos on complex revenue, lease or ESOP deals' },
                { id: 'fr-3', kind: 'core', text: 'Working a predictable corporate schedule with minimal client travel' },
                { id: 'fr-4', kind: 'tradeoff', text: 'Sprinting through tight deadlines during the first 5 working days of every month' },
                { id: 'fr-5', kind: 'tradeoff', text: 'Handling statutory auditor queries, tie-outs and recurring close checklists' },
                { id: 'fr-6', kind: 'tradeoff', text: 'Focusing on accounting precision & compliance rather than stock markets or pricing' }
            ],
            altDomains: [
                { id: 'fpa', why: 'Corporate balance with forward-looking business strategy instead of close checklists.' },
                { id: 'sa', why: 'Multi-client variety and Big 4 brand before settling into one company’s books.' }
            ],
            upskillingAreas: [
                {
                    title: 'Complex Ind AS / IFRS Technical Mastery',
                    priority: 'Start First',
                    hours: '10–14 hrs',
                    why: 'Controllers and FAAS interviews go straight to Ind AS 115 (Revenue), 116 (Leases), 109 (ECL/Hedge), 12 (Deferred Tax) and 103 (Consolidation).',
                    project: 'Download a listed company’s Annual Report from Screener/BSE and build a 1-page breakdown of its Lease Liability & Deferred Tax footnotes.'
                },
                {
                    title: 'Month-End Close & Reconciliation Engine (R2R)',
                    priority: 'Start First',
                    hours: '6–8 hrs',
                    why: 'Corporate controllers value disciplined close calendars: accruals, prepayments, bank recon, inter-company matching and balance-sheet flux analysis.',
                    project: 'Build a reusable Month-End Close Checklist & Balance Sheet Flux Analysis template in Excel (variance flags >10% with explanation column).'
                },
                {
                    title: 'SAP S/4HANA Finance Conceptual Flow',
                    priority: 'Core Skill',
                    hours: '6–8 hrs',
                    why: 'Nearly 90% of large Indian corporates and GCCs run SAP alongside Excel — knowing GL, AP, AR and Asset Accounting flow helps hugely.',
                    project: 'Complete SAP Learning’s free Discovering Finance journey and map how a purchase invoice posts from MM to FI General Ledger.'
                },
                {
                    title: 'Consolidated Financial Statements & Cash Flows',
                    priority: 'Standout Edge',
                    hours: '6–8 hrs',
                    why: 'Group reporting, minority interest (NCI), goodwill and Indirect Cash Flow tie-outs separate average accountants from controllers.',
                    project: 'Build a 2-entity consolidation + Indirect Cash Flow tie-out model on dummy numbers in Excel where BS balances automatically.'
                }
            ],
            courses: [
                {
                    title: 'Goldman Sachs Controllers Job Simulation',
                    provider: 'Forage · Goldman Sachs',
                    format: 'Free Simulation',
                    duration: '2–3 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/goldman-sachs/controllers-8npc',
                    whatYouLearn: 'Step inside a global bank Controllers desk — verify reporting accuracy, controls and financial statements.'
                },
                {
                    title: 'Deloitte IAS Plus — IFRS & Ind AS Knowledge Hub',
                    provider: 'Deloitte IAS Plus',
                    format: 'Official Portal',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://www.iasplus.com/en',
                    whatYouLearn: 'Deep practical guides, illustrative IFRS disclosures and technical comparisons for FAAS/Controllers.'
                },
                {
                    title: 'Discovering Finance in SAP S/4HANA',
                    provider: 'SAP Learning',
                    format: 'Free Course',
                    duration: '4–6 hrs',
                    certificate: false,
                    url: 'https://learning.sap.com/learning-journeys/discovering-finance',
                    whatYouLearn: 'Official free SAP journey explaining General Ledger, AP/AR, Asset Accounting and corporate close flows.'
                },
                {
                    title: 'Financial Accounting (Wharton — Audit Free)',
                    provider: 'Coursera · Wharton',
                    format: 'Free Course',
                    duration: '10–12 hrs',
                    certificate: false,
                    url: 'https://www.coursera.org/learn/wharton-accounting',
                    whatYouLearn: 'Strengthen balance-sheet analysis, accrual logic and cash-flow interpretation (choose Audit option for free access).'
                },
                {
                    title: 'ICAI BoS Knowledge Portal (FR & Ind AS)',
                    provider: 'ICAI',
                    format: 'Free Lectures',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://boslive.icai.org/',
                    whatYouLearn: 'Official ICAI Ind AS educational materials, FAQs and Financial Reporting lectures.'
                },
                {
                    title: 'Excel Fundamentals — Formulas for Finance',
                    provider: 'CFI',
                    format: 'Free Course',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://corporatefinanceinstitute.com/course/excel-fundamentals-formulas-for-finance/',
                    whatYouLearn: 'Speed up monthly close reconciliations, roll-forwards and flux checks in Excel.'
                }
            ],
            sprint: [
                'Week 1: Complete Goldman Sachs Controllers on Forage and build a clean Month-End Close checklist in Excel.',
                'Week 2: Revise Ind AS 115, 116, 109 and 12 practical disclosures using Deloitte IAS Plus + one real Annual Report.',
                'Week 3: Complete SAP Learning’s free Discovering Finance journey to understand corporate ERP posting flows.',
                'Week 4: Build a dummy 2-entity consolidation & cash-flow tie-out workbook and check MSC CA Resource for Controller interviews.'
            ]
        },
        {
            id: 'ib',
            name: 'Investment Banking & Equity Research',
            shortName: 'IB & Equity Research',
            cluster: 'deals',
            tagline: 'Value companies, analyze stocks and build financial models & pitchbooks for live market deals.',
            mondayWork: [
                'Build 3-statement financial models, DCF valuations, trading comparables and sector pitchbooks from annual reports and concalls.',
                'Track listed companies, update quarterly earnings notes and defend your valuation assumptions under sharp questioning.'
            ],
            whoHires: 'Boutique & Bulge-Bracket IBs, Domestic Brokerages & Research Houses, Mutual Funds / AMCs, KPOs & Global Bank Research GCCs',
            entryTitles: ['IB Industrial Trainee', 'Investment Banking Analyst', 'Equity Research Associate', 'Capital Markets Analyst'],
            backupId: 'val',
            backupWhy: 'Front-office IB seats are scarce — pairing IB/ER with Valuation & FDD keeps you inside the exact same modelling & deals ecosystem.',
            stageNext: {
                inter: 'Start reading listed annual reports and Zerodha Varsity Fundamental Analysis today; track 3 Indian companies closely.',
                articleship: 'Build 1 original 3-statement + DCF model and a 5-page Equity Research note on an Indian listed company — proof of work wins IT shortlists!',
                finalist: 'Target boutique IBs, institutional ER desks, AMCs and Global Bank IB GCCs alongside Valuation/FDD backups; never pay ₹1L+ for hype bootcamps before testing free material.',
                semi: 'A live public Equity Research note + clean Excel valuation model on LinkedIn Featured can beat degrees at boutique research firms.'
            },
            cvTip: 'Never copy a classmate’s template model — build your own valuation of one NSE-listed company from its real Annual Report so you can defend every single assumption.',
            workRhythm: {
                hours: 'Long (10 AM – 10 PM+ in IB; early pre-market starts in ER)',
                busy: 'Live deal sprints (IB) / quarterly results season (ER)',
                travel: 'Low–Moderate (management & investor meetings)'
            },
            likes: [
                'Direct exposure to live M&A deals, IPOs, stock markets, founders and institutional investors',
                'Steepest financial modeling, valuation and sector-analysis learning curve',
                'High pay upside, bonuses and elite exits into PE, VC, Corporate M&A or Buy-Side Funds',
                'Daily work connects directly to real business news, earnings calls and capital markets'
            ],
            dislikes: [
                'Brutal, unpredictable hours — late nights & weekend deck edits before live deal pitches',
                'Tiny number of Indian CA fresher seats — slow, irregular hiring requires a strong backup',
                'Heavy early-career slide formatting, comp-sheet updates and annual-report footnote scraping',
                'Constant pressure defending stock/valuation calls when markets move against your thesis'
            ],
            realityChecks: [
                { id: 'ib-1', kind: 'core', text: 'Reading annual reports & earnings concalls to build 3-statement and DCF models' },
                { id: 'ib-2', kind: 'core', text: 'Checking stock markets, IPOs and company results before morning messages' },
                { id: 'ib-3', kind: 'core', text: 'Writing a sharp investment view or deal pitch and defending assumptions under pressure' },
                { id: 'ib-4', kind: 'tradeoff', text: 'Staying online late nights or weekends when a live deal pitch or quarterly result drops' },
                { id: 'ib-5', kind: 'tradeoff', text: 'Spending hours polishing PowerPoint pitchbooks and updating peer-multiple tables' },
                { id: 'ib-6', kind: 'tradeoff', text: 'Competing for very few fresher seats while keeping a solid backup domain active' }
            ],
            altDomains: [
                { id: 'val', why: 'Similar DCF & M&A modeling depth with far more Big 4 / advisory seats for CA freshers.' },
                { id: 'fpa', why: 'Business & strategy analysis with saner hours and abundant corporate hiring.' }
            ],
            upskillingAreas: [
                {
                    title: '3-Statement Financial Modelling (Blank Sheet)',
                    priority: 'Start First',
                    hours: '12–15 hrs',
                    why: 'IB and ER interviews routinely give a live 60–90 minute Excel modelling test — linking P&L, BS and Cash Flow cleanly is non-negotiable.',
                    project: 'Download 5 years of financials for 1 Indian listed company from Screener.in and forecast 5 years forward in a balanced 3-statement model.'
                },
                {
                    title: 'DCF Valuation, WACC & Trading Comps',
                    priority: 'Start First',
                    hours: '12–15 hrs',
                    why: 'Every panel grills FCFF vs FCFE, Beta/WACC, Terminal Value sanity checks, EV/EBITDA vs P/E and sensitivity tables.',
                    project: 'Add a DCF tab, a 5-peer Trading Comps table (EV/EBITDA, P/E, ROE) and a 2D WACC vs Terminal Growth sensitivity table to your model.'
                },
                {
                    title: 'Fundamental Analysis & Earnings Call Reading',
                    priority: 'Core Skill',
                    hours: '8–10 hrs',
                    why: 'Good analysts look past ratios to moats, working-capital cycles, capex intensity and management governance.',
                    project: 'Write a crisp 2-page Equity Research Initiation Note (Thesis, Financial Summary, Valuation, 3 Key Risks) and host it on LinkedIn Featured.'
                },
                {
                    title: 'Deal Pitchbooks & Market Awareness',
                    priority: 'Standout Edge',
                    hours: '5–6 hrs',
                    why: 'IB teams expect you to discuss 2 recent Indian IPOs or M&A deals with real deal multiples and strategic rationale.',
                    project: 'Prepare a 3-slide deal tear-down of one recent Indian M&A or IPO (Strategic fit, Valuation multiple, Key risks).'
                }
            ],
            courses: [
                {
                    title: 'Prof. Aswath Damodaran — Complete Valuation Course (NYU)',
                    provider: 'NYU Stern · YouTube',
                    format: 'Free Lectures',
                    duration: '20+ hrs (modular)',
                    certificate: false,
                    url: 'https://www.youtube.com/@AswathDamodaranonValuation',
                    whatYouLearn: 'The world’s gold-standard free university valuation & corporate finance lectures, spreadsheets and live company valuations.'
                },
                {
                    title: 'Damodaran Valuation Spreadsheets & Data Library',
                    provider: 'NYU Stern',
                    format: 'Official Portal',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://pages.stern.nyu.edu/~adamodar/',
                    whatYouLearn: 'Free downloadable DCF templates, India equity risk premiums, sector betas and live datasets.'
                },
                {
                    title: 'Bank of America Investment Banking Simulation',
                    provider: 'Forage · Bank of America',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/bank-of-america/investment-banking-bwp7',
                    whatYouLearn: 'Screen M&A targets, run SWOT & DCF valuation and prepare client investment-banking pitch materials.'
                },
                {
                    title: 'Citi Investment Banking Simulation',
                    provider: 'Forage · Citi',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/citi/investment-banking-9wcw',
                    whatYouLearn: 'Analyze capital-markets transactions, comparable multiples and strategic deal recommendations.'
                },
                {
                    title: 'Zerodha Varsity — Fundamental Analysis (India)',
                    provider: 'Zerodha Varsity',
                    format: 'Free Course',
                    duration: '6–8 hrs',
                    certificate: false,
                    url: 'https://zerodha.com/varsity/module/fundamental-analysis/',
                    whatYouLearn: 'India-specific guide to reading Annual Reports, financial ratios, cash flows and intrinsic valuation.'
                },
                {
                    title: '3-Statement Modeling + Business Valuation (Free)',
                    provider: 'CFI',
                    format: 'Free Course',
                    duration: '6–8 hrs',
                    certificate: true,
                    url: 'https://corporatefinanceinstitute.com/course/3-statement-modeling/',
                    whatYouLearn: 'Step-by-step Excel 3-statement mechanics and sensitivity tables used on live IB desks.'
                }
            ],
            sprint: [
                'Week 1: Read Zerodha Varsity Fundamental Analysis and finish CFI’s free 3-Statement Modeling course.',
                'Week 2: Watch Prof. Damodaran’s DCF & Multiples sessions and pull 5-year numbers for 1 NSE company on Screener.in.',
                'Week 3: Build your own 3-statement + DCF + 5-peer Comps Excel model and complete Bank of America IB on Forage.',
                'Week 4: Write a 2-page Research Note on your chosen stock and review IB/ER company questions on MSC CA Resource.'
            ]
        },
        {
            id: 'val',
            name: 'Valuation & Financial Due Diligence',
            shortName: 'Valuation & FDD',
            cluster: 'deals',
            tagline: 'Look under the hood before an acquisition — verify true earnings, net debt and fair business value.',
            mondayWork: [
                'In FDD: strip out one-offs to compute Adjusted EBITDA (Quality of Earnings), calculate Net Debt & Working Capital pegs in huge Excel databooks.',
                'In Valuation: build DCF, guideline public-company multiples, Purchase Price Allocation (Ind AS 103) and regulatory valuation models.'
            ],
            whoHires: 'Big 4 Deals / Transaction Advisory (FDD / Valuations), Alvarez & Marsal, Grant Thornton, BDO, Kroll & Corporate M&A Teams',
            entryTitles: ['FDD / Deals Analyst', 'Transaction Advisory Associate', 'Valuation Analyst', 'M&A Finance Executive'],
            backupId: 'sa',
            backupWhy: 'Audit & Financial Reporting are the #1 feeder into FDD & Valuation — pairing Deals with Audit or IB keeps your pipeline strong.',
            stageNext: {
                inter: 'Look for Statutory Audit or Deal Advisory articleship at Big 4/Big 6 — strong trial-balance mastery is the base of FDD.',
                articleship: 'Build a Quality of Earnings (QoE) bridge and a DCF sensitivity workbook on a real listed company to stand out for Deal IT/Fresher roles.',
                finalist: 'Drill QoE adjustments, debt-like items, NWC peg mechanics, DCF/WACC and Ind AS 103 PPA — these dominate Big 4 Deals rounds.',
                semi: 'Combine clean Excel databook manipulation (Power Query + PivotTables) with valuation basics to target Deal Analytics & KPO Valuation desks.'
            },
            cvTip: 'In FDD interviews, prove you think like a buyer: ask "is this EBITDA sustainable cash, and what hidden liabilities behave like debt?"',
            workRhythm: {
                hours: 'Moderate between deals; long nights/weekends before signing',
                busy: 'Live deal closings (unpredictable) & quarter-end valuations',
                travel: 'Low (mostly virtual management meetings)'
            },
            likes: [
                'Analyzing a brand-new real business every 3–6 weeks right before an investor buys it',
                'True blend of CA accounting depth (QoE, Net Debt) + financial modeling and M&A deals',
                'Far more realistic fresher seats (Big 4 Deals, A&M, BDO, Kroll) than pure Investment Banking',
                'Strong launchpad into Corporate M&A, Private Equity, IB or CFO-office roles'
            ],
            dislikes: [
                'Unpredictable deal crunches — quiet one week, weekend databook panic the next',
                'Massive messy Excel databooks (100k+ ledger rows) when cleaning client trial balances in FDD',
                'Some valuation seats are routine regulatory/tax compliance reports rather than live deals',
                'FDD panels screen strongly for Statutory Audit depth or solid financial-modeling proof'
            ],
            realityChecks: [
                { id: 'val-1', kind: 'core', text: 'Stripping out one-offs from a target’s books to find true Quality of Earnings (Adjusted EBITDA)' },
                { id: 'val-2', kind: 'core', text: 'Building DCF, trading-multiples or Purchase Price Allocation models for live deals' },
                { id: 'val-3', kind: 'core', text: 'Studying a fresh company and sector every month instead of one company’s routine close' },
                { id: 'val-4', kind: 'tradeoff', text: 'Cleaning huge multi-sheet client trial balances and working-capital databooks in Excel' },
                { id: 'val-5', kind: 'tradeoff', text: 'Handling sudden late evenings or weekend sprints whenever an M&A deal approaches signing' },
                { id: 'val-6', kind: 'tradeoff', text: 'Verifying JD scope carefully so you get real deal work, not only routine compliance reports' }
            ],
            altDomains: [
                { id: 'fpa', why: 'Business-driver analysis and Excel modeling on a steadier corporate calendar.' },
                { id: 'sa', why: 'Fastest Big 4 stepping stone if you don’t yet have audit experience for FDD panels.' }
            ],
            upskillingAreas: [
                {
                    title: 'Quality of Earnings (QoE), Net Debt & NWC Peg',
                    priority: 'Start First',
                    hours: '8–10 hrs',
                    why: 'The core of every FDD engagement: adjusting reported EBITDA for non-recurring items, identifying debt-like items and setting the working-capital peg.',
                    project: 'Take 1 listed company’s 3-year P&L/BS from Screener.in and prepare a 1-page Adjusted EBITDA bridge, Net Debt table and 12-month NWC trend.'
                },
                {
                    title: 'DCF, WACC & Sensitivity Modelling',
                    priority: 'Start First',
                    hours: '10–12 hrs',
                    why: 'Valuation desks test FCFF/FCFE, WACC, terminal value, EV-to-Equity bridge and football-field summary charts.',
                    project: 'Build a clean DCF + Comps valuation model with a 2-way sensitivity table (WACC vs Growth) and a Football Field chart.'
                },
                {
                    title: 'Excel Databook Mastery & Power Query',
                    priority: 'Core Skill',
                    hours: '6–8 hrs',
                    why: 'FDD analysts convert messy monthly trial balances into structured databooks under tight deal timelines.',
                    project: 'Convert a raw 24-month dummy trial balance into a clean monthly P&L + working capital databook using SUMIFS and Power Query.'
                },
                {
                    title: 'Indian Valuation Standards & M&A Basics',
                    priority: 'Standout Edge',
                    hours: '5–6 hrs',
                    why: 'Know ICAI Valuation Standards, IBBI framework, FEMA/Income-tax valuation rules and Ind AS 103 Purchase Price Allocation.',
                    project: 'Prepare a 1-page summary of the 3 valuation approaches (Income, Market, Cost) and when each applies in Indian M&A.'
                }
            ],
            courses: [
                {
                    title: 'Introduction to Business Valuation (Free Course)',
                    provider: 'CFI',
                    format: 'Free Course',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://corporatefinanceinstitute.com/course/intro-business-valuation/',
                    whatYouLearn: 'Core valuation approaches, Enterprise Value vs Equity Value bridges and valuation multiples.'
                },
                {
                    title: 'Scenario & Sensitivity Analysis in Excel',
                    provider: 'CFI',
                    format: 'Free Course',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://corporatefinanceinstitute.com/course/sensitivity-analysis-financial-modeling/',
                    whatYouLearn: 'Stress-test deal assumptions using Data Tables, scenario switches and tornado charts.'
                },
                {
                    title: 'KPMG Advisory Job Simulation',
                    provider: 'Forage · KPMG',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/kpmg-us/advisory-f7ke',
                    whatYouLearn: 'Work through practical deal/advisory client diagnostics, risk synthesis and concise client outputs.'
                },
                {
                    title: 'Vista Equity Partners — Demystifying Private Equity',
                    provider: 'Forage · Vista Equity',
                    format: 'Free Simulation',
                    duration: '2–3 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/vista-equity-partners/demystifying-private-equity-xzrs',
                    whatYouLearn: 'See how buy-side PE investors evaluate target quality, diligence findings and value creation.'
                },
                {
                    title: 'Prof. Aswath Damodaran — Corporate Valuation (Free)',
                    provider: 'NYU Stern · YouTube',
                    format: 'Free Lectures',
                    duration: '15+ hrs (modular)',
                    certificate: false,
                    url: 'https://www.youtube.com/@AswathDamodaranonValuation',
                    whatYouLearn: 'Deep conceptual clarity on WACC, cash flows, private-company discounts and deal synergies.'
                },
                {
                    title: 'IBBI Official Valuation Resources & Standards',
                    provider: 'IBBI · Govt of India',
                    format: 'Official Portal',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://www.ibbi.gov.in/',
                    whatYouLearn: 'Explore official Indian registered valuer rules, circulars and regulatory valuation standards.'
                }
            ],
            sprint: [
                'Week 1: Finish CFI’s Introduction to Business Valuation + Scenario & Sensitivity Analysis free courses.',
                'Week 2: Study Quality of Earnings, Debt-like items and Working Capital pegs; build a 1-page QoE sheet on a real listed company.',
                'Week 3: Complete KPMG Advisory and Vista Equity PE simulations on Forage.',
                'Week 4: Build a DCF + Comps Football Field chart using Damodaran’s framework and revise Deals interviews on MSC CA Resource.'
            ]
        },
        {
            id: 'bank',
            name: 'Banking, Credit, Treasury & Fund Accounting',
            shortName: 'Banking, Credit & Funds',
            cluster: 'bfsi_tech',
            tagline: 'Decide who gets a ₹100 Cr loan, manage corporate cash/FX risk, or verify global investment fund NAVs.',
            mondayWork: [
                'In Credit: spread borrower financials, analyze DSCR/ICR/working-capital cycles and write credit appraisal memos for sanction committees.',
                'In Treasury & Fund Accounting: manage liquidity, FX hedges, debt covenants, or calculate daily/monthly NAV & P&L for global funds.'
            ],
            whoHires: 'ICICI, HDFC, Axis, Kotak, Standard Chartered, HSBC, Citi, Goldman Sachs, Morgan Stanley, JP Morgan, State Street, CRISIL / ICRA',
            entryTitles: ['Credit Analyst', 'Wholesale Banking RM', 'Corporate Treasury Analyst', 'Fund Accounting / Product Control Analyst'],
            backupId: 'fpa',
            backupWhy: 'Credit, Treasury and FP&A all centre on cash flows, working capital and business health — making corporate transitions natural.',
            stageNext: {
                inter: 'Focus on Bank Audit exposure during articleship (asset classification, DP calculation, IRAC norms) and learn credit ratios cleanly.',
                articleship: 'Banks & NBFCs offer huge Industrial Training intake in Credit, Treasury & Product Control — finish Standard Chartered Credit on Forage first.',
                finalist: 'Know the difference between Credit Underwriting (analytical) vs Relationship Management (sales-linked) before consenting; check shift timings for global fund hubs.',
                semi: 'Fund Accounting & Banking Operations at global GCCs (State Street, Northern Trust, BNY, JPM) offer strong structured entry with clear growth.'
            },
            cvTip: 'Read 3 real CRISIL/ICRA credit rating rationales before any banking interview — they show you the exact structure credit committees use.',
            workRhythm: {
                hours: '9:30 AM – 7:00 PM (UK/US shifts in Fund Accounting GCCs)',
                busy: 'Quarter-end sanctions, annual renewals & month-end NAV close',
                travel: 'Low–Moderate (borrower visits in Credit; none in Fund Ops)'
            },
            likes: [
                'Judging real companies’ financial health — deciding whether a ₹100 Cr loan is safe',
                'Steady fresher hiring at top Indian & global banks (ICICI, HDFC, HSBC, JPM, GS, CRISIL)',
                'Exposure to debt markets, FX hedging, corporate liquidity or global investment funds',
                'Structured banking progression with predictable hours in Credit and Treasury desks'
            ],
            dislikes: [
                'Many bank “RM” titles are actually sales-target roles — you must confirm Credit vs RM early',
                'Global Fund Accounting GCCs often run UK/US shifts and can feel operational if NAV-only',
                'Pivoting from Credit or Fund Ops into non-banking FP&A or IB later takes extra proof',
                'Credit underwriting involves chasing borrowers for documents, bank statements and covenants'
            ],
            realityChecks: [
                { id: 'bank-1', kind: 'core', text: 'Spreading borrower financials (DSCR, cash flows, working capital) to approve or reject a loan' },
                { id: 'bank-2', kind: 'core', text: 'Managing debt covenants, FX hedges, liquidity or global investment fund NAV calculations' },
                { id: 'bank-3', kind: 'core', text: 'Joining major Indian or global banking brands with structured fresher intakes' },
                { id: 'bank-4', kind: 'tradeoff', text: 'Checking bank JDs carefully to avoid sales-target Relationship Manager (RM) roles' },
                { id: 'bank-5', kind: 'tradeoff', text: 'Working UK/US shifts (in Fund Accounting GCCs) or high-volume month-end NAV closes' },
                { id: 'bank-6', kind: 'tradeoff', text: 'Building a BFSI-focused career path rather than general corporate/FMCG finance' }
            ],
            altDomains: [
                { id: 'fpa', why: 'Corporate cash-flow & P&L analysis without BFSI-specific exits or RM sales risk.' },
                { id: 'val', why: 'Deep business financial evaluation focused on equity/M&A deals instead of lending.' }
            ],
            upskillingAreas: [
                {
                    title: 'Credit Appraisal, CMA Data & Debt Ratios',
                    priority: 'Start First',
                    hours: '8–10 hrs',
                    why: 'Every bank & NBFC interview tests DSCR, ICR, TOL/TNW, Current Ratio, Drawing Power (DP), MPBF and Cash Flow Adequacy.',
                    project: 'Pick 1 listed manufacturing company on Screener.in and write a 2-page Credit Appraisal Memo (Business Risk, Financial Ratios, Recommendation).'
                },
                {
                    title: 'Credit Rating Criteria & RBI IRAC / NPA Norms',
                    priority: 'Start First',
                    hours: '6–8 hrs',
                    why: 'Understanding SMA-0/1/2, 90-day NPA norms, working-capital assessment and sector risk separates CA candidates from generalists.',
                    project: 'Read 2 CRISIL rating criteria guides and compare credit risk drivers for a Manufacturing firm vs an NBFC.'
                },
                {
                    title: 'Corporate Treasury, Cash Forecasting & FX Basics',
                    priority: 'Core Skill',
                    hours: '6–8 hrs',
                    why: 'Treasury desks manage 13-week cash forecasts, bank facilities, forex forward covers and surplus yield deployment.',
                    project: 'Build a 13-week rolling cash-flow & working-capital liquidity tracker in Excel with minimum-cash alert flags.'
                },
                {
                    title: 'Fund Accounting, NAV & Product Control Mechanics',
                    priority: 'Standout Edge',
                    hours: '6–8 hrs',
                    why: 'Global bank & asset-management GCCs in Mumbai, Bengaluru, Pune and Hyderabad hire CAs at scale for NAV, trade recon and P&L explain.',
                    project: 'Create a simple Excel Daily NAV calculator incorporating subscriptions, redemptions, management fee accrual and mark-to-market price moves.'
                }
            ],
            courses: [
                {
                    title: 'Standard Chartered Credit Analyst Simulation',
                    provider: 'Forage · Standard Chartered',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/standardchartered/banking-coverage-kr4i',
                    whatYouLearn: 'Lead an annual corporate credit review, evaluate quantitative ratios and write a sanction recommendation.'
                },
                {
                    title: 'Goldman Sachs Risk Job Simulation',
                    provider: 'Forage · Goldman Sachs',
                    format: 'Free Simulation',
                    duration: '2–3 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/goldman-sachs/risk-ljdz',
                    whatYouLearn: 'Analyze credit/market exposure, downside scenarios and risk controls inside a global investment bank.'
                },
                {
                    title: 'Goldman Sachs Financial Operations Simulation',
                    provider: 'Forage · Goldman Sachs',
                    format: 'Free Simulation',
                    duration: '2–3 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/goldman-sachs/operations-9vyc',
                    whatYouLearn: 'Understand trade settlement, reconciliations and operational controls powering global markets & funds.'
                },
                {
                    title: 'Fidelity International — Investment Management',
                    provider: 'Forage · Fidelity',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/fidelity-international/investment-management-bqoj',
                    whatYouLearn: 'See how asset-management funds evaluate holdings, risk and portfolio performance.'
                },
                {
                    title: 'CRISIL Official Credit Rating Criteria & Ratios',
                    provider: 'CRISIL Ratings',
                    format: 'Official Portal',
                    duration: '4–6 hrs',
                    certificate: false,
                    url: 'https://www.crisilratings.com/en/home/our-businesses/ratings/rating-criteria.html',
                    whatYouLearn: 'Free industry-standard credit frameworks, financial ratio definitions and sector risk benchmarks.'
                },
                {
                    title: 'RBI Master Directions & Financial Stability Reports',
                    provider: 'Reserve Bank of India',
                    format: 'Official Portal',
                    duration: 'Self-paced',
                    certificate: false,
                    url: 'https://www.rbi.org.in/',
                    whatYouLearn: 'Stay current on repo rates, NPA/IRAC norms, NBFC regulations and banking sector health.'
                }
            ],
            sprint: [
                'Week 1: Finish Standard Chartered Credit Analyst on Forage and master DSCR, ICR, TOL/TNW and Drawing Power math.',
                'Week 2: Read CRISIL’s Financial Ratios & Manufacturing Rating Criteria and draft a 2-page Credit Memo on 1 NSE company.',
                'Week 3: Explore global banking/funds via Goldman Sachs Risk & Operations simulations on Forage.',
                'Week 4: Check RBI’s latest monetary policy / IRAC highlights and practice banking interviews on MSC CA Resource.'
            ]
        },
        {
            id: 'tech',
            name: 'Finance Tech, Analytics & ERP Consulting',
            shortName: 'Finance Tech & ERP',
            cluster: 'bfsi_tech',
            tagline: 'Combine CA accounting logic with SAP, Power BI, SQL, Python and AI to modernize finance teams.',
            mondayWork: [
                'Design automated Power BI dashboards, SQL queries or Python scripts that shrink 3-day manual finance reports into 10 minutes.',
                'Configure ERP finance flows (SAP S/4HANA FI/CO, Oracle), run fit-gap workshops and automate month-end controls.'
            ],
            whoHires: 'Big 4 Finance Transformation / SAP Practices, Accenture, Infosys, TCS, Consumer Tech Analytics (Flipkart, Amazon, Amex) & Global GCCs',
            entryTitles: ['Finance Analytics Analyst', 'SAP FICO Functional Consultant', 'Finance Transformation Associate', 'BI / Automation Analyst'],
            backupId: 'fpa',
            backupWhy: 'Finance Tech and FP&A share Power BI, SQL and commercial problem-solving — CAs who can code and read a Balance Sheet are rare and prized.',
            stageNext: {
                inter: 'Master Excel Power Query first, then Power BI Desktop (free) and SQL — you do NOT need a computer science background.',
                articleship: 'Automate one repetitive task at your firm/company (e.g., reconciliation or MIS refresh) and document the hours saved per month.',
                finalist: 'Build a public GitHub/portfolio with 1 Power BI dashboard + 1 SQL/Python finance script (synthetic data only); explore SAP S/4HANA free journeys before paying for any ERP institute.',
                semi: 'Strong SQL + Power BI + CA Inter accounting logic is one of the highest-demand, attempt-agnostic skill stacks in India’s GCC and fintech market.'
            },
            cvTip: 'Never claim VBA, Python or SAP T-codes after watching one YouTube video — ship 1 real synthetic project you built yourself so you ace live technical screens.',
            workRhythm: {
                hours: '9:30 AM – 7:00 PM (occasional ERP go-live weekends)',
                busy: 'ERP go-live cut-overs & quarter-end dashboard rollouts',
                travel: 'Low–Moderate (client workshops during ERP rollouts)'
            },
            likes: [
                'Rare, future-proof edge — CAs who truly know SAP, Power BI, SQL or Python stand out fast',
                'Building automated dashboards and ERP flows that save finance teams hours every week',
                'Less routine voucher-checking; more systems problem-solving, design and user training',
                'Strong global demand across Big 4 Tech Consulting, GCCs and tech-first corporates'
            ],
            dislikes: [
                'Requires real patience for debugging broken formulas, messy data schemas and ERP errors',
                'ERP go-live weekends and post-launch user-support tickets can get intense',
                'You move further away from pure CA tax/audit law and direct company P&L ownership',
                'Some entry ERP support roles are repetitive ticket-fixing unless you verify implementation scope'
            ],
            realityChecks: [
                { id: 'tech-1', kind: 'core', text: 'Replacing 3-day manual Excel reports with automated Power BI dashboards, SQL or Python' },
                { id: 'tech-2', kind: 'core', text: 'Translating CA accounting rules into SAP S/4HANA / Oracle finance modules and workflows' },
                { id: 'tech-3', kind: 'core', text: 'Standing out with a rare CA + Tech skill stack that most traditional CAs overlook' },
                { id: 'tech-4', kind: 'tradeoff', text: 'Debugging messy raw datasets, query errors and ERP configuration issues patiently' },
                { id: 'tech-5', kind: 'tradeoff', text: 'Handling occasional ERP go-live weekends or user-support tickets during rollout' },
                { id: 'tech-6', kind: 'tradeoff', text: 'Stepping away from traditional CA tax/audit practice toward systems and analytics' }
            ],
            altDomains: [
                { id: 'fpa', why: 'Use Power BI & Excel analytics directly inside a business team to drive P&L decisions.' },
                { id: 'ia', why: 'Combine ERP/IT systems understanding with ITGC controls & Risk Advisory.' }
            ],
            upskillingAreas: [
                {
                    title: 'Power BI, Data Modelling & DAX',
                    priority: 'Start First',
                    hours: '14–18 hrs',
                    why: 'Microsoft Power BI Desktop is free and dominates Indian corporate finance analytics; knowing clean star schemas + DAX beats basic charts.',
                    project: 'Build a multi-table Finance & Cash-Flow Power BI dashboard with YoY growth, rolling 3-month average and dynamic region filters (dummy data).'
                },
                {
                    title: 'SQL for Financial Databases',
                    priority: 'Start First',
                    hours: '8–10 hrs',
                    why: 'Required across fintechs, e-commerce and analytics GCCs (Amex, Flipkart, Amazon) to pull ledgers, orders and payment tables directly.',
                    project: 'Finish SQLBolt + Kaggle Intro to SQL and write a 6-query finance pack (revenue recon, overdue ageing, top SKUs, refund rate).'
                },
                {
                    title: 'SAP S/4HANA Finance Functional Flows',
                    priority: 'Core Skill',
                    hours: '8–10 hrs',
                    why: 'ERP consulting firms train you on deep configuration after hiring — arriving with clean conceptual SAP FI/CO & P2P/O2C clarity gets you shortlisted.',
                    project: 'Complete SAP Learning’s free Discovering Finance journey and draw a 1-page P2P & O2C ERP integration diagram.'
                },
                {
                    title: 'Python (Pandas) & Responsible Enterprise AI',
                    priority: 'Standout Edge',
                    hours: '10–12 hrs',
                    why: 'Automating 100MB CSV reconciliations in Pandas (plus safe anonymized AI prompting — never pasting raw client data!) gives a huge career edge.',
                    project: 'Write a 30-line Python Pandas script that merges two dummy ledger CSVs and outputs an Excel exception report automatically.'
                }
            ],
            courses: [
                {
                    title: 'Discovering Finance in SAP S/4HANA (Official Free)',
                    provider: 'SAP Learning',
                    format: 'Free Course',
                    duration: '4–6 hrs',
                    certificate: false,
                    url: 'https://learning.sap.com/learning-journeys/discovering-finance',
                    whatYouLearn: 'Official SAP S/4HANA Finance architecture, General Ledger, AP/AR and integrated accounting flows.'
                },
                {
                    title: 'Model Data & Write DAX in Power BI (PL-300)',
                    provider: 'Microsoft Learn',
                    format: 'Free Course',
                    duration: '8–10 hrs',
                    certificate: false,
                    url: 'https://learn.microsoft.com/en-us/training/paths/model-data-power-bi/',
                    whatYouLearn: 'Build proper data models, relationships and finance DAX calculations for real dashboards.'
                },
                {
                    title: 'Deloitte Australia Data Analytics Simulation',
                    provider: 'Forage · Deloitte',
                    format: 'Free Simulation',
                    duration: '2–3 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/deloitte-au/data-analytics-s5zy',
                    whatYouLearn: 'Analyze large operational telemetry datasets, build executive visuals and classify anomalies.'
                },
                {
                    title: 'PwC US Technology Consulting Simulation',
                    provider: 'Forage · PwC',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/pwc-us/technology-consulting-fgpq',
                    whatYouLearn: 'Experience finance/tech transformation workshops, requirement mapping and system recommendations.'
                },
                {
                    title: 'SQLBolt + Kaggle Learn (Python & Pandas)',
                    provider: 'Kaggle Learn',
                    format: 'Free Course',
                    duration: '6–8 hrs',
                    certificate: true,
                    url: 'https://www.kaggle.com/learn/pandas',
                    whatYouLearn: 'Hands-on browser coding micro-courses in Python, Pandas and SQL with free completion certificates.'
                },
                {
                    title: 'BCG GenAI Job Simulation',
                    provider: 'Forage · BCG',
                    format: 'Free Simulation',
                    duration: '3–4 hrs',
                    certificate: true,
                    url: 'https://www.theforage.com/simulations/bcg/gen-ai-anlo',
                    whatYouLearn: 'Extract financial insights from 10-K filings using structured data pipelines and practical AI workflows.'
                }
            ],
            sprint: [
                'Week 1: Finish SQLBolt (all interactive lessons) and complete Microsoft Learn’s Power BI Data Modelling path.',
                'Week 2: Complete Deloitte Data Analytics + PwC Technology Consulting on Forage.',
                'Week 3: Finish SAP Learning’s free Discovering Finance journey OR Kaggle’s Pandas course (pick ERP vs Analytics lane).',
                'Week 4: Build 1 live synthetic Power BI or Pandas reconciliation project and prep finance-tech interviews on MSC CA Resource.'
            ]
        }
    ];

    /* 12 Fixed Questions across 4 parts — designed so ANY CA student (Inter to Fresher)
       can answer cleanly in ~2–3 minutes without needing prior office experience. */
    const QUESTIONS = [
        {
            id: 'q1',
            part: 1,
            partTitle: 'What kind of work pulls you in',
            core: true,
            prompt: 'Which CA subject or topic genuinely clicks with you when you study it?',
            options: [
                { key: 'A', text: 'Accounting Standards, Ind AS & reading Balance Sheets', signal: 'you naturally connect with Accounting Standards and financial statements', weights: { sa: 3, fr: 3, val: 1 } },
                { key: 'B', text: 'Direct Tax — Income-tax provisions, deductions & tax cases', signal: 'Direct Tax provisions and structuring genuinely click with you', weights: { dt: 3 } },
                { key: 'C', text: 'GST, Input Tax Credit flows & Customs puzzles', signal: 'GST credit flows and indirect tax logic appeal to you', weights: { gst: 3 } },
                { key: 'D', text: 'FM / AFM — valuations, DCF, cost of capital & stock markets', signal: 'valuations, DCF and market finance energize you', weights: { ib: 3, val: 3, bank: 2 } },
                { key: 'E', text: 'Costing, budgets, variances & business decision-making', signal: 'costing, margins and commercial decision-making pull you in', weights: { fpa: 3, ia: 1 } },
                { key: 'F', text: 'Audit, internal controls, spotting errors & IT systems', signal: 'controls, spotting gaps and system logic come naturally to you', weights: { sa: 2, ia: 3, tech: 3 } }
            ]
        },
        {
            id: 'q2',
            part: 1,
            partTitle: 'What kind of work pulls you in',
            core: true,
            prompt: 'Imagine you open a company’s file at 10 AM. Which task would you enjoy doing first?',
            options: [
                { key: 'A', text: 'Checking whether reported revenue, stock and disclosures are genuine', signal: 'you like verifying whether reported numbers are truly accurate', weights: { sa: 3, fr: 2 } },
                { key: 'B', text: 'Finding why profit margins dropped in one region and planning a fix', signal: 'you enjoy diagnosing margin swings and advising business teams', weights: { fpa: 3, tech: 1 } },
                { key: 'C', text: 'Reading a tricky tax notice or transaction to find the cleanest legal position', signal: 'you enjoy solving statutory puzzles and defending tax positions', weights: { dt: 3, gst: 3 } },
                { key: 'D', text: 'Working out if a target’s profits are genuine and worth ₹500 Cr before a deal', signal: 'checking true earnings quality and fair deal value excites you', weights: { val: 3, ib: 2 } },
                { key: 'E', text: 'Tracing vendor payments and workflows to catch leaks, waste or fraud', signal: 'you like digging into processes to spot leaks and fraud red flags', weights: { ia: 3, sa: 1 } },
                { key: 'F', text: 'Assessing a borrower’s cash flow for a loan, or automating a messy report', signal: 'credit risk or turning messy finance data into automated systems appeals to you', weights: { bank: 3, tech: 3 } }
            ]
        },
        {
            id: 'q3',
            part: 1,
            partTitle: 'What kind of work pulls you in',
            core: false,
            prompt: 'What kind of financial numbers interest you most?',
            options: [
                { key: 'A', text: 'Historical books — getting every ledger, schedule and note 100% right', signal: 'getting historical books and disclosures 100% accurate satisfies you', weights: { sa: 3, fr: 3 } },
                { key: 'B', text: 'Live operational numbers — monthly MIS, pricing, costs and KPIs', signal: 'live monthly business metrics and KPIs keep you engaged', weights: { fpa: 3, tech: 2 } },
                { key: 'C', text: 'Forward-looking market numbers — stock upside, IPO pricing and deal multiples', signal: 'stock market upside, IPOs and deal multiples pull you in', weights: { ib: 3, val: 2 } },
                { key: 'D', text: 'Law-linked numbers — tax computations, Input Tax Credit and statutory limits', signal: 'applying tax statutes and credit rules to numbers feels rewarding', weights: { dt: 3, gst: 3 } },
                { key: 'E', text: 'Risk & cash numbers — creditworthiness, debt coverage, liquidity and anomalies', signal: 'evaluating credit health, liquidity and control anomalies fits your mindset', weights: { bank: 3, ia: 2, tech: 1 } }
            ]
        },
        {
            id: 'q4',
            part: 2,
            partTitle: 'How your brain solves problems',
            core: false,
            prompt: 'Friends usually come to you when they need someone to...',
            options: [
                { key: 'A', text: 'Spot the one hidden mistake everyone else missed in a sheet', signal: 'you have a sharp eye for catching errors others miss', weights: { sa: 3, fr: 2, ia: 2, val: 1 } },
                { key: 'B', text: 'Read a confusing rule or law and explain clearly what is allowed', signal: 'you enjoy breaking down complex laws into plain answers', weights: { dt: 3, gst: 3 } },
                { key: 'C', text: 'Simplify a messy business problem into one clear chart or decision', signal: 'you like turning messy facts into clear commercial decisions', weights: { fpa: 3, ib: 2, bank: 1 } },
                { key: 'D', text: 'Analyze a company’s annual report, stock story or financial health', signal: 'you enjoy dissecting company annual reports and financial health', weights: { ib: 3, val: 2, bank: 3 } },
                { key: 'E', text: 'Fix broken Excel formulas, clean raw data or learn new software fast', signal: 'you naturally pick up formulas, tools and finance software quickly', weights: { tech: 3, fpa: 2, val: 1 } }
            ]
        },
        {
            id: 'q5',
            part: 2,
            partTitle: 'How your brain solves problems',
            core: true,
            prompt: 'Pick the activity you could spend 3 hours doing without checking the clock:',
            options: [
                { key: 'A', text: 'Reading tax case laws, circulars and drafting a sharp reply', signal: 'reading judicial rulings and drafting legal replies holds your focus', weights: { dt: 3, gst: 3 } },
                { key: 'B', text: 'Building a dynamic 3-statement financial model or valuation sheet from scratch', signal: 'building financial models from a blank sheet keeps you in flow', weights: { ib: 3, val: 3, fpa: 2 } },
                { key: 'C', text: 'Reviewing an annual report, notes to accounts and Ind AS treatments', signal: 'working through annual reports and Ind AS treatments keeps you absorbed', weights: { fr: 3, sa: 3 } },
                { key: 'D', text: 'Investigating how a process broke down and how to plug the leak', signal: 'investigating root causes and plugging process gaps energizes you', weights: { ia: 3, val: 2, sa: 1 } },
                { key: 'E', text: 'Evaluating whether a business can safely repay a loan or manage its cash/fund', signal: 'evaluating repayment safety, cash liquidity and fund performance clicks with you', weights: { bank: 3, val: 1 } },
                { key: 'F', text: 'Designing a Power BI dashboard, SQL query or ERP workflow to kill manual work', signal: 'building dashboards and automating manual finance workflows excites you', weights: { tech: 3, fpa: 2, fr: 1 } }
            ]
        },
        {
            id: 'q6',
            part: 2,
            partTitle: 'How your brain solves problems',
            core: true,
            prompt: 'A company buys a ₹20 Cr machine from abroad. What question pops into your head first?',
            options: [
                { key: 'A', text: '“What is the depreciation, TDS on foreign payment and Income-tax impact?”', signal: 'your first instinct is Income Tax, TDS and cross-border tax treatment', weights: { dt: 3 } },
                { key: 'B', text: '“What Customs duty & IGST apply, and is full Input Tax Credit eligible?”', signal: 'your first instinct is Customs duty, IGST and Input Tax Credit eligibility', weights: { gst: 3 } },
                { key: 'C', text: '“How do we capitalize it under Ind AS 16 and disclose foreign-currency impact?”', signal: 'your first instinct is accurate accounting and Ind AS disclosure', weights: { fr: 3, sa: 3 } },
                { key: 'D', text: '“Does this machine earn a strong ROI / NPV, and how should we fund it?”', signal: 'your first instinct is ROI, capital allocation and funding economics', weights: { fpa: 3, ib: 2, bank: 3, val: 2 } },
                { key: 'E', text: '“Were 3 vendor quotes taken, who approved it, and how does it post in ERP?”', signal: 'your first instinct is procurement controls, approvals and ERP posting', weights: { ia: 3, tech: 3 } }
            ]
        },
        {
            id: 'q7',
            part: 3,
            partTitle: 'Your work style & environment',
            core: false,
            prompt: 'Which work rhythm sounds more exciting to you?',
            options: [
                { key: 'A', text: 'Going deep inside ONE company — knowing its products, teams and margins inside out', signal: 'you prefer going deep inside one business rather than hopping clients', weights: { fpa: 3, fr: 3, bank: 2 } },
                { key: 'B', text: 'Working across different client industries and deal files every few weeks', signal: 'you enjoy rotating across varied client industries and engagements', weights: { sa: 3, ia: 3, val: 3 } },
                { key: 'C', text: 'Specialist advisory — solving tricky high-stakes tax or capital-markets deals', signal: 'you prefer specialist advisory work on high-stakes client cases', weights: { dt: 2, gst: 2, ib: 3, val: 2 } },
                { key: 'D', text: 'Project rollouts — designing dashboards, finance systems or bank deals end-to-end', signal: 'project-based builds and structured rollouts match your energy', weights: { tech: 3, bank: 2, ia: 1 } }
            ]
        },
        {
            id: 'q8',
            part: 3,
            partTitle: 'Your work style & environment',
            core: false,
            prompt: 'How do you like spending most of your workday?',
            options: [
                { key: 'A', text: 'Partnering with sales, ops or founders to influence business calls', signal: 'partnering with business teams to drive decisions energizes you', weights: { fpa: 3, ib: 2 } },
                { key: 'B', text: 'Assessing borrowers, managing banking relationships or pitching deals', signal: 'client-facing financial assessments and deal discussions suit you', weights: { bank: 3, ib: 3, dt: 1 } },
                { key: 'C', text: 'Talking to process owners, visiting sites/plants and presenting risk findings', signal: 'field walkthroughs and uncovering operational findings suit your style', weights: { ia: 3, sa: 2, gst: 1 } },
                { key: 'D', text: 'Deep analytical focus — technical memos, reconciliations, models or dashboards', signal: 'deep focused technical, analytical or build work brings out your best', weights: { fr: 3, val: 3, dt: 2, gst: 2, tech: 3, sa: 1 } }
            ]
        },
        {
            id: 'q9',
            part: 3,
            partTitle: 'Your work style & environment',
            core: false,
            prompt: 'Which type of work calendar suits your temperament best?',
            options: [
                { key: 'A', text: 'Predictable monthly/quarterly cycles with clear deadlines', signal: 'you thrive on predictable monthly and quarterly rhythms', weights: { fr: 3, fpa: 3, bank: 3 } },
                { key: 'B', text: 'Seasonal peaks (filing & audit seasons) balanced by calmer months', signal: 'seasonal audit or tax peaks followed by breathing room work well for you', weights: { sa: 3, dt: 3, gst: 3 } },
                { key: 'C', text: 'Fast-moving, high-intensity deal or market deadlines with steep learning', signal: 'fast-moving deal deadlines and intense learning curves motivate you', weights: { ib: 3, val: 3 } },
                { key: 'D', text: 'Milestone-based projects — review, fix, test and go live', signal: 'milestone-driven audits, transformations or tech builds fit your pace', weights: { ia: 3, tech: 3 } }
            ]
        },
        {
            id: 'q10',
            part: 4,
            partTitle: 'Tools, curiosity & direction',
            core: true,
            prompt: 'If you had 2 free hours every evening this month, what would you genuinely enjoy learning?',
            options: [
                { key: 'A', text: 'Financial modelling, DCF valuation & analyzing listed stocks', signal: 'you want to spend your free time mastering valuation and modelling', weights: { ib: 3, val: 3 } },
                { key: 'B', text: 'Power BI dashboards, Power Query, SQL or SAP finance flows', signal: 'you are eager to build hands-on BI, SQL or ERP skills', weights: { tech: 3, fpa: 3 } },
                { key: 'C', text: 'Ind AS / IFRS real-company case studies & audit workpapers', signal: 'you want practical mastery of Ind AS, reporting and audit files', weights: { sa: 3, fr: 3 } },
                { key: 'D', text: 'Income-tax Act 2025 vs 1961 analysis, TDS & tax notice drafting', signal: 'you want sharp real-world Direct Tax and notice-drafting skills', weights: { dt: 3 } },
                { key: 'E', text: 'GSTR-2B ITC reconciliations, Customs & GST tribunal orders', signal: 'you want hands-on GST reconciliation and Indirect Tax expertise', weights: { gst: 3 } },
                { key: 'F', text: 'Fraud red-flag detection, control testing, or bank credit appraisal', signal: 'you want to master risk/fraud detection or credit appraisal skills', weights: { ia: 3, bank: 3 } }
            ]
        },
        {
            id: 'q11',
            part: 4,
            partTitle: 'Tools, curiosity & direction',
            core: false,
            prompt: 'When you scroll LinkedIn, news or YouTube, what actually makes you stop and read?',
            options: [
                { key: 'A', text: 'IPO breakdowns, M&A deals, valuations and stock market deep-dives', signal: 'you naturally follow IPOs, M&A deals and equity stories', weights: { ib: 3, val: 3 } },
                { key: 'B', text: 'Why a brand’s profit surged/crashed, unit economics and startup CFO playbooks', signal: 'you naturally follow business models, margins and CFO playbooks', weights: { fpa: 3, fr: 1 } },
                { key: 'C', text: 'Accounting scandals, audit qualifications, governance lapses and fraud cases', signal: 'accounting governance, audit qualifications and fraud stories grab your attention', weights: { sa: 3, ia: 3, fr: 2 } },
                { key: 'D', text: 'Union Budget proposals, landmark Income-tax rulings and GST Council updates', signal: 'tax policy updates, Budget changes and tribunal rulings interest you', weights: { dt: 3, gst: 3 } },
                { key: 'E', text: 'RBI policy rates, bank credit growth, NPAs and global fund markets', signal: 'RBI policy, banking credit and capital-market liquidity catch your eye', weights: { bank: 3, ib: 1 } },
                { key: 'F', text: 'AI in finance, Power BI tricks, ERP automation and fintech tools', signal: 'finance tech, BI dashboards and practical AI automation excite you', weights: { tech: 3, fpa: 2 } }
            ]
        },
        {
            id: 'q12',
            part: 4,
            partTitle: 'Tools, curiosity & direction',
            core: true,
            prompt: 'Fast-forward 5 years. Which role would make you proudest to lead?',
            options: [
                { key: 'A', text: 'Audit or Financial Reporting leader — Big 4 manager, Controller, or own CA practice', signal: 'leading audits, corporate controllership or building a practice fits your 5-year vision', weights: { sa: 3, fr: 3 } },
                { key: 'B', text: 'Tax specialist — Partner-track Tax Advisor, Litigation Counsel or Corporate Tax Head', signal: 'becoming a go-to Direct Tax or GST specialist fits your 5-year vision', weights: { dt: 3, gst: 3 } },
                { key: 'C', text: 'Business Finance Lead / Future CFO steering company growth and profitability', signal: 'steering company strategy as a Business Finance Lead or CFO inspires you', weights: { fpa: 3, fr: 2 } },
                { key: 'D', text: 'Investment Banker, Equity Research Analyst or Deals / Valuation Lead', signal: 'leading deals, valuations or market research inspires your 5-year goal', weights: { ib: 3, val: 3 } },
                { key: 'E', text: 'Head of Internal Audit, Risk or Forensics safeguarding large organizations', signal: 'safeguarding organizations through Risk, IA or Forensics inspires you', weights: { ia: 3 } },
                { key: 'F', text: 'Banking Credit / Treasury Leader or Finance Tech & Transformation Lead', signal: 'leading bank credit/treasury or modernizing CFO tech stacks fits your goal', weights: { bank: 3, tech: 3 } }
            ]
        }
    ];

    const DATA = { STAGES, CLUSTERS, UNIVERSAL_FREE_COURSES, DOMAINS, QUESTIONS };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = DATA;
    }
    global.MSCDomainInterestData = DATA;
})(typeof window !== 'undefined' ? window : globalThis);
