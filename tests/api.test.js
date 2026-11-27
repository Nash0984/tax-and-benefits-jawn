import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { startTestServer } from './helpers/startTestServer.js';

// Smallest valid files for each type the tool accepts.
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');
const jurisdictionIncomeSources = JSON.parse(readFileSync(new URL('../config/jurisdiction-snap-sources.json', import.meta.url)));

function rawRequest(port, { method = 'GET', path, headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, method, path, headers }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('caseworker API', () => {
  let app;
  before(async () => {
    app = await startTestServer();
  });
  after(async () => {
    await app.close();
  });

  test('lists the sample queue by due date with statuses', async () => {
    const { status, json } = await app.call('/api/cases');
    assert.equal(status, 200);
    assert.equal(json.cases.length, 6);
    assert.deepEqual(
      json.cases.map((item) => item.applicationNumber),
      ['4821', '4822', '4823', '4824', '4825', '4826'],
    );
    const byNumber = Object.fromEntries(json.cases.map((item) => [item.applicationNumber, item]));
    assert.equal(byNumber['4821'].status, 'ready');
    assert.equal(byNumber['4822'].status, 'needs_confirmation');
    assert.equal(byNumber['4826'].status, 'awaiting_applicant');
    assert.equal(byNumber['4821'].dueOn, '2026-12-03');
  });

  test('publishes a source-linked cross-level program directory without requiring sign-in', async () => {
    const { status, json } = await app.call('/api/programs', { anonymous: true });
    assert.equal(status, 200);
    assert.equal(Object.hasOwn(json, 'demoOnly'), false);
    assert.equal(json.programs.length >= 25, true);
    assert.ok(json.programs.some((program) => program.shortName === 'SNAP' && program.workflowStatus === 'synthetic-review'));
    assert.ok(json.programs.some((program) => program.shortName === 'LOOP' && program.level === 'city'));
    assert.ok(json.programs.some((program) => program.shortName === 'PACE / PACENET' && program.level === 'state'));
    assert.match(json.disclaimer, /responsible authority controls eligibility decisions/i);
  });

  test('serves the public directory page without staff authentication', async () => {
    for (const path of ['/programs', '/programs/', '/programs/index.html']) {
      const page = await app.call(path, { anonymous: true });
      assert.equal(page.status, 200, path);
      assert.match(page.text, /id="page-title"/);
      assert.match(page.text, /family-filter/);
      assert.match(page.text, /simulation-form/);
      assert.match(page.text, /Provide SNAP pay information/);
      assert.match(page.text, /State or service area/);
      assert.match(page.text, /Listings by state or service area/);
      assert.doesNotMatch(page.text, /SNAP income review/);
      assert.match(page.text, /Technical route check/);
    }
  });

  test('simulates only a no-data local routing check, never an authority submission', async () => {
    const { status, json } = await app.call('/api/programs/simulate', {
      method: 'POST',
      anonymous: true,
      body: { programId: 'phl-homestead', fixtureId: 'synthetic-route-test-v1' },
    });
    assert.equal(status, 200);
    assert.equal(json.simulation, true);
    assert.equal(json.programId, 'phl-homestead');
    assert.equal(json.fullApplicationComplete, false);
    assert.equal(json.applicationDataSent, false);
    assert.equal(json.eligibilityDecision, 'not_evaluated');
    const refused = await app.call('/api/programs/simulate', {
      method: 'POST',
      anonymous: true,
      body: { programId: 'phl-wrap-candidate', fixtureId: 'synthetic-route-test-v1' },
    });
    assert.equal(refused.status, 409);
    assert.equal(refused.json.error, 'program_source_unverified');
  });

  test('a ready case comes with a server-side calculation and the rule set it used', async () => {
    const { json } = await app.call(`/api/cases/${app.caseIdFor('4821')}`);
    assert.equal(json.calculation.ruleSetId, 'snap-fy2027-48-states-dc');
    assert.equal(json.calculation.netIncome, 743);
    assert.equal(json.calculation.benefit, 83);
    assert.ok(json.calculation.steps.every((step) => typeof step.cite === 'string' && step.cite.length > 0));
    const benefitStep = json.calculation.steps.find((step) => step.title === 'Monthly benefit');
    assert.equal(benefitStep.cite,
      'FNA SNAP Fiscal Year 2027 Cost-of-Living Adjustments memo, maximum monthly allotments table');
  });

  test('an amount that does not match the calculation is refused and nothing is saved', async () => {
    const id = app.caseIdFor('4823');
    const refused = await app.call(`/api/cases/${id}/decision`, {
      method: 'POST',
      headers: { 'idempotency-key': 'mismatch-attempt-1' },
      body: { action: 'approve', amount: 999 },
    });
    assert.equal(refused.status, 409);
    assert.equal(refused.json.error, 'amount_mismatch');
    assert.equal(refused.json.details.calculated, 217);
    const detail = await app.call(`/api/cases/${id}`);
    assert.equal(detail.json.status, 'ready');
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM decisions WHERE case_id = ?').get(id).n, 0);
  });

  test('approving the calculated amount saves the decision, and a retry with the same key does not duplicate it', async () => {
    const id = app.caseIdFor('4821');
    const first = await app.call(`/api/cases/${id}/decision`, {
      method: 'POST',
      headers: { 'idempotency-key': 'approve-4821-attempt' },
      body: { action: 'approve', amount: 83 },
    });
    assert.equal(first.status, 201);
    assert.equal(first.json.status, 'decided');
    assert.equal(first.json.decision.amount, 83);
    const retry = await app.call(`/api/cases/${id}/decision`, {
      method: 'POST',
      headers: { 'idempotency-key': 'approve-4821-attempt' },
      body: { action: 'approve', amount: 83 },
    });
    assert.equal(retry.status, 200);
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM decisions WHERE case_id = ?').get(id).n, 1);
    const stored = app.db.prepare('SELECT rule_set_id, steps_json FROM decisions WHERE case_id = ?').get(id);
    assert.equal(stored.rule_set_id, 'snap-fy2027-48-states-dc');
    assert.ok(JSON.parse(stored.steps_json).length >= 6);
  });

  test('a decided case cannot be decided again or have its household changed', async () => {
    const id = app.caseIdFor('4821');
    const again = await app.call(`/api/cases/${id}/decision`, {
      method: 'POST',
      headers: { 'idempotency-key': 'approve-4821-second' },
      body: { action: 'approve', amount: 83 },
    });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'case_not_ready');
    const change = await app.call(`/api/cases/${id}/household`, { method: 'PATCH', body: { shelterCosts: 400 } });
    assert.equal(change.status, 409);
    assert.equal(change.json.error, 'reopen_first');
  });

  test('reopening needs a reason, then the case can be decided again', async () => {
    const id = app.caseIdFor('4821');
    const noReason = await app.call(`/api/cases/${id}/reopen`, { method: 'POST', body: { reason: '' } });
    assert.equal(noReason.status, 400);
    const reopened = await app.call(`/api/cases/${id}/reopen`, { method: 'POST', body: { reason: 'Applicant sent a corrected income record' } });
    assert.equal(reopened.status, 200);
    assert.equal(reopened.json.status, 'ready');
    assert.equal(reopened.json.decision, null);
    const again = await app.call(`/api/cases/${id}/decision`, {
      method: 'POST',
      headers: { 'idempotency-key': 'approve-4821-after-reopen' },
      body: { action: 'approve', amount: 83 },
    });
    assert.equal(again.status, 201);
  });

  test('a household over the gross limit cannot be approved but can be denied', async () => {
    const id = app.caseIdFor('4825');
    const detail = await app.call(`/api/cases/${id}`);
    assert.equal(detail.json.calculation.eligible, false);
    assert.equal(detail.json.calculation.outcome, 'not_eligible_gross');
    const approve = await app.call(`/api/cases/${id}/decision`, { method: 'POST', headers: { 'idempotency-key': 'approve-4825-no' }, body: { action: 'approve', amount: 0 } });
    assert.equal(approve.status, 409);
    assert.equal(approve.json.error, 'cannot_approve');
    const deny = await app.call(`/api/cases/${id}/decision`, { method: 'POST', headers: { 'idempotency-key': 'deny-4825-yes' }, body: { action: 'deny' } });
    assert.equal(deny.status, 201);
    assert.equal(deny.json.decision.action, 'deny');
  });

  test('an eligible household cannot be denied', async () => {
    const id = app.caseIdFor('4823');
    const deny = await app.call(`/api/cases/${id}/decision`, { method: 'POST', headers: { 'idempotency-key': 'deny-4823-no' }, body: { action: 'deny' } });
    assert.equal(deny.status, 409);
    assert.equal(deny.json.error, 'cannot_deny');
  });

  test('a pay statement case needs the caseworker to confirm the amount before a decision', async () => {
    const id = app.caseIdFor('4822');
    const early = await app.call(`/api/cases/${id}/decision`, { method: 'POST', headers: { 'idempotency-key': 'early-decision-4822' }, body: { action: 'approve', amount: 1 } });
    assert.equal(early.status, 409);
    assert.equal(early.json.error, 'case_not_ready');
    const negative = await app.call(`/api/cases/${id}/income/confirm`, { method: 'POST', body: { amount: -5, periodStart: '2026-10-01', periodEnd: '2026-10-31', evidenceAttested: true } });
    assert.equal(negative.status, 400);
    const text = await app.call(`/api/cases/${id}/income/confirm`, { method: 'POST', body: { amount: '1350', periodStart: '2026-10-01', periodEnd: '2026-10-31', evidenceAttested: true } });
    assert.equal(text.status, 400);
    const confirmed = await app.call(`/api/cases/${id}/income/confirm`, { method: 'POST', body: { amount: 1350, periodStart: '2026-10-01', periodEnd: '2026-10-31', evidenceAttested: true } });
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.json.status, 'ready');
    assert.equal(confirmed.json.calculation.benefit, 47);
    assert.equal(confirmed.json.incomeVerification.status, 'verified');
    assert.equal(confirmed.json.incomeVerification.reviewedBy, 'Test Caseworker');
    const twice = await app.call(`/api/cases/${id}/income/confirm`, { method: 'POST', body: { amount: 1350, periodStart: '2026-10-01', periodEnd: '2026-10-31', evidenceAttested: true } });
    assert.equal(twice.status, 409);
  });

  test('household facts change the calculation and are written to the history', async () => {
    const id = app.caseIdFor('4824');
    const unresolved = await app.call(`/api/cases/${id}/income/confirm`, { method: 'POST',
      body: { amount: 900, periodStart: '2026-10-01', periodEnd: '2026-10-31', evidenceAttested: true } });
    assert.equal(unresolved.status, 409);
    assert.equal(unresolved.json.error, 'discrepancy_resolution_required');
    await app.call(`/api/cases/${id}/income/confirm`, { method: 'POST', body: { amount: 900, periodStart: '2026-10-01', periodEnd: '2026-10-31', evidenceAttested: true, resolutionNote: 'Synthetic source evidence establishes the reviewed amount.' } });
    const before = await app.call(`/api/cases/${id}`);
    assert.equal(before.json.calculation.benefit, 155);
    const changed = await app.call(`/api/cases/${id}/household`, { method: 'PATCH', body: { shelterCosts: 700 } });
    assert.equal(changed.status, 200);
    assert.ok(changed.json.calculation.benefit > 155);
    assert.ok(changed.json.history.some((entry) => entry.event === 'household.updated'));
    const bad = await app.call(`/api/cases/${id}/household`, { method: 'PATCH', body: { size: 0 } });
    assert.equal(bad.status, 400);
    // No regulation caps household size or income: large real values are calculated against the dated policy.
    for (const body of [{ size: 31 }, { size: 1000 }, { size: 3, shelterCosts: 1000001 }]) {
      const large = await app.call(`/api/cases/${id}/household`, { method: 'PATCH', body });
      assert.equal(large.status, 200, JSON.stringify(body));
      assert.ok(large.json.calculation, JSON.stringify(body));
    }
    assert.equal((await app.call(`/api/cases/${id}/household`, { method: 'PATCH', body: { size: 3, shelterCosts: 700 } })).status, 200);
    const text = await app.call(`/api/cases/${id}/household`, { method: 'PATCH', body: { shelterCosts: 'a lot' } });
    assert.equal(text.status, 400);
  });

  test('sending a case to a supervisor locks it until it is returned', async () => {
    const id = app.caseIdFor('4826');
    const applicant = await app.applicantSession('4826');
    const consent = await app.incomeConsent('4826', 'synthetic_payroll', applicant.cookie);
    await app.call('/api/applications/4826/income', {
      method: 'POST', body: { method: 'employer_record', consentId: consent.json.consentId }, as: applicant.cookie,
    });
    const sent = await app.call(`/api/cases/${id}/escalate`, { method: 'POST', body: { reason: 'Household reports a shelter cost that needs a second look' } });
    assert.equal(sent.status, 200);
    assert.equal(sent.json.status, 'with_supervisor');
    const blocked = await app.call(`/api/cases/${id}/decision`, { method: 'POST', headers: { 'idempotency-key': 'blocked-by-supervisor' }, body: { action: 'deny' } });
    assert.equal(blocked.status, 409);
    const released = await app.call(`/api/cases/${id}/release`, { method: 'POST' });
    assert.equal(released.json.status, 'ready');
  });

  test('a case filed outside every loaded rule date reports the problem instead of a number', async () => {
    app.db.prepare("UPDATE cases SET applied_on = '2024-01-15' WHERE application_number = '4823'").run();
    const detail = await app.call(`/api/cases/${app.caseIdFor('4823')}`);
    assert.equal(detail.json.calculation, null);
    assert.match(detail.json.calculationProblem, /No SNAP rules are loaded/);
    app.db.prepare("UPDATE cases SET applied_on = '2026-11-04' WHERE application_number = '4823'").run();
  });

  test('the audit log stays intact through all of the above, and tampering is caught', async () => {
    const intact = await app.call('/api/audit/verify');
    assert.equal(intact.json.ok, true);
    assert.equal(intact.json.checked, app.db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n);
    app.db.prepare("UPDATE audit_log SET actor = 'nobody' WHERE seq = 3").run();
    const broken = await app.call('/api/audit/verify');
    assert.equal(broken.json.ok, false);
    assert.equal(broken.json.firstBadSequence, 3);
  });
});

