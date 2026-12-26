import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startTestServer, TEST_PASSWORD } from './helpers/startTestServer.js';
import { loadPortfolioCatalog } from '../src/rules/portfolioCatalog.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';

const packageValue = loadPortfolioCatalog().list().find((item) => item.programCode === 'nm_medicaid');
const deadlineSource = {
  title: 'Fictional agency hearing information source',
  url: 'https://agency.example.gov/hearing-information',
  checkedOn: '2026-11-05',
};

const partIds = (notice) => notice.revisions[0].checklist.parts.map(({ id }) => id);

async function createDecidedCase(app, { host, cookie, db = app.db, agencyId = 'synthetic-demo' } = {}) {
  const headers = host ? { host } : {};
  const created = await app.call('/api/program-cases', {
    method: 'POST', headers, ...(cookie ? { as: cookie } : {}),
    body: { packageId: packageValue.id, policyDate: '2026-11-05' },
  });
  assert.equal(created.status, 201, created.text);
  const decision = {
    decision: 'deny',
    note: 'Synthetic denial decision retained for notice workflow tests.',
    manualRulesReviewed: true,
    actor: 'staff:test-setup',
    at: '2026-11-06T15:00:00.000Z',
    runId: 'synthetic-test-evaluation',
    inputHash: 'test-input-hash',
    ruleHash: 'test-rule-hash',
  };
  const row = db.prepare('SELECT version FROM program_cases WHERE id=?').get(created.json.id);
  const decisionId = randomUUID();
  db.prepare(`INSERT INTO program_case_decisions(id,case_id,agency_id,decision_json,created_at)
    VALUES(?,?,?,?,?)`).run(decisionId, created.json.id, agencyId, JSON.stringify(decision), decision.at);
  db.prepare(`UPDATE program_cases SET state='decided',decision_json=?,version=version+1
    WHERE id=?`).run(JSON.stringify(decision), created.json.id);
  return { ...created.json, version: row.version + 1 };
}

