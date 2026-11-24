# Tenant controls: memory cross-reference

**Reviewed:** 2026-11-24
**Scope:** Compare every indexed `.agents/memory` topic with the current platform mission and this project's tenant-control implementation. This supplements [the storage-boundary review](../research/managed-storage-boundary-review.md); it does not replace current code, configuration, or tests as evidence of behavior.

## Mission lens

The current `README.md` describes a white-label, rules-as-code public-benefits and tax platform for applicants, caseworkers, community partners, and owners. Federal, state, and local services may appear in one experience while agency- and program-scoped rules, evidence, consent, and decisions remain distinct. `replit.md` reinforces that a shared participant experience must not combine SNAP and Medicaid rules, evidence, or outcomes.

The product mission requires understandable services, correctly scoped authority, protected records, and accountable human work. It does **not** require a fixed number of sample agencies, fixed local database files, particular internal names, or a particular routing mechanism. Existing frontend or backend placement is not a reason to preserve a feature: assess both what it lets a real user or operator do and whether its implementation follows a recognized, proportionate pattern. Unjustified controls and screens are candidates for removal or redesign, not protected by their current location.

## Current implementation assessment

### Mission-aligned controls present in code

- Requests use a configured exact host to select an agency. Unknown hosts fail closed; agency IDs and forwarded-host values supplied by the caller do not grant access.
- Staff identity comes from server-verified Clerk authentication, and access is checked against the selected agency and program assignment. Agency staff and platform owners are distinct.
- Platform-owner agency access is a separate, audited, host-bound grant. The current code expires an agency grant after **15 minutes**; the owner setup code expires after **30 minutes**. Those are implementation values, not legal requirements.
- Program and jurisdiction authority are conceptually separate from staff membership. The current tenant profile is still limited to one state code and static program bindings; other rule/catalog code may add relationships, so this profile shape alone does not establish complete local, state, and federal program composition.

These patterns support real jobs: keeping one agency's records from another agency's staff, limiting staff to assigned work, and letting platform operators troubleshoot without silently becoming agency staff. Verified identity plus tenant membership and authorization is a recognized multi-tenant pattern. Exact-host routing and a temporary owner grant are possible implementations, not universal requirements.

### Gaps and questionable implementation choices

1. **Fixed development agencies are not the product.** All configured profiles are marked development-only; the runtime rejects live profiles. Startup opens a local SQLite store for every configured profile, and the router requires at least one agency. Removing profiles without redesigning startup would make the app fail. The owner has since directed removal of the preloaded agency profiles, their separate files, generated accounts/cases, and startup sample setup. This supersedes the older memory instruction to retain ten sample agencies.
2. **Per-agency files are not an independent security boundary here.** One application process opens all agency databases. Isolation is therefore enforced mainly by application routing and authorization, not by separate database credentials or network boundaries. OWASP recognizes separate databases, schemas, shared tables with enforceable row policies, and hybrid designs; a separate file alone does not prove independent isolation.
3. **File permissions are inconsistent.** The ten checked agency SQLite databases, their WAL/SHM files, and VITA files are mode `0644`; the checked data directories are mode `0755`. The platform database and its WAL/SHM files are mode `0600`. `openDatabase()` does not set a restrictive mode. Current records are development records, not evidence of a client-data incident; this setup must not be reused for real household information without correcting storage protection.
4. **Recovery is local, not a production backup boundary.** Agency recovery copies the database and uploads with checksums but does not encrypt that recovery unit. The existing storage review correctly says this is not an encrypted off-site backup service or production recovery certification.
5. **Verification is bounded.** Thirty-six focused tests passed for agency isolation, runtime configuration, staff identity boundaries, platform-owner access, and neutral entry. The tests use in-process identity setup; they do not prove the complete deployed path with a real Clerk session, production persistence, or production ingress.

### Recognized practice versus local choices

