import { createServer as createHttpServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { readStaffAccessHistory } from '../audit/staffAccessHistory.js';
import { actorIdentifier } from '../audit/actorIdentity.js';
import { createApplicationService } from '../applications/applicationService.js';
import { createIncomeSourceAdapterRegistry } from '../income/incomeEvidence.js';
import { createSyntheticPayrollAdapter } from '../income/employerRecordSource.js';
import { createCaseService } from '../cases/caseService.js';
import { AppError } from '../errors.js';
import { createPartnerService } from '../partners/partnerService.js';
import { createPartnerMembershipService } from '../partners/partnerMembershipService.js';
import { createPartnerEvaluationService } from '../rules/partnerEvaluationService.js';
import { registerPartnerEvaluationRoutes } from './routes/partnerEvaluationRoutes.js';
import { createProgramCaseService } from '../programs/programCaseService.js';
import { includesCode, sameCode } from '../identifiers/codeIdentity.js';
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
import { createQcCorrectionService } from '../eligibility/qcCorrectionService.js';
import { createQcReleaseWorkflow } from '../eligibility/qcReleaseWorkflow.js';
import { MAXIMUM_DOCUMENT_BYTES } from '../documents/documentStore.js';
import { registerPlatformMcpRoutes } from './routes/platformMcpRoutes.js';
import { registerPlatformOwnerAccountRoutes } from './routes/platformOwnerAccountRoutes.js';
import { registerPasswordPolicyRoutes } from './routes/passwordPolicyRoutes.js';
import { registerPlatformAgencyRegistryRoutes } from './routes/platformAgencyRegistryRoutes.js';
import { registerInterviewRoutes } from './routes/interviewRoutes.js';
import { hasAgencyPack } from '../interviews/agencyPackLoader.js';
import { registerSharedRuleRoutes } from './routes/sharedRuleRoutes.js';
import { registerPersonSessionRoutes } from './routes/personSessionRoutes.js';
import { registerResidentRoutes } from './routes/residentRoutes.js';
import { registerPublicApplicationRoutes } from './routes/publicApplicationRoutes.js';
import { registerResidentVitaScreeningRoutes } from './routes/residentVitaScreeningRoutes.js';
import { createResidentVitaScreening } from '../referrals/residentVitaScreening.js';
import { createVitaPracticeService } from '../referrals/vitaPracticeService.js';
import { registerVitaPracticeRoutes } from './routes/vitaPracticeRoutes.js';
import { createVitaScreeningPolicy } from '../referrals/vitaScreeningPolicy.js';
import { createFederalSnapScreeningReferenceStore, createJurisdictionSnapScreeningReferenceReader } from '../rules/snapScreeningReferenceStore.js';
import { createSnapInterviewPolicy } from '../programs/snapInterviewPolicy.js';
import { ABSOLUTE_TIMEOUT_MS, createStaffAuth } from '../auth/staffAuth.js';
import { createStaffProgramAccess } from '../auth/staffProgramAccess.js';
import { createPersonAuth } from '../auth/personAuth.js';
import { createApplicantAuth } from '../auth/applicantAuth.js';
import { createResidentAccounts } from '../resident/residentAccounts.js';
import { createBenefitInterviewService } from '../resident/benefitInterviewService.js';
import { createRateLimiter } from './rateLimiter.js';
import { callTool, toolList } from '../mcp/tools.js';
import { checkAbawdRulePeriods } from '../partners/abawdRules.js';
import { createAgencyProfile } from '../eligibility/agencyProfile.js';
import { createAgencyBranding } from '../branding/agencyBranding.js';
import { isLoopbackHostname, normalizeHostHeader } from './agencyRouter.js';
import { authContentSecurityPolicy } from './authSecurity.js';
import { createCodeDelivery } from '../messaging/codeDelivery.js';
import { verifyTelnyxInboundWebhook } from '../messaging/telnyxInboundWebhook.js';
import { createCommunicationProviderStatus } from '../messaging/communicationProviderStatus.js';
import { contactCenterProviderReport } from '../messaging/contactCenterProviderCatalog.js';
import { createSupportWorkspace } from '../support/supportWorkspace.js';
import { getProgramCatalog } from '../programs/programCatalog.js';
import { getFinderOptions, screenEligibility } from '../programs/eligibilityFinder.js';
import { createAiProviderRegistry } from '../ai/providerRegistry.js';
import { createAiProviderSettings } from '../ai/providerSettings.js';
import { createIncomeExtractionService } from '../ai/incomeExtraction.js';
import { createRulesEngine, RULES_COMPILER_VERSION } from '../rules/rulesEngine.js';
import { createPolicyControlService } from '../rules/policyControlService.js';
import { createIncomePolicyControlService } from '../rules/incomePolicyControlService.js';
import { createDocumentRetentionPolicyService } from '../rules/documentRetentionPolicyService.js';
import { createAiCallScope } from '../ai/callScope.js';
import { createClerkIdentityDirectory } from '../platform/clerkIdentityDirectory.js';
import { normalizeStaffInviteEmail, staffAccessUrlForRequest } from '../messaging/resendStaffInvite.js';
import { createAgencyInvitationSender } from '../messaging/agencyInvitationSender.js';
import { invitationSenderStatus, registerStaffInvitationSenderRoutes, verifyInvitationSenderDomain } from './routes/staffInvitationSenderRoutes.js';
import { registerApplicantRoutes } from './routes/applicantRoutes.js';
import { registerSupportRoutes } from './routes/supportRoutes.js';
import { registerCaseRoutes } from './routes/caseRoutes.js';
import { createJurisdictionIncomeRules } from '../rules/jurisdictionIncomeRules.js';
import { registerEntryRoutes } from './routes/entryRoutes.js';
import { registerPartnerMembershipRoutes } from './routes/partnerMembershipRoutes.js';

const JSON_BODY_LIMIT = 64 * 1024;
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
};

const SESSION_COOKIE = 'ivs_session';
const PERSON_COOKIE = 'ivs_person';
const APPLICANT_COOKIE = 'ivs_applicant';
const PLATFORM_AGENCY_COOKIE = '__Host-ivs_platform_agency';
const PUBLIC_APPLICATION_COOKIE = '__Host-ivs_public_application';
const INTERVIEW_DRAFT_COOKIE = '__Host-ivs_interview_draft';

function readCookie(request, name) {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}
function readPlatformAgencyId(request) {
  const value = readCookie(request, PLATFORM_AGENCY_COOKIE);
  if (typeof value !== 'string') return null;
  try { return decodeURIComponent(value); } catch { return null; }
}

// HttpOnly keeps the token away from page scripts. SameSite=Strict stops other sites from making the browser send it.
const sessionCookie = (token, maxAgeSeconds, name = SESSION_COOKIE) => `${name}=${token}; HttpOnly; SameSite=Strict; Secure; Path=/; Max-Age=${maxAgeSeconds}`;
const platformAgencyCookie = (agencyId) => `${PLATFORM_AGENCY_COOKIE}=${encodeURIComponent(agencyId)}; HttpOnly; SameSite=Strict; Secure; Path=/`;
const clearPlatformAgencyCookie = `${PLATFORM_AGENCY_COOKIE}=; HttpOnly; SameSite=Strict; Secure; Path=/; Max-Age=0`;

function sendJson(response, status, body, extraHeaders = {}) {
  const text = JSON.stringify(body);
  response.writeHead(status, {
    ...SECURITY_HEADERS,
    ...extraHeaders,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  });
  response.end(text);
}

function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let exceeded = false;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) exceeded = true; // keep reading so the sender gets an answer, but stop storing
      else chunks.push(chunk);
    });
    request.on('end', () => {
      if (exceeded) reject(new AppError(413, 'body_too_large', 'That request is too large.'));
      else resolve(Buffer.concat(chunks));
    });
    request.on('error', reject);
  });
}

async function readJson(request) {
  const type = (request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new AppError(415, 'json_required', 'Send JSON with the content type application/json.');
  const raw = await readBody(request, JSON_BODY_LIMIT);
  if (raw.length === 0) return {};
  try {
    const value = JSON.parse(raw.toString('utf8'));
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value;
  } catch {
    throw new AppError(400, 'invalid_json', 'The request body is not valid JSON.');
  }
}

function checkRequestOrigin(request, allowedHostnames) {
  const host = request.headers.host ?? '';
  const hostname = normalizeHostHeader(host);
  if (!hostname || !isLoopbackHostname(hostname) && !allowedHostnames.has(hostname)) {
    throw new AppError(403, 'host_not_allowed', 'This host is not allowed.');
  }
  const origin = request.headers.origin;
  if (origin && request.method !== 'GET' && request.method !== 'HEAD') {
    let originHost;
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new AppError(403, 'origin_not_allowed', 'The request came from another site.');
    }
    if (originHost !== host) throw new AppError(403, 'origin_not_allowed', 'The request came from another site.');
  }
}

// What a partner may report for Medicaid, or null when the agency takes no Medicaid partner records.
function medicaidPartnerRulesSummary(rules) {
  if (!rules) return null;
  const entry = (item) => ({ code: item.code, label: item.label, partnerTypes: item.partnerTypes, citation: item.citation });
  return {
    ruleSetId: rules.id,
    monthlyHoursRequired: rules.monthlyHoursRequired,
    maximumHoursInOneRecord: rules.maximumHoursInOneMonth,
    activities: rules.partnerRecords.hourActivities.map(entry),
    exemptions: rules.partnerRecords.exemptions.map((item) => ({ ...entry(item), result: item.result })),
  };
}

