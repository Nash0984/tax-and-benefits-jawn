import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { loadRuleSets } from '../src/calculation/snapRules.js';
import { createJawnVitaReferralSender } from '../src/referrals/jawnVitaReferralSender.js';
import { createJawnIeeReferralReceiver } from '../src/referrals/jawnIeeReferralReceiver.js';
import { NOTICE_VERSION, VALIDITY_MS, signedReferral } from '../src/referrals/vitaReferralContract.js';
import { createFederalSnapScreeningReferenceStore } from '../src/rules/snapScreeningReferenceStore.js';
import { startTestServer } from './helpers/startTestServer.js';

const root = '/api/resident/vita-screening';
const start = Date.parse('2026-11-06T15:00:00Z');
const grant = { noticeVersion: NOTICE_VERSION, confirmed: true };
const action = (consent, verb) => `${root}/consent/${consent.id}/${verb}`;
const reference = JSON.parse(readFileSync(new URL('../config/jurisdiction-snap-sources.json', import.meta.url)));
const practiceReturn = JSON.parse(readFileSync(new URL('./fixtures/vita-practice-return.json', import.meta.url)));

function seedPracticeReturn(db, tenantId) {
  db.prepare('INSERT INTO vita_test_returns (tenant_id,tax_year,annual_income,household_size,children) VALUES (?,?,?,?,?)')
    .run(tenantId, practiceReturn.taxYear, practiceReturn.annualIncome, practiceReturn.householdSize, practiceReturn.children);
}

function expect(response, status) {
  assert.equal(response.status, status, response.text);
  return response.json;
}

async function setup(t, { seedPracticeRecords = true } = {}) {
  let time = start;
  const federalDb = openDatabase(':memory:');
  const sourceDbs = new Map();
  const configuration = {
    multiAgency: true, staffAuthMode: 'clerk', signedIn: false, clock: () => new Date(time),
    rateLimits: { signInsPerMinute: 500, publicPostsPerMinute: 500 }, seedInvitationSender: false,
    jurisdictionIncomeSources: reference,
    vitaScreening: {
      readFederal: createFederalSnapScreeningReferenceStore(federalDb, loadRuleSets(fileURLToPath(new URL('../rules/', import.meta.url)))),
    },
    vitaStoreForAgency(agency) {
      const vitaSourceDb = openDatabase(':memory:');
      sourceDbs.set(agency, vitaSourceDb);
      return { vitaSourceDb, vitaBoundaryKey: randomBytes(32) };
    },
  };
  t.after(() => {
    federalDb.close();
    for (const db of sourceDbs.values()) db.close();
  });
  const app = await startTestServer(configuration);
  if (seedPracticeRecords) {
    for (const [agencyId, sourceDb] of sourceDbs) seedPracticeReturn(sourceDb, agencyId);
  }
  t.after(() => app.close());
  // Inject only the already-verified identity boundary for isolated API tests.
  // Real Clerk sign-in is checked independently in the resident browser check.
  app.server.prependListener('request', (request) => { request.staffClerkId = request.headers['x-test-user']; });
  const callAs = (tenant, identity = `user_${tenant.agencyId}_one`) => (path, method = 'GET', body, headers = {}) =>
    app.call(path, { method, body, anonymous: true, headers: { host: tenant.hostnames[0], 'x-test-user': identity, ...headers } });
  return { ...app, sourceDbs, federalDb, callAs, setTime: (value) => { time = value; } };
}

test('application startup does not load tax records into agency stores', async (t) => {
  const app = await setup(t, { seedPracticeRecords: false });
  for (const tenant of app.tenants) {
    const call = app.callAs(tenant);
    const sourceDb = app.sourceDbs.get(tenant.agencyId);
    expect(await call('/api/resident/account', 'POST', {}), 201);
    assert.equal(sourceDb.prepare('SELECT count(*) AS n FROM vita_test_returns').get().n, 0);
    assert.equal(expect(await call('/api/resident/vita-screening'), 200).notice, null);
    assert.equal(expect(await call('/api/vita/practice'), 200).taxRecordSourceAvailable, false);
    const unavailable = expect(await call('/api/vita/practice', 'POST', { mode: 'self' }), 409);
    assert.equal(unavailable.error, 'vita_source_unavailable');
  }
});

