import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runZ3 } from '../../src/rules/z3Engine.js';
import { checkPortfolioCertificate, portfolioCertificateProblem, producePortfolioCertificate } from './cpcCertificate.js';

const [cvc5, ethos, signature, ...extra] = process.argv.slice(2);
if (!cvc5 || !ethos || !signature || extra.length) {
  console.error('Usage: node scripts/portfolio/check-portfolio-certificates.js <cvc5> <ethos> <Cpc.eo>');
  process.exit(1);
}
const tools = { ethos, signature };

async function freshResult(encodings, values) {
  const solver = await runZ3({ kind: 'portfolio', facts: { values }, rules: { encodings } });
  assert.equal(solver.status, 'sat');
  assert.equal(solver.uniqueness, 'unsat');
  assert.ok(solver.proof, 'The native Z3 proof is still produced.');
  return { compilerVersion: 'portfolio-smtlib-v1', solver };
}

test('the offline commands accept a fresh CPC refutation and reject corruption and a different system', async () => {
  const encodings = [
    { z3Logic: '(assert (<= (* 100 grossMonthlyIncomeCents) (* 60 incomeLimitCents)))' },
    { z3Logic: '(assert isResident)' },
  ];
  const facts = { grossMonthlyIncomeCents: 150000, incomeLimitCents: 250000, isResident: true };
  const evidence = await freshResult(encodings, facts);
  const other = await freshResult(encodings, { ...facts, grossMonthlyIncomeCents: 149999 });
  assert.deepEqual(evidence.solver.model, { outcome_code: 0, portfolio_check_0: 1, portfolio_check_1: 1 });
  assert.deepEqual(other.solver.model, evidence.solver.model);
  assert.notEqual(other.solver.smtlib, evidence.solver.smtlib);

  const dir = mkdtempSync(join(tmpdir(), 'portfolio-cpc-test-'));
  try {
    const input = join(dir, 'evidence.json');
    const output = join(dir, 'certificate.json');
    const cli = fileURLToPath(new URL('./portfolio-certificate.js', import.meta.url));
    const run = (action, ...args) => spawnSync(process.execPath, [cli, action, input, '2', output, ...args], {
      encoding: 'utf8', timeout: 20000,
    });
    writeFileSync(input, JSON.stringify(evidence));
    const produced = run('produce', cvc5);
    assert.equal(produced.status, 0, produced.stderr);
    assert.equal(JSON.parse(produced.stdout).status, 'certificate_produced_unchecked');
    const certificate = JSON.parse(readFileSync(output, 'utf8'));
    const checked = run('check', ethos, signature);
    assert.equal(checked.status, 0, checked.stderr);
    assert.deepEqual(JSON.parse(checked.stdout), { status: 'certificate_verified', targetSha256: certificate.targetSha256 });

    // Change an inference, not its wrapper, so Ethos must reject the proof.
    const rule = certificate.proof.lastIndexOf(':rule ');
    assert.ok(rule > 0);
    const corrupt = certificate.proof.slice(0, rule)
      + certificate.proof.slice(rule).replace(/^:rule [^\s)]+/, ':rule corrupted_rule');
    assert.notEqual(corrupt, certificate.proof);
    assert.throws(() => checkPortfolioCertificate(evidence, 2, { ...certificate, proof: corrupt }, tools),
      /Ethos did not accept/);
    assert.throws(() => checkPortfolioCertificate(evidence, 2, {
      ...certificate, proof: '(step @p1 false :rule trust :args (false))',
    }, tools), /Ethos did not accept/);
    assert.throws(() => checkPortfolioCertificate(evidence, 2, {
      ...certificate, proof: '(step @p1 :rule refl :args (0))',
    }, tools), /Ethos did not accept/);
    assert.throws(() => checkPortfolioCertificate(other, 2, certificate, tools), /exact constraint target does not match/);

    // An unkeyed digest alone is not proof: even re-labeling the certificate
    // with the other target's hash fails Ethos's original-assumption check.
    const otherHash = createHash('sha256').update(portfolioCertificateProblem(other, 2)).digest('hex');
    assert.throws(() => checkPortfolioCertificate(other, 2, { ...certificate, targetSha256: otherHash }, tools),
      /Ethos did not accept/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the independent checker accepts a fresh result with strings and integer division', async () => {
  const evidence = await freshResult([{ z3Logic: '(assert (and (= filingStatus "single") (> (div income 2) 0)))' }],
    { filingStatus: 'single', income: 501 });
  const certificate = producePortfolioCertificate(evidence, 1, cvc5);
  assert.equal(checkPortfolioCertificate(evidence, 1, certificate, tools).status, 'certificate_verified');
});