test('versioned notice review, resident history, local receipt and appeal handoff stay distinct', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  let view = await createDecidedCase(app);
  const casePath = `/api/program-cases/${view.id}`;
  const noticeResponse = await app.call(`${casePath}/notices`, {
    method: 'POST',
    body: {
      version: view.version, kind: 'denial', title: 'Synthetic decision notice',
      body: 'This draft explains a synthetic case decision for testing only. Español — <script>text</script>',
      appealDeadlineOn: '2026-12-06', deadlineSource,
    },
  });
  assert.equal(noticeResponse.status, 201, noticeResponse.text);
  let notice = noticeResponse.json;
  const revision = notice.revisions[0];
  assert.equal(revision.status, 'draft');
  assert.equal(revision.snapshotReproducible, true);
  assert.equal(noticeResponse.json.revisions[0].appealDeadlineOn, '2026-12-06');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM program_case_notice_deliveries').get().count, 0,
    'draft notices are not published');

  const submit = await app.call(`${casePath}/notices/${notice.id}/submit`, {
    method: 'POST', body: { revision: 1 },
  });
  assert.equal(submit.status, 200, submit.text);
  assert.equal(submit.json.revisions[0].status, 'in_review');
  const reviewer = await app.signIn('worker', TEST_PASSWORD);
  const otherCase = await createDecidedCase(app);
  const reviewInput = { revision: 1, decision: 'reject', note: 'Clarify the synthetic review text before approval.' };
  assert.equal((await app.call(`/api/program-cases/${otherCase.id}/notices/${notice.id}/review`, {
    method: 'POST', as: reviewer.cookie, body: reviewInput,
  })).status, 404, 'a notice cannot be reviewed through another case, even in the same program');
  const assign = (granted) => app.call('/api/admin/staff/worker/program-access', {
    method: 'PATCH', body: { programCode: view.programCode, granted },
  });
  assert.equal((await assign(false)).status, 200);
  assert.equal((await app.call(`${casePath}/notices/${notice.id}/review`, {
    method: 'POST', as: reviewer.cookie, body: reviewInput,
  })).status, 404);
  assert.equal((await assign(true)).status, 200);
  const rejected = await app.call(`${casePath}/notices/${notice.id}/review`, {
    method: 'POST', as: reviewer.cookie,
    body: { revision: 1, decision: 'reject', note: 'Clarify the synthetic review text before approval.' },
  });
  assert.equal(rejected.status, 200, rejected.text);
  assert.equal(rejected.json.revisions[0].status, 'rejected');
  const revised = await app.call(`${casePath}/notices/${notice.id}/revisions`, {
    method: 'POST', body: { version: view.version, revision: 1, kind: 'denial',
      title: 'Revised synthetic decision notice',
      body: 'This revised draft explains a synthetic case decision for testing only. Español — <script>text</script>',
      appealDeadlineOn: '2026-12-06', deadlineSource },
  });
  assert.equal(revised.status, 201, revised.text);
  notice = revised.json;
  assert.equal(notice.currentRevision, 2);
  assert.equal(notice.revisions[1].status, 'rejected', 'the original version remains immutable');
  const revisedSubmit = await app.call(`${casePath}/notices/${notice.id}/submit`, {
    method: 'POST', body: { revision: 2 },
  });
  assert.equal(revisedSubmit.status, 200, revisedSubmit.text);
  const checkedParts = partIds(revisedSubmit.json);
  const authorView = await app.call(casePath);
  assert.equal(authorView.json.notices[0].revisions[0].canReview, false);
  const selfReview = await app.call(`${casePath}/notices/${notice.id}/review`, {
    method: 'POST', body: { revision: 2, decision: 'approve', note: 'The author cannot review their own notice.', checkedParts },
  });
  assert.equal(selfReview.status, 403);
  assert.equal(selfReview.json.error, 'program_notice_independent_review_required');
  app.db.exec(`CREATE TRIGGER fail_notice_publication BEFORE INSERT ON program_case_notice_deliveries
    BEGIN SELECT RAISE(ABORT, 'test publication storage failure'); END`);
  const failedPublication = await app.call(`${casePath}/notices/${notice.id}/review`, {
    method: 'POST', as: reviewer.cookie,
    body: { revision: 2, decision: 'approve', note: 'Check atomic approval and account publication.', checkedParts },
  });
  assert.equal(failedPublication.status, 500);
  assert.equal(app.db.prepare('SELECT status FROM program_case_notice_revisions WHERE id=?')
    .get(revised.json.revisions[0].revisionId).status, 'in_review',
  'publication storage failure must roll back approval rather than strand an approved notice');
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM program_case_notice_deliveries').get().count, 0);
  app.db.exec('DROP TRIGGER fail_notice_publication');
  const approved = await app.call(`${casePath}/notices/${notice.id}/review`, {
    method: 'POST', as: reviewer.cookie,
    body: { revision: 2, decision: 'approve', note: 'The revision matches the synthetic case record.', checkedParts },
  });
  assert.equal(approved.status, 200, approved.text);
  notice = approved.json;
  assert.equal(notice.revisions[0].status, 'approved');
  assert.equal((await app.call(casePath, { as: reviewer.cookie })).json.notices[0].revisions[0].canReview, false);
  const approvedRevision = notice.revisions[0];

  const issue = await app.call(`${casePath}/access-code`, { method: 'POST', body: {} });
  assert.equal(issue.status, 201, issue.text);
  const resident = await app.personSignIn(issue.json.personId, issue.json.code);
  const residentCasePath = `/api/person/program-cases/${view.id}`;
  let residentCase = await app.call(residentCasePath, { as: resident.cookie });
  assert.equal(residentCase.status, 200, residentCase.text);
  assert.equal(residentCase.json.notices.length, 1, 'approval automatically publishes the notice without another staff action');
  assert.equal(approvedRevision.delivery.channel, 'resident_account');
  const repeatedApproval = await app.call(`${casePath}/notices/${notice.id}/review`, {
    method: 'POST', as: reviewer.cookie,
    body: { revision: 2, decision: 'approve', note: 'Retry after the approval response was received.', checkedParts },
  });
  assert.equal(repeatedApproval.status, 409, 'approval cannot be performed a second time');
  assert.equal(app.db.prepare(`SELECT COUNT(*) AS count FROM program_case_notice_deliveries
    WHERE agency_id='synthetic-demo' AND notice_revision_id=?`).get(approvedRevision.revisionId).count, 1);
  const noticeList = await app.call('/api/person/program-cases', { as: resident.cookie });
  const listedCase = noticeList.json.cases.find((item) => item.id === view.id);
  assert.equal(listedCase.noticeSummary.unreadCount, 1);
  assert.equal(listedCase.nextStep, 'Review the new notice in this program case.');

  residentCase = await app.call(residentCasePath, { as: resident.cookie });
  assert.equal(residentCase.json.notices.length, 1);
  assert.equal(residentCase.json.notices[0].revisions.length, 1, 'only the delivered approved revision is resident-visible');
  assert.equal(residentCase.json.notices[0].revisions[0].body,
    'This revised draft explains a synthetic case decision for testing only. Español — <script>text</script>');
  assert.equal(residentCase.json.notices[0].revisions[0].snapshotReproducible, true);
  assert.equal(residentCase.json.notices[0].revisions[0].delivery.availableAt, approvedRevision.delivery.availableAt);
  assert.equal(residentCase.json.notices[0].localReceiptAt, null);

  const viewed = await app.call(`${residentCasePath}/notices/${notice.id}/receipt`, {
    method: 'POST', as: resident.cookie, body: { revisionId: approvedRevision.revisionId },
  });
  assert.equal(viewed.status, 200, viewed.text);
  assert.equal(viewed.json.localReceipt, true);
  assert.equal(viewed.json.externalDeliveryEvidence, false);
  const readList = await app.call('/api/person/program-cases', { as: resident.cookie });
  assert.equal(readList.json.cases.find((item) => item.id === view.id).noticeSummary.unreadCount, 0);

  const appeal = await app.call(`${residentCasePath}/notices/${notice.id}/appeal`, {
    method: 'POST', as: resident.cookie,
    body: { revisionId: approvedRevision.revisionId,
      statement: 'I am asking staff to review the reason recorded in this notice.',
      accessNeeds: 'Please contact me in writing in this synthetic workflow.' },
  });
  assert.equal(appeal.status, 201, appeal.text);
  assert.equal(appeal.json.status, 'filed_in_workspace');
  assert.equal(appeal.json.evidenceSnapshotReproducible, true);
  assert.equal(Object.hasOwn(appeal.json.events[0], 'actor'), false, 'resident history omits internal actor IDs');
  assert.equal(appeal.json.appealDeadlineOn, '2026-12-06');
  assert.equal(appeal.json.events[0].note.includes('not been filed with a hearing authority'), true);
  assert.equal((await app.call('/api/program-case-appeals')).json.appeals[0].id, appeal.json.id);
  assert.equal((await assign(false)).status, 200);
  assert.deepEqual((await app.call('/api/program-case-appeals', { as: reviewer.cookie })).json.appeals, []);
  assert.equal((await app.call(`/api/program-case-appeals/${appeal.json.id}/review`, {
    method: 'POST', as: reviewer.cookie, body: { action: 'start_review', note: 'A synthetic scope check does not change the appeal.' },
  })).status, 404);
  assert.equal((await assign(true)).status, 200);
  let residentList = await app.call('/api/person/program-cases', { as: resident.cookie });
  assert.equal(residentList.json.cases.find((item) => item.id === view.id).appealStatus, 'review_requested');

  const unauthorizedPerson = await app.personSession('unrelated-person-id');
  assert.equal((await app.call(residentCasePath, { as: unauthorizedPerson.cookie })).status, 404);
  assert.equal((await app.call(`/api/person/program-case-appeals/${appeal.json.id}/response`, {
    method: 'POST', as: unauthorizedPerson.cookie, body: { response: 'This should not access another person’s appeal.' },
  })).status, 404);

  const staffRequest = await app.call(`/api/program-case-appeals/${appeal.json.id}/review`, {
    method: 'POST', as: reviewer.cookie,
    body: { action: 'start_review', note: 'Staff review started for this synthetic request.' },
  });
  assert.equal(staffRequest.status, 200, staffRequest.text);
  const requestInfo = await app.call(`/api/program-case-appeals/${appeal.json.id}/review`, {
    method: 'POST', as: reviewer.cookie,
    body: { action: 'request_information', note: 'Please clarify which part of the recorded decision you want reviewed.' },
  });
  assert.equal(requestInfo.status, 200, requestInfo.text);
  assert.equal(requestInfo.json.status, 'information_requested');
  residentList = await app.call('/api/person/program-cases', { as: resident.cookie });
  assert.equal(residentList.json.cases.find((item) => item.id === view.id).appealStatus, 'applicant_response_requested');
  const residentRequest = await app.call(residentCasePath, { as: resident.cookie });
  assert.match(residentRequest.json.appeals[0].events.at(-1).note, /Please clarify/);
  // Resident accounts merged alongside this feature: require an explicit
  // case link and carry the case ID into authorization for appeal responses.
  let clerkIdentity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = clerkIdentity; });
  clerkIdentity = 'user_NoticeResident';
  assert.equal((await app.call('/api/resident/account', { method: 'POST', anonymous: true, body: {} })).status, 201);
  const linkCode = await app.call(`${casePath}/access-code`, { method: 'POST', body: {} });
  assert.equal(linkCode.status, 201);
  const link = await app.call('/api/resident/links', { method: 'POST', anonymous: true,
    body: { kind: 'program-case', caseId: view.id, personId: linkCode.json.personId, code: linkCode.json.code } });
  assert.equal(link.status, 201, link.text);
  assert.equal((await app.call(residentCasePath, { anonymous: true })).json.notices.length, 1);
  assert.equal((await app.call(`/api/person/program-cases/${randomUUID()}/appeals/${appeal.json.id}/response`, {
    method: 'POST', anonymous: true, body: { response: 'This wrong-case request must be rejected.' },
  })).status, 401);
  const response = await app.call(`${residentCasePath}/appeals/${appeal.json.id}/response`, {
    method: 'POST', anonymous: true,
    body: { response: 'I am asking staff to check the income period used in the decision.' },
  });
  assert.equal(response.status, 200, response.text);
  assert.equal(response.json.status, 'information_received');
  clerkIdentity = 'user_UnlinkedNoticeResident';
  assert.equal((await app.call(`${residentCasePath}/appeals/${appeal.json.id}/response`, {
    method: 'POST', anonymous: true, body: { response: 'Another account must not access this appeal.' },
  })).status, 401);
  clerkIdentity = null;
  const handoff = await app.call(`/api/program-case-appeals/${appeal.json.id}/review`, {
    method: 'POST', as: reviewer.cookie,
    body: { action: 'prepare_handoff', note: 'Prepare a local packet for later agency review.' },
  });
  assert.equal(handoff.status, 200, handoff.text);
  assert.equal(handoff.json.status, 'handoff_prepared');
  assert.equal(handoff.json.events.some((event) => /later agency review/.test(event.note || '')), true,
    'authorized staff retain the private handoff note');
  const residentAfterHandoff = await app.call(residentCasePath, { as: resident.cookie });
  assert.equal(residentAfterHandoff.json.appeals[0].status, 'handoff_prepared');
  assert.equal(residentAfterHandoff.json.appeals[0].events.some((event) =>
    /later agency review/.test(event.note || '')), false, 'private staff note is not exposed to the resident');
  residentList = await app.call('/api/person/program-cases', { as: resident.cookie });
  assert.equal(residentList.json.cases.find((item) => item.id === view.id).appealStatus, 'local_handoff_prepared');
  assert.equal(verifyAuditLog(app.db).ok, true);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM program_case_notice_revisions').get().count, 2);
  assert.equal(app.db.prepare(`SELECT COUNT(*) AS count FROM program_case_notice_events
    WHERE event='made_available_in_resident_account'`).get().count, 1);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM program_case_notice_receipts').get().count, 1);
});

