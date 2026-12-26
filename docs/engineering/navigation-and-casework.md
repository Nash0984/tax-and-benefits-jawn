# Navigation and casework

Verified against the running development app on 2026-11-17. This is an
implementation and verification map, not a claim of national policy completeness,
authority connectivity, legal approval or accessibility certification.

The current public entry behavior and the inventory of local design references
are recorded in [Public entry and existing design audit](design-and-entry-audit.md).
See [State service navigation and competitive evidence](../research/state-service-wayfinding.md)
for the consolidated resident, partner, staff, referral, and tax/VITA findings.

## Maintained destinations

`config/ui-screens.json` inventories the public, guarded and authentication
entries. `public/navigationDestinations.js` governs shared navigation and entry
actions. Backend authorization remains authoritative.

### Common interface names

Use plain, task-specific labels consistently across pages, menus, buttons,
accessibility names, invitations, and error messages. Do not call user-facing
areas “workspaces.” Residents see **Your applications** and **Your account**;
public agency entry is **Agency services**; caseworkers use **Case queue** or
**Program cases**; support staff use **Support tools** and **Support settings**;
platform owners manage **Agency access** and **Platform owner controls**.
Keep agency administrators, platform administrators, and platform owners distinct.
Internal routes, CSS identifiers, audit event codes, and stored status values may
retain legacy names for compatibility, but must be translated into clear labels
when displayed. Historical records must not be rewritten just to change wording.

| Audience | Entry and work | Prerequisite and completion path |
| --- | --- | --- |
| Neutral visitor | `/`, `/programs/` | No agency chosen by default. Discovery filters change only the displayed catalog, never record access. Public sources: `/rules.html`, `/jurisdiction-rules.html`. |
| Agency customer | `/sign-in`, `/sign-up`, `/staff-access` | Clerk establishes identity; an active agency grant establishes staff access. `/setup.html` reports that owner setup is unavailable until agency provisioning is supported. |
| Applicant | `/apply.html` | Application number and access code; income-source consent, evidence, review and status remain program-specific. |
| Program applicant | `/program-cases.html?applicant=1` | Existing person sign-in; save and resume program-specific renewal/change drafts, attach evidence, file for staff review, respond to requests, inspect reviewed notices and retained history, and request agency review. |
| Consenting person | `/consent.html` | Person-specific access; grant/revoke partner consent. No automatic cross-program reuse. |
| Partner | `/partner.html` | Registered partner identity, signed evidence and applicable consent; receipt means evidence received for staff review, not accepted eligibility or authority filing. |
| Caseworker/reviewer | `/caseworker.html`, `/program-cases.html`, `/review.html` | Agency staff grant; income review, source-bound program checks, renewal/change queues, evidence review, information requests, signed partner review and explicit human determinations. |
| All agency staff | `/rule-changes.html` | Agency staff grant; read what changed in the rules for the agency's jurisdiction, when it starts, why, and the source. It changes no case. |
| Support staff | `/support.html` | Agency staff grant; existing queues, contacts, appointments, referrals and follow-up, with a direct path to program renewal/change casework. Administrative controls remain guarded. |
| Agency administrator | `/staff-management.html`, `/agency-branding.html`, `/policy-admin.html`, `/program-policy.html`, `/ai-provider-settings.html` | Admin grant; staff invitations, versioned agency identity, tested/versioned policy and model routing. Agency ownership is not platform ownership. |
| Platform owner | `/platform-owner.html` | Separate platform grant; workspace access, communications, rule/source registries and access history. Agency entry remains explicitly audited and time-limited. |

The public directory and shared navigation retain paths to specialist work;
restricted staff destinations are not the resident's primary actions. The selected
agency is shown before tasks instead of repeating the chooser. Explicit agency
change remains available for public discovery, not as a permission grant.

Residents can use the existing Clerk account at `/resident` and explicitly link
individual cases using one-time proof. A resident account does not grant staff
access, link every record belonging to a person, or merge evidence across programs.
Legacy application-number and person-code entry remains available. The public
landing page offers discovery before sign-in; `/staff-auth.html` retains explicit
workspace selection, separate from the platform-owner console.