test('large-household case review uses the dated jurisdiction member increment', async (t) => {
  const app = await startTestServer({ multiAgency: true, jurisdictionIncomeSources });
  t.after(() => app.close());
  const id = app.caseIdFor('4825');
  const request = (path, options = {}) => app.call(path, {
    ...options,
    headers: { ...(options.headers ?? {}), host: 'maryland-demo.localhost' },
  });
  const changed = await request(`/api/cases/${id}/household`, {
    method: 'PATCH',
    body: { size: 9, unearnedIncome: 5000 },
  });
  assert.equal(changed.status, 200, changed.text);
  const detail = await request(`/api/cases/${id}`);
  assert.equal(detail.json.calculation, null);
  assert.match(detail.json.calculationProblem, /published state gross-income limit of \$10,234/);
});

describe('applicant API', () => {
  let app;
  let applicantCookie;
  const applicantCall = (path, options = {}) => app.call(path, { as: applicantCookie, ...options });
  before(async () => {
    app = await startTestServer();
    applicantCookie = (await app.applicantSession('4826')).cookie;
  });
  after(async () => {
    await app.close();
  });

  test('a session cannot enumerate other application numbers', async () => {
    assert.equal((await applicantCall('/api/applications/9999')).status, 403);
    assert.equal((await applicantCall('/api/applications/12')).status, 403);
    const found = await applicantCall('/api/applications/4826');
    assert.equal(found.json.awaitingIncome, true);
  });

  test('SNAP source lookup is consented, provenance-linked, and isolated from eligibility approval', async () => {
    const missingConsent = await applicantCall('/api/applications/4826/income-lookup', { method: 'POST', body: {} });
    assert.equal(missingConsent.status, 400);
    const consent = await app.incomeConsent('4826', 'synthetic_payroll', applicantCookie);
    assert.equal(consent.status, 201);
    assert.equal(consent.json.program, 'SNAP');
    assert.equal(consent.json.consentVersion, 'snap-income-consent-v2');
    assert.match(consent.json.consentText, /test SNAP payroll source/i);
    const documentNotice = await applicantCall('/api/applications/4826');
    assert.match(documentNotice.json.incomeConsentNotices.uploaded_document, /staff will review the file/i);
    const wrongSourceConsent = await applicantCall('/api/applications/4826/documents', {
      method: 'POST',
      rawBody: PNG,
      headers: { 'x-file-name': 'not-consented.png', 'x-income-consent-id': consent.json.consentId },
    });
    assert.equal(wrongSourceConsent.status, 409);
    assert.equal(wrongSourceConsent.json.error, 'income_consent_required');
    const found = await applicantCall('/api/applications/4826/income-lookup', {
      method: 'POST',
      body: { consentId: consent.json.consentId },
    });
    assert.equal(found.json.found, true);
    assert.equal(found.json.monthlyPay, 1100);
    assert.equal(found.json.program, 'SNAP');
    assert.equal(found.json.source.environment, 'synthetic');
    assert.equal(found.json.source.recordId, 'synthetic-payroll-4826-v1');
    assert.equal(found.json.verification.status, 'verified');
    assert.equal(found.json.verification.ruleVersion, 'snap-income-evidence-v1');
    const missing = await applicantCall('/api/applications/4822/income-lookup', { method: 'POST', body: { consentId: consent.json.consentId }, as: (await app.applicantSession('4822')).cookie });
    assert.equal(missing.status, 409); // already sent
  });

  test('document uploads require SNAP consent and only supported files are accepted', async () => {
    const auditStart = app.db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM audit_log').get().seq;
    const consent = await app.incomeConsent('4826', 'uploaded_document', applicantCookie);
    const consentId = consent.json.consentId;
    const none = await applicantCall('/api/applications/4826/income', { method: 'POST', body: { method: 'pay_statement', consentId } });
    assert.equal(none.status, 409);
    assert.equal(none.json.error, 'no_documents');
    const text = await applicantCall('/api/applications/4826/documents', { method: 'POST', rawBody: Buffer.from('just text, not a photo'), headers: { 'x-file-name': 'paystub.png', 'x-income-consent-id': consentId } });
    assert.equal(text.status, 415);
    const empty = await applicantCall('/api/applications/4826/documents', { method: 'POST', rawBody: Buffer.alloc(0), headers: { 'x-income-consent-id': consentId } });
    assert.equal(empty.status, 400);
    const tooBig = await applicantCall('/api/applications/4826/documents', { method: 'POST', rawBody: Buffer.alloc(10 * 1024 * 1024 + 4096), headers: { 'x-income-consent-id': consentId } });
    assert.equal(tooBig.status, 413);
    const png = await applicantCall('/api/applications/4826/documents', { method: 'POST', rawBody: PNG, headers: { 'x-file-name': encodeURIComponent('october pay stub.png'), 'x-income-consent-id': consentId } });
    assert.equal(png.status, 201);
    assert.equal(png.json.contentType, 'image/png');
    const pdf = await applicantCall('/api/applications/4826/documents', { method: 'POST', rawBody: PDF, headers: { 'x-file-name': '..%2F..%2Fescape.pdf', 'x-income-consent-id': consentId } });
    assert.equal(pdf.status, 201);
    assert.equal(pdf.json.name, '....escape.pdf'); // path separators are removed from stored names
    const list = await applicantCall('/api/applications/4826/documents');
    assert.equal(list.json.documents.length, 2);
    const events = app.db.prepare("SELECT event FROM audit_log WHERE case_id = ? AND seq > ? AND event IN ('income.consent_granted', 'document.added') ORDER BY seq")
      .all(app.caseIdFor('4826'), auditStart).map((row) => row.event);
    assert.deepEqual(events, ['income.consent_granted', 'document.added', 'document.added']);
  });

  test('document upload limit is enforced without losing prior files or audit events', async (t) => {
    const isolated = await startTestServer({ signedIn: false });
    t.after(() => isolated.close());
    const applicant = await isolated.applicantSession('4826');
    const consent = await isolated.incomeConsent('4826', 'uploaded_document', applicant.cookie);
    for (let index = 0; index < 10; index += 1) {
      const upload = await isolated.call('/api/applications/4826/documents', {
        method: 'POST',
        as: applicant.cookie,
        rawBody: PNG,
        headers: { 'x-file-name': `synthetic-${index}.png`, 'x-income-consent-id': consent.json.consentId },
      });
      assert.equal(upload.status, 201);
    }
    const overflow = await isolated.call('/api/applications/4826/documents', {
      method: 'POST',
      as: applicant.cookie,
      rawBody: PNG,
      headers: { 'x-file-name': 'synthetic-overflow.png', 'x-income-consent-id': consent.json.consentId },
    });
    assert.equal(overflow.status, 409);
    assert.equal(overflow.json.error, 'too_many_files');
    const caseId = isolated.caseIdFor('4826');
    assert.equal(isolated.db.prepare('SELECT COUNT(*) AS n FROM documents WHERE case_id = ?').get(caseId).n, 10);
    assert.equal(isolated.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE case_id = ? AND event = 'document.added'").get(caseId).n, 10);
  });

  test('sending pay stubs moves the case to the caseworker, who can open the file', async () => {
    const consent = await app.incomeConsent('4826', 'uploaded_document', applicantCookie);
    const sent = await applicantCall('/api/applications/4826/income', {
      method: 'POST',
      body: { method: 'pay_statement', consentId: consent.json.consentId },
    });
    assert.equal(sent.status, 201);
    const id = app.caseIdFor('4826');
    const detail = await app.call(`/api/cases/${id}`);
    assert.equal(detail.json.status, 'needs_confirmation');
    assert.equal(detail.json.documents.length, 2);
    assert.equal(detail.json.incomeVerification.status, 'unknown');
    assert.equal(detail.json.incomeVerification.extractionStatus, 'not_configured');
    const file = await app.call(`/api/documents/${detail.json.documents[0].id}`);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'image/png');
    assert.equal(file.headers.get('content-security-policy'), 'sandbox');
    const documentId = detail.json.documents[0].id;
    const caseId = app.caseIdFor('4826');
    const expectedActor = `staff:${app.db.prepare("SELECT id FROM staff_users WHERE username = 'tester'").get().id}`;
    const accessEvent = app.db.prepare("SELECT actor, event, case_id, details_json FROM audit_log WHERE event = 'document.read' ORDER BY seq DESC LIMIT 1").get();
    assert.equal(accessEvent.actor, expectedActor);
    assert.equal(accessEvent.event, 'document.read');
    assert.equal(accessEvent.case_id, caseId);
    assert.deepEqual(JSON.parse(accessEvent.details_json), { documentId });
    assert.equal(accessEvent.details_json.includes('pay stub'), false);
    const successfulReadCount = app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event = 'document.read'").get().n;
    app.db.prepare('UPDATE documents SET stored_name = ? WHERE id = ?').run('0000000000000000-000000000000.pdf', documentId);
    const failedFileRead = await app.call(`/api/documents/${documentId}`);
    assert.equal(failedFileRead.status, 500);
    assert.equal(
      app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event = 'document.read'").get().n,
      successfulReadCount,
    );
    const again = await applicantCall('/api/applications/4826/income', { method: 'POST', body: { method: 'pay_statement', consentId: consent.json.consentId } });
    assert.equal(again.status, 409);
    const lateUpload = await applicantCall('/api/applications/4826/documents', { method: 'POST', rawBody: PNG, headers: { 'x-income-consent-id': consent.json.consentId } });
    assert.equal(lateUpload.status, 409);
  });

  test('an applicant can withdraw consent before using a SNAP source', async (t) => {
    const isolatedApp = await startTestServer();
    t.after(() => isolatedApp.close());
    const session = await isolatedApp.applicantSession('4826');
    const consent = await isolatedApp.incomeConsent('4826', 'synthetic_payroll', session.cookie);
    const revoked = await isolatedApp.call('/api/applications/4826/income-consent/revoke', {
      as: session.cookie,
      method: 'POST',
      body: { consentId: consent.json.consentId },
    });
    assert.equal(revoked.status, 200);
    assert.equal(revoked.json.revoked, true);
    const lookup = await isolatedApp.call('/api/applications/4826/income-lookup', {
      as: session.cookie,
      method: 'POST',
      body: { consentId: consent.json.consentId },
    });
    assert.equal(lookup.status, 409);
    assert.equal(lookup.json.error, 'income_consent_required');
  });
});

