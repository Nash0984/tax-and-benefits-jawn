import { createServer as createHttpServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import { AppError } from '../errors.js';
import { registerProgramCaseRoutes } from './routes/programCaseRoutes.js';
import { agencyReviewedReferences, registerProgramReferenceCoverageRoutes } from './routes/programReferenceCoverageRoutes.js';
import { registerProgramReferencePublicationRoutes } from './routes/programReferencePublicationRoutes.js';
import { createProgramReferenceReleaseJournal, withProgramReferenceReleases } from '../rules/programReferenceReleaseJournal.js';
import { createProgramReferencePublisherGrants } from '../rules/programReferencePublisherGrants.js';
import { programReferenceSuggestions } from '../rules/programReferenceSuggestions.js';
import { isPostgresPool } from '../database/postgresPool.js';
import {
  createPostgresProgramReferencePublisherGrants,
  createPostgresProgramReferenceSuggestions,
} from '../rules/postgresProgramReferenceStore.js';
import { createPostgresMedicaidRenewalRuleStore } from '../database/postgresMedicaidRenewalRuleStore.js';
import { registerQcCorrectionRoutes } from './routes/qcCorrectionRoutes.js';
import { registerQcReleaseRoutes } from './routes/qcReleaseRoutes.js';
import { MAXIMUM_DOCUMENT_BYTES } from '../documents/documentStore.js';
import { registerPlatformMcpRoutes } from './routes/platformMcpRoutes.js';
import { registerPlatformOwnerAccountRoutes } from './routes/platformOwnerAccountRoutes.js';
import { registerPlatformAgencyRegistryRoutes } from './routes/platformAgencyRegistryRoutes.js';
import { registerInterviewRoutes } from './routes/interviewRoutes.js';
import { registerSharedRuleRoutes } from './routes/sharedRuleRoutes.js';
import { registerPersonSessionRoutes } from './routes/personSessionRoutes.js';
import { registerResidentRoutes } from './routes/residentRoutes.js';
import { registerPublicApplicationRoutes } from './routes/publicApplicationRoutes.js';
import { registerResidentVitaScreeningRoutes } from './routes/residentVitaScreeningRoutes.js';
import { registerVitaPracticeRoutes } from './routes/vitaPracticeRoutes.js';
import { registerSupportRoutes } from './routes/supportRoutes.js';
import { registerApplicantRoutes } from './routes/applicantRoutes.js';
import { registerCaseRoutes } from './routes/caseRoutes.js';
import { registerEntryRoutes } from './routes/entryRoutes.js';
import { registerPartnerMembershipRoutes } from './routes/partnerMembershipRoutes.js';
import { registerPlatformOwnerRoutes } from './routes/platformOwnerRoutes.js';
import { registerStaffAdminRoutes } from './routes/staffAdminRoutes.js';
import { registerPartnerAndRulesRoutes } from './routes/partnerAndRulesRoutes.js';
import { createPostgresRateLimiter, createRateLimiter } from './rateLimiter.js';
import { isLoopbackHostname, normalizeHostHeader } from './agencyRouter.js';
import { verifyTelnyxInboundWebhook } from '../messaging/telnyxInboundWebhook.js';
import { createCommunicationProviderStatus } from '../messaging/communicationProviderStatus.js';
import { getProgramCatalog } from '../programs/programCatalog.js';
import { getFinderOptions, screenEligibility } from '../programs/eligibilityFinder.js';
import { createAiProviderRegistry } from '../ai/providerRegistry.js';
import { createClerkIdentityDirectory } from '../platform/clerkIdentityDirectory.js';
import { buildAgencyRuntimes, runRetentionSweep } from './buildAgencyRuntime.js';
import { createStaticHandler } from './staticHandler.js';
import { createLogger } from '../observability/logger.js';
import {
  APPLICANT_COOKIE,
  checkRequestOrigin,
  clientIpForRequest,
  INTERVIEW_DRAFT_COOKIE,
  JSON_BODY_LIMIT,
  pageSecurityHeadersFor,
  PERSON_COOKIE,
  PLATFORM_AGENCY_COOKIE,
  PUBLIC_APPLICATION_COOKIE,
  readBody,
  readCookie,
  readJson,
  readPlatformAgencyId,
  SECURITY_HEADERS,
  sendJson,
  SESSION_COOKIE,
  sessionCookie,
} from './httpHelpers.js';

export const DEFAULT_RATE_LIMITS = { publicPostsPerMinute: 300, signInsPerMinute: 30 };

export function createServer({
  db, tenants: configuredTenants, defaultAgencyId, neutralHostnames = [], workspacePreferences = null,
  ruleSets, snapJurisdictionDeductions = [], abawdRules, abawdEarlierRules = [], partnerApiSpec,
  medicaidCommunityEngagementRules = null,
  options, employerRecords, documentStore, publicDirectory, clock = () => new Date(), rateLimits = {},
  partnerLimits = {}, preview = false, staffAuthMode, trustProxy = false, rateLimitPool = null,
  rateLimitSecret = process.env.RATE_LIMIT_SECRET?.trim(),
  communicationProviderStatus = createCommunicationProviderStatus(), aiProviderAdapters = [], platformOwner = null,
  identityDirectory = null,
  sendStaffInvite = null, canApproveInvitationSender = () => false, getVerifiedClerkEmail = null,
  telnyxWebhookPublicKey = process.env.TELNYX_WEBHOOK_PUBLIC_KEY,
  supportContentEncryptionKey = process.env.SUPPORT_CONTENT_ENCRYPTION_KEY,
  inboundPhoneNumbersByAgency = {}, inboundSmsEnabledByAgency = {}, jurisdictionIncomeSources = null,
  vitaScreening = null, programReferenceStore = null, platformReferenceDb = null, medicaidRenewalRuleStore = null,
  logger = createLogger({ format: process.env.K_SERVICE ? 'json' : 'text' }),
  platformReferenceJournal: suppliedPlatformReferenceJournal = null,
  findVerifiedClerkAccount = null,
  readQcRelease,
}) {
  if (staffAuthMode !== 'clerk' && staffAuthMode !== 'local') {
    throw new TypeError('Set staffAuthMode explicitly to "clerk" or "local".');
  }
  const requestScope = new AsyncLocalStorage();
  const ownerIdentityDirectory = identityDirectory ?? createClerkIdentityDirectory();
  const tenantInputs = configuredTenants ?? [];
  if (!Array.isArray(tenantInputs)) throw new TypeError('Agency data stores must be provided as a list.');

  const aiProviderRegistry = createAiProviderRegistry(aiProviderAdapters);
  const platformIsPostgres = isPostgresPool(platformReferenceDb);
  const sharedRateLimitPool = isPostgresPool(rateLimitPool)
    ? rateLimitPool
    : (platformIsPostgres ? platformReferenceDb : null);
  const createLimiter = (scope, limit, windowMs) => (
    sharedRateLimitPool
      ? createPostgresRateLimiter({
        pool: sharedRateLimitPool, scope, limit, windowMs, clock, logger, secret: rateLimitSecret,
      })
      : createRateLimiter({ limit, windowMs, clock })
  );

  const sharedMedicaidRenewalRuleStore = medicaidRenewalRuleStore
    ?? (platformIsPostgres ? createPostgresMedicaidRenewalRuleStore(platformReferenceDb) : null);
  const platformReferenceJournal = suppliedPlatformReferenceJournal
    ?? (platformReferenceDb && !platformIsPostgres
      ? createProgramReferenceReleaseJournal(platformReferenceDb, 'shared') : null);
  const platformReferenceGrants = platformReferenceDb
    ? (platformIsPostgres
      ? createPostgresProgramReferencePublisherGrants(platformReferenceDb, 'shared', clock)
      : createProgramReferencePublisherGrants(platformReferenceDb, 'shared', clock))
    : null;
  const platformSuggestionQueue = platformReferenceDb
    ? (platformIsPostgres
      ? createPostgresProgramReferenceSuggestions({ pool: platformReferenceDb, agencyId: 'shared', clock })
      : programReferenceSuggestions({ db: platformReferenceDb, agencyId: 'shared', clock, shared: true }))
    : null;
  const sharedReferences = platformReferenceJournal
    ? withProgramReferenceReleases(programReferenceStore, platformReferenceJournal, { clock })
    : programReferenceStore;

  const { agencies, agencyByHostname } = buildAgencyRuntimes({
    tenantInputs,
    options,
    ruleSets,
    snapJurisdictionDeductions,
    abawdRules,
    abawdEarlierRules,
    employerRecords,
    clock,
    rateLimits,
    defaultRateLimits: DEFAULT_RATE_LIMITS,
    createLimiter,
    partnerLimits,
    aiProviderRegistry,
    sharedMedicaidRenewalRuleStore,
    sharedReferences,
    platformOwner,
    inboundPhoneNumbersByAgency,
    inboundSmsEnabledByAgency,
    jurisdictionIncomeSources,
    vitaScreening,
    supportContentEncryptionKey,
    readQcRelease,
  });

  runRetentionSweep(agencies, logger);
  const retentionTimer = setInterval(() => runRetentionSweep(agencies, logger), 60_000);
  retentionTimer.unref();

  if (defaultAgencyId != null && !agencies.has(defaultAgencyId)) throw new TypeError('The default agency must have a configured data store.');
  if (neutralHostnames.some((host) => normalizeHostHeader(host) !== host || agencyByHostname.has(host))) {
    throw new TypeError('Neutral hosts must be exact and cannot belong to an agency.');
  }
  const trustedHostnames = new Set([...agencyByHostname.keys(), ...neutralHostnames]);
  const isNeutralHost = (hostname) => neutralHostnames.includes(hostname)
    || isLoopbackHostname(hostname) && !agencyByHostname.has(hostname);

  const neutralSignIns = createLimiter('neutral:sign_ins', rateLimits.signInsPerMinute ?? DEFAULT_RATE_LIMITS.signInsPerMinute, 60000);
  const neutralPosts = createLimiter('neutral:public_posts', rateLimits.publicPostsPerMinute ?? DEFAULT_RATE_LIMITS.publicPostsPerMinute, 60000);
  const pageSecurityHeaders = pageSecurityHeadersFor(preview);

  const currentRuntime = () => {
    const runtime = requestScope.getStore();
    if (!runtime) throw new AppError(403, 'agency_scope_required', 'This request has no verified agency scope.');
    return runtime;
  };
  const proxyObject = (key) => new Proxy({}, {
    get(_target, property) {
      const value = currentRuntime()[key]?.[property];
      if (typeof value === 'function') return value.bind(currentRuntime()[key]);
      return value;
    },
  });
  const proxyService = (key) => new Proxy({}, {
    get(_target, property) {
      return (...args) => {
        const service = currentRuntime()[key];
        if (!service) throw new AppError(403, 'program_not_enabled', 'This service is not enabled for this agency.');
        const method = service[property];
        if (typeof method !== 'function') throw new TypeError(`The agency service does not provide ${String(property)}.`);
        return method.apply(service, args);
      };
    },
  });

  const dbForRequest = proxyObject('db');
  const optionsForRequest = proxyObject('options');
  const cases = proxyService('cases');
  const partners = proxyService('partners');
  const partnerEvaluations = proxyService('partnerEvaluations');
  const programCases = proxyService('programCases');
  const qcCorrections = proxyService('qcCorrections');
  const applications = proxyService('applications');
  const staffAuth = proxyService('staffAuth');
  const personAuth = proxyService('personAuth');
  const applicantAuth = proxyService('applicantAuth');
  const residentAccounts = proxyService('residentAccounts');
  const aiProviderSettings = proxyService('aiProviderSettings');
  const rulesEngine = proxyService('rulesEngine');
  const codeDelivery = proxyService('codeDelivery');
  const support = proxyService('support');
  const rulesContext = proxyObject('rulesContext');

  const platformIdentity = async (request) => staffAuthMode === 'clerk' && platformOwner
    ? await platformOwner.ownerForClerk(request.staffClerkId) : null;
  function sessionUser(request) {
    return staffAuthMode === 'clerk' ? staffAuth.userForClerkId(request.staffClerkId) : staffAuth.userForToken(readCookie(request, SESSION_COOKIE));
  }
  const platformPrincipal = async (request) => {
    const owner = await platformIdentity(request);
    return owner ? {
      id: owner.id,
      platformOwnerId: owner.id,
      displayName: 'Platform owner',
      role: 'platform_owner',
      isPlatformOwner: true,
      isOwner: false,
      mustChangePassword: false,
    } : null;
  };
  function requirePlatformService() {
    if (!platformOwner || staffAuthMode !== 'clerk') throw new AppError(503, 'platform_unavailable', 'Platform-owner access is not configured in this environment.');
    return platformOwner;
  }
  const partnerRules = new Proxy({}, {
    get(_target, property) {
      const value = currentRuntime().partnerRules;
      if (!value) throw new AppError(403, 'program_not_enabled', 'Partner services are not enabled for this agency.');
      return value[property];
    },
  });

  const publicPosts = { hit: (...args) => (requestScope.getStore()?.limiters.publicPosts ?? neutralPosts).hit(...args) };
  const signIns = { hit: (...args) => (requestScope.getStore()?.limiters.signIns ?? neutralSignIns).hit(...args) };
  const staffInvitations = { hit: (...args) => currentRuntime().limiters.staffInvitations.hit(...args) };
  const staffInvitationRecipients = { hit: (...args) => currentRuntime().limiters.staffInvitationRecipients.hit(...args) };
  // Public POST routes and sign-ins are counted independently for each agency.
  async function limitRequest(limiter, request, key = clientIpForRequest(request, trustProxy)) {
    const turn = await limiter.hit(key);
    if (!turn.allowed) {
      throw new AppError(429, 'rate_limited', `Too many requests. Wait ${turn.retryAfterSeconds} seconds and try again.`, { retryAfterSeconds: turn.retryAfterSeconds });
    }
  }

  const routes = [];
  // access: 'staff', 'casework', 'admin', 'public', 'clerk', 'account', or
  // 'passwordChange' (a staff member who must still choose a new password).
  const route = (method, pattern, handler, access = 'staff') => routes.push({ method, pattern: new RegExp(`^${pattern}$`), handler, access });
  const publicRoute = (method, pattern, handler) => route(method, pattern, handler, 'public');
  const clerkRoute = (method, pattern, handler) => route(method, pattern, handler, 'clerk');
  const accountRoute = (method, pattern, handler) => route(method, pattern, handler, 'account');
  const personRoute = (method, pattern, handler) => route(method, pattern, handler, 'person');
  const adminRoute = (method, pattern, handler) => route(method, pattern, handler, 'admin');
  const caseworkRoute = (method, pattern, handler) => route(method, pattern, handler, 'casework');
  const snapRoute = (method, pattern, handler, access = 'staff') => route(method, pattern, (match, request, user) => {
    if (access === 'staff' || access === 'admin') currentRuntime().programAccess.requireProgram('SNAP');
    return handler(match, request, user);
  }, access);
  const snapCaseworkRoute = (method, pattern, handler, access = 'casework') => route(method, pattern, (match, request, user) => {
    currentRuntime().programAccess.requireProgram('SNAP');
    return handler(match, request, user);
  }, access);
  const idOf = (match) => Number(match[1]);

  // Every route outside 'public' needs a signed-in staff member. A person who must still choose a new password can do nothing else.
  async function authorize(access, request, match, pathname) {
    if (access === 'applicant') {
      if (request.method === 'POST') await limitRequest(publicPosts, request);
      if (request.staffClerkId && residentAccounts.incomeLink(request.staffClerkId, match[1])) {
        return { applicationNumber: match[1], residentAccount: true };
      }
      const application = applicantAuth.applicationForToken(readCookie(request, APPLICANT_COOKIE));
      if (!application) throw new AppError(401, 'applicant_sign_in_required', 'Sign in with your application number and a new access code to continue.');
      if (application.applicationNumber !== match[1]) throw new AppError(403, 'application_not_available', 'You can only access the application you signed in to.');
      return application;
    }
    if (access === 'public') {
      if (request.method === 'POST') await limitRequest(publicPosts, request);
      return null;
    }
    if (access === 'person') {
      if (request.method === 'POST') await limitRequest(publicPosts, request);
      if (request.staffClerkId && pathname.startsWith('/api/person/program-cases')) {
        const caseId = pathname === '/api/person/program-cases' ? null : match[1];
        const residentPerson = residentAccounts.personForClerk(request.staffClerkId, caseId);
        if (residentPerson) return residentPerson;
      }
      const person = personAuth.personForToken(readCookie(request, PERSON_COOKIE));
      if (!person) throw new AppError(401, 'person_sign_in_required', 'Sign in with your access code to continue.');
      return person;
    }
    if (access === 'account') {
      if (!request.staffClerkId) throw new AppError(401, 'account_sign_in_required', 'Sign in to continue.');
      return { clerkUserId: request.staffClerkId };
    }
    if (access === 'clerk') {
      if (!request.staffClerkId) throw new AppError(401, 'resident_sign_in_required', 'Sign in to your resident account to continue.');
      return { clerkUserId: request.staffClerkId };
    }
    if (staffAuthMode === 'clerk' && access === 'passwordChange') {
      throw new AppError(410, 'use_clerk', 'Manage your session and password through Clerk.');
    }
    const owner = await platformPrincipal(request);
    if (owner) {
      if (access === 'casework') return owner;
      if (access === 'admin') {
        throw new AppError(403, 'agency_administrator_required', 'This action requires an agency administrator account.');
      }
      throw new AppError(403, 'platform_owner_casework_only', 'Platform-owner agency access is limited to casework; this route requires its own staff role.');
    }
    const user = sessionUser(request);
    if (!user) {
      if (await platformIdentity(request)) throw new AppError(409, 'agency_context_required', 'Choose an agency from the platform-owner console before opening casework.');
      if (staffAuthMode === 'clerk' && request.staffClerkId) throw new AppError(403, 'staff_access_required', 'This Clerk account has no active staff access for this agency.');
      throw new AppError(401, 'sign_in_required', 'Sign in to continue.');
    }
    if (user.mustChangePassword && access !== 'passwordChange') throw new AppError(403, 'password_change_required', 'Choose a new password before you continue.');
    if (access === 'admin' && user.role !== 'admin') throw new AppError(403, 'admin_only', 'Only an admin can do that.');
    return user;
  }

  registerProgramCaseRoutes({
    route: caseworkRoute, adminRoute, publicRoute, personRoute, cases: programCases, qcCorrections, agencyRuntime: currentRuntime,
    readJson, readBody, maximumDocumentBytes: MAXIMUM_DOCUMENT_BYTES, trustProxy,
  });
  registerProgramReferenceCoverageRoutes({
    route, adminRoute, readJson, agencyRuntime: currentRuntime, clock, sharedReferences, platformSuggestionQueue,
  });
  registerProgramReferencePublicationRoutes({
    route, adminRoute, clerkRoute, agencyRuntime: currentRuntime,
    agencyReferences: () => agencyReviewedReferences(currentRuntime()), sharedReferences, platformIdentity,
    platformJournal: platformReferenceJournal, platformGrants: platformReferenceGrants, findVerifiedClerkAccount, clock, readJson,
    platformSuggestionQueue,
  });
  registerQcCorrectionRoutes({ route, corrections: qcCorrections, readJson });
  registerQcReleaseRoutes({ route, adminRoute, releases: proxyService('qcReleases'), readJson });
  registerPlatformMcpRoutes({ route, cases: programCases, readJson });
  registerPlatformOwnerAccountRoutes({
    publicRoute,
    getPlatformOwner: requirePlatformService,
    identityDirectory: ownerIdentityDirectory,
    readJson,
    limitSignIn: (request) => limitRequest(signIns, request),
  });
  registerSharedRuleRoutes({ route, cases: programCases, readJson, agencyRuntime: currentRuntime, clock });
  registerPersonSessionRoutes({
    publicRoute, personRoute, personAuth, residentAccounts, readCookie, readJson, cookieName: PERSON_COOKIE, sessionCookie,
    identityForRequest: (request) => request.staffClerkId,
    limitSignIn: (request) => limitRequest(signIns, request),
    sessionInfo: () => ({
      agencyId: currentRuntime().agencyId, agencyName: currentRuntime().agencyBranding.get().agencyDisplayName,
      stateCode: currentRuntime().profile.stateCode, environment: currentRuntime().profile.environment,
      helpPhone: optionsForRequest.helpPhone ?? '', branding: currentRuntime().agencyBranding.get(),
      programs: Object.fromEntries(Object.entries(currentRuntime().profile.programs).map(([name, program]) => [name, program.enabled])),
    }),
  });
  registerResidentRoutes({
    clerkRoute, residentAccounts, benefitInterview: proxyService('benefitInterview'), readJson,
    limitLink: (request) => limitRequest(signIns, request),
    identityForRequest: (request) => request.staffClerkId,
  });
  registerPublicApplicationRoutes({
    publicRoute, benefitInterview: proxyService('benefitInterview'), readCookie, readJson,
    cookieName: PUBLIC_APPLICATION_COOKIE, sessionCookie,
  });
  registerResidentVitaScreeningRoutes({
    clerkRoute, currentRuntime, readJson, limitLink: (request) => limitRequest(signIns, request),
  });
  registerVitaPracticeRoutes({
    clerkRoute, currentRuntime, readJson, limitLink: (request) => limitRequest(publicPosts, request),
  });
  registerEntryRoutes({
    publicRoute, agencies, runtimeForRequest: () => requestScope.getStore(), workspacePreferences, platformIdentity,
    readJson, readCookie, sessionCookie, staffAuthMode, platformAgencyCookie: PLATFORM_AGENCY_COOKIE,
    personCookie: PERSON_COOKIE, applicantCookie: APPLICANT_COOKIE, staffCookie: SESSION_COOKIE,
    sharedPolicyPublisher: (identity) => platformReferenceGrants?.find(identity),
  });
  registerPartnerMembershipRoutes({
    publicRoute, accountRoute, adminRoute, agencies,
    runtimeForRequest: () => requestScope.getStore(),
    readJson, getVerifiedClerkEmail, clock, trustProxy,
    limitSubmission: (request) => limitRequest(publicPosts, request),
    limitInvitation: async (request, actorKey, email) => {
      await limitRequest(staffInvitations, request, actorKey);
      await limitRequest(staffInvitationRecipients, request, createHash('sha256').update(email).digest('hex'));
    },
    limitClaim: (request) => limitRequest(signIns, request),
  });
  registerSupportRoutes({
    route, adminRoute, readJson, support, communicationProviderStatus, aiProviderSettings, currentRuntime,
  });

  publicRoute('POST', '/api/provider/telnyx/inbound', async (_match, request) => {
    const runtime = currentRuntime();
    if (!runtime.inboundSmsEnabled) {
      throw new AppError(503, 'provider_webhook_unavailable', 'Inbound provider events are not configured.');
    }
    const body = await readBody(request, JSON_BODY_LIMIT);
    const event = verifyTelnyxInboundWebhook({
      body,
      signature: request.headers['telnyx-signature-ed25519'],
      timestamp: request.headers['telnyx-timestamp'],
      publicKey: telnyxWebhookPublicKey,
      clock: () => clock().getTime(),
    });
    if (event.destinations.length !== 1 || !runtime.inboundPhoneNumbers.includes(event.destinations[0])) {
      throw new AppError(403, 'provider_destination_unrecognized', 'The inbound destination is not configured for this agency.');
    }
    return { status: 200, body: support.receiveTelnyxInbound(event) };
  });
  publicRoute('GET', '/api/programs', async () => ({ status: 200, body: getProgramCatalog() }));
  publicRoute('GET', '/api/finder/options', async () => ({ status: 200, body: getFinderOptions({ jurisdictionIncomeSources }) }));
  publicRoute('POST', '/api/finder/screen', async (_match, request) => ({
    status: 200,
    body: screenEligibility(await readJson(request), { jurisdictionIncomeSources, clock }),
  }));

  registerApplicantRoutes({
    route: snapRoute, publicRoute, adminRoute, readJson, readBody, readCookie, limitRequest, signIns,
    applicantAuth, applications, codeDelivery, sessionCookie, applicantCookie: APPLICANT_COOKIE, idOf,
  });

  publicRoute('GET', '/api/health', async (_match, request) => {
    try {
      dbForRequest.prepare('SELECT 1 AS healthy').get();
      return { status: 200, body: { ok: true } };
    } catch (error) {
      logger.error('health.agency_database_check_failed', {
        requestId: request.requestId,
        agencyId: currentRuntime().agencyId,
        error,
      });
      throw new AppError(503, 'service_unavailable', 'The service is temporarily unavailable.');
    }
  });
  publicRoute('GET', '/api/session', async (_match, request) => {
    if (!requestScope.getStore()) {
      return {
        status: 200,
        body: {
          agencyId: null, agencyName: 'Benefits and Services', user: null, ownerSetupRequired: false,
          isPlatformOwner: Boolean(await platformIdentity(request)), platformAgencyContext: null,
          staffAuthProvider: staffAuthMode, clerkSignedIn: staffAuthMode === 'clerk' && Boolean(request.staffClerkId),
        },
      };
    }
    const owner = await platformPrincipal(request);
    const user = owner ?? sessionUser(request);
    return {
      status: 200,
      body: {
        agencyId: currentRuntime().agencyId,
        agencyName: currentRuntime().agencyBranding.get().agencyDisplayName,
        stateCode: currentRuntime().profile.stateCode,
        environment: currentRuntime().profile.environment,
        jurisdictionIncomeRulesAvailable: Boolean(currentRuntime().jurisdictionIncomeRules),
        helpPhone: optionsForRequest.helpPhone ?? '',
        branding: currentRuntime().agencyBranding.get(),
        programs: Object.fromEntries(Object.entries(currentRuntime().profile.programs).map(([name, program]) => [name, program.enabled])),
        user,
        assignedProgramCodes: currentRuntime().programAccess.codesFor(user),
        qcFollowUp: qcCorrections.canOpen(user),
        qcReleaseOperator: currentRuntime().qcReleases.canLink(user),
        isPlatformOwner: Boolean(await platformIdentity(request)),
        platformAgencyContext: request.platformAgencyContext ? {
          agencyId: request.platformAgencyContext.agencyId,
          agencyName: currentRuntime().agencyBranding.get().agencyDisplayName,
        } : null,
        ownerSetupRequired: owner ? false : !staffAuth.hasOwner(),
        staffAuthProvider: staffAuthMode,
        clerkSignedIn: staffAuthMode === 'clerk' && Boolean(request.staffClerkId),
      },
    };
  });
  publicRoute('GET', '/api/demo/network', async () => ({
    status: 200,
    body: {
      syntheticOnly: true,
      agencies: [...agencies.values()]
        .filter((agency) => agency.profile.environment === 'synthetic')
        .map((agency) => ({
          agencyName: agency.agencyBranding.get().agencyDisplayName,
          stateCode: agency.profile.stateCode,
          jurisdictionIncomeRulesAvailable: Boolean(agency.jurisdictionIncomeRules),
        })),
    },
  }));
  publicRoute('GET', '/api/agency/jurisdiction-income-rules', async (_match, request) => {
    const service = currentRuntime().jurisdictionIncomeRules;
    if (!service) throw new AppError(404, 'jurisdiction_sources_not_configured', 'No dated jurisdiction income sources are configured for this agency.');
    const params = new URL(request.url, 'http://localhost').searchParams;
    if ([...params.keys()].some((key) => key !== 'date') || params.getAll('date').length > 1) {
      throw new AppError(400, 'invalid_query', 'Only one application date is accepted; the hostname selects the jurisdiction.');
    }
    return { status: 200, body: service.describe(params.get('date') ?? clock().toISOString().slice(0, 10)) };
  });
  publicRoute('POST', '/api/agency/jurisdiction-income-screen', async (_match, request) => {
    const service = currentRuntime().jurisdictionIncomeRules;
    if (!service) throw new AppError(404, 'jurisdiction_sources_not_configured', 'No dated jurisdiction income sources are configured for this agency.');
    return { status: 200, body: service.screen(await readJson(request)) };
  });

  registerPlatformOwnerRoutes({
    publicRoute, agencies, platformOwner, platformIdentity, requirePlatformService, staffAuthMode,
    ruleSets, clock, communicationProviderStatus, programReferenceStore,
    sharedProgramReferences: sharedReferences, readJson,
    limitSignIn: (request) => limitRequest(signIns, request),
  });
  registerPlatformAgencyRegistryRoutes({
    publicRoute, getPlatformOwner: requirePlatformService, readJson,
    limitSignIn: (request) => limitRequest(signIns, request),
  });
  registerInterviewRoutes({
    publicRoute, getPlatformOwner: requirePlatformService, readJson, readCookie, sessionCookie,
    draftCookieName: INTERVIEW_DRAFT_COOKIE,
    limitWrite: (request) => limitRequest(publicPosts, request),
  });
  registerStaffAdminRoutes({
    publicRoute, route, adminRoute, authorize, currentRuntime, dbForRequest, staffAuth, staffAuthMode,
    requirePlatformService, readJson, limitRequest, signIns, staffInvitations, staffInvitationRecipients,
    trustedHostnames, sendStaffInvite, canApproveInvitationSender, getVerifiedClerkEmail,
  });
  registerCaseRoutes({
    route: snapCaseworkRoute, readJson, idOf, cases, applications, rulesEngine, dbForRequest,
  });
  registerPartnerAndRulesRoutes({
    publicRoute, route, adminRoute, personRoute, snapRoute, snapCaseworkRoute, currentRuntime,
    abawdRules, partnerApiSpec, partnerRules, partners, partnerEvaluations, personAuth, rulesContext, readJson, trustProxy,
  });

  const handleStaticRequest = createStaticHandler({
    publicDirectory, agencies, agencyByHostname, platformOwner, platformIdentity,
    isNeutralHost, staffAuthMode, preview, pageSecurityHeaders,
  });

  const server = createHttpServer(async (request, response) => {
    const requestId = request.requestId ?? randomUUID();
    const startedAt = performance.now();
    let apiRequest = false;
    let route = 'static';
    let agencyId = 'neutral';
    let failure = null;
    request.requestId = requestId;
    response.setHeader('x-request-id', requestId);
    response.once('finish', () => {
      if (!apiRequest && response.statusCode < 500) return;
      const details = {
        requestId,
        method: request.method,
        route,
        agencyId,
        status: response.statusCode,
        outcome: response.statusCode >= 500 ? 'failed' : response.statusCode >= 400 ? 'rejected' : 'completed',
        durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
      };
      if (failure || response.statusCode >= 500) {
        logger.error('http.request.failed', { ...details, ...(failure ? { error: failure } : {}) });
      } else if (response.statusCode >= 400) {
        logger.info('http.request.rejected', details);
      } else {
        logger.info('http.request.completed', details);
      }
    });
    try {
      checkRequestOrigin(request, trustedHostnames);
      const incomingUrl = new URL(request.url ?? '/', 'http://localhost');
      const { pathname, search } = incomingUrl;
      if (pathname.startsWith('/api/')) {
        apiRequest = true;
        const hostname = normalizeHostHeader(request.headers.host);
        const hostnameRuntime = hostname ? agencyByHostname.get(hostname) : null;
        const owner = await platformIdentity(request);
        let runtime = hostnameRuntime;
        request.platformAgencyContext = null;
        const neutralAllowed = pathname === '/api/session' || pathname === '/api/entry'
          || pathname === '/api/entry/signout' || pathname.startsWith('/api/platform/')
          // Global catalog metadata is public. Never widen this to other APIs.
          || (request.method === 'GET' && pathname === '/api/programs')
          || (request.method === 'GET' && pathname === '/api/finder/options')
          || (request.method === 'POST' && pathname === '/api/finder/screen')
          || (request.method === 'GET' && /^\/api\/agency-services\/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(pathname))
          || (request.method === 'GET' && /^\/api\/agency-services\/[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\/interviews\/[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(pathname))
          || (request.method === 'GET' && /^\/api\/interviews\/[A-Za-z0-9][A-Za-z0-9_-]{0,31}(?:\/[A-Za-z0-9][A-Za-z0-9._-]{0,79})?$/.test(pathname))
          || (request.method === 'POST' && /^\/api\/interviews\/[A-Za-z0-9][A-Za-z0-9_-]{0,31}\/evaluate$/.test(pathname));
        const selectedRoute = routes.find((item) => item.method === request.method && item.pattern.test(pathname));
        route = selectedRoute?.pattern.source ?? 'unmatched_api';
        const scopedStaffRoute = selectedRoute && ['staff', 'casework', 'admin', 'passwordChange'].includes(selectedRoute.access);
        if (owner && platformOwner) {
          const selectedAgencyId = readPlatformAgencyId(request);
          const selectedAgency = selectedAgencyId ? agencies.get(selectedAgencyId) : null;
          if (selectedAgency) runtime = selectedAgency;
          if (runtime) {
            request.platformAgencyContext = { ownerId: owner.id, agencyId: runtime.agencyId };
          } else if (scopedStaffRoute) {
            throw new AppError(409, 'agency_context_required', 'Choose an agency from the platform-owner console before opening casework.');
          }
        }
        if (!runtime && !(isNeutralHost(hostname) && neutralAllowed)) {
          throw new AppError(403, 'agency_scope_required', 'Choose an agency from the home page, then open its configured site.');
        }
        agencyId = runtime?.agencyId ?? 'platform';
        await requestScope.run(runtime, async () => {
          for (const candidate of routes) {
            if (candidate.method !== request.method) continue;
            const match = candidate.pattern.exec(pathname);
            if (!match) continue;
            const user = await authorize(candidate.access, request, match, pathname);
            const platformCasework = request.platformAgencyContext && candidate.access === 'casework';
            const auditDetails = { requestId, method: request.method, route: candidate.pattern.source };
            // Keep record reads traceable without storing raw paths, queries,
            // filenames, household names, or submitted payloads.
            const caseTarget = /^\/api\/cases\/([0-9]+)(?:\/|$)/.exec(pathname);
            const documentTarget = /^\/api\/documents\/([0-9]+)(?:\/|$)/.exec(pathname);
            if (caseTarget && Number.isSafeInteger(Number(caseTarget[1]))) auditDetails.caseId = Number(caseTarget[1]);
            if (documentTarget && Number.isSafeInteger(Number(documentTarget[1]))) auditDetails.documentId = Number(documentTarget[1]);
            if (platformCasework) await platformOwner.recordCaseworkRequest(request.platformAgencyContext, runtime.db, { ...auditDetails, status: 'started' });
            let result;
            try {
              const execute = () => candidate.handler(match, request, user);
              result = await (scopedStaffRoute ? runtime.programAccess.runStaff(user, execute) : execute());
            } catch (error) {
              if (platformCasework) await platformOwner.recordCaseworkRequest(request.platformAgencyContext, runtime.db, { ...auditDetails, status: error.status ?? 500 });
              throw error;
            }
            if (platformCasework) await platformOwner.recordCaseworkRequest(request.platformAgencyContext, runtime.db, { ...auditDetails, status: result.status });
            if (result.raw) {
              response.writeHead(result.status, { ...SECURITY_HEADERS, ...result.headers, 'content-length': result.raw.length });
              response.end(result.raw);
            } else {
              sendJson(response, result.status, result.body, result.headers);
            }
            return;
          }
          throw new AppError(404, 'not_found', 'There is no such page in this tool.');
        });
        return;
      }
      await handleStaticRequest(request, response, pathname, search);
    } catch (error) {
      if (error instanceof AppError) {
        if (error.status >= 500) failure = error;
        const wait = error.status === 429 && error.details?.retryAfterSeconds ? { 'retry-after': String(error.details.retryAfterSeconds) } : {};
        sendJson(response, error.status, { error: error.code, message: error.message, details: error.details }, wait);
      } else {
        failure = error;
        sendJson(response, 500, { error: 'server_error', message: 'Something went wrong. Try again.', requestId });
      }
    }
  });
  server.on('close', () => clearInterval(retentionTimer));
  return server;
}
