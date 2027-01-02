import { randomUUID } from 'node:crypto';
import { categoricalNetIncomeReview } from '../calculation/categoricalNetIncomeTest.js';
import { AppError } from '../errors.js';
import { withTransaction } from '../database/openDatabase.js';
import { evidenceHash } from '../rules/partnerEvaluationSnapshot.js';
import { runZ3 } from '../rules/z3Engine.js';
import { portfolioFactDeclarations } from '../rules/portfolioExpressions.js';
import { createRateLimiter } from '../server/rateLimiter.js';
import { exactProgramInput } from './programCaseStore.js';
import { assistProgramCase, programCaseProviderSnapshot } from './programCaseAssistance.js';
import { requireReferenceInputs } from '../rules/portfolioReferencePolicy.js';
import { inspectPortfolioExpression } from '../rules/portfolioExpressions.js';
import { validPortfolioFact } from '../rules/portfolioFactSchema.js';
import { evaluateSnapBenefit } from './snapBenefitEvaluation.js';
import { staffReviewReasons } from './staffReviewReasons.js';
import { taxCreditRefundNote } from './taxCreditRefundNote.js';

export function createProgramCaseEvaluation({ db, agencyId, store, providerSettings, providerRegistry, clock, solver = runZ3 }) {
  const inFlight = new Set();
  const limiter = createRateLimiter({ limit: 12, windowMs: 60000, clock });
  const latest = (row) => db.prepare(`SELECT * FROM program_case_evaluations
    WHERE agency_id=? AND case_id=? AND status='completed' ORDER BY created_at DESC,rowid DESC LIMIT 1`).get(agencyId, row.id);
  function requireCurrent(row) {
    const packageValue = store.currentPackage(row);
    if (packageValue.executionIssue) throw new AppError(409, 'program_execution_mapping_required', packageValue.executionIssue);
    const run = latest(row);
    const input = store.input(row);
    requireReferenceInputs(input.datedReferenceInput);
    if (!run || run.input_hash !== evidenceHash(input) || run.rule_hash !== row.package_hash
      || run.provider_revision !== providerSettings.read().revision) {
      throw new AppError(409, 'program_evaluation_required', 'Evaluate the current facts and settings before making or submitting a decision.');
    }
    return run;
  }
  async function evaluate(id, body, actor) {
    exactProgramInput(body, ['version']);
    const row = store.find(id); store.checkVersion(row, body.version);
    const packageValue = store.currentPackage(row);
    if (packageValue.executionIssue) throw new AppError(409, 'program_execution_mapping_required', packageValue.executionIssue);
    const input = store.input(row);
    const snapWorkflow = packageValue.caseWorkflow === 'snap-benefit';
    if (snapWorkflow && (store.hasPendingInformation(row) || Object.entries(input.intakePolicy.parameters)
      .some(([name, value]) => input.facts[name] !== value))) {
      throw new AppError(409, 'program_income_review_not_ready', 'Resolve open information requests and keep the filed SNAP policy parameters unchanged before reviewing.');
    }
    const unresolvedFact = packageValue.referenceWorkflow?.unresolvedFacts?.find(({ fact, values }) =>
      values.includes(input.facts[fact]));
    if (unresolvedFact) {
      throw new AppError(409, 'program_fact_unresolved',
        'Check Philadelphia City records and record the debt-condition status before running this rule check. No decision was made.');
    }
    const facts = requireReferenceInputs(input.datedReferenceInput) ?? input.facts;
    const encodedFactNames = [...new Set(packageValue.encodings.flatMap((rule) =>
      inspectPortfolioExpression(rule.z3Logic).requiredFacts.map(({ name }) => name)))];
    const portfolioFacts = snapWorkflow
      ? Object.fromEntries(encodedFactNames.map((name) => [name, facts[name]]))
      : facts;
    try {
      if (snapWorkflow && (Object.keys(facts).length !== packageValue.requiredFacts.length
        || packageValue.requiredFacts.some((field) => !Object.hasOwn(facts, field.name)
          || !validPortfolioFact(field.name, field.type, facts[field.name], field)))) {
        throw new Error('Incomplete SNAP facts.');
      }
      portfolioFactDeclarations(packageValue.encodings, portfolioFacts);
    } catch {
      throw new AppError(400, 'invalid_program_facts', 'Save all required source-typed facts before evaluating.');
    }
    if (inFlight.has(id) || inFlight.size >= 4) throw new AppError(409, 'program_evaluation_in_progress', 'Wait for the active evaluation to finish.');
    if (!limiter.hit(actor).allowed) throw new AppError(429, 'program_evaluation_rate_limited', 'Wait a minute before starting more evaluations.');
    const settings = structuredClone(providerSettings.read());
    const provider = snapWorkflow
      ? { revision: settings.revision, enabled: false, processingAuthority: 'agency-snap-case-review' }
      : programCaseProviderSnapshot(settings, agencyId);
    const runId = randomUUID();
    const inputHash = evidenceHash(input);
    const refundNote = taxCreditRefundNote(row.program_code, row.policy_date);
    const evidence = { compilerVersion: 'portfolio-smtlib-v1', llmStatus: provider.enabled ? 'not_called' : 'disabled', solver: null,
      manualRules: packageValue.manualRules, completeEligibilityDetermination: false,
      ...staffReviewReasons(packageValue, row.jurisdiction_code, row.policy_date, 'application', clock()),
      ...(refundNote ? { staffNotes: [refundNote] } : {}) };
    const persistEvidence = () => db.prepare('UPDATE program_case_evaluations SET result_json=? WHERE id=? AND agency_id=?')
      .run(JSON.stringify(evidence), runId, agencyId);
    const assertCurrent = () => {
      const current = store.find(id);
      store.checkVersion(current, row.version);
      if (evidenceHash(store.input(current)) !== inputHash) throw new AppError(409, 'program_evidence_changed', 'Partner authorization or case evidence changed during evaluation. Run it again.');
      store.currentPackage(row);
      if (providerSettings.read().revision !== settings.revision) throw new AppError(409, 'program_provider_policy_changed', 'Model settings changed during evaluation. Run it again.');
    };
    inFlight.add(id);
    try {
      withTransaction(db, () => {
        db.prepare(`INSERT INTO program_case_evaluations(id,case_id,agency_id,case_version,input_hash,input_json,rule_hash,rule_json,
          provider_revision,provider_json,status,result_json,actor,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,'started',?,?,?)`)
          .run(runId, id, agencyId, row.version, inputHash, JSON.stringify(input), packageValue.hash, JSON.stringify(packageValue),
            settings.revision, JSON.stringify(provider), JSON.stringify(evidence), actor, store.now());
        store.audit(actor, 'program.evaluation_started', row, { runId, inputHash, ruleHash: packageValue.hash,
          compilerVersion: evidence.compilerVersion, providerRevision: settings.revision, llmEnabled: provider.enabled });
      });
      const [solved, snapResult] = await Promise.all([
        solver({ kind: 'portfolio', facts: { values: portfolioFacts }, rules: { encodings: packageValue.encodings } }),
        snapWorkflow ? evaluateSnapBenefit({ facts, ruleSet: input.intakePolicy.ruleSet, solver }) : null,
      ]);
      store.find(id);
      if (solved.status !== 'sat' || solved.uniqueness !== 'unsat' || !solved.proof
        || !packageValue.encodings.every((_rule, index) => [0, 1].includes(solved.model?.[`portfolio_check_${index}`]))) {
        throw new AppError(503, 'program_solver_inconclusive', 'The solver could not prove a unique result. No decision was made.');
      }
      evidence.solver = solved;
      if (snapResult) {
        const netReview = categoricalNetIncomeReview({ jurisdictionCode: row.jurisdiction_code, date: row.policy_date,
          facts, calculation: snapResult.calculation, rules: input.intakePolicy.ruleSet });
        if (netReview) evidence.staffReviewReasons = [...(evidence.staffReviewReasons ?? []),
          { criterion: netReview.criterion, detail: netReview.detail }];
        evidence.snapCalculation = snapResult.calculation;
        evidence.snapSolver = snapResult.proof;
        evidence.snapRuleSetHash = input.intakePolicy.ruleSetHash;
        evidence.snapCompilerVersion = snapResult.compilerVersion;
      }
      evidence.ruleChecks = packageValue.encodings.map((rule, index) => ({ key: rule.key, ruleId: rule.id,
        ruleName: rule.ruleName, met: solved.model[`portfolio_check_${index}`] === 1, citation: rule.statutoryCitation }));
      persistEvidence();
      assertCurrent();
      const explanationInput = { program: row.program_code, jurisdiction: row.jurisdiction_code, policyDate: row.policy_date,
        facts, trace: evidence.ruleChecks, manualRequirements: packageValue.manualRules,
        scope: packageValue.legalCoverage, completeEligibilityDetermination: false };
      const assistance = await assistProgramCase({ snapshot: provider, registry: providerRegistry, input: explanationInput,
        ruleIds: new Set(packageValue.rules.map((rule) => rule.id)),
        onStart: (value) => {
          evidence.llmStatus = 'started'; evidence.llmInput = value; persistEvidence();
          store.audit('program-rules-assistance', 'program.ai_assistance_started', row, { runId,
            providerId: provider.providerId, modelId: provider.modelId, inputHash: evidenceHash(value), promptHash: provider.promptHash,
            processingAuthority: provider.processingAuthority });
        },
        onOutput: (value) => { evidence.rawModelResponse = value; persistEvidence(); },
      });
      Object.assign(evidence, assistance);
      withTransaction(db, () => {
        assertCurrent();
        db.prepare("UPDATE program_case_evaluations SET status='completed',result_json=?,completed_at=? WHERE id=? AND agency_id=?")
          .run(JSON.stringify(evidence), store.now(), runId, agencyId);
        db.prepare("UPDATE program_cases SET state='evaluated',decision_json=NULL,version=version+1,updated_at=? WHERE id=? AND agency_id=?")
          .run(store.now(), id, agencyId);
        store.audit(actor, 'program.evaluation_completed', row, { runId, inputHash, ruleHash: packageValue.hash,
          resultHash: evidenceHash(evidence), llmStatus: evidence.llmStatus, assistanceErrorCode: evidence.assistanceErrorCode ?? null,
          finalDecision: 'human-required' });
      });
      return store.view(id);
    } catch (error) {
      const safeCodes = new Set(['program_case_changed', 'program_policy_changed', 'program_evidence_changed', 'program_provider_policy_changed', 'program_solver_inconclusive',
        'solver_timeout', 'solver_busy', 'solver_unavailable', 'rules_assistance_unavailable', 'rules_assistance_timeout', 'invalid_rules_assistance']);
      const code = safeCodes.has(error.code) ? error.code : 'program_evaluation_failed';
      if (evidence.llmStatus === 'started') evidence.llmStatus = 'failed';
      withTransaction(db, () => {
        db.prepare("UPDATE program_case_evaluations SET status='failed',result_json=?,error_code=?,completed_at=? WHERE id=? AND agency_id=?")
          .run(JSON.stringify(evidence), code, store.now(), runId, agencyId);
        store.audit(actor, 'program.evaluation_failed', row, { runId, inputHash, ruleHash: packageValue.hash, errorCode: code, llmStatus: evidence.llmStatus });
      });
      if (error instanceof AppError) throw error;
      throw new AppError(503, code, 'The evaluation could not finish. Its evidence was retained; no decision was made.');
    } finally { inFlight.delete(id); }
  }
  return { evaluate, requireCurrent };
}
