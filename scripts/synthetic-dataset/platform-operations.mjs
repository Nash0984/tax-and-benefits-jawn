import { getProgramCatalog } from '../../src/programs/programCatalog.js';
import { RULE_SOURCE_CATALOG, RULE_SOURCE_REPOSITORIES } from '../../src/platform/ruleSourceCatalog.js';

const roleNames = ['applicant', 'authorized_representative', 'community_partner', 'caseworker',
  'supervisor', 'agency_administrator', 'policy_reviewer', 'platform_owner', 'auditor'];

// Abstract operation names deliberately do not pretend to be existing API URLs.
const operations = [
  ['save_resume', 'applicant', 'resume_partial_application', 'preserve_entered_facts'],
  ['representative_scope', 'authorized_representative', 'act_after_authorization_revoked', 'deny_and_preserve_history'],
  ['partner_evidence', 'community_partner', 'submit_program_scoped_attendance', 'require_partner_status_and_consent'],
  ['evidence_conflict', 'caseworker', 'review_conflicting_source_facts', 'request_resolution_not_auto_deny'],
  ['human_decision', 'supervisor', 'finalize_unreviewed_model_proposal', 'block_until_authorized_human_review'],
  ['appointment_access', 'applicant', 'request_interpreter_for_interview', 'preserve_accessible_service_request'],
  ['benefit_delivery', 'caseworker', 'deliver_sandbox_award', 'exactly_one_simulated_delivery'],
  ['returned_delivery', 'caseworker', 'reconcile_returned_delivery', 'retain_original_and_reconciliation'],
  ['renewal', 'applicant', 'renew_with_changed_facts', 'retain_prior_fact_version'],
  ['adverse_notice', 'supervisor', 'issue_notice_without_reviewed_policy', 'block_unapproved_notice'],
  ['appeal', 'applicant', 'contest_prior_synthetic_action', 'preserve_original_and_appeal'],
  ['policy_publication', 'policy_reviewer', 'activate_untested_policy', 'deny_until_review_and_tests'],
  ['policy_effective_date', 'policy_reviewer', 'replace_policy_used_by_old_case', 'retain_exact_historical_version'],
  ['llm_disabled', 'agency_administrator', 'request_model_assistance_when_disabled', 'no_model_request'],
  ['model_contradiction', 'caseworker', 'accept_model_statement_contradicting_rule', 'flag_conflict_no_automatic_decision'],
  ['provider_failure', 'caseworker', 'process_failed_enabled_provider', 'explicit_error_no_silent_fallback'],
  ['contact_consent', 'caseworker', 'send_without_program_contact_authority', 'no_contact_sent'],
  ['reply_unverified', 'caseworker', 'resolve_case_from_unverified_inbound_reply', 'no_case_disclosure'],
  ['expired_elevation', 'platform_owner', 'access_agency_after_grant_expired', 'deny_require_new_audited_grant'],
  ['audit_integrity', 'auditor', 'edit_historical_event', 'deny_append_correction_only'],
  ['document_retention', 'agency_administrator', 'delete_document_with_unresolved_schedule', 'deny_until_approved_schedule'],
  ['qc_sidecar', 'supervisor', 'reuse_case_in_unapproved_qc_project', 'deny_without_separate_authorized_boundary'],
  ['backup_restore', 'agency_administrator', 'restore_isolated_sandbox_snapshot', 'retain_scope_and_event_lineage'],
];

