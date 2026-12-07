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
  assert.deepEqual(options.json.availablePrograms.map(({ code }) => code), ['SNAP']);
  assert.equal(options.json.interview, null);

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

  const draftUrl = `${route}/${started.json.interview.id}`;
  const saved = await app.call(draftUrl, {
    method: 'PUT',
    body: {
      version: started.json.interview.version,
      step: 7,
      answers,
      programs: ['SNAP'],
      identityProofCaseId: null,
    },
    anonymous: true,
    headers: { host: delaware, cookie },
  });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual(saved.json.interview.answers, answers);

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
  assert.equal(submitted.json.interview.receipt.cases.length, 1);
  assert.deepEqual((await app.call(route, {
    anonymous: true,
    headers: { host: delaware, cookie },
  })).json.interview.receipt, submitted.json.interview.receipt);

  const db = app.agencyDbs.get('delaware-demo');
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM resident_memberships').get().count, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM public_benefit_interviews').get().count, 1);
  assert.match(db.prepare('SELECT token_hash AS tokenHash FROM public_benefit_interviews').get().tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM program_case_filings').get().count, 1);

  const otherAgency = await app.call(route, {
    anonymous: true,
    headers: { host: ca, cookie },
  });
  assert.equal(otherAgency.status, 200, otherAgency.text);
  assert.equal(otherAgency.json.interview, null);
});
