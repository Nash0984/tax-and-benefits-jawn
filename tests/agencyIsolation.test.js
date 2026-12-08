import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadRuleSets } from '../src/calculation/snapRules.js';
import { createApplicantAuth } from '../src/auth/applicantAuth.js';
import { createStaffAuth } from '../src/auth/staffAuth.js';
import { agencyDataDirectory } from '../src/tenancy/agencyStorage.js';
import { createAgencyProfile } from '../src/eligibility/agencyProfile.js';
import { checkAbawdRules } from '../src/partners/abawdRules.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { createDocumentStore } from '../src/documents/documentStore.js';
import { appendAudit } from '../src/audit/auditLog.js';
import { createEmployerRecordSource } from '../src/income/employerRecordSource.js';
import { seedSampleCases } from './helpers/seedSampleCases.js';
import { createAgencyRouter, normalizeHostHeader } from '../src/server/agencyRouter.js';
import { createServer } from '../src/server/createServer.js';
import { seedSyntheticRetentionPolicy } from './helpers/syntheticRetentionPolicy.js';

const root = new URL('../', import.meta.url);
const readJson = (...parts) => JSON.parse(readFileSync(new URL(parts.join('/'), root), 'utf8'));
const ruleSets = loadRuleSets(new URL('../rules', import.meta.url).pathname);
const abawdRules = checkAbawdRules(readJson('rules', 'abawd', 'abawd-pl119-21.json'));
const partnerApiSpec = readJson('spec', 'abawd-partner-api.openapi.json');
const employerRecords = createEmployerRecordSource(readJson('sample', 'employer-records.json'));
const publicDirectory = new URL('../public', import.meta.url).pathname;
const baseProfile = readJson('config', 'iee-agency-profiles.json').profiles[0];
const TEST_PASSWORD = 'correct-horse-battery';

function tenant({ agencyId, hostname, displayName, householdName, primaryColor }) {
  const db = openDatabase(':memory:');
  const uploadRoot = mkdtempSync(join(tmpdir(), `${agencyId}-uploads-`));
  const profile = createAgencyProfile({
    ...baseProfile,
    agencyId,
    displayName,
    stateCode: null,
    hostnames: [hostname],
    branding: { primaryColor, accentColor: '#FFBE2E' },
  });
  seedSampleCases(db, [{
    applicationNumber: '4826',
    householdName,
    appliedOn: '2026-11-01',
    householdSize: 1,
    reportedMonthlyIncome: 1000,
  }], { clock: () => new Date('2026-11-10T12:00:00.000Z') });
  seedSyntheticRetentionPolicy(db, agencyId);
  createStaffAuth({ db }).createUser({
    username: 'admin',
    displayName: `${displayName} Administrator`,
    role: 'admin',
    password: TEST_PASSWORD,
  }, 'test setup');
  createStaffAuth({ db }).createUser({
    username: 'worker',
    displayName: `${displayName} Caseworker`,
    role: 'caseworker',
    password: TEST_PASSWORD,
  }, 'test setup');
  db.prepare(`INSERT INTO staff_program_assignments(agency_id,staff_id,program_code)
    SELECT ?,id,'SNAP' FROM staff_users`).run(agencyId);
  const hostnames = [hostname];
  const server = createServer({
    tenants: [{
      agencyId,
      profile,
      hostnames,
      db,
      documentStore: createDocumentStore(join(uploadRoot, 'documents')),
      options: { agencyName: displayName, helpPhone: '', branding: profile.branding },
      partnerRules: abawdRules,
      partnerRuleSetId: abawdRules.id,
    }],
    defaultAgencyId: agencyId,
    ruleSets,
    abawdRules,
    partnerApiSpec,
    options: {},
    employerRecords,
    publicDirectory,
    allowedHostnames: [],
    staffAuthMode: 'local',
  });
  return { agencyId, hostname, hostnames, profile, server, db, uploadRoot };
}

function startRouter(agencies) {
  const router = createAgencyRouter({ tenants: agencies });
  return new Promise((resolve) => router.listen(0, '127.0.0.1', () => resolve(router)));
}

function requester(port) {
  return async function call(hostname, path, { method = 'GET', body, rawBody, cookie, headers = {} } = {}) {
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
  };
}

