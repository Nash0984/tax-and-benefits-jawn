import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRuleSets } from '../../src/calculation/snapRules.js';
import { loadJurisdictionDeductions } from '../../src/calculation/snapJurisdictionDeductions.js';
import { checkAbawdRules } from '../../src/partners/abawdRules.js';
import { checkMedicaidCommunityEngagementRules } from '../../src/calculation/checkMedicaidCommunityEngagement.js';
import { openDatabase } from '../../src/database/openDatabase.js';
import { createDocumentStore } from '../../src/documents/documentStore.js';
import { createEmployerRecordSource } from '../../src/income/employerRecordSource.js';
import { seedSampleCases } from './seedSampleCases.js';
import { createServer } from '../../src/server/createServer.js';
import { createStaffAuth } from '../../src/auth/staffAuth.js';
import { loadPortfolioCatalog } from '../../src/rules/portfolioCatalog.js';
import { createAgencyRuntime } from '../../src/eligibility/agencyRuntime.js';
import { createAgencyInvitationSender } from '../../src/messaging/agencyInvitationSender.js';
import { seedSyntheticRetentionPolicy } from './syntheticRetentionPolicy.js';

export const TEST_PASSWORD = 'correct-horse-battery';

const root = fileURLToPath(new URL('../../', import.meta.url));
const readJson = (...parts) => JSON.parse(readFileSync(join(root, ...parts), 'utf8'));

export function seedTestProgramAssignments(db, agencyId, usernames, codes) {
  const add = db.prepare(`INSERT INTO staff_program_assignments(agency_id,staff_id,program_code)
    SELECT ?,id,? FROM staff_users WHERE username=? ON CONFLICT DO NOTHING`);
  for (const username of usernames) for (const code of codes) add.run(agencyId, code.toUpperCase(), username);
}

