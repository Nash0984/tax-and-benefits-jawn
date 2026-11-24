# Synthetic multi-program safety-net platform dataset

**FICTIONAL / NONPRODUCTION / NO EXTERNAL TRANSMISSION**

This is actual generated test data, not a sample-data proposal. The target is an operational multi-program safety-net platform, **not a tax/SNAP-only workbench**. This edition expands the earlier narrow dataset using the checked-in program and portfolio inventories: TANF, LIHEAP, WIC, CHIP, child-care assistance (CCDF), housing assistance (Section 8), Lifeline, SNAP, Medicaid, and tax/VITA workflows, plus EITC/CTC review scenarios and the existing PA/Philadelphia directory.

It represents target-platform workflows across the ten synthetic jurisdictions already configured in this repository. It contains no residents, taxpayer identifiers, bank accounts, passwords, real documents, real IRS receipts, or live agency data. Taxpayer identifier fields are intentionally null; `NOT-A-VALID-TIN` tokens must never be converted to real identifiers. All email addresses end in `.invalid`; do not enable delivery.

## Generate, validate, and scale

Requires Node.js 22.13+ with built-in SQLite; no new dependencies.

From the repository root:

```
node scripts/generate-state-test-dataset.mjs generated-artifacts/state-platform-fixtures 1
node scripts/synthetic-dataset/verify.mjs generated-artifacts/state-platform-fixtures
```

The output directory must not exist and must be a direct child of `generated-artifacts`. Generation never opens app databases, starts a provider, fetches external data, or loads records into the running app. Output is excluded from Git and deployment.

For a larger dataset, use a new directory and a multiplier between 1 and 100:

```
node scripts/generate-state-test-dataset.mjs generated-artifacts/state-platform-load 100
node scripts/synthetic-dataset/verify.mjs generated-artifacts/state-platform-load
```

The default has 63 scenarios × 10 agencies = **630 core records**, including 160 SNAP sample cases, plus **630 application journeys, 230 operational scenarios, 81 role fixtures, and 81 local-program lifecycle cases across 27 directory entries**. There are eight agency-bound role types per agency and one independent platform-owner fixture. Multiplier 100 produces **63,000 core records**; this is load-test input, not a measured performance result or population-representative distribution. Role, operational and local-directory specifications are not multiplied; their scope remains unchanged. Counts and SHA-256 digests are in `manifest.json`. Deterministic generation uses no random seed, clock, or personal data source.

If using an extracted download rather than the repository, run:

```
node verify.mjs .
```

## Files and contract

| File | Purpose |
|---|---|
| `records.jsonl` | Full target-model facts: agency/program, fictional household, income periods, lifecycle, tax and consent state |
| `documents.jsonl` | Structured synthetic pay, W-2, business-ledger, SSA-1099 and 1095-A facts; **not official PDF forms or OCR samples** |
| `checks.jsonl` | Expected wage/withholding sums, income discrepancies, document counts, workflow routing and safety requirements |
| `events.jsonl` | Ordered local filing simulation: duplicates, timeout/retry, rejection/correction and amendment history |
| `access.jsonl` | Allowed/denied test specifications for staff, anonymous, cross-agency, cross-program and cross-purpose access |
| `cases.csv` | Quoted flat summary for database evaluation; full facts remain in JSONL |
| `sqlite/<agency>/<program>/fixtures.sqlite` | Separate offline fixture stores for each agency and program; **not the app schema** |
| `app-seed/<agency>.json` | Limited SNAP projection consumed only by the isolated test fixture loader in `tests/helpers/seedSampleCases.js` |
| `negative-inputs.json` | Deliberately invalid and hostile input for validation/security tests; never execute or render as HTML |
| `policy-boundaries.json` | Explicitly artificial cents/date boundaries, not actual benefit or tax rules |
| `snap-golden-fy2026.json`, `snap-fy2026-rule-snapshot.json` | Seven reused hand-worked historical federal-base SNAP regression cases and the associated repository rule snapshot, separate from the November 2026 scenarios |
| `agencies.json`, `scenarios.json` | Scope, configuration references and scenario catalog |
| `platform/coverage.json` | Explicit fixture scope and limitations; **not** an assertion of national executable coverage |
| `platform/application-journeys.jsonl` | Applicant intake, evidence, staff review, human decision and authority-contract checkpoints |
| `platform/operations.jsonl` | Partner evidence, representation, interviews, simulated delivery/reconciliation, renewal, appeal, policy publication, model failures, contact consent, audit, retention and recovery |
| `platform/roles.jsonl` | Eight agency-bound role types plus an independent platform owner with explicit audited agency grants; no actual accounts or credentials |
| `platform/local-program-cases.jsonl` | PA/Philadelphia program-specific intake/submission/follow-up fixtures, retaining source-review and program-cycle blocks |
| `platform/program-directory-snapshot.json` | The existing program directory, with authority/source/status preserved |
| `platform/program-catalog.json` | Same unified family-and-jurisdiction catalog used by the app API; local cases reference its family IDs rather than a parallel list |
| `platform/portfolio-source-snapshot.json` | Existing cross-project source inventory; evidence leads, **not reverified sibling implementations or approved rules** |

