---
name: AI provider routing
description: Product constraints for model selection, agency controls, and shared development use.
---

Model routing should be scoped to an agency/tenant and an explicitly defined task. Agency administrators may configure task routes within the platform owner's provider controls; platform owners must retain global control and recovery access. Shared Replit-managed model usage is for synthetic development only, not production.

Provider setup is an enabling component of the national platform, not a substitute for integrating its policy packages, program workflows, portfolio capabilities, and jurisdictional coverage.

Keep three kinds of evaluation distinct: symbolic rules execution and proof, application contract/regression tests, and LLM behavior-quality evaluation. A passing Z3 run or mocked provider test does not establish that prompts and model outputs have been measured across a reviewed evaluation set and compared between versions.

**Why:** The owner approved agency and owner controls together, limited shared Replit billing to development, and corrected scope drift toward treating provider configuration as the platform's purpose. Public-benefits workflows process sensitive information, so provider choice must not bypass tenant isolation, program separation, consent, or human decision boundaries.

**How to apply:** Keep credentials server-side; expose only installed, owner-approved adapters and models; audit configuration and calls; require synthetic data for shared development models; keep the deterministic rules engine authoritative and final decisions with authorized staff. When reporting AI readiness, assess the three evaluation layers separately and verify model-eval datasets, scorers, experiments, and trace access before claiming a repeatable LLM quality loop. Do not claim contract-specific routing until a trusted contract-to-case mapping exists.
