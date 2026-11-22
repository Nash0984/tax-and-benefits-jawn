import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startTestServer } from './helpers/startTestServer.js';
import { createQcCorrectionService } from '../src/eligibility/qcCorrectionService.js';
import { readQcPlatformRelease } from '../src/eligibility/qcPlatformReleaseAdapter.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';

const scope = { sourceAgency: 'demo-state', sourceCaseId: randomUUID(), releaseId: randomUUID(), sourceCaseNumber: 'FIX-9990' };
// The sidecar fixture's cents, round, sample month and review identity. This unit
// fixture does not claim to have run qc_platform; see the separate handoff check.
const frozenRow = {
  ...scope, reviewNo: '269990', sampleMonth: '2025-10', round: 1, item8: 3,
  authorizedCents: '19800', varianceCents: '10000', sendRecordedAt: '2025-12-01T00:00:00.000Z',
  inputHash: 'a'.repeat(64), ruleSetHash: 'b'.repeat(64), releaseHash: 'c'.repeat(64),
  trace: [{ id: 'qc.amount', value: 10000, citation: 'FNS-380-1 Item 10' }, { id: 'qc.chosen_allot', value: 29800 }],
};
const load = (rows) => readQcPlatformRelease({ ...scope, query: async (_sql, values) => {
  assert.deepEqual(values, [scope.sourceAgency, scope.sourceCaseId, scope.releaseId, scope.sourceCaseNumber]);
  return { rows };
} });

test('QC adapter refuses unavailable, cross-agency, ambiguous, and inconsistent released findings', async () => {
  for (const rows of [[], [frozenRow, frozenRow], [{ ...frozenRow, sourceAgency: 'other' }],
    [{ ...frozenRow, item8: 2 }], [{ ...frozenRow, varianceCents: '9999' }],
    [{ ...frozenRow, trace: [...frozenRow.trace, frozenRow.trace[0]] }]]) {
    await assert.rejects(load(rows), { code: 'qc_frozen_finding_unavailable' });
  }
  const finding = await load([frozenRow]);
  assert.deepEqual([finding.authorizedCents, finding.expectedCents, finding.varianceCents], [19800, 29800, 10000]);
  assert.equal(finding.source, 'qc_platform');
  await assert.rejects(load([{ ...frozenRow, regionalReturnAt: '2025-12-10T00:00:00.000Z' }]), { code: 'qc_review_returned' });
});