The public return-to-case choice distinguishes the resident-account route from
direct agency-issued program-case sign-in. Account linking requires one-time
proof for each record: an application number and code for an income application,
or a case ID, person ID, and code for a program case. Direct program-case sign-in
uses the person ID and one-time code; residents must select the issuing agency
when agency context has not already been selected. These are explanations of
existing entry requirements, not broader account access.

## Case lifecycle contract

- `state` retains the existing storage/API contract. `workflowState` supplies the
  user-facing lifecycle: draft, filed, awaiting information, ready for review,
  under review, determined or forwarded.
- Filing records an immutable local snapshot and receipt. It does not require an
  eligibility approval or completed staff policy inputs. The existing attestation
  API remains compatible; the explicit applicant action is `/file`.
- Information requests identify requested items, responsible party and optional
  due date. Deadlines are supplied under program policy, never inferred.
- Staff see **Information already on file** before they can send a request, in
  every program. `src/programs/informationOnFile.js` lists each household fact
  with its value, source, date and status (verified, reported or not on file).
  It reads this case only: using another program's records needs the agency's own
  authorization. `program_case_fact_history` keeps who recorded each value and
  when; values saved before that table existed show "Source not recorded".
- Asking a household again for a verified fact needs a reason: incomplete,
  inaccurate, inconsistent or outdated. Those are the words of
  [7 CFR § 273.2(f)(8)(i)](https://www.ecfr.gov/current/title-7/section-273.2),
  used for every program; the Medicaid limit on asking is
  [42 CFR § 435.952(c)](https://www.ecfr.gov/current/title-42/section-435.952).
  The request keeps a record, without amounts, of what was on file when it was sent.
- **Emergency orders** (`/program-cases.html#emergency-orders`) records an order
  once and moves due dates on open renewals, change reports, information requests
  and dates to ask for a review. `src/programs/programEmergencyOrders.js` holds the
  rules. A date never moves earlier; `program_due_date_changes` keeps each earlier
  date with the order that moved it, and an approved notice is never rewritten.
  Due dates given while an order is in force move too. Ending an order stops new
  moves and leaves moved dates where they are.
- A SNAP date waits until the federal approval is recorded, because only the Food
  and Nutrition Service can waive a SNAP rule
  ([7 CFR § 272.3(c)](https://www.ecfr.gov/current/title-7/section-272.3)). A
  Medicaid review date more than 90 days after the notice waits too
  ([42 CFR § 431.221(d)](https://www.ecfr.gov/current/title-42/section-431.221)).
- An emergency order does not set an earliest filing date for backdated claims.
  No program case here uses a claim filing date, and the unemployment rules in the
  library have no case checks. Add it with the first program that needs it.
- Saving facts does not silently answer a request. An explicit response remains
  recorded separately and requires a fresh evaluation before determination.
- Requests are not denials. Existing request-shaped decisions are retained as
  history and projected as pending work by an idempotent additive migration.
- Final determinations remain human-controlled, require current evaluation
  evidence, and retain manual-review and pending-partner-evidence gates.
- Approved packet forwarding remains separate from filing. Development adapter
  receipts explicitly are not an external authority's acceptance.
- Program decision notices use immutable drafts, submission, and a different
  agency staff member's approval. Approval automatically publishes the revision
  to the linked resident account in the same database transaction; there is no
  second release button or legal-paperwork flag for account publication.
  Publication evidence is distinct from approval and the resident's viewed receipt. It does not send email,
  text, paper mail, or an authority filing, and it does not establish legally
  effective service or calculate appeal dates.
- Before approving a notice, the reviewer checks each part it must have. The
  list depends on the program and on whether it is an approval or a denial
  (`src/programs/noticeChecklist.js`), and names the federal rule for each part.
  A program with no federal list on file gets a general one that says so. A
  denial with no recorded appeal date adds one more part. The app does not judge
  the text; it records which parts the reviewer checked, with the words shown.
- Someone who already had benefits (an earlier approval on the case, or a
  renewal) is asked in the review request whether they want them to continue
  (`src/programs/continuedBenefits.js`). The answer is saved with the request's
  evidence and shown to staff with the program's rule. No answer counts as yes
  for SNAP only (7 CFR 273.15(k)(1)). The app never holds or restarts a benefit,
  and no text on the page says that benefits will continue.
- A resident review request snapshots the linked notice revision, program case
  facts, policy scope, and decision evidence. Staff can request information and
  prepare a local authority handoff; neither action files with an authority,
  schedules a hearing, or records a hearing outcome. Human agency/legal review
  remains necessary before real use.
- Existing decisions, proofs, source/input hashes, filings and forwarding receipts
  remain retained after corrections. Applicant responses cannot change staff
  policy parameters or access another person's case.
- Renewal and change reports are separate, versioned events under one existing
  program case and person identity. They do not copy facts or evidence between
  programs, overwrite prior determinations, create eligibility decisions, or
  transmit anything to an authority.
- Medicaid cases also support an agency-initiated, evidence-first ex parte
  renewal review aligned with [42 CFR § 435.916](https://www.ecfr.gov/current/title-42/section-435.916)
  via `medicaid.renewal.ex-parte-sufficiency`. Authorized staff record
  case-scoped fact provenance (source, scope, date, verification status, and
  reliability) for MAGI or non-MAGI pathways before requesting resident
  information. Non-MAGI group choices and fact fields come from effective-dated
  shared-rule records resolved in the case jurisdiction, including separate
  state and city scopes. The current verified rules cover SSI-based status
  under [42 CFR § 435.120](https://www.ecfr.gov/current/title-42/section-435.120)
  and medically needy status under
  [42 CFR § 435.301](https://www.ecfr.gov/current/title-42/section-435.301).
  They require current reliable case evidence and do not assume every state
  uses the same eligibility option. An inherited broader-scope rule alone does
  not establish state or city sufficiency; those cases route to staff until an
  exact-jurisdiction rule exists. Resource limits, disability redeterminations,
  level-of-care criteria, and any other unencoded state or local requirements
  remain with staff. Sufficient verified information produces a review-ready
  record for authorized staff to make a separate eligibility decision; missing,
  conflicting, stale, or unsupported criteria route to staff review with a
  focused request for only needed information and never become an adverse
  decision. Approved renewals can use the existing resident-account notice flow
  with accessible language, the decision basis, and inaccuracy-correction
  instructions (in-app access only, not postal or external legal service).
  Agency renewal operations reporting computes measured counts, explicit
  denominators, and elapsed processing times from recorded events without
  projected savings or inferred staffing hours.
- Applicants may resume drafts, report effective dates and editable facts, and
  attach PDF/JPEG/PNG evidence. Development evidence files are synthetic-only
  and operationally deleted after seven days; this is not a legal retention
  schedule or approval to accept real records.
- Staff can review evidence, request corrections, run a fresh source-encoded
  check over this program's current facts plus the report, and mark
  administrative processing complete. The check is explicitly not a final
  eligibility determination.
- Administrators configure effective-dated due dates for one exact source
  package, with a required HTTPS source, citation, and excerpt. New reports
  retain that exact source snapshot; absent or expired settings are not
  replaced by guessed deadlines.

New request text, dates, facts, versions and identifiers are untrusted. They are
allow-list/type/length validated, stored with parameterized queries and rendered
with DOM text nodes. Audit events retain identifiers and content hashes, not
report narratives, staff notes or file bodies. File reads require the existing
staff or person session and remain within the current agency store.

## Checks and evidence

The reachability check finds 18 HTML entries, 48 JavaScript modules and 270
renderer candidates. Renderer functions are not 270 independently usable screens.
There are no disconnected modules or missing local scripts. The local password
sign-in/setup HTML remains deliberately shadowed in Clerk mode. Original
`project/*.dc.html` prototypes and brand-review HTML are not running application
screens.

The persistent-account browser harness was removed with the account and case
generators. The current automated role and workflow checks use isolated test
databases; they do not prove a live Clerk sign-in. The program-case queue
collapses after selection on narrow screens. Source selection has a text filter
without removing any packages.

Live screenshots are generated under the ignored `generated-artifacts/` directory;
they are not source files or permanent verification of a changing deployment.
The captured views were inspected, not merely generated. The one-time applicant
code is refreshed after consumption. If re-running after an older code expired,
hydrate that development agency before the check.

Owner-console authentication was **not** exercised as a real person. This repair
does not impersonate the real owner or provision another platform owner merely
to take a screenshot. Signed partner submission and consent authorization have
API regression coverage; the browser run checks those public surfaces, not a new
signed partner submission. No live communications or official submissions ran.

The complete test suite passed with `npm test -- --test-concurrency=2` (457 tests).
The solver-inclusive program-case suite also completed; its exhaustive package
proof test exceeds the earlier 120-second command limit. The old timeout was not
evidence that the solver or application was broken. Runtime/development dependency
audit reported no advisories. No dependencies were added.

## Sibling functionality, not silently imported functionality

GitHub inspection confirmed these maintained JAWNarch source families at revision
`a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89`:

- `artifacts/jawn-benefits-portal/source/pages/applicant/RecertificationFlow.tsx`,
  `ChangeReportForm.tsx`, `FairHearingRequest.tsx`, `MyAppeals.tsx`, and citizen
  `NoticeVault.tsx`.
- `artifacts/jawn-iee/source/api/routes/changeReport.routes.ts`,
  `exParteRenewal.routes.ts`, `fairHearing.routes.ts` and
  `noticeGeneration.routes.ts`.

The inspected routes depend on sibling case services, role hierarchies,
execution-context/tenant guards, schema/database models, notice services and
policy/deadline contracts. The recertification page also depends on its document
upload, program deadlines, query and UI layers. They are credible reuse
candidates, not drop-in routes for this application's SQLite/authorization model.
Commentary and generated API annotations can conflict with actual guards; source
must be verified independently before transfer.

For this feature, the applicant renewal page was checked for its case-selection,
reported-facts, document-upload and review steps; it uses a sibling-specific
client API and program-deadline helper. The change-report page captures a typed
category, effective date, description and documents. The IEE change-report
router uses its actual `eligibility_worker` guard and delegates to its own case
service. The ex-parte router applies authentication, staff, execution-context
and eligibility-worker middleware despite contradictory generated `@apiDoc`
annotations, and its service exposes automatic renewal outcomes. Those service,
role, database, deadline and execution-context contracts are not portable to
this SQLite/person-session model. The adaptation reuses the useful
applicant/staff steps but does not copy ex-parte automation or sibling deadline
claims; this app requires admins to record sourced, program-package-specific
due dates instead.

This app provides support follow-up and a reviewable, database-backed notice and
appeal-request workflow, including automatic in-app publication to the linked
resident account. In-app availability is not a legally delivered notice, an
external communication, a complete hearings subsystem, or compliance
certification. No email, text, postal notice, or authority filing is sent.

Real-product reference points: [BenefitsCal](https://benefitscal.com/) advertises
electronic notices within its benefits account. [ACCESS HRA's official FAQ](https://www.nyc.gov/site/hra/help/access-hra-frequently-asked-questions.page)
describes linked cases, case-home summaries, next actions and an E-notices area.
It also distinguishes online notices from notices sent only by mail. These are
resident-experience anchors, not evidence about those products' private backend
approval rules or a reason to copy a jurisdiction-specific legal deadline.
Agency and legal review is required before real use.

## External references consulted for this feature

Checked 2026-11-17:

- [42 CFR § 435.916](https://www.ecfr.gov/current/title-42/section-435.916)
  covers periodic Medicaid eligibility renewal.
- [7 CFR § 273.12](https://www.ecfr.gov/current/title-7/section-273.12) and
  [§ 273.14](https://www.ecfr.gov/current/title-7/section-273.14) cover SNAP
  reporting requirements and recertification.
- USWDS [form-control accessibility guidance](https://designsystem.digital.gov/components/form-controls/)
  and [progressing through complex forms](https://designsystem.digital.gov/patterns/complete-a-complex-form/progress-easily)
  inform labeled fields, visible requirements, save/resume and narrow-screen
  form behavior.

These are reference points, not a complete legal analysis or a claim that one
deadline applies across programs. The app records the exact chosen authority
citation, excerpt, URL, and effective range with the package-specific setting;
an authorized operator must verify the correct program/jurisdiction source
before using a value. No deadline, ex-parte process, notice, hearing, or final
eligibility outcome was inferred from these general references.

The app now has a working synthetic renewal/change lifecycle, but it does not
claim legally delivered notices, hearings, or an external authority submission.
Those distinct capabilities require their own verified policy and authorized
integration work.

The historical design review likewise remains bounded: the local archive has 25
actual HTML bodies and additional named component sheets without their bodies.
No exhaustive external Figma/Drive/Miro review or new brand approval is claimed.
