# Build order decision record (draft, evidence incomplete)

Status: started 2026-11-29, corrected 2026-11-30. The order of work is not yet recorded. Owner statement, 2026-11-29: no buyer evidence exists for any option, so every option fails P2 below. Decision owner: Graham O'Neill. Test applied: the standard in `CLAUDE.md` ("best available technical standard and best product, with the comparison on file").

## Question

In what order, and as how many products, should JAWN be built so a state agency gets the best technical standard and the best product?

## Options

| Id | Option | Origin |
| --- | --- | --- |
| A | Three products, `qc_platform` first, then the tax filing app, then the full platform | Grand strategy, approved 2026-10-30 |
| B | One multi-tenant platform shared by states, with QC as a module | VISION-06, 2026-06-02 |
| C | Partner portal and income verification first | `CLAUDE.md`, 2026-11-09 on |
| D (not an option, owner 2026-11-29: a pilot is a step taken once an option is chosen) | A standalone verification pilot that proves explainable execution on synthetic data | "lil JAWN" charter, undated |
| E (removed by the owner, 2026-11-29: not a real product) | An independent engine test kit offered to states and vendors: synthetic households checked against an independent calculation from the cited law | the engine test kit trial offer draft, 2026-11-09 (file deleted 2026-11-29, see Git history) |

## Criteria

- T1: a comparison against the named current standard is on file.
- T2: tests prove the claim.
- P1: a measured win over the incumbent or manual route on one buyer job.
- P2: a named agency or state would adopt and pay.
- E: each of the above has a date and a source.

## What is on file for each option

| Option | Technical (T1, T2) | Product (P1, P2) | Gaps |
| --- | --- | --- | --- |
| A | Independent of the system it grades. Sample size formula 7 CFR 275.11(b)(1)(ii). 1,284 tests for `qc_platform` as of 2026-10-30 (grand strategy, not rerun here). ML Test Score about 1.5 of 28. | Error rate drives state cost share under 7 USC 2013(a)(2). No agency named. No baseline measured. | QC rules unsourced for 7 programs without a federal QC system. Work-rule exemption list conflicts between `qc_platform` and JAWN. |
| B | VISION-06 states 11 configured jurisdictions with row level isolation (it also quotes 47 from MASTER-01). Not verified here. No FedRAMP authorization. | A GenTax analogy only. VISION-06 section 6 says the shared service model is the target, not the current state. | No state deployment. No measured buyer job. |
| C | This repo: 684 of 684 tests pass in CI (2026-11-29). Signed partner records (Ed25519), open spec (OpenAPI 3.1, CC0). | None measured. `CLAUDE.md` records that no state names partner records as accepted proof. | Key rotation, TLS, NIST SP 800-63 identity proofing and a 800-53 security review are not done. |
| D | Not read in full. Charter describes one engine that executes a rule and explains it with a citation, with two human checkpoints. | Not measured. | Date and status unknown. |
| E | On the owner's own calculator: 82 parameter values compared with PolicyEngine's published rules and 20 designed households, all matched. A 3,000 household sweep found a $1 difference in about 1% of cases (trial offer draft). Not rerun here. | The only option with procurement documents on file. `docs/research/safety-net-procurement-and-rules-evidence.md` records that Connecticut asks for tests of new and removed eligibility conditions, New York describes a requirements to test to release chain, and Washington specifies modernized rules as a distinct component. That shows a stated need. It is not a buyer. | Covers SNAP FY2026 and FY2027 and ABAWD. Medicaid community engagement and state options are not covered. The offer has not been sent to anyone. |

This repo already holds more than option C. It has jurisdiction specific SNAP screening, a Medicaid community engagement checker, staff and platform owner pages, and QC correction follow up (`docs/research/state-service-wayfinding.md`). In practice it is a slice of the full platform in option A, or of option B.

## Target agencies

The buyers are real agencies that already exist: the state, District of Columbia and territory agencies that run SNAP and Medicaid. `docs/research/safety-net-jurisdiction-evidence.csv` lists 56 jurisdictions (50 states, 1 federal district, 5 territories), each with a source document or a note that none was mapped. 24 have a located or reviewed document, such as an RFP, an RFI, a state operations page or a technical plan. 32 are listed from national discovery with no state package mapped. No person at any agency is identified, and no agency has been contacted.