export const DEFAULT_RATE_LIMITS = { publicPostsPerMinute: 300, signInsPerMinute: 30 };

export function createServer({
  db, tenants: configuredTenants, defaultAgencyId, neutralHostnames = [], workspacePreferences = null,
  ruleSets, snapJurisdictionDeductions = [], abawdRules, abawdEarlierRules = [], partnerApiSpec,
  medicaidCommunityEngagementRules = null,
  options, employerRecords, documentStore, publicDirectory, clock = () => new Date(), rateLimits = {},
  partnerLimits = {}, preview = false, staffAuthMode,
  communicationProviderStatus = createCommunicationProviderStatus(), aiProviderAdapters = [], platformOwner = null,
  identityDirectory = null,
  sendStaffInvite = null, canApproveInvitationSender = () => false, getVerifiedClerkEmail = null,
  telnyxWebhookPublicKey = process.env.TELNYX_WEBHOOK_PUBLIC_KEY,
  supportContentEncryptionKey = process.env.SUPPORT_CONTENT_ENCRYPTION_KEY ?? process.env.SESSION_SECRET,
  inboundPhoneNumbersByAgency = {}, inboundSmsEnabledByAgency = {}, jurisdictionIncomeSources = null,
  vitaScreening = null, programReferenceStore = null, platformReferenceDb = null, medicaidRenewalRuleStore = null,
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

  const agencies = new Map();
  const agencyByHostname = new Map();
  const inboundNumberOwners = new Map();
  const aiProviderRegistry = createAiProviderRegistry(aiProviderAdapters);
  const platformIsPostgres = isPostgresPool(platformReferenceDb);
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
    ? withProgramReferenceReleases(programReferenceStore, platformReferenceJournal)
    : programReferenceStore;
  for (const input of tenantInputs) {
    if (!input || typeof input !== 'object' || !input.db || !Array.isArray(input.hostnames)) {
      throw new TypeError('Each agency needs a database and an explicit hostname list.');
    }
    const profile = createAgencyProfile(input.profile);
    if (profile.environment !== 'synthetic') throw new TypeError('Live agency profiles are not enabled in this development server.');
    if (!input.documentStore) throw new TypeError(`Agency ${profile.agencyId} needs its own document store.`);
    if (agencies.has(profile.agencyId)) throw new TypeError(`Agency ${profile.agencyId} is configured more than once.`);
    const inboundPhoneNumbers = Object.hasOwn(inboundPhoneNumbersByAgency, profile.agencyId)
      ? inboundPhoneNumbersByAgency[profile.agencyId]
      : input.inboundPhoneNumbers ?? [];
    if (!Array.isArray(inboundPhoneNumbers) || inboundPhoneNumbers.length > 100
      || new Set(inboundPhoneNumbers).size !== inboundPhoneNumbers.length
      || inboundPhoneNumbers.some((number) => typeof number !== 'string' || !/^\+[1-9]\d{7,14}$/.test(number)
        || inboundNumberOwners.has(number))) {
      throw new TypeError('Each inbound provider number must be a unique E.164 number assigned to one agency.');
    }
    inboundPhoneNumbers.forEach((number) => inboundNumberOwners.set(number, profile.agencyId));
    const inboundSmsEnabled = Object.hasOwn(inboundSmsEnabledByAgency, profile.agencyId)
      ? inboundSmsEnabledByAgency[profile.agencyId]
      : input.inboundSmsEnabled ?? false;
    if (typeof inboundSmsEnabled !== 'boolean' || (inboundSmsEnabled && inboundPhoneNumbers.length === 0)) {
      throw new TypeError(`Agency ${profile.agencyId} needs an explicit inbound SMS enablement and number binding.`);
    }
    const agencyOptions = {
      ...options,
      ...input.options,
      agencyName: profile.displayName,
    };
    const boundSnapRules = profile.programs.SNAP.enabled
      ? ruleSets.find((ruleSet) => ruleSet.id === profile.programs.SNAP.ruleSetId && sameCode(ruleSet.program, 'SNAP'))
      : null;
    if (profile.programs.SNAP.enabled && !boundSnapRules) {
      throw new TypeError(`Agency ${profile.agencyId} must bind SNAP to one loaded SNAP rule set.`);
    }
    // The explicit profile binding identifies the agency's rule family. Keep its dated history
    // available for older cases, but do not expose other jurisdictions' SNAP rule families.
    const selectedRuleSets = boundSnapRules
      ? ruleSets.filter((ruleSet) => sameCode(ruleSet.program, 'SNAP')
        && (profile.stateCode ? includesCode(ruleSet.stateCodes, profile.stateCode) : ruleSet.area === boundSnapRules.area))
      : [];
    const partnerRules = profile.programs.SNAP.enabled ? (input.partnerRules ?? abawdRules) : null;
    if (input.partnerRuleSetId && partnerRules?.id !== input.partnerRuleSetId) {
      throw new TypeError(`Agency ${profile.agencyId} partner rules do not match its explicit rule-set binding.`);
    }
    const configuredIncomeSourceAdapters = input.incomeSourceAdapters
      ?? (employerRecords ? [createSyntheticPayrollAdapter(employerRecords)] : []);
    const incomeSourceBindings = input.incomeSourceBindings
      ?? (profile.programs.SNAP.enabled && configuredIncomeSourceAdapters.some((adapter) => adapter.id === 'synthetic-employer-record')
        ? [{ agencyId: profile.agencyId, program: 'SNAP', adapterId: 'synthetic-employer-record' }]
        : []);
    const incomeSourceRegistry = createIncomeSourceAdapterRegistry({
      adapters: configuredIncomeSourceAdapters,
      bindings: incomeSourceBindings,
      allowLive: false,
    });
    const aiProviderSettings = createAiProviderSettings({
      db: input.db,
      agencyId: profile.agencyId,
      providerRegistry: aiProviderRegistry,
      clock,
    });
    const aiCallScope = createAiCallScope();
    const incomeExtractionService = createIncomeExtractionService({
      aiCallScope,
      providerRegistry: aiProviderRegistry,
      providerSettings: aiProviderSettings,
      agencyId: profile.agencyId,
      environment: profile.environment,
    });
    const jurisdictionCode = profile.stateCode ?? 'US';
    const incomePolicyControls = profile.programs.SNAP.enabled
      ? createIncomePolicyControlService({ db: input.db, agencyId: profile.agencyId, jurisdictionCode, clock })
      : null;
    const incomePolicyForDate = (date) => incomePolicyControls?.policyForDate(date, jurisdictionCode);
    const documentRetentionPolicyControls = createDocumentRetentionPolicyService({
      db: input.db,
      agencyId: profile.agencyId,
      jurisdictionCode,
      clock,
      legacySnapPolicyForDate: (date) => incomePolicyControls?.policyForDate(date, jurisdictionCode) ?? null,
    });
    const documentRetentionPolicyForDate = (program, date, scopeJurisdiction) => {
      const packagePolicy = documentRetentionPolicyControls.policyForDate(program, date, scopeJurisdiction);
      if (packagePolicy) return packagePolicy;
      return sameCode(program, 'SNAP') ? incomePolicyControls?.policyForDate(date, scopeJurisdiction) ?? null : null;
    };
    const rulesEngine = createRulesEngine({
      db: input.db, providerRegistry: aiProviderRegistry, providerSettings: aiProviderSettings,
      agencyId: profile.agencyId, environment: profile.environment, aiCallScope,
      incomePolicyForDate,
      clock,
    });
    const policyControls = profile.programs.SNAP.enabled ? createPolicyControlService({
      db: input.db, agencyId: profile.agencyId, ruleSets: selectedRuleSets,
      boundRuleSetId: profile.programs.SNAP.ruleSetId,
      explainPolicyImpact: rulesEngine.explainPolicyImpact,
      compilerVersion: RULES_COMPILER_VERSION,
      clock,
    }) : null;
    const jurisdictionIncomeRules = jurisdictionIncomeSources && profile.stateCode
      ? createJurisdictionIncomeRules({ db: input.db, agencyId: profile.agencyId, stateCode: profile.stateCode, sourcePack: jurisdictionIncomeSources, clock })
      : null;
    let programCases;
    const programAccess = createStaffProgramAccess({
      db: input.db,
      agencyId: profile.agencyId,
      clock,
      platformProgramCodes: () => programCases?.programCodes() ?? [],
    });
    const partnerRulePeriods = partnerRules ? checkAbawdRulePeriods([...abawdEarlierRules, partnerRules]) : null;
    // Medicaid partner records are taken only by an agency whose runtime entry names a Medicaid partner rule set
    // (medicaidPartnerRuleSetId), through the same signed partner channel. profile.programs.MEDICAID is the income
    // check connection and does not decide this.
    const medicaidPartnerRules = input.medicaidCommunityEngagementRules ?? null;
    const partnerService = partnerRules ? createPartnerService({ db: input.db, rules: partnerRules, rulePeriods: partnerRulePeriods, clock, limits: partnerLimits, agencyId: profile.agencyId,
      isProgramCasePerson: programAccess.isProgramCasePerson, medicaidRules: medicaidPartnerRules }) : null;
    const partnerMemberships = createPartnerMembershipService({ db: input.db, clock });
    const partnerEvaluations = partnerService ? createPartnerEvaluationService({
      db: input.db, agencyId: profile.agencyId, partners: partnerService, rules: partnerRules,
      providerRegistry: aiProviderRegistry, providerSettings: aiProviderSettings, environment: profile.environment, clock,
    }) : null;
    const agencyPersonAuth = createPersonAuth({ db: input.db, clock });
    const snapInterviewPolicy = profile.environment === 'synthetic' && profile.programs.SNAP.enabled
      && jurisdictionIncomeRules ? createSnapInterviewPolicy({
        agencyId: profile.agencyId, stateCode: profile.stateCode, readJurisdiction: jurisdictionIncomeRules.forDate,
        readFederal: createFederalSnapScreeningReferenceStore(input.db, selectedRuleSets),
        ruleSets: selectedRuleSets,
      }) : null;
    const referenceJournal = sharedReferences?.reviewedReferences
      ? createProgramReferenceReleaseJournal(input.db, profile.agencyId) : null;
    const referencePublisherGrants = referenceJournal
      ? createProgramReferencePublisherGrants(input.db, profile.agencyId, clock) : null;
    const referenceStore = withProgramReferenceReleases(sharedReferences, referenceJournal);
    programCases = createProgramCaseService({
      db: input.db, agencyId: profile.agencyId, environment: profile.environment,
      agencyStateCode: profile.stateCode, referenceStore,
      providerRegistry: aiProviderRegistry, providerSettings: aiProviderSettings, personAuth: agencyPersonAuth,
      documentStore: input.documentStore, clock, snapInterviewPolicy, partnerRules, access: programAccess,
      medicaidRenewalRuleStore: sharedMedicaidRenewalRuleStore,
      sharedRuleRelease: platformOwner?.sharedRuleRelease,
    });
    const qcCorrections = createQcCorrectionService({ db: input.db, agencyId: profile.agencyId,
      stateCode: profile.stateCode, enabled: profile.programs.SNAP.enabled, clock, programAccess, readRelease: readQcRelease });
    const qcReleases = createQcReleaseWorkflow({ db: input.db, agencyId: profile.agencyId,
      stateCode: profile.stateCode, enabled: profile.programs.SNAP.enabled, clock, programAccess,
      corrections: qcCorrections, readRelease: readQcRelease });
    const agencyBranding = createAgencyBranding({
      db: input.db,
      agencyId: profile.agencyId,
      agencyDisplayName: profile.displayName,
      branding: profile.branding,
      clock,
    });
    const runtime = {
      agencyId: profile.agencyId,
      profile,
      qcCorrections,
      qcReleases,
      agencyBranding,
      invitationSender: createAgencyInvitationSender({ db: input.db, agencyId: profile.agencyId, clock }),
      hostnames: Object.freeze([...input.hostnames]),
      inboundPhoneNumbers: Object.freeze([...inboundPhoneNumbers]),
      inboundSmsEnabled,
      options: agencyOptions,
      db: input.db,
      documentStore: input.documentStore,
      partnerRules,
      medicaidPartnerRules: partnerService ? medicaidPartnerRules : null,
      // Earlier ABAWD rule files answer months before the agency's current file; the current file stays the partner rules.
      rulesContext: { clock, snapRuleSets: selectedRuleSets, snapJurisdictionDeductions, abawdRules: partnerRules,
        abawdRulePeriods: partnerRulePeriods },
      jurisdictionIncomeRules,
      cases: createCaseService({ db: input.db, ruleSets: selectedRuleSets, rulesEngine, jurisdictionIncomeRules, jurisdictionCode: profile.stateCode, clock }),
      partners: partnerService,
      partnerMemberships,
      partnerEvaluations,
      programCases,
      programAccess,
      referenceStore, referenceJournal, referencePublisherGrants,
      applications: createApplicationService({
        db: input.db,
        agencyId: profile.agencyId,
        jurisdictionCode,
        incomePolicyForDate,
        documentRetentionPolicyForDate,
        incomeSourceRegistry,
        incomeExtractionService,
        rulesEngine,
        aiCallScope,
        documentStore: input.documentStore,
        clock,
      }),
      staffAuth: createStaffAuth({ db: input.db, clock }),
      aiProviderSettings,
      rulesEngine,
      policyControls,
      incomePolicyControls,
      documentRetentionPolicyControls,
      personAuth: agencyPersonAuth,
      applicantAuth: createApplicantAuth({ db: input.db, clock }),
      limiters: {
        publicPosts: createRateLimiter({ limit: rateLimits.publicPostsPerMinute ?? DEFAULT_RATE_LIMITS.publicPostsPerMinute, windowMs: 60 * 1000, clock }),
        signIns: createRateLimiter({ limit: rateLimits.signInsPerMinute ?? DEFAULT_RATE_LIMITS.signInsPerMinute, windowMs: 60 * 1000, clock }),
        staffInvitations: createRateLimiter({ limit: rateLimits.staffInvitationsPerHour ?? 5, windowMs: 60 * 60 * 1000, clock }),
        staffInvitationRecipients: createRateLimiter({ limit: rateLimits.staffInvitationPerRecipientPerHour ?? 3, windowMs: 60 * 60 * 1000, clock }),
      },
    };
    runtime.codeDelivery = createCodeDelivery({
      db: input.db, applicantAuth: runtime.applicantAuth, agencyId: profile.agencyId, displayName: profile.displayName, clock,
    });
    runtime.residentAccounts = createResidentAccounts({
      db: input.db, agencyId: profile.agencyId, agencyName: () => agencyBranding.get().agencyDisplayName, jurisdictionCode,
      applicantAuth: runtime.applicantAuth, personAuth: agencyPersonAuth, applications: runtime.applications,
      programCases, clock,
    });
    runtime.benefitInterview = createBenefitInterviewService({
      db: input.db, agencyId: profile.agencyId, stateCode: profile.stateCode,
      environment: profile.environment, programCases, clock, snapInterviewPolicy,
    });
    if (vitaScreening && input.vitaSourceDb && profile.stateCode && process.env.NODE_ENV !== 'production') {
      runtime.vitaScreening = createResidentVitaScreening({
        db: input.db, sourceDb: input.vitaSourceDb, tenantId: profile.agencyId, jurisdictionCode,
        secret: input.vitaBoundaryKey, clock, residentAccounts: runtime.residentAccounts,
        screen: createVitaScreeningPolicy({
          readFederal: vitaScreening.readFederal,
          readJurisdiction: jurisdictionIncomeRules
            ? createJurisdictionSnapScreeningReferenceReader(input.db, profile.agencyId, jurisdictionCode) : null,
        }),
      });
      runtime.vitaPractice = createVitaPracticeService({
        sourceDb: input.vitaSourceDb, tenantId: profile.agencyId, jurisdictionCode, clock,
        agencyName: () => agencyBranding.get().agencyDisplayName,
        resolveRole: async (clerkId) => {
          const member = runtime.staffAuth.userForClerkId(clerkId);
          if (member) {
            const current = runtime.staffAuth.userForClerkId(clerkId);
            if (current?.id !== member.id || current.role !== member.role || current.isOwner !== member.isOwner
              || member.mustChangePassword) return null;
            if (member.isOwner) return 'coordinator';
            return member.role === 'caseworker' ? 'preparer'
              : member.role === 'admin' ? 'reviewer' : null;
          }
          if (runtime.residentAccounts.account(clerkId)) return 'resident';
          return null;
        },
      });
    }
    runtime.support = createSupportWorkspace({
      db: input.db, agencyId: profile.agencyId, agencyName: () => agencyBranding.get().agencyDisplayName, clock,
      contentEncryptionKey: supportContentEncryptionKey,
    });
    agencies.set(profile.agencyId, runtime);
    for (const host of input.hostnames) {
      const hostname = String(host).toLowerCase().replace(/\.$/, '');
      if (!isLoopbackHostname(hostname) && !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/.test(hostname)) {
        throw new TypeError(`Agency ${profile.agencyId} has an invalid hostname.`);
      }
      if (agencyByHostname.has(hostname)) throw new TypeError(`Hostname ${hostname} is assigned to multiple agencies.`);
      agencyByHostname.set(hostname, runtime);
    }
  }
  for (const runtime of agencies.values()) {
    try {
      runtime.applications.expireDocuments();
    } catch (error) {
      console.error(JSON.stringify({
        level: 'error',
        event: 'document.retention_sweep_failed',
        agencyId: runtime.agencyId,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      }));
    }
    try {
      runtime.programCases.expireLifecycleEvidence();
    } catch (error) {
      console.error(JSON.stringify({
        level: 'error',
        event: 'program.lifecycle_evidence_sweep_failed',
        agencyId: runtime.agencyId,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      }));
    }
    try {
      runtime.support.expire();
    } catch (error) {
      console.error(JSON.stringify({
        level: 'error',
        event: 'support.retention_sweep_failed',
        agencyId: runtime.agencyId,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      }));
    }
  }
  const retentionTimer = setInterval(() => {
    for (const runtime of agencies.values()) {
      try {
        runtime.applications.expireDocuments();
      } catch (error) {
        console.error(JSON.stringify({
          level: 'error',
          event: 'document.retention_sweep_failed',
          agencyId: runtime.agencyId,
          errorName: error instanceof Error ? error.name : 'UnknownError',
        }));
      }
      try {
        runtime.programCases.expireLifecycleEvidence();
      } catch (error) {
        console.error(JSON.stringify({
          level: 'error',
          event: 'program.lifecycle_evidence_sweep_failed',
          agencyId: runtime.agencyId,
          errorName: error instanceof Error ? error.name : 'UnknownError',
        }));
      }
      try {
        runtime.support.expire();
      } catch (error) {
        console.error(JSON.stringify({
          level: 'error',
          event: 'support.retention_sweep_failed',
          agencyId: runtime.agencyId,
          errorName: error instanceof Error ? error.name : 'UnknownError',
        }));
      }
    }
  }, 60_000);
  retentionTimer.unref();
  if (defaultAgencyId != null && !agencies.has(defaultAgencyId)) throw new TypeError('The default agency must have a configured data store.');
  if (neutralHostnames.some((host) => normalizeHostHeader(host) !== host || agencyByHostname.has(host))) {
    throw new TypeError('Neutral hosts must be exact and cannot belong to an agency.');
  }
  const trustedHostnames = new Set([...agencyByHostname.keys(), ...neutralHostnames]);
  const isNeutralHost = (hostname) => neutralHostnames.includes(hostname)
    || isLoopbackHostname(hostname) && !agencyByHostname.has(hostname);
  const neutralSignIns = createRateLimiter({ limit: rateLimits.signInsPerMinute ?? DEFAULT_RATE_LIMITS.signInsPerMinute, windowMs: 60000, clock });
  const neutralPosts = createRateLimiter({ limit: rateLimits.publicPostsPerMinute ?? DEFAULT_RATE_LIMITS.publicPostsPerMinute, windowMs: 60000, clock });
  const pageSecurityHeaders = { ...SECURITY_HEADERS };
  if (preview) {
    pageSecurityHeaders['content-security-policy'] = SECURITY_HEADERS['content-security-policy'].replace("frame-ancestors 'none'", "frame-ancestors 'self' https://replit.com https://*.replit.dev");
    delete pageSecurityHeaders['x-frame-options'];
  }
  const currentRuntime = () => {
    const runtime = requestScope.getStore();
    if (!runtime) throw new AppError(403, 'agency_scope_required', 'This request has no verified agency scope.');
    return runtime;
  };
  const logStaffInvite = (event, request, staffUserId) => {
    const level = event.endsWith('failed') ? 'error' : 'info';
    try {
      console[level](JSON.stringify({
        level,
        event,
        requestId: request.requestId,
        agencyId: currentRuntime().agencyId,
        staffUserId,
      }));
    } catch {
      // Logging must never change invitation delivery or access state.
    }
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
  function limitRequest(limiter, request, key = request.socket.remoteAddress ?? 'unknown') {
    const turn = limiter.hit(key);
    if (!turn.allowed) throw new AppError(429, 'rate_limited', `Too many requests. Wait ${turn.retryAfterSeconds} seconds and try again.`, { retryAfterSeconds: turn.retryAfterSeconds });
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
  registerProgramCaseRoutes({ route: caseworkRoute, adminRoute, publicRoute, personRoute, cases: programCases, qcCorrections, agencyRuntime: currentRuntime, readJson,
    readBody, maximumDocumentBytes: MAXIMUM_DOCUMENT_BYTES });
  registerProgramReferenceCoverageRoutes({ route, adminRoute, readJson, agencyRuntime: currentRuntime, clock,
    sharedReferences, platformSuggestionQueue });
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
  registerSharedRuleRoutes({ route, cases: programCases, readJson });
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
    clerkRoute,
    residentAccounts,
    benefitInterview: proxyService('benefitInterview'),
    readJson,
    limitLink: (request) => limitRequest(signIns, request),
    identityForRequest: (request) => request.staffClerkId,
  });
  registerPublicApplicationRoutes({
    publicRoute,
    benefitInterview: proxyService('benefitInterview'),
    readCookie,
    readJson,
    cookieName: PUBLIC_APPLICATION_COOKIE,
    sessionCookie,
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
    readJson, getVerifiedClerkEmail, clock,
    limitSubmission: (request) => limitRequest(publicPosts, request),
    limitInvitation: (request, actorKey, email) => {
      limitRequest(staffInvitations, request, actorKey);
      limitRequest(staffInvitationRecipients, request, createHash('sha256').update(email).digest('hex'));
    },
    limitClaim: (request) => limitRequest(signIns, request),
  });
  registerSupportRoutes({
    route,
    adminRoute,
    readJson,
    support,
    communicationProviderStatus,
    aiProviderSettings,
    currentRuntime,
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
  publicRoute('GET', '/api/programs', async () => ({
    status: 200,
    body: getProgramCatalog(),
  }));
  publicRoute('GET', '/api/finder/options', async () => ({
    status: 200,
    body: getFinderOptions({ jurisdictionIncomeSources }),
  }));
  publicRoute('POST', '/api/finder/screen', async (_match, request) => ({
    status: 200,
    body: screenEligibility(await readJson(request), { jurisdictionIncomeSources }),
  }));

  registerApplicantRoutes({
    route: snapRoute,
    publicRoute,
    adminRoute,
    readJson,
    readBody,
    readCookie,
    limitRequest,
    signIns,
    applicantAuth,
    applications,
    codeDelivery,
    sessionCookie,
    applicantCookie: APPLICANT_COOKIE,
    idOf,
  });

  publicRoute('GET', '/api/health', async (_match, request) => {
    try {
      dbForRequest.prepare('SELECT 1 AS healthy').get();
      return { status: 200, body: { ok: true } };
    } catch {
      console.error(JSON.stringify({
        level: 'error',
        event: 'health.database_check_failed',
        requestId: request.requestId,
        agencyId: currentRuntime().agencyId,
      }));
      throw new AppError(503, 'service_unavailable', 'The service is temporarily unavailable.');
    }
  });
  publicRoute('GET', '/api/session', async (_match, request) => {
    if (!requestScope.getStore()) {
      return {
        status: 200, body: {
          agencyId: null, agencyName: 'Benefits and Services', user: null, ownerSetupRequired: false,
          isPlatformOwner: Boolean(await platformIdentity(request)), platformAgencyContext: null,
          staffAuthProvider: staffAuthMode, clerkSignedIn: staffAuthMode === 'clerk' && Boolean(request.staffClerkId),
        },
      };
    }
    const owner = await platformPrincipal(request);
    const user = owner ?? sessionUser(request);
    return { status: 200, body: {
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
    } };
  });
  publicRoute('GET', '/api/demo/network', async () => ({
    status: 200, body: { syntheticOnly: true, agencies: [...agencies.values()]
      .filter((agency) => agency.profile.environment === 'synthetic')
      .map((agency) => ({ agencyName: agency.agencyBranding.get().agencyDisplayName, stateCode: agency.profile.stateCode,
        jurisdictionIncomeRulesAvailable: Boolean(agency.jurisdictionIncomeRules) })) },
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
  publicRoute('GET', '/api/platform/session', async (_match, request) => {
    const owner = await platformIdentity(request);
    const selected = owner ? agencies.get(readPlatformAgencyId(request)) : null;
    return { status: 200, body: {
      staffAuthProvider: staffAuthMode, clerkSignedIn: staffAuthMode === 'clerk' && Boolean(request.staffClerkId),
      ownerSetupRequired: Boolean(platformOwner && !(await platformOwner.hasOwner())),
      isPlatformOwner: Boolean(owner),
      isInitialPlatformOwner: Boolean(owner?.isInitialOwner),
      selectedAgency: selected ? {
        agencyId: selected.agencyId, displayName: selected.agencyBranding.get().agencyDisplayName,
       } : null,
    } };
  });
  publicRoute('POST', '/api/platform/claim-owner', async (_match, request) => {
    limitRequest(signIns, request);
    return { status: 201, body: await requirePlatformService().claim(await readJson(request), request.staffClerkId) };
  });
  publicRoute('POST', '/api/platform/agency-context', async (_match, request) => {
    limitRequest(signIns, request);
    const input = await readJson(request);
    if (!input || Array.isArray(input) || typeof input !== 'object'
      || Object.keys(input).join(',') !== 'agencyId' || typeof input.agencyId !== 'string') {
      throw new AppError(400, 'invalid_platform_input', 'Choose one configured agency.');
    }
    const selected = await requirePlatformService().selectAgency(input.agencyId, request.staffClerkId, agencies);
    return {
      status: 200,
      body: { ...selected, caseworkUrl: '/caseworker.html' },
      headers: { 'set-cookie': platformAgencyCookie(selected.agencyId) },
    };
  });
  publicRoute('DELETE', '/api/platform/agency-context', async (_match, request) => {
    await requirePlatformService().requireOwner(request.staffClerkId);
    return { status: 200, body: { cleared: true }, headers: { 'set-cookie': clearPlatformAgencyCookie } };
  });
  registerPlatformAgencyRegistryRoutes({
    publicRoute,
    getPlatformOwner: requirePlatformService,
    readJson,
    limitSignIn: (request) => limitRequest(signIns, request),
  });
  registerInterviewRoutes({
    publicRoute,
    getPlatformOwner: requirePlatformService,
    readJson,
    readCookie,
    sessionCookie,
    draftCookieName: INTERVIEW_DRAFT_COOKIE,
    limitWrite: (request) => limitRequest(publicPosts, request),
  });
  publicRoute('GET', '/api/platform/history', async (_match, request) => ({
    status: 200, body: await requirePlatformService().history(request.staffClerkId),
  }));
  // One owner page answer to "is the app working, and what is left to set up?"
  // Each check reads state the app already holds; nothing here changes data.
  publicRoute('GET', '/api/platform/overview', async (_match, request) => {
    const platform = requirePlatformService();
    await platform.requireOwner(request.staffClerkId);
    const registry = await platform.agencyRegistryServiceSummary(request.staffClerkId, agencies);
    const today = clock().toISOString().slice(0, 10);
    const runtimes = [...agencies.values()];
    const registeredAgencyIds = new Set(registry.configuredAgencyIds);
    const registeredRuntimes = runtimes.filter((runtime) => registeredAgencyIds.has(runtime.agencyId));
    const answering = runtimes.filter((runtime) => {
      try { return Boolean(runtime.db.prepare('SELECT 1 AS ok').get()); } catch { return false; }
    });
    const registeredAnswering = registeredRuntimes.filter((runtime) => answering.includes(runtime));
    const snapRules = (ruleSets ?? []).filter((rule) => sameCode(rule.program, 'SNAP')
      && rule.effective?.from <= today && rule.effective?.to >= today);
    const hasUnregisteredServices = registry.servicesWithoutAgencyRecord > 0;
    const checks = [
      { id: 'agencies', ok: registry.registeredCount > 0 && !hasUnregisteredServices,
        label: 'Agency registry and services',
        detail: `${registry.registeredCount} authority records; ${registry.configuredAgencyServiceCount} registered agency services; ${registry.servicesWithoutAgencyRecord} services without registry records.` },
      { id: 'database', ok: registeredAnswering.length === registeredRuntimes.length && !hasUnregisteredServices,
        label: 'Registered agency data stores answer',
        detail: `${registeredAnswering.length} of ${registeredRuntimes.length} registered agency data stores answer.` },
      { id: 'rules', ok: snapRules.length > 0,
        label: 'SNAP rules cover today',
        detail: snapRules.length
          ? `SNAP rules for ${today} are loaded: ${snapRules.map((rule) => rule.id).join(', ')}.`
          : `No SNAP rule file covers ${today}. Add the next fiscal year's rule file.` },
      { id: 'sign-in', ok: staffAuthMode === 'clerk',
        label: 'Staff sign-in works',
        detail: staffAuthMode === 'clerk' ? 'You are signed in through Clerk as the platform owner.' : 'Clerk sign-in is not configured.' },
    ];
    const nextSteps = registry.registeredCount === 0 ? [{
      id: 'agency-registry',
      title: 'Record the real administering agencies',
      detail: 'Add source-backed agency identities and their program-administrator scopes. This does not create accounts, client records, or enable casework.',
    }] : hasUnregisteredServices ? [{
      id: 'agency-registry-link',
      title: 'Resolve services outside the agency registry',
      detail: 'Some agency services are not connected to a registered authority identity. They are not shown as enrolled agencies.',
    }] : registry.configuredAgencyServiceCount === 0 ? [{
      id: 'agency-service',
      title: 'No agency services are configured',
      detail: 'Authority records do not activate agency services. Service setup must attach to the same registered agency.',
    }] : registry.configuredWithoutManager.length ? [{
      id: 'agency-owners',
      title: `${registry.configuredWithoutManager.length} of ${registry.configuredAgencyServiceCount} registered agency services have no manager yet`,
      detail: 'The platform console cannot provision agency managers. Connect the supported agency provisioning workflow before enabling staff access.',
      agencies: registry.configuredWithoutManager,
    }] : [];
    return { status: 200, body: { asOf: today, checks, nextSteps } };
  });
  publicRoute('GET', '/api/platform/contact-center-providers', async (_match, request) => {
    const owner = requirePlatformService();
    const selections = (await owner.listContactCenterProviders(request.staffClerkId)).selections;
    return {
      status: 200,
      body: contactCenterProviderReport(await communicationProviderStatus.overview(), selections),
    };
  });
  publicRoute('PUT', '/api/platform/contact-center-providers', async (_match, request) => ({
    status: 200,
    body: await requirePlatformService().updateContactCenterProvider(await readJson(request), request.staffClerkId),
  }));
  publicRoute('GET', '/api/platform/rule-sources', async (_match, request) => {
    const url = new URL(request.url, 'https://platform.internal');
    const allowed = new Set(['search', 'repository', 'category', 'program', 'sourceReviewStatus', 'transferStatus', 'limit', 'offset']);
    for (const key of url.searchParams.keys()) {
      if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) {
        throw new AppError(400, 'invalid_rule_source_filter', 'Use one value for each supported source filter.');
      }
    }
    const numberFilter = (key, fallback, maximum) => {
      const value = url.searchParams.get(key);
      if (value === null) return fallback;
      if (!/^\d{1,6}$/.test(value) || Number(value) > maximum) {
        throw new AppError(400, 'invalid_rule_source_filter', `The ${key} filter is out of range.`);
      }
      return Number(value);
    };
    const filters = Object.fromEntries([...allowed]
      .filter((key) => !['limit', 'offset'].includes(key) && url.searchParams.has(key))
      .map((key) => [key, url.searchParams.get(key)]));
    for (const [key, maximum] of [['search', 200], ['repository', 100], ['category', 80], ['program', 30]]) {
      if ((filters[key] ?? '').length > maximum) {
        throw new AppError(400, 'invalid_rule_source_filter', `The ${key} filter is too long.`);
      }
    }
    if (filters.sourceReviewStatus && !['unreviewed', 'primary_source_checked', 'candidate_only', 'do_not_use'].includes(filters.sourceReviewStatus)) {
      throw new AppError(400, 'invalid_rule_source_filter', 'Choose a listed source review status.');
    }
    if (filters.transferStatus && !['not_started', 'selected', 'ported', 'deferred'].includes(filters.transferStatus)) {
      throw new AppError(400, 'invalid_rule_source_filter', 'Choose a listed transfer status.');
    }
    filters.limit = numberFilter('limit', 40, 100);
    filters.offset = numberFilter('offset', 0, 10000);
    return { status: 200, body: await requirePlatformService().listRuleSources(request.staffClerkId, filters) };
  });
  publicRoute('GET', '/api/platform/rule-sources/([a-f0-9]{64})/history', async (match, request) => ({
    status: 200, body: await requirePlatformService().ruleSourceHistory(request.staffClerkId, match[1]),
  }));
  publicRoute('GET', '/api/platform/program-parameter-candidates', async (_match, request) => {
    await requirePlatformService().requireOwner(request.staffClerkId);
    if (!programReferenceStore) throw new AppError(503, 'program_reference_store_unavailable', 'The staged reference records are unavailable.');
    return { status: 200, body: await programReferenceStore.staged() };
  });
  publicRoute('POST', '/api/platform/rule-sources/([a-f0-9]{64})', async (match, request) => ({
    status: 200, body: await requirePlatformService().updateRuleSource(request.staffClerkId, match[1], await readJson(request)),
  }));
  publicRoute('GET', '/api/platform/authority-records', async (_match, request) => {
    const url = new URL(request.url, 'https://platform.internal');
    const allowed = new Set(['search', 'program', 'jurisdiction', 'verificationTier', 'packageLevel', 'limit', 'offset']);
    for (const key of url.searchParams.keys()) {
      if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) {
        throw new AppError(400, 'invalid_authority_filter', 'Use one value for each supported authority-record filter.');
      }
    }
    const numberFilter = (key, fallback, maximum) => {
      const value = url.searchParams.get(key);
      if (value === null) return fallback;
      if (!/^\d{1,6}$/.test(value) || Number(value) > maximum) {
        throw new AppError(400, 'invalid_authority_filter', `The ${key} filter is out of range.`);
      }
      return Number(value);
    };
    const filters = Object.fromEntries([...allowed]
      .filter((key) => !['limit', 'offset'].includes(key) && url.searchParams.has(key))
      .map((key) => [key, url.searchParams.get(key)]));
    for (const [key, maximum] of [['search', 200], ['program', 100], ['jurisdiction', 100], ['verificationTier', 200]]) {
      if ((filters[key] ?? '').length > maximum) {
        throw new AppError(400, 'invalid_authority_filter', `The ${key} filter is too long.`);
      }
    }
    filters.limit = numberFilter('limit', 20, 100);
    filters.offset = numberFilter('offset', 0, 10000);
    return { status: 200, body: await requirePlatformService().listAuthorityRecords(request.staffClerkId, filters) };
  });
  publicRoute('POST', '/api/auth/signin', async (_match, request) => {
    if (staffAuthMode === 'clerk') throw new AppError(410, 'use_clerk', 'Use Clerk sign-in. Local staff passwords are no longer accepted.');
    limitRequest(signIns, request);
    const { username, password } = await readJson(request);
    const result = staffAuth.signIn(username, password);
    return { status: 200, body: { user: result.user }, headers: { 'set-cookie': sessionCookie(result.token, Math.floor(ABSOLUTE_TIMEOUT_MS / 1000)) } };
  });
  publicRoute('POST', '/api/auth/setup-owner', async (_match, request) => {
    if (staffAuthMode === 'clerk') throw new AppError(410, 'use_clerk', 'Agency owner setup is not available through this endpoint.');
    limitRequest(signIns, request);
    const input = await readJson(request);
    const { user } = staffAuth.completeOwnerSetup(input);
    const result = staffAuth.signIn(user.username, input.password);
    return { status: 201, body: { user: result.user }, headers: { 'set-cookie': sessionCookie(result.token, Math.floor(ABSOLUTE_TIMEOUT_MS / 1000)) } };
  });
  publicRoute('POST', '/api/staff/link', async (_match, request) => {
    if (staffAuthMode !== 'clerk' || !request.staffClerkId) throw new AppError(401, 'sign_in_required', 'Sign in with Clerk to continue.');
    limitRequest(signIns, request);
    const input = await readJson(request);
    if (!input || Object.keys(input).join(',') !== 'code' || typeof input.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.code)) {
      throw new AppError(401, 'invalid_staff_link', 'The link code is invalid or expired.');
    }
    if (typeof getVerifiedClerkEmail !== 'function') throw new AppError(503, 'identity_verification_unavailable', 'Staff invitation verification is temporarily unavailable.');
    let email;
    try {
      email = await getVerifiedClerkEmail(request.staffClerkId);
    } catch {
      throw new AppError(503, 'identity_verification_unavailable', 'Staff invitation verification is temporarily unavailable.');
    }
    return { status: 200, body: staffAuth.linkClerkAccount(input, request.staffClerkId, email) };
  });
  publicRoute('POST', '/api/staff/claim-owner', async (_match, request) => {
    if (staffAuthMode !== 'clerk' || !request.staffClerkId) throw new AppError(401, 'sign_in_required', 'Sign in with Clerk to continue.');
    limitRequest(signIns, request);
    return { status: 201, body: staffAuth.completeClerkOwnerSetup(await readJson(request), request.staffClerkId) };
  });
  route('POST', '/api/auth/signout', async (_match, request, user) => {
    staffAuth.signOut(readCookie(request, SESSION_COOKIE), user);
    return { status: 200, body: { signedOut: true }, headers: { 'set-cookie': sessionCookie('', 0) } };
  }, 'passwordChange');
  route('POST', '/api/auth/password', async (_match, request, user) => ({ status: 200, body: staffAuth.changePassword(user, await readJson(request)) }), 'passwordChange');
  registerPasswordPolicyRoutes({ publicRoute, route, readJson, staffAuth, requirePlatformService, staffAuthMode });
  function assignablePrograms() {
    const runtime = currentRuntime();
    const choices = new Set(runtime.programCases.programCodes());
    if (runtime.profile.programs.SNAP.enabled) choices.add('SNAP');
    for (const { programCode } of runtime.db.prepare('SELECT DISTINCT UPPER(program_code) AS programCode FROM program_cases WHERE agency_id=?')
      .all(runtime.agencyId)) choices.add(programCode);
    return [...choices].sort();
  }
  adminRoute('GET', '/api/admin/staff', async () => ({
    status: 200,
    body: {
      staff: staffAuth.listUsers().map((account) => ({
        ...account, programCodes: currentRuntime().programAccess.assignmentsFor(account.id),
      })),
      assignablePrograms: assignablePrograms(),
    },
  }));
  adminRoute('PATCH', '/api/admin/staff/([a-z0-9][a-z0-9._-]{2,31})/program-access', async (match, request) => {
    const input = await readJson(request);
    const actor = await authorize('admin', request);
    return { status: 200, body: currentRuntime().programAccess.change(match[1], input, actor, assignablePrograms()) };
  });
  registerStaffInvitationSenderRoutes({
    adminRoute, authorize, readJson, currentRuntime, sendStaffInvite, canApproveInvitationSender, staffAuthMode,
  });
  function staffInvitationContext(request) {
    const runtime = currentRuntime();
    const { identity, branding, configuration, version } = invitationSenderStatus(runtime, sendStaffInvite);
    if (typeof sendStaffInvite !== 'function' || configuration !== 'ready') {
      throw new AppError(503, 'staff_invites_unavailable', 'Staff invitations are paused until this agency has a configured and approved invitation sender.');
    }
    return {
      agencyId: runtime.agencyId, identity, branding, version,
      accessUrl: staffAccessUrlForRequest(request, trustedHostnames, sendStaffInvite.testOnlyAllowLocalHosts === true),
    };
  }
  async function verifiedStaffInvitationContext(request) {
    const before = staffInvitationContext(request);
    await verifyInvitationSenderDomain(sendStaffInvite, before.agencyId, before.identity);
    authorize('admin', request);
    const after = staffInvitationContext(request);
    if (after.version !== before.version || after.branding.version !== before.branding.version) {
      throw new AppError(409, 'invitation_sender_changed', 'The agency sender or branding changed. Retry the invitation.');
    }
    const { version, ...invitation } = after;
    return invitation;
  }
  adminRoute('GET', '/api/admin/agency-branding', async () => ({
    status: 200, body: currentRuntime().agencyBranding.get(),
  }));
  adminRoute('GET', '/api/admin/agency-branding/history', async () => ({
    status: 200, body: { versions: currentRuntime().agencyBranding.history() },
  }));
  adminRoute('PUT', '/api/admin/agency-branding', async (_match, request) => {
    const input = await readJson(request);
    const user = await authorize('admin', request, null, '/api/admin/agency-branding');
    return { status: 200, body: currentRuntime().agencyBranding.update(input, `staff:${user.id}`) };
  });
  adminRoute('POST', '/api/admin/agency-branding/restore', async (_match, request) => {
    const input = await readJson(request);
    const user = await authorize('admin', request, null, '/api/admin/agency-branding/restore');
    return { status: 200, body: currentRuntime().agencyBranding.restore(input, `staff:${user.id}`) };
  });
  adminRoute('GET', '/api/admin/staff/history', async (_match, request) => {
    const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
    if (query.getAll('before').length > 1) throw new AppError(400, 'invalid_value', 'Choose a valid history page.');
    return { status: 200, body: readStaffAccessHistory(dbForRequest, query.get('before')) };
  });
  adminRoute('POST', '/api/admin/staff', async (_match, request) => {
    const input = await readJson(request);
    const user = await authorize('admin', request);
    if (staffAuthMode === 'clerk') {
      if (Object.keys(input).sort().join(',') !== 'displayName,identityVerified,inviteEmail,role,username' || input.identityVerified !== true) {
        throw new AppError(400, 'invalid_value', 'Provide username, display name, role, staff email, and confirmation that you verified the intended recipient.');
      }
      const email = normalizeStaffInviteEmail(input.inviteEmail);
      const recipientKey = createHash('sha256').update(email).digest('hex');
      limitRequest(staffInvitations, request, String(user.id));
      limitRequest(staffInvitationRecipients, request, recipientKey);
      const invitation = await verifiedStaffInvitationContext(request);
      const actor = `staff:${user.id}`;
      const created = staffAuth.createClerkGrant(input, actor);
      try {
        await sendStaffInvite({
          ...invitation,
          email,
          code: created.link.code,
          expiresAt: created.link.expiresAt,
        });
        logStaffInvite('staff.invitation.send_accepted', request, created.user.id);
      } catch (error) {
        logStaffInvite('staff.invitation.delivery_failed', request, created.user.id);
        staffAuth.cancelClerkLink(created.user.username, created.link.code, actor);
        if (error instanceof AppError && error.code === 'staff_invites_unavailable') throw error;
        throw new AppError(502, 'staff_invite_failed', 'The staff account was created, but its invitation could not be sent. Retry from the staff list.');
      }
      return { status: 201, body: { user: created.user, invitation: { expiresAt: created.link.expiresAt, sent: true } } };
    }
    return { status: 201, body: staffAuth.createUser(input, user.displayName) };
  });
  adminRoute('POST', '/api/admin/staff/([a-z0-9][a-z0-9._-]{2,31})/invite', async (match, request) => {
    if (staffAuthMode !== 'clerk') throw new AppError(409, 'clerk_required', 'Clerk account linking is not enabled.');
    const input = await readJson(request);
    const user = await authorize('admin', request);
    if (Object.keys(input).sort().join(',') !== 'email,identityVerified' || input.identityVerified !== true) {
      throw new AppError(400, 'invalid_value', 'Provide the staff email and confirm that you verified the intended recipient.');
    }
    const email = normalizeStaffInviteEmail(input.email);
    const recipientKey = createHash('sha256').update(email).digest('hex');
    const actor = `staff:${user.id}`;
    const target = staffAuth.assertClerkLinkTarget(match[1]);
    limitRequest(staffInvitations, request, String(user.id));
    limitRequest(staffInvitationRecipients, request, recipientKey);
    const invitation = await verifiedStaffInvitationContext(request);
    let link = null;
    try {
      link = staffAuth.issueClerkLink(match[1], actor, email);
      await sendStaffInvite({
        ...invitation,
        email,
        code: link.code,
        expiresAt: link.expiresAt,
      });
      logStaffInvite('staff.invitation.send_accepted', request, target.staffUserId);
      return { status: 201, body: { sent: true, expiresAt: link.expiresAt } };
    } catch (error) {
      if (error instanceof AppError && ['rate_limited', 'user_not_found', 'staff_already_linked', 'platform_owner_protected'].includes(error.code)) throw error;
      if (link) {
        logStaffInvite('staff.invitation.delivery_failed', request, target.staffUserId);
      }
      if (link) staffAuth.cancelClerkLink(match[1], link.code, actor);
      if (error instanceof AppError && error.code === 'staff_invites_unavailable') throw error;
      throw new AppError(502, 'staff_invite_failed', 'The staff invitation could not be sent. Retry from the staff list.');
    }
  });
  adminRoute('POST', '/api/admin/staff/([a-z0-9][a-z0-9._-]{2,31})/details', async (match, request) => {
    const input = await readJson(request);
    // Recheck after reading the body so a revoked administrator cannot submit a delayed write.
    const user = await authorize('admin', request);
    return { status: 200, body: staffAuth.updateUser(match[1], input, `staff:${user.id}`) };
  });
  adminRoute('POST', '/api/admin/staff/([a-z0-9][a-z0-9._-]{2,31})/status', async (match, request, user) => {
    const input = await readJson(request);
    if (Object.keys(input).join(',') !== 'disabled' || typeof input.disabled !== 'boolean') {
      throw new AppError(400, 'invalid_value', 'Provide disabled as true or false.');
    }
    return { status: 200, body: staffAuth.setDisabled(match[1], input.disabled, `staff:${user.id}`) };
  });

  registerCaseRoutes({
    route: snapCaseworkRoute,
    readJson,
    idOf,
    cases,
    applications,
    rulesEngine,
    dbForRequest,
  });

  if (abawdRules) {
    // The same cited-rules tools the MCP server offers, over HTTP for the rules page. Read-only; nothing is stored.
    publicRoute('GET', '/api/rules/tools', async () => {
      if (!currentRuntime().profile.programs.SNAP.enabled) {
        throw new AppError(403, 'program_not_enabled', 'SNAP tools are not enabled for this agency.');
      }
      // The rules page serves SNAP tools only; Medicaid tools stay on the MCP server, which loads their own rule file.
      const tools = toolList().filter((tool) => !tool.name.startsWith('medicaid_') && (currentRuntime().partnerRules
        || (!tool.name.startsWith('abawd_') && tool.name !== 'list_rule_sets')));
      return { status: 200, body: { tools } };
    });
    publicRoute('POST', '/api/rules/tools/([a-z_]+)', async (match, request) => {
      if (!currentRuntime().profile.programs.SNAP.enabled) {
        throw new AppError(403, 'program_not_enabled', 'SNAP tools are not enabled for this agency.');
      }
      if ((!currentRuntime().partnerRules && (match[1].startsWith('abawd_') || match[1] === 'list_rule_sets'))) {
        throw new AppError(403, 'program_not_enabled', 'Partner rule tools are not enabled for this agency.');
      }
      // The agency's own jurisdiction answers its rules page; a request for another jurisdiction is refused.
      const body = await readJson(request);
      const agencyJurisdiction = currentRuntime().profile.stateCode;
      if (agencyJurisdiction && body && typeof body === 'object' && !Array.isArray(body) && ['snap_limits', 'snap_benefit', 'abawd_status'].includes(match[1])) {
        if (body.jurisdiction === undefined) body.jurisdiction = agencyJurisdiction;
        else if (typeof body.jurisdiction !== 'string' || body.jurisdiction.toUpperCase() !== agencyJurisdiction.toUpperCase()) {
          return { status: 422, body: { error: 'rules_refused', message: `This agency's rules page answers for ${agencyJurisdiction} only.` } };
        }
      }
      const outcome = match[1].startsWith('medicaid_') ? undefined : callTool(match[1], body, rulesContext);
      if (!outcome) throw new AppError(404, 'unknown_tool', 'No rules tool has that name.');
      if (outcome.isError) return { status: 422, body: { error: 'rules_refused', message: outcome.text } };
      return { status: 200, body: { text: outcome.text, ...outcome.structured } };
    });
  }

  if (partners) {
    // Partner API for ABAWD hours and exemption records. Partners sign each record with their own key.
    // The admin and consent routes stand in for state staff screens and a person's consent screen.
    publicRoute('GET', '/api/partner/rules', async () => ({
      status: 200,
      body: {
        agencyId: currentRuntime().agencyId,
        ruleSetId: partnerRules.id,
        monthlyHoursRequired: partnerRules.monthlyHoursRequired,
        activities: partnerRules.hourActivities.map((a) => ({ code: a.code, label: a.label, partnerTypes: a.partnerTypes, citation: a.citation })),
        maximumHoursInOneRecord: partnerRules.maximumHoursInOneRecord,
        exemptions: partnerRules.exemptions.map((e) => ({ code: e.code, label: e.label, partnerTypes: e.partnerTypes, citation: e.citation })),
        removedExemptions: partnerRules.removedExemptions.map((e) => ({ code: e.code, label: e.label, removedBy: e.removedBy })),
        medicaid: medicaidPartnerRulesSummary(currentRuntime().medicaidPartnerRules),
      },
    }));
    publicRoute('GET', '/api/partner/spec', async () => {
      if (!currentRuntime().partnerRules) throw new AppError(403, 'program_not_enabled', 'Partner services are not enabled for this agency.');
      return { status: 200, body: partnerApiSpec ?? {} };
    });
    publicRoute('POST', '/api/partner/records', async (_match, request) => ({ status: 201, body: partners.submitRecord(await readJson(request)) }));
    adminRoute('GET', '/api/admin/partners', async () => ({
      status: 200, body: { ...partners.listPartners(), agencyId: currentRuntime().agencyId },
    }));
    adminRoute('POST', '/api/admin/partners', async (_match, request, user) => ({ status: 201, body: partners.registerPartner(await readJson(request), user.displayName) }));
    adminRoute('POST', '/api/admin/partners/([A-Za-z0-9-]+)/status', async (match, request, user) => ({
      status: 200,
      body: partners.setPartnerStatus(match[1], (await readJson(request)).status, user.displayName),
    }));
    adminRoute('GET', '/api/admin/partners/([A-Za-z0-9-]+)/keys', async (match) => ({ status: 200, body: partners.listPartnerKeys(match[1]) }));
    adminRoute('POST', '/api/admin/partners/([A-Za-z0-9-]+)/keys', async (match, request, user) => ({
      status: 201, body: partners.addPartnerKey(match[1], await readJson(request), user.displayName),
    }));
    adminRoute('POST', '/api/admin/partners/([A-Za-z0-9-]+)/keys/([0-9]+)/revoke', async (match, request, user) => ({
      status: 200, body: partners.revokePartnerKey(match[1], Number(match[2]), await readJson(request), user.displayName),
    }));
    registerPartnerEvaluationRoutes({ route: snapCaseworkRoute, evaluations: partnerEvaluations, readJson,
      requireLegacyPerson: (id) => currentRuntime().programAccess.requireLegacyPerson(id) });
    // Staff review partner records for the programs they are assigned: SNAP records with SNAP access, Medicaid
    // records with Medicaid access. Staff with neither get the usual program access refusal.
    const reviewablePrograms = () => {
      const access = currentRuntime().programAccess;
      const codes = access.currentCodes() ?? [];
      const programs = [['SNAP', 'snap'], ['MEDICAID', 'medicaid']].filter(([code]) => codes.includes(code)).map(([, program]) => program);
      if (programs.length === 0) access.requireProgram('SNAP');
      return programs;
    };
    route('GET', '/api/admin/partner-records', async (_match, request) => {
      const programs = reviewablePrograms();
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      return { status: 200, body: partners.listRecords(query.get('status') ?? 'pending', programs) };
    });
    route('POST', '/api/admin/partner-records/([A-Za-z0-9-]+)/([A-Za-z0-9-]+)/review', async (match, request, user) => {
      const programs = reviewablePrograms();
      const body = await readJson(request);
      return { status: 200, body: partners.reviewRecord(match[1], match[2], body, actorIdentifier(user), programs) };
    });
    route('POST', '/api/admin/people/([A-Za-z0-9-]+)/access-code', async (match, _request, user) => {
      currentRuntime().programAccess.requirePersonProgram(match[1]);
      return { status: 201, body: personAuth.issueCode(match[1], actorIdentifier(user)) };
    });
    // The person's own consents and the partners they may choose. The person ID always comes from the session, never from the request.
    personRoute('GET', '/api/person/consents', async (_match, _request, person) => ({
      status: 200,
      body: { personId: person.personId, consents: partners.consentsFor(person.personId), partners: partners.listApprovedPartners() },
    }));
    personRoute('POST', '/api/person/consents', async (_match, request, person) => {
      const { partnerId, expiresOn } = await readJson(request);
      if (!partners.listApprovedPartners().some((partner) => partner.id === partnerId)) throw new AppError(404, 'partner_not_available', 'That organization is not available.');
      return { status: 201, body: partners.grantConsent({ personId: person.personId, partnerId, expiresOn }, `person:${person.personId}`, 'person') };
    });
    personRoute('POST', '/api/person/consents/revoke', async (_match, request, person) => {
      const { partnerId } = await readJson(request);
      return { status: 200, body: partners.revokeConsent({ personId: person.personId, partnerId }, `person:${person.personId}`, 'person') };
    });
    route('GET', '/api/admin/consents', async (_match, request) => {
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      const access = currentRuntime().programAccess;
      const codes = access.currentCodes();
      return { status: 200, body: partners.listConsents(query.get('status') ?? 'ending_soon',
        (id) => access.canAccessPerson(id, codes)) };
    });
    snapRoute('GET', '/api/admin/people/([A-Za-z0-9-]+)/ledger', async (match) => {
      currentRuntime().programAccess.requireLegacyPerson(match[1]);
      return { status: 200, body: partners.personLedger(match[1]) };
    });
    for (const [path, method, status] of [['', 'grantConsent', 201], ['/revoke', 'revokeConsent', 200]]) {
      route('POST', `/api/consents${path}`, async (_match, request, user) => {
        const body = await readJson(request);
        currentRuntime().programAccess.requirePersonProgram(body.personId);
        return { status, body: partners[method](body, actorIdentifier(user), 'staff') };
      });
    }
    route('GET', '/api/medicaid/people/([A-Za-z0-9-]+)/months', async (match, request) => {
      currentRuntime().programAccess.requireProgram('MEDICAID');
      currentRuntime().programAccess.requireLegacyPerson(match[1]);
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      return { status: 200, body: partners.medicaidMonthlyStatus(match[1], query.get('from'), query.get('to')) };
    });
    snapRoute('GET', '/api/abawd/people/([A-Za-z0-9-]+)/months', async (match, request) => {
      currentRuntime().programAccess.requireLegacyPerson(match[1]);
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      return { status: 200, body: partners.monthlyStatus(match[1], query.get('from'), query.get('to')) };
    });
  }

  // Every route outside 'public' needs a signed-in staff member. A person who must still choose a new password can do nothing else.
  async function authorize(access, request, match, pathname) {
    if (access === 'applicant') {
      if (request.method === 'POST') limitRequest(publicPosts, request);
      if (request.staffClerkId && residentAccounts.incomeLink(request.staffClerkId, match[1])) {
        return { applicationNumber: match[1], residentAccount: true };
      }
      const application = applicantAuth.applicationForToken(readCookie(request, APPLICANT_COOKIE));
      if (!application) throw new AppError(401, 'applicant_sign_in_required', 'Sign in with your application number and a new access code to continue.');
      if (application.applicationNumber !== match[1]) throw new AppError(403, 'application_not_available', 'You can only access the application you signed in to.');
      return application;
    }
    if (access === 'public') {
      if (request.method === 'POST') limitRequest(publicPosts, request);
      return null;
    }
    if (access === 'person') {
      if (request.method === 'POST') limitRequest(publicPosts, request);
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

  async function serveStatic(request, response, pathname) {
    const hostname = normalizeHostHeader(request.headers.host);
    const owner = await platformIdentity(request);
    const ownerSelectedAgency = owner ? agencies.get(readPlatformAgencyId(request)) : null;
    const staticRuntime = ownerSelectedAgency ?? (hostname ? agencyByHostname.get(hostname) : null);
    const staffMembership = staticRuntime && (staffAuthMode === 'clerk'
      ? staticRuntime.staffAuth.userForClerkId(request.staffClerkId)
      : staticRuntime.staffAuth.userForToken(readCookie(request, SESSION_COOKIE)));
    const authenticatedStaff = Boolean(request.staffClerkId || staffMembership || owner);
    const agencyServicePath = /^\/agency-services\/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)\/?$/.exec(pathname);
    const agencyInterviewPath = /^\/agency-services\/([A-Za-z0-9]+(?:-[A-Za-z0-9]+)*)\/interviews\/([A-Za-z0-9][A-Za-z0-9._-]{0,79})\/?$/.exec(pathname);
    const unifiedInterviewPath = /^\/interviews\/([A-Za-z0-9][A-Za-z0-9_-]{0,31})\/?$/.exec(pathname);
    const programInterviewPath = /^\/interviews\/([A-Za-z0-9][A-Za-z0-9_-]{0,31})\/([A-Za-z0-9][A-Za-z0-9._-]{0,79})\/?$/.exec(pathname);
    if (agencyServicePath && !(await platformOwner?.agencyRegistry?.publicService(agencyServicePath[1]))) {
      throw new AppError(404, 'agency_service_unavailable', 'That agency service is not available.');
    }
    if (agencyInterviewPath) {
      const confirmed = await platformOwner?.agencyRegistry?.confirmProgramAuthority(agencyInterviewPath[1], agencyInterviewPath[2]);
      if (!confirmed || !hasAgencyPack(confirmed.program.jurisdictionCode)) {
        throw new AppError(404, 'agency_program_authority_required', 'That agency service does not have active confirmed authority for this program workflow.');
      }
    }
    if (unifiedInterviewPath && !hasAgencyPack(unifiedInterviewPath[1])) {
      throw new AppError(404, 'jurisdiction_interview_unavailable', 'No agency pack is configured for the requested jurisdiction.');
    }
    if (programInterviewPath) {
      const slug = programInterviewPath[1].toLowerCase();
      const activePrograms = hasAgencyPack(slug)
        ? ((await platformOwner?.agencyRegistry?.activeProgramsForJurisdiction(slug))?.active ?? [])
        : [];
      if (!activePrograms.some((program) => program.programCode === programInterviewPath[2].toLowerCase())) {
        throw new AppError(404, 'program_interview_unavailable', 'That program interview is not available under active confirmed agency authority.');
      }
    }
    const requested = agencyInterviewPath || unifiedInterviewPath || programInterviewPath ? '/interview.html'
      : agencyServicePath ? '/agency-service.html'
      : pathname === '/' && !authenticatedStaff ? '/home.html'
      : pathname === '/' && owner ? (staticRuntime ? '/caseworker.html' : '/platform-owner.html')
        : pathname === '/' ? (staffAuthMode === 'clerk' ? '/staff-auth.html' : '/caseworker.html')
      : pathname === '/staff-auth.html' || pathname.startsWith('/staff-auth.html/') ? '/staff-auth.html'
      : pathname === '/programs' || pathname === '/programs/' ? '/programs/index.html'
        : pathname;
    const decoded = decodeURIComponent(requested);
    const relative = normalize(decoded).replace(/^[/\\]+/, '');
    const filePath = join(publicDirectory, relative);
    const insidePublic = filePath === publicDirectory || filePath.startsWith(publicDirectory + sep);
    const hidden = relative.split(sep).some((part) => part.startsWith('.'));
    if (!insidePublic || hidden) throw new AppError(404, 'not_found', 'Not found.');
    const info = await stat(filePath).catch(() => null);
    if (!info || !info.isFile()) throw new AppError(404, 'not_found', 'Not found.');
    const type = relative === 'rule-evidence-demo.json' ? 'application/json; charset=utf-8' : CONTENT_TYPES[extname(filePath)];
    if (!type) throw new AppError(404, 'not_found', 'Not found.');
    const content = await readFile(filePath);
    response.writeHead(200, { ...pageSecurityHeaders, ...(staffAuthMode === 'clerk' ? { 'content-security-policy': authContentSecurityPolicy(preview) } : {}), 'content-type': type, 'cache-control': 'no-store', 'content-length': content.length });
    response.end(request.method === 'HEAD' ? undefined : content);
  }

  const server = createHttpServer(async (request, response) => {
    const requestId = request.requestId ?? randomUUID();
    request.requestId = requestId;
    response.setHeader('x-request-id', requestId);
    try {
      checkRequestOrigin(request, trustedHostnames);
      const incomingUrl = new URL(request.url ?? '/', 'http://localhost');
      const { pathname, search } = incomingUrl;
      if (pathname.startsWith('/api/')) {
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
      if (request.method !== 'GET' && request.method !== 'HEAD') throw new AppError(405, 'method_not_allowed', 'That method is not allowed.');
      const owner = await platformIdentity(request);
      const hostname = normalizeHostHeader(request.headers.host);
      const ownerSelectedAgency = owner ? agencies.get(readPlatformAgencyId(request)) : null;
      const ownerPageAccess = Boolean(owner && (ownerSelectedAgency || (hostname && agencyByHostname.has(hostname))));
      const ownerNeedsAgency = owner && !ownerPageAccess && pathname.endsWith('.html')
        && !['/home.html', '/staff-auth.html', '/platform-owner.html', '/platform-reference-publication.html',
          '/programs/index.html', '/rule-evidence-guide.html'].includes(pathname);
      if (ownerNeedsAgency) {
        response.writeHead(303, { ...SECURITY_HEADERS, location: '/platform-owner.html#agencies', 'cache-control': 'no-store' });
        response.end();
        return;
      }
      if (isNeutralHost(normalizeHostHeader(request.headers.host))
        && pathname.endsWith('.html') && !['/home.html', '/staff-auth.html', '/platform-owner.html', '/platform-reference-publication.html', '/programs/index.html', '/rule-evidence-guide.html'].includes(pathname)
        && !ownerPageAccess) {
        const query = new URLSearchParams({ entry: 'choose-agency' });
        const safeResumePath = pathname === '/apply.html' ? '/apply.html'
          : pathname === '/application.html' ? '/application.html'
          : pathname === '/partner.html' ? '/partner.html'
            : pathname === '/signin.html' ? '/signin.html'
            : pathname === '/program-cases.html' && new URLSearchParams(search).get('applicant') === '1'
              ? '/program-cases.html?applicant=1' : null;
        if (safeResumePath) query.set('next', safeResumePath);
        response.writeHead(303, { ...SECURITY_HEADERS, location: `/?${query}`, 'cache-control': 'no-store' });
        response.end();
        return;
      }
      await serveStatic(request, response, pathname);
    } catch (error) {
      if (error instanceof AppError) {
        const wait = error.status === 429 && error.details?.retryAfterSeconds ? { 'retry-after': String(error.details.retryAfterSeconds) } : {};
        sendJson(response, error.status, { error: error.code, message: error.message, details: error.details }, wait);
      } else {
        console.error(JSON.stringify({
          level: 'error',
          event: 'http.request.failed',
          requestId,
          agencyId: options.agencyId ?? 'single-agency',
          errorName: error instanceof Error ? error.name : 'UnknownError',
        }));
        sendJson(response, 500, { error: 'server_error', message: 'Something went wrong. Try again.', requestId });
      }
    }
  });
  server.on('close', () => clearInterval(retentionTimer));
  return server;
}