All money is integer **USD cents** except the existing app-seed projection, which uses **dollars**. Zero and missing income are distinct. Dates are ISO dates; filing events have explicit UTC timestamps. Tax examples use **tax year 2025** and the snapshot date is **2026-11-13**; the dataset makes no assertion that a return is timely or that a statutory filing extension applies.

Each record has its own agency/program-scoped household and members. Similar scenarios in two programs are independent synthetic people, not permission to reuse applicant facts across programs. Contested dependent claims exist only within a single tax scenario. A combined offline export is for test operators, not an agency-facing access API. Separate SQLite files aid isolation testing but do not prove authorization in a running application.

## What to test

1. **Intake/evidence:** zero vs unknown income, missing evidence, employer/report mismatch, old income after job loss, variable pay periods, self-employment receipts vs expenses, language/accessibility needs.
2. **Eligibility lifecycle:** household changes, renewal, appeals, older/disabled applicants, and program-specific routing. Check rule package, jurisdiction, effective date and original decision preservation.
3. **Tax preparation:** multiple W-2 aggregation, dependents and conflicting claims, retirement income, business expenses, marketplace reconciliation, multi-state allocation and amendments.
4. **VITA:** scope assessment, independent quality review, missing taxpayer authorization and accessible explanation. Flags specify test workflows, not IRS scope certification.
5. **Filing:** do not transmit unsigned records; maintain one logical submission across retries; suppress duplicates; retain rejection and correction history. “Acknowledgment” events are local simulation only.
6. **Privacy/security:** run the access specifications as authenticated requests against the system under test; deny tenant/program/purpose crossover and disabled/anonymous access. No action in this bundle contacts IRS, a state, TurboTax, TaxSlayer, or a VITA site.
7. **Retention:** no deletion without an approved schedule; legal-hold examples are synthetic test conditions, not legal orders.
8. **Scale/recovery:** use larger generated batches for tenant-selective queries, paginated lists, evidence aggregation, transaction/retry behavior, backup/restore and recovery tests in an isolated sandbox.
9. **Broader program operations:** cash/family services, utility shutoff and season checks, nutrition-service intake, child coverage, child-care capacity/schedules, housing waitlists/inspection and communications-assistance verification. Program-specific evidence is independent; no shared household facts are imported from another program.
10. **Complete product roles:** representation and revocation, community-partner evidence, applicant save/resume, interviews, staff/supervisor review, notices/appeals, policy publishing, agency administration, audited owner elevation and audit access. Operational records contain explicit initial facts and expected behavior but are not executed API tests.
11. **Delivery and service outcomes:** artificial sandbox award/reconciliation examples exercise idempotency and returned delivery without claiming an actual entitlement, bank account, payment rail, or production connector. The artificial test award is not a benefit calculation.
12. **Local programs:** exercise water assistance, energy grants, home repair, municipal ID, prescription assistance, Summer EBT and local property-tax relief through their own directory authority/status. No PA/Philadelphia record is cloned as another state's program. Unverified Tribal referral candidates remain unverified; they do not establish Tribal government coverage.

