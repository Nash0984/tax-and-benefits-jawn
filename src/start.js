import { readFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { verifyAuditLog } from './audit/auditLog.js';
import { loadRuleSets } from './calculation/snapRules.js';
import { loadJurisdictionDeductions } from './calculation/snapJurisdictionDeductions.js';
import { checkAbawdRules } from './partners/abawdRules.js';
import { checkMedicaidCommunityEngagementRules } from './calculation/checkMedicaidCommunityEngagement.js';
import { openDatabase } from './database/openDatabase.js';
import { createDocumentStore } from './documents/documentStore.js';
import { createEmployerRecordSource } from './income/employerRecordSource.js';
import { createServer } from './server/createServer.js';
import { createStaffAuth } from './auth/staffAuth.js';
import { createIeeAdapterRegistry } from './eligibility/adapterRegistry.js';
import { createSyntheticSnapAdapter } from './eligibility/syntheticSnapAdapter.js';
import { listAgencyProfiles } from './eligibility/agencyProfile.js';
import { agencyDataDirectory } from './tenancy/agencyStorage.js';
import { createAgencyRouter } from './server/agencyRouter.js';
import { createAgencyRuntime } from './eligibility/agencyRuntime.js';
import { createClerkGateway } from './server/clerkGateway.js';
import { createPlatformOwner, openPlatformDatabase } from './platform/platformOwner.js';
import { createResendStaffInviteSender } from './messaging/resendStaffInvite.js';
import { createCommunicationProviderStatus } from './messaging/communicationProviderStatus.js';
import { clerkClient } from '@clerk/express';
import { createWorkspacePreferences } from './auth/workspacePreferences.js';
import { createConfiguredAiProviderAdapters } from './ai/providerAdapters.js';
import { createDevelopmentPreviewStorage } from './server/developmentPreview.js';
import { createFederalSnapScreeningReferenceStore } from './rules/snapScreeningReferenceStore.js';
import { createProgramReferenceStore } from './rules/programReferenceStore.js';
import { sameCode } from './identifiers/codeIdentity.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJsonFile = (...parts) => JSON.parse(readFileSync(join(root, ...parts), 'utf8'));

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const previewHostname = process.env.DEVELOPMENT_PREVIEW_HOST ?? process.env.REPLIT_DEV_DOMAIN;
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT must be a number from 1 to 65535.');
  process.exit(1);
}
const dataDirectory = resolve(process.env.DATA_DIRECTORY ?? join(root, 'data'));
mkdirSync(dataDirectory, { recursive: true });
const platformDb = openPlatformDatabase(join(dataDirectory, 'platform.db'));
const programReferenceStore = createProgramReferenceStore(platformDb);
const platformOwner = createPlatformOwner({ db: platformDb });
const workspacePreferences = createWorkspacePreferences({ db: platformDb });

