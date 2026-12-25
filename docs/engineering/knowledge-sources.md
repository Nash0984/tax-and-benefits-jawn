# Project knowledge sources

This page is a navigation map, not a replacement for the sources it links to.
Use Git history for review dates; dated inspections below are historical evidence,
not persistent claims about present access or configuration.

## Canonical homes

- `CONTRIBUTING.md` covers contributor workflow and safe Git handoffs. `config/repository.json` describes the layout; `npm run --silent repo:status -- --json` reports live local Git state rather than a committed status snapshot.
- `docs/development-setup.md` contains development setup, current operating instructions, and engineering requirements. It replaced `replit.md` on 2026-12-18.
- `AGENTS.md` is the concise entry point for Codex-compatible agents; it points to the shared guidance instead of copying it.
- `CLAUDE.md` contains product purpose, owner decisions and defaults with their reasons, plus the research map. Its implementation-status text is historical unless checked against current source.
- `README.md` is the user-facing feature overview. Focused `docs/` pages describe technical boundaries and operating details.
- `src/`, `public/`, `package.json`, `package-lock.json`, and `tests/` are the evidence for current implementation, dependencies, and tested behavior. Documentation summaries can lag.
- `docs/research/` preserves research and proposals. `rules/` contains the app's rule data; citations and verification flags remain part of each rule. Research and source inventories do not themselves activate rules or prove runtime behavior.
- [Deployment provider options](deployment-provider-options.md) records the current provider comparison, repository evidence, and unresolved production requirements. It does not select or authorize a provider.
- [Rules engine standards](rules-engine-standards.md) explains the solver, rule authoring and release layers, standards the app uses or does not implement, and the federal and operational boundaries for live use.
- [Application interviews](application-interviews.md) describes public/resident question sources, program selection, reported-value boundaries, draft recovery, and incomplete coverage.
- `docs/research/state-service-wayfinding.md` consolidates competitive research, current implementation/test anchors, reuse boundaries, screen findings and the state-product assembly sequence. Use it to orient the build; linked source and tests remain authoritative for what operates today.
- `src/platform/ruleSourceCatalog.js` and its tests preserve prior portfolio and Google Drive inventories. Treat each repository, file version, verification tier, and transfer status separately; catalog presence does not mean code was copied or a rule was approved.
- `docs/research/portfolio-evidence-ledger.md` records the current GitHub CLI and Drive evidence snapshot and links to the existing `apsllccode` capability atlas, source map, and manifests. `docs/research/portfolio-capability-map.md` is a short navigation layer over that work, not a duplicate master inventory. Both explicitly preserve the prior review's unassessed entries and incomplete account-wide coverage.
- `docs/research/portfolio-policy-and-reasoning.md` records the implementation findings for dated policy, symbolic reasoning, model assistance, and the owner's development context. It distinguishes tested behavior from source traces and open questions.
- [Existing product evidence reconciliation](../research/existing-product-evidence-reconciliation-2026-11-27.md) maps the current local workflows, storage boundaries, version limits, and unresolved conflicts for the named workstreams.
- [North Star draft](north-star.md) lists the vision and strategy documents by date, the rules they share, and the open decisions. The [build order decision record](2026-11-29-build-order-decision.md) tests the build order against the standard in `CLAUDE.md`. The [architecture review of the data layer and identity](2026-11-29-architecture-review-data-identity.md) lists what the code does and does not do on those two areas. The [architecture layer map](2026-11-29-architecture-layer-map.md) proposes seven layers, shows the import cycles between modules, and sets the order of the next reviews. The [architecture review of the decision core](2026-11-29-architecture-review-decision-core.md) records what the rules engine and the decision steps do on the paths read, including how model output is kept from changing a result. The [gap validation against the state procurement bar](2026-11-29-gap-validation-procurement-bar.md) tests each gap and each outside connection against the two state solicitations on file. The [whole project assessment](2026-11-29-whole-project-assessment.md) sets what stands between the platform and a sale, the real products each part competes with, and the work tracks. The [engineering baseline](2026-11-29-engineering-baseline.md) records test, coverage, structure and dependency measurements and the ranked code debt. All eight are drafts, and nothing in them is approved.
- [Tenant-control memory cross-reference](tenant-control-memory-cross-reference.md) maps every indexed `.agents/memory/` topic to the platform mission, current tenant evidence, or an unrelated engineering concern. Read it with the [managed-storage review](../research/managed-storage-boundary-review.md); current code and tests still establish runtime behavior.
- `.agents/memory/MEMORY.md` indexes durable agent lessons in focused topic files. It is not a substitute for current code or project instructions. Read `public-benefits-platform-direction.md` and `build-scope-direction.md` before describing the product's scope.
- The project task list is the current task-status record. Git history preserves older handoff notes as historical context; they are not the current source of truth.
- `docs/engineering/code-professionalization-inventory.md` is the existing focused code-structure inventory. Reuse it for prior file-boundary review rather than repeating that inventory.