test('every configured test agency returns its dated jurisdiction comparison separately from the federal reference', async (t) => {
  const app = await setup(t);
  assert.equal(app.tenants.length, new Set(reference.snapshots.map((row) => row.stateCode)).size);
  for (const tenant of app.tenants) {
    const call = app.callAs(tenant);
    expect(await call('/api/resident/account', 'POST', {}), 201);
    assert.equal(expect(await call(root), 200).consent, null);
    const consent = expect(await call(`${root}/consent`, 'POST', grant), 200).consent;
    assert.equal(app.agencyDbs.get(tenant.agencyId).prepare('SELECT count(*) AS n FROM iee_vita_test_referrals').get().n, 0);
    const { result } = expect(await call(action(consent, 'screen'), 'POST', {}), 201);
    const { stateCode } = tenant.profile;
    const snap = result.opportunities.find(({ program }) => program === 'SNAP');
    assert.equal(result.kind, 'test-benefit-screening');
    assert.equal(result.jurisdictionCode, stateCode);
    assert.equal(result.policyDate, '2026-11-06');
    assert.equal(snap.federalReference.monthlyLimit, 2345);
    assert.equal(snap.federalReference.comparison, 'above');
    assert.equal(snap.jurisdictionReference.monthlyLimit,
      reference.snapshots.find((row) => row.stateCode === stateCode).grossMonthlyBySize[1]);
    assert.equal(snap.jurisdictionReference.comparison, 'at_or_below');
    assert.ok(result.opportunities.filter(({ program }) => program !== 'SNAP').every(({ availability }) => availability === 'unknown'));
    const db = app.agencyDbs.get(tenant.agencyId);
    for (const table of ['program_cases', 'program_case_filings', 'program_case_submissions']) {
      assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0);
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM iee_vita_test_referrals').get().n, 1);
    assert.equal(app.sourceDbs.get(tenant.agencyId).prepare('SELECT count(*) AS n FROM vita_test_screening_consents').get().n, 1);
    assert.equal(verifyAuditLog(db).ok, true);
  }
});

test('screening requires consent and a same-agency owner; retries, expiry and revocation preserve the boundary', async (t) => {
  const app = await setup(t);
  const ca = app.tenants.find(({ agencyId }) => agencyId === 'california-demo');
  const pa = app.tenants.find(({ agencyId }) => agencyId === 'synthetic-alt');
  const owner = app.callAs(ca);
  const neighbor = app.callAs(ca, 'user_california-demo_two');
  const sameIdentityOtherAgency = app.callAs(pa, 'user_california-demo_one');
  const paResident = app.callAs(pa);
  const ordinary = app.callAs(ca, 'user_ordinary_preview_resident');
  expect(await app.call(root, { headers: { host: ca.hostnames[0] }, anonymous: true }), 401);
  assert.equal(expect(await owner(root), 200).available, false);
  for (const call of [owner, neighbor, sameIdentityOtherAgency, paResident, ordinary]) {
    expect(await call('/api/resident/account', 'POST', {}), 201);
  }
  assert.equal(expect(await ordinary(root), 200).available, true);
  expect(await owner(`${root}/consent`, 'POST', { ...grant, confirmed: false }), 400);
  expect(await owner(`${root}/consent`, 'POST', { ...grant, annualIncome: 123 }), 400);
  const { consent } = expect(await owner(`${root}/consent`, 'POST', grant), 200);
  assert.deepEqual(expect(await owner(`${root}/consent`, 'POST', grant), 200).consent, consent);
  const screening = action(consent, 'screen');
  expect(await owner(screening, 'POST', { tenantId: 'synthetic-alt' }), 400);
  expect(await neighbor(screening, 'POST', {}), 404);
  expect(await neighbor(action(consent, 'revoke'), 'POST', {}), 404);
  expect(await paResident(screening, 'POST', {}), 404);
   expect(await sameIdentityOtherAgency(screening, 'POST', {}), 404);
  assert.equal(expect(await neighbor(root), 200).result, null);
  const deliveries = await Promise.all(Array.from({ length: 4 }, () => owner(screening, 'POST', {})));
  assert.deepEqual(deliveries.map(({ status }) => status).sort(), [200, 200, 200, 201]);
  const { result } = deliveries[0].json;
  for (const response of deliveries) assert.deepEqual(response.json.result, result);
  assert.deepEqual(expect(await owner(root), 200).result, result);
  expect(await owner(action(consent, 'revoke'), 'POST', {}), 200);
  assert.equal(expect(await owner(root), 200).result, null);
  assert.equal(expect(await owner(root), 200).consent.status, 'revoked');
  expect(await owner(screening, 'POST', {}), 409);
  const next = expect(await owner(`${root}/consent`, 'POST', grant), 200).consent;
  assert.notEqual(next.id, consent.id);
  app.setTime(start + VALIDITY_MS);
  assert.equal(expect(await owner(root), 200).consent.status, 'expired');
  expect(await owner(action(next, 'screen'), 'POST', {}), 409);
  assert.equal(app.agencyDbs.get(ca.agencyId).prepare('SELECT count(*) AS n FROM iee_vita_test_referrals').get().n, 1);
});