test('retained approval supports notice review before or after local packet forwarding', async (t) => {
  for (const draftBeforeForwarding of [false, true]) {
    await t.test(draftBeforeForwarding ? 'draft before forwarding' : 'draft after forwarding', async (t) => {
      const app = await startTestServer();
      t.after(() => app.close());
      const created = await app.call('/api/program-cases', { method: 'POST',
        body: { packageId: packageValue.id, policyDate: '2026-11-10' } });
      assert.equal(created.status, 201, created.text);
      let view = created.json;
      const path = `/api/program-cases/${view.id}`;
      const saved = await app.call(`${path}/facts`, { method: 'PUT', body: {
        version: view.version, facts: { magiIncome: 100000, federalPovertyLevel: 100000 },
      } });
      assert.equal(saved.status, 200, saved.text);
      const evaluated = await app.call(`${path}/evaluate`, { method: 'POST', body: { version: saved.json.version } });
      assert.equal(evaluated.status, 200, evaluated.text);
      const decided = await app.call(`${path}/decision`, { method: 'POST', body: {
        version: evaluated.json.version, decision: 'approve', manualRulesReviewed: true,
        note: 'Staff reviewed the current synthetic case facts and source scope.',
      } });
      assert.equal(decided.status, 200, decided.text);
      view = decided.json;
      let draft;
      const createDraft = async () => {
        const result = await app.call(`${path}/notices`, { method: 'POST', body: {
          version: view.version, kind: 'approval', title: 'Synthetic approval notice',
          body: 'Staff recorded this synthetic approval for independent review.',
        } });
        assert.equal(result.status, 201, result.text);
        return result.json;
      };
      if (draftBeforeForwarding) draft = await createDraft();
      const forwarded = await app.call(`${path}/submit`, { method: 'POST',
        body: { version: view.version, idempotencyKey: randomUUID() } });
      assert.equal(forwarded.status, 200, forwarded.text);
      view = forwarded.json;
      assert.equal(view.state, 'submitted');
      assert.deepEqual(view.decision, decided.json.decision);
      assert.equal(view.submissions[0].authorityReceipt, false);
      if (!draftBeforeForwarding) draft = await createDraft();
      const hash = draft.revisions[0].snapshotHash;
      const submitted = await app.call(`${path}/notices/${draft.id}/submit`, { method: 'POST', body: { revision: 1 } });
      assert.equal(submitted.status, 200, submitted.text);
      const reviewer = await app.signIn('worker', TEST_PASSWORD);
      const approved = await app.call(`${path}/notices/${draft.id}/review`, { method: 'POST', as: reviewer.cookie,
        body: { revision: 1, decision: 'approve', note: 'Independently reviewed against the retained human approval.',
          checkedParts: partIds(submitted.json) } });
      assert.equal(approved.status, 200, approved.text);
      assert.equal(approved.json.revisions[0].snapshotHash, hash);
      assert.equal(approved.json.revisions[0].snapshotReproducible, true);
      assert.equal(approved.json.revisions[0].delivery.channel, 'resident_account');
      const code = await app.call(`${path}/access-code`, { method: 'POST', body: {} });
      const resident = await app.personSignIn(code.json.personId, code.json.code);
      const visible = await app.call(`/api/person/program-cases/${view.id}`, { as: resident.cookie });
      assert.equal(visible.status, 200, visible.text);
      assert.equal(visible.json.notices[0].revisions[0].status, 'approved');
      assert.equal(visible.json.notices[0].revisions[0].snapshotHash, hash);
      assert.equal(visible.json.notices[0].localReceiptAt, null,
        'forwarding and approval do not invent a resident viewing receipt');
      assert.equal(verifyAuditLog(app.db).ok, true);
    });
  }
});

