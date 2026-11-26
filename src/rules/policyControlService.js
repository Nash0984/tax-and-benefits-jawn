import { createHash, randomUUID } from 'node:crypto';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';
import { calculateSnapBenefit, standardDeductionForSize, valueForSize } from '../calculation/calculateSnapBenefit.js';
import { findRuleSet, validateRuleSet } from '../calculation/snapRules.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { canonicalJson } from '../partners/canonicalJson.js';
import { sameCode } from '../identifiers/codeIdentity.js';
import { runZ3 } from './z3Engine.js';
import { validateEditableSnapPolicy } from './policyValidation.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const digest = (value) => createHash('sha256').update(typeof value === 'string' ? value : canonicalJson(value)).digest('hex');
const POLICY_SIZE_LIMIT = 64 * 1024;
const IMPACT_SIZE_LIMIT = 16 * 1024 * 1024;
const APPRAISAL_OUTCOMES = ['benefit', 'not_eligible_gross', 'not_eligible_net', 'no_benefit_initial_month', 'no_benefit'];
const dayBefore = (date) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};
const dayAfter = (date) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const fail = (status, code, message) => { throw new AppError(status, code, message); };
const overlapping = (a, b) => a.effective.from <= b.effective.to && b.effective.from <= a.effective.to;
const sameCodes = (left, right) => Array.isArray(left) && Array.isArray(right)
  && left.length === right.length && left.every((code) => right.some((candidate) => sameCode(code, candidate)));

function syntheticScenarioSet(rules) {
  const size = 1;
  const gross = valueForSize(rules.grossMonthlyIncomeLimit, size);
  const net = valueForSize(rules.netMonthlyIncomeLimit, size);
  const standard = standardDeductionForSize(rules, size);
  const base = { householdSize: size, hasElderlyOrDisabledMember: false, categoricallyEligible: false,
    earnedIncome: 0, unearnedIncome: 0, dependentCare: 0, medicalExpenses: 0, shelterCosts: 0, initialMonth: false };
  return [
    { id: 'gross-at-limit', facts: { ...base, unearnedIncome: gross } },
    { id: 'gross-one-dollar-over', facts: { ...base, unearnedIncome: gross + 1 } },
    { id: 'net-at-limit', facts: { ...base, unearnedIncome: net + standard } },
    { id: 'net-one-dollar-over', facts: { ...base, unearnedIncome: net + standard + 1 } },
    { id: 'shelter-and-elderly-medical', facts: {
      ...base, hasElderlyOrDisabledMember: true, unearnedIncome: net + standard + 500,
      medicalExpenses: rules.excessMedicalThreshold + 50, shelterCosts: rules.maximumExcessShelterDeduction + 100,
    } },
    { id: 'categorically-eligible-household', facts: { ...base, categoricallyEligible: true, unearnedIncome: gross + 100 } },
    { id: 'larger-household-first-month', facts: {
      ...base, householdSize: 4, earnedIncome: 900, unearnedIncome: 150, shelterCosts: 1100, initialMonth: true,
    } },
    { id: 'zero-income-continuing-month', facts: base },
  ];
}

function summarize(run) {
  const result = run.reference;
  return {
    outcome: result.outcome, eligible: result.eligible, benefit: result.benefit,
    netIncome: result.netIncome, householdShare: result.householdShare,
  };
}

