# Modernize the connected benefits experience

## What & Why
Deliver the full experience improvement requested by the owner, not another
wording pass, role dropdown, dashboard of links, or disconnected set of attractive
pages. Residents should understand and complete their next step; staff should
resolve work in context; agencies should operate without exposing internal
architecture to users.

This is the complete durable plan for the linked experience follow-up. It retains
the scope originally drafted under `.local/tasks/modernize-connected-benefits-experience.md`.
Use `docs/research/jawn-product-interaction-assessment.md` as supporting evidence,
not as a claim about the latest merged product: its source inspection used an
older isolated branch.

Before implementing, reconcile the current application with the completed
navigation/casework, persistent resident-account, renewal/change-reporting,
notice/appeal and real-browser navigation work. Extend the real resident account
and secure case linking; do not build another identity system or repeat completed
capabilities. An old task title does not authorize rejected interface terminology.

The owner approved the broader direction on 2026-11-17 and requested a proper
linked follow-up rather than losing details or expanding the retention task.
This task owns experience implementation and its necessary end-to-end behavior,
not the unfinished legal-retention and backup-deletion work.

## Done looks like
- A verified current experience map accounts for every maintained public,
  authentication, resident, partner, staff, agency-administration and
  platform-operation screen, its prerequisites, data boundary, permitted actions
  and actual completion path. Historical prototypes and inactive pages are not
  counted as delivered experiences.
- Public entry immediately offers useful discovery and returning-user actions,
  rather than requiring an agency or role dropdown before useful activity.
  Agency-branded addresses establish known agency context; neutral discovery
  supports deliberate jurisdiction exploration without guessing a default agency
  or changing protected record access.
- Residents use the existing persistent account to return to their own separate
  applications and program cases, resume saved work, understand outstanding
  requests, supply permitted documents, renew or report changes, and review
  notices, receipts, consent and supported appeal handoffs. Status, responsible
  actor, next action and sourced dates are understandable throughout the journey.
- Community navigators, resident-authorized helpers or representatives, and
  organizational partners/providers/employers are distinguished by their actual
  jobs and legal authority, not forced through one generic partner screen.
  Implement scoped access and handoffs against verified program requirements and
  existing identity/consent mechanisms. Invitations, expiry, revocation and denied
  access work where applicable. Ordinary evidence consent never grants authority
  to sign, file or appeal.
- Organizational evidence work supports usable intake, validation, correction,
  receipts and review tracking. Technical signing remains secure but is not
  presented as routine manual private-key handling for ordinary staff. Preserve
  existing signed-submission and consent guarantees.
- Caseworkers start from actionable assigned/team work and see what is waiting
  or blocked, then review program-specific facts, documents, communications,
  requests, policy citations and history together with permitted actions.
  They can request information, review evidence and record human decisions
  without repeatedly navigating disconnected tools or losing their place.
- Supervisor work has explicitly authorized workload, assignment and escalation
  controls rather than a different label for administrator access. Displays use
  actual scoped records and honest measurement definitions, not invented
  productivity or service-level numbers.
- Agency operations coherently covers staff/access, service configuration,
  white-label identity, communications and integrations. Policy work exposes
  source, jurisdiction, program, effective versions, tests, review/activation
  and history with appropriately separated responsibilities.
- Platform operations remains distinct and usable for agency provisioning,
  domains, shared service configuration/health, source governance and audited
  exceptional agency access. It never silently grants agency access.
- Existing contact-center work, appointments/referrals, language/accessibility
  preferences, income/document intelligence, guidance/training, notices/appeals
  and separately authorized QC connect to relevant case tasks where actual
  interfaces exist. Inspect portfolio evidence before declaring a capability
  absent or adapting it. Missing integrations are described honestly, not
  replaced with fabricated results or presented as completed functionality.
- All screens share the approved official USWDS foundation and coherent
  presentation, with complete configured white-label identity across public,
  sign-in/recovery and protected screens. Visible language uses familiar benefits
  terms and action verbs, never "workspace" or "synthetic". Safety notices explain
  concrete limitations without dominating ordinary tasks.