test('notice drafts require a sourced deadline and no unsupported output fields', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const view = await createDecidedCase(app);
  const path = `/api/program-cases/${view.id}/notices`;
  const missingSource = await app.call(path, {
    method: 'POST', body: { version: view.version, kind: 'denial',
      title: 'Synthetic denial', body: 'A synthetic draft with an unsubstantiated deadline.',
      appealDeadlineOn: '2026-12-06' },
  });
  assert.equal(missingSource.status, 400);
  const wrongProtocol = await app.call(path, {
    method: 'POST', body: { version: view.version, kind: 'denial',
      title: 'Synthetic denial', body: 'A synthetic draft with an invalid source link.',
      appealDeadlineOn: '2026-12-06',
      deadlineSource: { ...deadlineSource, url: 'javascript:alert(1)' } },
  });
  assert.equal(wrongProtocol.status, 400);
  const invalidDate = await app.call(path, {
    method: 'POST', body: { version: view.version, kind: 'denial',
      title: 'Synthetic denial', body: 'A synthetic draft with an invalid source checked date.',
      appealDeadlineOn: '2026-02-30', deadlineSource },
  });
  assert.equal(invalidDate.status, 400);
  const unknownField = await app.call(path, {
    method: 'POST', body: { version: view.version, kind: 'denial',
      title: 'Synthetic denial', body: 'This should not allow extra output or delivery controls.',
      actuallyDeliver: true },
  });
  assert.equal(unknownField.status, 400);
});

