import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAiProviderRegistry } from '../src/ai/providerRegistry.js';
import { validateIncomeExtractionCandidate } from '../src/income/incomeEvidence.js';
import { startTestServer } from './helpers/startTestServer.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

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
  assert.equal(sent.status, 201);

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
