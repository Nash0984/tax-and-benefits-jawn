---
name: Agency data boundaries
description: Decisions for isolating synthetic agency records and assigning each request to one agency.
---

**Rule:** Ordinary agency access must remain exact-host selected, with separate SQLite/upload stores and explicit program-rule bindings. The user approved a separate audited platform owner above agency owners: only an explicit, reason-required, time-limited owner grant may select another agency for staff operations. Never treat a caller-supplied agency ID or forwarded header as permission. Keep applicant/person/partner requests outside this exception.

**Why:** Separate stores protect single-agency SQL and prevent accidental data mixing. The user requested platform-wide ownership without agency administrators being able to revoke that role, and explicitly chose audited access rather than an invisible bypass. Dated applications still need the appropriate historical rule family.

**How to apply:** Give each new agency validated configuration, a unique hostname, isolated stores, and explicit rule-set IDs. Preserve owner access independently of agency/provider settings, and require traceable elevated entry rather than weakening ordinary tenancy. Before live data, verify trusted ingress, audit retention, recovery, and agency-approved legal/security requirements; development checks are not production authorization.

For document retention, a primary citation must govern the specific record category, custodian, and start event before it can justify an app schedule. Medicaid's federal records rule is directed to state agencies; IRS preparer-copy requirements apply to signing preparers and do not automatically govern taxpayer uploads or benefits files. State records schedules likewise need a confirmed agency/contract relationship before applying to a platform copy.

**Why:** The federal sources surfaced during retention work govern different record owners and triggers; applying their periods to the platform without establishing applicability would create a false compliance claim.

**How to apply:** Keep unconfirmed policies inactive, describe exactly which records each source covers, require explicit state/local sources for state-scoped schedules, and refuse uploads until a reviewed policy matches the actual workflow.
