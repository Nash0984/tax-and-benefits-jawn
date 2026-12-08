import { createHash, randomUUID } from 'node:crypto';
import { appendAudit, verifyAuditLog } from '../audit/auditLog.js';
import { DEFAULT_SNAP_INCOME_EVIDENCE_POLICY, evaluateIncomeEvidence } from '../income/incomeEvidence.js';
import { withTransaction } from '../database/openDatabase.js';
import { AppError } from '../errors.js';
import { canonicalJson } from '../partners/canonicalJson.js';
import { runZ3 } from './z3Engine.js';
import { validateEditableIncomePolicy } from './policyValidation.js';
import { installedSharedRules } from './shared/release.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const digest = (value) => createHash('sha256')
  .update(typeof value === 'string' ? value : canonicalJson(value)).digest('hex');
const outcomes = ['verified', 'conflict', 'unknown'];
const fail = (status, code, message) => { throw new AppError(status, code, message); };
const dateValid = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

function evidence(monthlyPay, changes = {}) {
  return {
    program: 'SNAP',
    sourceAdapterId: 'synthetic-policy-test',
    sourceRecordId: 'fixture-income-record',
    sourceEnvironment: 'synthetic',
    monthlyPay,
    sourceVerified: true,
    periodStart: '2026-10-01',
    periodEnd: '2026-10-31',
    ...changes,
  };
}

function syntheticScenarios(policy) {
  const maximum = policy.maximumMonthlyAmount;
  return [
    { id: 'missing-evidence', facts: { reportedMonthlyIncome: 0, evidence: null } },
    { id: 'zero-income-match', facts: { reportedMonthlyIncome: 0, evidence: evidence(0) } },
    { id: 'one-below-limit', facts: { reportedMonthlyIncome: maximum - 1, evidence: evidence(maximum - 1) } },
    { id: 'at-limit', facts: { reportedMonthlyIncome: maximum, evidence: evidence(maximum) } },
    { id: 'one-above-limit', facts: { reportedMonthlyIncome: maximum + 1, evidence: evidence(maximum + 1) } },
    { id: 'reported-amount-mismatch', facts: { reportedMonthlyIncome: Math.max(0, maximum - 1), evidence: evidence(maximum) } },
    { id: 'unverified-source', facts: { reportedMonthlyIncome: maximum, evidence: evidence(maximum, { sourceVerified: false }) } },
    { id: 'wrong-program', facts: { reportedMonthlyIncome: maximum, evidence: evidence(maximum, { program: 'OTHER' }) } },
    { id: 'missing-source-provenance', facts: { reportedMonthlyIncome: maximum, evidence: evidence(maximum, { sourceRecordId: null }) } },
    { id: 'invalid-period-date', facts: { reportedMonthlyIncome: maximum, evidence: evidence(maximum, { periodStart: '2026-02-30' }) } },
    { id: 'reversed-period', facts: { reportedMonthlyIncome: maximum, evidence: evidence(maximum, { periodStart: '2026-11-01' }) } },
    { id: 'invalid-reported-amount', facts: { reportedMonthlyIncome: -1, evidence: evidence(maximum) } },
  ];
}

function verifyResult(policy, facts) {
  return runZ3({ kind: 'income', facts, rules: policy }).then((solver) => {
    const reference = evaluateIncomeEvidence(facts, policy);
    if (solver.status !== 'sat' || solver.uniqueness !== 'unsat' || !solver.proof
      || solver.model.outcome_code !== outcomes.indexOf(reference.status)) {
      throw Object.assign(new Error('The reference calculation and Z3 solver disagree or lack proof evidence.'), {
        code: 'income_policy_engine_mismatch',
      });
    }
    return {
      policyVersion: policy.id,
      policyHash: digest(policy),
      inputHash: digest({ facts, policy }),
      reference,
      solver,
      solverHash: digest(solver),
    };
  });
}

