import { createServer as createHttpServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { verifyAuditLog } from '../audit/auditLog.js';
import { readStaffAccessHistory } from '../audit/staffAccessHistory.js';
import { createApplicationService } from '../applications/applicationService.js';
import { createIncomeSourceAdapterRegistry } from '../income/incomeEvidence.js';
import { createSyntheticPayrollAdapter } from '../income/employerRecordSource.js';
import { createCaseService } from '../cases/caseService.js';
import { MAXIMUM_DOCUMENT_BYTES } from '../documents/documentStore.js';
import { AppError } from '../errors.js';
import { createPartnerService } from '../partners/partnerService.js';
import { ABSOLUTE_TIMEOUT_MS, createStaffAuth } from '../auth/staffAuth.js';
import { PERSON_ABSOLUTE_TIMEOUT_MS, createPersonAuth } from '../auth/personAuth.js';
import { APPLICANT_ABSOLUTE_TIMEOUT_MS, createApplicantAuth } from '../auth/applicantAuth.js';
import { createRateLimiter } from './rateLimiter.js';
import { callTool, toolList } from '../mcp/tools.js';
import { createAgencyProfile } from '../iee/agencyProfile.js';
import { createLegacyAgencyProfile } from '../iee/agencyRuntime.js';
import { normalizeHostHeader } from './agencyRouter.js';
import { clerkContentSecurityPolicy } from './clerkSecurity.js';
import { createCodeDelivery } from '../messaging/codeDelivery.js';
import { createCommunicationProviderStatus } from '../messaging/communicationProviderStatus.js';
import { createSupportWorkspace } from '../support/supportWorkspace.js';
import { listProgramDirectory, PROGRAM_DIRECTORY_METADATA } from '../programs/programDirectory.js';
import { createSyntheticSubmissionSimulator } from '../programs/syntheticSubmissionSimulator.js';
import { createAiProviderRegistry } from '../ai/providerRegistry.js';
import { createAiProviderSettings } from '../ai/providerSettings.js';
import { createIncomeExtractionService } from '../ai/incomeExtraction.js';
import { createRulesEngine, RULES_COMPILER_VERSION } from '../rules/rulesEngine.js';
import { createPolicyControlService } from '../rules/policyControlService.js';
import { createIncomePolicyControlService } from '../rules/incomePolicyControlService.js';
import { createAiCallScope } from '../ai/callScope.js';
import { PLATFORM_ACCESS_MS, PLATFORM_REASONS } from '../platform/platformOwner.js';
import { normalizeStaffInviteEmail, staffAccessUrlForRequest } from '../messaging/resendStaffInvite.js';

const JSON_BODY_LIMIT = 64 * 1024;
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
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
const PLATFORM_COOKIE = '__Host-ivs_platform';

function readCookie(request, name) {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

// HttpOnly keeps the token away from page scripts. SameSite=Strict stops other sites from making the browser send it.
const sessionCookie = (token, maxAgeSeconds, name = SESSION_COOKIE) => `${name}=${token}; HttpOnly; SameSite=Strict; Secure; Path=/; Max-Age=${maxAgeSeconds}`;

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
  const hostname = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
  if (!LOCAL_HOSTNAMES.has(hostname) && !allowedHostnames.has(hostname)) throw new AppError(403, 'host_not_allowed', 'This host is not allowed.');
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

function safeFileName(name) {
  return name.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120);
}

export const DEFAULT_RATE_LIMITS = { publicPostsPerMinute: 300, signInsPerMinute: 30 };

export function createServer({ db, tenants: configuredTenants, defaultAgencyId, ruleSets, abawdRules, partnerApiSpec, options, employerRecords, documentStore, publicDirectory, clock = () => new Date(), rateLimits = {}, partnerLimits = {}, allowedHostnames = [], preview = false, staffAuthMode = 'local', communicationProviderStatus = createCommunicationProviderStatus(), aiProviderAdapters = [], platformOwner = null, sendStaffInvite = null, getVerifiedClerkEmail = null }) {
  const requestScope = new AsyncLocalStorage();
  const legacyProfile = createLegacyAgencyProfile(options?.agencyName);
  const tenantInputs = configuredTenants ?? [{
    agencyId: legacyProfile.agencyId,
    profile: legacyProfile,
    hostnames: [...LOCAL_HOSTNAMES, ...allowedHostnames],
    options,
    db,
    documentStore,
    partnerRules: abawdRules,
  }];
  if (!Array.isArray(tenantInputs) || tenantInputs.length === 0) throw new TypeError('At least one agency data store is required.');

  const agencies = new Map();
  const agencyByHostname = new Map();
  const aiProviderRegistry = createAiProviderRegistry(aiProviderAdapters);
  for (const input of tenantInputs) {
    if (!input || typeof input !== 'object' || !input.db || !Array.isArray(input.hostnames)) {
      throw new TypeError('Each agency needs a database and an explicit hostname list.');
    }
    const profile = createAgencyProfile(input.profile);
    if (profile.environment !== 'synthetic') throw new TypeError('Live agency profiles are not enabled in this development server.');
    if (!input.documentStore) throw new TypeError(`Agency ${profile.agencyId} needs its own document store.`);
    if (agencies.has(profile.agencyId)) throw new TypeError(`Agency ${profile.agencyId} is configured more than once.`);
    const agencyOptions = {
      ...options,
      ...input.options,
      agencyName: profile.displayName,
    };
    const boundSnapRules = profile.programs.SNAP.enabled
      ? ruleSets.find((ruleSet) => ruleSet.id === profile.programs.SNAP.ruleSetId && ruleSet.program === 'SNAP')
      : null;
    if (profile.programs.SNAP.enabled && !boundSnapRules) {
      throw new TypeError(`Agency ${profile.agencyId} must bind SNAP to one loaded SNAP rule set.`);
    }
    // The explicit profile binding identifies the agency's rule family. Keep its dated history
    // available for older cases, but do not expose other jurisdictions' SNAP rule families.
    const selectedRuleSets = boundSnapRules
      ? ruleSets.filter((ruleSet) => ruleSet.program === 'SNAP'
        && (profile.stateCode ? ruleSet.stateCodes.includes(profile.stateCode) : ruleSet.area === boundSnapRules.area))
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
    const incomePolicyControls = profile.programs.SNAP.enabled
      ? createIncomePolicyControlService({ db: input.db, agencyId: profile.agencyId, clock })
      : null;
    const rulesEngine = createRulesEngine({
      db: input.db, providerRegistry: aiProviderRegistry, providerSettings: aiProviderSettings,
      agencyId: profile.agencyId, environment: profile.environment, aiCallScope,
      incomePolicyForDate: (date) => incomePolicyControls?.policyForDate(date),
      clock,
    });
    const policyControls = profile.programs.SNAP.enabled ? createPolicyControlService({
      db: input.db, agencyId: profile.agencyId, ruleSets: selectedRuleSets,
      boundRuleSetId: profile.programs.SNAP.ruleSetId,
      explainPolicyImpact: rulesEngine.explainPolicyImpact,
      compilerVersion: RULES_COMPILER_VERSION,
      clock,
    }) : null;
    const runtime = {
      agencyId: profile.agencyId,
      profile,
      options: agencyOptions,
      db: input.db,
      documentStore: input.documentStore,
      partnerRules,
      rulesContext: { clock, snapRuleSets: selectedRuleSets, abawdRules: partnerRules },
      cases: createCaseService({ db: input.db, ruleSets: selectedRuleSets, rulesEngine, clock }),
      partners: partnerRules ? createPartnerService({ db: input.db, rules: partnerRules, clock, limits: partnerLimits }) : null,
      applications: createApplicationService({
        db: input.db,
        agencyId: profile.agencyId,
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
      personAuth: createPersonAuth({ db: input.db, clock }),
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
    runtime.support = createSupportWorkspace({
      db: input.db, agencyId: profile.agencyId, agencyName: profile.displayName, clock,
    });
    agencies.set(profile.agencyId, runtime);
    for (const host of input.hostnames) {
      const hostname = String(host).toLowerCase().replace(/\.$/, '');
      if (!LOCAL_HOSTNAMES.has(hostname) && !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/.test(hostname)) {
        throw new TypeError(`Agency ${profile.agencyId} has an invalid hostname.`);
      }
      if (agencyByHostname.has(hostname)) throw new TypeError(`Hostname ${hostname} is assigned to multiple agencies.`);
      agencyByHostname.set(hostname, runtime);
    }
  }
  const fallbackAgencyId = defaultAgencyId ?? legacyProfile.agencyId;
  if (!agencies.has(fallbackAgencyId)) throw new TypeError('The default agency must have a configured data store.');
  const trustedHostnames = new Set(agencyByHostname.keys());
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
  const documentStoreForRequest = proxyService('documentStore');
  const cases = proxyService('cases');
  const partners = proxyService('partners');
  const applications = proxyService('applications');
  const staffAuth = proxyService('staffAuth');
  const personAuth = proxyService('personAuth');
  const applicantAuth = proxyService('applicantAuth');
  const aiProviderSettings = proxyService('aiProviderSettings');
  const rulesEngine = proxyService('rulesEngine');
  const codeDelivery = proxyService('codeDelivery');
  const support = proxyService('support');
  const syntheticSubmissionSimulator = createSyntheticSubmissionSimulator({ clock });
  const rulesContext = proxyObject('rulesContext');
  const platformIdentity = (request) => staffAuthMode === 'clerk' && platformOwner
    ? platformOwner.ownerForClerk(request.staffClerkId) : null;
  function sessionUser(request) {
    if (request.platformAccess) return platformOwner.member(currentRuntime().db, request.platformAccess.ownerId);
    return staffAuthMode === 'clerk' ? staffAuth.userForClerkId(request.staffClerkId) : staffAuth.userForToken(readCookie(request, SESSION_COOKIE));
  }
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
  const publicPosts = { hit: (...args) => currentRuntime().limiters.publicPosts.hit(...args) };
  const signIns = { hit: (...args) => currentRuntime().limiters.signIns.hit(...args) };
  const staffInvitations = { hit: (...args) => currentRuntime().limiters.staffInvitations.hit(...args) };
  const staffInvitationRecipients = { hit: (...args) => currentRuntime().limiters.staffInvitationRecipients.hit(...args) };
  // Public POST routes and sign-ins are counted independently for each agency.
  function limitRequest(limiter, request, key = request.socket.remoteAddress ?? 'unknown') {
    const turn = limiter.hit(key);
    if (!turn.allowed) throw new AppError(429, 'rate_limited', `Too many requests. Wait ${turn.retryAfterSeconds} seconds and try again.`, { retryAfterSeconds: turn.retryAfterSeconds });
  }

  const routes = [];
  // access: 'staff' (the default, so a new route is closed until someone opens it), 'admin', 'public', or
  // 'passwordChange' (a staff member who must still choose a new password).
  const route = (method, pattern, handler, access = 'staff') => routes.push({ method, pattern: new RegExp(`^${pattern}$`), handler, access });
  const publicRoute = (method, pattern, handler) => route(method, pattern, handler, 'public');
  const personRoute = (method, pattern, handler) => route(method, pattern, handler, 'person');
  const adminRoute = (method, pattern, handler) => route(method, pattern, handler, 'admin');
  const idOf = (match) => Number(match[1]);
  route('GET', '/api/support', async (_match, _request, user) => ({
    status: 200,
    body: { ...support.overview(user), communications: await communicationProviderStatus.overview() },
  }));
  adminRoute('POST', '/api/support/guidance', async (_match, request, user) => ({
    status: 201, body: support.createGuidance(await readJson(request), user),
  }));
  adminRoute('POST', '/api/support/guidance/([a-fA-F0-9-]{36})/revisions', async (match, request, user) => ({
    status: 201, body: support.reviseGuidance(match[1], await readJson(request), user),
  }));
  adminRoute('POST', '/api/support/guidance/([a-fA-F0-9-]{36})/revisions/([a-fA-F0-9-]{36})/review', async (match, request, user) => ({
    status: 200, body: support.reviewGuidance(match[1], match[2], await readJson(request), user),
  }));
  adminRoute('POST', '/api/support/guidance/([a-fA-F0-9-]{36})/withdraw', async (match, _request, user) => ({
    status: 200, body: support.withdrawGuidance(match[1], user),
  }));
  adminRoute('PUT', '/api/support/policy', async (_match, request, user) => ({
    status: 200, body: support.updatePolicy(await readJson(request), user),
  }));
  adminRoute('GET', '/api/admin/ai-provider-settings', async () => ({
    status: 200, body: aiProviderSettings.read(),
  }));
  const policyControlsForRequest = () => {
    const service = currentRuntime().policyControls;
    if (!service) throw new AppError(403, 'program_not_enabled', 'SNAP policy controls are not enabled for this agency.');
    return service;
  };
  adminRoute('GET', '/api/admin/policies', async () => {
    return { status: 200, body: policyControlsForRequest().list() };
  });
  adminRoute('POST', '/api/admin/policies', async (_match, request, user) => {
    return { status: 201, body: policyControlsForRequest().stage(await readJson(request), user.displayName) };
  });
  adminRoute('GET', '/api/admin/policies/([0-9a-f-]{36})', async (match) => ({
    status: 200, body: policyControlsForRequest().getRevision(match[1]),
  }));
  adminRoute('POST', '/api/admin/policies/([0-9a-f-]{36})/test', async (match, _request, user) => ({
    status: 200, body: await policyControlsForRequest().test(match[1], user.displayName),
  }));
  adminRoute('GET', '/api/admin/policy-tests/([0-9a-f-]{36})', async (match) => ({
    status: 200, body: policyControlsForRequest().getTest(match[1]),
  }));
  adminRoute('POST', '/api/admin/policies/([0-9a-f-]{36})/activate', async (match, request, user) => ({
    status: 200, body: policyControlsForRequest().activate(match[1], await readJson(request), user.displayName),
  }));
  const incomePolicyControlsForRequest = () => {
    const service = currentRuntime().incomePolicyControls;
    if (!service) throw new AppError(403, 'program_not_enabled', 'SNAP income policy controls are not enabled for this agency.');
    return service;
  };
  adminRoute('GET', '/api/admin/income-policies', async () => ({
    status: 200, body: incomePolicyControlsForRequest().list(),
  }));
  adminRoute('POST', '/api/admin/income-policies', async (_match, request, user) => ({
    status: 201, body: incomePolicyControlsForRequest().stage(await readJson(request), user.displayName),
  }));
  adminRoute('GET', '/api/admin/income-policies/([0-9a-f-]{36})', async (match) => ({
    status: 200, body: incomePolicyControlsForRequest().getRevision(match[1]),
  }));
  adminRoute('POST', '/api/admin/income-policies/([0-9a-f-]{36})/test', async (match, _request, user) => ({
    status: 200, body: await incomePolicyControlsForRequest().test(match[1], user.displayName),
  }));
  adminRoute('GET', '/api/admin/income-policy-tests/([0-9a-f-]{36})', async (match) => ({
    status: 200, body: incomePolicyControlsForRequest().getTest(match[1]),
  }));
  adminRoute('POST', '/api/admin/income-policies/([0-9a-f-]{36})/activate', async (match, request, user) => ({
    status: 200, body: incomePolicyControlsForRequest().activate(match[1], await readJson(request), user.displayName),
  }));
  adminRoute('PUT', '/api/admin/ai-provider-settings', async (_match, request, user) => ({
    status: 200, body: aiProviderSettings.update(await readJson(request), user),
  }));
  route('POST', '/api/support/interactions', async (_match, request, user) => ({
    status: 201, body: support.create(await readJson(request), user),
  }));
  route('GET', '/api/support/interactions/([a-fA-F0-9-]+)', async (match, _request, user) => ({
    status: 200, body: support.detail(match[1], user),
  }));
  route('PATCH', '/api/support/interactions/([a-fA-F0-9-]+)', async (match, request, user) => ({
    status: 200, body: support.update(match[1], await readJson(request), user),
  }));
  route('POST', '/api/support/interactions/([a-fA-F0-9-]+)/calls', async (match, request, user) => ({
    status: 200, body: support.callControl(match[1], await readJson(request), user),
  }));
  route('POST', '/api/support/interactions/([a-fA-F0-9-]+)/appointments', async (match, request, user) => ({
    status: 200, body: support.appointmentControl(match[1], await readJson(request), user),
  }));
  route('POST', '/api/support/interactions/([a-fA-F0-9-]+)/verify', async (match, request, user) => ({
    status: 200, body: support.verify(match[1], await readJson(request), user),
  }));
  route('POST', '/api/support/interactions/([a-fA-F0-9-]+)/messages', async (match, request, user) => ({
    status: 201, body: support.message(match[1], await readJson(request), user),
  }));

  publicRoute('GET', '/api/programs', async () => ({
    status: 200,
    body: { ...PROGRAM_DIRECTORY_METADATA, programs: listProgramDirectory() },
  }));
  publicRoute('POST', '/api/programs/simulate', async (_match, request) => ({
    status: 200,
    body: syntheticSubmissionSimulator.run(await readJson(request), listProgramDirectory()),
  }));

  publicRoute('GET', '/api/applicant/session', async (_match, request) => ({
    status: 200,
    body: { application: applicantAuth.applicationForToken(readCookie(request, APPLICANT_COOKIE)) },
  }));
  publicRoute('POST', '/api/applicant/signin', async (_match, request) => {
    limitRequest(signIns, request);
    const { applicationNumber, code } = await readJson(request);
    const result = applicantAuth.signIn(applicationNumber, code);
    return {
      status: 200,
      body: { applicationNumber: result.applicationNumber, expiresAt: result.expiresAt },
      headers: { 'set-cookie': sessionCookie(result.token, APPLICANT_ABSOLUTE_TIMEOUT_MS / 1000, APPLICANT_COOKIE) },
    };
  });
  publicRoute('POST', '/api/applicant/signout', async (_match, request) => {
    applicantAuth.signOut(readCookie(request, APPLICANT_COOKIE));
    return { status: 200, body: { signedOut: true }, headers: { 'set-cookie': sessionCookie('', 0, APPLICANT_COOKIE) } };
  });
  route('POST', '/api/cases/([0-9]+)/applicant-access', async (match, _request, user) => ({
    status: 201, body: applicantAuth.issueCode(idOf(match), user.displayName),
  }));
  route('POST', '/api/cases/([0-9]+)/applicant-access/revoke', async (match, _request, user) => ({
    status: 200, body: applicantAuth.revoke(idOf(match), user.displayName),
  }));
  route('GET', '/api/cases/([0-9]+)/code-delivery', async (match, _request, user) => ({
    status: 200, body: codeDelivery.view(idOf(match), user),
  }));
  adminRoute('PUT', '/api/code-delivery/policy', async (_match, request, user) => ({
    status: 200, body: codeDelivery.updatePolicy(await readJson(request), user),
  }));
  route('POST', '/api/cases/([0-9]+)/code-delivery/destinations', async (match, request, user) => ({
    status: 201, body: codeDelivery.addDestination(idOf(match), await readJson(request), user),
  }));
  route('POST', '/api/cases/([0-9]+)/code-delivery/destinations/([a-fA-F0-9-]+)/verify', async (match, request, user) => ({
    status: 200, body: codeDelivery.verifyDestination(idOf(match), match[2], await readJson(request), user),
  }));
  route('POST', '/api/cases/([0-9]+)/code-delivery/destinations/([a-fA-F0-9-]+)/withdraw', async (match, request, user) => ({
    status: 200, body: codeDelivery.withdrawDestination(idOf(match), match[2], await readJson(request), user),
  }));
  route('POST', '/api/cases/([0-9]+)/code-delivery/send', async (match, request, user) => ({
    status: 201, body: await codeDelivery.send(idOf(match), await readJson(request), user),
  }));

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
  publicRoute('GET', '/api/session', async (_match, request) => ({
    status: 200,
    body: {
      agencyId: currentRuntime().agencyId,
      agencyName: optionsForRequest.agencyName,
      helpPhone: optionsForRequest.helpPhone ?? '',
      branding: currentRuntime().profile.branding,
      programs: Object.fromEntries(Object.entries(currentRuntime().profile.programs).map(([name, program]) => [name, program.enabled])),
      user: sessionUser(request),
      isPlatformOwner: Boolean(platformIdentity(request)),
      platformAccess: request.platformAccess ? {
        agencyId: request.platformAccess.agencyId, reasonCode: request.platformAccess.reasonCode, expiresAt: request.platformAccess.expiresAt,
      } : null,
      ownerSetupRequired: !staffAuth.hasOwner(),
      staffAuthProvider: staffAuthMode,
      clerkSignedIn: staffAuthMode === 'clerk' && Boolean(request.staffClerkId),
    },
  }));
  publicRoute('GET', '/api/platform/session', async (_match, request) => {
    const owner = platformIdentity(request);
    const access = owner ? platformOwner.accessFor(request.staffClerkId, readCookie(request, PLATFORM_COOKIE), normalizeHostHeader(request.headers.host)) : null;
    return { status: 200, body: {
      staffAuthProvider: staffAuthMode, clerkSignedIn: staffAuthMode === 'clerk' && Boolean(request.staffClerkId),
      ownerSetupRequired: Boolean(platformOwner && !platformOwner.hasOwner()),
      isPlatformOwner: Boolean(owner),
      activeAccess: access ? { agencyId: access.agencyId, reasonCode: access.reasonCode, expiresAt: access.expiresAt } : null,
      reasons: PLATFORM_REASONS,
      agencies: owner ? [...agencies.values()].map((agency) => ({
        agencyId: agency.agencyId, displayName: agency.profile.displayName, ownerConfigured: agency.staffAuth.hasOwner(),
      })) : [],
    } };
  });
  publicRoute('POST', '/api/platform/claim-owner', async (_match, request) => {
    limitRequest(signIns, request);
    return { status: 201, body: requirePlatformService().claim(await readJson(request), request.staffClerkId) };
  });
  publicRoute('POST', '/api/platform/access', async (_match, request) => {
    limitRequest(signIns, request);
    const result = requirePlatformService().begin(await readJson(request), request.staffClerkId, normalizeHostHeader(request.headers.host), agencies);
    return { status: 201, body: { access: result.access, workspaceUrl: '/caseworker.html' },
      headers: { 'set-cookie': sessionCookie(result.token, PLATFORM_ACCESS_MS / 1000, PLATFORM_COOKIE) } };
  });
  publicRoute('POST', '/api/platform/exit', async (_match, request) => {
    const input = await readJson(request);
    if (Object.keys(input).length) throw new AppError(400, 'invalid_platform_input', 'Do not provide fields when ending access.');
    return { status: 200, body: requirePlatformService().end(request.staffClerkId, readCookie(request, PLATFORM_COOKIE), normalizeHostHeader(request.headers.host), agencies),
      headers: { 'set-cookie': sessionCookie('', 0, PLATFORM_COOKIE) } };
  });
  publicRoute('GET', '/api/platform/history', async (_match, request) => ({
    status: 200, body: requirePlatformService().history(request.staffClerkId),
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
    return { status: 200, body: requirePlatformService().listRuleSources(request.staffClerkId, filters) };
  });
  publicRoute('GET', '/api/platform/rule-sources/([a-f0-9]{64})/history', async (match, request) => ({
    status: 200, body: requirePlatformService().ruleSourceHistory(request.staffClerkId, match[1]),
  }));
  publicRoute('POST', '/api/platform/rule-sources/([a-f0-9]{64})', async (match, request) => ({
    status: 200, body: requirePlatformService().updateRuleSource(request.staffClerkId, match[1], await readJson(request)),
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
    return { status: 200, body: requirePlatformService().listAuthorityRecords(request.staffClerkId, filters) };
  });
  publicRoute('POST', '/api/auth/signin', async (_match, request) => {
    if (staffAuthMode === 'clerk') throw new AppError(410, 'use_clerk', 'Use Clerk sign-in. Local staff passwords are no longer accepted.');
    limitRequest(signIns, request);
    const { username, password } = await readJson(request);
    const result = staffAuth.signIn(username, password);
    return { status: 200, body: { user: result.user }, headers: { 'set-cookie': sessionCookie(result.token, Math.floor(ABSOLUTE_TIMEOUT_MS / 1000)) } };
  });
  publicRoute('POST', '/api/auth/setup-owner', async (_match, request) => {
    if (staffAuthMode === 'clerk') throw new AppError(410, 'use_clerk', 'Sign in with Clerk, then use agency owner setup.');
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
  adminRoute('GET', '/api/admin/staff', async () => ({ status: 200, body: { staff: staffAuth.listUsers() } }));
  adminRoute('GET', '/api/admin/staff/history', async (_match, request) => {
    const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
    if (query.getAll('before').length > 1) throw new AppError(400, 'invalid_value', 'Choose a valid history page.');
    return { status: 200, body: readStaffAccessHistory(dbForRequest, query.get('before')) };
  });
  adminRoute('POST', '/api/admin/staff', async (_match, request, user) => {
    const input = await readJson(request);
    if (staffAuthMode === 'clerk') {
      if (Object.keys(input).sort().join(',') !== 'displayName,identityVerified,inviteEmail,role,username' || input.identityVerified !== true) {
        throw new AppError(400, 'invalid_value', 'Provide username, display name, role, staff email, and confirmation that you verified the intended recipient.');
      }
      if (typeof sendStaffInvite !== 'function' || sendStaffInvite.configured === false) {
        throw new AppError(503, 'staff_invites_unavailable', 'Staff invitations are unavailable until the Resend sender address is configured.');
      }
      const email = normalizeStaffInviteEmail(input.inviteEmail);
      const recipientKey = createHash('sha256').update(email).digest('hex');
      limitRequest(staffInvitations, request, String(user.id));
      limitRequest(staffInvitationRecipients, request, recipientKey);
      const actor = `staff:${user.id}`;
      const created = staffAuth.createClerkGrant(input, actor);
      try {
        await sendStaffInvite({
          email,
          code: created.link.code,
          expiresAt: created.link.expiresAt,
          accessUrl: staffAccessUrlForRequest(request, trustedHostnames, sendStaffInvite?.testOnlyAllowLocalHosts === true),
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
  adminRoute('POST', '/api/admin/staff/([a-z0-9][a-z0-9._-]{2,31})/invite', async (match, request, user) => {
    if (staffAuthMode !== 'clerk') throw new AppError(409, 'clerk_required', 'Clerk account linking is not enabled.');
    const input = await readJson(request);
    if (Object.keys(input).sort().join(',') !== 'email,identityVerified' || input.identityVerified !== true) {
      throw new AppError(400, 'invalid_value', 'Provide the staff email and confirm that you verified the intended recipient.');
    }
    if (typeof sendStaffInvite !== 'function' || sendStaffInvite.configured === false) {
      throw new AppError(503, 'staff_invites_unavailable', 'Staff invitations are unavailable until the Resend sender address is configured.');
    }
    const email = normalizeStaffInviteEmail(input.email);
    const recipientKey = createHash('sha256').update(email).digest('hex');
    const actor = `staff:${user.id}`;
    const target = staffAuth.assertClerkLinkTarget(match[1]);
    let link = null;
    try {
      limitRequest(staffInvitations, request, String(user.id));
      limitRequest(staffInvitationRecipients, request, recipientKey);
      link = staffAuth.issueClerkLink(match[1], actor, email);
      await sendStaffInvite({
        email,
        code: link.code,
        expiresAt: link.expiresAt,
        accessUrl: staffAccessUrlForRequest(request, trustedHostnames, sendStaffInvite?.testOnlyAllowLocalHosts === true),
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
    const user = authorize('admin', request);
    return { status: 200, body: staffAuth.updateUser(match[1], input, `staff:${user.id}`) };
  });
  adminRoute('POST', '/api/admin/staff/([a-z0-9][a-z0-9._-]{2,31})/status', async (match, request, user) => {
    const input = await readJson(request);
    if (Object.keys(input).join(',') !== 'disabled' || typeof input.disabled !== 'boolean') {
      throw new AppError(400, 'invalid_value', 'Provide disabled as true or false.');
    }
    return { status: 200, body: staffAuth.setDisabled(match[1], input.disabled, `staff:${user.id}`) };
  });

  route('GET', '/api/cases', async () => ({ status: 200, body: { cases: cases.listCases() } }));
  route('GET', '/api/cases/([0-9]+)', async (match) => ({ status: 200, body: cases.getCase(idOf(match)) }));
  route('GET', '/api/cases/([0-9]+)/rules-evaluations/([a-f0-9-]{36})', async (match) => ({
    status: 200, body: rulesEngine.readRun(idOf(match), match[2]),
  }));
  route('GET', '/api/cases/([0-9]+)/income-ai-actions/([a-f0-9-]{36})', async (match) => ({
    status: 200, body: cases.getIncomeAiAction(idOf(match), match[2]),
  }));
  route('POST', '/api/cases/([0-9]+)/evaluate', async (match, _request, user) => ({
    status: 200, body: await cases.evaluateRules(idOf(match), user.displayName),
  }));
  route('PATCH', '/api/cases/([0-9]+)/household', async (match, request, user) => ({
    status: 200,
    body: cases.updateHousehold(idOf(match), await readJson(request), user.displayName),
  }));
  route('POST', '/api/cases/([0-9]+)/income/confirm', async (match, request, user) => ({
    status: 200,
    body: await cases.confirmIncome(idOf(match), await readJson(request), user.displayName),
  }));
  route('POST', '/api/cases/([0-9]+)/decision', async (match, request, user) => {
    const body = await readJson(request);
    const result = await cases.decide(idOf(match), { ...body, idempotencyKey: request.headers['idempotency-key'] }, user.displayName);
    return { status: result.replayed ? 200 : 201, body: result.case };
  });
  route('POST', '/api/cases/([0-9]+)/escalate', async (match, request, user) => ({
    status: 200,
    body: cases.escalate(idOf(match), await readJson(request), user.displayName),
  }));
  route('POST', '/api/cases/([0-9]+)/release', async (match, _request, user) => ({
    status: 200,
    body: cases.releaseEscalation(idOf(match), user.displayName),
  }));
  route('POST', '/api/cases/([0-9]+)/reopen', async (match, request, user) => ({
    status: 200,
    body: cases.reopen(idOf(match), await readJson(request), user.displayName),
  }));
  route('GET', '/api/audit/verify', async () => ({ status: 200, body: verifyAuditLog(dbForRequest) }));

  route('GET', '/api/documents/([0-9]+)', async (match) => {
    const row = dbForRequest.prepare('SELECT original_name, content_type, stored_name FROM documents WHERE id = ?').get(Number(match[1]));
    if (!row) throw new AppError(404, 'document_not_found', 'That document does not exist.');
    return {
      status: 200,
      raw: documentStoreForRequest.read(row.stored_name),
      headers: {
        'content-type': row.content_type,
        'content-disposition': `inline; filename="${safeFileName(row.original_name)}"`,
        'content-security-policy': 'sandbox',
        'cache-control': 'no-store',
      },
    };
  });

  if (abawdRules) {
    // The same cited-rules tools the MCP server offers, over HTTP for the rules page. Read-only; nothing is stored.
    publicRoute('GET', '/api/rules/tools', async () => {
      if (!currentRuntime().profile.programs.SNAP.enabled) {
        throw new AppError(403, 'program_not_enabled', 'SNAP tools are not enabled for this agency.');
      }
      const tools = toolList().filter((tool) => currentRuntime().partnerRules
        || (!tool.name.startsWith('abawd_') && tool.name !== 'list_rule_sets'));
      return { status: 200, body: { tools } };
    });
    publicRoute('POST', '/api/rules/tools/([a-z_]+)', async (match, request) => {
      if (!currentRuntime().profile.programs.SNAP.enabled) {
        throw new AppError(403, 'program_not_enabled', 'SNAP tools are not enabled for this agency.');
      }
      if ((!currentRuntime().partnerRules && (match[1].startsWith('abawd_') || match[1] === 'list_rule_sets'))) {
        throw new AppError(403, 'program_not_enabled', 'Partner rule tools are not enabled for this agency.');
      }
      const outcome = callTool(match[1], await readJson(request), rulesContext);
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
      },
    }));
    publicRoute('GET', '/api/partner/spec', async () => {
      if (!currentRuntime().partnerRules) throw new AppError(403, 'program_not_enabled', 'Partner services are not enabled for this agency.');
      return { status: 200, body: partnerApiSpec ?? {} };
    });
    publicRoute('POST', '/api/partner/records', async (_match, request) => ({ status: 201, body: partners.submitRecord(await readJson(request)) }));
    adminRoute('POST', '/api/admin/partners', async (_match, request, user) => ({ status: 201, body: partners.registerPartner(await readJson(request), user.displayName) }));
    adminRoute('POST', '/api/admin/partners/([A-Za-z0-9-]+)/status', async (match, request, user) => ({
      status: 200,
      body: partners.setPartnerStatus(match[1], (await readJson(request)).status, user.displayName),
    }));
    route('GET', '/api/admin/partner-records', async (_match, request) => {
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      return { status: 200, body: partners.listRecords(query.get('status') ?? 'pending') };
    });
    route('POST', '/api/admin/partner-records/([A-Za-z0-9-]+)/([A-Za-z0-9-]+)/review', async (match, request, user) => ({
      status: 200,
      body: partners.reviewRecord(match[1], match[2], await readJson(request), user.displayName),
    }));
    route('POST', '/api/admin/people/([A-Za-z0-9-]+)/access-code', async (match, _request, user) => ({ status: 201, body: personAuth.issueCode(match[1], user.displayName) }));
    publicRoute('GET', '/api/person/session', async (_match, request) => ({
      status: 200,
      body: {
        agencyId: currentRuntime().agencyId,
        agencyName: optionsForRequest.agencyName,
        helpPhone: optionsForRequest.helpPhone ?? '',
        branding: currentRuntime().profile.branding,
        programs: Object.fromEntries(Object.entries(currentRuntime().profile.programs).map(([name, program]) => [name, program.enabled])),
        person: personAuth.personForToken(readCookie(request, PERSON_COOKIE)),
      },
    }));
    publicRoute('POST', '/api/person/signin', async (_match, request) => {
      limitRequest(signIns, request);
      const { personId, code } = await readJson(request);
      const result = personAuth.signIn(personId, code);
      return { status: 200, body: { personId: result.personId }, headers: { 'set-cookie': sessionCookie(result.token, Math.floor(PERSON_ABSOLUTE_TIMEOUT_MS / 1000), PERSON_COOKIE) } };
    });
    personRoute('POST', '/api/person/signout', async (_match, request, person) => {
      personAuth.signOut(readCookie(request, PERSON_COOKIE), person);
      return { status: 200, body: { signedOut: true }, headers: { 'set-cookie': sessionCookie('', 0, PERSON_COOKIE) } };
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
      return { status: 200, body: partners.listConsents(query.get('status') ?? 'ending_soon') };
    });
    route('GET', '/api/admin/people/([A-Za-z0-9-]+)/ledger', async (match) => ({ status: 200, body: partners.personLedger(match[1]) }));
    route('POST', '/api/consents', async (_match, request, user) => ({ status: 201, body: partners.grantConsent(await readJson(request), user.displayName, 'staff') }));
    route('POST', '/api/consents/revoke', async (_match, request, user) => ({ status: 200, body: partners.revokeConsent(await readJson(request), user.displayName, 'staff') }));
    route('GET', '/api/abawd/people/([A-Za-z0-9-]+)/months', async (match, request) => {
      const query = new URL(request.url ?? '/', 'http://localhost').searchParams;
      return { status: 200, body: partners.monthlyStatus(match[1], query.get('from'), query.get('to')) };
    });
  }

  route('GET', '/api/applications/([0-9]+)', async (match) => ({ status: 200, body: applications.getApplication(match[1]) }), 'applicant');
  route('GET', '/api/applications/([0-9]+)/documents', async (match) => ({ status: 200, body: { documents: applications.listDocuments(match[1]) } }), 'applicant');
  route('POST', '/api/applications/([0-9]+)/income-consent', async (match, request) => ({
    status: 201,
    body: applications.grantIncomeConsent(match[1], await readJson(request)),
  }), 'applicant');
  route('POST', '/api/applications/([0-9]+)/income-consent/revoke', async (match, request) => ({
    status: 200,
    body: applications.revokeIncomeConsent(match[1], await readJson(request)),
  }), 'applicant');
  route('POST', '/api/applications/([0-9]+)/income-lookup', async (match, request) => ({
    status: 200,
    body: await applications.lookupEmployerRecord(match[1], await readJson(request)),
  }), 'applicant');
  route('POST', '/api/applications/([0-9]+)/documents', async (match, request) => {
    const buffer = await readBody(request, MAXIMUM_DOCUMENT_BYTES + 1024);
    let name = 'pay-stub';
    try {
      name = decodeURIComponent(request.headers['x-file-name'] ?? name);
    } catch {
      name = 'pay-stub';
    }
    return { status: 201, body: applications.saveDocument(match[1], buffer, name, request.headers['x-income-consent-id']) };
  }, 'applicant');
  route('POST', '/api/applications/([0-9]+)/income', async (match, request) => ({
    status: 201,
    body: await applications.submitIncome(match[1], await readJson(request), { requestId: request.requestId }),
  }), 'applicant');

  // Every route outside 'public' needs a signed-in staff member. A person who must still choose a new password can do nothing else.
  function authorize(access, request, match) {
    if (access === 'applicant') {
      if (request.method === 'POST') limitRequest(publicPosts, request);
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
      const person = personAuth.personForToken(readCookie(request, PERSON_COOKIE));
      if (!person) throw new AppError(401, 'person_sign_in_required', 'Sign in with your access code to continue.');
      return person;
    }
    const user = sessionUser(request);
    if (!user) {
      if (platformIdentity(request)) throw new AppError(403, 'platform_access_required', 'Choose an agency and an access reason in the platform-owner console first.');
      if (staffAuthMode === 'clerk' && request.staffClerkId) throw new AppError(403, 'staff_access_required', 'This Clerk account has no active staff access for this agency.');
      throw new AppError(401, 'sign_in_required', 'Sign in to continue.');
    }
    if (staffAuthMode === 'clerk' && access === 'passwordChange') throw new AppError(410, 'use_clerk', 'Manage your session and password through Clerk.');
    if (user.mustChangePassword && access !== 'passwordChange') throw new AppError(403, 'password_change_required', 'Choose a new password before you continue.');
    if (access === 'admin' && user.role !== 'admin') throw new AppError(403, 'admin_only', 'Only an admin can do that.');
    return user;
  }

  async function serveStatic(request, response, pathname) {
    const requested = pathname === '/' ? '/caseworker.html'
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
    const type = CONTENT_TYPES[extname(filePath)];
    if (!type) throw new AppError(404, 'not_found', 'Not found.');
    const content = await readFile(filePath);
    response.writeHead(200, { ...pageSecurityHeaders, ...(staffAuthMode === 'clerk' ? { 'content-security-policy': clerkContentSecurityPolicy(preview) } : {}), 'content-type': type, 'cache-control': 'no-store', 'content-length': content.length });
    response.end(request.method === 'HEAD' ? undefined : content);
  }

  const server = createHttpServer(async (request, response) => {
    const requestId = request.requestId ?? randomUUID();
    request.requestId = requestId;
    response.setHeader('x-request-id', requestId);
    try {
      checkRequestOrigin(request, trustedHostnames);
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      if (pathname.startsWith('/api/')) {
        const hostname = normalizeHostHeader(request.headers.host);
        let runtime = hostname ? agencyByHostname.get(hostname) : null;
        if (!runtime) throw new AppError(403, 'agency_scope_required', 'This request has no verified agency scope.');
        // Ordinary users remain exact-host scoped. Only a server-verified Clerk
        // platform owner with a host-bound, expiring audited grant may switch scope.
        request.platformAccess = null;
        const selectedRoute = routes.find((item) => item.method === request.method && item.pattern.test(pathname));
        const scopedStaffRoute = selectedRoute && (selectedRoute.access === 'staff' || selectedRoute.access === 'admin' || selectedRoute.access === 'passwordChange');
        if (platformOwner && staffAuthMode === 'clerk' && (scopedStaffRoute || pathname === '/api/session')) {
          const access = platformOwner.accessFor(request.staffClerkId, readCookie(request, PLATFORM_COOKIE), hostname);
          if (access && agencies.has(access.agencyId)) {
            runtime = agencies.get(access.agencyId);
            request.platformAccess = access;
          }
        }
        await requestScope.run(runtime, async () => {
          for (const candidate of routes) {
            if (candidate.method !== request.method) continue;
            const match = candidate.pattern.exec(pathname);
            if (!match) continue;
            const user = authorize(candidate.access, request, match);
            const elevated = request.platformAccess && candidate.access !== 'public';
            const auditDetails = { requestId, method: request.method, route: candidate.pattern.source };
            // Keep record reads traceable without storing raw paths, queries,
            // filenames, household names, or submitted payloads.
            const caseTarget = /^\/api\/cases\/([0-9]+)(?:\/|$)/.exec(pathname);
            const documentTarget = /^\/api\/documents\/([0-9]+)(?:\/|$)/.exec(pathname);
            if (caseTarget && Number.isSafeInteger(Number(caseTarget[1]))) auditDetails.caseId = Number(caseTarget[1]);
            if (documentTarget && Number.isSafeInteger(Number(documentTarget[1]))) auditDetails.documentId = Number(documentTarget[1]);
            if (elevated) platformOwner.recordRequest(request.platformAccess, runtime.db, { ...auditDetails, status: 'started' });
            let result;
            try {
              result = await candidate.handler(match, request, user);
            } catch (error) {
              if (elevated) platformOwner.recordRequest(request.platformAccess, runtime.db, { ...auditDetails, status: error.status ?? 500 });
              throw error;
            }
            if (elevated) platformOwner.recordRequest(request.platformAccess, runtime.db, { ...auditDetails, status: result.status });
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
  return server;
}
