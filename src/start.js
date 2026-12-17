import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clerkClient } from '@clerk/express';
import { parseRuntimeConfig } from './config/runtimeConfig.js';
import { createLogger } from './observability/logger.js';
import { loadRuleSets } from './calculation/snapRules.js';
import { loadJurisdictionDeductions } from './calculation/snapJurisdictionDeductions.js';
import { createServer } from './server/createServer.js';
import { createAgencyRouter } from './server/agencyRouter.js';
import { createClerkGateway } from './server/clerkGateway.js';
import { createPostgresPool } from './database/postgresPool.js';
import { setupPlatformDatabase } from './database/postgresSetup.js';
import { createPostgresPlatformOwner } from './platform/postgresPlatformOwner.js';
import { createResendStaffInviteSender } from './messaging/resendStaffInvite.js';
import { createCommunicationProviderStatus } from './messaging/communicationProviderStatus.js';
import { createPostgresWorkspacePreferences } from './auth/postgresWorkspacePreferences.js';
import { createConfiguredAiProviderAdapters } from './ai/providerAdapters.js';
import { createPostgresProgramReferenceStore } from './rules/postgresProgramReferenceStore.js';
import { createProgramReferenceStore } from './rules/programReferenceStore.js';
import { createPostgresProgramReferenceReleaseJournal } from './rules/postgresProgramReferenceReleaseJournal.js';
import { installedSharedRules } from './rules/shared/release.js';
import { createPostgresPaProgramSharedRuleStore } from './rules/shared/postgresPaProgramStore.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJsonFile = (...parts) => JSON.parse(readFileSync(join(root, ...parts), 'utf8'));

const paSharedRuleStorage = process.env.PA_SHARED_RULES_STORAGE ?? 'files';
if (!['files', 'postgres'].includes(paSharedRuleStorage)) {
  throw new Error('PA_SHARED_RULES_STORAGE must be either "files" or "postgres".');
}

const platformPool = createPostgresPool();

let runtimeConfig;
try {
  runtimeConfig = parseRuntimeConfig(process.env, { root });
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const logger = createLogger({
  format: runtimeConfig.logFormat,
  service: runtimeConfig.serviceName,
  revision: runtimeConfig.serviceRevision,
});

const { port, host, dataDirectory, previewHostname, neutralHostnames } = runtimeConfig;
await setupPlatformDatabase(platformPool);
mkdirSync(dataDirectory, { recursive: true });
const postgresProgramReferenceStore = createPostgresProgramReferenceStore(platformPool);
const [reviewedReferences, stagedReferences] = await Promise.all([
  postgresProgramReferenceStore.reviewedReferences(),
  postgresProgramReferenceStore.staged(),
]);
const programReferenceStore = createProgramReferenceStore({
  references: reviewedReferences,
  candidates: stagedReferences.batches,
});
const platformReferenceJournal = await createPostgresProgramReferenceReleaseJournal(platformPool, {
  baseReferences: programReferenceStore.reviewedReferences(),
});
const sharedRuleRelease = paSharedRuleStorage === 'postgres'
  ? (await createPostgresPaProgramSharedRuleStore({ pool: platformPool }).load()).release
  : installedSharedRules();
const platformOwner = createPostgresPlatformOwner({ pool: platformPool, sharedRuleRelease });
const workspacePreferences = createPostgresWorkspacePreferences({ pool: platformPool });

const ruleSets = loadRuleSets(join(root, 'rules'));
const snapJurisdictionDeductions = loadJurisdictionDeductions(join(root, 'rules', 'snap-jurisdiction-deductions'), ruleSets);
const jurisdictionIncomeSources = readJsonFile('config', 'jurisdiction-snap-sources.json');
const tenants = [];
// Request routing uses exact configured agency hosts. Platform owners must select
// an agency context before opening casework; that does not create staff membership.
const sendStaffInvite = createResendStaffInviteSender();
const application = createServer({
  jurisdictionIncomeSources,
  programReferenceStore,
  platformReferenceDb: platformPool,
  platformReferenceJournal,
  tenants,
  neutralHostnames,
  workspacePreferences,
  ruleSets,
  snapJurisdictionDeductions,
  partnerApiSpec: readJsonFile('spec', 'abawd-partner-api.openapi.json'),
  publicDirectory: join(root, 'public'),
  preview: Boolean(previewHostname),
  staffAuthMode: 'clerk',
  platformOwner,
  sendStaffInvite,
  communicationProviderStatus: createCommunicationProviderStatus({
    staffInvitationDomainsConfigured: sendStaffInvite.hasConfiguredDomains,
  }),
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

const router = createAgencyRouter({
  tenants,
  neutralHostnames,
  entryServer: application,
  healthCheck: async () => {
    await platformPool.query('SELECT 1 AS healthy');
  },
});
const server = createClerkGateway({
  router,
  tenants,
  neutralHostnames,
  publicDirectory: join(root, 'public'),
  preview: Boolean(previewHostname),
});

const ownerClaimed = await platformOwner.hasOwner();
server.listen(port, host, () => {
  logger.info('server.started', {
    message: 'Benefits and services platform is running.',
    host,
    port,
    environment: runtimeConfig.environment,
    isCloudRun: runtimeConfig.isCloudRun,
    storageBackend: runtimeConfig.documentStorage.backend,
    sharedRuleStorage: paSharedRuleStorage,
    tenantCount: tenants.length,
    platformOwnerClaimed: ownerClaimed,
  });
  if (!runtimeConfig.isCloudRun) {
    console.log('Benefits and services platform is running on Neon PostgreSQL.');
    console.log(`  Entry page:      http://localhost:${port}/`);
    console.log(`  Platform owner:  http://localhost:${port}/platform-owner.html`);
    console.log(`  Staff sign in:   http://localhost:${port}/signin.html`);
    console.log(`  Agency stores:   ${tenants.length} configured agency stores`);
    console.log(`  Shared rules:    ${paSharedRuleStorage}`);
    if (!ownerClaimed) {
      console.log('  Platform owner not claimed. In your private Shell: node scripts/platform-owner.js setup-owner');
      console.log('  Then sign in with Clerk and open /platform-owner.html. Setup codes are never printed in workflow logs.');
    }
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    logger.info('server.stopping', { message: `Received ${signal}; closing server cleanly.`, signal });
    server.close(async () => {
      for (const tenant of tenants) {
        tenant.db.close();
      }
      await platformPool.end();
      process.exit(0);
    });
  });
}
