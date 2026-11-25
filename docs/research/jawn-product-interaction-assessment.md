# JAWN benefits application — product and interaction assessment

**Assessment type:** Read-only, code-evidenced product/IA diagnosis  
**Scope:** Current application repository and the supplied product/research context  
**Not performed:** Authenticated browser review, runtime verification, tests, or portfolio-wide capability audit

**Reviewed:** 2026-11-17. The main agent additionally inspected the running public
entry at 1280px. It currently presents an agency dropdown as its principal action,
before offering program discovery or a resident task. That visual observation is
limited to public entry; it does not verify any signed-in screen.

**Subsequent task-status correction (2026-11-17):** This assessment inspected an
older isolated task branch, not the current main application. Task #103 (Give
residents a real account and personal workspace) has merged; Task #105 (Connect
reviewable notices and appeal handoffs) is ready to merge. Statements below about
missing resident accounts or notice/appeal capabilities describe this inspected
baseline only and must not be used to rebuild or declare absent that completed
work. Reconcile those changes before implementation. The broader owner-requested
experience follow-up must improve and connect the delivered foundations.

## Executive assessment

The application already contains meaningful, separate workflows for residents, partners, staff, agency administrators, and a platform owner. Its main product problem is not a lack of renamed labels. It is that these workflows remain distributed across separate entry paths, page shells, credentials, and specialist tools. People must know which product route to open, while a resident's “next step,” a worker's assigned work, and an agency's operational state are not presented as one coherent, role-appropriate service.

The next experience should be **task-led, not role-dropdown-led**: public program discovery; a persistent resident account and case overview; a distinct, consent-scoped helper/partner experience; staff work queues with an in-context case action view; agency operations and policy administration; and a tightly isolated platform-owner console. Program rules, evidence, decisions, consent, and records stay program- and agency-scoped. A shared navigation and timeline may connect the journey without pooling case data.

This assessment identifies interaction and information-architecture issues from source. It does **not** claim that the signed-in UI was visually audited or that a portfolio-wide feature is absent.

## 1. Role-to-job coverage

| Person / role | Core job the product should support | Code-evidenced coverage here | Experience scope to complete |
| --- | --- | --- | --- |
| **Resident** | Find relevant help, understand eligibility and the responsible authority, apply, provide requested evidence, resume, report changes or renew, and understand what happens next. | Public directory at `public/programs/index.html`; SNAP income evidence and consent at `public/apply.js`; program-specific facts, filing, requests, renewals, changes, and evidence at `public/program-cases.js`, `public/program-case-detail.js`, and `public/program-case-renewals.js`. | Persistent resident account and one resident home with separate program case summaries, saved work, clear next actions, required-document status, notices, deadlines only when sourced, and accessible support. Keep access-code linking as a transition/secure case-linking option—not the finished account model. |
| **Partner / helper** | A helper acts for a resident under explicit, limited authority; an organization submits evidence it is authorized to provide and can resolve row-level exceptions. These are different jobs. | Partner evidence and signing at `public/partner.js`; resident consent at `public/consent.html`; case-bound partner evidence and review are also present in `public/program-case-detail.js`. | Give a resident-controlled, scoped helper invitation/access grant with expiry and revocation. Give organizations an affiliation- and program-scoped evidence intake, batch validation, exception resolution, receipt, and review status. Never turn either into unrestricted household/program access. |
| **Caseworker** | Triage assigned work, review a complete program-specific record, contact/request missing information, assess evidence and cited policy, then record a human determination. | Income queue and review entry at `public/caseworker.html`; program cases, explicit requests, rule checks, evidence review, decisions, and history in `public/program-cases.js`, `public/program-case-detail.js`, and `public/program-case-lifecycle.js`. | A personal/team task inbox, ownership and handoff, visible urgency based only on sourced deadlines, work filters/saved views, and one action-oriented case view with status, facts, evidence, activity, citations, and permitted actions together. AI remains assistive, cited, auditable, and subject to human review; it never makes an eligibility decision. |
| **Supervisor** | Balance workload, resolve escalations, monitor aging and blocked work, support staff, and review quality under agency policy. | No distinct supervisor-facing job or role appears in the maintained navigation (`public/navigationDestinations.js`) or the agency invitation role choices (`public/staff-management.html`, caseworker/admin). This is a **repo-evidenced scope gap**, not a portfolio-wide absence claim. | Define supervisor permissions separately from caseworker and agency administrator: team queues, reassignment/escalation, workload and service-level views, and appropriate review controls. Keep quality-control work in its separately authorized sidecar boundary. |
| **Agency administrator / policy staff** | Manage staff access, agency services and branding, and controlled, versioned policy; policy authors need test, review, activation, and change-history tasks. | Staff invitation/history at `public/staff-management.html`; income and program policy destinations in `public/navigationDestinations.js`; dated package-specific deadline controls in `public/program-case-renewals.js`; provider controls in `/ai-provider-settings.html`. Admin is the only agency-admin role represented in the invitation UI. | A clear agency operations area. Separate staff/access administration from policy authoring and approval where the agency's governance requires it. Make source, jurisdiction, program, effective period, tests, review/activation state, and affected versions discoverable—not a collection of disconnected controls. |
| **Platform owner** | Operate tenant configuration and shared platform services without bypassing tenant boundaries; perform exceptional agency access only with a recorded reason, time limit, and audit history. | Owner setup, agency directory, reason-coded 15-minute access, communications/source registries, and access history in `public/platformOwner.js`. | A distinct platform operations console for agency provisioning/domain and theme configuration, shared service health, source/provider configuration, and audit. Preserve exact-host/auth checks, least privilege, agency/program separation, and explicit exit from audited access. |

