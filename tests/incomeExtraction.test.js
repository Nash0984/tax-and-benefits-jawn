import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { createAiProviderRegistry } from '../src/ai/providerRegistry.js';
import { validateIncomeExtractionCandidate } from '../src/income/incomeEvidence.js';
import { startTestServer } from './helpers/startTestServer.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

test('SNAP document uploads stay blocked until the agency activates a retention rule', async (t) => {
  const app = await startTestServer({ signedIn: false, seedDocumentRetentionPolicy: false });
  t.after(() => app.close());
  const applicant = await app.applicantSession('4826');
  const notice = await app.call('/api/applications/4826', { as: applicant.cookie });
  assert.match(notice.json.incomeConsentNotices.uploaded_document, /uploads are unavailable/i);
  const consent = await app.incomeConsent('4826', 'uploaded_document', applicant.cookie);
  const upload = await app.call('/api/applications/4826/documents', {
    method: 'POST',
    as: applicant.cookie,
    rawBody: PNG,
    headers: { 'x-income-consent-id': consent.json.consentId },
  });
  assert.equal(upload.status, 409);
  assert.equal(upload.json.error, 'document_retention_policy_required');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM documents').get().n, 0);
});

const syntheticVisionAdapter = {
  id: 'synthetic-vision',
  displayName: 'Synthetic Vision Provider',
  capabilities: ['vision', 'structured-output'],
  tasks: ['income_extraction'],
  validateModelId: (modelId) => modelId === 'synthetic-vision-v1',
  generate: async () => {
    throw new Error('This extraction-only adapter must not run general generation.');
  },
  extractIncomeEvidence: async () => ({
    schemaVersion: 'income-extraction-v1',
    items: [{
      documentIndex: 0,
      grossPayCents: 110000,
      payFrequency: 'monthly',
      payPeriodStart: '2026-10-01',
      payPeriodEnd: '2026-10-31',
      payDate: '2026-10-31',
      confidence: 0.94,
      pageNumber: 1,
    }],
  }),
};

test('income extraction adapters require vision, structured output, and a dedicated method', () => {
  assert.throws(() => createAiProviderRegistry([{
    ...syntheticVisionAdapter,
    extractIncomeEvidence: undefined,
  }]), { code: 'invalid_ai_provider_adapter' });
  const registry = createAiProviderRegistry([syntheticVisionAdapter]);
  assert.equal(registry.supports('synthetic-vision', 'income_extraction', 'synthetic-vision-v1'), true);
  assert.equal(registry.supports('synthetic-vision', 'income_extraction', 'https://model.invalid'), false);
});

test('candidate schema rejects extra fields and out-of-scope model output', async () => {
  const candidate = await syntheticVisionAdapter.extractIncomeEvidence();
  assert.deepEqual(validateIncomeExtractionCandidate(candidate, { documentCount: 1 }), candidate);
  assert.throws(() => validateIncomeExtractionCandidate({
    ...candidate,
    items: [{ ...candidate.items[0], eligibility: 'approved' }],
  }, { documentCount: 1 }), { code: 'invalid_income_extraction' });
  assert.throws(() => validateIncomeExtractionCandidate({
    ...candidate,
    items: [{ ...candidate.items[0], documentIndex: 1 }],
  }, { documentCount: 1 }), { code: 'invalid_income_extraction' });
});

