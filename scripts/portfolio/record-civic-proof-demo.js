import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { runZ3 } from '../../src/rules/z3Engine.js';
import { checkPortfolioCertificate, portfolioCertificateProblem, producePortfolioCertificate } from './cpcCertificate.js';

const [cvc5, ethos, signature, output, ...extra] = process.argv.slice(2);
if (!cvc5 || !ethos || !signature || !output || extra.length) {
  console.error('Usage: node scripts/portfolio/record-civic-proof-demo.js <cvc5> <ethos> <Cpc.eo> <output>');
  process.exit(1);
}

const encodings = [
  { z3Logic: '(assert (<= (* 100 grossMonthlyIncomeCents) (* 60 incomeLimitCents)))' },
  { z3Logic: '(assert isResident)' },
];
const ruleCount = encodings.length;
const facts = { grossMonthlyIncomeCents: 150000, incomeLimitCents: 250000, isResident: true };
const otherFacts = { ...facts, grossMonthlyIncomeCents: 149999 };

async function evidenceFor(values) {
  const { status, uniqueness, smtlib, model } = await runZ3({ kind: 'portfolio', facts: { values }, rules: { encodings } });
  assert.equal(status, 'sat');
  assert.equal(uniqueness, 'unsat');
  assert.deepEqual(model, { outcome_code: 0, portfolio_check_0: 1, portfolio_check_1: 1 });
  return { compilerVersion: 'portfolio-smtlib-v1', solver: { status, uniqueness, smtlib, model } };
}

const evidence = await evidenceFor(facts);
const otherEvidence = await evidenceFor(otherFacts);
const certificate = producePortfolioCertificate(evidence, ruleCount, cvc5);
const options = { ethos, signature };
const accepted = checkPortfolioCertificate(evidence, ruleCount, certificate, options);
assert.equal(accepted.status, 'certificate_verified');

const lastRule = certificate.proof.lastIndexOf(':rule ');
assert.ok(lastRule > 0);
const corruptProof = certificate.proof.slice(0, lastRule)
  + certificate.proof.slice(lastRule).replace(/^:rule [^\s)]+/, ':rule corrupted_rule');
assert.notEqual(corruptProof, certificate.proof);
const corrupted = { ...certificate, proof: corruptProof };
const otherHash = createHash('sha256').update(portfolioCertificateProblem(otherEvidence, ruleCount)).digest('hex');
const relabeled = { ...certificate, targetSha256: otherHash };

function rejection(target, candidate, reason) {
  assert.throws(() => checkPortfolioCertificate(target, ruleCount, candidate, options), reason);
  return { status: 'rejected', diagnostic: reason.source };
}

const trials = {
  authentic: accepted,
  corrupted: rejection(evidence, corrupted, /Ethos did not accept a complete refutation for this target/),
  wrongTarget: rejection(otherEvidence, certificate, /exact constraint target does not match/),
  wrongTargetRelabeled: rejection(otherEvidence, relabeled, /Ethos did not accept a complete refutation for this target/),
};
writeFileSync(output, `${JSON.stringify({
  example: 'fictional-threshold-and-residency',
  ruleCount, facts, otherFacts, evidence, otherEvidence, certificate, corrupted, relabeled, trials,
}, null, 2)}\n`, { flag: 'wx' });
