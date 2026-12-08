import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDocumentRetentionPolicyService } from '../src/rules/documentRetentionPolicyService.js';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';

const federalTaxPolicy = (changes = {}) => ({
  id: 'tax-preparer-return-record-v1',
  program: 'TAX',
  jurisdictionCode: 'US',
  recordCategory: 'signing_preparer_return_record',
  effective: { from: '2026-01-01', to: '2027-12-31' },
  documentRetention: {
    retentionMonths: 36,
    retentionStart: 'return_period_closed',
    afterConsentWithdrawal: 'restrict_staff_access_until_expiry',
    sources: [{
      title: '26 CFR 1.6107-1(b) — signing preparer records',
      url: 'https://www.ecfr.gov/current/title-26/section-1.6107-1',
      level: 'federal',
      scopeNote: 'Applies to signing preparer records, not every uploaded taxpayer source document.',
    }],
  },
  sources: [{
    title: '26 CFR 1.6107-1 — preparer copy or record',
    url: 'https://www.ecfr.gov/current/title-26/section-1.6107-1',
  }],
  ...changes,
});

const federalMedicaidPolicy = (changes = {}) => ({
  id: 'medicaid-agency-case-records-v1',
  program: 'MEDICAID',
  jurisdictionCode: 'US',
  recordCategory: 'state_agency_case_record',
  effective: { from: '2026-01-01', to: '2027-12-31' },
  documentRetention: {
    retentionMonths: 36,
    retentionStart: 'case_closed',
    afterConsentWithdrawal: 'restrict_staff_access_until_expiry',
    sources: [{
      title: '42 CFR 431.17(b)-(c) — state agency records',
      url: 'https://www.ecfr.gov/current/title-42/section-431.17',
      level: 'federal',
      scopeNote: 'Applies to state-agency case records; includes an estate-recovery exception.',
    }],
  },
  sources: [{
    title: '42 CFR 431.17 — maintenance of records',
    url: 'https://www.ecfr.gov/current/title-42/section-431.17',
  }],
  ...changes,
});

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

test('retention policies have no cross-program or default fallback', async (t) => {
  const app = await startTestServer({ seedDocumentRetentionPolicy: true });
  t.after(() => app.close());
  const initial = await app.call('/api/admin/document-retention-policies');
  assert.equal(initial.status, 200, initial.text);
  assert.equal(initial.json.activePolicies.SNAP.id, 'snap-income-evidence-v1');
  assert.deepEqual(initial.json.activePolicies.MEDICAID, null);
  assert.deepEqual(initial.json.activePolicies.TAX, null);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM document_retention_policy_revisions').get().n, 0);
});

test('tax and Medicaid policies stage, activate, and resolve only within their program and dates', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const worker = await app.signIn('worker', TEST_PASSWORD);
  assert.equal((await app.call('/api/admin/document-retention-policies', { as: worker.cookie })).status, 403);

  const tax = await app.call('/api/admin/document-retention-policies', {
    method: 'POST', body: { policy: federalTaxPolicy() },
  });
  assert.equal(tax.status, 201, tax.text);
  const medicaid = await app.call('/api/admin/document-retention-policies', {
    method: 'POST', body: { policy: federalMedicaidPolicy() },
  });
  assert.equal(medicaid.status, 201, medicaid.text);

  const noReview = await app.call(`/api/admin/document-retention-policies/${tax.json.id}/activate`, {
    method: 'POST', body: { sourceReviewed: false, reason: 'Not yet reviewed.' },
  });
  assert.equal(noReview.status, 400);
  const activated = await app.call(`/api/admin/document-retention-policies/${tax.json.id}/activate`, {
    method: 'POST',
    body: {
      sourceReviewed: true,
      reason: 'Reviewed the authority and limited this policy to signing preparer return records.',
    },
  });
  assert.equal(activated.status, 200, activated.text);
  assert.equal(activated.json.status, 'activated');

  const active = (await app.call('/api/admin/document-retention-policies')).json.activePolicies;
  assert.equal(active.TAX.id, federalTaxPolicy().id);
  assert.equal(active.MEDICAID, null);
  assert.equal(active.SNAP.id, 'snap-income-evidence-v1');
  assert.equal((await app.call('/api/admin/document-retention-policies')).json.revisions.length, 2);

  const medicaidActivated = await app.call(`/api/admin/document-retention-policies/${medicaid.json.id}/activate`, {
    method: 'POST',
    body: {
      sourceReviewed: true,
      reason: 'Reviewed the federal state-agency record rule and its effective period.',
    },
  });
  assert.equal(medicaidActivated.status, 200, medicaidActivated.text);

  const outsideEffectiveDates = await app.call('/api/admin/document-retention-policies');
  assert.equal(outsideEffectiveDates.json.activePolicies.TAX.id, 'tax-preparer-return-record-v1');
  const policyService = createDocumentRetentionPolicyService({
    db: app.db, agencyId: 'synthetic-demo', jurisdictionCode: 'MD',
  });
  assert.equal(policyService.policyForDate('TAX', '2025-12-31'), null);
  assert.equal(policyService.policyForDate('TAX', '2028-01-01'), null);
  assert.equal(policyService.policyForDate('MEDICAID', '2026-11-06').jurisdictionCode, 'US');
  assert.equal(policyService.policyForDate('MEDICAID', '2026-11-06', 'NY'), null);
  assert.equal(policyService.policyForDate('SNAP', '2026-11-06'), null);
  const cannotReplaceSnapLifecycle = await app.call('/api/admin/document-retention-policies', {
    method: 'POST',
    body: { policy: federalTaxPolicy({ id: 'snap-bypass-v1', program: 'SNAP' }) },
  });
  assert.equal(cannotReplaceSnapLifecycle.status, 400);
});

