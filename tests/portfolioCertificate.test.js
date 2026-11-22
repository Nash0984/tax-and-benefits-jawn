import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { checkPortfolioCertificate, portfolioCertificateProblem } from '../scripts/portfolio/cpcCertificate.js';
import { smtCommands } from '../scripts/portfolio/smtCommands.js';

const evidence = {
  compilerVersion: 'portfolio-smtlib-v1',
  solver: {
    status: 'sat', uniqueness: 'unsat',
    smtlib: '(declare-fun phrase () String)\n(assert (= phrase "A ""; (reset)"""))',
    model: { portfolio_check_0: 1, portfolio_check_1: 0, outcome_code: 1 },
    uniquenessAssertion: '(distinct outcome_code 1)',
  },
};

test('the target preserves the exact constraints and challenges every retained portfolio output', () => {
  const target = portfolioCertificateProblem(evidence, 2);
  assert.equal(target, `(set-logic ALL)\n${evidence.solver.smtlib}\n`
    + '(assert (or (distinct outcome_code 1) (distinct portfolio_check_0 1) (distinct portfolio_check_1 0)))\n(check-sat)\n');
  assert.throws(() => portfolioCertificateProblem(evidence, 1), /every portfolio output/);
  assert.throws(() => portfolioCertificateProblem({ ...evidence, compilerVersion: 'other' }, 2), /portfolio-smtlib-v1/);
  assert.throws(() => portfolioCertificateProblem({
    ...evidence, solver: { ...evidence.solver, smtlib: `${evidence.solver.smtlib}\n(reset)` },
  }, 2), /outside the offline certificate profile/);
});

test('the command reader distinguishes comments and literals from executable commands', () => {
  assert.deepEqual(smtCommands(`; (exit)\n${evidence.solver.smtlib}`).map(({ name }) => name), ['declare-fun', 'assert']);
  for (const malformed of ['()', '(assert true', '(assert true))', 'true', '(assert "unclosed)', '|quoted|', '; \0\n(assert true)']) {
    assert.throws(() => smtCommands(malformed), /SMT command/);
  }
});

test('a transported proof cannot add its own calculus, assumptions file, output or competing declarations', () => {
  const targetSha256 = createHash('sha256').update(portfolioCertificateProblem(evidence, 2)).digest('hex');
  const certificate = { format: 'portfolio-cvc5-cpc-v1', targetSha256 };
  for (const command of [
    '(declare-rule invented () :conclusion false)',
    '(reference "different.smt2")',
    '(include "other.eo")',
    '(echo "correct")',
    '(reset)',
    '(exit)',
    '(set-option :normalize-num true)',
    '(declare-const phrase String)',
    '(define phrase () "replacement")',
    '(assume phrase false)',
  ]) {
    assert.throws(() => checkPortfolioCertificate(evidence, 2, { ...certificate, proof: `${command}\n(step @p1 false :rule invented)` }, {}),
      /Unexpected command/);
  }
  assert.throws(() => checkPortfolioCertificate(evidence, 2, { ...certificate, targetSha256: '0'.repeat(64) }, {}),
    /exact constraint target does not match/);
});
