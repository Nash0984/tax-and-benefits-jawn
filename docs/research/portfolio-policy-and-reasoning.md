# Portfolio implementation findings: policy, evidence, and reasoning

**Source snapshot:** November 21, 2026. This is a durable research record, not a
release assessment or a new inventory. Use the [evidence ledger](portfolio-evidence-ledger.md)
and [capability map](portfolio-capability-map.md) to locate versions and related work.
For the running application's implementation and standards claims, start with
[rules engine standards](../engineering/rules-engine-standards.md).

## How to assess the work in context

The owner is the sole human contributor and has authored the work by directing AI
coding agents since September 2025. Git attribution neither identifies the agent
that produced or reviewed a change nor proves independent review. Benefits and tax
are parts of the same owner's portfolio, with different responsibilities and data
boundaries. Separate browser and mobile channels, historical variants, demonstration
surfaces, and nested tools are not each separate public-service products.

Evaluate what the software models and carries through a real administrative job:
who can act, what evidence is authorized, what policy was applied, what was saved,
who reviews it, and what happens when proof or delivery is missing. Then distinguish:

- **Correctable implementation debt:** naming, duplication, oversized modules, or
  inconsistent tooling can make maintenance harder without erasing the product work.
- **Material correctness or authority gaps:** a wrong-period rule, an unparsed
  explanation marked consistent, or an unverified external handoff changes what an
  operator may safely rely on. Neither development context nor the amount of code
  offsets that gap.