test('notice IDs cannot cross agency databases even for staff signed into another agency', async (t) => {
  const app = await startTestServer({ multiAgency: true });
  t.after(() => app.close());
  const [ownerTenant, otherTenant] = app.tenants;
  const ownerHost = ownerTenant.hostnames[0];
  const otherHost = otherTenant.hostnames[0];
  const ownerStaff = await app.signIn('tester', TEST_PASSWORD, ownerHost);
  const otherStaff = await app.signIn('tester', TEST_PASSWORD, otherHost);
  const view = await createDecidedCase(app, { host: ownerHost, cookie: ownerStaff.cookie,
    db: app.agencyDbs.get(ownerTenant.agencyId), agencyId: ownerTenant.agencyId });
  const path = `/api/program-cases/${view.id}/notices`;
  const response = await app.call(path, { headers: { host: ownerHost }, as: ownerStaff.cookie, method: 'POST',
    body: { version: view.version, kind: 'denial', title: 'Synthetic notice',
      body: 'A draft kept only inside the owning agency database.' } });
  assert.equal(response.status, 201, response.text);
  const crossAgency = await app.call(`/api/program-cases/${view.id}`, {
    headers: { host: otherHost }, as: otherStaff.cookie,
  });
  assert.equal(crossAgency.status, 404);
  const crossAgencyNotice = await app.call(`/api/program-cases/${view.id}/notices/${response.json.id}/review`, {
    headers: { host: otherHost }, as: otherStaff.cookie,
    method: 'POST', body: { revision: 1, decision: 'approve', note: 'Cross-agency review must remain unavailable.' },
  });
  assert.equal(crossAgencyNotice.status, 404);
  assert.equal(app.agencyDbs.get(otherTenant.agencyId)
    .prepare('SELECT COUNT(*) AS count FROM program_case_notice_deliveries').get().count, 0);
});