These are jobs, not a proposal to create a new account type or permission for
every row. A navigator helping someone understand a form is not automatically an
authorized representative. Document the applicable program's representative
authority separately from a person's permission to share evidence; neither a
label nor ordinary consent grants legal authority to sign, file, or appeal.

### Optional, independently scoped modules

Treat these as modules that connect to the case lifecycle, not implied current capabilities of this repository:

- Official notice generation/delivery, delivery tracking, appeal initiation and handoff—only with verified policy, sources, agency/legal approval, and authorized integrations.
- Program-specific income verification and document intelligence: extraction can propose facts; validation and conflicts route to staff. A received file or model output is not verified income.
- Contact-center channels, appointments, referrals, language/accessibility support, and outbound communications, each with provider, consent, and delivery-state controls.
- Program screening, tax/VITA preparation and filing, and official authority submission, each with its own data, consent, retention, audit, and authority contract.
- Staff learning/guidance and the separate authorized QC sidecar. QC must not be folded into resident case access or treated as a general caseworker feature.

## 2. Code-evidenced IA and task-flow defects

These are findings from source paths, not claims from a live authenticated browser session.

1. **The entry model separates distinct jobs and accounts.** `public/apply.js` signs a resident into an application with an application number and one-time code. `public/program-cases.js` uses a separate person-ID/access-code sign-in. The partner portal now requires an individual Clerk account linked to an agency-approved organization; that organization’s locally loaded private key separately signs evidence. These are distinct access paths and state models, not one resident account journey. `docs/engineering/navigation-and-casework.md` explicitly records that a persistent resident account remains a required next build.
2. **The SNAP income route is narrower than the product entry suggests.** `public/apply.js` has a SNAP-specific income sequence: select a test payroll record or upload test evidence, give source-mode-specific consent, review, and send to staff. Its completion view says the record is saved for staff review and sends the resident to Pennsylvania's official route for filing. It is not a general benefits application or unified multi-program home.
3. **There are two resident case experiences without a unified case landing.** The application and program cases use separate records and access paths. The directory header links straight to “SNAP income review” and “Program cases” (`public/programs/index.html`), while the broader `public/navigationDestinations.js` exposes “Your income application,” “Your program cases,” and consent as separate destinations. This makes the resident responsible for understanding the product's internal route split.
4. **The case detail is record-centric and long, rather than an action view.** `public/program-cases.js` renders a selectable rail and then `public/program-case-detail.js` appends lifecycle, policy binding, facts, partner evidence, staff decision, history, submission, and source-package sections. The information is valuable, but is organized as a sequence of specialist panels, with deep technical provenance alongside resident/staff work, rather than a concise next-step summary plus an activity timeline and contextual actions.
5. **The same program-cases route carries two audiences through a query-string mode.** `public/program-cases.js` switches on `?applicant=1`; `public/navigationDestinations.js` must special-case the route and query to produce different audience navigation. This increases the chance of confusing audience-specific entry, page labels, and return paths, even though server-side permission checks remain authoritative.
6. **Document status is not yet a single resident-facing concept.** In `public/apply.js`, uploaded files are displayed as “Added,” and the completion message is “Income evidence received.” The program-case flow has evidence review statuses and staff notes in `public/program-case-renewals.js`. These are distinct workflows; the application does not evidence a unified required-documents list with resident-readable states such as received locally, under review, correction requested, or accepted by the responsible authority.
7. **Receipt boundaries are easy to miss across the journey.** Source code does state the important boundary: `public/program-case-lifecycle.js` describes filing receipts as saved in the case record, not received by an external authority; `public/program-case-detail.js` describes development submission receipts as test receipts; `public/partner.html` says partner acceptance is not government determination or proof of state receipt. However, these explanations sit on different screens and use different terms. The product needs one consistent status model that never conflates local receipt with authority receipt or acceptance.
8. **Partner work is organization/evidence-centric, not a separate helper journey.** `public/partner.js` starts with partner ID/key, CSV or manual entry, row review, and signed submission. The resident's consent page is separate. There is no source-evidenced resident-authorized helper access journey, so “partner” should not be stretched to mean family helper, advocate, provider, and employer.
9. **Staff navigation exposes destinations, not prioritized work.** `public/navigationDestinations.js` lists specialist pages. `public/caseworker.html` gives a single income queue and direct links to program cases, partner review, support, policy, and administration; `public/support.js` separately organizes interactions. The paths do not establish a shared “my work / team work / waiting / next action” model across casework.
10. **Agency configuration and policy responsibilities are grouped coarsely.** The only agency roles shown in `public/staff-management.html` are caseworker and administrator. Income policy, program policy, lifecycle deadlines, provider settings, and staff access are separate destinations or pages. No distinct supervisor or policy-steward job is represented in this UI.
11. **Internal route diagnostics are embedded in public discovery.** `public/programs/index.html` contains a “Technical route check” disclosure in the directory. Though the copy describes its test-only behavior, it is an internal workflow check in a resident-facing discovery page and should be moved to an authorized operational/testing surface.
12. **Terminology and shell structure remain inconsistent.** The source uses “Case Manager,” “Income review,” “Program cases,” “Partner evidence,” and “Contact center” in different headers and destinations. `public/workspaceNavigation.js` adds a shared responsive menu, but the surrounding pages remain separate HTML/module shells. Internal names such as `.workspace-destinations` are harmless implementation identifiers; visible product copy must use real domain nouns and action verbs, never “workspace” or “synthetic.” The public-facing “test records only” notices should remain truthful and specific.