const options = { helpPhone: '[PHONE NUMBER]', ...readJsonFile('agency-options.json') };
const ruleSets = loadRuleSets(join(root, 'rules'));
const snapJurisdictionDeductions = loadJurisdictionDeductions(join(root, 'rules', 'snap-jurisdiction-deductions'), ruleSets);
const clerkDevelopment = process.env.NODE_ENV !== 'production' && process.env.CLERK_SECRET_KEY?.startsWith('sk_test_');
const vitaScreening = clerkDevelopment ? {
  readFederal: createFederalSnapScreeningReferenceStore(platformDb, ruleSets),
} : null;
const ieeProfileConfig = readJsonFile('config', 'iee-agency-profiles.json');
const agencyProfiles = listAgencyProfiles(ieeProfileConfig.profiles);
const profilesById = new Map(agencyProfiles.map((profile) => [profile.agencyId, profile]));
const runtimeConfig = readJsonFile('config', 'agency-runtime.json');
const invitationApproverAgencies = new Set((process.env.STAFF_INVITE_AGENCY_OWNER_APPROVAL ?? '').split(',').map((id) => id.trim()).filter(Boolean));
if ([...invitationApproverAgencies].some((id) => !runtimeConfig.agencies.some((agency) => agency.agencyId === id))) {
  throw new Error('STAFF_INVITE_AGENCY_OWNER_APPROVAL must list only configured agency IDs.');
}
const jurisdictionIncomeSources = readJsonFile('config', 'jurisdiction-snap-sources.json');
const defaultAgencyId = runtimeConfig.defaultAgencyId;
const legacyDataAgencyId = ieeProfileConfig.legacyDataAgencyId;
if (defaultAgencyId !== ieeProfileConfig.defaultAgencyId
  || (defaultAgencyId !== null && !profilesById.has(defaultAgencyId))
  || !profilesById.has(legacyDataAgencyId)) {
  throw new Error('The default and legacy-storage agency IDs must match configured agency profiles.');
}
const agencyRuntime = createAgencyRuntime({
  profiles: agencyProfiles,
  runtime: { ...runtimeConfig, defaultAgencyId },
});
const ieeAdapterRegistry = createIeeAdapterRegistry({
  profiles: agencyProfiles,
  adapters: [createSyntheticSnapAdapter({ agencyIds: agencyProfiles.map((profile) => profile.agencyId) })],
  ruleSetIdsByProgram: {
    SNAP: ruleSets.filter((ruleSet) => sameCode(ruleSet.program, 'SNAP')).map(({ id, stateCodes }) => ({ id, stateCodes })),
    MEDICAID: [],
  },
});
const employerRecords = createEmployerRecordSource(readJsonFile('sample', 'employer-records.json'));
const partnerRuleSet = checkAbawdRules(readJsonFile('rules', 'abawd', 'abawd-pl119-21.json'));
const abawdEarlierRules = [checkAbawdRules(readJsonFile('rules', 'abawd', 'abawd-pl118-5.json'))];
const medicaidCommunityEngagementRules = checkMedicaidCommunityEngagementRules(
  readJsonFile('rules', 'medicaid', 'medicaid-community-engagement-pl119-21.json'));
const partnerRuleSets = new Map([[partnerRuleSet.id, partnerRuleSet]]);
const neutralHostnames = [...new Set([...agencyRuntime.neutralHostnames, ...(previewHostname ? [previewHostname] : [])])];

