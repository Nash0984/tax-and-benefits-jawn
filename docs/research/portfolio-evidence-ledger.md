# Portfolio evidence ledger

**Historical source table checked:** 2026-11-13; **live access refresh:** 2026-11-19
**Purpose:** Track which portfolio sources were checked, at what revision, and what remains unknown. This points to existing inventories instead of copying their contents into another master file.

For the November 21 implementation traces, dated policy findings, AI/formal
reasoning distinctions, and verified development context, see
[Portfolio implementation findings](portfolio-policy-and-reasoning.md).

## Source boundary

The current package is `jawn_the_younger`; this ledger retains
`income-verification-screens` as the historical source name. Sibling repositories
can contain related channels, overlapping implementations, or separately bounded
products in the same portfolio. A source reference does not integrate a sibling's
code, database, rules, or user records here. The owner authorizes review and
deliberate reuse of owned repositories, but authorization does not establish that a
source is technically or legally correct.

GitHub CLI currently exposes the eight repositories listed below. That is an access snapshot, not an account-wide Replit/GitHub/project census. Google Drive and earlier portfolio reports contain additional inventories. The existing capability atlas itself says its project coverage is incomplete.

## Live source refresh — 2026-11-19

### GitHub and workspace reachability

The GitHub source-control connector returned no usable connection. The authenticated GitHub CLI did return the eight repositories visible in the owner’s repository listing. That listing does not establish access to every organization, collaborator repository, Replit project, or Drive/shared-drive item.

| Repository | Current GitHub `main` |
| --- | --- |
| `apsllccode` | `23c14e4bf47783c40e2fb75f0c289f8001f4ca01` |
| `income-verification-screens` | `5f2275ecff3d55be2b81cfc69288e9c2b4d5a1af` |
| `qc_platform` | `566b53072caaa6a16d504d02cb0762db6253bcdf` |
| `qc_platform_ag` | `d0a01ca6428f3ca7a58c10522eaadb9bafc7e336` |
| `jawnarch` | `a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89` |
| `JAWNmono1` | `09aaa591140bddbbc02ff50018860e80388f34c4` |
| `og2` (archived) | `584310cb36bb774e987e2658d8c7f95f871de42f` |
| `ogqc1` (archived) | `a34c03c635994bfea9819d8865ae0508f0827074` |

At review start, the workspace was clean at local `HEAD` `b6371133f758ce0a963b2759f16a0ba5840e67fb`, six commits ahead of the GitHub `income-verification-screens` `main` above, with no remote-only commits. These local changes have not been published. This is the live branch relationship; the earlier `repo:status` comparison against its older tracking ref is not current.

Since the November 13 review pins, `apsllccode`, `qc_platform`, and `income-verification-screens` have advanced substantially. GitHub compare responses cap the returned changed-file list, so their current changed paths and capabilities have not been exhaustively reconciled here. The November 13 source counts and assessment states must not be presented as current. `jawnarch`, `JAWNmono1`, `qc_platform_ag`, `og2`, and `ogqc1` remain at the revisions in the historical table.

### Research and external evidence

The read-only Drive review sampled the November consolidated baselines for `income-verification-screens`, JAWN, IEE, QC, VITA, and their service-design/accessibility/AI-governance materials, plus the workspace-wide neuro-symbolic audit. These are product-authored plans and status snapshots, not independent certification. Some are stale or conflict with current application scope; statements in them about accessibility conformance, architecture, rules coverage, or release status need direct source and test evidence before reuse. The review did not read every Drive file or archive body.

Relevant Notion searches returned no product research; a Miro content search returned no matching boards. This is only a search of the connected Notion and Miro spaces, not proof that no related material exists elsewhere.

The latest GitHub `standards` check on `income-verification-screens` `main` did not start because GitHub reported an account billing/spending restriction. This is not a code-test result. The local task workspace separately passed `npm test` (507 tests), `npm run build`, and the configured standards checks (18 tests; 923 tracked files had no standards failures). Local dependency, SAST, and sensitive-data scans returned no findings for this workspace; they did not scan the sibling repositories. A lockfile inventory found 154 packages and no missing license declarations, while preserving third-party license notices and reviewing the USWDS assets and dual-license dependencies remain release obligations. An ad-hoc public-directory browser smoke checked listing counts, filters/search, JavaScript errors, and overflow at 390/768/1280px; it did not exercise authenticated screens. The older standalone `check-program-directory-browser.js` still fails an obsolete anonymous-view assertion and is not a passing verification gate.

The current public directory contains 28 program families and 27 jurisdiction-specific listings. Its source explorer maps 291 packages across 21 families; seven families are explicitly reported as unmapped in that source index. This is a useful catalog-coverage view, not proof of all programs, current law, eligibility, an application path, or a live government connection.

No whole-source audit of the three advanced repositories was completed in this refresh. In particular, their newer code and documentation remain unreviewed at source level; do not infer portfolio-wide product readiness from this listing or from the sampled Drive plans.

## Historical repository evidence (2026-11-13 snapshot)