### Safety and white-label constraints to preserve

- `public/shared.js` applies agency name and validated color tokens, and installs shared destination/header navigation. This is useful foundation, but it is not evidence of complete white-label coverage across public discovery, authentication, recovery, resident, partner, staff, and owner screens. Extend through the shared token/brand system; preserve an optional fully white-label mode.
- Keep configured agency identity separate from the jurisdiction being explored. `public/programs/index.html` appropriately presents jurisdiction as a discovery filter; changing discovery context must never change case access.
- Continue to enforce exact-host and authentication checks on the service side. Navigation visibility is not authorization; `public/navigationDestinations.js` says this explicitly.
- Keep program records, policy, evidence, and outcomes separate. A connected overview or timeline is not permission to copy data across programs.
- Consent must be purpose- and source-specific, understandable, revocable for future processing, and visible at the point of use.
- Use explicit, consistent “received by this service” versus “received/accepted by the authority” language. Do not imply authority transmission where only a local record or development receipt exists.
- Keep the official USWDS foundation. `public/shared.js` applies USWDS classes to native controls; that alone does not demonstrate complete USWDS component-pattern adoption or accessibility conformance.

## 3. Proposed experience structure and interaction patterns

### A. Public discovery and secure service entry

1. **Agency/jurisdiction-aware public entry:** show validated agency branding and the location/jurisdiction context, with clear actions to find help, return to an application, or sign in. Keep the chosen jurisdiction visible and editable for discovery only.
2. **Benefits and services directory:** one searchable catalog with program-family and jurisdiction filters, clear listing-level authority/source/review date, and a next-step action that says whether the resident can start here or must continue to an official site. Do not represent a family listing as an active local program or an eligibility decision.
3. **Sign-in, case linking, recovery, and invitations:** use separate, unambiguous resident, partner, and staff entry flows; check exact host and authorized session before protected work. A global role picker is not the solution.

