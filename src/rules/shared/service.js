import { randomUUID } from 'node:crypto';
import { AppError } from '../../errors.js';
import { appendAudit } from '../../audit/auditLog.js';
import { createRateLimiter } from '../../server/rateLimiter.js';
import { installedSharedRules, SharedRuleError, sharedRuleHash, validRuleDate } from './release.js';
import { evaluateSharedRules } from './evaluator.js';
import { requiredFacts } from './requiredFacts.js';
import { unsettledFields } from './unsettledFields.js';

export const SHARED_POLICY_TEST_SCHEMA = `
CREATE TABLE IF NOT EXISTS shared_policy_test_runs (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  program_code TEXT NOT NULL,
  actor TEXT NOT NULL,
  request_json TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  release_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('started','completed','needs_attention','failed')),
  result_json TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS shared_policy_test_history ON shared_policy_test_runs(agency_id,program_code,created_at);
`;

export function createSharedPolicyService({
  db, agencyId, clock, requireProgram, sharedRules = installedSharedRules(),
}) {
  const rate = createRateLimiter({ limit: 12, windowMs: 60000, clock });
  let active = 0;
  const release = () => sharedRules;
  const now = () => clock().toISOString();
  const exact = (input, keys) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some((key) => !keys.includes(key))) {
      throw new AppError(400, 'invalid_shared_rule_request', 'Use only the documented fields for this rule operation.');
    }
  };
  function scope(input, user) {
    exact(input, ['program', 'jurisdiction', 'on']);
    if (!validRuleDate(input.on) || [input.program, input.jurisdiction].some((value) =>
      typeof value !== 'string' || !/^[A-Za-z0-9_. -]{1,80}$/.test(value))) {
      throw new AppError(400, 'invalid_shared_rule_scope', 'Choose bounded program and jurisdiction codes and a valid date.');
    }
    requireProgram(input.program, user);
  }
  function list(body, user) {
    exact(body, ['program', 'jurisdiction', 'offset', 'limit']);
    if (typeof body.program !== 'string' || !/^[A-Za-z0-9_. -]{1,80}$/.test(body.program)
      || body.jurisdiction !== undefined && (typeof body.jurisdiction !== 'string' || body.jurisdiction.length > 80)
      || !Number.isSafeInteger(body.offset ?? 0) || (body.offset ?? 0) < 0
      || !Number.isSafeInteger(body.limit ?? 50) || (body.limit ?? 50) < 1 || (body.limit ?? 50) > 100) {
      throw new AppError(400, 'invalid_shared_rule_filter', 'Choose an assigned program and valid pagination.');
    }
    requireProgram(body.program, user);
    return { ...release().list(body), purpose: 'policy-authoring-and-testing', legalCoverageVerified: false };
  }
  function read(body, user) {
    exact(body, ['ruleId', 'scope']);
    scope(body.scope, user);
    if (typeof body.ruleId !== 'string' || body.ruleId.length > 200) throw new AppError(400, 'invalid_shared_rule_request', 'Choose a bounded rule identifier.');
    const installed = release();
    const inspection = installed.inspect(body.ruleId, body.scope);
    try {
      const selected = installed.resolve(body.ruleId, body.scope);
      const facts = requiredFacts(installed, body.ruleId, body.scope);
      const unsettled = unsettledFields(selected.record, selected.version);
      return { release: installed.identity, ...selected, legalCoverageVerified: false,
        ...(unsettled.length ? { unsettled: { staffReviewRequired: true, fields: unsettled,
          message: 'The sources leave these parts open. Treat them as unknown and ask the program. They do not mean none or no.' } } : {}),
        // A rule that depends on facts has no one figure to look up. Say what to collect, so nobody uses a guess.
        ...(facts.length ? { needsFacts: { code: 'facts_required', staffReviewRequired: true, facts,
          message: 'This rule has no single answer. It depends on the facts listed here. Run it with those facts, or send the case to staff.' } } : {}) };
    } catch (error) {
      if (!(error instanceof SharedRuleError)) throw error;
      return { status: 'needs_attention', code: error.code, message: error.message, details: error.details,
        sourceCandidates: inspection.candidates, legalCoverageVerified: false };
    }
  }
  function history(id, user) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw new AppError(400, 'invalid_shared_rule_run', 'Use a valid policy-test identifier.');
    const row = db.prepare('SELECT * FROM shared_policy_test_runs WHERE id=? AND agency_id=?').get(id, agencyId);
    if (!row) throw new AppError(404, 'shared_rule_run_not_found', 'That policy test is unavailable.');
    requireProgram(row.program_code, user);
    return { id, status: row.status, request: JSON.parse(row.request_json), inputHash: row.request_hash,
      release: JSON.parse(row.release_json), result: row.result_json ? JSON.parse(row.result_json) : null,
      errorCode: row.error_code, createdAt: row.created_at, completedAt: row.completed_at,
      purpose: 'policy-test', humanDecision: null };
  }
  async function evaluate(body, user) {
    exact(body, ['scope', 'targets', 'facts']);
    scope(body.scope, user);
    const actor = `staff:${user.id}`;
    if (active >= 2 || !rate.hit(actor).allowed) throw new AppError(429, 'shared_rule_test_busy', 'Wait before starting more policy tests.');
    const request = JSON.stringify(body);
    if (Buffer.byteLength(request) > 65536) throw new AppError(413, 'shared_rule_test_too_large', 'Use a smaller policy-test input.');
    const id = randomUUID();
    const hash = sharedRuleHash(request);
    db.prepare(`INSERT INTO shared_policy_test_runs
      (id,agency_id,program_code,actor,request_json,request_hash,release_json,status,created_at)
      VALUES(?,?,?,?,?,?,?,'started',?)`).run(id, agencyId, body.scope.program, actor, request, hash, JSON.stringify(release().identity), now());
    const audit = (status, code = null) => appendAudit(db, { actor, event: `policy.shared_rule_test_${status}`,
      at: now(), details: { runId: id, inputHash: hash, releaseRevision: release().identity.revision, code } });
    audit('started');
    active++;
    try {
      const result = await evaluateSharedRules(body, { release: release() });
      // Authorization is rechecked after asynchronous work, before returning evidence.
      requireProgram(body.scope.program, user);
      const output = JSON.stringify(result);
      if (Buffer.byteLength(output) > 8 * 1024 * 1024) throw new AppError(413, 'shared_rule_evidence_too_large', 'Split this policy test into fewer targets.');
      db.prepare(`UPDATE shared_policy_test_runs SET status=?,result_json=?,error_code=?,completed_at=?
        WHERE id=? AND agency_id=?`).run(result.status, output, result.code ?? null, now(), id, agencyId);
      audit(result.status, result.code);
      return history(id, user);
    } catch (error) {
      db.prepare("UPDATE shared_policy_test_runs SET status='failed',error_code=?,completed_at=? WHERE id=? AND agency_id=?")
        .run(error instanceof AppError ? error.code : 'shared_rule_test_failed', now(), id, agencyId);
      audit('failed', error instanceof AppError ? error.code : 'shared_rule_test_failed');
      if (error instanceof AppError) throw error;
      throw new AppError(503, 'shared_rule_test_failed', 'The policy test could not finish. Its input and release were retained; no decision was made.');
    } finally { active--; }
  }
  return { list, read, evaluate, history };
}
