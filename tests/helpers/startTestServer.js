import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRuleSets } from '../../src/calculation/snapRules.js';
import { checkAbawdRules } from '../../src/partners/abawdRules.js';
import { openDatabase } from '../../src/database/openDatabase.js';
import { createDocumentStore } from '../../src/documents/documentStore.js';
import { createEmployerRecordSource } from '../../src/income/employerRecordSource.js';
import { seedSampleCases } from '../../src/seed/seedSampleCases.js';
import { createServer } from '../../src/server/createServer.js';
import { createStaffAuth } from '../../src/auth/staffAuth.js';

export const TEST_PASSWORD = 'correct-horse-battery';

const root = fileURLToPath(new URL('../../', import.meta.url));
const readJson = (...parts) => JSON.parse(readFileSync(join(root, ...parts), 'utf8'));

export async function startTestServer({ signedIn = true, clock, rateLimits, partnerLimits, allowedHostnames, preview } = {}) {
  const db = openDatabase(':memory:');
  const uploads = mkdtempSync(join(tmpdir(), 'income-uploads-'));
  const fixedClock = clock ?? (() => new Date('2026-11-06T15:00:00Z'));
  const staff = createStaffAuth({ db, clock: fixedClock });
  staff.createUser({ username: 'tester', displayName: 'Test Caseworker', role: 'admin', password: TEST_PASSWORD }, 'test setup');
  staff.createUser({ username: 'worker', displayName: 'Plain Caseworker', role: 'caseworker', password: TEST_PASSWORD }, 'test setup');
  seedSampleCases(db, readJson('sample', 'cases.json'), { clock: fixedClock });
  const server = createServer({
    db,
    ruleSets: loadRuleSets(join(root, 'rules')),
    abawdRules: checkAbawdRules(readJson('rules', 'abawd', 'abawd-pl119-21.json')),
    partnerApiSpec: readJson('spec', 'abawd-partner-api.openapi.json'),
    options: { agencyName: 'Test Agency', caseworkerName: 'Test Caseworker', helpPhone: '555-0100' },
    employerRecords: createEmployerRecordSource(readJson('sample', 'employer-records.json')),
    documentStore: createDocumentStore(uploads),
    publicDirectory: join(root, 'public'),
    clock: fixedClock,
    rateLimits,
    partnerLimits,
    allowedHostnames,
    preview,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  let cookie = null;

  async function call(path, { method = 'GET', body, headers = {}, rawBody, anonymous = false, as } = {}) {
    const init = { method, headers: { ...headers } };
    const useCookie = as !== undefined ? as : anonymous ? null : cookie;
    if (useCookie) init.headers.cookie = useCookie;
    if (rawBody !== undefined) init.body = rawBody;
    else if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const response = await fetch(baseUrl + path, init);
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: response.status, json, text, headers: response.headers };
  }

  // Signs in over HTTP and returns the cookie to pass as `as`. With no argument it signs the default user in for later calls.
  async function signIn(username, password = TEST_PASSWORD) {
    const response = await fetch(baseUrl + '/api/auth/signin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    const set = response.headers.get('set-cookie');
    return { status: response.status, cookie: set ? set.split(';')[0] : null, json: await response.json() };
  }
  // A person signs in with an access code a staff member issued. Returns the cookie to pass as `as`.
  async function personSignIn(personId, code) {
    const response = await fetch(baseUrl + '/api/person/signin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ personId, code }) });
    const set = response.headers.get('set-cookie');
    return { status: response.status, cookie: set ? set.split(';')[0] : null, json: await response.json(), setCookie: set };
  }
  // Staff issue a code, then the person signs in with it.
  async function personSession(personId) {
    const issued = await call(`/api/admin/people/${personId}/access-code`, { method: 'POST', body: {}, as: (await signIn('tester')).cookie });
    return { ...(await personSignIn(personId, issued.json.code)), code: issued.json.code };
  }
  async function applicantSession(applicationNumber) {
    const caseId = db.prepare('SELECT id FROM cases WHERE application_number = ?').get(applicationNumber).id;
    const issued = await call(`/api/cases/${caseId}/applicant-access`, { method: 'POST', body: {}, as: (await signIn('tester')).cookie });
    const signed = await call('/api/applicant/signin', { method: 'POST', body: { applicationNumber, code: issued.json.code }, anonymous: true });
    return { ...signed, code: issued.json.code, cookie: signed.headers.get('set-cookie')?.split(';')[0] ?? null };
  }
  if (signedIn) cookie = (await signIn('tester')).cookie;

  return {
    staff,
    signIn,
    personSignIn,
    personSession,
    applicantSession,
    db,
    port,
    baseUrl,
    call,
    caseIdFor: (applicationNumber) => db.prepare('SELECT id FROM cases WHERE application_number = ?').get(applicationNumber).id,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
      rmSync(uploads, { recursive: true, force: true });
    },
  };
}
