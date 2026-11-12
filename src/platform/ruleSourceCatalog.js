const repositorySnapshots = [
  {
    name: 'income-verification-screens',
    branch: 'workspace',
    commit: '84299b1794534029dc7975aacd46ee74214b2983',
    sourceKind: 'workspace',
    snapshotDate: '2026-11-12',
    treeEntries: null,
  },
  {
    name: 'jawnarch',
    branch: 'main',
    commit: 'a68b9b4f2b2729495d70ad7beb16fdc8c4d61e89',
    sourceKind: 'github',
    snapshotDate: '2026-11-12',
    treeEntries: 5989,
  },
  {
    name: 'JAWNmono1',
    branch: 'main',
    commit: '09aaa591140bddbbc02ff50018860e80388f34c4',
    sourceKind: 'github',
    snapshotDate: '2026-11-12',
    treeEntries: 5377,
  },
  {
    name: 'qc_platform',
    branch: 'main',
    commit: 'd605b31cdedf801409908c7721b84c933fe98e2f',
    sourceKind: 'github',
    snapshotDate: '2026-11-12',
    treeEntries: 1409,
  },
  {
    name: 'apsllccode',
    branch: 'main',
    commit: 'ae1b323ec562326925ed9e2926c51da5f8cc3bb8',
    sourceKind: 'github',
    snapshotDate: '2026-11-12',
    treeEntries: 604,
  },
  {
    name: 'ogqc1',
    branch: 'main',
    commit: 'a34c03c635994bfea9819d8865ae0508f0827074',
    sourceKind: 'github',
    snapshotDate: '2026-11-12',
    treeEntries: 178,
  },
  {
    name: 'og2',
    branch: 'main',
    commit: '584310cb36bb774e987e2658d8c7f95f871de42f',
    sourceKind: 'github',
    snapshotDate: '2026-11-12',
    treeEntries: 23,
  },
];

const candidate = (repository, id, title, category, programs, jurisdictionScope, paths, notes) => {
  const snapshot = repositorySnapshots.find((entry) => entry.name === repository);
  return {
    id: `${repository}:${id}`,
    repository,
    branch: snapshot.branch,
    commit: snapshot.commit,
    title,
    category,
    programs,
    jurisdictionScope,
    paths,
    notes,
  };
};

export const RULE_SOURCE_REPOSITORIES = Object.freeze(repositorySnapshots);

