export const strategySections = [
  {
    id: 'competition', title: 'Competitive parity: compare the job, not one giant feature list',
    introduction: 'Fresh primary-source descriptions establish what vendors advertise, not independent proof of their quality. Unverified competitor capabilities are not treated as absent. No enterprise price quotes or hands-on competitor accounts were available.',
    rows: [
      ['Cúram / Deloitte HHS NextGen [1,2]', 'Integrated eligibility and full agency lifecycle', 'Their published scope includes case management, benefits/financial operations, policy configuration and modular integration. This app has meaningful workflow/rules overlap, but full lifecycle, scale and operational parity are not demonstrated.'],
      ['Cúram Catalyst [1]', 'AI-assisted configuration, traceability and assurance', 'AI plus rules, human review and explanations are already competitive table stakes in public messaging. Our case-bound Z3 artifacts may differentiate in detail; uniqueness requires a head-to-head demonstration.'],
      ['Truv / Truework [3,4]', 'Source-connected income verification', 'They advertise orchestration across multiple verification methods; Truv explicitly markets public-sector payroll, bank, document and community-engagement workflows. This app’s rule reasoning does not substitute for their source-network access.'],
      ['Code for America [5,6]', 'Accessible enrollment, renewals and tax-benefit delivery', 'A civic delivery partner/reference, not simply a commercial vendor. Its documented work establishes the importance of reduced paperwork, proactive contact, renewal completion and actual filing. Compare measured user outcomes, not AI terminology.'],
      ['PolicyEngine [7]', 'Tax-benefit calculation and policy simulation', 'A rules-as-code reference and potential complementary integration. Its advertised all-state analysis is not tax transmission. Our case/evidence/approval lifecycle solves a different job; breadth and correctness need package-level validation.'],
      ['TaxSlayer Pro [8]', 'Prepare, sign and transmit tax returns', 'Advertises federal/state/local return preparation, e-filing, signatures, client portal and support. This repository is not established as a substitute for that completed filing job. Local tax-relief eligibility is not a full income-tax return.'],
      ['Conduent, Maximus and Vimo [9]', 'Earlier competitive landscape', 'Retained as relevant alternatives from the November 11 research. Their detailed profiles, pricing and performance were not refreshed in this focused update; no new parity conclusion is based on those older claims.'],
      ['Incumbent system plus spreadsheets, email and manual review', 'Avoid a risky procurement or duplicate system', 'A new platform must save real effort and reconcile with the system of record. A second inbox or unsupported receipt can be worse than the current process.'],
    ],
  },
  {
    id: 'differentiation', title: 'Where the implementation could win—and what would prove it',
    paragraphs: [
      'The promising distinction is the complete chain: program-specific evidence and consent, source/versioned policy, solver artifacts, constrained explanation, correction, authorized human decision and retained history. The value is a reviewer who can understand and defend an action with less reconstruction—not the presence of a theorem prover by itself.',
      'This is a credible technical product hypothesis, not a verified first-to-market claim, patent opinion or proof of superiority. The reviewed vendor material already includes AI, explainability, policy change and verification. Competitors may implement similar mechanisms without publishing their internals.',
    ],
    rows: [
      ['Explainable verification and exemptions', 'Reduce staff reconstruction and repeat contacts', 'Blindly score evidence completeness, factual correctness, explanation fidelity, staff time and successful correction against incumbent/manual workflow.'],
      ['Policy-control and impact assurance', 'Make policy updates safer and easier to inspect', 'Run agency-adjudicated boundary cases before/after a policy version, reproduce prior outcomes and measure review time and detected regressions.'],
      ['White-label partner-to-staff coordination', 'Reduce lost or untrusted evidence', 'Measure signed-evidence completion, missing evidence, repeated uploads, permission failures and staff acceptance without extra data entry.'],
      ['Configurable provider routing', 'Offer agency choice and governance', 'Show owner recovery, tenant policy enforcement, task-specific quality/cost/latency and safe abstention; model count is not customer value.'],
      ['Broad national tax-and-benefits platform', 'One coherent experience across government levels', 'Publish a traceable coverage matrix distinguishing discovered, encoded, executable, reviewed, tested and authority-connected for each program/jurisdiction/date. This assessment does not cap what exists in the portfolio.'],
    ],
  },
  {
    id: 'portfolio', title: 'Sibling products and prior research: assets, not automatic feature credit',
    paragraphs: [
      'Assessment target: Nash0984/jawn_the_younger in this workspace. The owner’s national scope and substantial prior development are accepted as product direction and research leads. This focused update did not repeat a portfolio-wide GitHub/Drive inventory and does not claim that uninspected functionality is absent.',
      'The earlier report source retains repository-specific findings and transfer candidates for jawnarch, JAWNmono1 and qc_platform. Those findings are historical evidence leads, not freshly executed sibling applications. Some portfolio material has since been integrated here; only current code/tests establish which parts. Do not repeat the earlier blanket claim that nothing has transferred.',
      'The current local catalog contains 462 packages: 299 current, 153 historical and 10 replaced. Of the current packages, 211 pass the traceability checks and 88 remain visibly review-required. The current set includes 152 rule records without effective dates, three scope-mapping issues and three rules requiring manual review. Records remain available; these are evidence gaps, not findings that the rules are legally wrong. Missing dates and scope must be resolved from approved evidence rather than guessed.',
      'Use the existing provenance/source registries and prior inventories before building anything again. Owner-authorized reuse still requires matching interfaces, policy dates, dependencies, rights, authentication, tenant/program boundaries and tests. Source ownership does not confer a third-party provider contract or government submission authorization.',
    ],
    rows: [
      ['jawnarch', 'Primary sibling reference identified by the owner', 'Prior findings include broader program/tax rules, local program workflows and prediction utilities. Recheck exact source revision and caller before recommending a transfer; do not imply these are all already wired into this app.'],
      ['JAWNmono1', 'Complementary sibling implementation', 'Use prior inventories to identify a specific workflow or rules component; independently validate correctness and compatibility rather than declaring one repository uniformly superior.'],
      ['qc_platform', 'Separate quality-control sidecar', 'Prior findings include outcome monitoring/backtesting. Keep its state-enterprise sidecar role and data authority separate from this product; transfer pure methods selectively where useful.'],
      ['External civic rules-as-code projects', 'Reference and selective reuse', 'PolicyEngine, NYC Opportunity, Benefit Decision Toolkit and USWDS remain relevant leads from earlier research. Recheck policy/legal scope and licenses before code transfer; none supplies universal legal correctness.'],
    ],
    evidence: ['scripts/competitive-analysis-data.mjs', 'src/platform/postgresRuleSourceRegistry.js', 'src/platform/postgresAuthorityRegistry.js', 'src/platform/authorityPackageMap.js', 'src/rules/portfolioCatalog.js', 'tests/portfolioCatalog.test.js'],
  },
  {
    id: 'commercial', title: 'Commercial viability and realistic entry paths',
    paragraphs: [
      'Assessment judgment: real functioning product components and connected workflows exist; the problem is recognizable and served by real product categories. A commercially ready, nationally complete replacement for eligibility systems, income networks and tax-filing products is not established. Technical sophistication and commercial viability are different evidence questions.',
      'A focused initial contract does not reduce the platform’s ambition or remove capabilities. It specifies the supported jobs, jurisdictions, interfaces, data permissions and service commitments that a buyer can reasonably accept. Different modules can be bought, integrated or partnered rather than duplicating every competitor’s business.',
    ],
    rows: [
      ['Evidence and policy-assurance module', 'Strongest near-term fit—conditional', 'Demonstrate consent/evidence, reproducible named-rule checks and staff review against a buyer-owned test set. Still requires production protection, approved policy scope and a real workflow integration before handling cases.'],
      ['White-label partner and agency operations', 'Plausible initial engagement—conditional', 'Validate that partner and staff tasks can be completed without coaching and without duplicating state-system entry. Agree support ownership, onboarding, delivery channels and system-of-record reconciliation.'],
      ['Integrated benefits system replacement', 'Not ready to substantiate', 'Full agency lifecycle, reviewed rule coverage, migration, throughput, availability, notices, appeals, payment interfaces and procurement obligations need buyer-specific acceptance.'],
      ['Income verification network replacement', 'Not ready to substantiate', 'Need contracted payroll/bank/employer access, usable fallback, correction/dispute processes and measured completion/accuracy/cost for the target population.'],
      ['Tax preparation and filing product', 'Not ready to substantiate', 'Need tax-year forms/calculation coverage, authorized filing arrangements, signatures, validation, acknowledgements/rejections and amendment handling. Partnering is an option, not proof of current integration.'],
    ],
  },
  {
    id: 'economics', title: 'Buyer validation, economics and service delivery',
    paragraphs: [
      'No customer interviews, willingness-to-pay evidence, paid pilots, retention, sales-cycle data, support workload or unit-cost measurements were supplied or established. Therefore this is a product/commercial-readiness assessment, not a valuation, revenue forecast or product-market-fit finding.',
      'Candidate buyers to validate: agency operations/policy teams, community-service networks, or system integrators needing a governed module. Procurement owner, end user and beneficiary may differ. Agencies buy reliable outcomes and accountable support—not just code access.',
      'Measure value per completed job: baseline staff minutes minus assisted minutes, multiplied by loaded hourly cost, minus added review, integration and operating cost. Track completion and errors alongside time so faster incorrect work never counts as a win. Do not invent a savings percentage.',
      'Measure contribution by contract: revenue less provider/data fees, model/solver compute, storage, communications, support, incident response, policy maintenance and implementation effort. Pricing per agency, seat or completed workflow is a hypothesis until buyer interviews and metering support it.',
      'A solo operation must explicitly address backup support, incident response, policy-update ownership, restore drills, customer onboarding and service continuity. No staffing ratio, certification, government authorization or SLA has been verified by the presence of an integration or passing test.',
    ],
    rows: [
      ['Before a paid real-data pilot', 'Named buyer and bounded acceptance scope', 'Agree exact jobs, policy versions, data types, human authority, external handoffs, success measures and escalation responsibility.'],
      ['During evaluation', 'Representative task-based validation', 'Observe actual intended users, including accessibility/language needs. Record independent completion, correction, drop-off, support effort and explanation comprehension.'],
      ['Before a parity/superiority claim', 'Fair comparison and documented results', 'Use the same representative inputs and completion definition. Include provider failures, ambiguous evidence, outdated policy and exception cases. Report sample sizes and limits.'],
    ],
  },
  {
    id: 'release', title: 'Integrated engineering and release-readiness findings',
    introduction: 'This November 25 follow-up reviewed the current working tree. Report-only changes and test-data workflows do not establish production validation.',
    rows: [
      ['Passed', '576 tests / 19 suites; zero failures or skips', 'The full suite, build and repository standards passed on November 25. Four November 24 browser journeys used test-server-created sessions; live Clerk sign-in and external services were not tested. These checks are not legal certification or load testing.'],
      ['Previously reviewed', 'Authorization, secrets and dependency review', 'The November 14 report recorded agency/person/role isolation regression coverage, dependency review and package-license checks. Those checks were not repeated in this follow-up and are not an exhaustive security assessment.'],
      ['Release dependency', 'Durable protected data storage', 'Startup uses local SQLite and filesystem documents. Production persistence, backup retention, encryption/key management and recovery need verification. Do not replace the existing database without an explicit architecture decision.'],
      ['Release dependency', 'Real-data AI processing and provider agreements', 'Inspected income-extraction path accepts test data only. Real-data authority, retention, vendor terms and operational quality must be approved before enabling live transmission. Preserve consent and human-review safeguards.'],
      ['Release dependency', 'Production identity, deployment and operations', 'Managed Clerk development keys are expected in preview. Production identity, monitoring and deployment behavior were not exercised; the deployment service reported this app unpublished. Nothing was published.'],
      ['Release dependency', 'External completion and legal acceptance', 'State-system connections, authority acknowledgements, complete policy coverage, formal accessibility assessment and jurisdiction-specific audit/notice requirements remain scope-specific acceptance work.'],
    ],
    evidence: ['src/start.js', 'src/documents/documentStore.js', 'src/ai/incomeExtraction.js', 'tests/agencyIsolation.test.js', 'tests/roleWorkflows.test.js', 'tests/agencyRecovery.test.js', 'tests/platformRecovery.test.js'],
  },
];
