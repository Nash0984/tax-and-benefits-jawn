# Existing product evidence reconciliation — 2026-11-27

**Scope:** current local evidence for income verification, SNAP, partner evidence,
authority submissions, model-provider controls, and storage/recovery. This is a
focused handoff, not a full repository or portfolio inventory.

## Outcome and limits

The local checkout is `jawn_the_younger`, branch `main`, at
`ac8e69f84248291bc3c22d9aede03d29e112fae3` (2026-11-26). The findings below
were checked against that revision's source, configuration, rules, tests, local
documentation, and aggregate local database counts. The earlier
[portfolio evidence ledger](portfolio-evidence-ledger.md),
[capability map](portfolio-capability-map.md), and
[managed-storage review](managed-storage-boundary-review.md) were treated as
dated leads, not proof of current behavior.

The owner clarified that no runtime dependencies should be added and that
connected-source review should stop. No further Drive or GitHub review was
performed. This leaves the task's connected-source step incomplete by owner
direction:

- A previously referenced Drive archive was unavailable at its recorded ID.
- A broad Drive metadata search returned 1,211 listings, but those listings
  were not a content inventory and are not used here as evidence.
- Before the stop direction, a known Drive authority CSV was downloaded; only
  a preview was surfaced for inspection. Its full contents were not reviewed
  or used to validate the local file.
- GitHub source contents were not opened. The source catalog's repository
  names and pinned revisions remain metadata, not verified imports.

The local SQLite review used read-only connections and aggregate counts only;
no row contents were opened. After those checks, a filesystem metadata check
found 11 SQLite WAL sidecars and 11 shared-memory sidecars under `data/`.
Their state before the review was not recorded, so their origin is unknown.
They were not deleted or altered; do not treat them as disposable while the
application may be open. The local record counts and these sidecars do not
establish data origin, classification, or whether any external backup exists.

No provider credentials were inspected. After the owner's stop direction, no
further connected-source calls were made; no employer, model-provider, or
authority endpoint was called. No runtime code, configuration, database
records, or packages were changed.
The only intended changes for this handoff are this report and its entry in the
[knowledge map](../engineering/knowledge-sources.md).

## Current capability evidence

| Workstream | Current local implementation | Status and limit |
| --- | --- | --- |
| Income verification and intake | `public/apply.js` is wired to the application routes and `src/applications/applicationService.js`. The server binds a local employer-record adapter using `sample/employer-records.json`; it sets `allowLive: false`. Upload handling is in `src/documents/documentStore.js` and `src/applications/applicationDocuments.js`; consent and an active reviewed retention rule gate access. Optional extraction produces a candidate that still needs human confirmation. | **Wired locally, not a live employer connection.** The applicant journey exists in code, but no applicant `cases`, income records, or document rows were found in the local stores. Upload-directory file contents and count were not inspected. No real signed-in browser session was exercised. |
| SNAP rules and screening | `rules/snap-fy2026.json` and `rules/snap-fy2027.json` are loaded by current code. The FY2027 file identifies 48 states and D.C. and is effective 2026-10-01 through 2027-09-30. `src/programs/snapBenefitEvaluation.js` checks that reported gross income reconciles with staff-verified earned and unearned amounts, calculates against a dated rule set, and requires a matching Z3 proof. Jurisdiction income screens are a separate, narrower route. | **Wired locally, bounded in coverage.** The code is not a state agency determination or a complete nationwide eligibility path. The local citations and effective dates were not rechecked against external authorities in this task. |
| MCP and reference data | `src/mcp/server.js` and `src/mcp/tools.js` expose five read-only tools over local rule and reference data. `src/rules/programReferenceStore.js` hash-checks local candidate JSON and locally held reference payloads; candidates remain distinct from the reviewed bootstrap references. | **Reusable local interface and stores.** MCP is not a case-processing or agency-submission workflow. A stored “verified” label and passing test do not independently establish current legal accuracy. |
| Partner evidence | `src/partners/partnerService.js` supports signed partner records, staff review, consent, and a local monthly summary. The separate `src/programs/programCaseEvidence.js` path accepts scoped resident or partner facts and keeps them pending until staff review. Public and staff pages call these routes. | **Wired for the configured development runtime; no live partner operation established.** Current server setup rejects agency profiles outside that runtime. The local databases contain no partner or partner-record rows. The two evidence paths are separate and must not be collapsed into one integration. |
| Authority submissions | `src/platform/authorityRegistry.js` loads a local source file and imports registry metadata. `src/programs/programCaseService.js` stores a local submission record; the current implementation marks its receipt as not an authority receipt and blocks the official-send path. | **Official external submission is absent from the reviewed runtime paths.** A local route, generated identifier, catalog entry, or registry row is not an agency transmission or acceptance receipt. |
| Model-provider controls | `src/ai/providerSettings.js`, `src/ai/providerAdapters.js`, server routes, and the provider-settings page implement agency/task-scoped controls. Provider adapters are registered only when their corresponding environment credentials exist; route enablement is a separate control. | **Control surface exists; actual provider availability and use are unverified.** The local agency stores have no provider-policy rows. Environment credentials were not inspected, and no model call was made. |
| Storage and recovery | Startup opens local `node:sqlite` databases and creates agency-local upload directories. `src/documents/documentStore.js` writes files to the local filesystem. `src/tenancy/agencyRecovery.js` creates a local database-and-upload recovery package with checksums. `src/platform/platformRecovery.js` separately creates a locally stored encrypted and signed platform package. | **Local storage only in the traced runtime paths.** No configured object-storage or remote-retrieval service was found in those paths. This review does not establish off-site backup, scheduled recovery, a production recovery target, or an approved cloud data design. |

