import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers/startTestServer.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { appendAudit, verifyAuditLog } from '../src/audit/auditLog.js';
import { createDocumentStore } from '../src/documents/documentStore.js';
import { createProgramCaseRenewals } from '../src/programs/programCaseRenewals.js';

const packageValue = loadPortfolioCatalog().list().find((item) => item.programCode === 'nm_medicaid'
  && item.rules.some((rule) => rule.source.path.includes('/engine/policy/governedRules/')));
const baseFacts = { federalPovertyLevel: 100000, magiIncome: 50000 };
const post = (app, path, body, options = {}) => app.call(path, { method: 'POST', body, ...options });

async function createCase(app, options = {}) {
  const created = await post(app, '/api/program-cases', {
    packageId: options.packageId || packageValue.id, policyDate: options.policyDate || '2026-11-10',
  }, options);
  assert.equal(created.status, 201, created.text);
  const saved = await app.call(`/api/program-cases/${created.json.id}/facts`, {
    method: 'PUT', body: { version: created.json.version, facts: baseFacts }, ...options,
  });
  assert.equal(saved.status, 200, saved.text);
  return saved.json;
}

async function personFor(app, view) {
  const issued = await post(app, `/api/program-cases/${view.id}/access-code`, {}, { as: (await app.signIn('tester')).cookie });
  assert.equal(issued.status, 201, issued.text);
  return app.personSignIn(issued.json.personId, issued.json.code);
}

const deadline = (packageId, overrides = {}) => ({
  packageId, eventType: 'renewal', expectedRevision: 0,
  effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31', dueOn: '2026-12-15',
  citation: 'Synthetic renewal deadline source for workflow testing',
  sourceUrl: 'https://example.gov/renewals',
  sourceExcerpt: 'This synthetic test citation supplies a configurable date only.',
  ...overrides,
});

