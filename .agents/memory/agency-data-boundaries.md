---
name: Agency data boundaries
description: Decisions for isolating synthetic agency records and assigning each request to one agency.
---

**Rule:** Agency access must be bound to server-verified identity and current agency membership, with program-specific authorization for protected work. Agency records must not cross their authorized boundary. Exact-host routing and separate SQLite/upload files are current implementation choices, not the platform mission or an approved production storage design. A shared development entry may select a configured agency through server-stored, expiring, host-and-identity-bound context, but that context is never authorization. Only a separate, reason-required, time-limited platform-owner grant permits cross-agency staff operations; never treat a caller-supplied agency ID or forwarded header as permission.

**Why:** Agency membership, program authorization, and accountable platform operations support real agency and staff jobs. The current local-file layout is not itself an independent security boundary, and the owner requires implementation choices to be justified by the platform mission and recognized practice rather than preserved because they already exist. Dated applications still need the appropriate historical rule family.

**How to apply:** Verify identity, agency membership, and program permissions on the server and at the data-access boundary. Assess host routing, storage, and recovery against the actual deployment instead of assuming the present SQLite layout is production-ready. Keep platform-owner access independent of agency/provider settings and auditable. Development context never replaces staff, applicant, person or partner authentication; never carry it across identities or into production. Before live data, verify trusted ingress, audit retention, recovery, and agency-approved legal/security requirements.

**Rule:** Resolve filing-day rules in the responsible jurisdiction's timezone and retain each independently dated government reference with the signed filing. Do not use the federal fiscal-year dates to extend local tables.

**Why:** Reviewed SNAP income tables can differ in both timing and exact whole-dollar rounding, even at the same percentage. An expired table must not erase a saved draft or invalidate a previously filed case.

**How to apply:** Match the local filing day against both periods and retain their version IDs and digests. Check date boundaries and same-income comparisons across jurisdictions; avoid recomputing the published amounts from a percentage.

**Rule:** Start the hosted preview jurisdiction-neutral. External public agency links require verified hostnames; an explicitly labeled shared development workspace is a same-origin synthetic context, not an invented agency domain.

**Why:** The shared Replit preview hostname does not identify an agency, and a configured local alias is not evidence that an agency domain or ingress is ready.

**How to apply:** Add an external hostname only after owner verification and ingress are ready. For shared development, validate the configured synthetic agency server-side, retain isolated stores and normal authentication, and deny a staff account's request to switch to another agency. A path, query or forwarding header alone never chooses a store. The owner requested usable hydrated accounts on the shared preview, not a domain-readiness dead end.

**Rule:** Only platform-owner accounts are independent of an agency. Agency owners and all other accounts remain agency-bound.

**Why:** The owner explicitly confirmed this distinction to preserve global ownership without making agency-owner permissions global.

**How to apply:** Keep platform ownership separate from agency membership and preserve audited, time-limited agency entry. Do not interpret an agency-owner title as platform-wide authorization.

**Rule:** Staff access is bounded by the agency they belong to. Program-to-jurisdiction mappings determine the applicable authority and rules for a program; they do not grant staff access to another agency.

**Why:** The owner clarified that agency membership governs staff access, while Philadelphia, Cook County/Chicago, and NYC illustrate distinct program-specific authority relationships across local, state, and federal levels.

**How to apply:** Keep agency authorization separate from program authority mapping. Preserve each program’s jurisdiction and rule layers when selecting a case workflow; never use a program mapping to widen staff or cross-agency access.

**Rule:** Platform administrator and platform owner are distinct access levels; agency administrator is also a separate, agency-scoped role.

**Why:** The user explicitly clarified that platform administrator and platform owner are not interchangeable and have very different permissions.

**How to apply:** Keep role names, sign-in destinations, and permission checks separate. Never use owner grants as platform-administrator grants; where the permission model lacks a distinct check, preserve the label but do not imply enforcement or invent scope.

Legal and operational actor roles, including community-partner categories, are represented across program and jurisdiction rules, data schemas, services, screens, and tests. The owner says this role work already exists in the repository; no single file is an exhaustive role inventory.

**Why:** The owner clarified that role definitions are distributed because the code was developed across multiple sources and that community partners can have distinct program- and jurisdiction-specific capacities, including official SNAP outreach partners.

**How to apply:** Reconcile the relevant rule packages, policy parameters, authority records, backend authorization, frontend workflows, and tests before declaring a role missing or complete. Keep an organization's category, an individual staff account, a person's representative authority, evidence consent, and permission to perform a program action distinct. Do not invent a global partner taxonomy or derive legal authority from a UI label, signature, or generic consent.

**Rule:** Maryland must never be the default loaded account or agency. Every product role must have explicit frontend and backend workflows, checked for technical correctness, domain logic, visual consistency, accessibility, and human-centered usability.

**Why:** The owner explicitly required a non-Maryland default and end-to-end role-specific workflows, not merely different role labels or hidden buttons. They reiterated that usability matters alongside safety for all of these workflows.