At the inspected revisions, `jawn_the_younger` had **969** tracked files,
`jawnarch` **5,343**, `JAWNmono1` **4,713**, `qc_platform` **1,470**, and
`apsllccode` **674**. These are `git ls-tree` file counts, including tests,
configuration, rules, and documentation. They are not additive measures of distinct
software, production features, or hours worked. See the
[historical portfolio report](solo-developer-portfolio-report.md#portfolio-shape-and-scale)
for archive overlap and additional sources. Keep the real breadth visible without
double-counting overlapping implementations.

The strongest through-line is the handling of evidence and responsibility, not
the number of AI components. The inspected benefits, QC, and tax paths keep
different boundaries for a reported fact, a rule result, a human review, and an
outside authority's acceptance. The reusable work is the ability to show what
was considered, under which version, by whom, and with which unresolved limits.

## What the inspected implementations establish

| Implementation | Substantive work and boundary |
| --- | --- |
| `jawn_the_younger`, `92e0a1c711edbc342a84d9fac3f6b8682cafa9c4` | [Signed test intake](../../src/resident/benefitInterviewService.js), [case review](../../src/programs/programCaseEvaluation.js), and [dated income binding](../../src/programs/snapInterviewPolicy.js) connect a resident's action to the right agency and its staff queue. The new five-agency review is **symbolic only**: two published income comparisons, no model, eligibility determination, or external filing. Separately, the [SNAP and income rules engine](../../src/rules/rulesEngine.js) checks Z3 against a separately implemented result and records the trace and proof. With the proper synthetic-data and provider controls, a model can explain the trace or flag evidence; the [output validator](../../src/ai/validateRulesAssistance.js) checks structure and rule IDs, not the truth of each prose claim. |
| `jawn_iee` in `jawnarch` | The [eligibility engine](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-iee/source/engine/hybrid/neuroSymbolicEngine/index.ts#L1418-L1504) binds dated SNAP and Medicaid income inputs, passes the case and rules to Z3, and builds trace evidence. The [tax-linked screening service](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-iee/source/cases/applications/benefitsCrossEnrollment.service.ts) shows an additional consent boundary. This is substantive policy integration; it does not establish universal coverage or live exchanges. |
| `jawn_portal` and `jawn_mobile` in `jawnarch` | The [product topology](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/governance/jawn-product-topology.json) describes related channels and responsibility for data. The [portal API model](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-benefits-portal/shared/apiEndpoints.ts#L237-L267) derives the endpoint model from an API description rather than requiring a parallel hand-written list. [Mobile access logic](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-benefits-mobile/server/authorization.ts) distinguishes principal, session, and assignment version before allowing a capability. These are distinct channel responsibilities, not evidence of a second eligibility engine or feature parity on every launcher. |
| `JAWNmono1` | The [explanation parser](https://github.com/Nash0984/JAWNmono1/blob/09aaa591140bddbbc02ff50018860e80388f34c4/engine/hybrid/explanationClauseParser.service.ts) and [hybrid gateway](https://github.com/Nash0984/JAWNmono1/blob/09aaa591140bddbbc02ff50018860e80388f34c4/engine/hybrid/hybridGateway/index.ts#L2800-L2928) provide a meaningful, different capability: extract recognized claims from text and check those claims against formal rules. This is a concrete reuse candidate for notice or explanation verification. It is not a whole-text guarantee. In this revision the zero-assertion branch returns `SAT` and `isLegallyConsistent: true` without calling Z3, and the secondary consistency check does not block the response. A useful design should distinguish “not checked,” “partially checked,” and “checked” before the result controls delivery or a decision. |
| `jawn_vita_efile_diy` in `jawnarch` | The [filing queue](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-vita-efile-diy/server/filing/eFileQueueService.ts#L439-L508) claims a ready return for processing and rechecks readiness before using the XML covered by the signature. Separating consent, preparation, quality review, signed content, and acknowledgment is substantive administrative design. The [hybrid-named tax verification gateway](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-vita-efile-diy/server/tax/neuroSymbolicHybridGateway.ts) is deterministic, with no model or Z3. The [transmission client](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-vita-efile-diy/server/filing/mefTransmission.service.ts#L202-L221) posts XML to a configured endpoint; it does not demonstrate the full [required IRS interface](https://www.irs.gov/e-file-providers/modernized-e-file-mef-user-guides-and-publications), a certified live connection, or IRS acceptance. |
| `jawn_qc` in `jawnarch` | The [QC submission route](https://github.com/Nash0984/jawnarch/blob/a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89/artifacts/jawn-quality-control/source/routes/qc.routes.ts#L88-L238) requires a submission scope, validates the batch, passes the tenant to the evaluator, and returns an unavailable result if the governed model is not active. Its integration-health route tests a separate case-data contract. This is real service logic; a configured endpoint or successful case evaluation does not prove an authorized agency handoff or a validated live dataset. Do not substitute the independent second-look code below for this product's evidence. |
| `qc_platform` and earlier QC sources | The [trainer](https://github.com/Nash0984/qc_platform/blob/f2546414abfe225de0da6e5a7061dd141597bba1/server/domain/second_look_train.ts#L288-L385) discovers explainable conditions, limits false discoveries, and checks them on later cases. The [runtime service](https://github.com/Nash0984/qc_platform/blob/f2546414abfe225de0da6e5a7061dd141597bba1/server/domain/second_look_service.ts) checks the approved rule-list and scoring digests and writes review predictions and tasks, not official sample or case decisions. This is learned symbolic decision support, not evidence of a neural model or of better outcomes on real cases. The [archive findings](solo-developer-portfolio-report.md#portfolio-shape-and-scale) distinguish `ogqc1`, the matching bundle in `og2`, and the README-only `qc_platform_ag` snapshot. Those were not rerun here. |
| `apsllccode` | The [rule-router experiment](https://github.com/Nash0984/apsllccode/blob/1d542f3a3f9df75b2eae415771d79a6e86db9f59/artifacts/applied-policy-systems/functions/api/ai/route.ts) asks a model to pick from allowed policy nodes and validates the returned identifier. The [logic-drafting experiment](https://github.com/Nash0984/apsllccode/blob/1d542f3a3f9df75b2eae415771d79a6e86db9f59/artifacts/applied-policy-systems/functions/api/ai/extract-logic.ts) produces a proposed formal encoding without running a solver. These are real provider-backed experiments in their own surface, not an integrated eligibility engine or proof that a draft rule is correct. |

## Policy maintenance and recovered sources

- In the [five SNAP test workflows](snap-interview-sources.md), year-to-year limits,
  per-additional-member amounts, and federal and local effective periods are versioned
  data. A reviewed data revision and deployment, not a rewrite of the comparison,
  updates the table. Agency mappings, time zones, and the comparison structure are
  still maintained in code. There is no automatic government-table import or common
  guarantee that every executable rule uses this pattern.
- The [historical SSI import](../../rules/portfolio/portfolio-a8c476664a4c4e45e55d62d6.json)
  combines a symbolic parameter with formulas that embed 2025 dollar values. Keep
  this as attributed historical evidence; its presence is not permission to run
  those embedded values as current rates. No imported rule was rewritten or
  suppressed as part of this research.
- The paired Drive SNAP registries were byte-identical, with 57 jurisdiction
  metadata rows, not dated amount tables. The two copies of the state-rule research
  notes were also byte-identical. The cross-program CSV/workbook index counts
  policy and citation material; it does not prove a current dollar table or a
  running workflow. The PDF master register and sibling source/seed examples
  repeated the older 185% entry for Oregon or Connecticut. The official USDA
  option table and the jurisdiction's actual dated amount table take precedence
  for the question each answers. The [SNAP source list](snap-interview-sources.md)
  links to the current primary evidence used for the five test workflows.

## External comparisons and verification limits

- [OpenFisca](https://openfisca.org/doc/coding-the-legislation/legislation_parameters.html)
  and [PolicyEngine Core](https://policyengine.github.io/policyengine-core/usage/parameters.html)
  document separating formulas from date-indexed values and carrying source
  references. The SNAP comparison follows that established pattern; it does not
  imply adoption of either engine or conformance to the separate
  [OMG DMN standard](https://www.omg.org/spec/DMN/1.5).
- [Byron Cook and colleagues' Amazon Science paper](https://www.amazon.science/publications/a-neurosymbolic-approach-to-natural-language-formalization-and-verification)
  describes translating prose into formal assertions and checking them against
  formalized policy. It is the closest outside comparison to the `JAWNmono1`
  explanation path, not evidence that the implementations have equivalent coverage.
  [DeepProbLog](https://proceedings.neurips.cc/paper/2018/hash/dc5d637ed5e62c36ecb73b654b05ba2a-Abstract.html)
  is a tighter research integration of neural predictions with symbolic inference.
  [IBM's neuro-symbolic QA work](https://research.ibm.com/blog/ai-neurosymbolic-common-sense)
  is a related language-to-logic architecture. None is needed simply to run a
  deterministic public-benefits comparison.
- On `jawn_the_younger`, the five development journeys were verified with real
  Clerk sign-ins and isolated fictional cases. The full suite passed 524 tests
  for that implementation, and a focused re-run of the interview and rules
  engine passed 10 tests for this synthesis. Sibling findings are pinned source
  traces, not new runtime runs, live agency or IRS connections, production
  deployment checks, legal certification, or a claim that every portfolio
  file or connected archive was reviewed.