test('applicant renewal drafts resume, upload evidence, receive staff review and retain proofs', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  let view = await createCase(app);
  const casePath = `/api/program-cases/${view.id}`;
  view = (await post(app, `${casePath}/evaluate`, { version: view.version })).json;
  view = (await post(app, `${casePath}/decision`, { version: view.version, decision: 'approve',
    note: 'Prior synthetic staff determination retained for this program.', manualRulesReviewed: true })).json;
  assert.equal(view.decisions.length, 1);
  assert.equal(view.history.length, 1);

  const configured = await post(app, '/api/admin/program-lifecycle-deadlines', deadline(packageValue.id));
  assert.equal(configured.status, 201, configured.text);
  const person = await personFor(app, view);
  const own = `/api/person/program-cases/${view.id}`;
  let event = (await post(app, `${own}/lifecycle-events`, { eventType: 'renewal' }, { as: person.cookie })).json;
  assert.equal(event.deadline.dueOn, '2026-12-15');
  assert.equal(event.status, 'draft');
  assert.equal(event.prior.decisions.length, 1);
  assert.equal(event.prior.evaluations.length, 1);
  const eventPath = `${own}/lifecycle-events/${event.id}`;
  assert.equal((await app.call(`${eventPath}`, { method: 'PUT', as: person.cookie,
    body: { version: event.version, effectiveOn: null, summary: 'Annual renewal confirmation.', facts: { magiIncome: 52000 } } })).status, 200);
  event = (await app.call(casePath)).json.lifecycleEvents[0];
  assert.equal(event.facts.magiIncome, 52000, 'the saved draft can be resumed from the case view');

  const pdf = Buffer.from('%PDF-1.4 synthetic renewal evidence');
  const evidenceAdded = await app.call(`${eventPath}/evidence`, {
    method: 'POST', as: person.cookie, rawBody: pdf,
    headers: { 'content-type': 'application/pdf', 'x-file-name': 'renewal-proof.pdf', 'x-evidence-type': 'income' },
  });
  assert.equal(evidenceAdded.status, 201, evidenceAdded.text);
  event = evidenceAdded.json;
  assert.equal(event.evidence.length, 1);
  assert.equal(event.evidence[0].status, 'pending');
  assert.deepEqual(event.evidence[0].retention, {
    kind: 'synthetic_fixture_operational', policyId: null, legalRetentionPolicy: false,
  });
  const evidencePolicy = app.db.prepare(`SELECT cleanup_type,retention_policy_id FROM program_case_lifecycle_evidence
    WHERE id=?`).get(event.evidence[0].id);
  assert.deepEqual({ ...evidencePolicy }, { cleanup_type: 'synthetic_fixture_operational', retention_policy_id: null });
  const submitted = await post(app, `${eventPath}/submit`, { version: event.version }, { as: person.cookie });
  assert.equal(submitted.status, 200, submitted.text);
  event = submitted.json;
  assert.equal(event.status, 'submitted');
  assert.equal(event.submittedSnapshot.facts.magiIncome, 52000);

  const staffView = (await app.call(casePath)).json;
  event = staffView.lifecycleEvents[0];
  const evidencePath = `${casePath}/lifecycle-events/${event.id}/evidence/${event.evidence[0].id}/file`;
  const file = await app.call(evidencePath);
  assert.equal(file.status, 200);
  assert.equal(file.text, pdf.toString());
  const reviewer = (await app.signIn('worker')).cookie;
  const assignmentPath = '/api/admin/staff/worker/program-access';
  const assign = (granted) => app.call(assignmentPath, { method: 'PATCH', body: { programCode: view.programCode, granted } });
  assert.equal((await assign(false)).status, 200);
  assert.equal((await app.call(evidencePath, { as: reviewer })).status, 404);
  assert.deepEqual((await app.call('/api/program-cases/lifecycle-queue', { as: reviewer })).json.events, []);
  assert.equal((await assign(true)).status, 200);
  assert.equal((await app.call(evidencePath, { as: reviewer })).text, pdf.toString());
  assert.equal((await app.call('/api/program-cases/lifecycle-queue', { as: reviewer })).json.events[0].id, event.id);

  const inReview = await post(app, `${casePath}/lifecycle-events/${event.id}/status`, {
    version: event.version, status: 'in_review', note: 'Staff began a synthetic review of the renewal.',
  });
  assert.equal(inReview.status, 200, inReview.text);
  event = inReview.json;
  const accepted = await post(app, `${casePath}/lifecycle-events/${event.id}/evidence/${event.evidence[0].id}/review`, {
    version: event.version, evidenceStatus: 'accepted', note: 'The synthetic image is readable for review.',
  });
  assert.equal(accepted.status, 200, accepted.text);
  event = accepted.json;
  const firstCheck = await post(app, `${casePath}/lifecycle-events/${event.id}/evaluate`, { version: event.version });
  assert.equal(firstCheck.status, 200, firstCheck.text);
  event = firstCheck.json;
  assert.equal(event.evaluation.current, true);

  const statusPath = `${casePath}/lifecycle-events/${event.id}/status`;
  const returnBody = {
    version: event.version, status: 'needs_information', note: 'Internal synthetic discrepancy to verify after resubmission.',
  };
  const residentInstructions = 'Correct the monthly income amount to match the synthetic pay record.';
  for (const invalid of [returnBody, { ...returnBody, residentInstructions: '   ' },
    { ...returnBody, residentInstructions, dueOn: '2099-01-01' }]) {
    assert.equal((await post(app, statusPath, invalid)).status, 400);
  }
  const returned = await post(app, statusPath, { ...returnBody, residentInstructions });
  assert.equal(returned.status, 200, returned.text);
  assert.equal(returned.json.status, 'needs_information');
  event = returned.json;
  assert.equal(event.staffNote, returnBody.note);
  assert.equal(event.correctionRequest.instructions, residentInstructions);
  assert.equal(event.correctionRequest.requestedAt, event.updatedAt);
  const applicantView = await app.call(own, { as: person.cookie });
  assert.equal(applicantView.status, 200, applicantView.text);
  assert.deepEqual(applicantView.json.lifecycleEvents[0].correctionRequest, event.correctionRequest);
  assert.equal(applicantView.json.lifecycleEvents[0].deadline.id, configured.json.deadline.id);
  assert.ok(!applicantView.text.includes(returnBody.note));
  assert.ok(!applicantView.text.includes('The synthetic image is readable for review.'));
  assert.ok(!applicantView.text.includes('"staffNote"'));
  const wrongPerson = await personFor(app, await createCase(app));
  assert.equal((await app.call(own, { as: wrongPerson.cookie })).status, 404);
  assert.equal((await post(app, statusPath, { ...returnBody, residentInstructions }, { as: person.cookie })).status, 401);
  const corrected = await app.call(eventPath, { method: 'PUT', as: person.cookie,
    body: { version: event.version, effectiveOn: null, changeCategory: null, summary: 'Corrected renewal income amount.', facts: { magiIncome: 53000 } } });
  assert.equal(corrected.status, 200, corrected.text);
  event = corrected.json;
  assert.equal(event.evaluation.current, false, 'a correction invalidates the previous proof');
  assert.equal(event.correctionRequest.instructions, residentInstructions);
  const resubmitted = await post(app, `${eventPath}/submit`, { version: event.version }, { as: person.cookie });
  assert.equal(resubmitted.status, 200, resubmitted.text);
  event = resubmitted.json;
  assert.equal(event.status, 'submitted');
  assert.equal(event.correctionRequest, null);
  assert.ok(!resubmitted.text.includes(returnBody.note), 'nested submission snapshots must not reveal an internal note');
  assert.deepEqual(event.revisions.find((revision) => revision.action === 'staff_status_needs_information')
    .snapshot.correctionRequest, returned.json.correctionRequest);
  assert.ok(event.revisions.some((revision) => revision.action === 'submitted_for_staff_review'));
  assert.equal(event.submittedSnapshot.facts.magiIncome, 53000);

  event = (await post(app, `${casePath}/lifecycle-events/${event.id}/status`, {
    version: event.version, status: 'in_review', note: 'Staff resumed review after the correction.',
  })).json;
  const evaluation = await post(app, `${casePath}/lifecycle-events/${event.id}/evaluate`, { version: event.version });
  assert.equal(evaluation.status, 200, evaluation.text);
  event = evaluation.json;
  assert.equal(event.evaluation.current, true);
  assert.equal(event.evaluation.result.completeEligibilityDetermination, false);
  const processed = await post(app, `${casePath}/lifecycle-events/${event.id}/status`, {
    version: event.version, status: 'processed', note: 'Administrative processing is complete; eligibility remains a separate decision.',
  });
  assert.equal(processed.status, 200, processed.text);
  event = processed.json;
  assert.equal(event.status, 'processed');
  assert.equal(event.evaluation.current, true);
  assert.equal(event.prior.decisions[0].decision.decision, 'approve');
  assert.ok(event.prior.evaluations[0].result.solver.proof);
  assert.equal((await app.call('/api/program-cases')).json.cases.find((item) => item.id === view.id).lifecycleEvents[0].status, 'processed');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM program_case_decisions WHERE case_id=?').get(view.id).n, 1,
    'renewal processing does not create or overwrite an eligibility decision');
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('renewal evidence expiry verifies primary deletion and audits failures for retry', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const view = await createCase(app);
  const person = await personFor(app, view);
  const own = `/api/person/program-cases/${view.id}`;
  const event = await post(app, `${own}/lifecycle-events`, { eventType: 'renewal' }, { as: person.cookie });
  assert.equal(event.status, 201, event.text);
  const store = createDocumentStore(app.agencyUploads.get('synthetic-demo'));
  const file = Buffer.from('%PDF-1.4 synthetic renewal evidence');
  const saved = store.save(file, 'pdf');
  const expiredAt = '2026-11-05T15:00:00.000Z';
  app.db.prepare(`INSERT INTO program_case_lifecycle_evidence
    (id,event_id,case_id,agency_id,evidence_type,original_name,content_type,size_bytes,sha256,stored_name,
      status,created_by,created_at,expires_at,cleanup_type,retention_policy_id)
    VALUES(?,?,?,?,?,?,?,?,?,?,'pending',?,?,?,'synthetic_fixture_operational',NULL)`)
    .run('expired-renewal-proof', event.json.id, view.id, 'synthetic-demo', 'income', 'income.pdf',
      'application/pdf', file.length, saved.sha256, saved.storedName, 'person:test', expiredAt, expiredAt);
  const renewals = createProgramCaseRenewals({
    db: app.db, agencyId: 'synthetic-demo', environment: 'synthetic', documentStore: store,
    clock: () => new Date('2026-11-06T15:00:00.000Z'),
    store: {
      find(id) { return app.db.prepare('SELECT * FROM program_cases WHERE id=?').get(id); },
      audit(actor, eventName, caseRow, details) {
        appendAudit(app.db, { actor, event: eventName, caseId: caseRow.id, details,
          at: '2026-11-06T15:00:00.000Z' });
      },
    },
    catalog: { get() { return packageValue; } },
  });
  assert.equal(renewals.expire(), 1);
  assert.equal(store.exists(saved.storedName), false, 'the primary upload has been removed');
  const cleaned = app.db.prepare(`SELECT status,stored_name,cleanup_type,retention_policy_id
    FROM program_case_lifecycle_evidence WHERE id='expired-renewal-proof'`).get();
  assert.deepEqual({ ...cleaned }, {
    status: 'expired', stored_name: null, cleanup_type: 'synthetic_fixture_operational', retention_policy_id: null,
  });
  const success = JSON.parse(app.db.prepare(`SELECT details_json FROM audit_log
    WHERE event='program.lifecycle_evidence_expired' AND case_id=? ORDER BY seq DESC LIMIT 1`).get(view.id).details_json);
  assert.equal(success.primaryStorageVerified, true);
  assert.equal(success.primaryStorageDeleted, true);
  assert.equal(success.legalRetentionPolicy, false);

  const retryFile = store.save(file, 'pdf');
  app.db.prepare(`UPDATE program_case_lifecycle_evidence
    SET status='pending',stored_name=?,expires_at=? WHERE id='expired-renewal-proof'`)
    .run(retryFile.storedName, expiredAt);
  const failingStore = {
    delete() { throw new Error('storage unavailable'); },
    exists() { return true; },
  };
  const retry = createProgramCaseRenewals({
    db: app.db, agencyId: 'synthetic-demo', environment: 'synthetic', documentStore: failingStore,
    clock: () => new Date('2026-11-06T15:00:00.000Z'),
    store: {
      find(id) { return app.db.prepare('SELECT * FROM program_cases WHERE id=?').get(id); },
      audit(actor, eventName, caseRow, details) {
        appendAudit(app.db, { actor, event: eventName, caseId: caseRow.id, details,
          at: '2026-11-06T15:00:00.000Z' });
      },
    },
    catalog: { get() { return packageValue; } },
  });
  retry.expire();
  assert.equal(app.db.prepare(`SELECT status FROM program_case_lifecycle_evidence
    WHERE id='expired-renewal-proof'`).get().status, 'pending', 'failed deletion stays eligible for retry');
  const failure = JSON.parse(app.db.prepare(`SELECT details_json FROM audit_log
    WHERE event='program.lifecycle_evidence_cleanup_failed' AND case_id=? ORDER BY seq DESC LIMIT 1`).get(view.id).details_json);
  assert.equal(failure.storageTarget, 'primary');
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('real renewal uploads remain blocked in production without approved retention and cleanup controls', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  t.after(() => {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  });
  const renewals = createProgramCaseRenewals({
    db: app.db, agencyId: 'synthetic-demo', environment: 'synthetic',
    documentStore: createDocumentStore(app.agencyUploads.get('synthetic-demo')),
    clock: () => new Date('2026-11-06T15:00:00.000Z'),
    store: {}, catalog: {},
  });
  assert.throws(() => renewals.saveEvidence('case', 'event', Buffer.from('%PDF-1.4'), 'proof.pdf', 'income', {}),
    { code: 'program_evidence_retention_policy_required' });
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM program_case_lifecycle_evidence').get().n, 0);
});

