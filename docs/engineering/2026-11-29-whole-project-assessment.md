# Whole project assessment: what stands between the platform and a sale (draft)

Status: written 2026-11-29, rewritten 2026-11-30. Read only. Nothing in this page is approved.

## What the product is

JAWN the Younger is a white-label public benefits and tax platform for state agencies. The owner's goal is to sell a system that does the state's job and competes with the researched products. The partner portal, the cited rules server, QC corrections, VITA referrals and the support center are parts of it, not separate products. See `.agents/memory/public-benefits-platform-direction.md` and `.agents/memory/build-scope-direction.md`.

Owner directions on file: the engine test kit (option E) is removed because it is not a real product, and the pilot (option D) is a step and not an option (2026-11-29). The whole platform is built now, and the evidence and review checks are stopped (2026-11-30). The cost of that is recorded in the [build order record](2026-11-29-build-order-decision.md).

## Bottom line

As built, the platform is a strong prototype and is not yet ready to put in front of a state. Its strength is decision integrity: two implementations of each calculation must agree, a model cannot change a result, and every decision is tied to a human and a hashed evaluation. What stands between it and a sale is the list below. This is an opinion from the documents and code listed at the end.

## What exists

- 161 source files and about 25,500 lines in 23 modules (layer map). 24 staff, resident and partner pages. 703 of 703 tests passed on 2026-11-30.
- Rules as data: 456 rule packages covering 221 program codes in 63 jurisdictions, plus SNAP FY2026 and FY2027 files, ABAWD and Medicaid community engagement files, and 2 state deduction files. The ABAWD file carries 21 verified and 2 unverified citations. The verified flags of the SNAP and Medicaid files were not counted, because they use a different format.
- Decision integrity: a JavaScript reference calculation and a Z3 solver must agree, a model cannot change a result, a final decision needs a staff actor and a current hashed evaluation, and a hash chained audit log covers each agency.
- Separate per agency databases, staff and applicant sessions, ordered schema migrations (PR #41), signed partner records with an open spec and key rotation and revocation (PR #42), and a rules MCP server.
- The platform runs on synthetic data only. `replit.md` says the setup is for development, not an agency production deployment.

## What is missing, by cause

| Cause | Evidence | Effect |
| --- | --- | --- |
| No buyer evidence | Build order record. Owner statement of 2026-11-29. | Recorded as a cost. The owner directed on 2026-11-30 that it does not gate the build. |
| Real data and production hosting are not allowed or built | `replit.md`. Gap validation page: D2, I1, I2, D4, D5, no ATO or SOC 2 package. | Blocks any state deployment. |
| The same ideas are built several times | Master findings, finding 1: partner verification 3 ways, income verification 4 places, audit logs 2 places. | Cost and confusion. A buyer sees no single product. |
| Rules coverage and citation gaps | README: no homeless shelter deduction, child support, utility allowance rules, destitute households, expedited service, work rules, Alaska, Hawaii, Guam, Virgin Islands, per state rounding. ABAWD: 3 items open. | Blocks any claim that the engine matches a state's calculation. |
| Product is split across entry paths | Product interaction assessment: no persistent resident account, no unified status, no supervisor interface. Support and contact UI is practice only. | Blocks a platform sale. |
| Missing services a state expects | README "Not built yet": real income data source, case system connection, notices, appeal rights, interviews, translations, mobile checks, antivirus scanning, audit tail anchor. | Blocks a platform sale. |

The README line on the supervisor role matches the code: "Send to supervisor" locks a case until someone returns it, and no award path exists. The README calculation coverage list may predate the 2 state deduction files, so check it before quoting it.

## The parts and the real products each one competes with

| Part | Competes with | Where it stands |
| --- | --- | --- |
| Whole platform: applications, cases, decisions, renewals, notices, appeals | IBM Cúram, Deloitte state systems, FAST Enterprises GenTax | Case flow built on synthetic data. Notices, appeals, interviews, a live data source and a case system link are missing. |
| Rules and decision engine | PolicyEngine open rules, vendor rules engines | Two implementations must agree. Coverage gaps and per state rounding are open. |
| Partner portal | CMS Emmy, Nava OSCER, Truv and Truework | Signed records, consent, review queue and key rotation. No delivery to a state system yet. No state names partner records as proof. |
| QC corrections, and the separate `qc_platform` repository | Maximus SNAP accuracy tool, Gainwell, Conduent | QC correction follow up exists here. `qc_platform` is its own repository. |
| VITA referrals and tax screening | VITA partners, tax preparation software | Referral and screening code exists. Filing is not claimed. |
| Cited rules server | No paid product found | Free. Builds standing, not revenue. |

## Work tracks

The order across tracks is not set. The owner records it in the build order record.

### Track 1, rules

- Close the 3 open ABAWD items and verify the SNAP and Medicaid citations against current primary law.
- Add the missing SNAP elements the README lists, and a per state rounding setting. A $1 difference in about 1.6 percent of benefits comes from this alone.
- Cover Medicaid community engagement and state options.
- Keep a dated comparison with PolicyEngine on file. 82 parameters and 20 households matched once. Rerun it on the current rules.

### Track 2, meet the procurement bar

- D5, D4, D2, I1 and I2, D7 and G5, in the order of the [gap validation page](2026-11-29-gap-validation-procurement-bar.md). D3 is built (PR #41).
- ATO and SOC 2 gap list against MARS-E 2.2. Accessibility review against WCAG 2.2 AA. A deployment path into a state tenant.
- Check the Cloudflare Turnstile data flow.

### Track 3, make it one product

- One resident home, one status model, a supervisor interface, real notices and appeals, the person's state ID handed to the partner, and delivery of accepted records into the state's system.

### Track 4, finish the partner portal

- Enforce a secure connection and refuse records signed long ago, then partner staff identity proofing and the earned income ledger. Key rotation and revocation are built (PR #42).

### Track 5, consolidate

- Pick one home for partner verification, income verification and the audit log. Mark the rest as parts or retire them.

## What this review did not do

- It did not run the application, did not drive any page in a browser and did not read most source files. It rests on the research documents, the three architecture reviews, the gap validation page, the README, `replit.md`, the product interaction assessment and a few source files.
- It did not verify any rule value against law.
- It did not read the three vision documents. The sibling repositories `qc_platform` and `jawnarch` were not used as evidence.
- Sizes are not given, and nothing was checked against the owner's capacity.
