# Solo-developer public-benefits technology portfolio

**Evidence snapshot: November 12, 2026 — private, source-linked working report**

See the [November 21 implementation findings](portfolio-policy-and-reasoning.md)
for later source traces, the development and authorship context, and updated
scope and scale evidence. Keep the counts below historical.

## Positioning

**Headline:** Public-benefits policy practitioner building cited, auditable software for human review

**Portfolio summary:** I combine public-benefits policy and operations with hands-on software development. I built JAWN's integrated benefits and casework software, focused SNAP calculation and MCP tools, income-verification workflows, quality-control review and interpretable second-look tooling, and VITA preparation and site-operations software. My work connects policy rules, consent, evidence, staff responsibilities, and inspectable decisions. I distinguish implemented code from incomplete integrations and synthetic demonstrations; I do not claim universal rule coverage, independently verified legal accuracy, measured agency outcomes, or authorized live IRS filing.

## Portfolio shape and scale

The review enumerated **all eight repositories accessible through the configured GitHub account**, including owner, collaborator, and organization scopes. The table maps their current default-branch snapshots; it is not a product count.

| Repository / snapshot | Tracked files / code-extension files | Place in the portfolio |
| --- | ---: | --- |
| [jawnarch](https://github.com/Nash0984/jawnarch/tree/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89) | 5,343 / 4,179 | Integrated JAWN core, browser and mobile channels; standalone tax/VITA and QC implementations; internal policy, specification, architecture and design tools. Nine artifact packages are not nine public-service products. |
| [JAWNmono1](https://github.com/Nash0984/JAWNmono1/tree/09aaa591140bddbbc02ff50018860e80388f34c4) | 4,713 / 3,784 | Earlier, overlapping integrated implementation with substantive policy, workflow, architecture and rules-format work. Non-archived; retained and compared, not dismissed as an identical copy or counted as another flagship. |
| [qc_platform](https://github.com/Nash0984/qc_platform/tree/d605b31cdedf801409908c7721b84c933fe98e2f) | 1,142 / 615 | Independent agency-configurable QC application and second-look methods; not interchangeable with JAWN QC. |
| [income-verification-screens](https://github.com/Nash0984/income-verification-screens/tree/0e00bf4b95c84a1f46c39fe9ca4471e2c8f2ed7b) | GitHub: 180 / 134; task workspace: 225 / 171 | Focused SNAP calculator, MCP and applicant/staff workflow. The task workspace contains later changes; local links below refer to that workspace, not the older GitHub snapshot. |
| [apsllccode](https://github.com/Nash0984/apsllccode/tree/91acaaa52d2786cef8470c3fbe206a7fc71381b8) | 581 / 357 | APS website, separate personal portfolio, API/mail services, source-linked simulations and AI experiments. Presentation surfaces and migration backups are not additional benefits products. |
| [ogqc1](https://github.com/Nash0984/ogqc1/tree/a34c03c635994bfea9819d8865ae0508f0827074) | 148 / 142 | Archived extracted QC sidecar, including engine/schema/interface work and explicit integration stubs. |
| [og2](https://github.com/Nash0984/og2/tree/584310cb36bb774e987e2658d8c7f95f871de42f) | 23 / 7, plus embedded archive | Archived overview and QC bundle. The bundle's 142 code-extension files match `ogqc1` by path and SHA-256; the existing assessment established all 148 regular files match. This is one source snapshot at two origins. |
| [qc_platform_ag](https://github.com/Nash0984/qc_platform_ag/tree/d0a01ca6428f3ca7a58c10522eaadb9bafc7e336) | 1 / 0 | Only a generic AI Studio README at the inspected revision; no implementation evidence to add to the case studies. |

Counts are raw tracked-file counts, excluding directory entries. Code-extension counts include JS/TS, Python, SQL, HTML/CSS and shell sources, including tests, generated/supporting code and checked-in copies; they exclude JSON rule/configuration files. They measure repository scale, **not unique authorship, working features, test coverage or product completeness**. The current task workspace was inspected at `1c9f905e04c57769894308a0ac114bc27c92a5c0` before this report revision.

## Case studies

### 1. JAWN: benefits policy and operations platform

**Implementation evidence:** A substantial integrated application, not merely a concept document or collection of screens. Runtime and readiness claims must remain path-specific.

The `jawnarch` source connects a shared eligibility/casework core with browser and mobile delivery. It includes program modules, household/application workflows, staff and partner routes, notices, hearings, audit/provenance, and cross-enrollment. The governed screening calculator carries policy provenance and represents missing authority as unknown; the tax-linked screening path checks consent. These demonstrate domain modelling and integration, not guaranteed enrollment or live interagency exchange.

There is a real Z3 execution path that constructs constraints and calls `solver.check()`. It can also skip unsupported rule patterns and return unknown/timeouts. The legacy neural-to-rules gateway runs ordinary rule evaluation and explicitly does **not** generate a Z3 proof. A path name, trace field or solver result must therefore not become a blanket claim of mathematically verified legal decisions.

**Shape and limits:** Treat IEE, Portal and Mobile as one flagship, with separately bounded VITA and QC implementations, not three channel products or a fully validated product suite. Policy Reference, North Star, Architecture Review and Canvas are supporting/internal surfaces. Preserve `JAWNmono1` as substantive overlapping work without assuming behavioral equivalence. Program folders and declared capability catalogues do not prove complete rules for every program or jurisdiction.

**Evidence:** [product boundaries](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/governance/jawn-product-topology.json); [governed screening implementation](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-iee/source/programs/crossEnrollment/crossEnrollmentCalculator.service.ts); [tax-linked household screening](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-iee/source/cases/applications/benefitsCrossEnrollment.service.ts); [actual solver execution](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-iee/source/engine/z3/z3Solver.service.ts#L1410-L1605); [legacy gateway behavior](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-iee/source/engine/hybrid/neuroSymbolicGateway.service.ts#L117-L255).

### 2. Cited SNAP rules MCP and applicant income workflow

**Implementation evidence:** Five implemented read-only MCP tools and a synthetic-only applicant/staff workflow; broader multi-program MCP coverage remains partial.

The MCP server exposes five read-only tools: dated SNAP limits, a step-by-step benefit calculation, ABAWD rule details, month-by-month ABAWD status, and the available rule sets. Responses include rule references and citations; missing rule coverage or unsupported citations can result in an explicit refusal. The companion application demonstrates SNAP-specific income consent, synthetic payroll lookup or synthetic document upload, candidate extraction, rule checks, staff confirmation, and audit records. Model assistance is disclosed and cannot change the encoded rules or make the final decision.

The evidenced MCP implementation is limited to these SNAP tools, not a complete catalog for every program or jurisdiction.

**Limits:** This is not a general-purpose, all-program MCP or a complete national rules service. Its rule files cover a small dated SNAP scope, and the ABAWD file itself marks some items unverified or open. The application explicitly restricts this workspace to synthetic records; it does not connect to real employers, tax systems, or government data. Source citations and internal solver consistency do not certify that policy values are legally correct.

**Evidence:** [MCP tools](../../src/mcp/tools.js); [MCP server](../../src/mcp/server.js); [dated rule loader](../../src/calculation/snapRules.js); [SNAP rule files](../../rules/snap-fy2026.json) and [ABAWD rule file](../../rules/abawd/abawd-pl119-21.json); [application workflow](../../src/applications/applicationService.js); [consent and revocation](../../src/applications/applicationConsent.js); [synthetic-only disclosure and evidence checks](../../src/income/incomeEvidence.js); [rules engine](../../src/rules/rulesEngine.js).

**Related demonstration surface, not another integrated system:** The APS site implements two browser-only synthetic journeys—income verification with applicant/worker/supervisor actions, and QC review with reviewer/supervisor/director actions. Four separate AI experiments cover document evidence drafts, rule suggestion, rule-to-logic drafts and session-log review. The rule-routing server validates a model-selected ID against a curated allow-list; the logic generator drafts SMT-LIB2 rather than executing a solver. These experiments send submitted content to Gemini and are explicitly disconnected from the integrated eligibility engine.

**Demo evidence:** [Demos page and boundaries](https://github.com/Nash0984/apsllccode/blob/91acaaa52d2786cef8470c3fbe206a7fc71381b8/artifacts/applied-policy-systems/src/pages/Demos.tsx); [implemented handoffs and limits](https://github.com/Nash0984/apsllccode/blob/91acaaa52d2786cef8470c3fbe206a7fc71381b8/artifacts/applied-policy-systems/src/components/demos/NeurosymbolicGuide.tsx); [server-side rule-ID validation](https://github.com/Nash0984/apsllccode/blob/91acaaa52d2786cef8470c3fbe206a7fc71381b8/apps/llc/functions/api/ai/route.ts).

### 3. SNAP quality-control review and second-look methods

**Implementation evidence:** Multiple substantive QC implementations with different responsibilities; do not combine their features into a fictional single application.

- **Independent `qc_platform`:** Configurable agency roles, staged case review, human decision gates, supervisor/director responsibilities, dated rules, reporting and audit. Its second-look service records flagged/not-flagged/unavailable outcomes, binds runs to model/code identity, and combines flagged cases with a blinded randomized comparison worklist without changing the official QC sample.
- **Learning/evaluation code:** Short readable rule lists, earlier/later-period separation, support thresholds, Wilson bounds, false-discovery controls and model cards. Seeded-label runs explicitly disallow real-accuracy claims. The project credits Better Government Lab rule lists and adapted normalization; the portfolio contribution is implementation/integration and operational safeguards, not invention of all underlying research.
- **JAWN QC and archived sidecar:** JAWN's separately bounded QC package contains ingestion/evaluation, corrective-action, reporting and analytics code. It is not established as equivalent to `qc_platform` or the archived extracted sidecar. Notably, its `/cross-check` implementation infers eligibility direction from strings such as `(not ` and `false`; despite Z3-oriented naming, that endpoint is **not an independent solver comparison**.

**Limits:** The November 10 readiness record documents source checks of 16 numeric parameters, qualifying the older blanket “unverified placeholders” description. It still leaves some Kansas period applicability/FNS approval and agency-managed upload-scanner approval unresolved and restricts the preview to synthetic records. This report did not independently re-fetch those policy sources. No predictive accuracy, calibration, fairness outcome or payment-error reduction was established.

**Evidence:** [QC architecture](https://github.com/Nash0984/qc_platform/blob/d605b31cdedf801409908c7721b84c933fe98e2f/docs/ARCHITECTURE.md); [second-look service](https://github.com/Nash0984/qc_platform/blob/d605b31cdedf801409908c7721b84c933fe98e2f/server/domain/second_look_service.ts); [learner and model cards](https://github.com/Nash0984/qc_platform/blob/d605b31cdedf801409908c7721b84c933fe98e2f/server/domain/second_look_train.ts); [newer readiness record](https://github.com/Nash0984/qc_platform/blob/d605b31cdedf801409908c7721b84c933fe98e2f/docs/REAL_DATA_READINESS.md); [third-party attribution and exact adaptation scope](https://github.com/Nash0984/qc_platform/blob/d605b31cdedf801409908c7721b84c933fe98e2f/docs/third_party/BETTER_GOVERNMENT_LAB_SNAP_QC.md); [JAWN QC cross-check code](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-quality-control/source/routes/crossCheck.routes.ts).

**Related predictive work:** JAWN's prediction service has partial/unavailable branches, while its [Administrative Churn Index](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-iee/source/quality-control/prediction/administrativeChurnIndex.service.ts) uses hand-set weights and numeric fallbacks for failed queries. It is a different method from the learned QC rules; neither should be presented as a validated causal model or a demonstrated savings result.

### 4. VITA tax operations application

**Implementation evidence:** Source-reviewed preparation, filing-workflow and site-operations software—not merely a tax calculator, but not a completed IRS filing service.

The standalone application contains intake, federal/Maryland return-document generation, consent, signatures, independent quality review, status/queue/retry handling and post-filing operations. Queueing checks the owning taxpayer's consent and signature against the exact stored filing document, preparer attestation and a different reviewer. Changed return content invalidates approvals; tenant-scoped compare-and-set claims and uncertain-send handling address duplicate-submission risks. Site operations include sponsors, sites, volunteers, verified certifications, assignments, hours and capacity checks.

**Concrete incomplete areas:** Automated document extraction in the standalone product returns an empty, review-required result and requires manual entry. The transmission client posts raw XML to a configured HTTPS endpoint; it does not implement the required MeF A2A SOAP envelope, WS-Security signing or IRS-issued client certificate. A configurable URL and acknowledgement parser are not a verified IRS connection or IRS acceptance.

**Earlier review reconciled:** The November 5 review's “223 of 2,663 requirements built” count is historical, not a current completeness measurement. VITA source changed after that review, including November 6–8 updates. This report does not carry that count—or its dated tax/security findings—forward as a newly verified current audit. Current tax-year correctness, security, accessibility and filing readiness remain unevaluated here.

**Evidence:** [queue and uncertain-send behavior](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-vita-efile-diy/server/filing/eFileQueueService.ts); [consent/signature/reviewer checks](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-vita-efile-diy/server/filing/consentSignature.service.ts); [site operations](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-vita-efile-diy/server/compliance/operations.routes.ts); [actual transport](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-vita-efile-diy/server/filing/mefTransmission.service.ts); [manual extraction boundary](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-vita-efile-diy/server/tax/taxDocumentExtraction.ts); [dated earlier VITA review](https://docs.google.com/document/d/1I6Kutj2mSmuKAYmGktZ-RPuzt61YIxT7V2CYOfMctX8/edit).

## Runtime evidence is entrypoint-specific

The JAWN IEE, QC and VITA package `start` scripts select servers that return HTTP 503 with `PERSISTENCE_PAUSED` for API operations. That is executable behavior, not just a status label. However, the IEE artifact's development command loads its real API, QC/VITA development previews select the paused server, and all three artifact production definitions target real server entrypoints. Therefore **neither “the whole application is paused” nor “all configured workflows are operational” follows from those scripts**. This report inspected the wiring; it did not start those sibling services or verify their databases.

**Source:** [IEE package scripts](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-iee/package.json), [development entrypoint](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-iee/source/api/dev.ts) and [artifact commands](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-iee/.replit-artifact/artifact.toml); [QC preview wiring](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-quality-control/scripts/developmentPreview.ts) and [artifact commands](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-quality-control/.replit-artifact/artifact.toml); [VITA preview wiring](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-vita-efile-diy/server/developmentPreview.ts) and [artifact commands](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-vita-efile-diy/.replit-artifact/artifact.toml).

## Field context

These organizations and services establish existing work in adjacent areas. This comparison is for positioning, not a new market survey or a first-in-field claim.

| Precedent | Established context | Portfolio distinction |
| --- | --- | --- |
| [BetaNYC Civic Innovation Lab](https://www.beta.nyc/our-work/civic-innovation-lab) | Public-interest technology, civic data, research, APIs, and application development with public and community partners. | The portfolio focuses more narrowly on policy rule traces and benefits/tax operations workflows; it does not claim BetaNYC's partnerships or reach. |
| [NYC Benefits Screening API](https://screeningapidocs.cityofnewyork.us/) ([city documentation source](https://github.com/CityOfNewYork/screeningapi-docs)) | A city API and documentation for benefits screening, an established API-based approach to public-benefits access. | The current MCP exposes a limited set of SNAP calculations and rule answers; it is not a replacement for NYC's API or a multi-program screening service. |
| [PolicyEngine US](https://github.com/PolicyEngine/policyengine-us) | Open-source tax-benefit rules and microsimulation. It is an existing reference point for published rules and calculations. | The SNAP workflow emphasizes cited responses, evidence provenance, consent, and staff review. No complete equivalence evaluation is claimed. |
| [Code for America and Anthropic's SNAP Policy Navigator](https://codeforamerica.org/news/anthropic-partnership/) | An announced MCP-based effort to help caseworkers access SNAP policy information. | The independently built local MCP implements bounded SNAP tools; it is not that Navigator and has no comparable field evaluation. |
| [Code for America's tax-benefits work](https://codeforamerica.org/programs/tax-benefits) | Existing free tax-filing and VITA-related service work, including GetYourRefund. | The source-reviewed VITA operations and filing workflow has unfinished IRS transport and no established IRS acceptance or endorsement. |

## Professional copy

### Public post draft

I connect public-benefits policy and operations with software development. My work spans JAWN's integrated eligibility and casework software, cited SNAP calculation and MCP tools, applicant income workflows, interpretable QC second-look methods, and VITA preparation and site operations. I focus on how rules, evidence, consent and staff responsibilities become inspectable software. I also distinguish working code from incomplete integrations and synthetic demonstrations. These projects demonstrate engineering and domain knowledge—not universal legal coverage, measured agency outcomes or an authorized IRS filing service.

### Resume bullets

- Implemented a focused MCP server with five read-only SNAP tools, dated rule files, cited calculation steps, and explicit handling for unsupported rule coverage.
- Built a synthetic-only SNAP income workflow with source-specific consent, document-extraction candidates, rule-based evidence checks, staff confirmation, and audit records.
- Built integrated benefits/casework software across API, browser and mobile channels, including provenance-aware cross-program screening and consent-governed tax-to-benefits referrals.
- Implemented QC review workflows and readable second-look learning/evaluation code with human decision gates, temporal validation, model identity and comparison worklists; no empirical outcome claim.
- Developed VITA consent, filing-document signature, independent-review, queue/failure-handling and site-administration workflows; distinguished those implementations from unfinished IRS transport.
- Created source-linked synthetic income/QC simulations and isolated AI experiments, with explicit boundaries between model drafts, deterministic calculations and staff decisions.

## Article topics to develop

Ranked by strength of current evidence and suitability for a practitioner article; none is an established scholarly contribution merely because code exists.

1. **Turning policy into inspectable software:** A JAWN/SNAP implementation case study of dated rules, provenance, actual solver calls versus ordinary rules, unknown states and human review. A scholarly claim of superior correctness or explainability needs independent policy benchmarks and comparative evaluation.
2. **Cited SNAP tools through MCP and reviewed income evidence:** Explain the five-tool boundary, effective dates, refusal behavior, consent, extraction candidates and staff confirmation. Accuracy/usability comparisons with existing navigators need expert-reviewed questions, controlled testing and privacy review.
3. **Interpretable second-look QC without altering the official sample:** Explain learned rule lists, temporal validation, model cards, blinded comparison worklists and third-party attribution. Prediction quality, fairness or error-reduction claims require rights-cleared data, a prespecified evaluation and independent review.
4. **VITA operations beyond tax arithmetic:** Describe site/volunteer administration, consent tied to the filing document, separate review, uncertain-send handling and incomplete external transport. Filing correctness and operational effectiveness require fresh tax-year, security, accessibility and authorized integration evaluation.

## Evidence method and sharing boundary

This revision reconciles the [existing strategy memo](master-findings-benefits-tech-strategy.md), [engine-test-kit draft](engine-test-kit-trial-offer-draft.md), [JAWN/Code for America comparison](https://drive.google.com/file/d/1lrr-JXY7v-I3adHg_DBrfYgWKTlf88aw/view), earlier handoff and VITA review with the current source. It also reuses the substantial [November 12 capability assessment and preserved prior work](https://github.com/Nash0984/apsllccode/tree/91acaaa52d2786cef8470c3fbe206a7fc71381b8/docs/software-capability-review), especially its [source index](https://github.com/Nash0984/apsllccode/blob/91acaaa52d2786cef8470c3fbe206a7fc71381b8/docs/software-capability-review/sources.md), [capability atlas](https://github.com/Nash0984/apsllccode/blob/91acaaa52d2786cef8470c3fbe206a7fc71381b8/docs/software-capability-review/atlas.md) and [review boundaries](https://github.com/Nash0984/apsllccode/blob/91acaaa52d2786cef8470c3fbe206a7fc71381b8/docs/software-capability-review/review-record.md). Repository declarations and older prose were treated as leads, not proof.

After the owner clarified breadth, all eight accessible GitHub repositories were downloaded at their current default-branch revisions. Complete tracked-file trees, nested artifact packages and the embedded QC archive were inventoried; repository-wide source searches were followed by direct tracing of consequential engines, routes, services, tests, database/integration boundaries and launch commands. The report groups that evidence instead of creating another capability catalogue or research inventory. **This is broad structural/source coverage, not a line-by-line semantic audit of every function.** Tests present in source are not newly passing tests. Prior bounded test results remain in the linked assessment; no new product tests, legal audit, security audit or deployment evaluation were performed here.

**Access limits:** The review covers the accessible GitHub set and this task workspace, not a verified live listing of every Replit account project. The sibling assessment preserves a 631-archive Drive register and prior-review provenance, but this revision did not re-open every archive body or invent missing archive-level findings. The latest merged main-app workspace was not accessible, so concurrent main-workspace merges beyond this fork's snapshot are not represented as verified.

Local code links point to this workspace. Pinned GitHub links point to private source snapshots and may not be accessible to portfolio readers. Before public use, replace private links only with material whose sharing rights are resolved. Do not publish private code, Maryland operational data, synthetic QC case records, or unsupported claims about legal correctness, national coverage, customers, measured outcomes, deployment, agency adoption, IRS acceptance, or endorsement.
