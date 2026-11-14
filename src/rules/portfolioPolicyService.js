import { randomUUID } from 'node:crypto';
import { AppError } from '../errors.js';
import { appendAudit } from '../audit/auditLog.js';
import { withTransaction } from '../database/openDatabase.js';
import { evidenceHash } from './partnerEvaluationSnapshot.js';
import { portfolioFactDeclarations } from './portfolioExpressions.js';
import { validPortfolioFact } from './portfolioFactSchema.js';
import { runZ3 } from './z3Engine.js';
import { exactProgramInput } from '../programs/programCaseStore.js';
import { assistProgramCase, programCaseProviderSnapshot } from '../programs/programCaseAssistance.js';

const fail = (status, code, message) => { throw new AppError(status, code, message); };
const text = (value, min, max) => typeof value === 'string' && value.trim().length >= min
  && value.length <= max && !/[\u0000-\u001f]/.test(value);
const date = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function createPortfolioPolicyService({ db, agencyId, catalog, clock, solver = runZ3, providerSettings, providerRegistry, environment }) {
  const now = () => clock().toISOString();
  const audit = (actor, event, details) => appendAudit(db, { actor, event, details, at: now() });
  const actorFor = (user) => `staff:${user.id}`;
  const inFlight = new Set();
  const find = (id) => {
    const row = db.prepare('SELECT * FROM program_policy_versions WHERE id=? AND agency_id=?').get(id, agencyId);
    if (!row) fail(404, 'program_policy_not_found', 'That policy version is unavailable.');
    return row;
  };
  const snapshot = (row) => row ? {
    id: row.id, packageId: row.package_id, packageHash: row.package_hash, label: row.label,
    effectiveFrom: row.effective_from, effectiveTo: row.effective_to, parameters: JSON.parse(row.parameters_json),
    citation: row.citation, contentHash: row.content_hash,
  } : null;
  function read(id) {
    const row = find(id);
    const activation = db.prepare('SELECT actor,sequence,supersedes_policy_id AS supersedesPolicyId FROM program_policy_activations WHERE policy_id=? AND agency_id=?').get(id, agencyId);
    return { ...snapshot(row), status: row.status, note: row.note, stagedBy: row.actor, activation: activation ?? null,
      createdAt: row.created_at, activatedAt: row.activated_at,
      tests: db.prepare('SELECT id,passed,content_hash AS contentHash,results_json,evidence_json,created_at AS createdAt FROM program_policy_tests WHERE agency_id=? AND policy_id=? ORDER BY rowid DESC')
        .all(agencyId, id).map(({ results_json, evidence_json, ...test }) => ({ ...test, passed: Boolean(test.passed),
          results: JSON.parse(results_json), evidence: JSON.parse(evidence_json) })) };
  }
  function list() {
    return { policies: db.prepare('SELECT id FROM program_policy_versions WHERE agency_id=? ORDER BY created_at DESC,rowid DESC')
      .all(agencyId).map(({ id }) => read(id)) };
  }
  function select(packageId, policyDate) {
    return snapshot(db.prepare(`SELECT v.* FROM program_policy_versions v LEFT JOIN program_policy_activations a
      ON a.policy_id=v.id AND a.agency_id=v.agency_id WHERE v.agency_id=? AND v.package_id=? AND v.status='active'
      AND v.effective_from<=? AND (v.effective_to IS NULL OR v.effective_to>=?)
      ORDER BY v.effective_from DESC,COALESCE(a.sequence,0) DESC,v.rowid DESC LIMIT 1`)
      .get(agencyId, packageId, policyDate, policyDate));
  }
  function binding(row) {
    const bound = db.prepare('SELECT snapshot_json FROM program_case_policy_bindings WHERE case_id=? AND agency_id=?').get(row.id, agencyId);
    const selected = select(row.package_id, row.policy_date);
    const retained = bound ? JSON.parse(bound.snapshot_json) : null;
    return { snapshot: retained, available: selected, current: (selected?.id ?? null) === (retained?.id ?? null)
      && (selected?.contentHash ?? null) === (retained?.contentHash ?? null) };
  }
  function requireBinding(row) {
    const value = binding(row);
    if (!value.current) fail(409, 'program_policy_binding_required', 'An updated policy applies to this date. Explicitly bind it and review changed facts before evaluating or deciding.');
    return value;
  }
  function stage(body, user) {
    exactProgramInput(body, ['packageId', 'label', 'effectiveFrom', 'effectiveTo', 'parameters', 'citation', 'note']);
    const pkg = catalog.get(body.packageId);
    if (!pkg || pkg.executionIssue || pkg.scopeIssue) fail(400, 'invalid_program_policy_package', 'Choose a mapped, executable source package. Other source requirements remain retained for review.');
    if (!text(body.label, 3, 120) || !text(body.citation, 10, 1500) || !text(body.note, 10, 1500)
      || !date(body.effectiveFrom) || (body.effectiveTo != null && (!date(body.effectiveTo) || body.effectiveTo < body.effectiveFrom))
      || pkg.rules.some((rule) => rule.effectiveDate && rule.effectiveDate > body.effectiveFrom)) {
      fail(400, 'invalid_program_policy', 'Provide a label, source citation, change reason and effective dates consistent with the source.');
    }
    const fields = pkg.requiredFacts.filter((field) => field.role === 'policy_parameter');
    exactProgramInput(body.parameters, fields.map((field) => field.name));
    if (fields.some((field) => !validPortfolioFact(field.name, field.type, body.parameters[field.name]))) {
      fail(400, 'invalid_program_parameters', 'Provide every policy parameter in its declared type and source units.');
    }
    const id = randomUUID();
    const content = { packageId: pkg.id, packageHash: pkg.hash, label: body.label.trim(), effectiveFrom: body.effectiveFrom,
      effectiveTo: body.effectiveTo ?? null, parameters: body.parameters, citation: body.citation.trim(), note: body.note.trim() };
    withTransaction(db, () => {
      db.prepare(`INSERT INTO program_policy_versions(id,agency_id,package_id,package_hash,label,effective_from,effective_to,
        parameters_json,citation,note,content_hash,status,actor,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'staged',?,?)`)
        .run(id, agencyId, pkg.id, pkg.hash, content.label, content.effectiveFrom, content.effectiveTo,
          JSON.stringify(content.parameters), content.citation, content.note, evidenceHash(content), actorFor(user), now());
      audit(actorFor(user), 'program.policy_staged', { policyId: id, packageId: pkg.id, contentHash: evidenceHash(content) });
    });
    return read(id);
  }
  async function test(id, body, user) {
    exactProgramInput(body, ['scenarios']);
    const row = find(id);
    if (row.status === 'active') fail(409, 'program_policy_immutable', 'Active policy versions are immutable. Stage a new version.');
    const pkg = catalog.get(row.package_id);
    if (pkg?.hash !== row.package_hash) fail(409, 'program_policy_changed', 'The exact source package must be available.');
    if (!Array.isArray(body.scenarios) || body.scenarios.length < 2 || body.scenarios.length > 20
      || !body.scenarios.some((item) => item?.expectedOutcome === 0) || !body.scenarios.some((item) => item?.expectedOutcome === 1)) {
      fail(400, 'invalid_program_scenarios', 'Supply 2–20 named synthetic boundary scenarios, including both passing and failing checks.');
    }
    const parameters = JSON.parse(row.parameters_json);
    const scenarios = body.scenarios.map((item) => {
      exactProgramInput(item, ['name', 'facts', 'expectedOutcome']);
      if (!text(item.name, 1, 120) || ![0, 1].includes(item.expectedOutcome)
        || !item.facts || typeof item.facts !== 'object' || Array.isArray(item.facts)
        || Object.entries(parameters).some(([key, value]) => Object.hasOwn(item.facts, key) && item.facts[key] !== value)) {
        fail(400, 'invalid_program_scenarios', 'Use named synthetic facts without changing the proposed policy parameters.');
      }
      const facts = { ...item.facts, ...parameters };
      try { portfolioFactDeclarations(pkg.encodings, facts); } catch { fail(400, 'invalid_program_scenarios', 'Supply all and only the source-typed scenario facts.'); }
      return { name: item.name, facts, expectedOutcome: item.expectedOutcome };
    });
    if (inFlight.size >= 2 || inFlight.has(id)) fail(409, 'program_policy_test_busy', 'Wait for the running policy test to finish.');
    const results = [];
    const settings = structuredClone(providerSettings.read());
    const provider = programCaseProviderSnapshot(settings, agencyId);
    const evidence = { compilerVersion: 'portfolio-smtlib-v1', provider, llmStatus: provider.enabled ? 'not_called' : 'disabled' };
    inFlight.add(id);
    try {
      audit(actorFor(user), 'program.policy_test_started', { policyId: id, contentHash: row.content_hash,
        providerRevision: settings.revision, llmEnabled: provider.enabled, scenarioHash: evidenceHash(scenarios) });
      for (const scenario of scenarios) {
        const solverResult = await solver({ kind: 'portfolio', facts: { values: scenario.facts }, rules: { encodings: pkg.encodings } });
        results.push({ ...scenario, solver: solverResult, passed: solverResult.status === 'sat'
          && solverResult.uniqueness === 'unsat' && Boolean(solverResult.proof) && solverResult.model.outcome_code === scenario.expectedOutcome });
      }
      if (provider.enabled && environment !== 'synthetic') fail(409, 'program_policy_ai_authority_required', 'Real-data model transmission is not authorized.');
      const explanationInput = { environment: 'synthetic', purpose: 'policy-boundary-test-review', policyHash: row.content_hash,
        programCode: pkg.programCode, jurisdictionCode: pkg.jurisdictionCode,
        rules: pkg.rules.map((rule) => ({ id: rule.id, citation: rule.statutoryCitation })),
        comparisons: results.map(({ name, facts, expectedOutcome, solver: run, passed }) => ({ name, facts, expectedOutcome,
          actualOutcome: run.model?.outcome_code ?? null, passed })) };
      if (providerSettings.read().revision !== settings.revision) fail(409, 'program_policy_provider_changed', 'Model settings changed during testing. Run the test again.');
      Object.assign(evidence, await assistProgramCase({ snapshot: provider, registry: providerRegistry, input: explanationInput,
        ruleIds: new Set(pkg.rules.map((rule) => rule.id)),
        onStart: (input) => {
          if (Buffer.byteLength(JSON.stringify(input)) > 65536) fail(400, 'program_policy_explanation_size', 'Use fewer synthetic scenarios for this model-assisted review.');
          evidence.llmStatus = 'started'; evidence.llmInput = input;
          audit(actorFor(user), 'ai.program_policy_assistance_started', { policyId: id, inputHash: evidenceHash(input),
            promptHash: provider.promptHash, providerId: provider.providerId, modelId: provider.modelId });
        },
        onOutput: (output) => { evidence.rawModelResponse = output; },
      }));
      if (providerSettings.read().revision !== settings.revision) fail(409, 'program_policy_provider_changed', 'Model settings changed during testing. Run the test again.');
      const passed = results.every((item) => item.passed);
      withTransaction(db, () => {
        if (find(id).status === 'active') fail(409, 'program_policy_immutable', 'This policy was activated during testing.');
        db.prepare(`INSERT INTO program_policy_tests(id,agency_id,policy_id,content_hash,passed,results_json,evidence_json,actor,created_at)
          VALUES(?,?,?,?,?,?,?,?,?)`).run(randomUUID(), agencyId, id, row.content_hash, Number(passed), JSON.stringify(results), JSON.stringify(evidence), actorFor(user), now());
        db.prepare('UPDATE program_policy_versions SET status=? WHERE id=? AND agency_id=?').run(passed ? 'tested' : 'test_failed', id, agencyId);
        audit(actorFor(user), 'program.policy_tested', { policyId: id, contentHash: row.content_hash, passed, scenarioCount: results.length,
          resultHash: evidenceHash({ results, evidence }), llmStatus: evidence.llmStatus });
      });
      return read(id);
    } catch (error) {
      if (evidence.llmStatus === 'started') evidence.llmStatus = 'failed';
      withTransaction(db, () => {
        db.prepare(`INSERT INTO program_policy_tests(id,agency_id,policy_id,content_hash,passed,results_json,evidence_json,actor,created_at)
          VALUES(?,?,?,?,0,?,?,?,?)`).run(randomUUID(), agencyId, id, row.content_hash,
            JSON.stringify([...results, { passed: false, errorCode: 'policy_test_incomplete', requestedScenarios: scenarios }]),
            JSON.stringify(evidence), actorFor(user), now());
        if (find(id).status !== 'active') db.prepare("UPDATE program_policy_versions SET status='test_failed' WHERE id=? AND agency_id=?").run(id, agencyId);
        audit(actorFor(user), 'program.policy_test_failed', { policyId: id, contentHash: row.content_hash, code: 'policy_test_incomplete' });
      });
      if (error instanceof AppError) throw error;
      fail(503, 'program_policy_test_unavailable', 'Policy testing could not finish. No policy was activated.');
    } finally { inFlight.delete(id); }
  }
  function activate(id, body, user) {
    exactProgramInput(body, ['contentHash', 'supersedesPolicyId']);
    const row = find(id);
    const latest = db.prepare('SELECT * FROM program_policy_tests WHERE policy_id=? AND agency_id=? ORDER BY rowid DESC LIMIT 1').get(id, agencyId);
    if (row.status !== 'tested' || row.content_hash !== body.contentHash || !latest?.passed || latest.content_hash !== row.content_hash) {
      fail(409, 'program_policy_test_required', 'Activate only the exact version whose latest boundary test passed.');
    }
    const samePeriod = db.prepare(`SELECT v.id FROM program_policy_versions v LEFT JOIN program_policy_activations a ON a.policy_id=v.id
      WHERE v.agency_id=? AND v.package_id=? AND v.effective_from=? AND v.status='active'
      ORDER BY COALESCE(a.sequence,0) DESC,v.rowid DESC LIMIT 1`)
      .get(agencyId, row.package_id, row.effective_from);
    if ((samePeriod?.id ?? null) !== (body.supersedesPolicyId ?? null)) {
      fail(409, 'program_policy_period_conflict', 'Confirm the exact prior version when publishing a correction for an existing effective date. Its history remains retained.');
    }
    withTransaction(db, () => {
      db.prepare('INSERT INTO program_policy_activations(policy_id,agency_id,supersedes_policy_id,actor,activated_at) VALUES(?,?,?,?,?)')
        .run(id, agencyId, samePeriod?.id ?? null, actorFor(user), now());
      db.prepare("UPDATE program_policy_versions SET status='active',activated_at=? WHERE id=? AND agency_id=?").run(now(), id, agencyId);
      audit(actorFor(user), 'program.policy_activated', { policyId: id, packageId: row.package_id, contentHash: row.content_hash,
        effectiveFrom: row.effective_from, effectiveTo: row.effective_to, supersedesPolicyId: samePeriod?.id ?? null, priorPoliciesRetained: true });
    });
    return read(id);
  }
  function bind(row, policyId, actor) {
    const selected = select(row.package_id, row.policy_date);
    if (!selected || selected.id !== policyId) fail(409, 'program_policy_not_applicable', 'Bind the active version for this exact source package and case date.');
    const previous = binding(row).snapshot;
    db.prepare(`INSERT INTO program_case_policy_bindings(case_id,agency_id,policy_id,snapshot_json,actor,bound_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(case_id) DO UPDATE SET policy_id=excluded.policy_id,snapshot_json=excluded.snapshot_json,actor=excluded.actor,bound_at=excluded.bound_at`)
      .run(row.id, agencyId, selected.id, JSON.stringify(selected), actor, now());
    audit(actor, 'program.case_policy_bound', { caseId: row.id, policyId: selected.id, previousPolicyId: previous?.id ?? null, contentHash: selected.contentHash });
    return selected;
  }
  return { list, read, stage, test, activate, select, binding, requireBinding, bind };
}