### B. Resident home and program journeys

- Make a persistent resident account the normal return path. Provide a secure, explicit case-linking flow for existing access-code records, with clear confirmation of what will be linked and to whom.
- Land on **Your benefits and cases**: active applications, saved drafts, filed-for-review records, action needed, upcoming sourced renewal dates, and completed/closed records. Each card remains bound to one administering authority and program.
- Within each program, use a guided, save-and-resume sequence: understand the program and application route → provide that program's facts → choose/consent to evidence sources → review/correct → file for agency review → see next action and history. Never auto-copy facts/documents between programs.
- Use a stable activity timeline for resident-visible events (saved, filed, evidence received, staff request, response received, decision recorded, authority delivery only when confirmed). Place the next action above the timeline.
- Show document-by-document states with plain-language meaning and responsibility: required/optional, not yet provided, received by this service, being reviewed, correction requested, or accepted for the stated purpose. Reserve “accepted by authority” for a confirmed authority response.
- Give residents an explicit consent and authorized-helper area: what is shared, with whom, for which program and purpose, through what expiry, and how to revoke. Do not give helpers all-role or all-program access.

### C. Partner and helper experiences

- Provide separate entry and task models for **a person helping a resident** and **an organization providing evidence**. Do not force both through a partner ID/key workflow.
- Helpers see only the resident-authorized tasks and records, with a visible acting-on-behalf-of indicator, permission scope, expiry, and stop-access action.
- Organizations get an authorized-program intake, spreadsheet import with row-level validation, an exception queue, review-before-send, and a receipt that identifies local receipt and pending agency review. Display the consent/authorization basis and avoid requesting unnecessary sensitive details.

### D. Caseworker and supervisor work

- Start staff at a **work queue**, not a general destination list: “Assigned to me,” “Unassigned,” “Waiting for resident,” “Ready for review,” “Escalated,” and “Recently updated,” with program/jurisdiction filters and saved views. Due/overdue indicators must use a sourced, effective program deadline and identify its source.
- Support case claim/assignment, handoff, and return to queue without losing filters or case context.
- Use a case **Action View**: concise current status and next responsible action; separate program/jurisdiction identity; resident-provided and staff-verified facts; document/evidence statuses; requests and responses; source-linked rule-check explanation; explicit human determination; and an activity/communication timeline. Put contextual quick actions beside the relevant issue so the worker does not navigate to disconnected tools.
- Progressive disclosure should keep advanced solver/model/hash detail available to authorized reviewers without making it the first content a resident or caseworker must parse.
- Supervisor views add team-level allocation, aging and blocked-work summaries, escalation management, and governed review. Do not mix those into caseworker dropdowns or grant determination privileges implicitly.
- Treat each AI action as an assistive, cited record with source/policy version, exact action/output, and human-review status. It must not invent eligibility decisions or silently fall back to a different provider.