test('enabled SNAP extraction is named in consent and remains a staff-reviewed candidate', async (t) => {
  const app = await startTestServer({ signedIn: false, aiProviderAdapters: [syntheticVisionAdapter] });
  t.after(() => app.close());
  const owner = await app.signIn('tester');
  const configured = await app.call('/api/admin/ai-provider-settings', {
    method: 'PUT',
    as: owner.cookie,
    body: {
      revision: 0,
      enabled: true,
      clientReference: null,
      profiles: [{
        profileId: 'income-vision',
        providerId: 'synthetic-vision',
        modelId: 'synthetic-vision-v1',
        enabled: true,
      }],
      taskRoutes: {
        explanation: null,
        document_assistance: null,
        income_extraction: 'income-vision',
        translation: null,
      },
    },
  });
  assert.equal(configured.status, 200, configured.text);
  assert.equal(configured.json.executionAvailable, true);

  const applicant = await app.applicantSession('4826');
  const application = await app.call('/api/applications/4826', { as: applicant.cookie });
  assert.match(application.json.incomeConsentNotices.uploaded_document, /Synthetic Vision Provider/);
  const consent = await app.incomeConsent('4826', 'uploaded_document', applicant.cookie);
  assert.equal(consent.status, 201);
  assert.equal(consent.json.providerName, 'Synthetic Vision Provider');

  const upload = await app.call('/api/applications/4826/documents', {
    method: 'POST',
    as: applicant.cookie,
    rawBody: PNG,
    headers: {
      'x-file-name': 'synthetic-test.png',
      'x-income-consent-id': consent.json.consentId,
    },
  });
  assert.equal(upload.status, 201);
  const sent = await app.call('/api/applications/4826/income', {
    method: 'POST',
    as: applicant.cookie,
    body: { method: 'pay_statement', consentId: consent.json.consentId },
  });
  assert.equal(sent.status, 201, sent.text);

  const caseId = app.caseIdFor('4826');
  const detail = await app.call(`/api/cases/${caseId}`, { as: owner.cookie });
  assert.equal(detail.json.status, 'needs_confirmation');
  assert.equal(detail.json.incomeVerification.status, 'unknown');
  assert.equal(detail.json.incomeVerification.extractionStatus, 'candidate');
  assert.equal(detail.json.incomeVerification.evidence.extraction.providerId, 'synthetic-vision');
  assert.equal(detail.json.incomeVerification.evidence.extraction.candidate.items[0].grossPayCents, 110000);
  assert.equal(detail.json.incomeVerification.checks.find((check) => check.id === 'human_confirmation').passed, false);
  assert.equal(detail.json.calculation, null);
  const aiAction = app.db.prepare('SELECT * FROM ai_income_actions WHERE case_id = ?').get(caseId);
  assert.equal(aiAction.status, 'succeeded');
  assert.equal(aiAction.prompt_version, 'snap-income-facts-v1');
  assert.equal(aiAction.consent_id, consent.json.consentId);
  assert.match(aiAction.output_hash, /^[0-9a-f]{64}$/);
  assert.ok(JSON.parse(aiAction.input_manifest_json)[0].sha256);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event LIKE 'ai.income_extraction_%'").get().n, 2);

  const confirmed = await app.call(`/api/cases/${caseId}/income/confirm`, {
    method: 'POST',
    as: owner.cookie,
    body: { amount: 1100, periodStart: '2026-10-01', periodEnd: '2026-10-31', evidenceAttested: true },
  });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.json.incomeVerification.status, 'verified');
  assert.equal(confirmed.json.incomeVerification.reviewedBy, 'Test Caseworker');
  assert.equal(confirmed.json.incomeVerification.evidence.priorExtraction.candidate.items[0].grossPayCents, 110000);
  assert.equal(confirmed.json.status, 'ready');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM income_verification_runs WHERE case_id = ?').get(caseId).n, 2);
});

test('revoked document consent blocks extraction and staff access while preserving required records', async (t) => {
  let extractionCalls = 0;
  const adapter = {
    ...syntheticVisionAdapter,
    extractIncomeEvidence: async (...args) => {
      extractionCalls += 1;
      return syntheticVisionAdapter.extractIncomeEvidence(...args);
    },
  };
  const app = await startTestServer({ signedIn: false, aiProviderAdapters: [adapter] });
  t.after(() => app.close());
  const owner = await app.signIn('tester');
  const configured = await app.call('/api/admin/ai-provider-settings', {
    method: 'PUT',
    as: owner.cookie,
    body: {
      revision: 0,
      enabled: true,
      clientReference: null,
      profiles: [{
        profileId: 'income-vision',
        providerId: 'synthetic-vision',
        modelId: 'synthetic-vision-v1',
        enabled: true,
      }],
      taskRoutes: {
        explanation: null,
        document_assistance: null,
        income_extraction: 'income-vision',
        translation: null,
      },
    },
  });
  assert.equal(configured.status, 200, configured.text);

  const applicant = await app.applicantSession('4826');
  const consent = await app.incomeConsent('4826', 'uploaded_document', applicant.cookie);
  assert.equal(consent.status, 201);
  const upload = await app.call('/api/applications/4826/documents', {
    method: 'POST',
    as: applicant.cookie,
    rawBody: PNG,
    headers: { 'x-file-name': 'synthetic-test.png', 'x-income-consent-id': consent.json.consentId },
  });
  assert.equal(upload.status, 201);

  const revoked = await app.call('/api/applications/4826/income-consent/revoke', {
    method: 'POST',
    as: applicant.cookie,
    body: { consentId: consent.json.consentId },
  });
  assert.equal(revoked.status, 200);
  const submitted = await app.call('/api/applications/4826/income', {
    method: 'POST',
    as: applicant.cookie,
    body: { method: 'pay_statement', consentId: consent.json.consentId },
  });
  assert.equal(submitted.status, 409);
  assert.equal(submitted.json.error, 'income_consent_required');
  assert.equal(extractionCalls, 0);

  const caseId = app.caseIdFor('4826');
  const staffView = await app.call(`/api/cases/${caseId}`, { as: owner.cookie });
  assert.equal(staffView.json.documents.length, 0);
  assert.equal(revoked.json.restrictedDocuments, 1);
  const stored = app.db.prepare('SELECT stored_name, access_blocked_at FROM documents WHERE case_id=?').get(caseId);
  assert.equal(stored.access_blocked_at, revoked.json.revokedAt);
  assert.equal(existsSync(join(app.agencyUploads.get('synthetic-demo'), stored.stored_name)), true,
    'SNAP records remain retained until their configured legal retention period ends');
  assert.equal((await app.call('/api/documents/1', { as: owner.cookie })).status, 404);
  assert.equal(staffView.json.incomeVerification, null);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM ai_income_actions WHERE case_id = ?').get(caseId).n, 0);
  assert.deepEqual(
    app.db.prepare("SELECT event FROM audit_log WHERE case_id = ? AND event IN ('income.consent_granted', 'document.added', 'income.consent_revoked') ORDER BY seq")
      .all(caseId).map((row) => row.event),
    ['income.consent_granted', 'document.added', 'income.consent_revoked'],
  );
});

