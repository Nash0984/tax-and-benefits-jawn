# JAWN North Star (draft for owner edit)

Status: draft, 2026-11-29. Not approved. It reconciles vision and strategy documents written between 2025-08 and 2026-11. Documents marked "read" were read in full or in large part. Documents marked "found" were located but not read.

## Standard

A decision, plan or feature is in force only if it is the best available technical standard and the best product for its job. An earlier approval is an input to this test, not an exception to it. Each item needs three things on file:

- **Technical:** a comparison against the named current standard (for example NIST SP 800-53 Rev 5 Moderate, FedRAMP, WCAG 2.2 AA, OMB M-25-21, formal checking of rules), and tests that prove it.
- **Product:** a measured win over the incumbent or manual route on a buyer job (completion, wrong-route recovery, staff rework, time).
- **Evidence:** the comparison, its date and its result. No evidence on file means not in force.

## Lineage

| Date | Document | Where | State |
| --- | --- | --- | --- |
| 2025-08-01 | Manoli, "The Larger Vision Thread" | Drive | found |
| 2026-06-02 | VISION-06, The State Infrastructure Play | Drive | read |
| 2026-09-05 | MASTER-VISION-VOL-7, Z3 formal rules | Drive | found |
| 2026-10-01 | JAWN Master Plan, Payment Accuracy and Data-Grounded Edition | Drive | read |
| 2026-10-15 | Master Plan and Definitive Codebase, Maryland Direct | Drive | found |
| 2026-10-30 | JAWN grand strategy and qc_platform plan, "Approved by Graham O'Neill on 2026-10-30" | Drive | read |
| 2026-10-30 | Vision Doc, JAWN (Draft box ticked only), derived from the approved strategy | Notion | read |
| 2026-11-09 on | `CLAUDE.md`, partner portal and income verification | this repo | read |
| 2026-11-19, 11-21 | `state-service-wayfinding.md` and the JAWN Research and Design Record | repo, Drive | read |
| undated | "lil JAWN" charter, standalone Client Verification Portal pilot | Drive | read |

The grand strategy lists an older repository named North Star among the "shared and retired" sources.

## Statement

JAWN helps agencies lower their payment error rate and helps residents find the right service, finish a real task, and know who does what next. Every decision is a cited rule applied by a person, with a plain-language explanation and an audit trail. Each agency runs it inside its own boundary.

## What stays the same across every source

1. **Money anchor.** Payment error rate sets the state share of SNAP benefit cost under 7 USC 2013(a)(2). The approved strategy anchors every phase to that.
2. **Explainable execution.** A result is one record: decision, rule executed, plain-language explanation, citation. Z3 checks the encoded rules. A checklist is not called a solver.
3. **Two human checkpoints.** A policy expert approves each AI-extracted rule and links it to source text. A caseworker approves each application of a rule to a case. AI never decides.
4. **Agency boundary.** Production runs on the agency's own FedRAMP-authorized hosting. No case data goes to outside AI services. Containers are stateless.
5. **Separation.** Programs, jurisdictions, tax and benefits stay separate. A shared front door does not merge rules, records, permissions or authority.
6. **Missing is not zero.** An unresolved fact stops a personalized estimate and goes to a person.
7. **Synthetic data only** in tests and pilots. A local simulation is never described as a government submission.
8. **Accessibility.** WCAG 2.1 AA on staff screens before 2027-04-26 (DOJ ADA Title II).
9. **Shared, maintained platform.** One codebase and one rule set, configured per state (the GenTax model in VISION-06), with rule changes made once and deployed to every state.

## Prior decisions (2026-10-30), subject to the Standard

- Three products, the way agencies buy: the full JAWN platform, the standalone `qc_platform`, and the standalone tax filing app.
- Build order: `qc_platform`, then the tax app, then the full platform.
- `qc_platform` stays independent of the system it grades and only reads from it.
- Release 1 of `qc_platform` covers 12 programs.

## Later owner directions

- 2026-11-29: the engine test kit (option E) is removed because it is not a real product. A pilot (option D) is a step, not an option.
- 2026-11-30: build the whole platform now, and stop the evidence and review checks. The product is the whole platform in this repository, not the partner portal alone. The cost is recorded in the [build order record](2026-11-29-build-order-decision.md).

## Open decisions (owner)

1. Does the three-product, `qc_platform`-first build order pass the Standard against one platform or another order? It needs a written comparison. This repo is the full platform: the partner portal, income verification, SNAP and Medicaid rules, program cases, QC corrections, VITA referrals, the support center and the platform owner pages.
2. The partner portal is one part of the full platform in this repo (owner, 2026-11-30). Answered.
3. Which work-rule exemption list is current law: `qc_platform`'s or JAWN's `workRequirement.service.ts`? The Vision Doc lists this as open.
4. Is the buyer gate still "one state names partner records as accepted proof", or does the gate differ per product?
5. Three documents found but not read (VOL-7, Maryland Direct master plan, Manoli thread) may change the statement above.

## Not established by this page

No procurement win, FedRAMP authorization, production readiness, competitor superiority or replacement-scale parity. Current code and tests remain the evidence for what runs today.
