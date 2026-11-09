Earlier browser-only sketchSynthetic data only

This page runs in your browser only and stores nothing. The working version, with a real API, database, staff queue and OpenAPI spec, is live at [partner-change-reporting.vercel.app](https://partner-change-reporting.vercel.app).

# Partner change reporting

A community organization certifies work activity or claims an exemption through a keyed API. The agency runs fixed checks, staff review the claim, and the case ledger shows whether every change to a benefit has a documented cause.

Load an example:

## Request from the organization

Organization key

What is being reported

Certified activity hours Exemption claim

Client case

Activity component

Hours certified

Exemption basis

[ ] Provider statement attached

From

Through

Certifying official

Title

## The request

```

```

## Agency checks

Send a request to see each check run in order.

## Review queue

Accepted requests wait here. Nothing reaches a case until staff approve it. The score orders the queue and never decides a claim.

| Id | Organization | Report | Case | Score | Band | Status |  |
| --- | --- | --- | --- | --- | --- | --- | --- |

## Case ledger

Case

Every input change needs a source and a matching benefit change. Rows that fail either test are flagged for review before they count toward an error. Dollar figures are illustrative and use one marginal rule: each $1 of earned income lowers the benefit by $0.24, which is 30 percent of net income after the 20 percent earned income deduction.

| Month | Input change | Source | Expected | Recorded | Result |
| --- | --- | --- | --- | --- | --- |

## OpenAPI 3.1 draft

Two paths follow patterns already running in the author's platform. The exemption path is proposed. The existing code uses a bearer token on one route and an X-Partner-API-Key header on another, and this draft picks the header.

```

```

Check order, risk-score weights and the review flow come from the partner certification service in the author's own platform code. The exemption endpoint, the provider-statement rule, the review bands and the case ledger are new design. Activity component labels are illustrative, and production validates against the FNS list. Exemption bases follow 7 U.S.C. 2015(o)(3) as changed by P.L. 119-21 section 10102, which removed the homeless, veteran and former foster youth exemptions and limited the caretaker exemption to a child under 14. Verify before any production use.