test('agency routing isolates staff, applicant, case, file, partner, consent, audit, and rule data', async (t) => {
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
  const router = await startRouter(agencies);
  const call = requester(router.address().port);
  t.after(async () => {
    await new Promise((resolve) => router.close(resolve));
    for (const agency of agencies) {
      agency.db.close();
      rmSync(agency.uploadRoot, { recursive: true, force: true });
    }
  });

  const [alpha, beta] = agencies;
  const alphaSession = await call(alpha.hostname, '/api/session?agencyId=agency-beta', {
    headers: { 'x-forwarded-host': beta.hostname },
  });
  const betaSession = await call(beta.hostname, '/api/session');
  assert.equal(alphaSession.json.agencyId, 'agency-alpha');
  assert.equal(alphaSession.json.agencyName, 'Alpha Benefits');
  assert.equal(alphaSession.json.branding.primaryColor, '#005EA8');
  assert.equal(betaSession.json.agencyId, 'agency-beta');
  assert.equal(betaSession.json.agencyName, 'Beta Benefits');
  assert.equal(betaSession.json.branding.primaryColor, '#303B52');
  assert.deepEqual(alphaSession.json.programs, { SNAP: true, MEDICAID: false });
  assert.deepEqual(betaSession.json.programs, { SNAP: true, MEDICAID: false });
  const alphaRules = await call(alpha.hostname, '/api/rules/tools/list_rule_sets', { method: 'POST', body: {} });
  const betaRules = await call(beta.hostname, '/api/rules/tools/list_rule_sets', { method: 'POST', body: {} });
  assert.deepEqual(alphaRules.json.ruleSets.map((item) => item.id), betaRules.json.ruleSets.map((item) => item.id));

  const alphaSignIn = await call(alpha.hostname, '/api/auth/signin', {
    method: 'POST',
    body: { username: 'admin', password: TEST_PASSWORD },
  });
  const betaSignIn = await call(beta.hostname, '/api/auth/signin', {
    method: 'POST',
    body: { username: 'admin', password: TEST_PASSWORD },
  });
  const alphaWorkerSignIn = await call(alpha.hostname, '/api/auth/signin', {
    method: 'POST',
    body: { username: 'worker', password: TEST_PASSWORD },
  });
  assert.equal(alphaSignIn.status, 200, alphaSignIn.text);
  assert.equal(betaSignIn.status, 200, betaSignIn.text);
  assert.equal(alphaWorkerSignIn.status, 200, alphaWorkerSignIn.text);
  assert.equal(alphaWorkerSignIn.json.user.role, 'caseworker');
  const alphaCookie = alphaSignIn.headers.get('set-cookie').split(';')[0];
  const betaCookie = betaSignIn.headers.get('set-cookie').split(';')[0];
  const alphaWorkerCookie = alphaWorkerSignIn.headers.get('set-cookie').split(';')[0];
  assert.notEqual(alphaWorkerCookie, alphaCookie);
  const alphaCases = await call(alpha.hostname, '/api/cases?agencyId=agency-beta', { cookie: alphaCookie });
  const betaCases = await call(beta.hostname, '/api/cases', { cookie: betaCookie });
  assert.deepEqual(alphaCases.json.cases.map((item) => item.householdName), ['Alpha Synthetic Household']);
  assert.deepEqual(betaCases.json.cases.map((item) => item.householdName), ['Beta Synthetic Household']);
  assert.equal((await call(beta.hostname, '/api/cases', { cookie: alphaCookie })).status, 401);

  const alphaCode = await call(alpha.hostname, '/api/cases/1/applicant-access', {
    method: 'POST',
    body: {},
    cookie: alphaCookie,
  });
  const betaCode = await call(beta.hostname, '/api/cases/1/applicant-access', {
    method: 'POST',
    body: {},
    cookie: betaCookie,
  });
  assert.equal(alphaCode.status, 201, alphaCode.text);
  assert.equal(betaCode.status, 201, betaCode.text);
  const alphaApplicantSignIn = await call(alpha.hostname, '/api/applicant/signin', {
    method: 'POST',
    body: { applicationNumber: '4826', code: alphaCode.json.code },
  });
  const betaApplicantSignIn = await call(beta.hostname, '/api/applicant/signin', {
    method: 'POST',
    body: { applicationNumber: '4826', code: betaCode.json.code },
  });
  assert.equal(alphaApplicantSignIn.status, 200, alphaApplicantSignIn.text);
  assert.equal(betaApplicantSignIn.status, 200, betaApplicantSignIn.text);
  const alphaApplicantCookie = alphaApplicantSignIn.headers.get('set-cookie').split(';')[0];
  const betaApplicantCookie = betaApplicantSignIn.headers.get('set-cookie').split(';')[0];
  assert.equal((await call(beta.hostname, '/api/applications/4826', { cookie: alphaApplicantCookie })).status, 401);
  const alphaNotice = await call(alpha.hostname, '/api/applications/4826', { cookie: alphaApplicantCookie });
  const alphaIncomeConsent = await call(alpha.hostname, '/api/applications/4826/income-consent', {
    method: 'POST', cookie: alphaApplicantCookie,
    body: { accepted: true, sourceMode: 'uploaded_document', noticeId: alphaNotice.json.incomeConsentNoticeIds.uploaded_document },
  });
  assert.equal(alphaIncomeConsent.status, 201, alphaIncomeConsent.text);
  const wrongAgencyConsent = await call(beta.hostname, '/api/applications/4826/documents', {
    method: 'POST', cookie: betaApplicantCookie,
    rawBody: Buffer.from('%PDF-1.4\nSynthetic document\n%%EOF'),
    headers: { 'x-income-consent-id': alphaIncomeConsent.json.consentId },
  });
  assert.equal(wrongAgencyConsent.status, 409);
  const upload = await call(alpha.hostname, '/api/applications/4826/documents', {
    method: 'POST',
    cookie: alphaApplicantCookie,
    rawBody: Buffer.from('%PDF-1.4\nSynthetic document\n%%EOF'),
    headers: { 'content-type': 'application/pdf', 'x-file-name': 'alpha-synthetic.pdf', 'x-income-consent-id': alphaIncomeConsent.json.consentId },
  });
  assert.equal(upload.status, 201, upload.text);
  assert.equal((await call(alpha.hostname, '/api/applications/4826/documents', { cookie: alphaApplicantCookie })).json.documents.length, 1);
  assert.deepEqual((await call(beta.hostname, '/api/applications/4826/documents', { cookie: betaApplicantCookie })).json.documents, []);
  const alphaDocumentId = alpha.db.prepare('SELECT id FROM documents').get().id;
  const alphaDocumentRead = await call(alpha.hostname, `/api/documents/${alphaDocumentId}`, { cookie: alphaCookie });
  assert.equal(alphaDocumentRead.status, 200, alphaDocumentRead.text);
  const alphaReadEvent = alpha.db.prepare("SELECT at, actor, event, case_id, details_json FROM audit_log WHERE event = 'document.read'").get();
  assert.equal(alphaReadEvent.actor, `staff:${alpha.db.prepare("SELECT id FROM staff_users WHERE username = 'admin'").get().id}`);
  assert.equal(alphaReadEvent.event, 'document.read');
  assert.equal(alphaReadEvent.case_id, alpha.db.prepare("SELECT id FROM cases WHERE application_number = '4826'").get().id);
  assert.deepEqual(JSON.parse(alphaReadEvent.details_json), { documentId: alphaDocumentId });
  assert.equal(beta.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event = 'document.read'").get().n, 0);
  assert.equal((await call(beta.hostname, '/api/documents/1', { cookie: betaCookie })).status, 404);
  const alphaCaseId = alphaReadEvent.case_id;
  appendAudit(alpha.db, {
    actor: 'Legacy operator label must not be shown',
    event: 'document.read',
    caseId: alphaCaseId,
    details: { documentId: alphaDocumentId, filename: 'must-not-be-returned.pdf' },
    at: '2026-11-11T12:00:00.000Z',
  });
  appendAudit(alpha.db, {
    actor: 'staff:999',
    event: 'document.read',
    caseId: alphaCaseId,
    details: { documentId: alphaDocumentId },
    at: '2026-11-11T13:00:00.000Z',
  });
  const alphaDocumentAccess = await call(alpha.hostname, `/api/cases/${alphaCaseId}/document-access`, { cookie: alphaCookie });
  assert.equal(alphaDocumentAccess.status, 200, alphaDocumentAccess.text);
  assert.deepEqual(alphaDocumentAccess.json.history, [
    {
      at: '2026-11-11T13:00:00.000Z',
      documentId: alphaDocumentId,
      staff: 'Unavailable staff account',
    },
    {
      at: '2026-11-11T12:00:00.000Z',
      documentId: alphaDocumentId,
      staff: 'Agency operator (legacy record)',
    },
    {
      at: alphaReadEvent.at,
      documentId: alphaDocumentId,
      staff: 'Alpha Benefits Administrator',
    },
  ]);
  assert.equal(alphaDocumentAccess.text.includes('must-not-be-returned.pdf'), false);
  assert.equal(alphaDocumentAccess.text.includes('Synthetic document'), false);
  assert.equal((await call(alpha.hostname, `/api/cases/${alphaCaseId}/document-access`, { cookie: alphaWorkerCookie })).status, 403);
  assert.deepEqual((await call(beta.hostname, '/api/cases/1/document-access', { cookie: betaCookie })).json.history, []);
  assert.equal((await call(beta.hostname, `/api/cases/${alphaCaseId}/document-access`, { cookie: alphaCookie })).status, 401);
  const alphaCaseDetail = await call(alpha.hostname, `/api/cases/${alphaCaseId}`, { cookie: alphaWorkerCookie });
  assert.equal(alphaCaseDetail.json.history.some((entry) => entry.event === 'document.read'), false);

  const keys = generateKeyPairSync('ed25519');
  const publicKeyPem = keys.publicKey.export({ type: 'spki', format: 'pem' });
  const partnerId = 'alpha-partner';
  const registered = await call(alpha.hostname, '/api/admin/partners', {
    method: 'POST',
    cookie: alphaCookie,
    body: { id: partnerId, name: 'Alpha Synthetic Partner', partnerType: 'volunteer_site', publicKeyPem },
  });
  assert.equal(registered.status, 201, registered.text);
  const granted = await call(alpha.hostname, '/api/consents', {
    method: 'POST',
    cookie: alphaCookie,
    body: { personId: 'synthetic-person-alpha', partnerId },
  });
  assert.equal(granted.status, 201, granted.text);
  assert.deepEqual(
    (await call(beta.hostname, '/api/admin/consents?status=all', { cookie: betaCookie })).json.consents,
    [],
  );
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
  const crossPartnerRecord = await call(beta.hostname, '/api/partner/records', { method: 'POST', body: signedRecord });
  assert.equal(crossPartnerRecord.status, 401);
  assert.equal(crossPartnerRecord.json.error, 'partner_not_found');
  assert.deepEqual(
    (await call(beta.hostname, '/api/admin/partner-records?status=all', { cookie: betaCookie })).json.records,
    [],
  );

  const issuedPersonCode = await call(alpha.hostname, '/api/admin/people/synthetic-person-alpha/access-code', {
    method: 'POST',
    cookie: alphaCookie,
    body: {},
  });
  assert.equal(issuedPersonCode.status, 201);
  const personSignIn = await call(alpha.hostname, '/api/person/signin', {
    method: 'POST',
    body: { personId: 'synthetic-person-alpha', code: issuedPersonCode.json.code },
  });
  const personCookie = personSignIn.headers.get('set-cookie').split(';')[0];
  assert.equal((await call(beta.hostname, '/api/person/consents', { cookie: personCookie })).status, 401);

  const alphaAudit = await call(alpha.hostname, '/api/audit/verify', { cookie: alphaCookie });
  const betaAudit = await call(beta.hostname, '/api/audit/verify', { cookie: betaCookie });
  assert.equal(alphaAudit.json.ok, true);
  assert.equal(betaAudit.json.ok, true);
  assert.ok(alphaAudit.json.checked > betaAudit.json.checked);
  const unknownHost = await call('unknown.example.test', '/api/session');
  assert.equal(unknownHost.status, 421);
  assert.equal(unknownHost.json.error, 'agency_host_not_configured');
  assert.match(unknownHost.json.nextStep, /neutral preview.*verify the agency hostname and configure ingress/);
  assert.equal((await call(alpha.hostname, '/healthz')).json.status, 'ok');
});

test('agency storage roots keep legacy data in place and reject path-like IDs', () => {
  const dataRoot = '/tmp/agency-data';
  assert.equal(agencyDataDirectory(dataRoot, 'synthetic-demo', 'synthetic-demo'), dataRoot);
  assert.equal(agencyDataDirectory(dataRoot, 'synthetic-alt', 'synthetic-demo'), join(dataRoot, 'agencies', 'synthetic-alt'));
  assert.throws(() => agencyDataDirectory(dataRoot, '../outside', 'synthetic-demo'), /validated agency ID/);
});

test('host parsing accepts exact hostnames and rejects malformed or URL-like values', () => {
  assert.equal(normalizeHostHeader('Agency.Example.Test:5000'), 'agency.example.test');
  assert.equal(normalizeHostHeader('agency.example.test.'), 'agency.example.test');
  assert.equal(normalizeHostHeader('[::1]:5000'), '[::1]');
  for (const value of ['', ' agency.example.test', 'agency.example.test/path', 'user@agency.example.test', '*.example.test', 'agency.example.test:65536']) {
    assert.equal(normalizeHostHeader(value), null, value);
  }
});
