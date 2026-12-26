import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { sameCode } from '../src/identifiers/codeIdentity.js';
import { evidenceHash } from '../src/rules/partnerEvaluationSnapshot.js';
import { startTestServer } from './helpers/startTestServer.js';

const route = '/api/resident/benefit-interview';
const pa = 'pennsylvania-demo.localhost';
const ca = 'california-demo.localhost';
const owner = 'user_TestInterviewOwner';
const other = 'user_TestOtherResident';
const answers = {
  firstName: 'Example', lastName: 'Resident', county: 'Philadelphia', city: 'Philadelphia',
  householdSize: '3', children: '1', employmentStatus: 'Employed', grossMonthlyIncome: '1200',
  monthlyRent: '750', snapExpeditedLiquidResources: '100', tanfWorkActivity: 'Working',
  currentHealthInsurance: 'No', childCoverageNeeded: 'Yes',
};

function residentRequest(app, identity = owner, host = pa) {
  return (path, method = 'GET', body) => app.call(path, {
    method, body, anonymous: true, headers: { host, 'x-test-clerk-user': identity },
  });
}

async function start(t, options = {}) {
  const app = await startTestServer({ multiAgency: true, signedIn: false, rateLimits: { signInsPerMinute: 100 }, ...options });
  app.server.prependListener('request', (request) => {
    if (request.headers['x-test-clerk-user']) request.staffClerkId = request.headers['x-test-clerk-user'];
  });
  t.after(() => app.close());
  return app;
}

function assertOK(response, status = 200) {
  assert.equal(response.status, status, response.text);
  return response.json;
}

const sign = (version) => ({ version, typedSignature: 'Example Resident', confirmed: true });

