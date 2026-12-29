import { createApplicationService } from '../applications/applicationService.js';
import { createIncomeSourceAdapterRegistry } from '../income/incomeEvidence.js';
import { createSyntheticPayrollAdapter } from '../income/employerRecordSource.js';
import { createCaseService } from '../cases/caseService.js';
import { createPartnerService } from '../partners/partnerService.js';
import { createAgencyReportSigner } from '../partners/partnerAgencyReport.js';
import { createPartnerMembershipService } from '../partners/partnerMembershipService.js';
import { createPartnerEvaluationService } from '../rules/partnerEvaluationService.js';
import { createProgramCaseService } from '../programs/programCaseService.js';
import { includesCode, sameCode } from '../identifiers/codeIdentity.js';
import { createProgramReferenceReleaseJournal, withProgramReferenceReleases } from '../rules/programReferenceReleaseJournal.js';
import { createProgramReferencePublisherGrants } from '../rules/programReferencePublisherGrants.js';
import { createQcCorrectionService } from '../eligibility/qcCorrectionService.js';
import { createQcReleaseWorkflow } from '../eligibility/qcReleaseWorkflow.js';
import { createResidentVitaScreening } from '../referrals/residentVitaScreening.js';
import { createVitaPracticeService } from '../referrals/vitaPracticeService.js';
import { createVitaScreeningPolicy } from '../referrals/vitaScreeningPolicy.js';
import { createFederalSnapScreeningReferenceStore, createJurisdictionSnapScreeningReferenceReader } from '../rules/snapScreeningReferenceStore.js';
import { createSnapInterviewPolicy } from '../programs/snapInterviewPolicy.js';
import { createStaffAuth } from '../auth/staffAuth.js';
import { createStaffProgramAccess } from '../auth/staffProgramAccess.js';
import { createPersonAuth } from '../auth/personAuth.js';
import { createApplicantAuth } from '../auth/applicantAuth.js';
import { createResidentAccounts } from '../resident/residentAccounts.js';
import { createBenefitInterviewService } from '../resident/benefitInterviewService.js';
import { checkAbawdRulePeriods } from '../partners/abawdRules.js';
import { createAgencyProfile } from '../eligibility/agencyProfile.js';
import { createAgencyBranding } from '../branding/agencyBranding.js';
import { isLoopbackHostname } from './agencyRouter.js';
import { createCodeDelivery } from '../messaging/codeDelivery.js';
import { createSupportWorkspace } from '../support/supportWorkspace.js';
import { createAiProviderSettings } from '../ai/providerSettings.js';
import { createIncomeExtractionService } from '../ai/incomeExtraction.js';
import { createRulesEngine, RULES_COMPILER_VERSION } from '../rules/rulesEngine.js';
import { createPolicyControlService } from '../rules/policyControlService.js';
import { createIncomePolicyControlService } from '../rules/incomePolicyControlService.js';
import { createDocumentRetentionPolicyService } from '../rules/documentRetentionPolicyService.js';
import { createAiCallScope } from '../ai/callScope.js';
import { createAgencyInvitationSender } from '../messaging/agencyInvitationSender.js';
import { createJurisdictionIncomeRules } from '../rules/jurisdictionIncomeRules.js';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createLogger } from '../observability/logger.js';

export function runRetentionSweep(
  agencies,
  logger = createLogger({ format: process.env.K_SERVICE ? 'json' : 'text' }),
) {
  const operationId = randomUUID();
  const startedAt = performance.now();
  let attemptedJobs = 0;
  let completedJobs = 0;
  let failedJobs = 0;
  let partialFailures = 0;

  for (const runtime of agencies.values()) {
    const jobs = [
      ['documents', (onOutcome) => runtime.applications.expireDocuments({ onOutcome })],
      ['lifecycle_evidence', (onOutcome) => runtime.programCases.expireLifecycleEvidence({ onOutcome })],
      ['support', (onOutcome) => runtime.support.expire({ onOutcome })],
    ];
    for (const [job, run] of jobs) {
      attemptedJobs += 1;
      const jobStartedAt = performance.now();
      try {
        let result = null;
        const operationResult = run((outcome) => { result = outcome; });
        if (!result && operationResult && typeof operationResult === 'object') result = operationResult;
        result ??= {};
        completedJobs += 1;
        const failedCount = Number.isSafeInteger(result.failed) && result.failed > 0 ? result.failed : 0;
        partialFailures += failedCount;
        if (failedCount > 0) {
          logger.error('retention.cleanup_partial_failure', {
            operationId,
            agencyId: runtime.agencyId,
            job,
            failedCount,
            examinedCount: Number.isSafeInteger(result.examined) ? result.examined : undefined,
            durationMs: Math.max(0, Math.round(performance.now() - jobStartedAt)),
          });
        }
      } catch (error) {
        failedJobs += 1;
        logger.error('retention.cleanup_failed', {
          operationId,
          agencyId: runtime.agencyId,
          job,
          durationMs: Math.max(0, Math.round(performance.now() - jobStartedAt)),
          error,
        });
      }
    }
  }

  const summary = {
    operationId,
    agencyCount: agencies.size,
    attemptedJobs,
    completedJobs,
    failedJobs,
    partialFailures,
    durationMs: Math.max(0, Math.round(performance.now() - startedAt)),
  };
  if (attemptedJobs > 0) logger.info('retention.sweep_completed', summary);
  return summary;
}