export async function startTestServer({
  signedIn = true, clock, rateLimits, partnerLimits, preview, multiAgency = false,
  staffAuthMode = 'local', aiProviderAdapters = [], platformOwner, sendStaffInvite, getVerifiedClerkEmail,
  identityDirectory,
  seedDocumentRetentionPolicy = true, telnyxWebhookPublicKey, inboundPhoneNumbersByAgency, inboundSmsEnabledByAgency,
  jurisdictionIncomeSources = null, neutralEntry = false, neutralHostnames: extraNeutralHostnames = [], workspacePreferences,
  vitaScreening, vitaStoreForAgency, programReferenceStore, platformReferenceDb, platformReferenceJournal,
  medicaidRenewalRuleStore,
  findVerifiedClerkAccount,
  logger = { info() {}, warn() {}, error() {} },
  readQcRelease,
  seedInvitationSender = true, canApproveInvitationSender = (user) => user.isOwner === true,
  seedStaffProgramAccess = true,
  supportContentEncryptionKey = 'test-only-inbound-reply-key-material-0123456789',
} = {}) {
  const db = openDatabase(':memory:');
  const uploads = mkdtempSync(join(tmpdir(), 'income-uploads-'));
  const agencyDbs = new Map([['synthetic-demo', db]]);
  const agencyUploads = new Map([['synthetic-demo', uploads]]);
  const fixedClock = clock ?? (() => new Date('2026-11-06T15:00:00Z'));
  const staff = createStaffAuth({ db, clock: fixedClock });
  staff.createUser({ username: 'tester', displayName: 'Test Caseworker', role: 'admin', password: TEST_PASSWORD }, 'test setup');
  staff.createUser({ username: 'worker', displayName: 'Plain Caseworker', role: 'caseworker', password: TEST_PASSWORD }, 'test setup');
  const testPrograms = seedStaffProgramAccess ? ['SNAP', 'MD_SNAP', 'DE_SNAP',
    ...new Set(loadPortfolioCatalog().list().map(({ programCode }) => programCode))] : [];
  seedTestProgramAssignments(db, 'synthetic-demo', ['tester', 'worker'], testPrograms);
  const sampleCases = readJson('tests', 'fixtures', 'sample-cases.json');
  const sentStaffInvites = [];
  const sendTestStaffInvite = sendStaffInvite ?? Object.assign(
    async (invitation) => { sentStaffInvites.push(invitation); },
    { testOnlyAllowLocalHosts: true, configuredFor: () => true, verifyDomain: async () => true },
  );
  const getTestClerkEmail = getVerifiedClerkEmail ?? (async (clerkId) => `${String(clerkId).replace(/^user_/i, '').toLowerCase()}@example.invalid`);
  seedSampleCases(db, sampleCases, { clock: fixedClock });
  if (seedDocumentRetentionPolicy) seedSyntheticRetentionPolicy(db, 'synthetic-demo');
  const rules = loadRuleSets(join(root, 'rules'));
  const partnerRules = checkAbawdRules(readJson('rules', 'abawd', 'abawd-pl119-21.json'));
  const abawdEarlierRules = [checkAbawdRules(readJson('rules', 'abawd', 'abawd-pl118-5.json'))];
  const medicaidRules = checkMedicaidCommunityEngagementRules(readJson('rules', 'medicaid', 'medicaid-community-engagement-pl119-21.json'));
  const neutralHostnames = neutralEntry
    ? [...new Set(['localhost', '127.0.0.1', '[::1]', ...extraNeutralHostnames])]
    : [];
  let tenants;
  let defaultAgencyId;
  if (multiAgency) {
    const profiles = readJson('config', 'iee-agency-profiles.json').profiles;
    const runtimeConfig = createAgencyRuntime({ profiles, runtime: readJson('config', 'agency-runtime.json') });
    tenants = runtimeConfig.agencies.map((agency) => {
      let tenantDb = db;
      let tenantUploads = uploads;
      if (agency.agencyId !== 'synthetic-demo') {
        tenantDb = openDatabase(':memory:');
        tenantUploads = mkdtempSync(join(tmpdir(), `income-uploads-${agency.agencyId}-`));
        agencyDbs.set(agency.agencyId, tenantDb);
        agencyUploads.set(agency.agencyId, tenantUploads);
        const tenantStaff = createStaffAuth({ db: tenantDb, clock: fixedClock });
        tenantStaff.createUser({ username: 'tester', displayName: `${agency.profile.displayName} Admin`, role: 'admin', password: TEST_PASSWORD }, 'test setup');
        tenantStaff.createUser({ username: 'worker', displayName: `${agency.profile.displayName} Worker`, role: 'caseworker', password: TEST_PASSWORD }, 'test setup');
        seedTestProgramAssignments(tenantDb, agency.agencyId, ['tester', 'worker'], testPrograms);
        seedSampleCases(tenantDb, sampleCases, { clock: fixedClock });
        if (seedDocumentRetentionPolicy) seedSyntheticRetentionPolicy(tenantDb, agency.agencyId);
      }
      return {
        ...agency,
        // Legacy role tests deliberately target a tenant on loopback. Neutral
        // entry tests opt in to the production routing instead.
        hostnames: agency.agencyId === 'synthetic-demo' && !neutralEntry
          ? [...agency.hostnames, ...agency.verifiedHostnames, 'localhost', '127.0.0.1', '[::1]']
          : [...agency.hostnames, ...agency.verifiedHostnames],
        options: { ...agency.options, helpPhone: '555-0100' },
        db: tenantDb,
        documentStore: createDocumentStore(tenantUploads),
        partnerRules,
        medicaidCommunityEngagementRules: agency.medicaidPartnerRuleSetId === medicaidRules.id ? medicaidRules : null,
      };
    });
    defaultAgencyId = runtimeConfig.defaultAgencyId;
  } else {
    const profile = readJson('config', 'iee-agency-profiles.json').profiles[0];
    const hostnames = [...profile.hostnames];
    if (!neutralEntry) hostnames.push('localhost', '127.0.0.1', '[::1]');
    tenants = [{
      agencyId: profile.agencyId,
      profile,
      hostnames: [...new Set(hostnames)],
      options: { agencyName: profile.displayName, helpPhone: '555-0100' },
      db,
      documentStore: createDocumentStore(uploads),
      partnerRules,
      medicaidCommunityEngagementRules: null,
    }];
  }
  if (tenants && vitaStoreForAgency) {
    for (const tenant of tenants) Object.assign(tenant, vitaStoreForAgency(tenant.agencyId));
  }
  const server = createServer({
    staffAuthMode,
    ...(neutralEntry ? { neutralHostnames } : {}),
    workspacePreferences,
    tenants,
    ...(multiAgency ? { defaultAgencyId } : {}),
    platformReferenceJournal,
    ruleSets: rules,
    snapJurisdictionDeductions: loadJurisdictionDeductions(join(root, 'rules', 'snap-jurisdiction-deductions'), rules),
    abawdRules: partnerRules,
    abawdEarlierRules,
    partnerApiSpec: readJson('spec', 'abawd-partner-api.openapi.json'),
    options: { agencyName: 'Test Agency', caseworkerName: 'Test Caseworker', helpPhone: '555-0100' },
    employerRecords: createEmployerRecordSource(readJson('sample', 'employer-records.json')),
    documentStore: createDocumentStore(uploads),
    publicDirectory: join(root, 'public'),
    clock: fixedClock,
    rateLimits,
    partnerLimits,
    preview,
    vitaScreening,
    programReferenceStore,
    platformReferenceDb, medicaidRenewalRuleStore, findVerifiedClerkAccount,
    readQcRelease,
    aiProviderAdapters,
    identityDirectory,
    telnyxWebhookPublicKey,
    supportContentEncryptionKey,
    logger,
    inboundPhoneNumbersByAgency,
    inboundSmsEnabledByAgency,
    jurisdictionIncomeSources,
    communicationProviderStatus: {
      async overview() {
        return {
          providers: {
            email: { name: 'Resend', status: 'not_configured' },
            sms: { name: 'Phone/SMS provider', status: 'not_connected' },
            voice: { name: 'Phone/SMS provider', status: 'not_connected' },
          },
          contactCenter: {
            source: 'Built-in contact-center controls', status: 'adapted', mode: 'synthetic',
            capabilities: [
              'practice_queue', 'hold_resume', 'warm_transfer', 'call_end',
              'callback_reminders', 'draft_guidance', 'compliance_status', 'synthetic_performance',
            ],
            liveCallsEnabled: false,
          },
          liveDeliveryEnabled: false,
          callRecordingEnabled: false,
          liveDeliveryBlockedBy: ['Agency consent', 'Approved retention policy', 'Approved sender identity', 'Operations approval'],
          liveCallingBlockedBy: ['Connected phone/SMS provider', 'Agency consent', 'Approved retention policy', 'Approved caller identity', 'Operations approval'],
        };
      },
    },
    platformOwner,
    sendStaffInvite: sendTestStaffInvite,
    canApproveInvitationSender,
    getVerifiedClerkEmail: getTestClerkEmail,
  });
  if (staffAuthMode === 'clerk' && seedInvitationSender) {
    for (const [agencyId, tenantDb] of agencyDbs) {
      const service = createAgencyInvitationSender({ db: tenantDb, agencyId, clock: fixedClock });
      const actor = { id: tenantDb.prepare('SELECT id FROM staff_users WHERE username = ?').get('tester').id };
      const { version } = service.save(0, actor, {
        displayName: 'Synthetic Invitation Team',
        fromEmail: `invitations@${agencyId}.example.invalid`,
        replyTo: `staff-support@${agencyId}.example.invalid`,
      });
      service.decide(version, actor, true);
    }
  }
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function httpCall(path, { method = 'GET', headers = {}, body } = {}) {
    const host = headers.host ?? `127.0.0.1:${port}`;
    const requestHeaders = { ...headers, host };
    delete requestHeaders.host;
    return new Promise((resolve, reject) => {
      const request = httpRequest({ hostname: '127.0.0.1', port, path, method, headers: { ...requestHeaders, host } }, (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => resolve({
          status: response.statusCode,
          text: Buffer.concat(chunks).toString('utf8'),
          headers: new Headers(response.headers),
        }));
      });
      request.on('error', reject);
      request.end(body);
    });
  }

  let cookie = null;

  async function call(path, { method = 'GET', body, headers = {}, rawBody, anonymous = false, as } = {}) {
    const requestHeaders = { ...headers };
    const useCookie = as !== undefined ? as : anonymous ? null : cookie;
    if (useCookie) requestHeaders.cookie = useCookie;
    let requestBody;
    if (rawBody !== undefined) requestBody = rawBody;
    else if (body !== undefined) {
      requestHeaders['content-type'] = 'application/json';
      requestBody = JSON.stringify(body);
    }
    const response = await httpCall(new URL(path, baseUrl).pathname + new URL(path, baseUrl).search, { method, headers: requestHeaders, body: requestBody });
    const text = response.text;
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: response.status, json, text, headers: response.headers };
  }

  // Signs in over HTTP and returns the cookie to pass as `as`. With no argument it signs the default user in for later calls.
  async function signIn(username, password = TEST_PASSWORD, host = '127.0.0.1') {
    const response = await httpCall('/api/auth/signin', { method: 'POST', headers: { host, 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    const set = response.headers.get('set-cookie');
    return { status: response.status, cookie: set ? set.split(';')[0] : null, json: JSON.parse(response.text) };
  }
  // A person signs in with an access code a staff member issued. Returns the cookie to pass as `as`.
  async function personSignIn(personId, code, host = '127.0.0.1') {
    const response = await httpCall('/api/person/signin', { method: 'POST', headers: { host, 'content-type': 'application/json' }, body: JSON.stringify({ personId, code }) });
    const set = response.headers.get('set-cookie');
    return { status: response.status, cookie: set ? set.split(';')[0] : null, json: JSON.parse(response.text), setCookie: set };
  }
  // Staff issue a code, then the person signs in with it.
  async function personSession(personId, host = '127.0.0.1') {
    const issued = await call(`/api/admin/people/${personId}/access-code`, { method: 'POST', body: {}, headers: { host }, as: (await signIn('tester', TEST_PASSWORD, host)).cookie });
    return { ...(await personSignIn(personId, issued.json.code, host)), code: issued.json.code };
  }
  async function applicantSession(applicationNumber) {
    const caseId = db.prepare('SELECT id FROM cases WHERE application_number = ?').get(applicationNumber).id;
    const issued = await call(`/api/cases/${caseId}/applicant-access`, { method: 'POST', body: {}, as: (await signIn('tester')).cookie });
    const signed = await call('/api/applicant/signin', { method: 'POST', body: { applicationNumber, code: issued.json.code }, anonymous: true });
    return { ...signed, code: issued.json.code, cookie: signed.headers.get('set-cookie')?.split(';')[0] ?? null };
  }
  async function incomeConsent(applicationNumber, sourceMode, applicantCookie) {
    const application = await call(`/api/applications/${applicationNumber}`, { as: applicantCookie });
    return call(`/api/applications/${applicationNumber}/income-consent`, {
      method: 'POST', as: applicantCookie,
      body: { accepted: true, sourceMode, noticeId: application.json.incomeConsentNoticeIds[sourceMode] },
    });
  }
  if (signedIn) cookie = (await signIn('tester')).cookie;

  return {
    server,
    tenants,
    neutralHostnames,
    staff,
    sentStaffInvites,
    signIn,
    personSignIn,
    personSession,
    applicantSession,
    incomeConsent,
    db,
    agencyDbs,
    agencyUploads,
    port,
    baseUrl,
    call,
    caseIdFor: (applicationNumber) => db.prepare('SELECT id FROM cases WHERE application_number = ?').get(applicationNumber).id,
    caseIdForAgency: (agencyId, applicationNumber) => agencyDbs.get(agencyId).prepare('SELECT id FROM cases WHERE application_number = ?').get(applicationNumber).id,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      for (const tenantDb of agencyDbs.values()) tenantDb.close();
      for (const directory of agencyUploads.values()) rmSync(directory, { recursive: true, force: true });
    },
  };
}