test('expired income documents are deleted from metadata and file storage with an audit record', async (t) => {
  let currentTime = new Date('2026-11-06T15:00:00.000Z');
  const app = await startTestServer({ signedIn: false, clock: () => new Date(currentTime) });
  t.after(() => app.close());
  const applicant = await app.applicantSession('4826');
  const consent = await app.incomeConsent('4826', 'uploaded_document', applicant.cookie);
  const upload = await app.call('/api/applications/4826/documents', {
    method: 'POST',
    as: applicant.cookie,
    rawBody: PNG,
    headers: { 'x-file-name': 'synthetic-test.png', 'x-income-consent-id': consent.json.consentId },
  });
  assert.equal(upload.status, 201, upload.text);
  assert.equal(upload.json.retentionExpiresAt, '2029-12-01T00:00:00.000Z');

  const caseId = app.caseIdFor('4826');
  const document = app.db.prepare('SELECT id, stored_name, retention_policy_id FROM documents WHERE case_id=?').get(caseId);
  const filePath = join(app.agencyUploads.get('synthetic-demo'), document.stored_name);
  assert.equal(existsSync(filePath), true);

  currentTime = new Date('2029-12-01T00:00:00.000Z');
  const admin = await app.signIn('tester');
  const expiredFile = await app.call(`/api/documents/${document.id}`, { as: admin.cookie });
  assert.equal(expiredFile.status, 404);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM documents WHERE id=?').get(document.id).n, 0);
  assert.equal(existsSync(filePath), false);
  const deletion = app.db.prepare(`SELECT actor, event, case_id, details_json FROM audit_log
    WHERE event='document.retention_deleted' ORDER BY seq DESC LIMIT 1`).get();
  assert.equal(deletion.actor, 'document-retention-service');
  assert.equal(deletion.case_id, caseId);
  assert.deepEqual(JSON.parse(deletion.details_json), {
    documentId: document.id,
    policyId: document.retention_policy_id,
    reason: 'retention_expired',
  });
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('withdrawing consent aborts an in-flight document extraction before verification is saved', async (t) => {
  let extractionStarted;
  const started = new Promise((resolve) => { extractionStarted = resolve; });
  let abortObserved = false;
  const adapter = {
    ...syntheticVisionAdapter,
    extractIncomeEvidence: ({ signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        abortObserved = true;
        reject(new Error('Extraction cancelled after consent withdrawal.'));
      }, { once: true });
      extractionStarted();
    }),
  };
  const app = await startTestServer({ signedIn: false, aiProviderAdapters: [adapter] });
  t.after(() => app.close());
  const owner = await app.signIn('tester');
  const configured = await app.call('/api/admin/ai-provider-settings', {
    method: 'PUT',
    as: owner.cookie,
    body: {
      revision: 0,
      enabled: true,
      clientReference: null,
      profiles: [{
        profileId: 'income-vision',
        providerId: 'synthetic-vision',
        modelId: 'synthetic-vision-v1',
        enabled: true,
      }],
      taskRoutes: {
        explanation: null,
        document_assistance: null,
        income_extraction: 'income-vision',
        translation: null,
      },
    },
  });
  assert.equal(configured.status, 200, configured.text);

  const applicant = await app.applicantSession('4826');
  const consent = await app.incomeConsent('4826', 'uploaded_document', applicant.cookie);
  const upload = await app.call('/api/applications/4826/documents', {
    method: 'POST',
    as: applicant.cookie,
    rawBody: PNG,
    headers: { 'x-file-name': 'synthetic-test.png', 'x-income-consent-id': consent.json.consentId },
  });
  assert.equal(upload.status, 201);

  const submission = app.call('/api/applications/4826/income', {
    method: 'POST',
    as: applicant.cookie,
    body: { method: 'pay_statement', consentId: consent.json.consentId },
  });
  await started;
  const revoked = await app.call('/api/applications/4826/income-consent/revoke', {
    method: 'POST',
    as: applicant.cookie,
    body: { consentId: consent.json.consentId },
  });
  assert.equal(revoked.status, 200);
  assert.equal(abortObserved, true);
  const result = await submission;
  assert.equal(result.status, 409);
  assert.equal(result.json.error, 'income_consent_required');

  const caseId = app.caseIdFor('4826');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM income_verification_runs WHERE case_id = ?').get(caseId).n, 0);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE case_id = ? AND event = 'income.evidence_checked'").get(caseId).n, 0);
});
