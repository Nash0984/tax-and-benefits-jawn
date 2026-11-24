---
name: Agency data boundaries
description: Decisions for isolating synthetic agency records and assigning each request to one agency.
---

**Rule:** Ordinary production agency access remains exact-host selected, with separate SQLite/upload stores and explicit program-rule bindings. The shared development preview may select a synthetic workspace through server-stored, expiring, host-and-identity-bound context, but that context is never authorization. Staff remain restricted to their verified agency; only an explicit, reason-required, time-limited platform-owner grant permits cross-agency staff operations. Never treat a caller-supplied agency ID or forwarded header as permission.

**Why:** Separate stores protect single-agency SQL and prevent accidental data mixing. The user requested platform-wide ownership without agency administrators being able to revoke that role, and explicitly chose audited access rather than an invisible bypass. Dated applications still need the appropriate historical rule family.

**How to apply:** Give each new agency validated configuration, isolated stores, and explicit rule-set IDs; production requires verified exact hostnames. Preserve owner access independently of agency/provider settings. Development context never replaces staff, applicant, person or partner authentication; never carry it across identities or into production. Before live data, verify trusted ingress, audit retention, recovery, and agency-approved legal/security requirements.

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

**Rule:** Maryland must never be the default loaded account or agency. Every product role must have explicit frontend and backend workflows, checked for technical correctness, domain logic, visual consistency, accessibility, and human-centered usability.

**Why:** The owner explicitly required a non-Maryland default and end-to-end role-specific workflows, not merely different role labels or hidden buttons. They reiterated that usability matters alongside safety for all of these workflows.

**How to apply:** Check startup, host routing, agency selection, rule bindings, session restoration, and visible branding together. For every role, check discoverability, understandable status, next actions, handoffs, error recovery and preservation of entered work as well as permissions. Preserve Maryland as an explicitly selected supported jurisdiction; do not satisfy the requirement by relabeling its existing data or silently weakening agency isolation.

**Rule:** Entry should depend on the returning user's own context, with neutral entry and agency selection as the default when no valid personal selection exists.

**Why:** The owner requested remembered user context rather than a fixed jurisdiction default.

**How to apply:** Bind remembered selections to the current authenticated identity and recheck authorization. Never carry the previous browser user's account into another person's session, infer authentication from a saved selection, or restore an expired owner elevation grant.

The user wants at least ten realistic jurisdiction-based sample agencies and cases clearly labeled as test data, using the actual rules applicable to their case dates. These development fixtures demonstrate loading records into isolated agency stores; they do not limit the product to a demonstration or imply that government agencies are clients or live systems are connected.

**Why:** The user explicitly distinguished realistic presentation from real agency participation and clarified that “test data” is the right owner-facing term; “synthetic” caused confusion.

**How to apply:** Use recognizable jurisdictions with fictional agency branding and visible test-data labels. Keep `is_synthetic` as an internal field name unless a separately approved schema change renames it. Preserve per-agency database boundaries and do not treat realistic names as policy approval, live credentials, or permission to collect real resident data.

Do not derive state categorical-income tables from rounded federal limits or assume state tables follow the October federal fiscal-year clock. Distinguish exact source effective dates from a conservative source-review boundary when an end date is unstated.

**Why:** Official state tables use different rounding and update calendars; current official pages can also mix newly dated tables with older narrative paragraphs.

**How to apply:** Verify the specific primary-source table and application date, retain unresolved conflicts and coverage limits, and refuse unsupported date substitution rather than describing a federal-only calculation as complete state eligibility.

For document retention, a primary citation must govern the specific record category, custodian, and start event before it can justify an app schedule. Medicaid's federal records rule is directed to state agencies; IRS preparer-copy requirements apply to signing preparers and do not automatically govern taxpayer uploads or benefits files. State records schedules likewise need a confirmed agency/contract relationship before applying to a platform copy.

**Why:** The federal sources surfaced during retention work govern different record owners and triggers; applying their periods to the platform without establishing applicability would create a false compliance claim.

**How to apply:** Keep unconfirmed policies inactive, describe exactly which records each source covers, require explicit state/local sources for state-scoped schedules, and refuse real uploads until a reviewed policy matches the actual workflow. Do not turn a live-data authorization requirement into a blocker on isolated synthetic fixtures and development tests.

Stage relevant donor parameter records, including competing copies, as evidence; release only exact scopes independently verified against primary authority. A donor's approved label is not approval in this app.

**Why:** The owner chose broad staging and narrow release after finding source conflicts. A single disputed table should not block unrelated work, and a workflow must not borrow an unrelated value to proceed.

**How to apply:** Reuse existing version binding and proof paths. Preserve source versions, record units and the applicable period, distinguish actual effective dates from review cutoffs, and make missing or overlapping references visible without substituting a general federal rule.

**Rule:** Synthetic development accounts must exercise persistent database-backed workflows through normal authentication, not just role descriptors or screenshot fixtures.

**Why:** The owner wants realistic, populated work for every role so development can reveal actual handoff, access and usability problems. Only platform owners may work across agency boundaries.

**How to apply:** Reuse existing datasets and domain services, preserve existing accounts and records, and distinguish generated scenario descriptions from provisioned identities and executable workflows. Explain the shared development address without implying shared permissions; never publish test credentials or enable synthetic access in production.

**Rule:** Before changing public catalog, role, or case-data persistence, reconcile the project's existing architecture research with the actual database topology, schemas, migrations, seeds, tenant boundaries, and runtime. Do not infer that a shared database is appropriate from generic practice alone; evaluate multi-tenant scale and the specific government-regulated operating context before recommending a storage boundary.

**Why:** The owner paused catalog implementation until the existing storage research and regulated multi-tenant architecture are reconciled. A premature database choice could put public catalog data, roles, executable rules, and resident case evidence in the wrong trust boundaries.

**How to apply:** Locate and verify the existing research and live data paths before proposing schema or tenancy changes. Keep the catalog, role authority, rules engine, and program/agency case records conceptually distinct; recommend their physical placement only after evidence-based architecture review and owner direction.
