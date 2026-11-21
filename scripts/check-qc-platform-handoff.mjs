// Optional two-repository acceptance check. Run with qc_platform's pinned
// Node and tsx; the original fixture boots a separate, isolated qc_platform.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { readQcPlatformRelease } from '../src/eligibility/qcPlatformReleaseAdapter.js';
import { createQcCorrectionService } from '../src/eligibility/qcCorrectionService.js';
import { startTestServer } from '../tests/helpers/startTestServer.js';

const checkout = process.env.QC_PLATFORM_CHECKOUT;
if (!checkout) throw new Error('Set QC_PLATFORM_CHECKOUT to a separate qc_platform checkout.');
process.chdir(resolve(checkout));
const at = (file) => pathToFileURL(resolve(file)).href;
const { apiEnv } = await import(at('test/support.ts'));
const { clearedSnapPaymentCase, authorizedCents, expectedCents, reviewNo, sampleMonth } =
  await import(at('test/snap_payment_case_fixture.ts'));

test('qc_platform sends a frozen finding through the adapter to an existing eligibility case', async (t) => {
  const qc = await apiEnv();
  t.after(() => qc.app.close());
  const fixture = await clearedSnapPaymentCase(qc);
  const snapshot = async () => (await qc.db.query('SELECT * FROM case_results WHERE case_id=$1', [fixture.caseId])).rows;
  const before = await snapshot();
  const released = await fixture.release();
  const scope = { sourceAgency: qc.cfg.agencyId, sourceCaseId: fixture.caseId, releaseId: released.id, sourceCaseNumber: 'FIX-9990' };
  const source = (options) => readQcPlatformRelease({ ...scope, ...options, query: (sql, params) => qc.db.query(sql, params) });
  for (const refused of [{ sourceAgency: 'wrong-agency' }, { sourceCaseNumber: 'WRONG' }, { releaseId: fixture.caseId }]) {
    await assert.rejects(source(refused), { code: 'qc_frozen_finding_unavailable' });
  }
  const finding = await source();
  assert.deepEqual([finding.round, finding.reviewNo, finding.sampleMonth, finding.authorizedCents, finding.expectedCents],
    [1, reviewNo, sampleMonth, authorizedCents, expectedCents]);
  assert.equal(finding.inputHash, before[0].input_hash);
  assert.equal(finding.ruleSetHash, before[0].rule_set_hash);
  assert.equal(finding.releaseHash, released.hash);
  const app = await startTestServer({ multiAgency: true });
  t.after(() => app.close());
  const member = (name) => app.db.prepare('SELECT id FROM staff_users WHERE username=?').get(name).id;
  const call = async (path, options = {}) => {
    const result = await app.call(path, options);
    assert.ok(result.status === 200 || result.status === 201, result.text);
    return result.json;
  };
  const snap = (await call('/api/program-cases/catalog')).packages.find((pkg) => pkg.programCode === 'SNAP' && pkg.jurisdictionCode === 'US');
  const existing = await call('/api/program-cases', { method: 'POST', body: { packageId: snap.id, policyDate: `${sampleMonth}-01` } });
  const corrections = createQcCorrectionService({ db: app.db, agencyId: 'synthetic-demo', stateCode: 'MD', enabled: true });
  const supervisor = member('tester');
  const workerId = member('worker');
  const worker = (await app.signIn('worker')).cookie;
  corrections.bindSource({ source: finding.source, sourceAgency: finding.sourceAgency, serviceAlias: 'qc-handoff-check' });
  corrections.changeSupervisorGrant(supervisor, true);
  const { id } = corrections.importFinding({ finding, caseId: existing.id, supervisorId: supervisor });
  const base = `/api/eligibility-qc-corrections/${id}`;
  const move = (action, body, as) => call(`${base}/${action}`, { method: 'POST', body, as });
  await move('assign', { version: 1, workerId, instructions: 'Check the issued benefits in the October ledger.' });
  await move('accept', { version: 2 }, worker);
  await move('submit-evidence', { version: 3, reference: 'FIX-ISSUANCE-9990', originalIssuedCents: authorizedCents,
    supplementalIssuedCents: expectedCents - authorizedCents, reviewedIssuanceRecord: true }, worker);
  await move('confirm', { version: 4, reviewedIssuanceRecord: true });
  const retained = (await call(`/api/program-cases/${existing.id}`, { as: worker })).qcCorrections[0];
  assert.equal(retained.status, 'confirmed');
  assert.equal(retained.evidence.reference, 'FIX-ISSUANCE-9990');
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await fixture.okay(fixture.dir, 'GET', `/api/transmittals/${released.id}`), released);
});
