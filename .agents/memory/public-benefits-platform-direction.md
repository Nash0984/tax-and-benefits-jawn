---
name: Public-benefits platform direction
description: Product goals for cross-level benefits navigation and auditable AI-assisted decisions.
---

The intended product includes all Philadelphia City programs that can be identified, not only Department of Revenue programs. It should offer one applicant experience across federal, state, and local programs while keeping each program's rules, evidence, effective dates, outcomes, and administering authority distinct.

The product direction is a neuro-symbolic platform with large language models and auditable decisions. The user clarified that audibility means meeting applicable jurisdictional legal requirements for tax and benefit programs, both generally and in determinations.

The intended end state is complete applications submitted to the responsible governing authorities, not only eligibility discovery or links to external sites. Development must remain synthetic-only. The user confirmed that the project has no actual client/agency data; configured jurisdictions are not themselves evidence that content came directly from or is endorsed by a state government. Actual transmission must wait for each authority's approved interface and documented permission, consent, and data-handling requirements.

The user wants multiple LLM provider options rather than a single-provider commitment; no provider has been selected for this app.

Provider settings should support both agency-level controls and task-specific provider choices, while preserving the owner's independent sign-in and ability to recover settings.

**Why:** The user explicitly said the platform should cover all City programs, combine federal/state/local programs in one experience, use neuro-symbolic methods with LLMs, meet jurisdictional legal auditability requirements, submit completed applications to governing authorities, support many model providers, and preserve owner access. They also clarified there is no actual client/agency data and configured jurisdictions are not evidence of direct state-government sourcing. No actual authority integration or transmission permission is established in this development workspace.

**How to apply:** Map and verify authoritative program sources before implementation; do not infer government endorsement from a configured jurisdiction. Present related programs together without merging their decision rules. Keep outcomes reproducible and show applicable policy source/version, calculation facts, and review history. Verify jurisdictional legal requirements before enabling a tax or benefit determination, and define the LLM's role so its inputs, outputs, and influence can be audited. Keep provider choices configurable and auditable, with owner sign-in and settings recovery independent of provider health; build and test with synthetic fixtures, label external links as handoffs, and never represent a simulation as an official submission.