### E. Agency and platform operations

- **Agency administration:** people/access, agency services and branding, communications status, and audit/history as task areas. Use permission-aware entry points rather than one screen of role options.
- **Policy administration:** a controlled lifecycle—select program, jurisdiction, authority/source and effective period; edit a version; run boundary tests; review provenance; approve/activate under agency governance; show affected/unbound/stale cases. Preserve prior versions and decisions.
- **Platform operations:** agency/domain/branding configuration, platform service configuration, source/provider registries, and access history. Exceptional agency access remains a deliberate reason-coded, time-limited, audited action with visible active state and an obvious exit.
- **White-label:** configure the complete brand mode (agency-only, co-brand, or product-family attribution where allowed) through common tokens and shared patterns across public, authentication, and protected journeys. Do not alter stable program, authority, or permission identities.

### Interaction patterns—not dropdown substitutions

- Role- and permission-aware entry routes with task-focused navigation; no all-role selector.
- Searchable directory with filter chips and visible applied context; native selects remain appropriate for bounded, well-labelled form choices.
- Work queues with saved views, explicit ownership and bulk actions only for safe, non-determination tasks.
- Case-detail Action View with timeline, contextual actions, clear state/responsibility, and progressive disclosure.
- Guided forms with step progress, save/resume, review-before-submit, and clear local receipt.
- Row-level partner validation and correction rather than a single all-or-nothing form.
- Consistent responsive USWDS patterns, keyboard operation, focus management, status announcements, and reduced-motion support.

## 4. Current, partial, and not established

### Code-evidenced as implemented in this repository

- Public program directory, search/filter controls, jurisdiction/program-family distinctions, source/review context, and official-next-step framing (`public/programs/index.html`).
- SNAP-focused applicant income evidence, source-mode consent, test-file upload, staff review handoff, and explicit statement that this is not an official SNAP filing (`public/apply.js`).
- Program-specific case facts, resident filing, information request/response, renewals, change reports, evidence attachments/review, sourced deadlines, rule checks, explicit staff decisions, and history (`public/program-cases.js`, `public/program-case-detail.js`, `public/program-case-lifecycle.js`, `public/program-case-renewals.js`).
- Partner-signed evidence submission and row-level validation (`public/partner.js`); case-bound partner evidence and consent are also represented in the program-case modules.
- Staff income and program-case entry points, partner-evidence review, and a practice-only support/contact-center interface (`public/caseworker.html`, `public/support.js`, `public/navigationDestinations.js`).
- Agency staff invitations and access history, policy/provider administration entry points, and platform-owner audited access/source registries (`public/staff-management.html`, `public/platformOwner.js`).
- Shared agency branding/navigation hooks and USWDS classes on common native controls (`public/shared.js`, `public/workspaceNavigation.js`).

### Partial or not established by this app's current evidence

- Persistent resident account continuity, unified resident home, and a unified application/case/document status experience.
- A distinct supervisor interface or role in the inspected UI.
- A resident-authorized helper experience separate from organization evidence submission.
- Unified required-document tracking across programs, with a consistent status model across resident, partner, staff, and authority boundaries.
- Live support delivery, official notices, official appeal submission, or authority receipt/acceptance. The support UI explicitly says its contact, voice, and delivery actions are practice-only; case/partner receipts currently distinguish local/development records.
- Complete optional white-label rendering across all entry, public, auth, and protected screens, or a visual/accessibility certification.

“Not established here” is deliberately not “does not exist in the JAWN portfolio.” `docs/research/portfolio-capability-map.md` identifies related sibling work and explicit transfer/integration boundaries; `docs/engineering/navigation-and-casework.md` similarly lists sibling candidates and states that they are not drop-in routes. This assessment did not inspect the wider portfolio, so no portfolio-wide absence or completeness claim is made.