export function buildAgencyRuntimes({
  tenantInputs,
  options,
  ruleSets,
  snapJurisdictionDeductions,
  abawdRules,
  abawdEarlierRules,
  employerRecords,
  clock,
  rateLimits,
  defaultRateLimits,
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
}) {
  const agencies = new Map();
  const agencyByHostname = new Map();
  const inboundNumberOwners = new Map();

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
    const partnerService = partnerRules ? createPartnerService({
      db: input.db, rules: partnerRules, rulePeriods: partnerRulePeriods, clock, limits: partnerLimits, agencyId: profile.agencyId,
      isProgramCasePerson: programAccess.isProgramCasePerson, medicaidRules: medicaidPartnerRules,
    }) : null;
    const partnerMemberships = createPartnerMembershipService({ db: input.db, clock });
    const partnerEvaluations = partnerService ? createPartnerEvaluationService({
      db: input.db, agencyId: profile.agencyId, partners: partnerService, rules: partnerRules,
      providerRegistry: aiProviderRegistry, providerSettings: aiProviderSettings, environment: profile.environment, clock,
    }) : null;
    const partnerReportSigner = partnerService
      ? createAgencyReportSigner({ privateKeyPem: input.reportSigningPrivateKeyPem ?? process.env.AGENCY_REPORT_SIGNING_PRIVATE_KEY_PEM })
      : null;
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
    const referenceStore = withProgramReferenceReleases(sharedReferences, referenceJournal, { clock });
    programCases = createProgramCaseService({
      db: input.db, agencyId: profile.agencyId, environment: profile.environment,
      agencyStateCode: profile.stateCode, referenceStore,
      providerRegistry: aiProviderRegistry, providerSettings: aiProviderSettings, personAuth: agencyPersonAuth,
      documentStore: input.documentStore, clock, snapInterviewPolicy, partnerRules, access: programAccess,
      medicaidRenewalRuleStore: sharedMedicaidRenewalRuleStore,
      sharedRuleRelease: platformOwner?.sharedRuleRelease,
    });
    const qcCorrections = createQcCorrectionService({
      db: input.db, agencyId: profile.agencyId,
      stateCode: profile.stateCode, enabled: profile.programs.SNAP.enabled, clock, programAccess, readRelease: readQcRelease,
    });
    const qcReleases = createQcReleaseWorkflow({
      db: input.db, agencyId: profile.agencyId,
      stateCode: profile.stateCode, enabled: profile.programs.SNAP.enabled, clock, programAccess,
      corrections: qcCorrections, readRelease: readQcRelease,
    });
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
      rulesContext: {
        clock, snapRuleSets: selectedRuleSets, snapJurisdictionDeductions, abawdRules: partnerRules,
        abawdRulePeriods: partnerRulePeriods,
      },
      jurisdictionIncomeRules,
      cases: createCaseService({ db: input.db, ruleSets: selectedRuleSets, rulesEngine, jurisdictionIncomeRules, jurisdictionCode: profile.stateCode, clock }),
      partners: partnerService,
      partnerReportSigner,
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
        publicPosts: createLimiter(`agency:${profile.agencyId}:public_posts`, rateLimits.publicPostsPerMinute ?? defaultRateLimits.publicPostsPerMinute, 60 * 1000),
        signIns: createLimiter(`agency:${profile.agencyId}:sign_ins`, rateLimits.signInsPerMinute ?? defaultRateLimits.signInsPerMinute, 60 * 1000),
        staffInvitations: createLimiter(`agency:${profile.agencyId}:staff_invitations`, rateLimits.staffInvitationsPerHour ?? 5, 60 * 60 * 1000),
        staffInvitationRecipients: createLimiter(`agency:${profile.agencyId}:staff_invitation_recipients`, rateLimits.staffInvitationPerRecipientPerHour ?? 3, 60 * 60 * 1000),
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

  return { agencies, agencyByHostname };
}