OWASP's [Multi-Tenant Application Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html) says to establish tenant context early, bind it to verified identity and current membership, and test the deployed data-access path. It describes multiple database-isolation strategies rather than mandating one. It also cautions that separate databases only create a stronger boundary when credentials, network access, administration, and backups are separately controlled. AWS's commercial [SaaS Lens tenant-isolation guidance](https://docs.aws.amazon.com/wellarchitected/latest/saas-lens/tenant-isolation.html) likewise says the strategy is not universal and depends on the domain, compliance needs, and deployment model. These are relevant architecture references, not proof of government compliance or evidence that this app is production-ready.

Accordingly:

- **Keep the mission requirement:** agency membership and program authorization must prevent unauthorized cross-agency and cross-program access; platform-owner authority stays separate and accountable.
- **Do not confuse the requirement with its current implementation:** exact hostnames, local SQLite files, fixed profile IDs, and a 15-minute grant are not themselves the mission. Keep or replace each only with an evidence-based rationale.
- **Question the fixture setup:** ten preloaded agencies and startup-created records do not represent a real customer onboarding capability and conflict with the owner's current removal direction.
- **Do not claim compliance certification:** OWASP is engineering guidance, not a government authorization or a determination that this product meets every agency contract or legal control.

## Complete memory index cross-reference

All 27 topic links in `.agents/memory/MEMORY.md` resolve to 27 tracked topic files; the index itself is also tracked. Each topic was read in full. “No direct tenant effect” means its contents were reviewed and do not establish or change tenant access behavior; it does not claim that unrelated code paths were audited in this review.

| Memory topic | Cross-reference and disposition |
| --- | --- |
| `MEMORY.md` | The index contains 27 unique topic links; all resolve to tracked files. Its brief topic descriptions are navigation aids, not proof that an implementation is current. |
| `agency-data-boundaries.md` | Exact-host selection, verified membership, separate owner authority, program-to-jurisdiction separation, neutral entry, identity-bound selection, effective-date rules, retention scope, and record provenance align with the mission. Current code verifies several access controls but not the full policy/source requirements. Its earlier requirement to keep ten populated sample agencies is superseded by the owner's later removal direction; shared routing and the replacement storage architecture remain separate decisions. |
| `project-knowledge-sources.md` | Its instruction to use current code/config/tests for implementation facts was followed. Its instruction to reuse prior research instead of repeating broad discovery supports using the existing storage review rather than duplicating it. Task-history, Git branch, Replit API, procurement, and QC-source notes do not change this tenant assessment. |
| `host-routing-tests.md` | The explicit-`Host` test-client requirement matches the exact-host isolation tests. It is test guidance, not a requirement that every deployment use host-based selection. |
| `browser-verification.md` | Its warning that fixture identity is not real identity-provider verification matches the test limitation above. Its UI, upload, mobile, and keyboard checks do not establish tenant controls. |
| `build-dependency-licenses.md` | License review for build-tool changes has no direct tenant-control effect. |
| `communications-product-direction.md` | Agency-specific consent, credentials, delivery authorization, inbound ownership, and retention are mission-aligned tenant boundaries. The communication providers and live-channel workflows were not assessed by this tenant review. |
| `sqlite-wal-backup.md` | Its warning not to remove sidecars from a live database is relevant: the observed WAL/SHM files were inspected, not deleted. It explains safe recovery checks, not permission to use the current files for real records. |
| `staff-history-privacy.md` | Resolving staff actors only within the selected agency supports the tenant boundary. This review did not trace every historical audit projection. |
| `live-code-project-boundaries.md` | The instruction to distinguish current code from sibling repositories and prior reports was followed. This review did not import sibling code or claim portfolio-wide capability. |
| `public-benefits-platform-direction.md` | The nationwide public-benefits/tax mission, distinct federal/state/local authority, separate program data, human decisions, white-label operation, and unified resident journey are product direction. They support keeping agency and program authorization separate, but memory itself is not proof that all workflows exist. The RAG, AI, tax, submission, source inventory, provider, IEE, QC, and portfolio statements are outside this tenant-control verification. |
| `partner-api-portal-direction.md` | A partner portal belongs in the platform mission, but its specific data permissions and consent flows were not tested here. |
| `z3-runtime.md` | Solver initialization, proof generation, and runtime-specific testing do not determine agency tenant access. |
| `cpc-assumption-checking.md` | Proof-reference and parser interoperability guidance has no direct tenant-control effect. |
| `ignored-validation-source-data.md` | Validation-source availability is unrelated to the runtime tenant boundary; no missing source-data issue was part of these checks. |
| `qc-sidecar-validation.md` | The separate QC product boundary supports not merging QC tenancy into this app by assumption. QC's own controls were not audited here. |
| `white-label-qc-handoffs.md` | Adapter boundaries and QC handoffs are relevant to the larger product family, not proof of this app's tenant authorization. |
| `guidance-withdrawal.md` | Safe withdrawal and publication of policy guidance are not tenant-selection controls. |
| `modular-project-structure.md` | The instruction to keep modules and knowledge topics focused supports this separate companion report. It is repository guidance, not an application permission. |
| `platform-design-language.md` | White-label identity, role-specific journeys, public jurisdiction context, plain language, and real-authentication evidence align with the product mission. Historical design, Miro, USWDS, and page-quality notes do not establish tenant authorization; signed-in UI was not verified in this review. |
| `follow-up-task-threshold.md` | Task and follow-up handling is agent process, not a product tenant control. |
| `ai-provider-routing.md` | Tenant/task-scoped model routes and owner recovery access align with white-label operation. Provider credentials, routing, shared billing, and model behavior were not tested in this review. |
| `development-account-access.md` | Identity-bound agency selection and the rule that selection is not authorization align with the current security model. The actual Clerk browser sign-in path was not verified here. |
| `miro-native-document-sync.md` | Miro widget and table update procedures have no tenant-control effect. |
| `case-lifecycle-boundaries.md` | Keeping filing, human determination, notice, publication, and external delivery distinct supports accurate casework. Those lifecycle transitions do not establish tenant isolation and were not tested here. |
| `contributor-authorship.md` | Authorship and AI-contribution attribution do not alter tenant controls. It reinforces that Git metadata is not proof of independent review. |
| `drive-evidence-uploads.md` | Drive permissions and checksum checks matter for external evidence preservation, not the app's current agency request path. No Drive data was used as proof of runtime behavior. |
| `reviewed-reference-coverage.md` | Versioned rule-date coverage and publisher scope support policy governance, but do not select or authorize a tenant. |

## Recordkeeping and next decision

This report is a focused companion to the existing storage-boundary review, not a new source inventory or a product feature. The existing review remains the detailed storage-options record. The memory entry that asks for ten preloaded agencies now conflicts with the owner's removal direction; it should be corrected only after the owner confirms the memory edit. No application source, database file, profile, or account was changed for this report.