// These records identify code/data families found in the full repository trees.
// Their presence is provenance, not a claim that their policy content is correct
// or that their code has been imported into this application.
export const RULE_SOURCE_CATALOG = Object.freeze([
  candidate('income-verification-screens', 'snap-benefit-policies', 'SNAP benefit policy packages', 'policy_data', ['SNAP'], '48 states plus D.C.; Alaska and Hawaii are not in these bundles', [
    'rules/snap-fy2026.json',
    'rules/snap-fy2027.json',
  ], 'Current target packages with effective dates and citations; not nationwide jurisdiction coverage.'),
  candidate('income-verification-screens', 'abawd-partner-rules', 'SNAP ABAWD partner rules', 'rule_data', ['SNAP'], 'Federal rule with partner rule package', [
    'rules/abawd/abawd-pl119-21.json',
    'src/partners/abawdRules.js',
    'src/partners/partnerService.js',
  ], 'Separate from benefit-calculation rules and income policy.'),
  candidate('income-verification-screens', 'z3-income-engine', 'SNAP and income Z3 engine', 'engine_logic', ['SNAP'], 'Current target packages only', [
    'src/rules/rulesEngine.js',
    'src/rules/z3Engine.js',
    'src/rules/z3Worker.js',
    'tests/rulesEngine.test.js',
  ], 'Z3 produces a proof-bearing unique result; staff retain final decision authority.'),
  candidate('income-verification-screens', 'policy-controls', 'Versioned SNAP policy controls', 'policy_lifecycle', ['SNAP'], 'Current target packages only', [
    'src/rules/policyControlService.js',
    'src/rules/incomePolicyControlService.js',
    'src/database/openDatabase.js',
    'tests/policyControl.test.js',
  ], 'Synthetic impact tests and human activation are implemented; this is not a multi-program registry.'),
  candidate('income-verification-screens', 'provider-framework', 'Tenant-controlled AI provider framework', 'ai_provider_adapter', ['SNAP'], 'Current target only', [
    'src/ai/providerRegistry.js',
    'src/ai/providerSettings.js',
    'src/ai/incomeExtraction.js',
    'src/server/createServer.js',
  ], 'The runtime defaults to no provider adapters; tests inject synthetic providers.'),
  candidate('jawnarch', 'iee-neurosymbolic-engine', 'JAWNarch neuro-symbolic eligibility engine', 'engine_logic', ['SNAP', 'MEDICAID', 'TANF', 'MULTI'], 'Federal, state, and selected local programs', [
    'artifacts/jawn-iee/source/engine/hybrid/neuroSymbolicEngine/index.ts',
    'artifacts/jawn-iee/source/engine/hybrid/hybridGateway/index.ts',
    'artifacts/jawn-iee/source/engine/z3/z3Solver.service.ts',
    'artifacts/jawn-iee/source/engine/hybrid/eligibilityEngine/facade.ts',
  ], 'Z3 eligibility authority and neural explanation paths are separate; verify each runtime route before porting.'),
  candidate('jawnarch', 'iee-policy-rule-families', 'JAWNarch axioms and governed rules', 'axiom_rule_data', ['SNAP', 'MEDICAID', 'TANF', 'LIHEAP', 'WIC', 'CHIP', 'CCDF', 'MULTI'], 'Federal, state, and selected city packages; not all U.S. jurisdictions', [
    'artifacts/jawn-iee/source/api/db/authority/sources/axiomData/INDEX.md',
    'artifacts/jawn-iee/source/api/db/authority/sources/axiomData',
    'artifacts/jawn-iee/source/engine/policy/governedRules',
    'artifacts/jawn-iee/source/engine/policy/ontologies/ontology/data/state-rules',
  ], 'Includes typed TypeScript axioms and JSON rule families. Coverage varies by program and jurisdiction.'),
  candidate('jawnarch', 'iee-policy-parameter-seeds', 'JAWNarch policy parameter seeds', 'parameter_seed', ['SNAP', 'MEDICAID', 'TANF', 'LIHEAP', 'CHIP', 'CCDF', 'EITC', 'CTC', 'SECTION8', 'LIFELINE', 'WIC', 'MULTI'], 'Federal, state, and selected local parameters', [
    'artifacts/jawn-iee/source/api/db/authority/sources/seedProgramParameters.ts',
    'artifacts/jawn-iee/source/api/db/seeds/seedAllAxioms.ts',
    'artifacts/jawn-iee/source/api/db/seeds/seedTerritoryJurisdictions.data.ts',
    'artifacts/jawn-iee/source/api/db/authority/formalEligibilityRules.ts',
  ], 'Seed and validator presence does not establish complete primary-source provenance or activation.'),
  candidate('jawnarch', 'iee-policy-schema-and-migrations', 'JAWNarch policy database schema and migrations', 'database_migration', ['MULTI'], 'Separate JAWN IEE database boundary', [
    'artifacts/jawn-iee/migrations',
    'artifacts/jawn-iee/source/api/db/create-indexes.sql',
    'artifacts/jawn-iee/source/api/db/rls-policies.sql',
    'artifacts/jawn-iee/source/api/db/lifecycle/drizzleMigrations.integration.test.ts',
  ], 'Migrations are tied to JAWN-owned schemas, roles, and data boundaries; do not run them against this app database.'),
  candidate('jawnarch', 'jawn-partner-snap-medicaid-workflows', 'JAWNarch partner SNAP and Medicaid work flows', 'partner_workflow', ['SNAP', 'MEDICAID'], 'Separate SNAP partner and Medicaid staff paths', [
    'artifacts/jawn-benefits-portal/source/pages/partner/PartnerSubmitCertification.tsx',
    'artifacts/jawn-benefits-portal/source/pages/partner/PartnerBatchUpload.tsx',
    'artifacts/jawn-iee/source/api/routes/partnerPortal.routes.ts',
    'artifacts/jawn-iee/source/api/routes/workRequirement.routes.ts',
    'artifacts/jawn-benefits-portal/source/pages/applicant/MedicaidCEPortal.tsx',
    'artifacts/jawn-benefits-portal/source/pages/eligibility-worker/CommunityEngagementVerification.tsx',
  ], 'SNAP partner certifications and Medicaid staff exemptions are separate; the portal does not submit Medicaid exemption packets.'),
  candidate('jawnarch', 'jawn-partner-security-tests', 'JAWNarch partner authorization tests', 'validation_test', ['SNAP', 'MEDICAID'], 'Partner organization and staff route checks', [
    'artifacts/jawn-iee/source/api/routes/partnerPortal.routes.contract.test.ts',
    'artifacts/jawn-iee/source/engine/hybrid/neuroSymbolicEngine/snapPolicy.fail-closed.test.ts',
  ], 'Tests cover selected service boundaries; donor suites have not been run in this environment.'),
  candidate('jawnarch', 'policy-reference-service', 'JAWN policy source publication service', 'policy_provenance_service', ['SNAP', 'MULTI'], 'Separate policy-reference database and service', [
    'artifacts/jawn-policy-reference/product-boundary.json',
    'artifacts/jawn-policy-reference/service/migrations/001_jawn_policy_reference.sql',
    'artifacts/jawn-policy-reference/service/migrations/002_policy_publication_provenance.sql',
    'artifacts/jawn-policy-reference/service/fixtures/approved_snap_fy2026.sql',
  ], 'Boundary status is partial; the checked-in approved fixture is advisory and limited to one SNAP reference.'),
  candidate('jawnarch', 'jawn-qc-and-vita-engines', 'JAWN quality-control and tax engines', 'specialized_engine', ['SNAP', 'VITA', 'MULTI'], 'Separate QC and VITA artifacts', [
    'artifacts/jawn-quality-control/source/engine/fns310PolicyRules.service.ts',
    'artifacts/jawn-quality-control/source/ml/snapQcTrees.ts',
    'artifacts/jawn-quality-control/migrations',
    'artifacts/jawn-vita-efile-diy/server/tax/neuroSymbolicHybridGateway.ts',
    'artifacts/jawn-vita-efile-diy/migrations',
  ], 'These are separate products and data systems, not automatically part of benefit eligibility runtime.'),
  candidate('JAWNmono1', 'monolith-neurosymbolic-engines', 'JAWNmono1 neuro-symbolic and hybrid engines', 'engine_logic', ['SNAP', 'MEDICAID', 'TANF', 'MULTI'], 'Federal and selected state/local programs', [
    'engine/hybrid/neuroSymbolicEngine/index.ts',
    'engine/hybrid/hybridGateway/index.ts',
    'engine/hybrid/eligibilityEngine/facade.ts',
    'engine/z3/z3Solver.service.ts',
    'tests/engine/z3FormalRules.test.ts',
  ], 'Separate monolithic version; preserve differences from JAWNarch for comparison and import.'),
  candidate('JAWNmono1', 'monolith-rule-and-parameter-seeds', 'JAWNmono1 rule and parameter seed families', 'axiom_parameter_seed', ['SNAP', 'MEDICAID', 'TANF', 'LIHEAP', 'CCDF', 'EITC', 'MULTI'], 'Many states plus selected local jurisdictions; incomplete coverage varies by program', [
    'api/db/seeds/seedAllAxioms.ts',
    'api/db/seeds/seedZ3FormalRules.ts',
    'api/db/seeds/seedProgramParameters.ts',
    'api/db/seeds/seedTerritoryJurisdictions.ts',
    'api/routes/adminAxiomCoverage.routes.ts',
  ], 'Seed inventory and jurisdiction rows do not prove each program policy is verified or executable.'),
  candidate('JAWNmono1', 'monolith-policy-and-engine-variants', 'JAWNmono1 policy authoring and decision-table engines', 'engine_variant', ['SNAP', 'MULTI'], 'Selected state rules and federal policy', [
    'engine/policy/zenRuleEngine',
    'engine/policy/rules/formalRules.service.ts',
    'api/routes/zenRuleEngine.routes.ts',
    'api/application/policyImpactSimulator.service.ts',
    'tests/unit/documentationExportRulesAsCode.test.ts',
  ], 'Different engine paths may disagree; keep parity and authority checks explicit.'),
  candidate('JAWNmono1', 'monolith-medicaid-work-requirements', 'JAWNmono1 Medicaid work-hours and exemption workflow', 'program_workflow', ['MEDICAID'], 'Medicaid §4001 staff review path', [
    'api/routes/workRequirement.routes.ts',
    'cases/determinations/workRequirement.service.ts',
    'migrations/20260522950000_task4172_medicaid_work_hours_tracking/migration.sql',
    'tests/unit/workRequirement.routes.test.ts',
  ], 'Staff-side Medicaid evidence references are distinct from SNAP partner activity submission.'),
  candidate('JAWNmono1', 'monolith-partner-snap-et', 'JAWNmono1 SNAP E&T partner portal', 'partner_workflow', ['SNAP'], 'Partner submissions for SNAP E&T', [
    'api/routes/partnerPortal.routes.ts',
    'portal/pages/partner/PartnerSubmitCertification.tsx',
    'api/routes/communityPartnerCertification.routes.ts',
    'tests/unit/routes/partnerPortal.routes.test.ts',
  ], 'The visible partner submission path is SNAP E&T; it does not establish a Medicaid evidence submission path.'),
  candidate('JAWNmono1', 'monolith-income-document-intelligence', 'JAWNmono1 income and document intelligence', 'income_document_logic', ['SNAP', 'MEDICAID', 'MULTI'], 'Program-specific evidence and extraction services', [
    'cases/determinations/incomeVerification.service.ts',
    'documents/classification/documentClassification.service.ts',
    'documents/extraction',
    'engine/neural/documentVision/extraction.ts',
    'tests/documents/incomeVerification.test.ts',
  ], 'Extraction candidates require source review; model output is not a verified determination.'),
  candidate('JAWNmono1', 'monolith-migrations', 'JAWNmono1 database migrations and SQL', 'database_migration', ['MULTI'], 'Separate JAWNmono1 PostgreSQL database and schemas', [
    'migrations',
    'api/db/migrations',
  ], 'The repository has a distinct migration history and role model; do not replay wholesale into this SQLite app.'),
  candidate('qc_platform', 'qc-rule-and-prediction-engines', 'QC sidecar rules and predictive analytics', 'qc_rule_prediction', ['SNAP'], 'QC workflows and selected state policies', [
    'server/domain/eligibility.ts',
    'server/domain/qc_rules.ts',
    'server/domain/second_look_rules.ts',
    'server/domain/second_look_backtest.ts',
    'server/domain/error_rate_forecast.ts',
    'portal/pages/rules.tsx',
    'test/rules.core.test.ts',
  ], 'Separate QC sidecar; do not merge its case data with benefit applications.'),
  candidate('qc_platform', 'qc-snap-staged-jurisdiction-options', 'QC sidecar staged SNAP options by jurisdiction', 'staged_policy_data', ['SNAP'], '56 state, district, and territory folders plus NYC', [
    'research/rules-staging/state',
    'research/rules-staging/office/NY/NYC',
    'research/rules-mining/state-manual-sources.json',
    'research/rules-mining/STATE_UTILITY_CHECKED_2026-10-12.md',
  ], 'Staged utility/BBCE candidates only. Repository notes say source URLs are unchecked and identify incorrect staged values.'),
  candidate('qc_platform', 'qc-database-and-model-seeds', 'QC sidecar SQL schema and synthetic seed', 'database_schema_seed', ['SNAP', 'MULTI'], 'Separate QC sidecar database', [
    'server/db/schema.sql',
    'server/db/001_software_owner_review.sql',
    'server/db/002_clerk_identity.sql',
    'tools/demo/seed.ts',
    'test/db.migrations.test.ts',
  ], 'The demo seed is synthetic; sidecar schema and rules remain separate from the benefits application.'),
  candidate('apsllccode', 'policy-ai-assistance', 'Applied Policy Systems policy extraction assistant', 'policy_assistance', ['MULTI'], 'Policy-analysis prototype, not a benefits jurisdiction catalog', [
    'artifacts/applied-policy-systems/functions/api/ai/evaluate.ts',
    'artifacts/applied-policy-systems/functions/api/ai/extract-logic.ts',
    'artifacts/applied-policy-systems/src/config/ontology.ts',
    'artifacts/applied-policy-systems/src/components/ExtractionEngine.tsx',
    'artifacts/applied-policy-systems/tests/functions/ai.test.ts',
  ], 'Inspiration and candidate implementation only; do not treat generated logic as legal authority.'),
  candidate('ogqc1', 'legacy-qc-z3', 'Earlier QC Z3 and prediction implementation', 'legacy_qc_engine', ['SNAP'], 'Older quality-control codebase', [
    'src/engine/z3Solver.service.ts',
    'src/engine/fns310PolicyRules.service.ts',
    'src/engine/snapErrorPrediction.service.ts',
    'src/engine/riskLogic.service.ts',
  ], 'Kept as a separate historical implementation for comparison, not assumed current or correct.'),
  candidate('og2', 'repository-scan', 'og2 repository scan', 'repository_inventory', [], 'No rule-engine scope identified in the scanned tree', [], 'The complete tree contained no matching policy, rule, solver, seed, migration, or SQL paths.'),
]);

export function sourceUrl(repository, commit, path) {
  if (repository === 'income-verification-screens') return null;
  const kind = path.includes('.') ? 'blob' : 'tree';
  return `https://github.com/Nash0984/${repository}/${kind}/${commit}/${path}`;
}