test('an out-of-period jurisdiction table stays unknown even while the federal reference is in effect', async (t) => {
  const app = await setup(t);
  // Washington's table ends March 31, 2027. The federal one runs through September 30, 2027.
  app.setTime(Date.parse('2027-04-02T15:00:00Z'));
  const call = app.callAs(app.tenants.find(({ profile }) => profile.stateCode === 'WA'));
  expect(await call('/api/resident/account', 'POST', {}), 201);
  const { consent } = expect(await call(`${root}/consent`, 'POST', grant), 200);
  const { result } = expect(await call(action(consent, 'screen'), 'POST', {}), 201);
  const snap = result.opportunities.find(({ program }) => program === 'SNAP');
  assert.equal(snap.federalReference.version, 'snap-fy2027-48-states-dc');
  assert.equal(snap.jurisdictionReference, null);
  assert.equal(snap.availability, 'unknown');
});

test('VITA practice keeps intake, independent review, signing, local acceptance, and consent separate', async (t) => {
  const app = await setup(t);
  const ca = app.tenants.find(({ agencyId }) => agencyId === 'california-demo');
  const pa = app.tenants.find(({ agencyId }) => agencyId === 'synthetic-alt');
  const db = app.agencyDbs.get(ca.agencyId);
  const link = db.prepare('UPDATE staff_users SET clerk_user_id = ? WHERE username = ?');
  link.run('user_Preparer', 'worker');
  link.run('user_Reviewer', 'tester');
  db.prepare(`INSERT INTO staff_users (username, display_name, role, password_hash, created_at, clerk_user_id)
    SELECT 'coordinator','Test coordinator','admin',password_hash,?,'user_Coordinator'
    FROM staff_users WHERE username = 'tester'`).run(new Date(start).toISOString());
  const ownerChange = db.prepare("UPDATE staff_users SET is_owner=1 WHERE username='coordinator'").run();
  assert.equal(ownerChange.changes, 1);
  assert.equal(db.prepare("SELECT is_owner FROM staff_users WHERE username='coordinator'").get().is_owner, 1);
  assert.equal(db.prepare("SELECT username FROM staff_users WHERE clerk_user_id='user_Coordinator'").get().username, 'coordinator');
  const person = app.callAs(ca);
  const another = app.callAs(ca, 'user_california-demo_two');
  const elsewhere = app.callAs(pa);
  const prepare = app.callAs(ca, 'user_Preparer');
  const review = app.callAs(ca, 'user_Reviewer');
  const coordinate = app.callAs(ca, 'user_Coordinator');
  for (const call of [person, another, elsewhere]) expect(await call('/api/resident/account', 'POST', {}), 201);
  const practice = '/api/vita/practice';
  assert.equal(expect(await coordinate(practice), 200).role, 'coordinator');
  const reviewChecks = ['tax-year', 'income', 'household'];
  const act = (call, row, action, confirmed = true, checks) => call(`${practice}/${row.id}/actions`, 'POST', {
    action, revision: row.revision, confirmed, ...(checks === undefined ? {} : { checks }),
  });
  const step = async (call, row, action, phase) => {
    const result = expect(await act(call, row, action, true, action === 'approve-review' ? reviewChecks : undefined), 200).case;
    assert.equal(result.phase, phase);
    assert.equal(result.revision, row.revision + 1);
    assert.equal(result.notices.length, result.revision + 1);
    assert.equal(result.notices[0].version, action === 'approve-review' ? '1.1.0' : '1.0.0');
    return result;
  };
  assert.equal(expect(await person(practice), 200).role, 'resident');
  assert.equal(expect(await coordinate(`${practice}/access`), 200).available, true);
  expect(await person(practice, 'POST', { mode: 'assisted', taxYear: 2020 }), 400);
  const draft = expect(await person(practice, 'POST', { mode: 'assisted' }), 200).case;
  const benefits = `${practice}/${draft.id}/benefits`;
  expect(await person(benefits), 409);
  expect(await another(benefits), 404);
  expect(await elsewhere(benefits), 404);
  assert.equal(expect(await prepare(practice), 200).cases.length, 0);
  expect(await act(person, draft, 'send-intake', false), 409);
  const prep = await step(person, draft, 'send-intake', 'prep_ready');
  assert.deepEqual(expect(await act(person, draft, 'send-intake'), 200).case, prep);
  expect(await act(another, prep, 'send-intake'), 404);
  expect(await act(person, prep, 'prepare-assisted'), 409);
  const revise = await step(prepare, prep, 'ask-intake', 'intake_revision');
  const revised = await step(person, revise, 'send-intake', 'prep_ready');
  const ready = await step(prepare, revised, 'prepare-assisted', 'review_ready');
  expect(await act(prepare, ready, 'approve-review'), 409);
  const correction = await step(review, ready, 'return-for-correction', 'prep_ready');
  const reviewedAgain = await step(prepare, correction, 'prepare-assisted', 'review_ready');
  const approval = expect(await review(practice), 200).cases.find(({ id }) => id === reviewedAgain.id).actions.find(({ id }) => id === 'approve-review');
  assert.deepEqual(approval.checks.map(({ id }) => id), reviewChecks);
  expect(await act(review, reviewedAgain, 'approve-review'), 400);
  expect(await act(review, reviewedAgain, 'approve-review', true, ['tax-year', 'income', 'income']), 400);
  expect(await act(review, reviewedAgain, 'approve-review', true, ['tax-year', 'income', 'unrecognized']), 400);
  const signature = await step(review, reviewedAgain, 'approve-review', 'signature_requested');
  assert.equal(signature.notices[0].version, '1.1.0');
  assert.match(signature.notices[0].body, /tax year, annual income, household size, and number of children/);
  expect(await act(review, signature, 'sign-practice'), 409);
  const file = await step(person, signature, 'sign-practice', 'file_ready');
  expect(await act(coordinate, file, 'acknowledge-accepted'), 409);
  const sent = await step(coordinate, file, 'run-submission', 'transmitted');
  expect(await person(`${benefits}/consent`, 'POST', grant), 409);
  const reject = await step(coordinate, sent, 'acknowledge-rejected', 'rejected');
  expect(await person(benefits), 409);
  const retried = await step(coordinate, reject, 'run-submission', 'transmitted');
  const accepted = await step(coordinate, retried, 'acknowledge-accepted', 'accepted');
  assert.match(accepted.notices[0].body, /not an IRS receipt/);
  assert.match(accepted.notices.at(-1).title, /Practice return saved/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM iee_vita_test_referrals').get().n, 0);
  assert.equal(expect(await person(benefits), 200).consent, null);
  const legacy = expect(await person(`${root}/consent`, 'POST', grant), 200).consent;
  expect(await person(`${benefits}/consent/${legacy.id}/screen`, 'POST', {}), 404);
  const consent = expect(await person(`${benefits}/consent`, 'POST', grant), 200).consent;
  expect(await coordinate(benefits), 403);
  const screen = `${benefits}/consent/${consent.id}/screen`;
  const { result } = expect(await person(screen, 'POST', {}), 201);
  assert.equal(result.kind, 'test-benefit-screening');
  assert.deepEqual(expect(await person(screen, 'POST', {}), 200).result, result);
  expect(await person(`${benefits}/consent/${consent.id}/revoke`, 'POST', {}), 200);
  assert.equal(expect(await person(benefits), 200).result, null);
  expect(await person(screen, 'POST', {}), 409);
  assert.equal(expect(await person(practice, 'POST', { mode: 'assisted' }), 200).case.id, draft.id);
  const self = expect(await person(practice, 'POST', { mode: 'self' }), 200).case;
  const selfPrep = await step(person, self, 'send-intake', 'self_prep');
  const selfReview = await step(person, selfPrep, 'prepare-self', 'review_ready');
  await step(review, selfReview, 'approve-review', 'signature_requested');
  assert.equal(db.prepare('SELECT count(*) AS n FROM program_case_filings').get().n, 0);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('the receiver authenticates exact donor envelopes and rechecks consent before replaying an accepted result', () => {
  const source = openDatabase(':memory:');
  const db = openDatabase(':memory:');
  try {
    let time = start;
    const clock = () => new Date(time);
    const tenantId = 'california-demo';
    const secret = randomBytes(32);
    seedPracticeReturn(source, tenantId);
    const sender = createJawnVitaReferralSender({ db: source, tenantId, jurisdictionCode: 'CA', clock, secret });
    const receiver = createJawnIeeReferralReceiver({
      db, tenantId, jurisdictionCode: 'CA', clock, secret, verifyConsent: sender.consentIsActive,
      screen: () => ({ opportunities: [] }),
    });
    const who = 'user_ca_one';
    const { id } = sender.grant(who);
    const envelope = sender.issue(who, id);
    const { referral } = JSON.parse(envelope.body);
    assert.throws(() => receiver.receive({ ...envelope, body: Buffer.from('{}') }), { code: 'vita_product_authentication_failed' });
    assert.throws(() => receiver.receive(signedReferral({ ...referral, taxpayerSsn: 'fixture' }, secret, clock())), { code: 'vita_invalid_referral' });
    assert.throws(() => receiver.receive(signedReferral({ ...referral, tenantId: 'synthetic-alt' }, secret, clock())), { code: 'vita_agency_not_authorized' });
    assert.throws(() => receiver.receive(signedReferral({ ...referral, annualIncome: 10 }, secret, clock())), { code: 'vita_consent_not_active' });
    db.exec(`CREATE TEMP TRIGGER reject_screening_audit BEFORE INSERT ON audit_log
      WHEN NEW.event = 'vita.benefit_screening.completed' BEGIN SELECT RAISE(ABORT, 'test write failure'); END`);
    assert.throws(() => receiver.receive(envelope), /test write failure/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM iee_vita_test_referrals').get().n, 0);
    db.exec('DROP TRIGGER reject_screening_audit');
    assert.equal(receiver.receive(envelope).created, true);
    assert.equal(receiver.receive(sender.issue(who, id)).created, false);
    assert.throws(() => receiver.receive(signedReferral({ ...referral, annualIncome: 10 }, secret, clock())), { code: 'vita_referral_conflict' });
    time += 300_001;
    assert.throws(() => receiver.receive(envelope), { code: 'vita_product_authentication_failed' });
    const original = sender.issue(who, id);
    sender.revoke(who, id);
    assert.throws(() => receiver.receive(original), { code: 'vita_consent_not_active' });
    time = start + VALIDITY_MS;
    assert.throws(() => receiver.receive(signedReferral(referral, secret, clock())), { code: 'vita_consent_not_active' });
    assert.equal(db.prepare("SELECT count(*) AS n FROM audit_log WHERE event='vita.benefit_screening.completed'").get().n, 1);
  } finally {
    db.close();
    source.close();
  }
});
