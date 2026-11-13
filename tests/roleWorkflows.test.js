import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateKeyPairSync } from 'node:crypto';
import { startTestServer } from './helpers/startTestServer.js';
import { ROLE_WORKFLOW_MATRIX } from './helpers/roleWorkflowMatrix.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';

test('each supported business role has executable allowed and denied agency actions', async (t) => {
  const app = await startTestServer({ signedIn: false });
  t.after(() => app.close());
  app.staff.assignOwner('tester', 'synthetic fixture');
  const admin = (await app.signIn('tester')).cookie;
  const worker = (await app.signIn('worker')).cookie;
  const applicant = (await app.applicantSession('4826')).cookie;
  const person = (await app.personSession('person-matrix')).cookie;
  const cookies = { applicant, 'consenting person': person, 'community partner': null,
    caseworker: worker, reviewer: worker, 'agency administrator': admin, 'agency owner': admin };
  for (const row of ROLE_WORKFLOW_MATRIX) {
    for (const path of row.allowed) {
      const response = await app.call(path, { as: cookies[row.role] });
      assert.equal(response.status, 200, `${row.role}: ${path}: ${response.text}`);
    }
    for (const path of row.denied) {
      const response = await app.call(path, { as: cookies[row.role] });
      assert.ok([401, 403, 503].includes(response.status), `${row.role} must not access ${path}`);
    }
  }
});

test('partner onboarding, person consent, signed evidence and staff decisions persist in sequence', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const worker = (await app.signIn('worker')).cookie;
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const registration = { id: 'synthetic-partner', name: 'Synthetic Volunteer Center', partnerType: 'volunteer_site',
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }) };
  assert.equal((await app.call('/api/admin/partners', { method: 'POST', body: registration, as: worker })).status, 403);
  assert.equal((await app.call('/api/admin/partners', { method: 'POST', body: { ...registration,
    publicKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }) } })).status, 400);
  assert.equal((await app.call('/api/admin/partners', { method: 'POST', body: registration })).status, 201);
  const list = await app.call('/api/admin/partners');
  assert.equal(list.json.partners[0].status, 'approved');
  assert.equal(JSON.stringify(list.json).includes('KEY'), false);
  const person = await app.personSession('person-handoff');
  assert.equal((await app.call('/api/person/consents', { method: 'POST', as: person.cookie, body: { partnerId: registration.id } })).status, 201);
  const { buildRecord, signRecord } = await import('../public/partnerImport.js');
  const record = buildRecord({ partnerId: registration.id, recordId: 'synthetic-row-1', issuedAt: '2026-11-06T15:00:00Z',
    row: { kind: 'hours', personId: 'person-handoff', month: '2026-10', activity: 'volunteer', hours: 82 } });
  const webKey = await crypto.subtle.importKey('pkcs8', privateKey.export({ type: 'pkcs8', format: 'der' }), { name: 'Ed25519' }, false, ['sign']);
  const signed = await signRecord(webKey, record);
  assert.equal((await app.call('/api/partner/records', { method: 'POST', body: signed, anonymous: true })).status, 201);
  const path = '/api/admin/partner-records/synthetic-partner/synthetic-row-1/review';
  assert.equal((await app.call(path, { method: 'POST', body: { decision: 'approve' }, as: person.cookie })).status, 401);
  assert.equal((await app.call(path, { method: 'POST', body: { decision: 'approve' }, as: worker })).status, 200);
  const ledger = await app.call('/api/admin/people/person-handoff/ledger', { as: worker });
  assert.equal(ledger.json.entries[0].reviewStatus, 'approved');
  assert.equal((await app.call('/api/admin/partners/synthetic-partner/status', { method: 'POST', body: { status: 'suspended' } })).status, 200);
  assert.equal((await app.call('/api/admin/partners')).json.partners[0].status, 'suspended');
  assert.equal(verifyAuditLog(app.db).ok, true);
});