const tenants = agencyRuntime.agencies.map((agency) => {
  const tenantDirectory = agencyDataDirectory(dataDirectory, agency.agencyId, legacyDataAgencyId);
  mkdirSync(tenantDirectory, { recursive: true });
  const db = openDatabase(join(tenantDirectory, 'app.db'));
  const staffAuth = createStaffAuth({ db });
  const ownerSetupRequired = !staffAuth.hasOwner();
  const partnerRules = partnerRuleSets.get(agency.partnerRuleSetId);
  if (!partnerRules) throw new Error(`Agency ${agency.agencyId} references an unavailable partner rule set.`);
  if (agency.medicaidPartnerRuleSetId && agency.medicaidPartnerRuleSetId !== medicaidCommunityEngagementRules.id) {
    throw new Error(`Agency ${agency.agencyId} references an unavailable Medicaid partner rule set.`);
  }
  const agencyOptions = {
    ...agency.options,
    helpPhone: agency.agencyId === defaultAgencyId && agency.options.helpPhone === '[PHONE NUMBER]'
      ? options.helpPhone
      : agency.options.helpPhone,
  };
  const hostnames = [...new Set([
    ...agency.hostnames,
    ...agency.profile.hostnames,
    ...agency.verifiedHostnames,
  ])];
  const documentStore = createDocumentStore(join(tenantDirectory, 'uploads'));
  // Separate test product store. The signing key is process-local and never
  // persisted or used outside this embedded development exchange.
  const vitaSourceDb = vitaScreening && agency.profile.stateCode
    ? new DatabaseSync(join(tenantDirectory, 'vita-test-referrals.db')) : null;
  return {
    agencyId: agency.agencyId,
    profile: agency.profile,
    hostnames,
    verifiedHostnames: agency.verifiedHostnames,
    db,
    vitaSourceDb,
    vitaBoundaryKey: vitaSourceDb ? randomBytes(32) : null,
    documentStore,
    options: agencyOptions,
    partnerRules,
    partnerRuleSetId: agency.partnerRuleSetId,
    medicaidCommunityEngagementRules: agency.medicaidPartnerRuleSetId ? medicaidCommunityEngagementRules : null,
    inboundPhoneNumbers: agency.inboundPhoneNumbers,
    inboundSmsEnabled: agency.inboundSmsEnabled,
    ownerSetupRequired,
  };
});
// Shared request dispatcher; tenant databases/uploads and ordinary exact-host
// selection remain separate. Only audited platform grants can select another store.
const sendStaffInvite = createResendStaffInviteSender();
const application = createServer({
  jurisdictionIncomeSources,
  programReferenceStore,
  platformReferenceDb: platformDb,
  tenants, defaultAgencyId, neutralHostnames, workspacePreferences,
  developmentPreviewStorage: createDevelopmentPreviewStorage({ db: platformDb }),
  vitaScreening,
  ruleSets, snapJurisdictionDeductions, abawdRules: partnerRuleSet, abawdEarlierRules,
  partnerApiSpec: readJsonFile('spec', 'abawd-partner-api.openapi.json'), options,
  employerRecords, publicDirectory: join(root, 'public'),
  preview: Boolean(previewHostname), staffAuthMode: 'clerk', platformOwner,
  sendStaffInvite,
  communicationProviderStatus: createCommunicationProviderStatus({
    staffInvitationDomainsConfigured: sendStaffInvite.hasConfiguredDomains,
  }),
  canApproveInvitationSender: (user, agencyId) => user.isOwner === true && invitationApproverAgencies.has(agencyId),
  aiProviderAdapters: createConfiguredAiProviderAdapters(),
  telnyxWebhookPublicKey: process.env.TELNYX_WEBHOOK_PUBLIC_KEY,
  getVerifiedClerkEmail: async (clerkId) => {
    const identity = await clerkClient.users.getUser(clerkId);
    const primary = identity.emailAddresses.find((address) => address.id === identity.primaryEmailAddressId);
    return primary?.verification?.status === 'verified' ? primary.emailAddress : null;
  },
  findVerifiedClerkAccount: async (email) => {
    const { data } = await clerkClient.users.getUserList({ emailAddress: [email], limit: 2 });
    const matches = data.filter((identity) => identity.emailAddresses.some((address) =>
      address.id === identity.primaryEmailAddressId && address.verification?.status === 'verified'
      && address.emailAddress.toLowerCase() === email));
    return matches.length === 1 ? matches[0].id : null;
  },
});
for (const tenant of tenants) tenant.server = application;
const router = createAgencyRouter({ tenants, neutralHostnames, entryServer: application, healthCheck: () => platformDb.prepare('SELECT 1 AS healthy').get() });
const server = createClerkGateway({ router, tenants, neutralHostnames, publicDirectory: join(root, 'public'), preview: Boolean(previewHostname) });

server.listen(port, host, () => {
  console.log('Income verification tool is running.');
  console.log(`  Caseworker page: http://localhost:${port}/caseworker.html`);
  console.log(`  Applicant page:  http://localhost:${port}/apply.html`);
  console.log(`  Staff sign in:   http://localhost:${port}/signin.html`);
  console.log(`  Agency stores:   ${tenants.length} isolated synthetic SQLite stores under ${dataDirectory}`);
  if (!platformOwner.hasOwner()) {
    console.log('  Platform owner not claimed. In your private Shell: node scripts/platform-owner.js setup-owner');
    console.log('  Then sign in with Clerk and open /platform-owner.html. Setup codes are never printed in workflow logs.');
  }
  const unclaimedAgencies = tenants.filter((tenant) => tenant.ownerSetupRequired);
  if (unclaimedAgencies.length > 0) {
    console.log('');
    console.log('  Owner setup required. Generate a private setup code in your Shell:');
    for (const tenant of unclaimedAgencies) {
      console.log(`    node scripts/staff-admin.js setup-owner --agency ${tenant.agencyId}`);
    }
    console.log('  Then open /setup.html on that agency hostname. Existing accounts are unchanged.');
    console.log('');
  }
  console.log(`  IEE adapter config: ${ieeAdapterRegistry.agencyProfiles.length} synthetic profiles; no live connections.`);
  for (const tenant of tenants) {
    const audit = verifyAuditLog(tenant.db);
    console.log(`  ${tenant.agencyId} audit: ${audit.ok ? `${audit.checked} entries, chain intact` : `BROKEN at entry ${audit.firstBadSequence}`}`);
  }
  console.log('Press Ctrl+C to stop.');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => {
      for (const tenant of tenants) {
        tenant.vitaSourceDb?.close();
        tenant.db.close();
      }
      platformDb.close();
      process.exit(0);
    });
  });
}
