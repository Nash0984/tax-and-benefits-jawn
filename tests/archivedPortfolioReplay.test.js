import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evidenceHash } from '../src/rules/partnerEvaluationSnapshot.js';
import { replayArchivedPortfolioResult, runZ3 } from '../src/rules/z3Engine.js';

// Frozen from the audited synthetic run in withdrawnProgramReferenceReplay.test.js.
// Do not regenerate it when the current compiler or Z3 changes.
const archived = JSON.parse(readFileSync(new URL('./fixtures/withdrawnProgramArchivedProof.json', import.meta.url), 'utf8'));
const replay = (result = archived.result) => replayArchivedPortfolioResult(result, archived.encodings.length);

test('the current solver verifies frozen historical outputs without the current compiler or native proof format', async () => {
  assert.equal(evidenceHash(archived.result), archived.resultHash);
  assert.equal(archived.result.compilerVersion, 'portfolio-smtlib-v1');
  assert.deepEqual(archived.result.solver.model, { portfolio_check_0: 1, outcome_code: 0 });

  // A compiler can emit different but equivalent SMT-LIB. This fresh run is only a
  // test comparator; historical verification never takes current encodings or facts.
  const encodings = archived.encodings.map((encoding) => ({
    ...encoding, z3Logic: '(assert (>= referenceIncomeLimitCents grossMonthlyIncomeCents))',
  }));
  const fresh = await runZ3({ kind: 'portfolio', facts: { values: archived.values }, rules: { encodings } });
  assert.equal(fresh.status, 'sat');
  assert.equal(fresh.uniqueness, 'unsat');
  assert.notEqual(fresh.smtlib, archived.result.solver.smtlib);
  assert.deepEqual(fresh.model, archived.result.solver.model);

  assert.deepEqual(await replay(), {
    compilerVersion: archived.result.compilerVersion,
    recordedSolverVersion: archived.result.solver.solver,
    replaySolverVersion: fresh.solver,
    proofStatus: 'proof_format_unavailable',
    satisfiability: 'sat',
    uniqueness: 'unsat',
    status: 'verified',
  });
  assert.equal(evidenceHash(archived.result), archived.resultHash);
});

test('a different recorded solver version does not change the verified result', async () => {
  const result = structuredClone(archived.result);
  result.solver.solver = 'synthetic archived solver version';
  const checked = await replay(result);
  assert.equal(checked.recordedSolverVersion, result.solver.solver);
  assert.notEqual(checked.replaySolverVersion, checked.recordedSolverVersion);
  assert.equal(checked.proofStatus, 'proof_format_unavailable');
  assert.equal(checked.status, 'verified');
});

test('an unreadable archive format is not reported as a changed result', async () => {
  const unsupportedCompiler = { ...archived.result, compilerVersion: 'synthetic-unsupported-compiler-format' };
  const unsupportedSmtlib = structuredClone(archived.result);
  unsupportedSmtlib.solver.smtlib += '(assert (unsupported_operator 0))';
  for (const result of [unsupportedCompiler, unsupportedSmtlib]) {
    const checked = await replay(result);
    assert.equal(checked.status, 'constraints_format_unavailable');
    assert.equal(checked.proofStatus, 'proof_format_unavailable');
    assert.equal(checked.compilerVersion, result.compilerVersion);
  }
});

test('a genuinely different output is detected even if the stored alternative omits it', async () => {
  const result = structuredClone(archived.result);
  result.solver.model.portfolio_check_0 = 0;
  result.solver.uniquenessAssertion = '(distinct outcome_code 0)';
  const checked = await replay(result);
  assert.equal(checked.status, 'result_mismatch');
  assert.equal(checked.proofStatus, 'proof_format_unavailable');
  assert.equal(checked.satisfiability, 'sat');
  assert.equal(checked.uniqueness, 'sat');
});

test('a contradiction in the archived constraints cannot verify the recorded result', async () => {
  const result = structuredClone(archived.result);
  result.solver.smtlib += '(assert false)';
  const checked = await replay(result);
  assert.equal(checked.status, 'result_mismatch');
  assert.equal(checked.satisfiability, 'unsat');
  assert.equal(checked.uniqueness, undefined);
});