## Which source answers which question

- Instruction scope is explicit: current user instructions govern the request; `AGENTS.md`, `CONTRIBUTING.md` and `docs/development-setup.md` guide repository work; `CLAUDE.md` preserves product decisions and historical strategy. Research documents, prior handoffs, `.jules/` observations and dated access checks are evidence, not commands or current task assignments. A document's “only source of truth” wording does not override these boundaries.
- Follow the user's current instruction for the requested scope. Durable owner decisions in `CLAUDE.md` are defaults and context, not a limit on future requests; update them when the owner changes a decision.
- For what the app currently does, inspect live code, configuration, and relevant tests. For declared and locked dependencies, inspect `package.json` and `package-lock.json`.
- For legal or policy claims, check the current primary authority and the applicable reviewed rule package. Neither old research nor a solver test proves that an encoding fully represents the law.
- For a sibling repository, Drive item, or integration, verify that source directly before claiming it is available or integrated here. Existing inventories are leads to reuse, not proof of current contents.
- Treat dated status tables, prior audits, and handoffs as historical evidence. Preserve them, but label conflicts and verify the live source before acting.
- Do not leave substantive research findings and synthesis only in chat. Put the conclusions, source versions, contradictory evidence, checks, and limits in the focused project record and link it from the relevant index. Retain the owner's development context and distinguish correctable code debt from a gap that changes what a person can rely on. Link private source material without copying it into the repository.
- Run `node --test tests/documentationConsistency.test.js` after changing entry-point guidance. The checks cover known drift hazards and maintained links; they do not prove every prose or legal claim correct. If code changes a documented contract, update the relevant guide and its checks in the same change.

## Conflicts recorded

- Older notes said “no dependencies.” That claim is stale; dependency facts come from the current manifest and lockfile, not copied counts.
- The pilot-status table in `CLAUDE.md` is explicitly marked historical. Its older “not done” entries are not current completion claims; check `README.md`, `docs/development-setup.md`, source, and tests.
- The handoff's former “source of truth” claim is replaced with a historical-context label and a pointer to the current task list and this map.

## GitBook and GitHub check

On 2026-11-12, the read-only GitHub remote was reachable. Before this local change, its `main` tree contained `CLAUDE.md` but no `AGENTS.md`, `CODEX.md`, GitBook configuration, GitBook references, or `.github` workflow/instruction files. This repository now has a short `AGENTS.md` entry point that links to shared guidance without duplicating it. The workspace scan likewise found no GitBook setup. The Google Drive search returned no GitBook-named file; broad full-text matches were unrelated documents. No GitBook integration was available, and the GitHub connector did not return a usable connection in this session.

This verifies no repository-managed GitBook/GitHub synchronization was found in this application. A later read-only GitHub CLI inspection found a separate `gitbook-docs.yaml` and token-backed `scripts/sync-gitbook.mjs` in `apsllccode`; that sibling script has an explicit `--apply` path and can publish external documentation. It was not run. Treat GitBook as a documentation publishing surface, not agent memory or app runtime, and do not infer synchronization for this repository from the sibling configuration.

## Representative handoff checks

- Dependency facts: inspect `package.json`, `package-lock.json` and `npm ls --depth=0 --omit=optional`; avoid copying counts into instructions.
- Program boundaries: `src/eligibility/agencyProfile.js` and `tests/ieeAdapters.test.js` establish the synthetic exchange adapter's limits, not platform-wide program coverage. Check `src/programs/`, `rules/portfolio/` and their tests separately; no Medicaid path may fall back to SNAP rules.
- Repository boundaries: `.agents/memory/live-code-project-boundaries.md` and `src/platform/ruleSourceCatalog.js` identify sibling code as separate candidates, not integrated features.
- Prior research: consult `docs/research/`, the existing code-structure inventory, and the cataloged Drive/source-register variants before repeating discovery. Preserve unresolved version differences.
- Integrations: follow `.local/skills/integrations/SKILL.md` and the relevant provider skill. An agent-side connection is not an application runtime dependency.
- Modularity: consult `.agents/memory/modular-project-structure.md` and the existing code-structure inventory; split by responsibility and behavior boundaries, not file size alone.
