---
name: Agency data boundaries
description: Decisions for isolating synthetic agency records and assigning each request to one agency.
---

**Rule:** Select an agency only from an exact validated request hostname. Keep each agency's SQLite database and upload directory separate; never trust an agency ID or forwarded-host header supplied by a request. Keep the default agency's existing store assigned to it without copying or relabeling data. Explicitly bind partner rules per agency, and retain the dated rule history in the jurisdictional family selected by the agency's SNAP binding.

**Why:** The current services use single-agency SQL. Separate stores enforce the boundary without a risky broad schema migration. The current SNAP profile points at FY2027, while sample applications can be older and still need the matching FY2026 rules.

**How to apply:** For another synthetic agency, validate its profile, assign an unused exact hostname, separate SQLite/upload stores, and explicit rule-set IDs. Before any live data, verify trusted ingress behavior and the agency-approved identity and security requirements; this development boundary is not production authorization.
