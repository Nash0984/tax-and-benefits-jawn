import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadRuleSets } from '../src/calculation/snapRules.js';
import { checkAbawdRules } from '../src/partners/abawdRules.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { createDocumentStore } from '../src/documents/documentStore.js';
import { createEmployerRecordSource } from '../src/income/employerRecordSource.js';
import { seedSampleCases } from '../src/seed/seedSampleCases.js';
import { createServer } from '../src/server/createServer.js';
import { createAgencyRouter, normalizeHostHeader } from '../src/server/agencyRouter.js';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { agencyDataDirectory } from '../src/tenancy/agencyStorage.js';

const root = new URL('../', import.meta.url);
const readJson = (...parts) => JSON.parse(readFileSync(new URL(parts.join('/'), root), 'utf8'));
const ruleSets = loadRuleSets(new URL('../rules', import.meta.url).pathname);
const abawdRules = checkAbawdRules(readJson('rules', 'abawd', 'abawd-pl119-21.json'));
const partnerApiSpec = readJson('spec', 'abawd-partner-api.openapi.json');
const employerRecords = createEmployerRecordSource(readJson('sample', 'employer-records.json'));
const publicDirectory = new URL('../public', import.meta.url).pathname;
const TEST_PASSWORD = 'correct-horse-battery';

function tenant({ agencyId, hostname, displayName, householdName, primaryColor }) {
  const db = openDatabase(':memory:');
  const uploadRoot = mkdtempSync(join(tmpdir(), `${agencyId}-uploads-`));
  seedSampleCases(db, [{
    applicationNumber: '4826',
    householdName,
    appliedOn: '2026-11-01',
    householdSize: 1,
    reportedMonthlyIncome: 1000,
  }], { clock: () => new Date('2026-11-10T12:00:00.000Z') });
  createStaffAuth({ db }).createUser({
    username: 'admin',
    displayName: `${displayName} Administrator`,
    role: 'admin',
    password: TEST_PASSWORD,
  }, 'test setup');
  const server = createServer({
    db,
    ruleSets,
    abawdRules,
    partnerApiSpec,
    options: {
      agencyId,
      agencyName: displayName,
      helpPhone: '',
      branding: { primaryColor, accentColor: '#FFBE2E' },
    },
    employerRecords,
    documentStore: createDocumentStore(join(uploadRoot, 'documents')),
    publicDirectory,
    allowedHostnames: [hostname],
  });
  return { agencyId, hostname, hostnames: [hostname], server, db, uploadRoot };
}

