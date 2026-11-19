---
name: AI provider routing
description: Product constraints for model selection, agency controls, and shared development use.
---

Model routing should be scoped to an agency/tenant and an explicitly defined task. Agency administrators may configure task routes within the platform owner's provider controls; platform owners must retain global control and recovery access. Shared Replit-managed model usage is for synthetic development only, not production.

Provider setup is an enabling component of the national platform, not a substitute for integrating its policy packages, program workflows, portfolio capabilities, and jurisdictional coverage.

Keep three kinds of evaluation distinct: symbolic rules execution and proof, application contract/regression tests, and LLM behavior-quality evaluation. A passing Z3 run or mocked provider test does not establish that prompts and model outputs have been measured across a reviewed evaluation set and compared between versions.

Use NIST AI RMF as voluntary risk-management guidance, not a certification claim or fixed checklist. NIST's September 2026 ARIA Evaluation Planning Manual scopes evaluation to the use case and combines model testing, red teaming, and user testing. References: https://airc.nist.gov/AI_RMF_Knowledge_Base/AI_RMF/Core_And_Profiles/5-sec-core and https://doi.org/10.6028/NIST.AI.200-3.

**Why:** The owner approved agency and owner controls together, limited shared Replit billing to development, and corrected scope drift toward treating provider configuration as the platform's purpose. Public-benefits workflows process sensitive information, so provider choice must not bypass tenant isolation, program separation, consent, or human decision boundaries. NIST guidance reinforces use-case-based measurement rather than an invented universal score.

**How to apply:** Keep credentials server-side; expose only installed, owner-approved adapters and models; audit configuration and calls; require synthetic data for shared development models; keep the deterministic rules engine authoritative and final decisions with authorized staff. When reporting AI readiness, assess the three evaluation layers separately; tailor model tests, adversarial tests, and user testing to each use case; document what cannot be measured; and verify datasets, scorers, experiments, and trace access before claiming a repeatable LLM quality loop. Do not claim contract-specific routing until a trusted contract-to-case mapping exists.
