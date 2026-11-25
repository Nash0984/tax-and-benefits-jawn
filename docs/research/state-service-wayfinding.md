# JAWN: State service navigation and competitive evidence

November 19, 2026 · Consolidated brief · Development preview, not a release assessment

## Resident application in the development preview

Choose an enabled test agency after sign-in, open **Your applications**,
and set up the agency account if needed. **Apply for benefits** reuses the sequence and
selected answer definitions from `jawnarch`'s `jawn_benefits_portal` multi-benefit interview
at revision `a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89`. It is an application people can
fill in, save, resume, review, and sign with fictional information—not a change to the
public program directory. The receiving agency comes from the existing session, not a
state or agency supplied by the form. The county and town are reported answers, not an
address-derived jurisdiction determination.

The existing case workflow receives separate, signed program filings in one local
transaction. Opening review sends nothing. An interrupted submission can be retried
without creating duplicate cases. Staff and the linked resident see the filed answers;
the receipt records local intake only. It is not a state submission, agency acceptance,
eligibility decision, paid benefit, or tax filing. Government adapters, real client data,
official form coverage, and initial document upload are not enabled by this port.

Alongside the original Pennsylvania and California interviews, Delaware, the District of
Columbia, Virginia, Washington, and Oregon support local SNAP test filing and staff review.
Washington calls the program Basic Food. The form names the responsible public agency and
links to its official program separately without sharing answers. Staff can review the
signed filing, request missing information, and compare reported gross income separately
against the federal regular standard and the jurisdiction's published standard. Each case
keeps both dated source versions and their content hashes from the filing date. It cannot
produce an eligibility determination or forward an application. [Published source versions
and limits](snap-interview-sources.md) distinguish these workflows from directory listings
and incomplete research leads.

**Find free tax preparation** opens the official IRS locator separately. That link sends
no answers, tax year, account, or agency data. Provisioned test residents can separately
give permission to try a benefit screening in this app. The [test referral workflow](../vita-benefit-screening.md)
adapts the signed `jawn_vita_efile_diy` sender and `jawn_iee` receiver; it does not connect
to live VITA sites or official filing systems. Neither action books an appointment.

## What a state buys

JAWN is intended to compete for state service delivery and administration
contracts, not just to publish a directory or demonstrate a benefits idea.
It must help residents find, start, and return to the right service and help
staff, partners, and volunteers finish their part of the work. The portfolio
spans eligibility and enrollment, intake and evidence, renewals and changes,
notices and appeals, support and referrals, quality control, local tax relief,
income tax preparation and filing, and Volunteer Income Tax Assistance (VITA).
These services can share a front door and a navigation pattern without sharing
case records, tax documents, permissions, legal rules, or outcomes by default.

The competitive proposition is a white-label system a state can operate and
maintain: agency-controlled identity, explicit and testable permissions,
versioned rules-as-code that agency subject-matter experts can inspect, clear
responsibility at each handoff, and records that explain what happened. Domain
expertise in benefits, tax, and administration informs the workflow and the
rules. For a buyer, the proof is a jurisdiction-specific, end-to-end job
completed with less re-entry or reconstruction than its existing process,
without weakening correctness, accessibility, auditability, or service
continuity. No procurement win, production readiness, or competitor superiority
is established by this brief.

The repository's report and design-output sources, generated files, and
verification limits are cataloged in the
[design artifact inventory](../engineering/design-artifact-inventory.md).

The ambition is for JAWN to compete with the identified state-program,
eligibility, constituent-service, verification and tax products, and ultimately
to do those jobs better on validated outcomes. The commercial report's
agency-controlled-overlay option is one possible entry contract, not a ceiling
on the product or a retreat from competing with complete systems. Modular
adoption can fit state procurement while keeping the destination a coherent,
maintainable state-service platform. The destination does not imply that current
code has proved replacement-scale parity.

## Earlier work, now in one place

