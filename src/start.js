import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRuntimeConfig } from './config/runtimeConfig.js';
import { createLogger, safeErrorMessage } from './observability/logger.js';
import { startRateLimitCleanup } from './server/rateLimiter.js';
import { loadRuleSets } from './calculation/snapRules.js';
import { loadJurisdictionDeductions } from './calculation/snapJurisdictionDeductions.js';
import { createServer } from './server/createServer.js';
import { createAgencyRouter } from './server/agencyRouter.js';
import { createOidcGateway } from './server/oidcGateway.js';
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

const bootstrapLogger = createLogger({
  format: process.env.LOG_FORMAT === 'json' || process.env.K_SERVICE ? 'json' : 'text',
  service: process.env.K_SERVICE?.trim() || 'tax-and-benefits-jawn',
  revision: process.env.K_REVISION?.trim() || 'local',
});
let logger = bootstrapLogger;
let platformPool = null;
let server = null;
let stopRateLimitCleanup = () => {};
let tenants = [];
let stage = 'runtime_configuration';

try {
  const runtimeConfig = parseRuntimeConfig(process.env, { root });
  logger = createLogger({
    format: runtimeConfig.logFormat,
    service: runtimeConfig.serviceName,
    revision: runtimeConfig.serviceRevision,
  });

  if (!runtimeConfig.secretsConfigured.rateLimitSecret) {
    logger.warn('rate_limit.secret_not_set', {
      message: 'RATE_LIMIT_SECRET is not set. Rate limit counts reset on restart and are not shared between instances.',
    });
  }

  stage = 'application_configuration';
  const paSharedRuleStorage = process.env.PA_SHARED_RULES_STORAGE ?? 'files';
  if (!['files', 'postgres'].includes(paSharedRuleStorage)) {
    throw new Error('PA_SHARED_RULES_STORAGE must be either "files" or "postgres".');
  }

  stage = 'database_pool_creation';
  platformPool = createPostgresPool({ logger });
  const { port, host, dataDirectory, previewHostname, neutralHostnames } = runtimeConfig;
  stage = 'platform_database_setup';
  await setupPlatformDatabase(platformPool);
  mkdirSync(dataDirectory, { recursive: true });
  const postgresProgramReferenceStore = createPostgresProgramReferenceStore(platformPool);
  stage = 'platform_reference_loading';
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

  stage = 'application_configuration';
  const ruleSets = loadRuleSets(join(root, 'rules'));
  const snapJurisdictionDeductions = loadJurisdictionDeductions(join(root, 'rules', 'snap-jurisdiction-deductions'), ruleSets);
  const jurisdictionIncomeSources = readJsonFile('config', 'jurisdiction-snap-sources.json');
  tenants = [];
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
    trustProxy: runtimeConfig.trustProxy,
    platformOwner,
    sendStaffInvite,
    logger,
    communicationProviderStatus: createCommunicationProviderStatus({
      staffInvitationDomainsConfigured: sendStaffInvite.hasConfiguredDomains,
    }),
    aiProviderAdapters: createConfiguredAiProviderAdapters(),
    telnyxWebhookPublicKey: process.env.TELNYX_WEBHOOK_PUBLIC_KEY,
    getVerifiedClerkEmail: async (_subjectId, request) => (
      request?.oidcIdentity?.emailVerified ? request.oidcIdentity.email : null
    ),
    findVerifiedClerkAccount: async () => null,
  });

  const router = createAgencyRouter({
    tenants,
    neutralHostnames,
    entryServer: application,
    logger,
    healthCheck: async () => {
      await platformPool.query('SELECT 1 AS healthy');
    },
  });
  server = createOidcGateway({
    router,
    tenants,
    neutralHostnames,
    publicDirectory: join(root, 'public'),
    preview: Boolean(previewHostname),
    logger,
  });

  stopRateLimitCleanup = startRateLimitCleanup({ pool: platformPool, logger });

  stage = 'platform_owner_check';
  const ownerClaimed = await platformOwner.hasOwner();
  stage = 'server_listen';
  await new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
  server.on('error', (error) => logger.error('server.error', { reason: safeErrorMessage(error), error }));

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

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      logger.info('server.stopping', { message: `Received ${signal}; closing server cleanly.`, signal });
      stopRateLimitCleanup();
      server.close(async (error) => {
        if (error) logger.error('server.shutdown_failed', { reason: safeErrorMessage(error), error });
        for (const tenant of tenants) {
          tenant.db.close();
        }
        try {
          await platformPool.end();
        } catch (poolError) {
          logger.error('database.shutdown_failed', { reason: safeErrorMessage(poolError), error: poolError });
          process.exitCode = 1;
        }
      });
    });
  }
} catch (error) {
  logger.error('startup.failed', {
    stage,
    message: `Startup failed during ${stage}.`,
    reason: safeErrorMessage(error),
    error,
  });
  stopRateLimitCleanup();
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  for (const tenant of tenants) {
    try {
      tenant.db.close();
    } catch (closeError) {
      logger.error('startup.tenant_cleanup_failed', { stage, reason: safeErrorMessage(closeError), error: closeError });
    }
  }
  if (platformPool) {
    try {
      await platformPool.end();
    } catch (closeError) {
      logger.error('startup.database_cleanup_failed', { stage, reason: safeErrorMessage(closeError), error: closeError });
    }
  }
  process.exitCode = 1;
}
