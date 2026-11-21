# `jawn_vita_efile_diy` service design and notice guide

This guide complements the [shared design kit](README.md). The kit covers identity,
presentation modes, tokens and component usage. This guide covers journeys,
decision rights, handoffs and notices. Neither is an accessibility certification
or a substitute for research with the people who use the service.

The [original 11-screen specification](https://docs.google.com/document/d/16V4VGskiaW09QZUUb2Vrddr7p5m-qt9NaFnwtqIsUbM/edit)
is the reference for exact design elements and text, including the full color,
type, spacing and radius tables. The [Miro screen map](https://miro.com/app/board/uXjVERQigKQ=/)
adds designs for volunteer assistance, quality review queues, taxpayers on phones,
site coordination and benefits after filing. Those sources contain proposed tax
and operational details, not automatically approved policy.

## Screen and element inventory

| Source screen and reference size | Elements to preserve or validate | Coverage in the test workflow |
| --- | --- | --- |
| 1. Sign in, 1280 × 860 | Identity, email, password, recovery, second step, passkey, privacy alert | Reuses existing Clerk sign-in and verified development identities. No new claims about passkeys or the retention of real returns. |
| 2. Home, 1280 × 1180 | Signed-in role/site context, seven-item navigation, form-age warning, six return counts, site cards, tasks that need action, activity | The practice queue shows dated records and next roles/actions. Coalition counters, cross-site operations and form-age alerts are not implemented here. |
| 3. Sites, 1280 × 900 | Add-site action, site types and table, SIDN/EFIN/tracking-number sequence, FSA form note | Uses the selected agency's real configured display and jurisdiction. Does not create sites or collect IRS identifiers. |
| 4. Volunteers and Form 13206, 1280 × 1000 | Certification table, upload- or type-based entry, signed Form 13615, role-filtered site scope | Verified test accounts stand in for staff roles. No certification, signed form, upload, or administrative filing. |
| 5. Forms to download, 1280 × 980 | Forms 13715, 13978 page 2 and 13206, version/age warnings, alternative material, software-order lists | The guide links to primary IRS guidance. No forms are filled, downloaded as completed records, or routed to a third party. |
| 6. Home on a phone, 390 × 1100 | Menu, shortened warning, urgent actions, site cards, bottom tabs | Responsive versions of the practice queue and record; no independent mobile navigation system or coalition dashboard. |
| 7. Client intake, 1280 × 1120 | Form 13614-C intake steps, scope, context summary, documents, separate benefits permission, back/save and return | Fictional facts, route choice, explicit confirmation, saved/resumable intake and intake correction. No upload, typed signature, or default choice for sharing. |
| 8. Return preparation, 1280 × 1040 | Tax year/jurisdiction, sources, preparer/reviewer status, sections for income/household/credits/deductions/return, warnings, save and send, refund and consent summaries | Fixed dated test facts, prep handoff, correction and explicit fact review. No official return worksheets, refund calculations, tax-ID fields or assumed consent. |
| 9. Quality review, 1280 × 1000 | Distinct reviewer, evidence checklist, Pass/Corrections needed/Fail, notes, clear signature gate | The separate test reviewer must confirm the tax year, income, and household facts against the fictional intake before approval. The server rejects incomplete or invalid checklists and records the checks in the versioned approval notice. Corrections return the case for preparation. This uses [Publication 5838, chapter 5](https://www.irs.gov/pub/irs-pdf/p5838.pdf#page=16) as a process reference, not as a claim of complete IRS quality review: there are no real documents, Form 13614-C attestation, or certification decision. |
| 10. Signing and e-file, 1280 × 1180 | Return statuses and next steps, Form 8879, transmission then acknowledgment, rejection/fix, taxpayer copy, retention setting | Separate resident test confirmation, local submission, local acknowledgment, rejection and retry. No legal signature, MeF request, actual reject code, retention setting or taxpayer filing copy. |
| 11. File on your own, 1280 × 1000 | Language/help/save links, six steps, scope questions, consent-based assisted handoff | Resident can start/resume the self-preparation branch and send a fixed record to review. No live screening for tax scope, Spanish translation, real entries or contact-data transfer. |
| B5. Benefits after filing | 5a Permission, 5b acceptance before check, 5c results/opportunities | Case-scoped permission and screening become available only after local test acceptance. The resident chooses when to run the check and may then open the SNAP directory to find the relevant application route. The directory link does not pass test data or change any case. Test acceptance does not automatically share data. |

## The patterns inside the app

The original prototype specifies USWDS 3.14.0 default blue, Source Sans Pro Web
and Merriweather Web, with Roboto Mono Web for IDs. Its white, neutral, accent,
status and focus roles; heading scale; 8 px spacing basis; radii; and full
header, alert, summary box, tag, table, step indicator, breadcrumb, side
navigation, form and identifier inventory are in the exact specification above.
This integration uses the current application's agency theme and installed
USWDS patterns rather than silently rolling out the prototype's brand or
copying a government identifier. A separate style rollout needs review and
verified contrast in the chosen theme.

| Pattern | Design contract | Useful acceptance check |
| --- | --- | --- |
| Agency and role context | Show them before record data. Selecting another view never changes a person's permission. | Change identity and agency; no old record appears. |
| Progress and next action | A non-interactive ordered list marks the current stage, including after returning for a correction. The actual next role comes from the current record. | Use keyboard, return for correction, reload; the displayed role and stage still agree. |
| Queues and records | Show stable record references, timestamps, mode and a meaningful next action, not resident names. | Find the right record without relying on color or sorting alone. |
| Confirmation and recovery | Describe the consequence next to a labeled control; provide a way back. Do not silently act on a stale revision or report unconfirmed success. | Decline, then repeat with confirmation; race another actor and reload. |
| Notices | Show wording, recorded time and version separately from the guide and current next step. Use plain language and text labels for status. | Revisit a saved notice after moving to a later step. It still says what actually happened. |
| Small screens and keyboard | Reflow queues, guidance and actions rather than hiding controls. Use a single main landmark and visible focus; support reduced motion. | Try a mobile width, 200% text enlargement, forced colors, and a keyboard-only handoff. |
| Negative states | Distinguish sign-in, missing scope, unavailable access, empty queues, pending role, rejection and canceled/withdrawn permission. | Confirm that no such state invents a filing or benefits outcome. |

These choices follow [USWDS step indicator guidance](https://designsystem.digital.gov/components/step-indicator/),
[WCAG 2.2](https://www.w3.org/TR/WCAG22/) and the distinction between intake and
quality review in [IRS Publication 5166](https://www.irs.gov/pub/irs-pdf/p5166.pdf).
The prototype's form order, legal statements and source notes must be checked
against applicable primary authority before use with real returns.

## Notices as code and service evidence

The in-app **Practice guide, roles and sources** uses the same step definitions
as the workflow. It explains roles and limits without creating records. The
**Notices on this record** view uses persisted notice snapshots written in the
same transaction as each test state change. An acceptance notice cannot be
produced by preparation, signing, submission or rejection. Notices are for the
in-app test journey, not legally served notices or external receipts.

| Notice family | Trigger and audience | What it does not mean |
| --- | --- | --- |
| Practice saved, intake received, intake returned | A saved start, a confirmed intake, or a preparer returns intake; owner and authorized test team when applicable | No e-file or external request |
| Prepared, correction needed, ready for signature | Preparation or independent review; owner/test team | No refund, eligibility, or official signing |
| Signature, stopped | Resident explicitly confirms the local action; test owner/test team as applicable | No Form 8879 or signed return |
| Submission, rejected acknowledgment, accepted acknowledgment | Test coordinator records the applicable step; owner/test team | No IRS transmission or receipt |
| Screening permission, expiry, withdrawal, result | Separate case-specific consent and valid signed referral; resident only | No application, eligibility determination or notice of benefits |

Keep a stable action key and bump the notice version when wording or terms
change. Do not rewrite old notices. A production notice needs a source and
effective dates where applicable, reviewed language and accessibility, clear
audience, delivery evidence if legally required, and a correction path. Do not
infer delivery from in-app publication. Refer to
[VITA-to-benefits screening](../vita-benefit-screening.md) for the unchanged
consent and dated federal/jurisdiction policy boundaries.

## Why this is more than graphic design

The combination is a blueprint for implementation, staff training, and service
research: teams can rehearse handoffs, count where records wait, check which role
has permission to act, and investigate contradictory status wording. A reusable
review checklist lets product designers, developers and policy staff agree on
evidence for a change. A future workflow can share those patterns without
copying VITA's tax rules, permissions, deadlines or notices across programs.

## Sources used to improve the working journey

| Evidence | What to reuse, and where it stops |
| --- | --- |
| [Miro quality review queue](https://miro.com/app/board/uXjVERQigKQ=/?moveToWidget=3458764689592349102), the original screen 9, and `jawn_vita_efile_diy` review queue and state machine in `jawnarch` | Keep approval, corrections and further review distinct. The new checklist rehearses only the fictional intake fields; it does not stand in for the full checklist in [IRS Publication 4012](https://www.irs.gov/pub/irs-pdf/p4012.pdf). |
| [IRS Publication 5166](https://www.irs.gov/pub/irs-pdf/p5166.pdf), [Publication 5838](https://www.irs.gov/pub/irs-pdf/p5838.pdf), and [26 CFR § 301.7216-3](https://www.ecfr.gov/current/title-26/section-301.7216-3) | Treat independent review and correction before signing separately from consent to disclose. The live disclosure requirements need separate legal and operating review; a test checkbox does not establish that a real disclosure would comply. |
| [Vermont integrated eligibility procurement](https://bgs.vermont.gov/curator/vermont-integrated-eligibility-system-vt-ies), [Digital Government Hub state IEE research](https://digitalgovernmenthub.org/publications/implementing-benefits-eligibility-enrollment-systems-key-context/), and [Better Government Lab's burden scale](https://www.bettergovernmentlab.org/projects/burden-scale) | Check the resident's next step after screening, how much data the resident has to reenter, and their ability to return to the service. The directory is a navigation handoff, not evidence of enrollment or procurement compliance. |
| [Code for America's `vita-min`](https://github.com/codeforamerica/vita-min) and [IRS Direct File source](https://github.com/IRS-Public/direct-file) | These are separate reference implementations for assisted operations, interview questions, calculation explanations, and authority status. Their code and interfaces were not imported; their presence does not establish a live connection for JAWN. |

See the [portfolio evidence ledger](../research/portfolio-evidence-ledger.md)
and [comparison map](../research/state-service-wayfinding.md#feature-by-feature-reuse-evidence)
for sibling eligibility, income verification, and QC evidence. The local
generated examples for resident renewal, notices, and VITA are snapshots, not
proof that all those features share the same runtime.