| Project or source | Version checked | What the source contains | Evidence state and limitation |
| --- | --- | --- | --- |
| `income-verification-screens` workspace | Local HEAD `8daeadaa833c0a7acdc08ec202279e396814c2c1`, 2026-11-13 | Current applicant, caseworker, partner, agency-owner, platform-owner, policy, source-registry, rules, audit, and MCP implementation; `src/platform/ruleSourceCatalog.js` is the owner-facing portfolio source index. | Current source selectively inspected in this task. Catalog, test, and navigation updates in this task are working-tree changes beyond that HEAD. Local workspace differs from GitHub `main` (`0e00bf4b95c84a1f46c39fe9ca4471e2c8f2ed7b`); do not conflate either with the other. |
| `jawnarch` | `a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89`; tree 5,989 entries, not truncated | Integrated IEE, partner portal and mobile work; governed rules, axioms, source registry, seeds and migrations; separate VITA and QC products; partner and Medicaid community-engagement paths. | Prior atlas and selected source review exist. The atlas explicitly distinguishes integrated, partial, documented, and unassessed work; it does not establish full behavioral or legal verification. |
| `JAWNmono1` | `09aaa591140bddbbc02ff50018860e80388f34c4`; tree 5,377 entries, not truncated | Earlier integrated implementation with separate neuro-symbolic engines, rule/parameter seeds, Medicaid work-requirement workflow, SNAP partner work, and its own database migrations. | Prior source map preserves this as a distinct version. Do not assume its behavior matches `jawnarch`. |
| `qc_platform` | `d605b31cdedf801409908c7721b84c933fe98e2f`; tree 1,409 entries, not truncated | SNAP QC sidecar, learned second-look rules, predictive/forecasting logic, source packets, staged jurisdiction options, SQL schema, and synthetic seeds. | Separate QC product and data boundary. Existing readiness/source records are not a verified all-jurisdiction eligibility package. |
| `qc_platform_ag` | `d0a01ca6428f3ca7a58c10522eaadb9bafc7e336`; tree 1 entry, not truncated | One `README.md`. | This exact GitHub tree contains no code, rules, tests, seeds, migrations, or SQL. This finding does not rule out related work in other projects or Drive. |
| `apsllccode` | `dd3945552803a75fe40cf892d6b7420f00cb04c2`; tree 740 entries, not truncated | APS website and docs; portfolio capability atlas and source-file/repository evidence; GitBook configuration and a token-backed, explicit-apply docs sync script. | The repository is also the home of an existing portfolio review, not an integrated benefit application. The GitBook script can publish external documentation and was not run. |
| `og2` | `584310cb36bb774e987e2658d8c7f95f871de42f`; tree 23 entries, not truncated | Historical overview and an embedded QC sidecar archive. | The existing atlas reports that archive contents matched all 148 tracked `ogqc1` files by path and SHA-256; this is a prior recorded check, not a new execution here. |
| `ogqc1` | `a34c03c635994bfea9819d8865ae0508f0827074`; tree 178 entries, not truncated | Earlier extracted QC sidecar and interface work. | Retained as a distinct historical implementation; do not merge its claims with current QC or benefits applications. |
| Google Drive | Selected current metadata checked 2026-11-13; portfolio inventory archive modified 2026-11-12 | The Drive inventory archive and a portfolio-design/verification report point to existing authority, jurisdiction, axiom, policy, and code indexes. | Prior review recorded 26,593 metadata items and 631 archive records, but explicitly did not establish full contents for every archive. This task reused its findings rather than repeating bulk archive review. The indexes have known omissions and are not proof of verified policy. |

## Existing portfolio review to reuse

`apsllccode` at the revision above contains the prior **Capability and product atlas**, source map, repository manifest, source-evidence records, source-file manifest, reconciliation summary, and review record:

- [Capability atlas](https://github.com/Nash0984/apsllccode/blob/dd3945552803a75fe40cf892d6b7420f00cb04c2/docs/software-capability-review/atlas.md)
- [Pinned sources](https://github.com/Nash0984/apsllccode/blob/dd3945552803a75fe40cf892d6b7420f00cb04c2/docs/software-capability-review/sources.md)
- [Review boundaries and checks](https://github.com/Nash0984/apsllccode/blob/dd3945552803a75fe40cf892d6b7420f00cb04c2/docs/software-capability-review/review-record.md)
- [Repository manifest](https://github.com/Nash0984/apsllccode/blob/dd3945552803a75fe40cf892d6b7420f00cb04c2/docs/software-capability-review/repositories.json)
- [Detailed source-file index](https://github.com/Nash0984/apsllccode/blob/dd3945552803a75fe40cf892d6b7420f00cb04c2/docs/software-capability-review/source-files.jsonl)

The existing atlas records 388 catalogue entries: 328 partial-runtime, 27 declared-only, two historical-only, and 31 unassessed. It covers six pinned software repositories and selected Drive/workspace evidence, not every account-owned project. The new live repository check found `apsllccode` advanced beyond the version used by that review and found `qc_platform_ag`, which was not in its six-repository set.

The Drive items reused here are the owner-maintained **Portfolio software design and verification — 2026-11-12** document and **JAWN Private Inventories.zip**. The archive contains existing metadata indexes; the prior inventory itself notes capped/incomplete searches. Do not repeat its already completed archive review or present those counts as national legal coverage.

## What to inspect next

1. Reuse the atlas, source map, full path manifest, and Drive indexes before opening broad searches again. Check pinned revisions first and inspect only changed paths or unresolved claims.
2. Find any additional Replit projects not represented by the eight GitHub CLI repositories or prior source maps. The current CLI list is not a complete account/project listing.
3. For each proposed code transfer, trace its source, callers, schema, migrations, tests, security/data boundary, and license before adapting it. Do not replay sibling migrations into this app.
4. Separate discovered source, source-reviewed rule, executable rule, and verified runtime capability. A cited authority, source count, solver proof, or sibling test is not by itself proof of correct legal encoding.
5. Record new revisions and inspection depth here and in the owner-facing registry. Keep program, jurisdiction, effective-date, verification, and transfer states distinct.

## Owner-facing registry

The live application registry is seeded by `src/platform/ruleSourceCatalog.js`, served through the owner-only `/api/platform/rule-sources` routes, and shown in the **Rules and provenance registry** on `/platform-owner.html`. It is a maintained, reviewable evidence index—not an eligibility engine, a complete account census, or automatic approval to activate policy. Metadata import alone does not execute policy. Explicitly adapted packages can execute through the synthetic program-case workflow below; this does not authorize real-data processing or a live authority connection. Retain documented prior verification and apply the actual owner, agency and legal controls rather than inventing a blanket outside-review prerequisite.

## Governed-source transfer and executable case integration

- **Exact source:** `Nash0984/jawnarch` at `a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89`, every nested TypeScript file under `artifacts/jawn-iee/source/engine/policy/governedRules`. GitHub archive download returned 403; authenticated CLI sparse checkout succeeded at that exact revision. This is one inspected family, not the whole repository/portfolio.
- **Governed family captured:** 122 inspected files, 145 exported occurrences consolidated into 131 definitions with aliases retained, and 105 program/jurisdiction packages. This family supplies federal sources plus 22 states and DC; it is not a portfolio-wide ceiling.
- **Preserved:** original citations, descriptions, IDs, scope and supplied effective dates. Three spread-based aggregate exports are explicitly unresolved in the importer manifest; their leaf definition files were separately inspected/imported. Three requirements without executable assertions remain visible for staff review, not rejected or invented as SMT.
- **Runtime:** `src/rules/portfolioCatalog.js`, the shared Z3 worker, `src/programs/programCase*.js`, and the program-specific partner-evidence service connect these packages to isolated applicant/staff cases, consent-bound signatures, explicit human decisions and idempotent synthetic receipts. Imported TypeScript is parsed as data, never executed. No sibling database migration was replayed.
- **Authority-axiom expansion:** all 48 files under `artifacts/jawn-iee/source/api/db/authority/sources/axiomData` at the same pinned revision were inspected as static data. They supply 195 current packages/372 entries, including federal, all 50 states, DC and selected local sources. The manifest retains 17 unresolved export/scope diagnostics; no unresolved rule was silently rejected. Literal constants, declared SMT types and safe template/array composition are supported without executing sibling code.
- **Combined retained scope:** 300 current packages/503 source entries (487 distinct source rule IDs), with 456 total packages retained for case replay. Source presence is not exhaustive legal coverage; scope/composition questions remain explicit.
- **Re-import at `0acce59c260f5aa563e156a7a0708634f29769aa` (2026-12-06):** both families were imported again from jawnarch main after its rule fixes (Arkansas TEA 12-month limit and $513 income standard, Arkansas SNAP citations, 45 CFR 264.1 for the TANF 60-month limit, FY 2026 SNAP resource text). Result: 301 current packages/503 source entries (487 distinct source rule IDs), 757 total packages retained for case replay; the earlier packages stay as history. The Arkansas TEA time limit now has its own dated package, so Arkansas TEA has two current imported packages, and both stay behind the reviewed dated Arkansas TEA workflows. The importer now skips `.test.ts` files, which check rules and are not policy sources.
- **Verification:** 403 tests passed, including actual unique-result Z3 execution of every retained package. Twelve authenticated/public browser workflows covered the source directory, applicant protection, signing/consent, review, decisions, synthetic submission, dated policy testing/activation/rebinding and responsive layouts. Repeat import at the pinned revision produced an identical manifest. These are implementation checks, not legal certification or confirmed filing.
- **Adjacent donor code inspected:** VITA full-return services depend on donor database and policy contracts; the bracket seed is explicitly a no-op and the actual bracket dataset is in SQL migration `20260724150007`. Tax-credit data transfers do not integrate that return engine. No sibling migration was replayed and no uninspected service is assumed absent.
- **Useful external evidence:** the existing Drive portfolio design record and inventory metadata were read/reused rather than rescanning the archive collection. Official [SMT-LIB examples](https://smt-lib.org/examples.shtml) were retrieved through Context.dev as an independent syntax/model/proof reference. No connected service was mutated.