test('agency hosts route to separate databases, sessions, documents, partner records, and branding', async (t) => {
  const agencies = [
    tenant({
      agencyId: 'agency-alpha',
      hostname: 'alpha.example.test',
      displayName: 'Alpha Benefits',
      householdName: 'Alpha Synthetic Household',
      primaryColor: '#005EA8',
    }),
    tenant({
      agencyId: 'agency-beta',
      hostname: 'beta.example.test',
      displayName: 'Beta Benefits',
      householdName: 'Beta Synthetic Household',
      primaryColor: '#303B52',
    }),
  ];
  const router = createAgencyRouter({ tenants: agencies });
  await new Promise((resolve) => router.listen(0, '127.0.0.1', resolve));
  const port = router.address().port;

  t.after(async () => {
    await new Promise((resolve) => router.close(resolve));
    for (const agency of agencies) {
      agency.db.close();
      rmSync(agency.uploadRoot, { recursive: true, force: true });
    }
  });

  async function call(hostname, path, { method = 'GET', body, rawBody, cookie, headers = {} } = {}) {
    const requestHeaders = { host: `${hostname}:${port}`, ...headers };
    if (cookie) requestHeaders.cookie = cookie;
    let requestBody = rawBody;
    if (requestBody === undefined && body !== undefined) {
      requestHeaders['content-type'] = 'application/json';
      requestBody = JSON.stringify(body);
    }
    const response = await new Promise((resolve, reject) => {
      const request = httpRequest({ hostname: '127.0.0.1', port, path, method, headers: requestHeaders }, (incoming) => {
        const chunks = [];
        incoming.on('data', (chunk) => chunks.push(chunk));
        incoming.on('end', () => resolve({ incoming, text: Buffer.concat(chunks).toString('utf8') }));
      });
      request.on('error', reject);
      if (requestBody !== undefined) request.write(requestBody);
      request.end();
    });
    let json = null;
    try {
      json = JSON.parse(response.text);
    } catch {
      json = null;
    }
    return {
      status: response.incoming.statusCode,
      json,
      text: response.text,
      headers: {
        get(name) {
          const value = response.incoming.headers[name.toLowerCase()];
          return Array.isArray(value) ? value[0] : value ?? null;
        },
      },
    };
  }

  const [alpha, beta] = agencies;
  const alphaSession = await call(alpha.hostname, '/api/session', { headers: { 'x-forwarded-host': beta.hostname } });
  const betaSession = await call(beta.hostname, '/api/session');
  assert.equal(alphaSession.json.agencyName, 'Alpha Benefits', alphaSession.text);
  assert.equal(alphaSession.json.branding.primaryColor, '#005EA8');
  assert.equal(betaSession.json.agencyName, 'Beta Benefits');
  assert.equal(betaSession.json.branding.primaryColor, '#303B52');

  const alphaSignIn = await call(alpha.hostname, '/api/auth/signin', {
    method: 'POST',
    body: { username: 'admin', password: TEST_PASSWORD },
  });
  const betaSignIn = await call(beta.hostname, '/api/auth/signin', {
    method: 'POST',
    body: { username: 'admin', password: TEST_PASSWORD },
  });
  assert.equal(alphaSignIn.status, 200, alphaSignIn.text);
  assert.equal(betaSignIn.status, 200, betaSignIn.text);
  const alphaCookie = alphaSignIn.headers.get('set-cookie').split(';')[0];
  const betaCookie = betaSignIn.headers.get('set-cookie').split(';')[0];

  const alphaCases = await call(alpha.hostname, '/api/cases?agencyId=agency-beta', { cookie: alphaCookie });
  const betaCases = await call(beta.hostname, '/api/cases', { cookie: betaCookie });
  assert.deepEqual(alphaCases.json.cases.map((item) => item.householdName), ['Alpha Synthetic Household']);
  assert.deepEqual(betaCases.json.cases.map((item) => item.householdName), ['Beta Synthetic Household']);
  assert.equal((await call(beta.hostname, '/api/cases', { cookie: alphaCookie })).status, 401, 'a staff session from another agency is not accepted');

  const alphaCode = await call(alpha.hostname, '/api/cases/1/applicant-access', { method: 'POST', body: {}, cookie: alphaCookie });
  const betaCode = await call(beta.hostname, '/api/cases/1/applicant-access', { method: 'POST', body: {}, cookie: betaCookie });
  assert.equal((await call(beta.hostname, '/api/applicant/signin', {
    method: 'POST', body: { applicationNumber: '4826', code: alphaCode.json.code },
  })).status, 401, 'an applicant code is agency-specific even when application numbers coincide');
  const alphaApplicant = await call(alpha.hostname, '/api/applicant/signin', {
    method: 'POST', body: { applicationNumber: '4826', code: alphaCode.json.code },
  });
  const betaApplicant = await call(beta.hostname, '/api/applicant/signin', {
    method: 'POST', body: { applicationNumber: '4826', code: betaCode.json.code },
  });
  const alphaApplicantCookie = alphaApplicant.headers.get('set-cookie').split(';')[0];
  const betaApplicantCookie = betaApplicant.headers.get('set-cookie').split(';')[0];
  assert.equal((await call(beta.hostname, '/api/applications/4826', { cookie: alphaApplicantCookie })).status, 401);
  const upload = await call(alpha.hostname, '/api/applications/4826/documents', {
    method: 'POST',
    cookie: alphaApplicantCookie,
    rawBody: Buffer.from('%PDF-1.4\nSynthetic document\n%%EOF'),
    headers: { 'content-type': 'application/pdf', 'x-file-name': 'alpha-synthetic.pdf' },
  });
  assert.equal(upload.status, 201, upload.text);
  assert.equal((await call(alpha.hostname, '/api/applications/4826/documents', { cookie: alphaApplicantCookie })).json.documents.length, 1);
  assert.equal((await call(beta.hostname, '/api/applications/4826/documents', { cookie: betaApplicantCookie })).json.documents.length, 0);
  assert.equal((await call(beta.hostname, '/api/documents/1', { cookie: betaCookie })).status, 404);

  const keys = generateKeyPairSync('ed25519');
  const publicKeyPem = keys.publicKey.export({ type: 'spki', format: 'pem' });
  const partnerId = 'alpha-partner';
  const registered = await call(alpha.hostname, '/api/admin/partners', {
    method: 'POST',
    cookie: alphaCookie,
    body: { id: partnerId, name: 'Alpha Synthetic Partner', partnerType: 'volunteer_site', publicKeyPem },
  });
  assert.equal(registered.status, 201, registered.text);
  const consent = await call(alpha.hostname, '/api/consents', {
    method: 'POST',
    cookie: alphaCookie,
    body: { personId: 'synthetic-person-alpha', partnerId },
  });
  assert.equal(consent.status, 201, consent.text);
  const record = {
    schemaVersion: '1.0',
    recordId: 'alpha-record-1',
    partnerId,
    personId: 'synthetic-person-alpha',
    recordType: 'hours',
    issuedAt: '2026-11-01T12:00:00Z',
    hours: { month: '2026-10', activity: 'volunteer', hours: 20 },
  };
  const signedRecord = {
    record,
    signature: sign(null, Buffer.from(canonicalJson(record), 'utf8'), keys.privateKey).toString('base64'),
  };
  assert.equal((await call(alpha.hostname, '/api/partner/records', { method: 'POST', body: signedRecord })).status, 201);
  const betaRecords = await call(beta.hostname, '/api/admin/partner-records?status=all', { cookie: betaCookie });
  assert.equal(betaRecords.json.records.length, 0);
  const foreignPartner = await call(beta.hostname, '/api/partner/records', { method: 'POST', body: signedRecord });
  assert.equal(foreignPartner.status, 401);
  assert.equal(foreignPartner.json.error, 'partner_not_found');

  const issueCode = await call(alpha.hostname, '/api/admin/people/synthetic-person-alpha/access-code', {
    method: 'POST',
    cookie: alphaCookie,
    body: {},
  });
  assert.equal(issueCode.status, 201, issueCode.text);
  const personSignIn = await call(alpha.hostname, '/api/person/signin', {
    method: 'POST',
    body: { personId: 'synthetic-person-alpha', code: issueCode.json.code },
  });
  const personCookie = personSignIn.headers.get('set-cookie').split(';')[0];
  const foreignPersonSession = await call(beta.hostname, '/api/person/consents', { cookie: personCookie });
  assert.equal(foreignPersonSession.status, 401);

  const unknownHost = await call('unknown.example.test', '/api/session');
  assert.equal(unknownHost.status, 421);
  assert.equal(unknownHost.json.error, 'agency_host_not_configured');
  assert.equal((await call(alpha.hostname, '/healthz')).json.status, 'ok');
});

test('agency data folders cannot escape the configured data root', () => {
  const root = '/tmp/agency-data';
  assert.equal(agencyDataDirectory(root, 'synthetic-demo', 'synthetic-demo'), root);
  assert.equal(agencyDataDirectory(root, 'synthetic-alt', 'synthetic-demo'), join(root, 'agencies', 'synthetic-alt'));
  assert.throws(() => agencyDataDirectory(root, '../other', 'synthetic-demo'), /validated agency ID/);
});

test('host parsing canonicalizes exact hostnames and rejects URL-like or malformed values', () => {
  assert.equal(normalizeHostHeader('Agency.Example.Test:5000'), 'agency.example.test');
  assert.equal(normalizeHostHeader('agency.example.test.'), 'agency.example.test');
  for (const value of ['', ' agency.example.test', 'agency.example.test/path', 'user@agency.example.test', '*.example.test', 'agency.example.test:65536']) {
    assert.equal(normalizeHostHeader(value), null, value);
  }
});