test('a notice cannot be approved after its supporting case decision changes', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const view = await createDecidedCase(app);
  const casePath = `/api/program-cases/${view.id}`;
  const draft = await app.call(`${casePath}/notices`, {
    method: 'POST', body: { version: view.version, kind: 'denial',
      title: 'Synthetic notice', body: 'This draft is bound to one recorded human decision.' },
  });
  assert.equal(draft.status, 201, draft.text);
  await app.call(`${casePath}/notices/${draft.json.id}/submit`, { method: 'POST', body: { revision: 1 } });
  const nextDecision = { decision: 'deny', note: 'A corrected synthetic decision replaced the prior one.',
    actor: 'staff:test-correction', at: '2026-11-06T15:05:00.000Z' };
  app.db.prepare(`INSERT INTO program_case_decisions(id,case_id,agency_id,decision_json,created_at)
    VALUES(?,?,?,?,?)`).run(randomUUID(), view.id, 'synthetic-demo', JSON.stringify(nextDecision), nextDecision.at);
  app.db.prepare(`UPDATE program_cases SET decision_json=?,version=version+1 WHERE id=?`)
    .run(JSON.stringify(nextDecision), view.id);
  const reviewer = await app.signIn('worker', TEST_PASSWORD);
  const staleApproval = await app.call(`${casePath}/notices/${draft.json.id}/review`, {
    method: 'POST', as: reviewer.cookie,
    body: { revision: 1, decision: 'approve', note: 'This stale notice must not enter resident history.' },
  });
  assert.equal(staleApproval.status, 409);
  assert.equal(staleApproval.json.error, 'program_notice_decision_changed');
});