**How to apply:** Check startup, host routing, agency selection, rule bindings, session restoration, and visible branding together. For every role, check discoverability, understandable status, next actions, handoffs, error recovery and preservation of entered work as well as permissions. Preserve Maryland as an explicitly selected supported jurisdiction; do not satisfy the requirement by relabeling its existing data or silently weakening agency isolation.

**Rule:** Entry should depend on the returning user's own context, with neutral entry and agency selection as the default when no valid personal selection exists.

**Why:** The owner requested remembered user context rather than a fixed jurisdiction default.

**How to apply:** Bind remembered selections to the current authenticated identity and recheck authorization. Never carry the previous browser user's account into another person's session, infer authentication from a saved selection, or restore an expired owner elevation grant.

Do not prepopulate fixed jurisdiction agencies, separate local databases, or startup accounts/cases by default; the owner directed their removal. This does not decide whether agency-scoped accounts, access checks, or another storage model remain. Evaluate each against the platform mission and recognized practice, not its current frontend or backend location, and bring unsupported choices to the owner.

**Why:** The owner later directed removal of the preloaded agency profiles, their separate files, generated accounts/cases, and startup sample setup because they obscured the actual product state. This supersedes the earlier direction to keep at least ten jurisdiction-based sample agencies. The owner also corrected the framing when code only confirmed a previously established boundary.

**How to apply:** Do not recreate those fixtures without renewed owner approval. Keep the mission requirement for correct agency and program access separate from the decision about how tenants are routed or stored. Do not treat a profile count, local database file, or startup seed as customer onboarding or proof of working agency service. Treat documented boundary decisions as established context; source-code confirmation is verification, not a new discovery, and report it that way.

Do not derive state categorical-income tables from rounded federal limits or assume state tables follow the October federal fiscal-year clock. Distinguish exact source effective dates from a conservative source-review boundary when an end date is unstated.

**Why:** Official state tables use different rounding and update calendars; current official pages can also mix newly dated tables with older narrative paragraphs.

**How to apply:** Verify the specific primary-source table and application date, retain unresolved conflicts and coverage limits, and refuse unsupported date substitution rather than describing a federal-only calculation as complete state eligibility.

For document retention, a primary citation must govern the specific record category, custodian, and start event before it can justify an app schedule. Medicaid's federal records rule is directed to state agencies; IRS preparer-copy requirements apply to signing preparers and do not automatically govern taxpayer uploads or benefits files. State records schedules likewise need a confirmed agency/contract relationship before applying to a platform copy.

**Why:** The federal sources surfaced during retention work govern different record owners and triggers; applying their periods to the platform without establishing applicability would create a false compliance claim.

**How to apply:** Keep unconfirmed policies inactive, describe exactly which records each source covers, require explicit state/local sources for state-scoped schedules, and refuse real uploads until a reviewed policy matches the actual workflow. Do not turn a live-data authorization requirement into a blocker on isolated synthetic fixtures and development tests.

Stage relevant donor parameter records, including competing copies, as evidence; release only exact scopes independently verified against primary authority. A donor's approved label is not approval in this app.

**Why:** The owner chose broad staging and narrow release after finding source conflicts. A single disputed table should not block unrelated work, and a workflow must not borrow an unrelated value to proceed.

**How to apply:** Reuse existing version binding and proof paths. Preserve source versions, record units and the applicable period, distinguish actual effective dates from review cutoffs, and make missing or overlapping references visible without substituting a general federal rule.

**Rule:** Any explicitly provisioned development account must exercise the real application workflow through normal authentication, not just a role label or screenshot fixture. Do not create preloaded accounts or records as startup behavior by default.

**Why:** Real authentication and persisted workflows reveal actual access and handoff behavior, while the owner later directed removal of generated accounts, cases, and startup sample setup. Only platform owners may work across agency boundaries.

**How to apply:** Provision a test identity only when needed for a specific verified workflow. Do not make the app recreate sample accounts or cases at startup. Explain shared development access without implying shared permissions; never publish test credentials or enable test access in production.

**Rule:** Before changing public catalog, role, or case-data persistence, reconcile the project's existing architecture research with the actual database topology, schemas, migrations, seeds, tenant boundaries, and runtime. Do not infer that a shared database is appropriate from generic practice alone; evaluate multi-tenant scale and the specific government-regulated operating context before recommending a storage boundary.

**Why:** The owner paused catalog implementation until the existing storage research and regulated multi-tenant architecture are reconciled. A premature database choice could put public catalog data, roles, executable rules, and resident case evidence in the wrong trust boundaries.

**How to apply:** Locate and verify the existing research and live data paths before proposing schema or tenancy changes. Keep the catalog, role authority, rules engine, and program/agency case records conceptually distinct; recommend their physical placement only after evidence-based architecture review and owner direction.

**Rule:** The development system currently contains no protected health information. Build the capability toward future protected-data use without claiming that current development storage is FedRAMP-certified; real protected data will use the planned FedRAMP-certified database.

**Why:** The owner clarified that protected health information is not present in development today, that capability work should continue, and that the FedRAMP-certified database is planned for future production use.

**How to apply:** Keep development tests free of real protected data and describe current infrastructure accurately. Build and test workflows now; before accepting real protected data, verify the production database, authorization boundary, access controls, retention, and agency approvals.