describe('request safety', () => {
  let app;
  before(async () => {
    app = await startTestServer();
  });
  after(async () => {
    await app.close();
  });

  test('requests that name another host are refused', async () => {
    const result = await rawRequest(app.port, { path: '/api/cases', headers: { host: 'evil.example' } });
    assert.equal(result.status, 403);
  });

  test('changes that come from another website are refused', async () => {
    const result = await app.call('/api/cases/1/escalate', { method: 'POST', headers: { origin: 'https://evil.example' }, body: { reason: 'cross site attempt' } });
    assert.equal(result.status, 403);
    assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM escalations').get().n, 0);
  });

  test('changes must be sent as JSON', async () => {
    const result = await app.call('/api/cases/1/escalate', { method: 'POST', headers: { 'content-type': 'text/plain' }, rawBody: '{"reason":"sent as text"}' });
    assert.equal(result.status, 415);
  });

  test('pages are served with a strict content policy and cannot read outside the public folder', async () => {
    const page = await app.call('/caseworker.html');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
    const traversal = await rawRequest(app.port, { path: '/..%2fpackage.json' });
    assert.equal(traversal.status, 404);
    const hidden = await rawRequest(app.port, { path: '/.hidden' });
    assert.equal(hidden.status, 404);
    const missing = await app.call('/nothing-here.html');
    assert.equal(missing.status, 404);
  });

  test('errors from the server never include internal details', async () => {
    const result = await app.call('/api/cases/99999');
    assert.equal(result.status, 404);
    assert.equal(result.json.error, 'case_not_found');
    assert.ok(!result.text.includes('node_modules'));
  });
});