export function createPolicyControlService({ db, agencyId, ruleSets, boundRuleSetId, explainPolicyImpact, compilerVersion, clock = () => new Date() }) {
  const originalRuleSets = ruleSets.map(clone);
  const now = () => clock().toISOString();

  function requireHealthyAudit() {
    if (!verifyAuditLog(db).ok) fail(503, 'audit_unavailable', 'Policy changes are disabled while the audit trail needs repair.');
  }

  function validate(policy) {
    const errors = validateEditableSnapPolicy(policy, {
      area: scope.area, stateCodes: scope.stateCodes,
    });
    if (errors.length) throw new AppError(400, 'invalid_policy_package', errors.join(' '));
    const bytes = Buffer.byteLength(canonicalJson(policy));
    if (bytes > POLICY_SIZE_LIMIT) fail(413, 'policy_too_large', 'The policy package exceeds the supported size.');
  }

  const scopeRule = originalRuleSets.find((rule) => rule.id === boundRuleSetId && sameCode(rule.program, 'SNAP'));
  if (!scopeRule) throw new TypeError('Policy controls need an explicitly bound SNAP rule set.');
  const scope = { area: scopeRule.area, stateCodes: [...scopeRule.stateCodes] };

  function recoverInterruptedTests() {
    const interrupted = db.prepare("SELECT id, policy_revision_id FROM policy_test_runs WHERE agency_id=? AND status='started'").all(agencyId);
    if (interrupted.length === 0 || !verifyAuditLog(db).ok) return;
    const at = now();
    withTransaction(db, () => {
      for (const run of interrupted) {
        db.prepare("UPDATE policy_test_runs SET status='failed', llm_status=CASE WHEN llm_status IN ('pending','completed') THEN 'failed' ELSE llm_status END, error_code='policy_test_interrupted', completed_at=? WHERE id=?")
          .run(at, run.id);
        db.prepare("UPDATE policy_revisions SET status='staged', latest_test_id=? WHERE id=?")
          .run(run.id, run.policy_revision_id);
        appendAudit(db, { actor: 'system', event: 'policy.impact_test_interrupted', at,
          details: { agencyId, runId: run.id, revisionId: run.policy_revision_id, errorCode: 'policy_test_interrupted' } });
      }
    });
  }

  function rehydrate() {
    const output = originalRuleSets.map(clone);
    const activated = db.prepare(`SELECT policy_json, supersedes_json FROM policy_revisions
      WHERE agency_id = ? AND activated_at IS NOT NULL ORDER BY activated_at, id`).all(agencyId);
    for (const row of activated) {
      const policy = JSON.parse(row.policy_json);
      validate(policy);
      for (const oldId of JSON.parse(row.supersedes_json)) {
        const old = output.find((rule) => rule.id === oldId);
        if (old) {
          if (policy.effective.from <= old.effective.from) output.splice(output.indexOf(old), 1);
          else old.effective.to = dayBefore(policy.effective.from);
        }
      }
      output.push(policy);
    }
    ruleSets.splice(0, ruleSets.length, ...output);
  }

  function activePackageFor(policy, candidates = ruleSets) {
    const overlaps = candidates.filter((item) => sameCode(item.program, policy.program)
      && sameCodes(item.stateCodes, policy.stateCodes)
      && overlapping(item, policy));
    if (overlaps.length > 1) fail(409, 'policy_baseline_ambiguous', 'The policy period overlaps more than one active rule package.');
    if (overlaps.length === 1) {
      const old = overlaps[0];
      if (old.area !== policy.area || !sameCodes(old.stateCodes, policy.stateCodes)
        || policy.effective.to !== old.effective.to || policy.effective.from < old.effective.from) {
        fail(409, 'unsupported_policy_replacement', 'A mid-period correction must use the same jurisdiction and end date as the rule package it replaces.');
      }
      return [old];
    }
    const prior = candidates.filter((item) => sameCode(item.program, policy.program)
      && item.area === policy.area
      && sameCodes(item.stateCodes, policy.stateCodes)
      && item.effective.to < policy.effective.from)
      .sort((a, b) => b.effective.to.localeCompare(a.effective.to))[0];
    if (!prior || dayAfter(prior.effective.to) !== policy.effective.from) {
      fail(409, 'policy_effective_gap', 'The policy must begin immediately after the current rule period or explicitly replace its remaining period.');
    }
    return [];
  }

  function stage(input, actor) {
    requireHealthyAudit();
    if (!input || Object.keys(input).sort().join(',') !== 'ruleSet') fail(400, 'invalid_policy_request', 'Provide only the SNAP ruleSet package.');
    const policy = clone(input.ruleSet);
    validate(policy);
    if (ruleSets.some((item) => item.id === policy.id)
      || db.prepare('SELECT 1 FROM policy_revisions WHERE agency_id = ? AND rule_set_id = ?').get(agencyId, policy.id)) {
      fail(409, 'policy_id_exists', 'Use a new rule-set ID. Existing policy records are immutable.');
    }
    const supersedes = activePackageFor(policy).map((item) => item.id);
    const id = randomUUID();
    const at = now();
    const policyJson = canonicalJson(policy);
    withTransaction(db, () => {
      db.prepare(`INSERT INTO policy_revisions
        (id, agency_id, program, rule_set_id, policy_json, policy_hash, sources_json, supersedes_json,
         status, created_by, created_at)
        VALUES (?, ?, 'SNAP', ?, ?, ?, ?, ?, 'staged', ?, ?)`)
        .run(id, agencyId, policy.id, policyJson, digest(policyJson), JSON.stringify(policy.sources),
          JSON.stringify(supersedes), actor, at);
      appendAudit(db, { actor, event: 'policy.revision_staged', at, details: {
        agencyId, program: 'SNAP', revisionId: id, ruleSetId: policy.id,
        policyHash: digest(policyJson), effective: policy.effective, jurisdictionCount: policy.stateCodes.length,
        supersedes,
      } });
    });
    return getRevision(id);
  }

  async function verifyRun(policy, baseline, facts) {
    const reference = calculateSnapBenefit(facts, policy);
    const solver = await runZ3({ kind: 'snap', facts, rules: policy });
    const expectedCode = APPRAISAL_OUTCOMES.indexOf(reference.outcome);
    if (solver.status !== 'sat' || solver.uniqueness !== 'unsat' || !solver.proof
      || solver.model.outcome_code !== expectedCode || solver.model.benefit !== reference.benefit
      || solver.model.net_income !== reference.netIncome || solver.model.household_share !== reference.householdShare) {
      throw Object.assign(new Error('The executable and independently calculated results disagree or lack proof evidence.'), { code: 'policy_engine_mismatch' });
    }
    return { ruleSetId: policy.id, policyHash: digest(policy), inputHash: digest(facts),
      reference, solver, summary: summarize({ reference }), baselineRuleSetId: baseline?.id ?? null };
  }

  async function test(id, actor) {
    requireHealthyAudit();
    const revision = db.prepare('SELECT * FROM policy_revisions WHERE agency_id = ? AND id = ?').get(agencyId, id);
    if (!revision) fail(404, 'policy_revision_not_found', 'That policy revision was not found.');
    if (!['staged', 'tested'].includes(revision.status)) fail(409, 'policy_revision_immutable', 'Only a staged revision can be tested.');
    const policy = JSON.parse(revision.policy_json);
    validate(policy);
    const supersedes = activePackageFor(policy).map((item) => item.id);
    if (canonicalJson(supersedes) !== canonicalJson(JSON.parse(revision.supersedes_json))) {
      fail(409, 'policy_baseline_changed', 'The active policy changed after this revision was staged. Stage the revision again.');
    }
    const baselineFor = (stateCode) => {
      const stateCandidates = ruleSets.filter((item) => sameCode(item.program, 'SNAP')
        && item.stateCodes.some((code) => sameCode(code, stateCode)));
      return stateCandidates.filter((item) => overlapping(item, policy)).sort((a, b) => b.effective.from.localeCompare(a.effective.from))[0]
        ?? stateCandidates.filter((item) => item.effective.to < policy.effective.from)
          .sort((a, b) => b.effective.to.localeCompare(a.effective.to))[0];
    };
    const baselineById = new Map(scope.stateCodes.map((state) => [state, baselineFor(state)]));
    if ([...baselineById.values()].some((base) => !base)
      || new Set([...baselineById.values()].map((base) => base.id)).size !== 1) {
      fail(409, 'policy_baseline_unavailable', 'No single prior rule package covers the complete configured jurisdiction. No impact comparison was run.');
    }
    const baseline = [...baselineById.values()][0];
    const scenarios = syntheticScenarioSet(policy);
    const runId = randomUUID();
    const at = now();
    const baselines = [{ id: baseline.id, hash: digest(baseline), effective: baseline.effective, package: baseline }];
    withTransaction(db, () => {
      db.prepare(`INSERT INTO policy_test_runs
        (id, agency_id, policy_revision_id, policy_hash, baseline_manifest_json, status, llm_status, actor, started_at)
        VALUES (?, ?, ?, ?, ?, 'started', 'pending', ?, ?)`)
        .run(runId, agencyId, id, revision.policy_hash, canonicalJson(baselines), actor, at);
      appendAudit(db, { actor, event: 'policy.impact_test_started', at, details: {
        agencyId, revisionId: id, runId, policyHash: revision.policy_hash, baselineRuleSetId: baseline.id,
        scenarioCount: scenarios.length, syntheticOnly: true,
      } });
    });
    try {
      const comparisons = [];
      for (const scenario of scenarios) {
        const [before, after] = await Promise.all([
          verifyRun(baseline, null, scenario.facts),
          verifyRun(policy, baseline, scenario.facts),
        ]);
        const changed = before.summary.outcome !== after.summary.outcome
          || before.summary.benefit !== after.summary.benefit
          || before.summary.netIncome !== after.summary.netIncome
          || before.summary.householdShare !== after.summary.householdShare;
        comparisons.push({ scenarioId: scenario.id, syntheticFacts: scenario.facts,
          baseline: before, candidate: after, changed });
      }
      const impactInput = comparisons.map((result) => ({
        scenarioId: result.scenarioId, changed: result.changed,
        baseline: result.baseline.summary, candidate: result.candidate.summary,
      }));
      const assistance = await explainPolicyImpact({ runId, actor, revisionId: id, policyHash: revision.policy_hash,
        baselineRuleSetId: baseline.id, comparisons: impactInput });
      const artifact = {
        assertion: 'Synthetic regression fixtures only; matching JS and Z3 outputs show implementation parity, not legal approval.',
        compilerVersion,
        agencyId, program: 'SNAP', candidate: { id: policy.id, hash: revision.policy_hash, effective: policy.effective },
        baseline: { id: baseline.id, hash: digest(baseline), effective: baseline.effective },
        scenarioCount: comparisons.length,
        changedScenarioIds: comparisons.filter((result) => result.changed).map((result) => result.scenarioId),
        comparisons, llmAssistance: assistance,
      };
      const artifactJson = canonicalJson(artifact);
      if (Buffer.byteLength(artifactJson) > IMPACT_SIZE_LIMIT) {
        throw Object.assign(new Error('The retained formal test evidence exceeds the size limit.'), { code: 'policy_evidence_too_large' });
      }
      const completedAt = now();
      withTransaction(db, () => {
        db.prepare(`UPDATE policy_test_runs SET status='completed', artifact_json=?, artifact_hash=?, completed_at=?
          WHERE id=? AND status='started'`).run(artifactJson, digest(artifactJson), completedAt, runId);
        db.prepare("UPDATE policy_revisions SET latest_test_id=?, status='tested' WHERE id=? AND policy_hash=?")
          .run(runId, id, revision.policy_hash);
        appendAudit(db, { actor, event: 'policy.impact_test_completed', at: completedAt, details: {
          agencyId, revisionId: id, runId, policyHash: revision.policy_hash, artifactHash: digest(artifactJson),
          scenarioCount: comparisons.length, changedScenarioCount: artifact.changedScenarioIds.length,
          llmStatus: assistance.status,
        } });
      });
      return getTest(runId);
    } catch (error) {
      const code = new Set(['solver_timeout', 'solver_busy', 'solver_unavailable', 'policy_engine_mismatch',
        'rules_assistance_unavailable', 'rules_assistance_timeout', 'invalid_policy_assistance',
        'rules_policy_changed', 'real_data_ai_not_authorized', 'policy_evidence_too_large']).has(error?.code)
        ? error.code : 'policy_impact_test_failed';
      const completedAt = now();
      withTransaction(db, () => {
        db.prepare("UPDATE policy_test_runs SET status='failed', llm_status=CASE WHEN llm_status='pending' THEN 'not_called' ELSE llm_status END, error_code=?, completed_at=? WHERE id=? AND status='started'")
          .run(code, completedAt, runId);
        db.prepare("UPDATE policy_revisions SET latest_test_id=?, status='staged' WHERE id=?").run(runId, id);
        appendAudit(db, { actor, event: 'policy.impact_test_failed', at: completedAt,
          details: { agencyId, revisionId: id, runId, errorCode: code } });
      });
      throw new AppError(503, code, 'The policy impact test did not complete. This revision cannot be activated.');
    }
  }

  function activate(id, input, actor) {
    requireHealthyAudit();
    if (!input || Object.keys(input).sort().join(',') !== 'reason,sourceReviewed'
      || input.sourceReviewed !== true || typeof input.reason !== 'string'
      || input.reason.trim().length < 20 || input.reason.length > 500) {
      fail(400, 'policy_review_required', 'Confirm that you reviewed the primary source materials and provide a 20–500 character activation reason.');
    }
    const revision = db.prepare('SELECT * FROM policy_revisions WHERE agency_id=? AND id=?').get(agencyId, id);
    if (!revision) fail(404, 'policy_revision_not_found', 'That policy revision was not found.');
    if (revision.status !== 'tested') fail(409, 'policy_test_required', 'Run a successful impact test before activation.');
    const testRun = db.prepare('SELECT * FROM policy_test_runs WHERE id=? AND policy_revision_id=?').get(revision.latest_test_id, id);
    if (!testRun || testRun.status !== 'completed' || testRun.policy_hash !== revision.policy_hash) {
      fail(409, 'policy_test_stale', 'Run a successful impact test against this exact policy version before activation.');
    }
    const policy = JSON.parse(revision.policy_json);
    validate(policy);
    const supersedes = activePackageFor(policy).map((item) => item.id);
    if (canonicalJson(supersedes) !== canonicalJson(JSON.parse(revision.supersedes_json))) {
      fail(409, 'policy_baseline_changed', 'The active rule package changed after the impact test. Test the policy again.');
    }
    const at = now();
    withTransaction(db, () => {
      db.prepare(`UPDATE policy_revisions SET status='superseded'
        WHERE agency_id=? AND rule_set_id IN (${supersedes.length ? supersedes.map(() => '?').join(',') : "''"})
          AND activated_at IS NOT NULL`).run(agencyId, ...supersedes);
      db.prepare(`UPDATE policy_revisions SET status='activated', activated_by=?, activated_at=?, source_review_note=?
        WHERE agency_id=? AND id=? AND status='tested'`)
        .run(actor, at, input.reason.trim(), agencyId, id);
      appendAudit(db, { actor, event: 'policy.revision_activated', at, details: {
        agencyId, revisionId: id, ruleSetId: policy.id, program: 'SNAP',
        policyHash: revision.policy_hash, impactTestId: testRun.id, impactArtifactHash: testRun.artifact_hash,
        supersedes, sourceReviewAttested: true, reasonHash: digest(input.reason.trim()),
        sourceCount: policy.sources.length,
      } });
    });
    rehydrate();
    return getRevision(id);
  }

  function revisionSummary(row) {
    return {
      id: row.id, agencyId: row.agency_id, program: row.program, ruleSetId: row.rule_set_id,
      policyHash: row.policy_hash, status: row.status, effective: JSON.parse(row.policy_json).effective,
      area: JSON.parse(row.policy_json).area, stateCodes: JSON.parse(row.policy_json).stateCodes,
      sources: JSON.parse(row.sources_json), supersedes: JSON.parse(row.supersedes_json),
      latestTestId: row.latest_test_id, createdBy: row.created_by, createdAt: row.created_at,
      activatedBy: row.activated_by, activatedAt: row.activated_at, sourceReviewNote: row.source_review_note,
    };
  }

  function list() {
    return {
      agencyId, scope: { ...scope, boundRuleSetId },
      activeRuleSets: ruleSets.map((item) => ({
        id: item.id, effective: item.effective, area: item.area, stateCodes: item.stateCodes,
        sources: item.sources, ruleSet: item,
      })),
      revisions: db.prepare('SELECT * FROM policy_revisions WHERE agency_id=? ORDER BY created_at DESC LIMIT 100')
        .all(agencyId).map(revisionSummary),
    };
  }

  function getRevision(id) {
    const row = db.prepare('SELECT * FROM policy_revisions WHERE agency_id=? AND id=?').get(agencyId, id);
    if (!row) fail(404, 'policy_revision_not_found', 'That policy revision was not found.');
    return { ...revisionSummary(row), ruleSet: JSON.parse(row.policy_json) };
  }

  function getTest(id) {
    const row = db.prepare('SELECT * FROM policy_test_runs WHERE agency_id=? AND id=?').get(agencyId, id);
    if (!row) fail(404, 'policy_test_not_found', 'That policy test was not found.');
    return {
      id: row.id, agencyId: row.agency_id, policyRevisionId: row.policy_revision_id,
      policyHash: row.policy_hash, status: row.status, llmStatus: row.llm_status,
      providerId: row.llm_provider_id, modelId: row.llm_model_id,
      promptVersion: row.prompt_version, promptHash: row.prompt_hash, instructions: row.instructions_text,
      inputHash: row.llm_input_json ? digest(row.llm_input_json) : null,
      outputHash: row.llm_output_hash, llmAuthority: row.llm_authority_json ? JSON.parse(row.llm_authority_json) : null,
      artifactHash: row.artifact_hash, errorCode: row.error_code, actor: row.actor,
      startedAt: row.started_at, completedAt: row.completed_at,
      baselineManifest: JSON.parse(row.baseline_manifest_json),
      artifact: row.artifact_json ? JSON.parse(row.artifact_json) : null,
      llmInput: row.llm_input_json ? JSON.parse(row.llm_input_json) : null,
      llmOutput: row.llm_output_json ? JSON.parse(row.llm_output_json) : null,
    };
  }

  function restore() {
    recoverInterruptedTests();
    rehydrate();
  }
  restore();
  return { list, stage, test, activate, getRevision, getTest };
}