export function createIncomePolicyControlService({ db, agencyId, jurisdictionCode = 'US', clock = () => new Date() }) {
  const sharedRules = installedSharedRules();
  const now = () => clock().toISOString();

  function requireHealthyAudit() {
    if (!verifyAuditLog(db).ok) fail(503, 'audit_unavailable', 'Income policy changes are disabled while the audit trail needs repair.');
  }

  function validate(policy, { requireScope = false } = {}) {
    const errors = validateEditableIncomePolicy(policy, {
      jurisdictionCode,
      isJurisdictionWithin: sharedRules.isJurisdictionWithin,
    });
    if (requireScope && (!Object.hasOwn(policy, 'jurisdictionCode') || !Object.hasOwn(policy, 'documentRetention'))) {
      errors.push('New income policies must explicitly declare jurisdictionCode and documentRetention (use null when no retention rule is approved).');
    }
    if (errors.length) throw new AppError(400, 'invalid_income_policy', errors.join(' '));
    if (Buffer.byteLength(canonicalJson(policy)) > 64 * 1024) {
      fail(413, 'income_policy_too_large', 'The income policy package exceeds the supported size.');
    }
  }

  function restoreInterruptedTests() {
    const interrupted = db.prepare(`SELECT id, policy_revision_id FROM income_policy_test_runs
      WHERE agency_id=? AND status='started'`).all(agencyId);
    if (!interrupted.length || !verifyAuditLog(db).ok) return;
    const at = now();
    withTransaction(db, () => {
      for (const run of interrupted) {
        db.prepare(`UPDATE income_policy_test_runs SET status='failed', error_code='income_policy_test_interrupted',
          completed_at=? WHERE id=?`).run(at, run.id);
        db.prepare(`UPDATE income_policy_revisions SET status='staged', latest_test_id=? WHERE id=?`)
          .run(run.id, run.policy_revision_id);
        appendAudit(db, { actor: 'system', event: 'income_policy.test_interrupted', at,
          details: { agencyId, runId: run.id, revisionId: run.policy_revision_id, errorCode: 'income_policy_test_interrupted' } });
      }
    });
  }

  function policyForDate(date, scopeJurisdiction = jurisdictionCode) {
    const asOf = date ?? now().slice(0, 10);
    if (!dateValid(asOf)) throw new AppError(400, 'invalid_policy_date', 'Income policy lookup needs a valid YYYY-MM-DD date.');
    let scopeLinks;
    try {
      if (!sharedRules.isJurisdictionWithin(scopeJurisdiction, jurisdictionCode)) return null;
      scopeLinks = new Set(sharedRules.jurisdictionChain(scopeJurisdiction).map(({ id }) => id.toLowerCase()));
    } catch {
      return null;
    }
    const rows = db.prepare(`SELECT policy_json, status, activated_at, id FROM income_policy_revisions
      WHERE agency_id=? AND program='SNAP' AND status IN ('activated','superseded')
        AND activated_at IS NOT NULL
        AND json_extract(policy_json, '$.effective.from') <= ?
        AND json_extract(policy_json, '$.effective.to') >= ?
      ORDER BY (status='activated') DESC, activated_at DESC, id DESC`)
      .all(agencyId, asOf, asOf);
    const selectedByJurisdiction = new Map();
    for (const row of rows) {
      const policy = JSON.parse(row.policy_json);
      const scope = policy.jurisdictionCode?.toLowerCase();
      if (scope && scopeLinks.has(scope) && !selectedByJurisdiction.has(scope)) {
        selectedByJurisdiction.set(scope, policy);
      }
    }
    if (selectedByJurisdiction.size > 1) {
      throw new AppError(409, 'income_policy_scope_ambiguous',
        'More than one active income policy applies across this jurisdiction hierarchy. Resolve the policy relationship before evaluation.');
    }
    return selectedByJurisdiction.values().next().value
      ?? { ...clone(DEFAULT_SNAP_INCOME_EVIDENCE_POLICY), jurisdictionCode: scopeJurisdiction };
  }

  function stage(input, actor) {
    requireHealthyAudit();
    if (!input || Object.keys(input).sort().join(',') !== 'policy') {
      fail(400, 'invalid_income_policy_request', 'Provide only the income policy package.');
    }
    const policy = clone(input.policy);
    validate(policy, { requireScope: true });
    if (policy.id === DEFAULT_SNAP_INCOME_EVIDENCE_POLICY.id
      || db.prepare('SELECT 1 FROM income_policy_revisions WHERE agency_id=? AND policy_id=?').get(agencyId, policy.id)) {
      fail(409, 'income_policy_id_exists', 'Use a new income-policy version ID. Existing policy records are immutable.');
    }
    const id = randomUUID();
    const at = now();
    const policyJson = canonicalJson(policy);
    const policyHash = digest(policyJson);
    withTransaction(db, () => {
      db.prepare(`INSERT INTO income_policy_revisions
        (id, agency_id, program, policy_id, policy_json, policy_hash, status, created_by, created_at)
        VALUES (?, ?, 'SNAP', ?, ?, ?, 'staged', ?, ?)`)
        .run(id, agencyId, policy.id, policyJson, policyHash, actor, at);
      appendAudit(db, { actor, event: 'income_policy.revision_staged', at,
        details: { agencyId, program: 'SNAP', jurisdictionCode: policy.jurisdictionCode,
          documentRetention: policy.documentRetention ? {
            retentionMonths: policy.documentRetention.retentionMonths,
            afterConsentWithdrawal: policy.documentRetention.afterConsentWithdrawal,
          } : null,
          revisionId: id, policyId: policy.id, policyHash,
          effective: policy.effective, sourceCount: policy.sources.length } });
    });
    return getRevision(id);
  }

  async function test(id, actor) {
    requireHealthyAudit();
    const revision = db.prepare('SELECT * FROM income_policy_revisions WHERE agency_id=? AND id=?').get(agencyId, id);
    if (!revision) fail(404, 'income_policy_revision_not_found', 'That income policy revision was not found.');
    if (!['staged', 'tested'].includes(revision.status)) fail(409, 'income_policy_revision_immutable', 'Only a staged income policy can be tested.');
    const policy = JSON.parse(revision.policy_json);
    validate(policy, { requireScope: true });
    const baseline = policyForDate(policy.effective.from);
    const scenarios = syntheticScenarios(policy);
    const runId = randomUUID();
    const at = now();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO income_policy_test_runs
        (id, agency_id, policy_revision_id, policy_hash, status, synthetic_only, actor, started_at)
        VALUES (?, ?, ?, ?, 'started', 1, ?, ?)`).run(runId, agencyId, id, revision.policy_hash, actor, at);
      appendAudit(db, { actor, event: 'income_policy.test_started', at,
        details: { agencyId, revisionId: id, runId, policyHash: revision.policy_hash,
          baselinePolicyId: baseline.id, scenarioCount: scenarios.length, syntheticOnly: true } });
    });
    try {
      const comparisons = [];
      for (const scenario of scenarios) {
        const [before, after] = await Promise.all([
          verifyResult(baseline, scenario.facts),
          verifyResult(policy, scenario.facts),
        ]);
        comparisons.push({
          scenarioId: scenario.id,
          syntheticFacts: scenario.facts,
          factsHash: digest(scenario.facts),
          baseline: before,
          candidate: after,
          changed: before.reference.status !== after.reference.status
            || before.reference.reasonCode !== after.reference.reasonCode,
        });
      }
      const artifact = {
        assertion: 'Synthetic evidence consistency tests only; matching reference and Z3 outputs show implementation parity, not legal approval.',
        program: 'SNAP',
        jurisdictionCode: policy.jurisdictionCode,
        documentRetention: policy.documentRetention,
        syntheticOnly: true,
        candidate: { id: policy.id, hash: revision.policy_hash, exactPolicy: policy },
        baseline: { id: baseline.id, hash: digest(baseline), exactPolicy: baseline },
        scenarioCount: comparisons.length,
        changedScenarioIds: comparisons.filter((item) => item.changed).map((item) => item.scenarioId),
        comparisons,
        llmAssistance: { status: 'not_used', authority: 'LLM assistance cannot establish verified income or make staff decisions.' },
      };
      const artifactJson = canonicalJson(artifact);
      if (Buffer.byteLength(artifactJson) > 16 * 1024 * 1024) {
        throw Object.assign(new Error('The retained income-policy evidence exceeds the size limit.'), { code: 'income_policy_evidence_too_large' });
      }
      const artifactHash = digest(artifactJson);
      const completedAt = now();
      withTransaction(db, () => {
        db.prepare(`UPDATE income_policy_test_runs SET status='completed', artifact_json=?, artifact_hash=?,
          completed_at=? WHERE id=? AND status='started'`).run(artifactJson, artifactHash, completedAt, runId);
        db.prepare(`UPDATE income_policy_revisions SET status='tested', latest_test_id=?
          WHERE id=? AND policy_hash=?`).run(runId, id, revision.policy_hash);
        appendAudit(db, { actor, event: 'income_policy.test_completed', at: completedAt,
          details: { agencyId, revisionId: id, runId, policyHash: revision.policy_hash, artifactHash,
            scenarioCount: comparisons.length, changedScenarioCount: artifact.changedScenarioIds.length } });
      });
      return getTest(runId);
    } catch (error) {
      const code = new Set(['solver_timeout', 'solver_busy', 'solver_unavailable', 'income_policy_engine_mismatch',
        'income_policy_evidence_too_large']).has(error?.code) ? error.code : 'income_policy_test_failed';
      const completedAt = now();
      withTransaction(db, () => {
        db.prepare(`UPDATE income_policy_test_runs SET status='failed', error_code=?, completed_at=?
          WHERE id=? AND status='started'`).run(code, completedAt, runId);
        db.prepare(`UPDATE income_policy_revisions SET status='staged', latest_test_id=? WHERE id=?`).run(runId, id);
        appendAudit(db, { actor, event: 'income_policy.test_failed', at: completedAt,
          details: { agencyId, revisionId: id, runId, errorCode: code } });
      });
      throw new AppError(503, code, 'The income policy test did not complete. This revision cannot be activated.');
    }
  }

  function activate(id, input, actor) {
    requireHealthyAudit();
    if (!input || Object.keys(input).sort().join(',') !== 'reason,sourceReviewed'
      || input.sourceReviewed !== true || typeof input.reason !== 'string'
      || input.reason.trim().length < 20 || input.reason.length > 500) {
      fail(400, 'income_policy_review_required', 'Review the cited source materials and provide a 20–500 character activation reason.');
    }
    const revision = db.prepare('SELECT * FROM income_policy_revisions WHERE agency_id=? AND id=?').get(agencyId, id);
    if (!revision) fail(404, 'income_policy_revision_not_found', 'That income policy revision was not found.');
    if (revision.status !== 'tested') fail(409, 'income_policy_test_required', 'Run a successful synthetic test before activation.');
    const testRun = db.prepare(`SELECT * FROM income_policy_test_runs
      WHERE id=? AND agency_id=? AND policy_revision_id=?`).get(revision.latest_test_id, agencyId, id);
    if (!testRun || testRun.status !== 'completed' || testRun.policy_hash !== revision.policy_hash) {
      fail(409, 'income_policy_test_stale', 'Run a successful test against this exact income-policy version before activation.');
    }
    const policy = JSON.parse(revision.policy_json);
    validate(policy, { requireScope: true });
    const at = now();
    withTransaction(db, () => {
      db.prepare(`UPDATE income_policy_revisions SET status='superseded'
        WHERE agency_id=? AND program='SNAP' AND status='activated'
          AND json_extract(policy_json, '$.jurisdictionCode')=?
          AND json_extract(policy_json, '$.effective.from')=?
          AND json_extract(policy_json, '$.effective.to')=?`)
        .run(agencyId, policy.jurisdictionCode, policy.effective.from, policy.effective.to);
      db.prepare(`UPDATE income_policy_revisions SET status='activated', activated_by=?, activated_at=?, source_review_note=?
        WHERE agency_id=? AND id=? AND status='tested'`)
        .run(actor, at, input.reason.trim(), agencyId, id);
      appendAudit(db, { actor, event: 'income_policy.revision_activated', at, details: {
        agencyId, program: policy.program, jurisdictionCode: policy.jurisdictionCode,
        documentRetention: policy.documentRetention ? {
          retentionMonths: policy.documentRetention.retentionMonths,
          afterConsentWithdrawal: policy.documentRetention.afterConsentWithdrawal,
        } : null,
        revisionId: id, policyId: policy.id, policyHash: revision.policy_hash,
        testRunId: testRun.id, testArtifactHash: testRun.artifact_hash,
        sourceReviewAttested: true, reasonHash: digest(input.reason.trim()), sourceCount: policy.sources.length,
      } });
    });
    return getRevision(id);
  }

  function revisionSummary(row) {
    const policy = JSON.parse(row.policy_json);
    return {
      id: row.id, agencyId: row.agency_id, program: row.program, policyId: row.policy_id,
      policyHash: row.policy_hash, status: row.status, effective: policy.effective,
      jurisdictionCode: policy.jurisdictionCode ?? jurisdictionCode,
      maximumMonthlyAmount: policy.maximumMonthlyAmount, documentRetention: policy.documentRetention ?? null,
      sources: policy.sources,
      latestTestId: row.latest_test_id, createdBy: row.created_by, createdAt: row.created_at,
      activatedBy: row.activated_by, activatedAt: row.activated_at, sourceReviewNote: row.source_review_note,
    };
  }

  function list() {
    return {
      agencyId,
      program: 'SNAP',
      jurisdictionCode,
      activePolicy: policyForDate(now().slice(0, 10), jurisdictionCode),
      revisions: db.prepare(`SELECT * FROM income_policy_revisions WHERE agency_id=?
        ORDER BY created_at DESC LIMIT 100`).all(agencyId).map(revisionSummary),
    };
  }

  function getRevision(id) {
    const row = db.prepare('SELECT * FROM income_policy_revisions WHERE agency_id=? AND id=?').get(agencyId, id);
    if (!row) fail(404, 'income_policy_revision_not_found', 'That income policy revision was not found.');
    return { ...revisionSummary(row), policy: JSON.parse(row.policy_json) };
  }

  function getTest(id) {
    const row = db.prepare('SELECT * FROM income_policy_test_runs WHERE agency_id=? AND id=?').get(agencyId, id);
    if (!row) fail(404, 'income_policy_test_not_found', 'That income policy test was not found.');
    return {
      id: row.id, agencyId: row.agency_id, policyRevisionId: row.policy_revision_id,
      policyHash: row.policy_hash, status: row.status, syntheticOnly: row.synthetic_only === 1,
      artifactHash: row.artifact_hash, errorCode: row.error_code, actor: row.actor,
      startedAt: row.started_at, completedAt: row.completed_at,
      artifact: row.artifact_json ? JSON.parse(row.artifact_json) : null,
    };
  }

  restoreInterruptedTests();
  return { list, stage, test, activate, getRevision, getTest, policyForDate };
}
