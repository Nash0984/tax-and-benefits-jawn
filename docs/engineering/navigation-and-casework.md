# Navigation and casework

Verified against the running development app on 2026-11-17. This is an
implementation and verification map, not a claim of national policy completeness,
authority connectivity, legal approval or accessibility certification.

## Maintained destinations

`config/ui-screens.json` inventories the public, guarded and authentication
entries. `public/navigationDestinations.js` governs shared navigation and entry
actions. Backend authorization remains authoritative.

| Audience | Entry and work | Prerequisite and completion path |
| --- | --- | --- |
| Neutral visitor | `/`, `/programs/` | No agency chosen by default. Discovery filters change only the displayed catalog, never record access. Public sources: `/rules.html`, `/jurisdiction-rules.html`. |
| Agency customer | `/sign-in`, `/sign-up`, `/staff-access` | Clerk establishes identity; an active agency grant establishes staff access. `/setup.html` is the guarded first-agency-owner route, not a general role. |
| Applicant | `/apply.html` | Application number and access code; income-source consent, evidence, review and status remain program-specific. |
| Program applicant | `/program-cases.html?applicant=1` | Person ID and one-time code; save reported facts, file for review, respond to information requests, inspect outcomes and receipts. |
| Consenting person | `/consent.html` | Person-specific access; grant/revoke partner consent. No automatic cross-program reuse. |
| Partner | `/partner.html` | Registered partner identity, signed evidence and applicable consent; receipt means evidence received for staff review, not accepted eligibility or authority filing. |
| Caseworker/reviewer | `/caseworker.html`, `/program-cases.html`, `/review.html` | Agency staff grant; income review, source-bound program checks, information requests, signed partner review and explicit human determinations. |
| Support staff | `/support.html` | Agency staff grant; existing queues, contacts, appointments, referrals, handoffs and follow-up. Administrative controls remain guarded. |
| Agency administrator | `/staff-management.html`, `/policy-admin.html`, `/program-policy.html`, `/ai-provider-settings.html` | Admin grant; staff invitations, tested/versioned policy and model routing. Agency ownership is not platform ownership. |
| Platform owner | `/platform-owner.html` | Separate platform grant; workspace access, communications, rule/source registries and access history. Agency entry remains explicitly audited and time-limited. |

The public directory and shared navigation retain paths to specialist work;
restricted staff destinations are not the resident's primary actions. The selected
agency is shown before tasks instead of repeating the chooser. Explicit agency
change remains available for public discovery, not as a permission grant.

These are **not one universal resident account**: the existing application and
person access mechanisms remain separate. A permanent resident identity and secure
case-linking process have not been invented by this repair. The owner explicitly
requires a persistent resident account comparable to IEE/Direct File/TurboTax
account experiences. That is a required next build, not a capability already
delivered by these access-code paths.

## Case lifecycle contract

- `state` retains the existing storage/API contract. `workflowState` supplies the
  user-facing lifecycle: draft, filed, awaiting information, ready for review,
  under review, determined or forwarded.
- Filing records an immutable local snapshot and receipt. It does not require an
  eligibility approval or completed staff policy inputs. The existing attestation
  API remains compatible; the explicit applicant action is `/file`.
- Information requests identify requested items, responsible party and optional
  due date. Deadlines are supplied under program policy, never inferred.
- Saving facts does not silently answer a request. An explicit response remains
  recorded separately and requires a fresh evaluation before determination.
- Requests are not denials. Existing request-shaped decisions are retained as
  history and projected as pending work by an idempotent additive migration.
- Final determinations remain human-controlled, require current evaluation
  evidence, and retain manual-review and pending-partner-evidence gates.
- Approved packet forwarding remains separate from filing. Development adapter
  receipts explicitly are not an external authority's acceptance.
- Existing decisions, proofs, source/input hashes, filings and forwarding receipts
  remain retained after corrections. Applicant responses cannot change staff
  policy parameters or access another person's case.

New request text, dates, facts, versions and identifiers are untrusted. They are
allow-list/type/length validated, stored with parameterized queries and rendered
with DOM text nodes. Audit events retain identifiers and content hashes, not note
bodies. No new sensitive identifiers, model calls, secrets or dependencies were added.

## Checks and evidence

The reachability check finds 18 HTML entries, 48 JavaScript modules and 270
renderer candidates. Renderer functions are not 270 independently usable screens.
There are no disconnected modules or missing local scripts. The local password
sign-in/setup HTML remains deliberately shadowed in Clerk mode. Original
`project/*.dc.html` prototypes and brand-review HTML are not running application
screens.

The real-account browser check is
`scripts/check-hydrated-development-browser.mjs`, with reusable journeys in
`scripts/browser/workflowJourneys.js`. It uses actual provisioned Clerk identities,
the running database and ordinary person/application access-code authentication,
not fixture screens. It covers caseworker, administrator, agency owner, applicant,
information-request/response handoff, public partner/consent surfaces, directory
reload/back/forward, role navigation, keyboard menus and 390/768/1280px layouts.
The program-case queue collapses after selection on narrow screens. Source
selection has a text filter without removing any packages.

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

This app already provides support follow-up and a guarded notice placeholder,
not a complete recertification, legally delivered notice or hearings subsystem.
Those portfolio capabilities have not been described as absent everywhere or
silently claimed integrated here. Their deliberate adaptation is separate scope.

The historical design review likewise remains bounded: the local archive has 25
actual HTML bodies and additional named component sheets without their bodies.
No exhaustive external Figma/Drive/Miro review or new brand approval is claimed.