test('designated eligibility staff hand off, reconcile, and retain issuance evidence without changing the frozen SNAP finding', async (t) => {
  const app = await startTestServer({ multiAgency: true, signedIn: false,
    readQcRelease: async () => ({ regionalReturnAt: null }) });
  t.after(() => app.close());
  const supervisor = await app.signIn('tester');
  const worker = await app.signIn('worker');
  assert.equal(supervisor.status, 200);
  assert.equal(worker.status, 200);
  const member = (name) => app.db.prepare('SELECT id FROM staff_users WHERE username=?').get(name).id;
  const supervisorId = member('tester');
  const workerId = member('worker');
  const agencyId = app.tenants.find((tenant) => tenant.db === app.db).agencyId;
  const service = createQcCorrectionService({ db: app.db, agencyId, stateCode: 'MD', enabled: true });
  const importFinding = (data) => service.importFinding(data, workerId);
  const call = (path, actor = supervisor, options = {}) => app.call(path, { as: actor?.cookie ?? null, ...options });
  const ok = async (path, actor, options) => {
    const result = await call(path, actor, options);
    assert.ok(result.status === 200 || result.status === 201, result.text);
    return result.json;
  };
  const base = '/api/eligibility-qc-corrections';
  const program = '/api/program-cases';
  const catalog = (await ok(`${program}/catalog`)).packages;
  const open = (code) => ok(program, supervisor, {
    method: 'POST', body: { packageId: catalog.find((value) => value.programCode === code && value.jurisdictionCode === 'US').id,
      policyDate: '2025-10-01' },
  });
  const caseRecord = await open('SNAP');
  const unrelated = await open('WIC');
  const finding = await load([frozenRow]);
  const input = { finding, caseId: caseRecord.id, supervisorId };
  assert.throws(() => service.importFinding(input), { code: 'qc_release_operator_required' });
  assert.throws(() => importFinding(input), { code: 'qc_release_operator_required' });
  app.db.prepare('INSERT INTO qc_eligibility_release_operators VALUES (?)').run(workerId);
  assert.throws(() => importFinding(input), { code: 'qc_source_not_bound' });
  service.bindSource({ source: finding.source, sourceAgency: finding.sourceAgency, serviceAlias: 'qc-test-service' });
  assert.throws(() => importFinding({ ...input, finding: { ...finding, sourceAgency: 'different-agency' } }),
    { code: 'qc_source_not_bound' });
  assert.throws(() => service.bindSource({ source: finding.source, sourceAgency: 'different-agency', serviceAlias: 'qc-test-service' }),
    { code: 'qc_source_already_bound' });
  assert.throws(() => importFinding(input), { code: 'qc_supervisor_required' });
  assert.equal(service.changeSupervisorGrant(supervisorId, true), true);
  assert.throws(() => importFinding({ ...input, caseId: unrelated.id }), { code: 'qc_snap_case_required' });
  assert.equal((await ok('/api/session')).qcFollowUp, true);
  assert.equal((await ok('/api/session', worker)).qcFollowUp, false);
  const { id } = importFinding(input);
  assert.deepEqual(importFinding(input), { id, imported: false });
  assert.throws(() => importFinding({ ...input, finding: { ...finding, releaseHash: 'd'.repeat(64) } }),
    { code: 'qc_frozen_finding_conflict' });
  assert.throws(() => importFinding({ ...input, caseId: randomUUID() }), { code: 'qc_snap_case_required' });
  const frozen = () => app.db.prepare('SELECT * FROM qc_eligibility_findings WHERE id=?').get(id);
  const local = () => app.db.prepare('SELECT * FROM program_cases WHERE id=?').get(caseRecord.id);
  const before = frozen();
  const caseBefore = local();
  const item = `${base}/${id}`;
  const casePath = `${program}/${caseRecord.id}`;
  const move = (action, actor, body) => call(`${item}/${action}`, actor, { method: 'POST', body });
  assert.equal((await call(item, null)).status, 401);
  assert.deepEqual((await ok(base, worker)).corrections, []);
  assert.equal((await call(item, worker)).status, 404);
  assert.equal((await ok(casePath, worker)).qcCorrections, undefined);
  const otherHeaders = { host: app.tenants[1].hostnames[0] };
  const other = await app.signIn('tester', undefined, otherHeaders.host);
  assert.equal(other.status, 200);
  assert.equal((await call(item, other, { headers: otherHeaders })).status, 404);
  assert.equal((await call(item, supervisor, { method: 'PUT', body: { expectedCents: 100 } })).status, 404);
  assert.equal((await move('confirm', supervisor, { version: 1, reviewedIssuanceRecord: true })).json.error, 'qc_correction_state');
  const assignment = { version: 1, workerId, instructions: 'Verify original and supplemental issuance for October.' };
  assert.equal((await move('assign', supervisor, { ...assignment, expectedCents: 100 })).status, 400);
  assert.equal((await move('assign', supervisor, assignment)).json.status, 'assigned');
  assert.equal((await ok('/api/session', worker)).qcFollowUp, true);
  assert.equal((await move('accept', worker, { version: 1 })).json.error, 'qc_correction_changed');
  assert.equal((await move('accept', supervisor, { version: 2 })).status, 403);
  assert.equal((await move('accept', worker, { version: 2 })).json.status, 'accepted');
  const evidence = { version: 3, originalIssuedCents: 19800, supplementalIssuedCents: 10000, reference: 'FIX-ISSUANCE-9990',
    reviewedIssuanceRecord: true };
  assert.equal((await move('submit-evidence', worker, { version: 3 })).status, 400);
  assert.equal((await move('submit-evidence', worker, { ...evidence, reviewedIssuanceRecord: false })).status, 400);
  for (const invalid of [{ originalIssuedCents: 18800 }, { supplementalIssuedCents: 9999 }]) {
    assert.equal((await move('submit-evidence', worker, { ...evidence, ...invalid })).json.error, 'qc_issuance_amount_mismatch');
  }
  assert.equal((await move('submit-evidence', worker, evidence)).json.status, 'evidence_submitted');
  assert.equal((await ok(casePath, worker)).qcCorrections[0].evidence.confirmedAt, undefined);
  assert.equal((await move('confirm', worker, { version: 4, reviewedIssuanceRecord: true })).status, 403);
  assert.equal((await move('confirm', supervisor, { version: 4, reviewedIssuanceRecord: false })).status, 400);
  assert.equal((await move('return', supervisor, { version: 4, reason: 'Check the sampled month in the issuance ledger again.' })).json.status, 'returned');
  assert.equal((await ok(casePath, worker)).qcCorrections[0].evidence, null);
  assert.equal((await move('submit-evidence', worker, { ...evidence, version: 5 })).json.status, 'evidence_submitted');
  assert.equal((await move('confirm', supervisor, { version: 6, reviewedIssuanceRecord: true })).json.status, 'confirmed');
  const retained = (await ok(casePath, worker)).qcCorrections[0];
  assert.equal(retained.evidence.confirmedBy, supervisorId);
  assert.equal(retained.evidence.recordedBy, workerId);
  assert.equal(retained.evidence.reference, 'FIX-ISSUANCE-9990');
  assert.ok(retained.evidence.confirmedAt);
  assert.deepEqual((await ok(item, worker)).history.map((entry) => entry.action),
    ['finding_linked', 'assign', 'accept', 'submit-evidence', 'return', 'submit-evidence', 'confirm']);
  assert.ok((await ok(item, worker)).history[1].target, 'historical assignment names the assigned caseworker');
  assert.throws(() => app.db.prepare('UPDATE qc_eligibility_findings SET round=2 WHERE id=?').run(id), /Frozen QC finding/);
  assert.throws(() => app.db.prepare('DELETE FROM qc_eligibility_findings WHERE id=?').run(id), /Frozen QC finding/);
  assert.throws(() => app.db.prepare('INSERT OR REPLACE INTO qc_eligibility_findings SELECT * FROM qc_eligibility_findings WHERE id=?').run(id),
    /Frozen QC finding/);
  assert.deepEqual(frozen(), before);
  assert.deepEqual(local(), caseBefore);
  const code = await ok(`${casePath}/access-code`, supervisor, { method: 'POST', body: {} });
  const person = await app.personSignIn(code.personId, code.code);
  assert.equal((await ok(`/api/person/program-cases/${caseRecord.id}`, person)).qcCorrections, undefined);
  assert.equal((await call(item, person)).status, 401);
  assert.equal(service.changeSupervisorGrant(supervisorId, false), true);
  assert.equal((await call(item)).status, 404);
  const partnerFinding = { ...finding, source: 'agency_qc', sourceAgency: 'local-tenant', sourceCaseId: 'release-case-17',
    releaseId: 'release-100', reviewNo: 'review-17' };
  service.bindSource({ source: partnerFinding.source, sourceAgency: partnerFinding.sourceAgency, serviceAlias: 'agency-connector' });
  service.changeSupervisorGrant(supervisorId, true);
  assert.throws(() => importFinding({ finding: partnerFinding, caseId: caseRecord.id, supervisorId }),
    { code: 'qc_case_month_already_linked' });
  const secondCase = await open('SNAP');
  const partner = importFinding({ finding: partnerFinding, caseId: secondCase.id, supervisorId });
  assert.equal((await ok(`${base}/${partner.id}`)).finding.source, 'agency_qc');
  assert.throws(() => importFinding({ finding: { ...partnerFinding, expectedCents: 1 }, caseId: caseRecord.id, supervisorId }),
    { code: 'qc_frozen_finding_unavailable' });
  const thirdCase = await open('SNAP');
  const newLink = { ...input, caseId: thirdCase.id };
  const relink = { version: 7, reason: 'The agency reconciled a mistaken case match.', reviewedLedger: true };
  assert.throws(() => importFinding(newLink), { code: 'qc_case_link_conflict' });
  assert.throws(() => importFinding({ ...newLink, relink: { ...relink, version: 6 } }), { code: 'qc_correction_changed' });
  assert.throws(() => importFinding({ ...newLink, relink: { ...relink, reviewedLedger: false } }), { code: 'qc_issuance_review_required' });
  assert.throws(() => importFinding({ ...newLink, caseId: secondCase.id, relink }), { code: 'qc_case_month_already_linked' });
  assert.deepEqual(importFinding({ ...newLink, relink }), { id, imported: false, relinked: true });
  assert.deepEqual(frozen(), before);
  assert.equal((await call(item, worker)).status, 404);
  assert.equal((await ok(casePath)).qcCorrections, undefined);
  const corrected = await ok(item);
  assert.equal(corrected.caseId, thirdCase.id);
  assert.equal(corrected.status, 'ready');
  assert.equal(corrected.evidence, null);
  assert.deepEqual(corrected.history.map((entry) => entry.action), ['case_link_corrected']);
  const history = app.db.prepare('SELECT actor_id,action,detail_json FROM qc_eligibility_correction_events WHERE correction_id=? ORDER BY version').all(id);
  assert.equal(history.at(-2).action, 'confirm');
  assert.equal(history.at(-1).actor_id, workerId);
  assert.equal(JSON.parse(history.at(-1).detail_json).priorCaseId, caseRecord.id);
  assert.equal(verifyAuditLog(app.db).ok, true);
});