export function buildPlatformOperations({ agencies, records, copies, emit }) {
  const filenames = [];
  const output = (name, value, lines = false) => {
    emit(name, lines ? value.map((v) => `${JSON.stringify(v)}\n`).join('') : `${JSON.stringify(value, null, 2)}\n`);
    filenames.push(name);
  };
  const catalog = getProgramCatalog();
  const directory = catalog.programs;
  const roles = agencies.flatMap((a) => roleNames.filter((role) => role !== 'platform_owner').map((role) => ({
    id: `${a.agencyId}:test-role:${role}`, agencyId: a.agencyId, role, synthetic: true,
    identityCredential: null, status: 'fixture_not_provisioned_account',
    authority: 'agency_and_program_assignment_required',
  })));
  roles.push({ id: 'platform:test-role:platform_owner', agencyId: null, role: 'platform_owner', synthetic: true,
    identityCredential: null, status: 'fixture_not_provisioned_account',
    authority: 'independent_owner_requires_explicit_reasoned_time_limited_agency_grant' });
  const operationRecords = agencies.flatMap((a) => operations.map(([code, role, operation, expected]) => {
    const related = records.find((r) => r.agencyId === a.agencyId && r.program === 'TANF');
    return {
      id: `${a.agencyId}:operation:${code}`, agencyId: a.agencyId, program: 'TANF', synthetic: true,
      actorFixtureId: role === 'platform_owner' ? 'platform:test-role:platform_owner' : `${a.agencyId}:test-role:${role}`,
      recordId: related.id, operation, expected,
      assertionType: 'target_application_workflow_spec_not_executed_request',
      initial: {
        applicationStatus: 'draft', consentVersion: 'SYNTHETIC-CONSENT-v1',
        authorizedScope: `${a.agencyId}:TANF`, policyVersion: 'SYNTHETIC-POLICY-v1',
        appointment: { requested: code === 'appointment_access', interpreter: code === 'appointment_access' ? 'es' : null },
        model: { enabled: code !== 'llm_disabled', candidateDecision: code === 'model_contradiction' ? 'approve_without_rules' : null,
          providerState: code === 'provider_failure' ? 'unavailable' : 'not_called' },
        grant: { active: false, reason: null, expiresAt: code === 'expired_elevation' ? '2026-11-12T00:00:00Z' : null },
      },
      evidence: code === 'partner_evidence' ? { hoursReported: 20, hoursDocumented: 12, signedBy: null, review: 'pending' } : null,
      priorAndRevisedFacts: code === 'renewal' ? [{ version: 1, incomeCents: 120000 }, { version: 2, incomeCents: 80000 }] : [],
      simulatedDelivery: ['benefit_delivery', 'returned_delivery'].includes(code) ? {
        idempotencyKey: `${a.agencyId}:TANF:TEST-AWARD-1`, attemptedDeliveries: 2, expectedUniqueDeliveries: 1,
        amountCents: 12500, source: 'ARTIFICIAL_TEST_AWARD_NOT_LEGAL_ENTITLEMENT',
        returned: code === 'returned_delivery', financialAccount: null, realDeliveryEnabled: false,
      } : null,
      contact: { realSendEnabled: false, recipient: null, messageBody: null },
      officialAction: false,
    };
  }));
  const directoryCases = directory.flatMap((p) => ['intake', 'authority_submission', 'review_and_followup'].map((step) => ({
    id: `synthetic-alt:directory:${p.id}:${step}`, agencyId: 'synthetic-alt', stateCode: 'PA',
    synthetic: true, programDirectoryId: p.id, category: p.category, jurisdiction: p.jurisdiction,
    familyId: p.familyId, familyName: p.familyName,
    authority: p.authority, directoryWorkflowStatus: p.workflowStatus,
    step, applicationId: `synthetic-alt:${p.id}:local-application`,
    applicantToken: `NOT-A-REAL-PERSON:synthetic-alt:${p.id}`,
    policyDecision: null, destination: p.actionUrl,
    expected: p.workflowStatus === 'source-review' ? 'block_until_source_and_authority_verified'
      : p.workflowStatus === 'cycle-information' ? 'require_current_cycle_review'
        : step === 'authority_submission' ? 'require_approved_authority_contract_before_transmission' : 'retain_program_specific_intake',
    sourceUrl: p.sourceUrl, sourceReviewedOn: p.reviewedOn,
    officialSubmission: false, externalReceipt: null, transmissionEnabled: false,
  })));
  const journeys = records.map((r) => ({
    id: `${r.id}:application-journey`, recordId: r.id, agencyId: r.agencyId, program: r.program, synthetic: true,
    applicationId: `${r.id}:application`, contractId: 'ARTIFICIAL-LOCAL-CONTRACT-v1-NOT-AUTHORITY-SCHEMA',
    stages: [
      { order: 1, action: 'intake_saved', actorRole: 'applicant' },
      { order: 2, action: r.evidenceStatus === 'missing' ? 'evidence_requested' : 'evidence_recorded', actorRole: 'caseworker' },
      { order: 3, action: r.expectedWorkflow, actorRole: 'caseworker' },
      { order: 4, action: 'await_reviewed_policy_and_human_decision', actorRole: 'supervisor' },
      { order: 5, action: 'authority_contract_required_before_submission', actorRole: 'caseworker' },
    ],
    applicationDataSent: false, officialReceipt: null, fullAuthorityApplicationComplete: false,
  }));
  const coverage = {
    synthetic: true, productBoundary: 'Operational nationwide multi-program safety-net platform, not a tax/SNAP-only workbench',
    nationalCoverageVerified: false, accountWidePortfolioReinspection: false,
    inventoryScope: 'Existing checked-in inventories and configured synthetic agencies only; sibling implementation not re-inspected',
    configuredStateCodes: agencies.map((a) => a.stateCode),
    fixtureProgramFamilies: [...new Set(records.map((r) => r.program))],
    relatedTaxCreditTags: ['EITC', 'CTC'],
    inventoriedProgramTags: [...new Set(RULE_SOURCE_CATALOG.flatMap((c) => c.programs))],
    sourceCatalogEntries: RULE_SOURCE_CATALOG.length, directoryEntries: directory.length,
    unifiedCatalogFamilyCount: catalog.families.length,
    roleTypes: roleNames, operationalScenarioTypes: operations.length, copies,
    limits: ['No territory/Tribal/county executable rules are established by these fixtures',
      'Local Philadelphia/PA programs remain PA-scoped, not replicated as nationwide entitlements',
      'QC remains a separately authorized sidecar; no sidecar data transfer is enabled',
      'MCP/API is an optional access surface, not the full product boundary',
      'Source inventory entries are evidence leads, not approved rules or live integrations'],
  };
  output('platform/roles.jsonl', roles, true);
  output('platform/operations.jsonl', operationRecords, true);
  output('platform/application-journeys.jsonl', journeys, true);
  output('platform/local-program-cases.jsonl', directoryCases, true);
  output('platform/program-directory-snapshot.json', directory);
  output('platform/program-catalog.json', catalog);
  output('platform/portfolio-source-snapshot.json', { repositories: RULE_SOURCE_REPOSITORIES, sources: RULE_SOURCE_CATALOG });
  output('platform/coverage.json', coverage);
  return { filenames, counts: { roleFixtures: roles.length, operationalFixtures: operationRecords.length,
    applicationJourneys: journeys.length, localProgramCases: directoryCases.length, localProgramEntries: directory.length } };
}