test('change reports enforce program-scoped facts, current versions, sourced deadlines and date edges', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  let view = await createCase(app);
  const person = await personFor(app, view);
  const own = `/api/person/program-cases/${view.id}`;
  assert.equal((await post(app, '/api/admin/program-lifecycle-deadlines', deadline(packageValue.id, {
    dueOn: '2026-02-30',
  }))).status, 400);
  assert.equal((await post(app, '/api/admin/program-lifecycle-deadlines', deadline(packageValue.id, {
    sourceUrl: 'http://example.gov/renewals',
  }))).status, 400);
  const configured = await post(app, '/api/admin/program-lifecycle-deadlines', deadline(packageValue.id, {
    eventType: 'change_report', dueOn: '2026-10-01', effectiveTo: null,
  }));
  assert.equal(configured.status, 201, configured.text);
  assert.equal((await post(app, '/api/admin/program-lifecycle-deadlines', deadline(packageValue.id, {
    eventType: 'change_report',
  }))).status, 409, 'stale deadline revision is rejected');
  let event = (await post(app, `${own}/lifecycle-events`, { eventType: 'change_report' }, { as: person.cookie })).json;
  assert.equal(event.dueOn, '2026-10-01', 'overdue configured dates are preserved, not silently changed');
  assert.equal(event.deadline.sourceUrl, 'https://example.gov/renewals');
  const eventPath = `${own}/lifecycle-events/${event.id}`;
  const incomplete = await app.call(eventPath, { method: 'PUT', as: person.cookie,
    body: { version: event.version, effectiveOn: null, changeCategory: null, summary: 'Draft to finish later.', facts: {} } });
  assert.equal(incomplete.status, 200, 'an unfinished change report can be saved as a draft');
  assert.equal((await post(app, `${eventPath}/submit`, { version: incomplete.json.version }, { as: person.cookie })).status, 400,
    'the effective date and category are checked before submission');
  event = incomplete.json;
  assert.equal((await app.call(eventPath, { method: 'PUT', as: person.cookie,
    body: { version: event.version, effectiveOn: '2026-02-30', changeCategory: 'income', summary: 'Change took effect.', facts: { magiIncome: 60000 } } })).status, 400);
  assert.equal((await app.call(eventPath, { method: 'PUT', as: person.cookie,
    body: { version: event.version, effectiveOn: '2026-10-04', changeCategory: 'income', summary: 'Change took effect.', facts: { federalPovertyLevel: 120000 } } })).status, 403,
  'applicants cannot change staff-verified or policy inputs');
  const saved = await app.call(eventPath, { method: 'PUT', as: person.cookie,
    body: { version: event.version, effectiveOn: '2026-10-04', changeCategory: 'income', summary: 'A reported income change began.', facts: { magiIncome: 60000 } } });
  assert.equal(saved.status, 200, saved.text);
  assert.equal((await post(app, `${eventPath}/submit`, { version: saved.json.version }, { as: person.cookie })).status, 200);
  assert.equal((await app.call(eventPath, { method: 'PUT', as: person.cookie,
    body: { version: saved.json.version, effectiveOn: '2026-10-04', changeCategory: 'income', summary: 'Stale update must fail.', facts: {} } })).status, 409);
  assert.equal((await app.call('/api/program-cases', { as: person.cookie })).status, 401);
  assert.equal((await post(app, `${eventPath}/submit`, { version: saved.json.version }, { anonymous: true })).status, 401);
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('sourced deadline windows include exact boundaries and have no fallback outside the configured period', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const staff = await app.signIn('tester');
  const saved = await post(app, '/api/admin/program-lifecycle-deadlines',
    deadline(packageValue.id, { effectiveFrom: '2026-01-01', effectiveTo: '2026-12-31' }), { as: staff.cookie });
  assert.equal(saved.status, 201, saved.text);
  for (const [policyDate, expected] of [
    ['2026-01-01', '2026-12-15'],
    ['2026-12-31', '2026-12-15'],
    ['2027-01-01', null],
  ]) {
    const view = await createCase(app, { policyDate, as: staff.cookie });
    const person = await personFor(app, view);
    const own = `/api/person/program-cases/${view.id}`;
    const event = await post(app, `${own}/lifecycle-events`, { eventType: 'renewal' }, { as: person.cookie });
    assert.equal(event.status, 201, event.text);
    assert.equal(event.json.deadline?.dueOn ?? null, expected, `policy date ${policyDate}`);
  }
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('program, agency and person boundaries keep renewals and evidence separate', async (t) => {
  const app = await startTestServer({ multiAgency: true }); t.after(() => app.close());
  const alphaAdmin = await app.signIn('tester');
  const alphaView = await createCase(app, { as: alphaAdmin.cookie });
  const alphaPerson = await personFor(app, alphaView);
  const alphaOwn = `/api/person/program-cases/${alphaView.id}`;
  const alphaEventResponse = await post(app, `${alphaOwn}/lifecycle-events`, { eventType: 'change_report' }, { as: alphaPerson.cookie });
  assert.equal(alphaEventResponse.status, 201, alphaEventResponse.text);
  const alphaEvent = alphaEventResponse.json;
  const alphaEvidence = await app.call(`${alphaOwn}/lifecycle-events/${alphaEvent.id}/evidence`, {
    method: 'POST', as: alphaPerson.cookie, rawBody: Buffer.from('%PDF-1.4 isolated synthetic evidence'),
    headers: { 'content-type': 'application/pdf', 'x-file-name': 'private-proof.pdf', 'x-evidence-type': 'income' },
  });
  assert.equal(alphaEvidence.status, 201, alphaEvidence.text);

  const secondPackage = loadPortfolioCatalog().list().find((item) => item.programCode === 'pa_medicaid'
    && item.id !== packageValue.id && item.current === true);
  const secondCase = await post(app, '/api/program-cases', {
    packageId: secondPackage.id, policyDate: '2026-11-10',
  }, { as: alphaAdmin.cookie });
  assert.equal(secondCase.status, 201, secondCase.text);
  assert.deepEqual((await app.call(`/api/program-cases/${secondCase.json.id}`, { as: alphaAdmin.cookie })).json.lifecycleEvents, []);
  assert.equal((await app.call(`/api/person/program-cases/${secondCase.json.id}`, { as: alphaPerson.cookie })).status, 404);
  const secondAccess = await post(app, `/api/program-cases/${secondCase.json.id}/access-code`, {}, { as: alphaAdmin.cookie });
  const secondPerson = await app.personSignIn(secondAccess.json.personId, secondAccess.json.code);
  assert.equal((await app.call(`${alphaOwn}/lifecycle-events/${alphaEvent.id}/evidence/${alphaEvidence.json.evidence[0].id}/file`,
    { as: secondPerson.cookie })).status, 404, 'another person cannot read an evidence file');

  const beta = app.tenants.find((tenant) => tenant.agencyId !== 'synthetic-demo');
  const betaHost = beta.hostnames[0];
  const betaAdmin = await app.signIn('tester', undefined, betaHost);
  const betaOptions = { as: betaAdmin.cookie, headers: { host: betaHost } };
  assert.equal((await app.call(`/api/program-cases/${alphaView.id}`, betaOptions)).status, 404);
  assert.deepEqual((await app.call('/api/program-cases/deadlines', betaOptions)).json.deadlines, []);
  assert.equal((await app.call(`/api/program-cases/${alphaView.id}`, { as: alphaAdmin.cookie })).json.lifecycleEvents.length, 1);
  assert.equal(verifyAuditLog(app.agencyDbs.get('synthetic-demo')).ok, true);
  assert.equal(verifyAuditLog(beta.db).ok, true);
});

test('staff renewal queue filters by status and keeps captured due dates and exact case bindings', async (t) => {
  const app = await startTestServer({ multiAgency: true, clock: () => new Date('2026-11-17T12:00:00Z') }); t.after(() => app.close());
  const staff = await app.signIn('worker');
  const admin = await app.signIn('tester');
  const alphaOptions = { as: staff.cookie };
  const secondPackage = loadPortfolioCatalog().list().find((item) => item.programCode === 'pa_medicaid'
    && item.id !== packageValue.id && item.current === true);
  const earliest = await createCase(app, { ...alphaOptions, packageId: secondPackage.id });
  const middle = await createCase(app, alphaOptions);
  const withoutDeadline = await createCase(app, { ...alphaOptions, policyDate: '2027-01-01' });
  assert.equal((await post(app, '/api/admin/program-lifecycle-deadlines',
    deadline(secondPackage.id, { dueOn: '2026-11-01' }), { as: admin.cookie })).status, 201);
  assert.equal((await post(app, '/api/admin/program-lifecycle-deadlines',
    deadline(packageValue.id, { dueOn: '2026-12-15' }), { as: admin.cookie })).status, 201);

  const addRenewal = async (caseView, submit) => {
    const person = await personFor(app, caseView);
    const own = `/api/person/program-cases/${caseView.id}`;
    let event = await post(app, `${own}/lifecycle-events`, { eventType: 'renewal' }, { as: person.cookie });
    assert.equal(event.status, 201, event.text);
    if (!submit) return event.json;
    const path = `${own}/lifecycle-events/${event.json.id}`;
    event = await app.call(path, { method: 'PUT', as: person.cookie, body: {
      version: event.json.version, effectiveOn: null, changeCategory: null,
      summary: 'Synthetic renewal submitted for staff queue review.', facts: { magiIncome: 51000 },
    } });
    assert.equal(event.status, 200, event.text);
    const result = await post(app, `${path}/submit`, { version: event.json.version }, { as: person.cookie });
    assert.equal(result.status, 200, result.text);
    return result.json;
  };
  const earliestEvent = await addRenewal(earliest, true);
  const middleEvent = await addRenewal(middle, true);
  const missingDateEvent = await addRenewal(withoutDeadline, false);

  assert.equal((await app.call('/api/program-cases/lifecycle-queue', { anonymous: true })).status, 401,
    'applicants and anonymous visitors cannot access the staff queue');
  const queue = await app.call('/api/program-cases/lifecycle-queue?sort=due_asc', alphaOptions);
  assert.equal(queue.status, 200, queue.text);
  assert.deepEqual(queue.json.events.map((item) => item.id), [earliestEvent.id, middleEvent.id, missingDateEvent.id],
    'missing due dates sort last and dates come from the event snapshots');
  assert.equal(queue.json.events[0].dueOn, '2026-11-01');
  assert.equal(queue.json.events[0].deadline.dueOn, '2026-11-01');
  assert.equal(queue.json.events[2].dueOn, null);
  assert.equal(queue.json.events[2].deadline, null);
  assert.deepEqual(queue.json.events.map((item) => item.case.id),
    [earliest.id, middle.id, withoutDeadline.id]);
  assert.equal(queue.json.events[0].agencyId, 'synthetic-demo');
  assert.equal(queue.json.events[0].case.personId, earliest.personId);
  assert.equal(queue.json.events[0].case.packageId, secondPackage.id);
  assert.equal(queue.json.events[0].case.packageHash, earliest.package.hash);

  const submitted = await app.call('/api/program-cases/lifecycle-queue?status=submitted&sort=due_desc', alphaOptions);
  assert.deepEqual(submitted.json.events.map((item) => item.id), [middleEvent.id, earliestEvent.id]);
  assert.deepEqual((await app.call('/api/program-cases/lifecycle-queue?sort=due_desc', alphaOptions))
    .json.events.map((item) => item.id), [middleEvent.id, earliestEvent.id, missingDateEvent.id]);
  const drafts = await app.call('/api/program-cases/lifecycle-queue?status=draft', alphaOptions);
  assert.deepEqual(drafts.json.events.map((item) => item.id), [missingDateEvent.id]);
  assert.equal((await app.call('/api/program-cases/lifecycle-queue?status=unknown', alphaOptions)).status, 400);
  for (const [query, ids] of [
    ['due=missing', [missingDateEvent.id]], ['due=past', [earliestEvent.id]],
    ['due=current', [middleEvent.id]],
    ['dueFrom=2026-11-01&dueTo=2026-11-01', [earliestEvent.id]],
    ['dueFrom=2026-12-15&dueTo=2026-12-15&status=submitted', [middleEvent.id]],
  ]) {
    const filtered = await app.call(`/api/program-cases/lifecycle-queue?${query}`, alphaOptions);
    assert.equal(filtered.status, 200, filtered.text);
    assert.deepEqual(filtered.json.events.map((item) => item.id), ids, query);
  }
  for (const query of ['sort=invalid', 'due=tomorrow', 'dueFrom=2026-02-30', 'dueTo=invalid',
    'dueFrom=2026-12-20&dueTo=2026-01-01', "status=submitted%27%20OR%201%3D1"]) {
    assert.equal((await app.call(`/api/program-cases/lifecycle-queue?${query}`, alphaOptions)).status, 400, query);
  }
  const applicant = await personFor(app, earliest);
  assert.equal((await app.call('/api/program-cases/lifecycle-queue', { as: applicant.cookie })).status, 401);
  assert.equal((await post(app, '/api/admin/program-lifecycle-deadlines',
    deadline(secondPackage.id, { dueOn: '2027-01-10', expectedRevision: 1 }), { as: admin.cookie })).status, 201);
  const retained = (await app.call('/api/program-cases/lifecycle-queue', alphaOptions)).json.events[0];
  assert.equal(retained.dueOn, '2026-11-01', 'a newer source does not replace an event’s captured due date');
  assert.equal(retained.deadline.revision, 1);
  const inReview = await post(app, `/api/program-cases/${earliest.id}/lifecycle-events/${earliestEvent.id}/status`, {
    version: earliestEvent.version, status: 'in_review', note: 'Begin review from the queue through the existing case workflow.',
  }, alphaOptions);
  assert.equal(inReview.status, 200, inReview.text);
  const byStatus = (await app.call('/api/program-cases/lifecycle-queue?sort=status', alphaOptions)).json.events;
  assert.deepEqual(byStatus.map((item) => item.status), ['draft', 'in_review', 'submitted']);

  const beta = app.tenants.find((tenant) => tenant.agencyId !== 'synthetic-demo');
  const betaHost = beta.hostnames[0];
  const betaStaff = await app.signIn('worker', undefined, betaHost);
  const betaQueue = await app.call('/api/program-cases/lifecycle-queue', {
    as: betaStaff.cookie, headers: { host: betaHost },
  });
  assert.equal(betaQueue.status, 200, betaQueue.text);
  assert.deepEqual(betaQueue.json.events, [], 'queue results are isolated to the agency selected for this request');
});

test('a 2027 adult Medicaid renewal tells staff that community engagement has not been checked', async (t) => {
  const app = await startTestServer(); t.after(() => app.close());
  const view = await createCase(app);
  const person = await personFor(app, view);
  const own = `/api/person/program-cases/${view.id}/lifecycle-events`;
  const check = async (eventType, effectiveOn) => {
    let event = (await post(app, own, { eventType }, { as: person.cookie })).json;
    const saved = await app.call(`${own}/${event.id}`, { method: 'PUT', as: person.cookie, body: {
      version: event.version, effectiveOn, summary: 'Income is the same as last year.', facts: { magiIncome: 50000 },
      ...(eventType === 'change_report' ? { changeCategory: 'income' } : {}) } });
    assert.equal(saved.status, 200, saved.text);
    const submitted = await post(app, `${own}/${event.id}/submit`, { version: saved.json.version }, { as: person.cookie });
    assert.equal(submitted.status, 200, submitted.text);
    event = submitted.json;
    const checked = await post(app, `/api/program-cases/${view.id}/lifecycle-events/${event.id}/evaluate`, { version: event.version });
    assert.equal(checked.status, 200, checked.text);
    const { result } = checked.json.evaluation;
    assert.equal(result.ruleChecks.every(({ met }) => met), true, 'the income check itself is still met');
    const applicantView = await app.call(`/api/person/program-cases/${view.id}`, { as: person.cookie });
    assert.ok(applicantView.json.lifecycleEvents.find(({ id }) => id === event.id).evaluation.result.ruleChecks, 'the applicant still gets the check');
    assert.doesNotMatch(applicantView.text, /staffReviewReasons|staffNotes|community engagement/, 'the staff note is not in the applicant’s data');
    const closed = await post(app, `/api/program-cases/${view.id}/lifecycle-events/${event.id}/status`,
      { version: checked.json.version, status: 'closed', note: 'Closed so that the next report can start.' });
    assert.equal(closed.status, 200, closed.text);
    return result.staffReviewReasons;
  };
  assert.equal(await check('renewal', '2026-12-31'), undefined);
  assert.equal(await check('change_report', '2027-01-01'), undefined);
  for (const effectiveOn of ['2027-01-01', null]) {
    const [reason, ...others] = await check('renewal', effectiveOn);
    assert.deepEqual(others, []);
    assert.equal(reason.criterion, 'The community engagement requirement has not been checked for this NM renewal.');
    assert.match(reason.detail, /42 CFR § 435\.557\(c\)/);
  }

  // A report also keeps the case's earlier checks. The note on those is for staff too.
  const later = await createCase(app, { policyDate: '2027-01-01' });
  const evaluated = await post(app, `/api/program-cases/${later.id}/evaluate`, { version: later.version });
  assert.equal(evaluated.status, 200, evaluated.text);
  assert.equal(evaluated.json.history[0].staffReviewReasons.length, 1);
  const applicant = { as: (await personFor(app, later)).cookie };
  const report = await post(app, `/api/person/program-cases/${later.id}/lifecycle-events`, { eventType: 'change_report' }, applicant);
  assert.ok(report.json.prior.evaluations[0].result.ruleChecks.length, 'the applicant still gets the earlier check');
  assert.doesNotMatch(report.text, /staffReviewReasons|community engagement/);
});