async function reviewedNotice(app, view, { kind = 'denial', deadline = true, checkedParts } = {}) {
  const path = `/api/program-cases/${view.id}/notices`;
  const created = await app.call(path, { method: 'POST', body: { version: view.version, kind, title: 'Test notice',
    body: 'This notice explains one recorded decision.',
    ...(deadline ? { appealDeadlineOn: '2026-12-06', deadlineSource } : {}) } });
  assert.equal(created.status, 201, created.text);
  const submitted = await app.call(`${path}/${created.json.id}/submit`, { method: 'POST', body: { revision: 1 } });
  assert.equal(submitted.status, 200, submitted.text);
  const { cookie } = await app.signIn('worker', TEST_PASSWORD);
  const review = (body) => app.call(`${path}/${created.json.id}/review`, { method: 'POST', as: cookie,
    body: { revision: 1, note: 'The reviewer read the whole notice.', ...body } });
  return { id: created.json.id, checklist: submitted.json.revisions[0].checklist, review,
    approve: () => review({ decision: 'approve', checkedParts: checkedParts ?? partIds(submitted.json) }) };
}

test('a notice cannot be approved until the reviewer has checked every required part', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const view = await createDecidedCase(app);
  const author = await app.call(`/api/program-cases/${view.id}`);
  assert.ok(author.json.noticeChecklist.parts.some(({ id }) => id === 'reasons'), 'the author sees the list before writing');
  const notice = await reviewedNotice(app, view, { deadline: false });
  const all = notice.checklist.parts.map(({ id }) => id);
  assert.equal(all.at(-1), 'no-appeal-date', 'a denial with no appeal date adds a part to check');

  for (const checkedParts of [undefined, [], all.slice(0, -1), 'reasons']) {
    const refused = await notice.review({ decision: 'approve', checkedParts });
    assert.equal(refused.status, 409, refused.text);
    assert.equal(refused.json.error, 'program_notice_parts_unchecked');
    assert.match(refused.json.message, /No appeal date is recorded/);
  }
  assert.equal((await notice.review({ decision: 'approve', checkedParts: [...all, 'made-up-part'] })).status, 400);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM program_case_notice_deliveries').get().count, 0);

  const approved = await notice.approve();
  assert.equal(approved.status, 200, approved.text);
  assert.deepEqual(approved.json.revisions[0].checkedParts, notice.checklist.parts, 'the words the reviewer saw are kept');
  const { details_json: details } = app.db.prepare("SELECT details_json FROM audit_log WHERE event='program.notice_approved'").get();
  assert.deepEqual(JSON.parse(details).checkedParts, all);

  const issue = await app.call(`/api/program-cases/${view.id}/access-code`, { method: 'POST', body: {} });
  const resident = await app.personSignIn(issue.json.personId, issue.json.code);
  const seen = await app.call(`/api/person/program-cases/${view.id}`, { as: resident.cookie });
  assert.equal(/checkedParts|checklist/i.test(JSON.stringify(seen.json.notices)), false, 'the checklist is for staff');
  assert.equal(seen.json.noticeChecklist, undefined);
});

