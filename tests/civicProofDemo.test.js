import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { portfolioCertificateProblem } from '../scripts/portfolio/cpcCertificate.js';

const bundle = JSON.parse(readFileSync(new URL('../public/rule-evidence-demo.json', import.meta.url), 'utf8'));
const fingerprint = (evidence) => createHash('sha256')
  .update(portfolioCertificateProblem(evidence, bundle.ruleCount), 'utf8').digest('hex');

test('the fictional example binds the certificate to its exact target, not merely to the result', () => {
  assert.deepEqual(bundle.evidence.solver.model, bundle.otherEvidence.solver.model);
  assert.equal(bundle.facts.grossMonthlyIncomeCents - bundle.otherFacts.grossMonthlyIncomeCents, 1);
  assert.equal(bundle.certificate.targetSha256, fingerprint(bundle.evidence));
  assert.equal(bundle.corrupted.targetSha256, bundle.certificate.targetSha256);
  assert.notEqual(bundle.corrupted.proof, bundle.certificate.proof);
  assert.equal(bundle.relabeled.targetSha256, fingerprint(bundle.otherEvidence));
  assert.notEqual(bundle.relabeled.targetSha256, bundle.certificate.targetSha256);
  assert.equal(bundle.relabeled.proof, bundle.certificate.proof);
  assert.equal(bundle.trials.authentic.status, 'certificate_verified');
  assert.equal(bundle.trials.authentic.targetSha256, bundle.certificate.targetSha256);
  for (const trial of ['corrupted', 'wrongTarget', 'wrongTargetRelabeled']) {
    assert.equal(bundle.trials[trial].status, 'rejected');
  }
});
