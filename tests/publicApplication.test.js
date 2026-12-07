import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { startTestServer } from './helpers/startTestServer.js';

const route = '/api/public-applications';
const delaware = 'delaware-demo.localhost';
const ca = 'california-demo.localhost';
const answers = {
  firstName: 'Example',
  lastName: 'Applicant',
  county: 'Philadelphia',
  city: 'Philadelphia',
  householdSize: '2',
  children: '0',
  employmentStatus: 'Employed',
  grossMonthlyIncome: '1200',
};

test('a person can file a fictional application without creating an account', async (t) => {
  const app = await startTestServer({
    multiAgency: true,
    signedIn: false,
    rateLimits: { publicPostsPerMinute: 100 },
    jurisdictionIncomeSources: JSON.parse(readFileSync(new URL('../config/jurisdiction-snap-sources.json', import.meta.url))),
  });
  t.after(() => app.close());

  const page = await app.call('/application.html', {
    anonymous: true,
    headers: { host: delaware },
  });
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, /Apply without an account/);
  assert.match(page.text, /does not send an application to a government agency/);

  const options = await app.call(route, { anonymous: true, headers: { host: delaware } });
  assert.equal(options.status, 200, options.text);
  assert.deepEqual(options.json.availablePrograms.map(({ code }) => code), ['SNAP', 'MEDICAID', 'LIHEAP', 'CHIP']);
  assert.equal(options.json.interview, null);
  const emptyStatus = await app.call(`${route}/status`, { anonymous: true, headers: { host: delaware } });
  assert.deepEqual(emptyStatus.json, { hasSavedDraft: false, hasReceipt: false });
  const earnedIncome = options.json.fields.find(({ source }) => source?.recordId === 'snap_gross_earned_income_cents');
  assert.equal(earnedIncome.type, 'currency');
  const reportedAnswers = { ...answers, [earnedIncome.key]: '1200.25' };

  const started = await app.call(route, {
    method: 'POST',
    body: {},
    anonymous: true,
    headers: { host: delaware },
  });
  assert.equal(started.status, 201, started.text);
  const cookie = started.headers.get('set-cookie')?.split(';')[0];
  assert.match(cookie ?? '', /^__Host-ivs_public_application=[A-Za-z0-9_-]{43}$/);
  assert.equal(JSON.stringify(started.json).includes(cookie.split('=')[1]), false);
  const draftStatus = await app.call(`${route}/status`, { anonymous: true, headers: { host: delaware, cookie } });
  assert.deepEqual(draftStatus.json, { hasSavedDraft: true, hasReceipt: false });
  assert.doesNotMatch(JSON.stringify(draftStatus.json), /Example|Applicant|Philadelphia|1200/);

  const draftUrl = `${route}/${started.json.interview.id}`;
  const saved = await app.call(draftUrl, {
    method: 'PUT',
    body: {
      version: started.json.interview.version,
      step: 7,
      answers: reportedAnswers,
      programs: ['SNAP', 'MEDICAID', 'CHIP'],
      identityProofCaseId: null,
    },
    anonymous: true,
    headers: { host: delaware, cookie },
  });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual(saved.json.interview.answers, reportedAnswers);

  const submitted = await app.call(`${draftUrl}/submit`, {
    method: 'POST',
    body: {
      version: saved.json.interview.version,
      typedSignature: 'Example Applicant',
      confirmed: true,
    },
    anonymous: true,
    headers: { host: delaware, cookie },
  });
  assert.equal(submitted.status, 200, submitted.text);
  assert.equal(submitted.json.interview.receipt.authorityReceipt, false);
  assert.equal(submitted.json.interview.receipt.cases.length, 3);
  const receiptStatus = await app.call(`${route}/status`, { anonymous: true, headers: { host: delaware, cookie } });
  assert.deepEqual(receiptStatus.json, { hasSavedDraft: false, hasReceipt: true });
  assert.deepEqual((await app.call(route, {
    anonymous: true,
    headers: { host: delaware, cookie },
  })).json.interview.receipt, submitted.json.interview.receipt);

  const db = app.agencyDbs.get('delaware-demo');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM resident_memberships').get().count, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM public_benefit_interviews').get().count, 1);
  assert.match(db.prepare('SELECT token_hash AS tokenHash FROM public_benefit_interviews').get().tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_case_filings').get().count, 3);
  const cases = db.prepare('SELECT program_code,jurisdiction_code,person_id,decision_json FROM program_cases WHERE id IN (?,?,?)')
    .all(...submitted.json.interview.receipt.cases.map(({ id }) => id));
  assert.deepEqual(cases.map(({ program_code }) => program_code.toUpperCase()).sort(), ['DE_CHIP', 'DE_MEDICAID', 'DE_SNAP']);
  assert.ok(cases.every(({ jurisdiction_code, decision_json }) => jurisdiction_code.toUpperCase() === 'DE' && decision_json === null));
  assert.equal(new Set(cases.map(({ person_id }) => person_id)).size, 1);
  const snapshots = db.prepare('SELECT snapshot_json FROM program_case_filings').all()
    .map(({ snapshot_json }) => JSON.parse(snapshot_json));
  const reported = snapshots.flatMap(({ residentInterview }) => residentInterview.answers)
    .filter(({ source }) => source?.recordId === 'snap_gross_earned_income_cents');
  assert.equal(reported.length, 1, 'a SNAP-specific answer must not be copied into Medicaid or CHIP cases');
  assert.deepEqual(reported[0].reportedValue, {
    value: 120025, unit: 'currency_cents', displayUnit: '$/month', verification: 'applicant_reported',
  });
  assert.equal(reported[0].source.repository, 'Nash0984/jawnarch');
  assert.match(reported[0].source.recordHash, /^[a-f0-9]{64}$/);

  const otherAgency = await app.call(route, {
    anonymous: true,
    headers: { host: ca, cookie },
  });
  assert.equal(otherAgency.status, 200, otherAgency.text);
  assert.equal(otherAgency.json.interview, null);
  assert.deepEqual((await app.call(`${route}/status`, {
    anonymous: true,
    headers: { host: ca, cookie },
  })).json, { hasSavedDraft: false, hasReceipt: false });
});