| Previous work | What to reuse |
| --- | --- |
| [Competitive landscape, November 11](../../scripts/competitive-analysis-data.mjs) and [commercial reassessment](../../scripts/reports/commercial-strategy.mjs) | Cúram and Deloitte HHS NextGen benchmark integrated eligibility and state operations; Conduent, Maximus, and Vimo benchmark constituent service, contact-center operations, and Medicaid/community entry. TaxSlayer Pro benchmarks preparing, signing, transmitting, and tracking returns. Truv and Truework benchmark source-connected verification; PolicyEngine benchmarks transparent policy calculation. Compare the job a state procures, including the incumbent/manual route, not the total number of features. |
| [JAWN interaction assessment](jawn-product-interaction-assessment.md) and [connected service plan](connected-benefits-experience-plan.md) | Reuse the resident-to-worker journey, explicit authority handoffs, actions near the case, and federal/state/local separation. The earlier interaction assessment is historical; the route table below reflects the current checkout. |
| [Portfolio capability map](portfolio-capability-map.md), [evidence ledger](portfolio-evidence-ledger.md), and [VITA operations case study](solo-developer-portfolio-report.md#4-vita-tax-operations-application) | The existing portfolio records VITA intake, preparation, consent/signature, independent review, transmission and exception handling, and site/volunteer administration. It also records distinct integrated eligibility and quality-control work. Reuse that evidence; do not count sibling features as running here. This preview has a VITA catalog family and distinct tax-credit/local relief scope, not a full return preparation and filing journey. |
| [Current navigation and casework map](../engineering/navigation-and-casework.md) and [public entry/design audit](../engineering/design-and-entry-audit.md) | Preserve named destinations, the public route split, agency routing, and the difference between application, review, determination, and authority acceptance. |
| [Commercial readiness report source](../../scripts/reports/commercial-report.mjs) and [competitive strategy](../../scripts/reports/commercial-strategy.mjs) | The current position is a state-procurement ambition backed by real, bounded implementations. A fair competitive claim must compare the same buyer job with a state's incumbent workflow and measure completion, quality, staff effort, integration cost, and support. Do not confuse technical sophistication with procurement readiness or claim nationwide parity from portfolio breadth. |

## Software assembly map

Use this table before rebuilding a capability or claiming the complete state
platform already runs here. “Here” means the application in this repository;
“portfolio” means inspectable work documented in separate repositories or
artifacts. A portfolio link is a reuse lead, not an imported dependency or a
live route. Additions should extend the named module boundary and its tests,
not merge all program data and rules into one shared case.

| State-product capability | Running code here and verification anchors | Portfolio material / remaining assembly boundary |
| --- | --- | --- |
| **White-label, agency identity and tenant boundary** | `src/tenancy/`, `src/server/`, `public/agencyBranding*`, `public/shared.js`; `tests/agencyIsolation.test.js`, `tests/agencyBranding.test.js` | Connect deployed agency domains, approved identity and operating responsibilities without changing which tenant a record belongs to. A logo/theme is not a production tenant setup. |
| **National and local service discovery** | `public/home.html`, `public/programs/index.html`, `public/programs/programs.js`, `src/programs/programFamilies.js`; `tests/programDirectory.test.js`, `tests/programSourceCoverage.test.js` | Covers families and researched local listings, including VITA and property-tax/utility/local services. A listing is not a complete screened, filed, adjudicated, referred or authority-connected service. Preserve federal/state/Tribal/county/local ownership. |
| **Resident identity and return** | `frontend/ResidentWorkspace.jsx`, `src/resident/residentAccounts.js`, `src/server/routes/residentRoutes.js`; `tests/residentAccounts.test.js` | Link individual records only after their own current agency proof. Continue separate program identities, histories and evidence until an authorized cross-program contract exists. A shared account is not a merged household file. Automated tests use isolated databases; live Clerk sign-in is not verified by them. |
| **Benefit and income evidence workflows** | `public/apply.js`, `public/program-cases.js`, `public/program-case-detail.js`, `public/program-case-lifecycle.js`, `public/program-case-renewals.js`, `src/programs/`; `tests/programCases.test.js`, `tests/programCaseLifecycle.test.js`, `tests/programCaseRenewals.test.js`, `tests/roleWorkflows.test.js` | The income workflow is SNAP-scoped. Program intake, requests, renewal, human review and local receipts have a real foundation. Connect each state authority, evidence source, notice, appeal and external status only through an approved program/jurisdiction contract and its own tests. |
| **Resident consent and organization evidence** | `public/consent.js`, `public/partner.js`, `public/program-partner-submit.js`, `public/review.js`, `src/partners/`; `tests/personConsent.test.js`, `tests/roleWorkflows.test.js`, `tests/partnerPortal.test.js`, `tests/partnerReview.test.js`, `tests/partnerEvaluations.test.js` | Do not collapse family navigators, authorized representatives, employers, providers and signed-data organizations into one role. Partner evidence and resident consent never substitute for legal authority to sign, file, or appeal. |
| **Agency casework, contact center and supervisor work** | `public/caseworker.js`, `public/program-cases.js`, `public/review.js`, `public/support.js`, `src/support/`; `tests/roleWorkflows.test.js`, `tests/supportWorkspace.test.js`, `tests/partnerReview.test.js` | In-repo caseworker, reviewer, support and agency-admin paths exist; the support/contact-center exercise is practice-only. A distinct supervisor grant, team assignment/escalation, workload, or DAF-specific UI is not established in this repo. Do not grant these powers by renaming `admin`. |
| **Rules, policy governance and evidence of decisions** | `src/eligibility/`, `src/programs/`, `src/platform/ruleSourceCatalog.js`, `public/program-policy.js`, `public/policy-admin.js`, `public/platformOwner.js`; `tests/policyControl.test.js`, `tests/ieeAdapters.test.js`, `tests/programSourceCoverage.test.js`, `tests/platformRuleSourceRegistry.test.js` | Preserve cited source, jurisdiction, program, effective version, test outcome, responsible reviewer and activation history. The solver runs against encoded scope; it does not prove complete or legally correct national coverage, nor replace an agency's final authority. |
| **Agency and platform administration** | `public/staffManagement.js`, `public/agencyBrandingEditor.js`, `public/aiProviderSettings.js`, `public/platformOwner.js`; `tests/roleWorkflows.test.js`, `tests/agencyBranding.test.js`, `tests/aiProviderSettings.test.js`, `tests/platformRuleSourceRegistry.test.js` | Agency administration and platform ownership remain separate. Retain audited, time-limited exceptional access. Service health, hosting, support staffing, and state continuity are operating commitments, not established just by admin screens. |
| **Tax, full-return preparation and VITA filing** | Directory family and related tax-credit/local-tax paths: `src/programs/programFamilies.js`, `public/programs/`; this repo does not establish an integrated federal/state tax-return preparer and filer. | Prior VITA intake, return generation, consent, signatures, separate preparer/reviewer, queue, transmission, and site/volunteer operations are mapped in [the portfolio evidence ledger](portfolio-evidence-ledger.md) and [case study](solo-developer-portfolio-report.md#4-vita-tax-operations-application). Before any transfer, reconcile source, tax year and calculations, jurisdiction-specific forms, persistence, identity, filing authorization and authority test/acceptance. Keep preparer, independent reviewer and site coordinator distinct. |
| **Quality control and second-look review** | No in-repo QC product path is established by the current app map. | [Portfolio mapping](portfolio-capability-map.md) identifies distinct QC material in `qc_platform` and JAWNarch. Keep QC role, source, records, audit and evidence separate; verify ownership/interfaces and tested transfer before exposing the module in this service. |
| **External referrals, communications and authority handoffs** | Discovery labels selected official destinations; `public/support.js` and case lifecycle workflows retain practice/local status. `src/messaging/` governs existing communication boundaries. | Establish provider, contact consent, recipient, reliable delivery state, durable retries and support ownership before promising text, email, appointment, referral, e-filing, acknowledgment or refund status. Distinguish a partner receipt and a state-system receipt from official acceptance or a paid benefit. |

**Terminology note:** The checked first-party route registry and role inventory
do not define “DAF.” This audit therefore treats the requested DAF-facing pages
as first-party staff-facing caseworker, partner-review, support and
agency-administrator screens. A dedicated DAF product/role remains unverified;
identify its full name and system boundary before claiming it is covered.

### Feature-by-feature reuse evidence

Use the named products as a minimum comparison, not as a substitute for the
program and agency requirements. Scope each comparison by product edition,
filing year, workflow, and role. A source file, mounted endpoint, and verified
resident or staff workflow are different kinds of evidence.

| Benchmark and documented jobs | JAWN evidence checked | What is not yet established |
| --- | --- | --- |
| [TurboTax](https://turbotax.intuit.com/tax/software/features) and [IRS Direct File's 2025 media guide](https://www.irs.gov/pub/irs-access/p6035_accessible.pdf): guided preparation, input assistance, tax scope, filing and support | `jawn_vita_efile_diy` in `jawnarch` at `a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89` has a resident intake UI calling `/api/intake`, a calculator screen, and a MeF transmission service that requires a configured HTTPS endpoint. | Form-by-form calculation parity, import and autofill parity, complete federal/state filing, amendments, and live transmission or refund status are unresolved here. IRS Direct File is a historical feature reference, not a connection. |
| [TaxSlayer Pro reporting](https://support.taxslayerpro.com/hc/en-us/articles/360009299233-Web-Reports-Overview) and [GetYourRefund](https://www.getyourrefund.org/en/faq/about_getyourrefund/what_is_getyourrefund): site operations, assisted and self-filing, document exchange, return and acknowledgment tracking | `jawn_vita_efile_diy` site administration calls dashboard and operations endpoints; the donor's normal start uses a persistence-paused server. In `jawn_the_younger`, four real test identities exercised intake, independent review, confirmation, test rejection and retry, and recorded test acceptance. | The practice journey does not establish equivalent site reporting, document exchange, or operations at a participating agency. Verify the donor with its own storage and current authorization before connecting it. |
| [ACCESS HRA](https://www.nyc.gov/site/hra/help/access-hra-frequently-asked-questions.page): program discovery, application and evidence, interview action, notices, and ongoing benefits | `jawn_the_younger` mounts program-case notice, appeal, and renewal routes; `jawnarch` also has resident recertification, appeal, and notice screens with API calls. In the practice journey an accepted tax test record can produce a separate, consent-based `jawn_iee` screening result. | A screening is not an application or decision. The older `jawn_iee` benefit-opportunities route reads account-scoped recommendations and profiling records; this does not verify consent for their creation or authorize reconnecting that route. End-to-end authority status and every program/jurisdiction combination remain unverified. |

The eight visible GitHub repositories were searched with complete default-branch
trees; this is a source inventory, not a runtime test of all eight products.
Connected Drive also returned original documents, slides, spreadsheets and code
leads. Titles and counts are search evidence only. Use the
[portfolio evidence ledger](portfolio-evidence-ledger.md) for the underlying
source history before concluding that a feature is missing or creating it again.

### Build order for one coherent state offer

1. **Prove the foundation:** define and test contracts for agency/tenant,
   jurisdiction, program, provider/site, identity, role, data ownership,
   source/version and lifecycle status. Keep an explicitly selected service
   geography separate from the tenant that owns protected records.
2. **Make the front door useful:** route public discovery to a scoped local
   listing, provider appointment, benefit application, income task or tax/VITA
   option. Identify the actual authority and whether the next action stays
   inside this system. Keep return links bound to the same role and agency.
3. **Complete each record-keeping lane:** maintain resident-facing applications
   and code-based transition paths; keep SNAP, each additional benefit, local
   service and tax return under its distinct policy, evidence, retention and
   status contract. An integration card exposes only modules whose verified
   contract and responsible operator exist.
4. **Connect service work without pooling records:** provide consent-scoped
   referrals/partner evidence and durable feedback; give staff return-to-queue
   context; add a separately authorized supervisor role only after specifying
   assignment, escalation and audit rules. Preserve access denial and
   append-only histories.
5. **Govern what the agency can change:** connect branding, access, service
   setup, rules-as-code, test/effective versions, approvals and channels in
   task-focused screens. Keep shared platform operations and exceptional tenant
   access separate and auditable.
6. **Integrate advanced portfolio modules by contract:** bring in full VITA,
   verified QC, tax filing, identity/data-provider networks, text channels and
   live authority pathways only after the source version, legal/technical
   scope, owner, data boundary, interface, support path and failure behavior
   have been reviewed and exercised end to end. Never count a registry entry,
   adapter stub, sibling screen, public link or generated mock as an
   operational connection.
7. **Prove the state-specific proposition:** use a buyer-selected baseline and
   adjudicated scenarios. Measure completion, misrouting and recovery,
   determination reproducibility, repeat contacts, staff time, failure
   handling, accessibility, integration and ongoing support. Publish exact
   covered programs, jurisdictions, dates, authorities, statuses and exclusions
   for each evaluated service. This is how to establish whether JAWN outperforms
   the incumbent on a state job; competitor feature descriptions alone cannot
   establish a win.

### References that match the jobs

| Job and reference | Takeaway for JAWN |
| --- | --- |
| Resident returns to benefits: [NYC ACCESS HRA FAQs](https://www.nyc.gov/site/hra/help/access-hra-frequently-asked-questions.page), [BenefitsCal](https://benefitscal.com/), [Wisconsin ACCESS](https://access.wi.gov/s?language=en_US) | Account linking is a separate action from resuming a linked case. ACCESS HRA describes “My Applications,” saving and returning, and its NYC service boundary; BenefitsCal explains verification for linking; Wisconsin ACCESS surfaces renewal dates. Do not copy another service’s account requirements or record-sharing model. |
| Resident finds the responsible agency or provider: [MNbenefits](https://mnbenefits.mn.gov/), [PA 211 services](https://search.pa211.org/), [PA 211 VITA appointments](https://www.pa211.org/vita/) | Name the county, Tribal Nation, local provider, or other authority that will act and distinguish provider referral from application or appointment. PA 211 shows the connection from a general referral service to county-dependent VITA scheduling. Pennsylvania is an example, not the product boundary. |
| Taxpayer chooses a filing route: [GetYourRefund](https://www.getyourrefund.org/en), [MyFreeTaxes](https://myfreetaxes.com/), [IRS VITA/TCE](https://www.irs.gov/individuals/free-tax-return-preparation-for-qualifying-taxpayers), [IRS refund status](https://www.irs.gov/wheres-my-refund) | Distinguish “File your own taxes,” “Get help preparing your return,” “Find a local VITA site,” and later “Check refund status.” Show relevant tax year and federal/state/local scope. Getting advice, preparing, passing quality review, signing, transmitting, authority acceptance, and issuing a refund are different events. IRS requires a quality review before filing a VITA/TCE return; assistance can vary by site. |
| County eligibility worker and supervisor: [CalSAWS e-Applications job aid, pp. 2–4](https://www.calsaws.org/wp-content/uploads/2022/05/CIT-0128-22-JA-e-Applications.pdf#page=2); [Cúram Action View](https://www.merative.com/newsroom/c%C3%BAram-action-view-is-now-generally-available) | CalSAWS documents the search, application summary, source, and explicit person/case matching steps. Cúram’s vendor description puts application status, activity, and next actions in the same view; it is not a hands-on review of the private interface. Preserve the queue and case context without copying legacy layouts or assuming identical supervisor rights. |
| Partner or navigator: [CalSAWS partner guides](https://www.calsaws.org/benefitscal/) | Public guide index distinguishes organization access, dashboard work, and document upload. Use a separate, consent-scoped task name. A community navigator referral is not signed partner evidence; receiving evidence is not accepting it into a determination. |
| VITA intake, preparer, quality reviewer, and site coordinator: [United Way of Tucson’s GetYourRefund Hub training, slides 32–36](https://unitedwaytucson.org/wp-content/uploads/sites/2/2021/10/HUB_Training_2021.pdf#page=32), [TaxSlayer Pro Online guide, pp. 63–65 and 137–141](https://cashmd.org/wp-content/uploads/Pro-Online-Support-Guide.pdf#page=137), [IRS intake and quality review handbook](https://www.irs.gov/pub/irs-pdf/p5838.pdf) | The Hub training shows readiness and handoff states across intake, preparation, quality review, and filing. TaxSlayer documents permissions for client lists and review and shows return-status tag and client search controls. Treat these as training specimens, not verified current private interfaces or a mandate to copy custom tags. Separate reviewer authority, receipt, rejection, and return to the correct site/year queue. |

Context.dev helped locate primary material; the focused Lazyweb search returned
no matching flows. The staff sources above are public training or vendor
materials, not live accounts or an independent accessibility evaluation.

### Read-only source-code comparison for this navigation

Checked 25 November 2026. The current app's role and capability evidence remains
its `/api/session` response and route guards in `src/server/createServer.js`,
`src/server/routes/`, and `src/auth/staffProgramAccess.js`. The destination list
does not copy another product's role names.

- [`Nash0984/JAWNmono1` at `09aaa591140bddbbc02ff50018860e80388f34c42`](https://github.com/Nash0984/JAWNmono1/tree/09aaa591140bddbbc02ff50018860e80388f34c42):
  `portal/config/roles/pageRoles.ts` declares a different role set and
  `portal/components/auth/RoleGuard.tsx` gates page rendering in the client.
  These files are useful for comparing job labels, not proof of this app's
  server permissions or a reason to add those roles here.
- [`codeforamerica/vita-min` at `9e9023608a78898c90172fbe22cb18f9212e066a`](https://github.com/codeforamerica/vita-min/tree/9e9023608a78898c90172fbe22cb18f9212e066a):
  the README describes separate filer, state-filing, and volunteer-Hub
  experiences. `app/lib/ability.rb` applies role- and organization-scoped
  permissions. It is an active comparison source, not an integrated tax workflow
  in this app; no tax code or role set was transferred.
- [`codeforamerica/sebt-self-service-portal` at `de45ad3109e0346f3efa684f658f76b57f1900a1`](https://github.com/codeforamerica/sebt-self-service-portal/tree/de45ad3109e0346f3efa684f658f76b57f1900a1):
  `HouseholdController.cs` protects household reads with server authorization;
  `AllowedActionsResponse.cs` returns action availability separately. This
  supports keeping menu visibility separate from the authorization decision.
- `codeforamerica/shiba` and `codeforamerica/michigan-benefits` were marked
  archived by GitHub despite recent repository metadata. They were not treated
  as active product evidence. `codeforamerica/safety-net-blueprint` is an
  active contract project, not a running casework application.

### Primary-source role and work references

- USDA's FY 2027 [SNAP QC Handbook 310](https://www.fna.usda.gov/snap/qc/handbook310),
  § 153, states that a State must employ sufficient QC staff to perform all
  aspects of the performance reporting system and meet review requirements.
  This supports keeping QC work distinct; it does not prescribe a universal
  reviewer job title. The edition and change history are recorded in
  [SNAP QC state operations](snap-qc-state-operations.md#r02).
- New York DOH [RFP C043776](https://www.health.ny.gov/funding/rfp/c043776/rfp.pdf),
  §§ 3.2.1 and 3.2.3, pp. 13–15, distinguishes consumer-facing work from
  worker-facing work and names state and local delivery participants. This is
  evidence for that procurement's task language, not a source of roles or
  access rules for this app. Broader procurement findings are in
  [safety-net procurement and rules evidence](safety-net-procurement-and-rules-evidence.md).

## Current journey map

| Audience and job | Current location, context, and return cues | Gap and preferred return |
| --- | --- | --- |
| Public: `/` → `/programs/` → listing or official service | Home works before sign-in. Directory filters by jurisdiction and shows responsible authority and next step; desktop header marks its link current. Home offers “Explore programs” and the directory uses “Find programs and local services” as its heading. | Use one discovery name and distinguish **Browsing services in** from the record-owning agency. Returning from a listing should preserve search and location where possible. Do not render a catalog/source listing as an application, referral, or filing. |
| Public-to-protected: `/home.html?entry=choose-agency` → resident, access-code, partner, or staff destination | Agency chooser names the issuing agency and preserves the allowed requested destination. Keyboard activation of resident, program-case, income, and partner links put focus on the agency choice in preview. | Repeat the chosen task at the handoff; replace generic “Continue to agency” with the actual destination where possible. A return to public discovery should not silently change a record’s agency. |
| Resident: `/resident` → linked application → `/resident`; `/resident/account` → applications | Resident pages now show a task nav for applications, account settings, direct program-case access, and requested pay information. The current resident page is marked in that nav. | Keep the linked-case return visible and distinct from navigation to another task. The direct case and income links still require their separate server-issued access paths. |
| Direct resident access: `/program-cases.html?applicant=1`, `/apply.html`, `/consent.html` | Program cases ask for person ID and agency code. SNAP income review uses application number and code. Consent has a separate person entry. Applicant and staff case destinations use different query modes; the query alone does not select navigation permissions. | Match the link and page heading to the credential and task. Keep sign-out separate, and name the issuing agency and help path. Do not turn access codes into universal account credentials. |
| Community partner: `/partner.html` → signed evidence → receipt; staff `/review.html` | Partner staff sign in with an individual Clerk account linked to an approved partner organization. The organization’s signing key is a separate evidence-authentication control. Staff review remains separately authorized. | Keep the account, organization membership, and signing key distinct. Show the submitting partner only its organization’s permitted tasks; do not promise saved drafts unless the app persists them. |
| Caseworker: `/staff-auth.html` → `/caseworker.html`, `/program-cases.html`, `/review.html`, `/support.html` | Shared navigation is grouped by work. The signed-in staff role, assigned program codes, and server-computed QC capabilities control staff links; the case and applicant modes remain separate. | Keep program, case, and current queue visible when opening a record. Preserve valid filters, position, and focus on return. A `Home` link is not a reliable queue return. |
| Agency administrator and platform owner | Agency administration appears for the server-verified administrator role. The owner console appears only when the server session identifies a platform owner; opening its URL is not a grant. | Keep agency administration distinct from platform access. Do not turn choosing an agency into a grant. |
| Taxpayer, VITA staff, quality control, and referral operators | The existing “VITA test workflow” link is preserved, but appears only when its server access endpoint reports it available. This does not establish a full tax-filing workflow in this app. QC destinations use their separate server-computed capabilities. | Do not relabel the test endpoint as a complete filing service. Keep preparation, quality review, signature, transmission, authority acceptance, and refund status distinct if a complete tax workflow is later integrated. |

## Recommended pattern: service, scope, task, return

1. **Service and destination.** Use the configured agency/service brand once.
   Keep a small role-appropriate set of destinations. Use the same plain words
   in the incoming link, browser title, and page heading (or mark the parent
   section rather than pretending a detail page is the section landing page).
   Expose the actual current page with `aria-current="page"` and a visible,
   non-color-only style. On mobile keep service, location, and the return
   visible even when the broader menu is closed.
2. **Scope.** Show the applicable context beside the task: **Browsing services
   in: [place]**, **Your application with: [agency]**, **Working for: [agency]**,
   or **Tax year: [year] · [VITA site]** as appropriate. Name the actual program
   and responsible authority where a person acts or leaves for another service.
   Keep badges for environment and temporary access distinct from the agency's
   name. Show no jurisdiction selected rather than inventing a default.
3. **Return and recovery.** On detail screens use a specific stable return
   link such as **Back to your applications** or **Back to renewal queue**.
   Restore only valid, agency-scoped navigation state; a bookmarked record
   still needs a reliable parent. Use an in-flow **Back** on linear questions
   and preserve entered answers where permitted. Use breadcrumbs only for a
   real parent hierarchy, not for steps, an across-role path, or a second
   competing return affordance. Keep sign-out and start-over separate.
4. **Trust and maintenance.** Reuse the existing destination registry and
   shared USWDS components. Keep server permissions and case/policy ownership
   authoritative; UI cues describe access, never grant it. Do not expose
   sensitive record state in URLs or move it across roles or agencies to
   implement a return. Keep acknowledgments precise: *sent for review*,
   *submitted to authority*, and *authority accepted* require different evidence.

The pattern uses [USWDS header](https://designsystem.digital.gov/components/header/),
[USWDS side navigation](https://designsystem.digital.gov/components/side-navigation/),
and [breadcrumb](https://designsystem.digital.gov/components/breadcrumb/)
guidance for current location and true hierarchy. [GOV.UK service navigation](https://design-system.service.gov.uk/components/service-navigation/)
and [back link](https://design-system.service.gov.uk/components/back-link/)
guidance support a small service nav and one clear way back through a
transaction. Use those principles in the agency’s design, not UK branding or
assumptions about how a US state runs its services.

## Browser evidence and priority gaps

Checked the running development gateway in Chromium at **390, 768, and 1280
CSS pixels**, with existing development accounts using real Clerk sign-in for
the signed-in resident, caseworker, and agency administrator. Sampled the top
tab order, visible focus, Enter/Escape behavior, titles, headings, and scroll
width. No provider calls, official filing, case writes, or permission changes
were required. Browser evidence is not a screen-reader audit or research with
representative users.

| Screens checked at all three widths | What the checks established |
| --- | --- |
| Public home and program directory | Home's duplicated generic branding clipped at 390 px; document scroll width was 415 px. The directory stayed within width and its mobile menu opened by Enter, moved focus into links on Tab, and closed on Escape with focus restored. Directory had no skip-to-content link. |
| Agency-code program cases, SNAP income, and consent screens; partner evidence entry | No sampled page-level horizontal overflow. Main controls were reachable by Tab. Program cases provided a skip link; SNAP income placed the sign-in inputs ahead of its header controls. Partner entry was checked through the organization ID/key form, not through a live submission. |
| Your applications, linked program case, and Your account | No sampled page-level horizontal overflow. Keyboard activation opened the linked case and returned to the list. The account and list had no shared current-page marker; in the development theme the notice’s rules link precedes resident tasks. |
| Agency services, Program cases, Income review, Partner evidence review, Contact center, Staff management | No sampled page-level horizontal overflow. Five destination pages each exposed a current link; the mobile menus opened with Enter and Escape restored focus. Program cases and Contact center had visible-on-focus skip links; they were not consistent across other checked staff pages. The staff start page had no current destination indicator. Staff queue return/filter restoration was not verified end to end. |

**Implementation priority:** First, fix the clipped public brand and provide a
predictable skip link and visible location cue on the sampled entry screens.
Then standardize destination labels and the return to existing resident
applications and staff queues. For a state evaluation, demonstrate one
representative service from discovery through agency handoff, review, return,
and a correctly named outcome. Compare against the state's current process on
independent completion, wrong-route or wrong-agency recovery, re-entry,
staff time, and the ability to reproduce a determination. Score external
referral, staff receipt, and official acceptance as different outcomes.

No application code, role policy, data, or integration was changed by this
audit. Full tax/VITA, signed-in platform-owner use, cross-agency switching,
screen-reader interaction, and live authority handoffs are not asserted by
the current browser evidence.