The corresponding focused tests include
`tests/incomeEvidence.test.js`, `tests/incomeExtraction.test.js`,
`tests/programCases.test.js`, `tests/partners.test.js`,
`tests/partnerReview.test.js`, `tests/aiProviderSettings.test.js`,
`tests/mcp.test.js`, `tests/agencyRecovery.test.js`, and
`tests/platformRecovery.test.js`. They exercise the local branches represented
by those tests; they do not prove live partner connectivity, actual provider
credentials, official authority acceptance, or production recovery.

## Source and record boundaries

| Material | Current location and role | What remains unverified |
| --- | --- | --- |
| Rule documents | Versioned files under `rules/`, including SNAP calculation rules, partner-rule files, and portfolio package manifests. The FY2026, FY2027, and jurisdiction-source file hashes at this checkout are respectively `6245cfbfedb84e3e8eadd74a9412b0899d5de5c373791c03aa115a379310b570`, `3be7e6db1670e0d2d6ad5c8762d72e79272354783745fde87a7fc375bb2799a3`, and `f683b4624ab99a45779d89a1aad1a2403a1c88e00358c26928f1c4b31198edea`. | The hashes identify local bytes only. No external authority or connected-source file was reviewed for this handoff. |
| Retrieved or staged policy content | `src/rules/programReferenceStore.js` imports local candidate JSON and reference data into `platform.db` with content-hash checks. `src/platform/ruleSourceRegistry.js` records source metadata separately from executable rules. | The local database contains 13 reference rows and two candidate batches. This review did not validate their full payloads against external authorities. The source registry does not itself retrieve, review, or activate the cited source material. |
| Application data | Ten agency application SQLite files: the root store plus nine stores under `data/agencies/`. Ten separate VITA-local SQLite files and one platform SQLite file make 21 SQLite database files in the inspected data tree. `data/` is ignored by Git. | Only aggregate table counts were read. Record contents, owners, source, and program classification were not examined. |
| Uploaded evidence | Current code stores allowed uploaded files in agency-local directories and records metadata in the agency database. | The `documents` tables have no rows in the aggregate inspected, but the file contents and directory inventory were not examined. An empty metadata table does not prove there are no unreferenced files. |
| Recovery copies | Agency recovery packages contain a database, uploads, and checksums; the agency restore path requires a stopped application. Platform recovery uses a separate encrypted and signed package with installation and owner checks. Both implementations use local paths. | No copy was restored, no off-site target was inspected, and no schedule or recovery objective was established. The source modules do not show agency-package encryption. |

The local platform store contains 191 authority-register rows and one stored
snapshot. Its authority source file is pinned by local code to
`427e00469875e25f33ca00a7722ad087c8e37425d9b2d1ee8330157a2e7303af`; this
local hash does not confirm the connected Drive copy. The rule-source registry
has 92 rows, all marked `unreviewed` and `not_started`; their records are
non-executable. There are no publisher or release rows in the inspected
platform store.

## Local database snapshot

The aggregate read found **three `program_cases` rows in two agency stores**.
It found no rows in the `cases`, `income_records`, `documents`,
`partner_records`, `partners`, `program_case_evidence`,
`program_case_submissions`, or AI-provider policy tables queried. These are
separate counts: program cases are not applicant intake cases. No row content
was opened, so the three program-case rows' origin and classification are
unknown.

An earlier progress update reported four program-case rows. That count was
incorrect; the exact table aggregate is three. Use three for this checkout.

Startup configuration still lists ten agency profiles, with no default agency.
`src/start.js` opens the configured stores and their local upload directories.
Neither that startup path nor `src/database/openDatabase.js` inserts applicant
cases. The case-seeding helper is used by test setup, not by current startup.
This conflicts with older `replit.md` and storage-review statements that
first startup seeds cases. The three existing program cases therefore cannot
be attributed to startup from the current code alone.

There is a separate, unresolved owner-direction conflict: the removal
instruction in `.agents/memory/agency-data-boundaries.md` and
`docs/engineering/tenant-control-memory-cross-reference.md` says the fixed
preloaded agency profiles and their associated local stores should be removed,
while current configuration and startup still open ten profiles. The owner
directed this task to document the contradiction only. No profile, database,
upload directory, or startup behavior was changed or removed.

## Reuse and unresolved behavior for follow-on work

- **Income intake and SNAP:** reuse the applicant routes, consent-gated local
  upload handling, extraction-as-candidate flow, dated local calculations,
  proof checks, jurisdiction-screen route, and read-only MCP tools. Resolve
  actual program/jurisdiction coverage and primary-source validation before
  relying on them for decisions. Do not treat MCP as an eligibility workflow.
- **Partner evidence:** reuse the separate signed-record and program-case
  evidence paths, consent enforcement, pending review, and staff review UI.
  What remains missing is proof of an authorized live partner, deployed
  connection, and use under an agency-approved operating agreement.
- **Authority submissions:** reuse local authority metadata and case decision
  history only as preparation. A processing-authority contract, real outbound
  transport, acknowledgements, correction behavior, and verifiable receipts
  are not present in the reviewed path.
- **Model providers:** reuse the task-scoped settings and adapter boundaries.
  Provider credentials and enabled settings were not inspected; actual provider
  connectivity remains unverified.
- **Storage and recovery:** reuse the existing local separation and distinct
  agency/platform recovery paths as evidence of current behavior only. The
  storage provider, object-storage location, remote policy retrieval, recovery
  destination, and cleanup of the ten fixed profiles remain undecided or
  unresolved. The observed SQLite sidecars were left untouched.

No external-source absence claim is made. The connected-source work remains
unverified by owner direction, and the local sidecar origin and stored
program-case origin remain unresolved. This report is not approval for a
storage migration, profile deletion, external partner activation, model
provider enablement, or official agency submission.
