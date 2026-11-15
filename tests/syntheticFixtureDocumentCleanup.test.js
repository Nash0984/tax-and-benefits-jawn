import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { DEFAULT_SYNTHETIC_UPLOAD_CLEANUP_MS } from '../src/applications/syntheticUploadCleanup.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { checkAbawdRules } from '../src/partners/abawdRules.js';
import { hydrateSyntheticWorkflows } from '../src/seed/hydrateSyntheticWorkflows.js';
import { startTestServer } from './helpers/startTestServer.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const partnerRules = checkAbawdRules(JSON.parse(readFileSync(resolve('rules/abawd/abawd-pl119-21.json'), 'utf8')));
const syntheticRegistryDdl = `CREATE TABLE IF NOT EXISTS synthetic_workflow_seed_registry (
  agency_id TEXT NOT NULL, seed_version TEXT NOT NULL, entity_key TEXT NOT NULL, entity_id TEXT NOT NULL,
  provenance TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(agency_id,seed_version,entity_key)
)`;

test('registered synthetic applicant uploads under operational cleanup with truthful current consent and audit', async (t) => {
  let instant = new Date('2026-11-06T15:00:00.000Z');
  const app = await startTestServer({ signedIn: false, seedDocumentRetentionPolicy: false, clock: () => new Date(instant) });
  const directory = mkdtempSync(join(tmpdir(), 'synthetic-upload-operator-'));
  t.after(() => { app.close(); rmSync(directory, { recursive: true, force: true }); });
  const hydrated = await hydrateSyntheticWorkflows({
    db: app.db, agencyId: 'synthetic-demo', rules: partnerRules, directory, clock: () => new Date(instant),
  });
  const applicationNumber = hydrated.identifiers.cases['applicant-awaiting'].applicationNumber;
  const applicant = await app.applicantSession(applicationNumber);
  const page = await app.call(`/api/applications/${applicationNumber}`, { as: applicant.cookie });
  assert.match(page.json.incomeConsentNotices.uploaded_document, /synthetic development case/i);
  assert.match(page.json.incomeConsentNotices.uploaded_document, /operational fixture cleanup/i);
  assert.match(page.json.incomeConsentNotices.uploaded_document, /7 day\(s\) after upload/i);
  assert.match(page.json.incomeConsentNotices.uploaded_document, /not a legal retention policy/i);
  const consent = await app.incomeConsent(applicationNumber, 'uploaded_document', applicant.cookie);
  assert.equal(consent.status, 201, consent.text);
  const current = await app.call(`/api/applications/${applicationNumber}`, { as: applicant.cookie });
  assert.equal(current.json.latestIncomeConsent.current, true);

  const uploaded = await app.call(`/api/applications/${applicationNumber}/documents`, {
    method: 'POST', as: applicant.cookie, rawBody: PNG,
    headers: { 'x-file-name': 'synthetic-paystub.png', 'x-income-consent-id': consent.json.consentId },
  });
  assert.equal(uploaded.status, 201, uploaded.text);
  const expiresAt = new Date(instant.valueOf() + DEFAULT_SYNTHETIC_UPLOAD_CLEANUP_MS).toISOString();
  assert.equal(uploaded.json.retentionExpiresAt, expiresAt);
  assert.equal(uploaded.json.retentionKind, 'synthetic_fixture_cleanup');
  const caseId = Number(app.db.prepare('SELECT id FROM cases WHERE application_number=?').get(applicationNumber).id);
  const document = app.db.prepare('SELECT retention_policy_id,retention_expires_at,consent_id FROM documents WHERE case_id=?').get(caseId);
  assert.equal(document.retention_policy_id, null, 'fixture cleanup must not be written as a government policy');
  assert.equal(document.retention_expires_at, expiresAt);
  assert.equal(document.consent_id, consent.json.consentId);
  const scheduled = app.db.prepare("SELECT details_json FROM audit_log WHERE event='document.synthetic_fixture_cleanup_scheduled' AND case_id=?").get(caseId);
  assert.ok(scheduled);
  const auditDetails = JSON.parse(scheduled.details_json);
  assert.equal(auditDetails.cleanupType, 'synthetic_fixture_operational');
  assert.equal(auditDetails.cleanupLifetimeMs, DEFAULT_SYNTHETIC_UPLOAD_CLEANUP_MS);
  assert.equal(auditDetails.legalRetentionPolicy, false);
  assert.equal(auditDetails.retentionExpiresAt, expiresAt);
  assert.equal(verifyAuditLog(app.db).ok, true);

  instant = new Date(expiresAt);
  const returningApplicant = await app.applicantSession(applicationNumber);
  const listed = await app.call(`/api/applications/${applicationNumber}/documents`, { as: returningApplicant.cookie });
  assert.equal(listed.status, 200, listed.text);
  assert.deepEqual(listed.json.documents, []);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM documents WHERE case_id=?').get(caseId).n, 0);
  assert.ok(app.db.prepare("SELECT 1 FROM audit_log WHERE event='document.synthetic_fixture_cleanup_completed' AND case_id=?").get(caseId));
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('unregistered synthetic and registry-spoofed non-synthetic cases keep the legal-policy gate', async (t) => {
  const app = await startTestServer({ signedIn: false, seedDocumentRetentionPolicy: false });
  t.after(() => app.close());
  app.db.exec(syntheticRegistryDdl);
  app.db.prepare(`INSERT INTO cases
    (application_number,household_name,applied_on,due_on,household_size,reported_monthly_income,status,created_at,is_synthetic)
    VALUES('999000001','Synthetic marker spoof','2026-11-06','2026-12-06',1,0,'awaiting_applicant','2026-11-06T15:00:00.000Z',0)`).run();
  const spoofId = app.db.prepare("SELECT id FROM cases WHERE application_number='999000001'").get().id;
  app.db.prepare(`INSERT INTO synthetic_workflow_seed_registry
    (agency_id,seed_version,entity_key,entity_id,provenance,created_at)
    VALUES('synthetic-demo','synthetic-workflows-v1','case:applicant-awaiting',?,'Explicit synthetic development workflow fixture; never inferred from environment or host.','2026-11-06T15:00:00.000Z')`)
    .run(String(spoofId));

  for (const applicationNumber of ['4826', '999000001']) {
    const applicant = await app.applicantSession(applicationNumber);
    const consent = await app.incomeConsent(applicationNumber, 'uploaded_document', applicant.cookie);
    assert.equal(consent.status, 201, consent.text);
    const upload = await app.call(`/api/applications/${applicationNumber}/documents`, {
      method: 'POST', as: applicant.cookie, rawBody: PNG,
      headers: { 'x-income-consent-id': consent.json.consentId },
    });
    assert.equal(upload.status, 409, upload.text);
    assert.equal(upload.json.error, 'document_retention_policy_required');
  }
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM documents').get().n, 0);
});

test('production denies operational fixture cleanup even for a registered synthetic case', async (t) => {
  const before = process.env.NODE_ENV;
  let instant = new Date('2026-11-06T15:00:00.000Z');
  const app = await startTestServer({ signedIn: false, seedDocumentRetentionPolicy: false, clock: () => new Date(instant) });
  const directory = mkdtempSync(join(tmpdir(), 'synthetic-upload-production-'));
  t.after(() => {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
    app.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const hydrated = await hydrateSyntheticWorkflows({
    db: app.db, agencyId: 'synthetic-demo', rules: partnerRules, directory, clock: () => new Date(instant),
  });
  const applicationNumber = hydrated.identifiers.cases['applicant-awaiting'].applicationNumber;
  process.env.NODE_ENV = 'production';
  const applicant = await app.applicantSession(applicationNumber);
  const consent = await app.incomeConsent(applicationNumber, 'uploaded_document', applicant.cookie);
  assert.equal(consent.status, 201, consent.text);
  assert.doesNotMatch(consent.json.consentText, /operational fixture cleanup/i);
  const upload = await app.call(`/api/applications/${applicationNumber}/documents`, {
    method: 'POST', as: applicant.cookie, rawBody: PNG,
    headers: { 'x-income-consent-id': consent.json.consentId },
  });
  assert.equal(upload.status, 409, upload.text);
  assert.equal(upload.json.error, 'document_retention_policy_required');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM documents').get().n, 0);
});
