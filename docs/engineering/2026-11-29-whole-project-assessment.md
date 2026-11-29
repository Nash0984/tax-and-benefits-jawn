# Whole project assessment: what to fix, cut or sell (draft)

Status: 2026-11-29. Read only. Nothing in this page is approved, and no buyer has confirmed any of it. Test applied: the standard in `CLAUDE.md` (best available technical standard, best product for the job, comparison and measured buyer win on file).

## Bottom line

The project is a credible prototype with strong decision integrity and no buyer. As built, it is not sellable as a platform. The owner removed option E (the engine test kit) on 2026-11-29 because a test kit is not a real product, and the rest of this page that names option E, track 2 or the trial offer no longer applies. The owner also said option D (a pilot) is not an option, because a pilot is a step taken once an option is chosen. That leaves A, B and C. The partner portal (option C) is now the closest to a sale, and the free cited rules server is a free add on. This is an opinion from the documents and code listed below, and the build order decision is still the owner's.

## What exists

- 161 source files and about 25,500 lines in 23 modules (layer map). 24 staff, resident and partner pages. 108 test files. 687 of 687 tests passed in CI before the merge of PR #36, and CI passed on the merge commits of #34 to #36.
- Rules as data: SNAP FY2026 and FY2027 files, ABAWD and Medicaid community engagement files, 2 state deduction files, and 456 portfolio rule packages. The ABAWD file carries 21 verified and 2 unverified citations. The verified flags of the SNAP and Medicaid files were not counted here, because they use a different format.
- Decision integrity: a JavaScript reference calculation and a Z3 solver must agree, a model cannot change a result, a final decision needs a staff actor and a current hashed evaluation, and a hash chained audit log covers each agency.
- Separate per agency databases, staff and applicant sessions, signed partner records with an open spec, and a rules MCP server.
- The platform runs on synthetic data only. `replit.md` says the setup is for development, not an agency production deployment.

## What is missing, by cause

| Cause | Evidence | Effect on a sale |
| --- | --- | --- |
| No buyer evidence for any option | Build order decision. Owner statement of 2026-11-29. | Nothing passes the standard. This is the largest gap. |
| Real data and production hosting are not allowed or built | `replit.md`. Gap validation page: D2, I1, I2, D4, D5, no ATO or SOC 2 package. | Blocks any state deployment. |
| The same ideas are built several times | Master findings, finding 1: partner verification 3 ways, income verification 4 places, audit logs 2 places. | Cost and confusion. A buyer sees no single product. |
| Rules coverage and citation gaps | README: no homeless shelter deduction, child support, utility allowance rules, destitute households, expedited service, work rules, Alaska, Hawaii, Guam, Virgin Islands, per state rounding. ABAWD: 3 items open. `qc_platform` states that its FY2026 and FY2027 benefit tables are in force, and its banner counts figures not yet checked against sources (its parity page, 2026-10-23, read at commit `7c12aab`). The older README note that its values are placeholders is out of date. | Blocks any claim that the engine matches a state's calculation. |
| Product is split across entry paths | Product interaction assessment: no persistent resident account, no unified status, no supervisor interface. Support and contact UI is practice only. | Blocks a platform sale. Does not touch a test kit sale. |
| Missing services a state expects | README "Not built yet": real income data source, case system connection, notices, appeal rights, interviews, translations, mobile checks, antivirus scanning, audit tail anchor. | Blocks a platform sale. |

The README line on the supervisor role matches the code: "Send to supervisor" locks a case until someone returns it, and no award path exists. The README calculation coverage list may predate the 2 state deduction files, so check it before quoting it.

## What is sellable, by option

| Option | Closest to a sale? | What stands in the way | Rough size |
| --- | --- | --- | --- |
| E, engine test kit for testing firms | Removed by the owner 2026-11-29 | Rules coverage (Medicaid, state options, rounding, utility allowances), packaging the engine to run on its own, proof of independence, 5 firms and 1 state test lead to agree to a pilot (master findings: bet to test by 2026-12-09). Price band $25k to $75k per state is a simulated buyer estimate, not a quote. | M to L |
| 1, free cited rules server | Yes, but free | A benchmark of 50 navigator questions with at least 70 percent accepted. Builds standing, not revenue. | M |
| C, partner portal | Not yet | A state must name partner records as accepted proof. None found. The research points at the 2028-01-01 documentation rule. Key rotation, TLS and identity proofing are not built. | L |
| A, QC platform | Not yet, but the furthest along | Its own parity page (2026-10-23) lists 12 of its first 21 capabilities as built, 8 partial and 1 not built (negative case determinations, FNS-245). The federal upload file is made but not sent, and the eligibility system link has only a test mapping. QC rules are unsourced for 7 programs without a federal QC system. No agency named. These are the repository's own claims, not verified here. | L to XL |
| B, full platform | No | Whole procurement bar above, plus no state deployment, plus a team of one against Nava (765 staff) and Maximus. | XL |
| D, one engine with two checkpoints (pilot) | Not an option, owner 2026-11-29: a pilot is a step after the decision | Charter not read in full. | Unknown |

## What to do, in order

### Track 0, owner decisions (nothing else is safe to start before these)

1. Record the build order decision. It sets which bar applies.
2. Decide whether the platform (A or B) is a goal or a source of parts. This page recommends source of parts for now, because no buyer, host or team supports it.
3. Send the trial offer once the agency contacts are finalized. A reply is the first buyer evidence to record.

### Track 1, make the rules sellable (serves E and 1, and every other option)

- Close the 3 open ABAWD items and verify the SNAP and Medicaid citations against current primary law.
- Add the missing SNAP elements the README lists, and a per state rounding setting. A $1 difference in about 1.6 percent of benefits comes from this alone.
- Cover Medicaid community engagement and state options for option E.
- Keep a dated comparison with PolicyEngine on file. 82 parameters and 20 households matched once. Rerun it on the current rules.

### Track 2, package the engine (option E, removed 2026-11-29)

- Run the calculation and the solver without the web app, with fixed inputs and reproducible outputs.
- Write the test kit contract, license (Apache for code, CC0 for rules) and an independence statement.

### Track 3, harden the platform (only for C, A or B, or any real data)

- D5, D4, D3, D2, I1 and I2, and D7, in the order of the gap validation page.
- ATO and SOC 2 gap list against MARS-E 2.2. Accessibility review against WCAG 2.2 AA. A deployment path into a state tenant.
- Check G5 (SNAP and Medicaid shared state) and the Cloudflare Turnstile data flow.

### Track 4, make the product one product (platform only)

- One resident home, one status model, a supervisor interface, real notices and appeals. Large, and worth nothing without a host and a buyer.

### Track 5, consolidate and cut

- Pick one home for partner verification, income verification and the audit log. Mark the rest as parts or retire them.
- Stop adding surface that belongs to one option only, as the build order record already says.

## Where this helps and where it does not

- Tracks 0 and 1 help every option and are the only work this page treats as safe now.
- Tracks 3 and 4 cost the most and help only options C, A and B.
- If the owner picks option E, tracks 3 and 4 drop out and the platform becomes a demonstration of the engine.

## What this review did not do

- It did not run the application, did not drive any page in a browser and did not read most source files. It rests on the research documents, the three architecture reviews, the gap validation page, the README, `replit.md`, the product interaction assessment and a few source files.
- It did not verify any rule value against law.
- It did not read the three vision documents or the `qc_platform` repository.
- Sizes are rough T-shirt sizes (S about a day, M a few days, L a week, XL two weeks or more) and were not checked against the owner's capacity.