- Search, task prioritization, contextual actions, guided save/resume, evidence
  statuses, timelines and appropriate navigation solve actual jobs. Selects are
  used for suitable bounded choices, not as the product structure. Loading,
  empty, error, correction, expired-access and success states work too.
- Complete real, database-backed journeys with genuine authorized development
  sign-in for residents, staff, administrators and platform owners; exercise
  partner/helper and supervisor permissions as implemented. Verify reload/resume,
  back/forward, handoffs, revocation, wrong-person/agency/program denial and
  preserved histories. Do not substitute fixture-authenticated screenshots for
  proof of the running signed-in experience.
- Inspect representative rendered screens across every audience at phone,
  tablet and desktop widths, with keyboard use, visible focus, accessible names
  and status announcements, enlarged text and reduced-motion behavior. Provide
  side-by-side evidence of coherent actual screens and disclose unverified
  journeys instead of declaring the whole experience complete.

## Out of scope
- Rebuilding delivered resident-account, renewal, notice or appeal foundations,
  or duplicating work being delivered by another task.
- Changing legal eligibility rules, inventing deadlines, granting representative
  authority without a basis, certifying compliance, publishing, enabling
  unapproved real-document intake, sending legal notices or claiming external
  authority acceptance without approved integration and evidence.
- Wholesale replacement of the stack/database, merging program records, pooling
  household evidence, automatic eligibility decisions or new account types
  merely to match a navigation label.
- New full tax-return filing, live channel-provider connectivity or merging QC
  into casework. Integrate verified existing interfaces where authorized,
  preserving distinct boundaries.
- Duplicating separate renewal-pagination or filter-persistence work. Reconcile
  current task status and implementation before touching these areas; preserve
  and integrate their behavior if available. Do not mistake an archived
  suggestion for user rejection or a portfolio-wide capability gap.

## Steps
1. Reconcile current merged work, existing portfolio/design evidence and the
   assessment; verify actual role journeys and define measurable completion
   paths before redesigning them.
2. Design and implement coherent public discovery, returning-resident entry and
   resident case tasks using existing account and record-linking foundations.
3. Implement distinct scoped helper/representative and organizational evidence
   journeys, preserving legal authority, consent, signatures and audit boundaries.
4. Connect staff queues and contextual case review; implement explicitly
   authorized supervisor assignment, escalation and workload tasks.
5. Integrate agency operations, policy governance, platform operations and
   existing specialist modules into consistent task-oriented experiences.
6. Apply shared white-label design across all primary and supporting screens,
   including failures, recovery and empty states, without removing functionality.
7. Verify complete genuine-authentication journeys, authorization denials and
   multi-device accessibility; inspect and present actual all-audience evidence.

Critical constraints: preserve exact-host agency isolation, program-specific
records/policy, consent, retention/deletion gates, immutable evidence/audit
history and human determinations. Distinguish local save, filing, staff review,
forwarding, external receipt, delivery and authority acceptance. AI may assist
with bounded, cited, auditable output; it must not invent a legal outcome.

## Relevant files
- `docs/research/jawn-product-interaction-assessment.md`
- `docs/engineering/navigation-and-casework.md`
- `docs/research/portfolio-capability-map.md`
- `docs/research/portfolio-evidence-ledger.md`
- `docs/brand/guidelines.md`
- `config/ui-screens.json`
- `public/navigationDestinations.js`
- `public/workspaceNavigation.js`
- `frontend/WorkspaceEntry.jsx`
- `frontend/staffAuth.jsx`
- `public/programs/index.html`
- `public/apply.js`
- `public/partner.js`
- `public/program-cases.js`
- `public/program-case-detail.js`
- `public/program-case-renewals.js`
- `public/support.js`
- `public/platformOwner.js`
- `src/server/routes`
- `src/auth`
- `scripts/check-hydrated-development-browser.mjs`