test('a rejected notice needs no checked parts', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const notice = await reviewedNotice(app, await createDecidedCase(app));
  const rejected = await notice.review({ decision: 'reject' });
  assert.equal(rejected.status, 200, rejected.text);
  assert.equal(rejected.json.revisions[0].status, 'rejected');
});

test('only someone who already had benefits is asked whether they should continue, and staff see the answer', async (t) => {
  const app = await startTestServer();
  t.after(() => app.close());
  const residentOf = async (id) => {
    const issue = await app.call(`/api/program-cases/${id}/access-code`, { method: 'POST', body: {} });
    return (await app.personSignIn(issue.json.personId, issue.json.code)).cookie;
  };
  const appealFor = async ({ earlierDecision, answer }) => {
    const view = await createDecidedCase(app);
    if (earlierDecision) {
      // The case's first decision comes before the denial that the notice is about.
      app.db.prepare('UPDATE program_case_decisions SET rowid=rowid+1000 WHERE case_id=?').run(view.id);
      app.db.prepare(`INSERT INTO program_case_decisions(rowid,id,case_id,agency_id,decision_json,created_at) VALUES(
        (SELECT rowid-500 FROM program_case_decisions WHERE case_id=?),?,?,'synthetic-demo',?,'2026-01-05T15:00:00.000Z')`)
        .run(view.id, randomUUID(), view.id, JSON.stringify({ decision: earlierDecision }));
    }
    const notice = await reviewedNotice(app, view);
    assert.equal((await notice.approve()).status, 200);
    const cookie = await residentOf(view.id);
    const path = `/api/person/program-cases/${view.id}`;
    const seen = await app.call(path, { as: cookie });
    const [shown] = seen.json.notices;
    const filed = await app.call(`${path}/notices/${notice.id}/appeal`, { method: 'POST', as: cookie, body: {
      revisionId: shown.revisions[0].revisionId, statement: 'Please check the income used in this decision.',
      ...(answer === undefined ? {} : { continueBenefits: answer }) } });
    const staffView = await app.call(`/api/program-cases/${view.id}`);
    return { question: shown.continuedBenefits, filed, staff: staffView.json.appeals[0] };
  };

  const first = await appealFor({});
  assert.equal(first.question, undefined, 'a first application has no benefits to continue');
  assert.equal(first.filed.status, 201, first.filed.text);
  assert.equal(first.staff.continuedBenefits, undefined);
  assert.equal((await appealFor({ answer: 'yes' })).filed.status, 400);
  assert.equal((await appealFor({ earlierDecision: 'deny' })).question, undefined);

  const asked = await appealFor({ earlierDecision: 'approve', answer: 'yes' });
  assert.equal(asked.question.question, 'Do you want your Medicaid to continue during the review?');
  assert.equal(asked.filed.status, 201, asked.filed.text);
  assert.deepEqual(asked.filed.json.continuedBenefits, { question: asked.question.question, answer: 'yes' });
  assert.equal(asked.staff.continuedBenefits.answer, 'yes');
  assert.equal(asked.staff.continuedBenefits.citation, '42 CFR 431.230 and 431.231');
  assert.deepEqual(asked.staff.evidenceSnapshot.continuedBenefits, asked.staff.continuedBenefits, 'the answer is in the saved evidence');
  assert.equal(asked.staff.evidenceSnapshotReproducible, true);

  assert.equal((await appealFor({ earlierDecision: 'approve', answer: 'maybe' })).filed.status, 400);
  const blank = await appealFor({ earlierDecision: 'approve' });
  assert.equal(blank.staff.continuedBenefits.answer, 'not_answered');
  assert.equal(blank.staff.continuedBenefits.countsAsYes, false);
});