### Financial exposure by agency, FY2025 (added 2026-11-29)

`docs/research/snap-error-rate-cost-share-fy2025.csv` joins those jurisdictions with USDA's FY2025 SNAP payment error rates (published 2026-06-24, `https://www.fna.usda.gov/sites/default/files/resource-files/snap-qcfy25-per.pdf`) and the state cost share tiers of 7 U.S.C. 2013(a)(2)(B). The statute text was read from Cornell LII on 2026-11-29, because the official uscode.house.gov page did not load. 53 jurisdictions have a SNAP rate. The 3 NAP territories (American Samoa, Northern Mariana Islands, Puerto Rico) have none and are not in the file.

- If the FY2025 rate applied from FY2028, 21 jurisdictions would owe 15 percent of benefit cost, 16 would owe 10, 6 would owe 5, and 10 would owe 0.
- 7 of the 21 have a rate at or above 13.33 percent (rate times 1.5 is at least 20), so their start moves to FY2029: Alaska, District of Columbia, New Mexico, Delaware, Georgia, Illinois, Oregon.
- The other 14 at 15 percent start in FY2028: New York, Maryland, Florida, Minnesota, Massachusetts, Rhode Island, Virginia, Guam, Oklahoma, California, Hawaii, Maine, Arizona, Colorado. Only 4 of them (New York, Virginia, California, Maine) have a located or reviewed document in the jurisdiction file.

Limits: a tier is not final. For FY2028 a state may elect its FY2025 or FY2026 rate, and from FY2029 the rate from three years earlier applies. No FY2026 rate was found on the USDA page. The file does not compute dollars, because state benefit costs were not pulled. It shows a financial reason to buy, not intent to buy.

## Evidence still needed

1. Buyer demand: for each option, the agency or state that would adopt it and what it would pay for. Source: conversations or procurement documents. None on file, confirmed by the owner on 2026-11-29. Owner direction, same date: option E (the engine test kit) is removed because a test kit is not a real product, so the trial offer is not sent. The buyers are the existing state and territory agencies, listed under "Target agencies" below. A conversation or reply from any of them is the first evidence to record here, with its date.
2. One buyer job per option, measured against the incumbent or manual route. Candidates: QC review cycle time and error rate, renewal correction round trips, hours verification turnaround.
3. A check of each technical claim against the current standard (NIST SP 800-53 Rev 5 Moderate, FedRAMP, WCAG 2.2 AA, OMB M-25-21). A mapping document exists in `qc_platform` and is unread.
4. The three unread vision documents (VOL-7, Maryland Direct master plan, Manoli thread).
5. A comparison with named alternatives already in the research: Cúram, Deloitte HHS NextGen, PolicyEngine, GenTax, Salesforce Government Cloud, Truv and Truework.

## Provisional recommendation

No option passes the standard today, because none has buyer evidence on file. This recommendation was superseded on 2026-11-30 by the owner direction under Decision below: the evidence checks stop and the whole platform is built.

## Decision

Owner direction, 2026-11-30: build the whole JAWN the Younger platform. This repository is a white-label public benefits and tax platform for state agencies, and the partner portal is one part of it. An earlier version of this section said "the whole partner portal (option C)". That was an agent's misreading, and it is corrected here.

Removed on 2026-11-29: option E (the engine test kit, because it is not a real product) and option D (a pilot is a step taken once an option is chosen, not an option). Options A, B and C remain as the candidate orders of work. Which order is set is not yet recorded. The owner records it here.

Evidence relied on: the owner's professional opinion and the goal of a product that does the state's job and is better than the researched products. No buyer evidence is on file. The owner also directed on 2026-11-30 that the evidence and review checks stop and the build start, so none of them gates this decision. The cost, stated for the record: the standard in `CLAUDE.md` says an item with no comparison and no measured buyer win on file is not in force, so the platform is built on the owner's call and is not yet shown to meet that standard.

Work done under this direction: ordered schema migrations (PR #41) and partner key rotation and revocation (PR #42). The next items are not set.