### Research references supplied for design direction—not capability evidence

Primary pages fetched on 2026-11-17:

- [NYC ACCESS HRA FAQs](https://www.nyc.gov/site/hra/help/access-hra-frequently-asked-questions.page)
- [Wisconsin ACCESS](https://access.wi.gov/s?language=en_US)
- [Cúram Action View, June 25, 2026](https://www.merative.com/newsroom/c%C3%BAram-action-view-is-now-generally-available)
- [Digital Benefits Network: implementing eligibility and enrollment systems, updated February 4, 2026](https://digitalgovernmenthub.org/publications/implementing-benefits-eligibility-enrollment-systems-key-context)

The Wisconsin fetch included a CSS-error fragment, so only its retrieved page
content—not its visual quality—was assessed. Vendor descriptions are reference
claims, not independently measured performance evidence.

- NYC ACCESS HRA: Apply/Recertify; My Cases/My Applications; Documents/Required Documents; case changes; save/resume; and explicit document status.
- Wisconsin ACCESS: apply/manage benefits, renewal due dates, action reminders, document tracking, and distinct community-partner/provider/employer entry.
- Merative Cúram Action View (June 25, 2026): application status and next steps, activity/communication timelines, relationships/households, contextual quick actions, and actions without leaving the page.

Use these as task-flow references, not as proof of JAWN features or a mandate to copy their cross-program data-sharing behavior. JAWN must preserve its own consent, authority, program, and agency boundaries.

## 5. Ordered implementation sequence and acceptance criteria

1. **Lock the task/permission map and status vocabulary.** Map resident, helper, partner organization, caseworker, supervisor, agency administrator/policy staff, and platform owner to jobs, records, permitted actions, and entry routes.  
   **Accept when:** no global all-role selector is introduced; every protected destination still relies on server authorization; agency, jurisdiction, and program identities are distinct; a local receipt cannot be rendered as authority receipt/acceptance.
2. **Build the shared entry and resident foundation.** Unify public entry and discovery context, then establish persistent resident return and secure case linking.  
   **Accept when:** an eligible resident can return to one home, resume a saved draft, see separate program cases and next steps, and link a code-based record only after explicit identity/case confirmation; changing discovery jurisdiction does not change access.
3. **Deliver the resident case overview and guided lifecycle.** Bring application, program case, documents, requests/responses, consent, and history into a coherent resident journey while keeping each program record separate.  
   **Accept when:** residents can see what is due, who must act, and what the status means; save/resume and corrections are clear; document statuses distinguish service receipt, staff review, and confirmed authority receipt; no facts/documents silently carry between programs.
4. **Rebuild staff work around queue ownership and Action View.** Connect income and program-specific review paths through actionable work lists and an in-context timeline/detail view. Add supervisor-level workload/escalation tasks as a separately authorized job.  
   **Accept when:** a worker can triage, open, request information, review evidence, inspect cited policy and record a human decision without losing queue context; sourced deadlines identify their source; AI output is cited/auditable and never a decision; supervisor powers are explicit and testable.
5. **Separate helper, partner, agency, and platform operations; complete white-label and quality gates.** Implement scoped helper access, organization evidence intake, agency/policy governance, and platform-level controls in the correct boundaries.  
   **Accept when:** helpers can only act within current consent and can be revoked; partner receipt is distinct from acceptance; agency policy changes retain source/version/test/review history; owner access is reasoned, time-limited, visible, and audited; optional full white-label works on public, authentication, and protected pages; the experience uses the shared USWDS foundation and passes keyboard, screen-reader-status, narrow-screen, and reduced-motion checks.

**Verification note:** No authenticated browser audit or screenshot was performed. Findings above are grounded in the named source files and supplied research. No application code was changed and no tests were run.