The bundled verifier checks hashes, counts, unique identities, relationships, stored agency/program isolation, SQLite integrity/foreign keys, arithmetic, event sequencing and safe fixture settings. It does **not** execute your application's business workflows, authentication, security requests, OCR, tax calculations, benefit calculations, or database performance tests. A passing verifier is not a passed application test or certification.

## Current application compatibility

The current app supports a smaller SNAP seeder; the extended program and operational records are **target-model fixtures**, not a claim those workflows are implemented here. Program enablement from existing agency configuration is preserved, not activated by generating data. The existing local submission simulator is tested only as a local routing simulator; it cannot receive a completed authority application.

`app-seed/<agency>.json` contains only fields supported by the isolated test fixture loader. It is not loaded into agency databases when the application starts. For mismatched evidence, the projection intentionally leaves confirmation pending; detailed discrepancy facts remain in the full export. Other household attributes, histories, weekly pay, tax records and medical expenses are not imported by that loader. Do not mistake a successful fixture load for complete scenario coverage.

Use the function only in a new, disposable database created with the app's schema. The seeder intentionally skips insertion when cases already exist. No CLI in this package writes to an agency's active database. Tests in `tests/syntheticStateDataset.test.js` exercise this limited adapter against an in-memory app database.

To evaluate Cloud SQL, SQL Server, MySQL or another engine, build a sandbox importer for these explicit fixture contracts. Do **not** restore a fixture SQLite file over an app store or imply there is an existing Cloud SQL loader. Application-specific import and authenticated workflow tests remain separate integration work.

## Legal and calculation limits

This is scenario-based functional testing, not statistically representative microdata, approved IRS ATS test cases, a state acceptance-test suite, or a legal eligibility/tax oracle. `benefitCents`, `taxLiabilityCents`, `refundCents` and determinations remain null. SNAP configuration references point to existing rule packages; they do not independently validate their legal correctness. Other programs require reviewed year/program/state-specific rules before asserting legal results.

This package is **not the full national program inventory or all nationwide end-to-end coverage**. The source snapshot reuses existing checked-in research without claiming an account-wide reinspection of sibling repositories/Drive. Territory, Tribal, county and additional local executable policies are not established by this dataset. Preserve those national product requirements; extend fixtures as authoritative coverage is reconciled rather than shrinking the intended product to this repository's current sample. QC remains a separate authorized sidecar, and MCP/API access remains one optional interface rather than the application boundary.

The artificial boundary file tests inclusive cents comparisons and effective dates only. The separate FY2026 golden cases reuse existing hand-worked regression outputs, including gross-limit, household-size and medical/shelter cases. They use whole-dollar inputs, have an explicit January 2026 date, and are **not** state-specific November 2026 determinations or a new independent policy review. Repository tests execute these against the current calculation engine. The portable verifier checks file integrity, not that calculation engine. Obtain approved actual current boundaries and independently calculated expected results from the relevant policy owner before calling benefit/tax calculations correct.

Relevant requirements depend on actor, data origin and program:

- SNAP confidentiality: 7 CFR 272.1(c), https://www.ecfr.gov/current/title-7/section-272.1
- Medicaid safeguards: 42 CFR 431.301 and 431.306, https://www.ecfr.gov/current/title-42/section-431.301
- Tax preparer use/disclosure: IRC 7216 and 26 CFR 301.7216, https://www.ecfr.gov/current/title-26/section-301.7216-1
- IRS e-file providers: Publication 1345, https://www.irs.gov/pub/irs-pdf/p1345.pdf
- VITA/TCE privacy: Publication 4299, https://www.irs.gov/pub/irs-pdf/p4299.pdf
- FTI cloud safeguards: IRS Publication 1075 guidance, https://www.irs.gov/privacy-disclosure/cloud-computing-environment

No vendor authorization, filing permission, production readiness, regulatory compliance or real-data permission is established by this dataset. Keep live integrations disabled.