test('retention lookup reports missing jurisdiction relationships instead of calling layers a conflict', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const policyService = createDocumentRetentionPolicyService({
    db: app.db, agencyId: 'synthetic-demo', jurisdictionCode: 'MD',
  });
  const federal = policyService.stage({ policy: federalMedicaidPolicy() }, 'test-operator');
  const statePolicy = federalMedicaidPolicy({
    id: 'medicaid-md-case-records-v1',
    jurisdictionCode: 'MD',
  });
  statePolicy.documentRetention.sources.push({
    title: 'Maryland state records authority',
    url: 'https://www.maryland.gov/',
    level: 'state',
    scopeNote: 'State authority included for the Maryland jurisdiction test.',
  });
  statePolicy.sources.push({
    title: 'Maryland state records authority',
    url: 'https://www.maryland.gov/',
  });
  const state = policyService.stage({ policy: statePolicy }, 'test-operator');
  const activate = (id) => policyService.activate(id, {
    sourceReviewed: true,
    reason: 'Reviewed this test authority and its jurisdictional scope.',
  }, 'test-operator');
  activate(federal.id);
  activate(state.id);
  assert.throws(() => policyService.policyForDate('MEDICAID', '2026-11-06', 'MD'), {
    code: 'document_retention_authority_required',
  });
});

test('state-scoped policies need a state/local source and official host citations', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const admin = await app.signIn('tester', TEST_PASSWORD);
  const statePolicy = federalMedicaidPolicy({
    id: 'medicaid-pa-case-records-v1',
    jurisdictionCode: 'PA',
  });
  const statePolicyService = createDocumentRetentionPolicyService({
    db: app.db, agencyId: 'synthetic-demo', jurisdictionCode: 'PA',
  });
  assert.throws(() => statePolicyService.stage({ policy: statePolicy }, 'Test Caseworker'), {
    code: 'invalid_document_retention_policy',
  });

  statePolicy.documentRetention.sources.push({
    title: 'Pennsylvania state records schedule',
    url: 'https://www.pa.gov/content/dam/copapwp-pagov/en/oa/documents/policies/ml/m210_9.pdf',
    level: 'state',
    scopeNote: 'Commonwealth agency schedule only; applicability to this platform is unconfirmed.',
  });
  statePolicy.sources.push({
    title: 'Pennsylvania records schedule',
    url: 'https://www.pa.gov/content/dam/copapwp-pagov/en/oa/documents/policies/ml/m210_9.pdf',
  });
  const documentedButNotActivated = statePolicyService.stage({ policy: statePolicy }, 'Test Caseworker');
  assert.equal(documentedButNotActivated.status, 'staged');
  assert.equal(documentedButNotActivated.jurisdictionCode, 'PA');
  const missingState = federalMedicaidPolicy({
    id: 'medicaid-pa-no-state-source-v1', jurisdictionCode: 'PA',
  });
  assert.throws(() => statePolicyService.stage({ policy: missingState }, 'Test Caseworker'), {
    code: 'invalid_document_retention_policy',
  });

  const unsafe = await app.call('/api/admin/document-retention-policies', {
    method: 'POST',
    as: admin.cookie,
    body: { policy: federalTaxPolicy({
      id: 'tax-unofficial-source-v1',
      sources: [{ title: 'Unofficial source', url: 'https://example.com/tax' }],
    }) },
  });
  assert.equal(unsafe.status, 400);
});

test('SNAP applicant screens do not expose a document tagged for another program', async (t) => {
  const app = await startTestServer({ signedIn: false });
  t.after(() => app.close());
  const applicant = await app.applicantSession('4826');
  const consent = await app.incomeConsent('4826', 'uploaded_document', applicant.cookie);
  const upload = await app.call('/api/applications/4826/documents', {
    method: 'POST',
    as: applicant.cookie,
    rawBody: PNG,
    headers: { 'x-income-consent-id': consent.json.consentId },
  });
  assert.equal(upload.status, 201, upload.text);
  const document = app.db.prepare('SELECT id FROM documents WHERE case_id=?').get(app.caseIdFor('4826'));
  app.db.prepare("UPDATE documents SET program='TAX' WHERE id=?").run(document.id);
  assert.deepEqual((await app.call('/api/applications/4826/documents', { as: applicant.cookie })).json.documents, []);
});

test('activation rejects overlapping effective windows but permits exact-window replacement', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const first = await app.call('/api/admin/document-retention-policies', {
    method: 'POST', body: { policy: federalTaxPolicy() },
  });
  const activate = (id) => app.call(`/api/admin/document-retention-policies/${id}/activate`, {
    method: 'POST',
    body: { sourceReviewed: true, reason: 'Reviewed the source scope and effective period for this record category.' },
  });
  assert.equal((await activate(first.json.id)).status, 200);
  const overlapping = await app.call('/api/admin/document-retention-policies', {
    method: 'POST',
    body: { policy: federalTaxPolicy({ id: 'tax-preparer-return-record-v2', effective: { from: '2027-01-01', to: '2028-12-31' } }) },
  });
  assert.equal((await activate(overlapping.json.id)).status, 409);
  assert.equal((await activate(first.json.id)).status, 409);

  const replacement = await app.call('/api/admin/document-retention-policies', {
    method: 'POST',
    body: { policy: federalTaxPolicy({ id: 'tax-preparer-return-record-v3' }) },
  });
  assert.equal((await activate(replacement.json.id)).status, 200);
  assert.equal(app.db.prepare('SELECT status FROM document_retention_policy_revisions WHERE id=?').get(first.json.id).status, 'superseded');
  assert.equal((await app.call('/api/admin/document-retention-policies')).json.activePolicies.TAX.id,
    'tax-preparer-return-record-v3');
});
