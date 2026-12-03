/**
 * MSC CA Fresher Program: the programme data the shared tool scripts read on a fresher page (its domains, and
 * the course rows not in the course yet, so no tool links to them). Generated with the programme's LMS rows;
 * do not edit by hand.
 *
 * Browser: window.MSCFresherProgramme. Node (tests): require('./scripts/fresher-programme.js').
 */
(function (root) {
    'use strict';
    const data = {
        "course": "msc-ca-freshers-program",
        "dayTitles": [
            "Start Here",
            "Choose Your Domain",
            "Your CV",
            "Applying",
            "LinkedIn and Referrals",
            "Tests and Group Discussion",
            "Interviews",
            "ICAI Campus Placement",
            "Offer and Joining",
            "AI and Special Tracks"
        ],
        "domains": [
            {
                "slug": "sa",
                "label": "Statutory Audit"
            },
            {
                "slug": "ia",
                "label": "Internal Audit"
            },
            {
                "slug": "ra",
                "label": "Risk Advisory and IT Audit"
            },
            {
                "slug": "fo",
                "label": "Forensic"
            },
            {
                "slug": "dt",
                "label": "Direct Tax"
            },
            {
                "slug": "tp",
                "label": "Transfer Pricing"
            },
            {
                "slug": "mt",
                "label": "M&A and International Tax"
            },
            {
                "slug": "gst",
                "label": "GST and Indirect Tax"
            },
            {
                "slug": "fr",
                "label": "Financial Reporting and Controllership"
            },
            {
                "slug": "fpa",
                "label": "FP&A and Business Finance"
            },
            {
                "slug": "cr",
                "label": "Banking, Credit and Treasury"
            },
            {
                "slug": "fdd",
                "label": "Financial Due Diligence"
            },
            {
                "slug": "val",
                "label": "Valuation"
            },
            {
                "slug": "ib",
                "label": "Investment Banking"
            },
            {
                "slug": "er",
                "label": "Equity Research"
            },
            {
                "slug": "fa",
                "label": "Fund Accounting"
            },
            {
                "slug": "mc",
                "label": "Management Consulting"
            },
            {
                "slug": "erp",
                "label": "SAP and ERP Consulting"
            }
        ],
        "domainAliases": {
            "accounting-reporting": "fr",
            "banking-credit": "cr",
            "business-finance": "fpa",
            "concurrent-audit": "ia",
            "consulting": "mc",
            "controllership": "fr",
            "costing-plant-finance": "fr",
            "credit": "cr",
            "deals-transaction-advisory": "fdd",
            "direct-tax": "dt",
            "due-diligence": "fdd",
            "equity-research": "er",
            "esg-sustainability": "sa",
            "finance-accounts": "fr",
            "financial-reporting": "fr",
            "forensic": "fo",
            "forensics": "fo",
            "fp-a": "fpa",
            "fund-accounting": "fa",
            "indirect-tax-gst": "gst",
            "internal-audit": "ia",
            "international-taxation": "mt",
            "investment-banking": "ib",
            "m-a-tax": "mt",
            "management-consulting": "mc",
            "mergers-acquisitions-m-a": "ib",
            "mis-reporting": "fpa",
            "reporting": "fr",
            "risk-advisory": "ra",
            "risk-and-it-audit": "ra",
            "sox-ifc-controls": "ra",
            "statutory-audit": "sa",
            "strategy": "mc",
            "supply-chain-finance": "fpa",
            "transfer-pricing": "tp",
            "treasury": "cr",
            "valuation": "val"
        },
        "rowsNotLive": []
    };
    if (typeof module === 'object' && module.exports) module.exports = data;
    else root.MSCFresherProgramme = data;
})(typeof self !== 'undefined' ? self : globalThis);