test('resident can resume and sign a Pennsylvania interview; retry does not duplicate filed program cases', async (t) => {
  let instant = new Date('2026-11-06T15:00:00Z');
  const app = await start(t, { clock: () => instant });
  const resident = residentRequest(app);
  const neighbor = residentRequest(app, other);
  const california = residentRequest(app, owner, ca);
  const db = app.agencyDbs.get('synthetic-alt');
  assert.equal((await app.call(route, { anonymous: true, headers: { host: pa } })).status, 401);
  assert.equal((await resident(route, 'POST', {})).status, 403);
  for (const request of [resident, neighbor, california]) assertOK(await request('/api/resident/account', 'POST', {}), 201);
  const options = assertOK(await resident(route));
  assert.deepEqual(options.availablePrograms.map((item) => item.code), ['SNAP', 'TANF', 'LIHEAP', 'CHIP', 'CCDF']);
  assert.deepEqual(assertOK(await california(route)).availablePrograms.map((item) => item.name),
    ['CalFresh food assistance', 'CalWORKs cash assistance', 'Home energy assistance (LIHEAP)', 'Child-care assistance']);
  const { interview: draft } = assertOK(await resident(route, 'POST', {}));
  assert.equal(assertOK(await resident(route, 'POST', {})).interview.id, draft.id);
  const draftUrl = `${route}/${draft.id}`;
  const save = { version: draft.version, step: 7, answers, programs: ['CHIP', 'SNAP', 'TANF'], identityProofCaseId: null };
  assert.equal((await resident(draftUrl, 'PUT', { ...save, programs: ['VITA'] })).status, 400);
  assert.equal((await resident(draftUrl, 'PUT', { ...save, answers: { ...answers, ssn: '000000000' } })).status, 400);
  assert.equal((await neighbor(draftUrl, 'PUT', save)).status, 404);
  assert.equal((await california(draftUrl, 'PUT', { ...save, programs: ['SNAP'] })).status, 404);
  assert.deepEqual(assertOK(await resident(draftUrl, 'PUT', save)).interview.answers, answers);
  assert.equal((await resident(draftUrl, 'PUT', save)).status, 409);
  const resumed = assertOK(await resident(route)).interview;
  assert.equal(resumed.step, 7);
  assert.equal(assertOK(await neighbor(route)).interview, null);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_cases').get().count, 0);
  assert.equal((await resident(`${draftUrl}/submit`, 'POST', { ...sign(resumed.version), confirmed: false })).status, 400);
  assert.equal((await resident(`${draftUrl}/submit`, 'POST', { ...sign(resumed.version), typedSignature: 'Wrong Name' })).status, 400);

  const results = await Promise.all(Array.from({ length: 5 }, () => resident(`${draftUrl}/submit`, 'POST', sign(resumed.version))));
  const receipt = assertOK(results[0]).interview.receipt;
  assert.equal(receipt.authorityReceipt, false);
  assert.equal(receipt.kind, 'local-test-application');
  assert.equal(receipt.cases.length, 3);
  for (const result of results) assert.deepEqual(assertOK(result).interview.receipt, receipt);
  assert.deepEqual(assertOK(await resident(route)).interview.receipt, receipt);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_case_filings').get().count, 3);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_case_submissions').get().count, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM resident_case_links').get().count, 3);
  assert.deepEqual(db.prepare('SELECT proof_method AS proofMethod FROM resident_case_links ORDER BY id').all()
    .map(({ proofMethod }) => proofMethod), ['signed_filing', 'signed_filing', 'signed_filing']);
  assert.deepEqual(assertOK(await resident(route)).verifiedIdentities, [],
    'a signed filing alone does not prove identity reuse');
  const filedCases = db.prepare(`SELECT id,person_id,program_code,jurisdiction_code FROM program_cases
    WHERE id IN (${receipt.cases.map(() => '?').join(',')})`).all(...receipt.cases.map(({ id }) => id));
  const snapCase = filedCases.find(({ program_code }) => program_code === 'PA_SNAP');
  assert.ok(snapCase);
  const matchingProgram = options.availablePrograms.find(({ programCode, jurisdictionCode }) =>
    sameCode(programCode, snapCase.program_code) && sameCode(jurisdictionCode, snapCase.jurisdiction_code));
  assert.ok(matchingProgram);
  assert.equal(new Set(filedCases.map(({ person_id }) => person_id)).size, 1,
    'one resident filing keeps one person identity across its separate program cases');
  assert.equal(new Set(filedCases.map(({ program_code, jurisdiction_code }) =>
    `${program_code}:${jurisdiction_code}`)).size, 3);
  assert.deepEqual(assertOK(await resident(route)).interview.answers, {});
  assert.equal((await neighbor(`${draftUrl}/submit`, 'POST', sign(resumed.version))).status, 404);
  assert.equal((await california(`${draftUrl}/submit`, 'POST', sign(resumed.version))).status, 404);

  let staff = await app.signIn('tester', undefined, pa);
  assert.equal(staff.status, 200);
  const repeatDraft = assertOK(await resident(route, 'POST', {})).interview;
  const repeatUrl = `${route}/${repeatDraft.id}`;
  const repeatedAnswers = { ...answers, grossMonthlyIncome: '1800' };
  const repeatInput = {
    version: repeatDraft.version, step: 7, answers: repeatedAnswers,
    programs: [matchingProgram.code], identityProofCaseId: snapCase.id,
  };
  assert.equal((await resident(repeatUrl, 'PUT', repeatInput)).status, 409,
    'a signed filing alone cannot authorize identity reuse');
  const accessCode = assertOK(await app.call(`/api/admin/people/${snapCase.person_id}/access-code`, {
    method: 'POST', as: staff.cookie, headers: { host: pa },
  }), 201);
  const personSession = await app.personSignIn(accessCode.personId, accessCode.code, pa);
  const personCases = assertOK(await app.call('/api/person/program-cases', {
    as: personSession.cookie, headers: { host: pa },
  }));
  assert.equal(personCases.cases.length, 3,
    'one person session can access separate program cases without merging their records');
  for (const entry of receipt.cases) {
    const read = `/api/person/program-cases/${entry.id}`;
    assert.equal((await neighbor(read)).status, 401);
    assert.equal((await california(read)).status, 401);
    const detail = assertOK(await resident(read));
    assert.equal(detail.workflowState, 'filed');
    assert.equal(detail.decision, null);
    assert.equal(detail.filings[0].receiptId, entry.receiptId);
    assert.equal(detail.residentInterview.signedName, 'Example Resident');
    const keys = detail.residentInterview.answers.map(({ key }) => key);
    assert.equal(keys.includes('snapExpeditedLiquidResources'), detail.programCode === 'PA_SNAP');
    assert.equal(keys.includes('currentHealthInsurance'), detail.programCode === 'PA_CHIP');
    if (detail.programCode === 'PA_SNAP') assert.equal(detail.facts.monthlyGrossIncome, 1200);
    assert.equal((await resident(`/api/program-cases/${entry.id}`)).status, 401);
    const staffDetail = assertOK(await app.call(`/api/program-cases/${entry.id}`, { as: staff.cookie, headers: { host: pa } }));
    assert.deepEqual(staffDetail.residentInterview, detail.residentInterview);
  }
  assert.equal(assertOK(await resident('/api/resident/workspace')).applications.length, 3);
  assert.equal(verifyAuditLog(db).ok, true);

  const secondAccessCode = assertOK(await app.call(`/api/admin/people/${snapCase.person_id}/access-code`, {
    method: 'POST', as: staff.cookie, headers: { host: pa },
  }), 201);
  assert.equal(assertOK(await resident('/api/resident/links', 'POST', {
    kind: 'program-case', caseId: snapCase.id, personId: snapCase.person_id, code: secondAccessCode.code,
  }), 201).link.id, snapCase.id);
  const identityOptions = assertOK(await resident(route)).verifiedIdentities;
  assert.equal(identityOptions.length, 1);
  const identityProofCase = db.prepare('SELECT reference,jurisdiction_code AS jurisdictionCode FROM program_cases WHERE id=?')
    .get(snapCase.id);
  assert.deepEqual(identityOptions[0].cases.map(({ reference, jurisdictionCode }) => ({ reference, jurisdictionCode })),
    [{ reference: identityProofCase.reference, jurisdictionCode: identityProofCase.jurisdictionCode }]);
  assert.equal(Object.hasOwn(identityOptions[0], 'personId'), false);

  const originalDecision = { decision: 'deny', note: 'A prior decision stays in the case history.', at: instant.toISOString() };
  const agencyId = db.prepare('SELECT agency_id AS agencyId FROM program_cases WHERE id=?').get(snapCase.id).agencyId;
  db.prepare(`UPDATE program_cases SET state='decided',decision_json=?,version=version+1 WHERE id=?`)
    .run(JSON.stringify(originalDecision), snapCase.id);
  db.prepare(`INSERT INTO program_case_decisions(id,case_id,agency_id,decision_json,created_at)
    VALUES('prior-resident-test-decision',?,?,?,?)`)
    .run(snapCase.id, agencyId, JSON.stringify(originalDecision), originalDecision.at);

  instant = new Date('2026-11-07T15:00:00Z');
  staff = await app.signIn('tester', undefined, pa);
  assert.equal(staff.status, 200);
  db.prepare('UPDATE program_cases SET program_code=lower(program_code),jurisdiction_code=lower(jurisdiction_code) WHERE id=?')
    .run(snapCase.id);
  const repeatReady = assertOK(await resident(repeatUrl, 'PUT', repeatInput)).interview;
  const repeatedReceipt = assertOK(await resident(`${repeatUrl}/submit`, 'POST', sign(repeatReady.version))).interview.receipt;
  assert.equal(repeatedReceipt.cases[0].id, snapCase.id);
  assert.equal(repeatedReceipt.cases[0].reused, true);
  assert.deepEqual(assertOK(await resident(`${repeatUrl}/submit`, 'POST', sign(repeatReady.version))).interview.receipt,
    repeatedReceipt, 'a retry returns the same filing receipt without appending another filing');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_cases').get().count, 3,
    'a repeat filing uses the existing program and jurisdiction case');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_case_filings WHERE case_id=?').get(snapCase.id).count, 2,
    'each filing remains separately recorded');
  assert.deepEqual(db.prepare(`SELECT json_extract(snapshot_json,'$.policyDate') AS policyDate
    FROM program_case_filings WHERE case_id=? ORDER BY rowid`).all(snapCase.id).map(({ policyDate }) => policyDate),
  ['2026-11-06', '2026-11-07'], 'prior and current policy dates remain attached to their filing snapshots');
  const reopened = assertOK(await app.call(`/api/program-cases/${snapCase.id}`, {
    as: staff.cookie, headers: { host: pa },
  }));
  assert.equal(reopened.workflowState, 'filed');
  assert.equal(reopened.state, 'provided');
  assert.equal(reopened.policyDate, '2026-11-07', 'the case uses the new filing date');
  assert.equal(reopened.decision, null, 'the old decision is no longer current');
  assert.equal(reopened.decisions.length, 1, 'the old decision remains in the history');
  assert.equal(reopened.facts.monthlyGrossIncome, 1800);
  const reportedIncome = reopened.informationOnFile.facts.find(({ name }) => name === 'monthlyGrossIncome');
  assert.equal(reportedIncome.status, 'reported');
  assert.equal(reportedIncome.source, 'applicant');
  assert.equal(reopened.informationOnFile.facts.some(({ name }) => /GrossLimit$/.test(name)), false, 'income limits are not asked of a household');
  assert.deepEqual(reopened.residentInterview.answers.find(({ key }) => key === 'grossMonthlyIncome').value, '1800');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM resident_case_links WHERE case_key=? AND disabled_at IS NULL')
    .get(snapCase.id).count, 1, 'reusing an existing case does not duplicate its resident link');

  const requested = await app.call(`/api/program-cases/${snapCase.id}/information-requests`, {
    method: 'POST', as: staff.cookie, headers: { host: pa },
    body: { version: reopened.version, items: ['Confirm the current household income.'], dueOn: null, responsibleParty: 'applicant' },
  });
  assert.equal(requested.status, 201, requested.text);
  const pendingRepeatDraft = assertOK(await resident(route, 'POST', {})).interview;
  const pendingRepeatUrl = `${route}/${pendingRepeatDraft.id}`;
  const pendingReady = assertOK(await resident(pendingRepeatUrl, 'PUT', {
    version: pendingRepeatDraft.version, step: 7, answers: { ...answers, grossMonthlyIncome: '2000' },
    programs: [matchingProgram.code], identityProofCaseId: snapCase.id,
  })).interview;
  const pendingReceipt = assertOK(await resident(`${pendingRepeatUrl}/submit`, 'POST', sign(pendingReady.version))).interview.receipt;
  assert.equal(pendingReceipt.cases[0].id, snapCase.id);
  assert.equal(pendingReceipt.cases[0].reused, true);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_case_filings WHERE case_id=?').get(snapCase.id).count, 3);
  const pendingReopened = assertOK(await app.call(`/api/program-cases/${snapCase.id}`, {
    as: staff.cookie, headers: { host: pa },
  }));
  assert.equal(pendingReopened.workflowState, 'awaiting_information',
    'a new filing does not silently answer an open information request');
  assert.equal(pendingReopened.informationRequests[0].status, 'open');
  assert.equal(pendingReopened.facts.monthlyGrossIncome, 2000);
  assert.equal(pendingReopened.decisions.length, 1);

  const nextDraft = assertOK(await resident(route, 'POST', {})).interview;
  const nextDraftUrl = `${route}/${nextDraft.id}`;
  const reuse = { version: nextDraft.version, step: 7, answers, programs: ['LIHEAP'], identityProofCaseId: snapCase.id };
  const neighborDraft = assertOK(await neighbor(route, 'POST', {})).interview;
  assert.equal((await neighbor(`${route}/${neighborDraft.id}`, 'PUT', { ...reuse, version: neighborDraft.version })).status, 409,
    'a different membership cannot reuse a case identity');
  const californiaDraft = assertOK(await california(route, 'POST', {})).interview;
  assert.equal((await california(`${route}/${californiaDraft.id}`, 'PUT', {
    ...reuse, version: californiaDraft.version, programs: ['SNAP'],
  })).status, 409, 'a verified person identity cannot cross agency databases');

  const readyToReuse = assertOK(await resident(nextDraftUrl, 'PUT', reuse)).interview;
  assert.equal(readyToReuse.identityProofCaseId, snapCase.id);
  assert.equal(assertOK(await resident('/api/resident/links/program-case/' + encodeURIComponent(snapCase.id), 'DELETE')).unlinked, true);
  const beforeStaleSubmit = db.prepare('SELECT COUNT(*) AS count FROM program_cases').get().count;
  const staleSubmit = await resident(`${nextDraftUrl}/submit`, 'POST', sign(readyToReuse.version));
  assert.equal(staleSubmit.status, 409);
  assert.equal(staleSubmit.json.error, 'benefit_interview_identity_unverified');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_cases').get().count, beforeStaleSubmit,
    'a removed proof link cannot be used during submission');

  const refreshedCode = assertOK(await app.call(`/api/admin/people/${snapCase.person_id}/access-code`, {
    method: 'POST', as: staff.cookie, headers: { host: pa },
  }), 201);
  assert.equal(assertOK(await resident('/api/resident/links', 'POST', {
    kind: 'program-case', caseId: snapCase.id, personId: snapCase.person_id, code: refreshedCode.code,
  }), 201).link.id, snapCase.id);
  const reused = assertOK(await resident(`${nextDraftUrl}/submit`, 'POST', sign(readyToReuse.version))).interview;
  assert.equal(reused.receipt.cases.length, 1);
  const reusedCase = db.prepare('SELECT person_id AS personId,program_code AS programCode FROM program_cases WHERE id=?')
    .get(reused.receipt.cases[0].id);
  assert.equal(reusedCase.personId, snapCase.person_id);
  assert.notEqual(reusedCase.programCode, snapCase.program_code);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('failed second program filing rolls back all California cases and leaves a retryable draft', async (t) => {
  const app = await start(t);
  const resident = residentRequest(app, owner, ca);
  const db = app.agencyDbs.get('california-demo');
  assertOK(await resident('/api/resident/account', 'POST', {}), 201);
  const { interview: draft } = assertOK(await resident(route, 'POST', {}));
  const url = `${route}/${draft.id}`;
  const { interview: ready } = assertOK(await resident(url, 'PUT', {
      version: draft.version, step: 7, answers: { ...answers, county: 'Los Angeles' }, programs: ['SNAP', 'TANF'],
    identityProofCaseId: null,
  }));
  db.exec(`CREATE TEMP TRIGGER fail_second_program BEFORE INSERT ON program_cases
    WHEN NEW.program_code='ca_tanf' BEGIN SELECT RAISE(ABORT, 'test second program failure'); END`);
  assert.equal((await resident(`${url}/submit`, 'POST', sign(ready.version))).status, 500);
  for (const table of ['program_cases', 'program_case_filings', 'resident_case_links']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count, 0, table);
  }
  assert.deepEqual(assertOK(await resident(route)).interview, ready);
  db.exec('DROP TRIGGER fail_second_program');
  const { interview } = assertOK(await resident(`${url}/submit`, 'POST', sign(ready.version)));
  assert.deepEqual(interview.receipt.cases.map(({ program }) => program), ['CalFresh food assistance', 'CalWORKs cash assistance']);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('each new SNAP interview files and reviews against its own exact, immutable dated references', async (t) => {
  let instant = '2026-11-21T16:00:00Z';
  const app = await start(t, {
    clock: () => new Date(instant),
    jurisdictionIncomeSources: JSON.parse(readFileSync(new URL('../config/jurisdiction-snap-sources.json', import.meta.url))),
  });
  const scenarios = [
    ['delaware-demo', 'DE', 'de-snap-categorical-fy2027', 18768, true, 'Delaware Department', 18, 12197, 3608],
    ['district-of-columbia-demo', 'DC', 'dc-snap-categorical-fy2027', 3608, true, 'DC Department', 2, 2345, 3608],
    ['virginia-demo', 'VA', 'va-snap-categorical-fy2027', 3608, true, 'Virginia Department', 2, 2345, 3608],
    ['washington-demo', 'WA', 'wa-basic-food-categorical-2026-apr', 3607, false, 'Washington State Department', 2, 2345, 3607],
    ['oregon-demo', 'OR', 'or-snap-income-2026-mar', 3607, false, 'Oregon Department', 2, 2345, 3607],
  ];
  const filedCases = [];
  for (const [agency, state, policyId, exactLimit, met, authority, householdSize, federalLimit, correctedLimit] of scenarios) {
    const host = `${agency}.localhost`;
    const resident = residentRequest(app, owner, host);
    const secondResident = residentRequest(app, other, host);
    for (const request of [resident, secondResident]) assertOK(await request('/api/resident/account', 'POST', {}), 201);
    const config = assertOK(await resident(route));
    assert.equal(config.stateCode, state);
    assert.ok(config.availablePrograms.some(({ code }) => code === 'SNAP'));
    assert.ok(config.availablePrograms[0].authority.name.startsWith(authority));
    const draft = assertOK(await resident(route, 'POST', {})).interview;
    const url = `${route}/${draft.id}`;
    const ready = assertOK(await resident(url, 'PUT', {
      version: draft.version, step: 7, programs: ['SNAP'], answers: { ...answers, county: 'Test County',
        city: 'Test Town', householdSize: String(householdSize), grossMonthlyIncome: '3608' }, identityProofCaseId: null,
    })).interview;
    assert.deepEqual(assertOK(await resident(route)).interview, ready);
    assert.equal(assertOK(await secondResident(route)).interview, null);
    const db = app.agencyDbs.get(agency);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_case_filings').get().count, 0);
    const { receipt } = assertOK(await resident(`${url}/submit`, 'POST', sign(ready.version))).interview;
    assert.equal(receipt.authorityReceipt, false);
    const [{ id }] = receipt.cases;
    filedCases.push({ agency, id, receipt, url, version: ready.version });
    const detail = `/api/person/program-cases/${id}`;
    const personCase = assertOK(await resident(detail));
    assert.equal(personCase.intakePolicy.jurisdiction.id, policyId);
    assert.equal(personCase.intakePolicy.federal.id, 'snap-fy2027-48-states-dc');
    assert.deepEqual(personCase.intakePolicy.parameters,
      { federalSnapGrossLimit: federalLimit, jurisdictionSnapGrossLimit: exactLimit });
    assert.equal((await secondResident(detail)).status, 401);
    const otherAgency = scenarios.find(([otherId]) => otherId !== agency)[0];
    const otherHost = `${otherAgency}.localhost`;
    const localCookie = (await app.signIn('worker', undefined, host)).cookie;
    const otherCookie = (await app.signIn('worker', undefined, otherHost)).cookie;
    const base = `/api/program-cases/${id}`;
    assert.equal((await app.call(base, { as: otherCookie, headers: { host: otherHost } })).status, 404);
    assert.equal((await resident(base)).status, 401);
    const staffCall = (suffix = '', method = 'GET', body) => app.call(base + suffix, {
      method, body, as: localCookie, headers: { host },
    });
    const filed = assertOK(await staffCall());
    assert.equal(filed.programCode, `${state.toLowerCase()}_snap`);
    assert.deepEqual(filed.residentInterview, personCase.residentInterview);
    assert.equal(filed.intakePolicy.packageHash, filed.package.hash);
    assert.equal(filed.intakePolicy.federal.hash, db.prepare(`SELECT reference_hash FROM federal_snap_screening_reference_versions
      WHERE id=? ORDER BY sequence DESC LIMIT 1`).get(filed.intakePolicy.federal.id).reference_hash);
    assert.equal(filed.intakePolicy.jurisdiction.hash, db.prepare('SELECT snapshot_hash FROM jurisdiction_income_sources WHERE agency_id=? AND snapshot_id=?')
      .get(agency, policyId).snapshot_hash);
    assert.equal(filed.intakePolicy.ruleSetHash, evidenceHash(filed.intakePolicy.ruleSet));
    assert.equal(filed.intakePolicy.ruleSet.stateCodes.includes(state), true);
    assert.equal((await staffCall('/facts', 'PUT', {
      version: filed.version, facts: { ...filed.facts, jurisdictionSnapGrossLimit: 9999 },
    })).status, 409);
    const completedFacts = assertOK(await staffCall('/facts', 'PUT', { version: filed.version, facts: {
      ...filed.facts, householdSize: 2, earnedIncome: 3608, unearnedIncome: 0, dependentCare: 0,
      medicalExpenses: 0, shelterCosts: 0, hasElderlyOrDisabledMember: false,
      categoricallyEligible: false, initialMonth: false,
    } }));
    assert.deepEqual({
      federalSnapGrossLimit: completedFacts.facts.federalSnapGrossLimit,
      jurisdictionSnapGrossLimit: completedFacts.facts.jurisdictionSnapGrossLimit,
    }, { federalSnapGrossLimit: 2345, jurisdictionSnapGrossLimit: correctedLimit });
    const reviewed = assertOK(await staffCall('/evaluate', 'POST', { version: completedFacts.version }));
    assert.equal(reviewed.workflowState, 'under_review');
    assert.deepEqual(reviewed.history[0].ruleChecks.map(({ met: match }) => match), [false, met]);
    assert.equal(reviewed.history[0].solver.uniqueness, 'unsat');
    assert.equal(reviewed.history[0].snapCalculation.outcome, 'not_eligible_gross');
    assert.equal(reviewed.history[0].snapSolver.uniqueness, 'unsat');
    assert.ok(reviewed.history[0].snapSolver.proof);
    assert.equal(reviewed.history[0].inputSnapshot.intakePolicy.householdSize, 2);
    assert.deepEqual(reviewed.history[0].inputSnapshot.intakePolicy.parameters, {
      federalSnapGrossLimit: 2345, jurisdictionSnapGrossLimit: correctedLimit,
    });
    assert.equal(reviewed.history[0].inputSnapshot.intakePolicy.federal.hash, filed.intakePolicy.federal.hash);
    assert.equal(reviewed.history[0].inputSnapshot.intakePolicy.jurisdiction.hash, filed.intakePolicy.jurisdiction.hash);
    assert.equal(reviewed.history[0].completeEligibilityDetermination, false);
    assert.equal(reviewed.history[0].llmStatus, 'disabled');
    assert.equal((await staffCall('/decision', 'POST', {
      version: reviewed.version, decision: 'approve', note: 'No official determination', manualRulesReviewed: true,
    })).status, 409);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_case_submissions').get().count, 0);
    if (state === 'WA') {
      const pending = assertOK(await staffCall('/information-requests', 'POST', {
        version: reviewed.version, items: ['Confirm gross income before deductions.'], responsibleParty: 'applicant', dueOn: null,
      }), 201);
      assert.equal((await staffCall('/evaluate', 'POST', { version: pending.version })).status, 409);
      const requestId = pending.informationRequests[0].id;
      const response = assertOK(await resident(`${detail}/information-requests/${requestId}/response`, 'POST', {
        version: pending.version, note: 'The fictional gross amount was reported before deductions.',
      }));
      assert.equal(response.informationRequests[0].status, 'responded');
      assert.equal(assertOK(await staffCall('/evaluate', 'POST', { version: response.version })).workflowState, 'under_review');
    }
    assert.equal(verifyAuditLog(db).ok, true);
  }
  const approvalIdentity = 'user_TestBenefitApproval';
  const approvalResident = residentRequest(app, approvalIdentity, 'delaware-demo.localhost');
  assertOK(await approvalResident('/api/resident/account', 'POST', {}), 201);
  const approvalDraft = assertOK(await approvalResident(route, 'POST', {})).interview;
  const approvalReady = assertOK(await approvalResident(`${route}/${approvalDraft.id}`, 'PUT', {
    version: approvalDraft.version, step: 7, programs: ['SNAP'],
    answers: { ...answers, county: 'Test County', city: 'Test Town', householdSize: '2', grossMonthlyIncome: '1000' },
    identityProofCaseId: null,
  })).interview;
  const approvalReceipt = assertOK(await approvalResident(`${route}/${approvalDraft.id}/submit`, 'POST', sign(approvalReady.version))).interview.receipt;
  const approvalCaseId = approvalReceipt.cases[0].id;
  const approvalHost = 'delaware-demo.localhost';
  const approvalStaff = (await app.signIn('worker', undefined, approvalHost)).cookie;
  const approvalPath = `/api/program-cases/${approvalCaseId}`;
  const approvalCall = (suffix = '', method = 'GET', body) => app.call(approvalPath + suffix, {
    method, body, as: approvalStaff, headers: { host: approvalHost },
  });
  const approvalFiled = assertOK(await approvalCall());
  const approvalFacts = assertOK(await approvalCall('/facts', 'PUT', { version: approvalFiled.version, facts: {
    ...approvalFiled.facts, householdSize: 2, earnedIncome: 1000, unearnedIncome: 0, dependentCare: 0,
    medicalExpenses: 0, shelterCosts: 0, hasElderlyOrDisabledMember: false,
    categoricallyEligible: false, initialMonth: false,
  } }));
  const approvalEvaluated = assertOK(await approvalCall('/evaluate', 'POST', { version: approvalFacts.version }));
  assert.equal(approvalEvaluated.history[0].snapCalculation.eligible, true);
  assert.equal(approvalEvaluated.history[0].completeEligibilityDetermination, false);
  assert.equal((await approvalCall('/decision', 'POST', {
    version: approvalEvaluated.version, decision: 'approve', note: 'Calculation reviewed; manual review was not acknowledged.',
    manualRulesReviewed: false,
  })).status, 409);
  const approved = assertOK(await approvalCall('/decision', 'POST', {
    version: approvalEvaluated.version, decision: 'approve',
    note: 'Staff reviewed the calculation, evidence, and other SNAP requirements.',
    manualRulesReviewed: true,
  }));
  assert.equal(approved.decision.monthlyBenefit, approvalEvaluated.history[0].snapCalculation.benefit);
  assert.equal(approved.state, 'decided');
  const oregon = residentRequest(app, owner, 'oregon-demo.localhost');
  const { id, url, version, receipt } = filedCases.at(-1);
  // This is still February 28 in Oregon, though March 1 UTC and in Delaware.
  instant = '2027-03-01T06:00:00Z';
  assert.ok(assertOK(await oregon(route)).availablePrograms.some(({ code }) => code === 'SNAP'));
  const otherOregon = residentRequest(app, other, 'oregon-demo.localhost');
  const orphan = assertOK(await otherOregon(route, 'POST', {})).interview;
  const saved = assertOK(await otherOregon(`${route}/${orphan.id}`, 'PUT', {
    version: orphan.version, step: 7, programs: ['SNAP'], answers, identityProofCaseId: null,
  })).interview;
  instant = '2027-03-01T08:00:00Z';
  const afterExpiry = assertOK(await oregon(route));
  assert.equal(afterExpiry.availablePrograms.some(({ code }) => code === 'SNAP'), false);
  assert.ok(afterExpiry.unavailablePrograms.some(({ programCode }) => programCode === 'SNAP'));
  assert.deepEqual(afterExpiry.interview.receipt, receipt);
  assert.deepEqual(assertOK(await oregon(`${url}/submit`, 'POST', sign(version))).interview.receipt, receipt);
  assert.equal(assertOK(await oregon(`/api/person/program-cases/${id}`)).intakePolicy.jurisdiction.id, 'or-snap-income-2026-mar');
  assert.equal((await oregon(route, 'POST', {})).status, 200,
    'missing SNAP references must not disable other programs');
  assert.deepEqual(assertOK(await otherOregon(route)).interview, saved);
  const expiredSubmit = await otherOregon(`${route}/${orphan.id}/submit`, 'POST', sign(saved.version));
  assert.equal(expiredSubmit.status, 409);
  assert.equal(expiredSubmit.json.error, 'benefit_interview_policy_unavailable');
});
