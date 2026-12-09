import { AppError } from '../errors.js';
import { evaluateSharedRules, installedSharedRules } from '../rules/shared/index.js';
import { runZ3 } from '../rules/z3Engine.js';

export const MEDICAID_EX_PARTE_RULE_ID = 'medicaid.renewal.ex-parte-sufficiency';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PATHWAYS = new Set(['magi', 'non_magi']);
const SOURCE_SCOPES = new Set(['case_record', 'agency_authorized_source']);
const VERIFICATION_STATUSES = new Set(['verified', 'unverified', 'conflicting', 'stale', 'missing']);
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function fail(status, code, message) {
  throw new AppError(status, code, message);
}

function validDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

function validText(value, min, max) {
  return typeof value === 'string' && value.trim().length >= min && value.length <= max && !CONTROL_CHARS.test(value);
}

export function isMedicaidProgramCode(programCode) {
  return typeof programCode === 'string' && /^([a-z0-9]+_)?medicaid$/i.test(programCode.trim());
}

export function assertMedicaidExParteCase(caseRow, pkg) {
  if (pkg?.caseWorkflow === 'snap-benefit' || !isMedicaidProgramCode(caseRow.program_code)) {
    fail(409, 'program_medicaid_ex_parte_only',
      'Medicaid ex parte renewal review is available only for Medicaid program cases and cannot reuse SNAP or other program records.');
  }
}

function normalizeProvenanceEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    fail(400, 'invalid_ex_parte_provenance', 'Each fact provenance record must be a structured object.');
  }
  const allowed = new Set(['factName', 'value', 'sourceName', 'sourceScope', 'observedOn', 'verificationStatus', 'reliable', 'note']);
  if (Object.keys(entry).some((key) => !allowed.has(key))) {
    fail(400, 'invalid_ex_parte_provenance', 'Use only the documented fact provenance fields.');
  }
  if (!validText(entry.factName, 1, 120) || !/^[A-Za-z][A-Za-z0-9_.-]{0,119}$/.test(entry.factName.trim())) {
    fail(400, 'invalid_ex_parte_provenance', 'Provide a valid fact name for each provenance record.');
  }
  if (!SOURCE_SCOPES.has(entry.sourceScope)) {
    fail(400, 'invalid_ex_parte_source_scope',
      'Fact provenance must come from this case record or an explicitly agency-authorized source, never another program or unauthorized feed.');
  }
  if (!validText(entry.sourceName, 2, 200)) {
    fail(400, 'invalid_ex_parte_provenance', 'Provide the source name for each fact provenance record.');
  }
  if (entry.observedOn !== null && entry.observedOn !== undefined && !validDate(entry.observedOn)) {
    fail(400, 'invalid_ex_parte_provenance', 'Provide a valid observation date (YYYY-MM-DD) or null when a fact is missing.');
  }
  if (!VERIFICATION_STATUSES.has(entry.verificationStatus)) {
    fail(400, 'invalid_ex_parte_provenance', 'Choose a supported verification status for each fact.');
  }
  if (typeof entry.reliable !== 'boolean') {
    fail(400, 'invalid_ex_parte_provenance', 'Specify whether each fact source is reliable.');
  }
  if (entry.note !== undefined && entry.note !== null && !validText(entry.note, 1, 500)) {
    fail(400, 'invalid_ex_parte_provenance', 'Optional provenance notes must be 1–500 characters.');
  }
  const value = entry.value ?? null;
  if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
    fail(400, 'invalid_ex_parte_provenance', 'Fact provenance values must be scalar values or null.');
  }
  return {
    factName: entry.factName.trim(),
    value,
    sourceName: entry.sourceName.trim(),
    sourceScope: entry.sourceScope,
    observedOn: entry.observedOn ?? null,
    verificationStatus: entry.verificationStatus,
    reliable: entry.reliable,
    ...(entry.note ? { note: entry.note.trim() } : {}),
  };
}

export function validateExParteReviewInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    fail(400, 'invalid_ex_parte_review', 'Provide structured Medicaid ex parte review details.');
  }
  if (!validDate(body.effectiveOn)) {
    fail(400, 'invalid_ex_parte_review', 'Provide a valid renewal effective date (YYYY-MM-DD).');
  }
  if (!PATHWAYS.has(body.pathway)) {
    fail(400, 'invalid_ex_parte_review', 'Choose the Medicaid eligibility pathway: magi or non_magi.');
  }
  if (!Array.isArray(body.factProvenance) || body.factProvenance.length > 50) {
    fail(400, 'invalid_ex_parte_provenance', 'Provide a bounded list of case-scoped fact provenance entries.');
  }
  const provenance = body.factProvenance.map(normalizeProvenanceEntry);
  const seen = new Set();
  for (const item of provenance) {
    if (seen.has(item.factName)) {
      fail(400, 'invalid_ex_parte_provenance', `Duplicate fact provenance entry for ${item.factName}.`);
    }
    seen.add(item.factName);
  }
  const unsupportedCriteria = body.unsupportedCriteria ?? [];
  if (!Array.isArray(unsupportedCriteria) || unsupportedCriteria.length > 20
    || unsupportedCriteria.some((item) => !validText(item, 3, 250))) {
    fail(400, 'invalid_ex_parte_review', 'Unsupported criteria must be up to 20 short descriptions (3–250 characters).');
  }
  const otherBasesConsidered = body.otherBasesConsidered ?? false;
  if (typeof otherBasesConsidered !== 'boolean') {
    fail(400, 'invalid_ex_parte_review', 'Specify whether other eligibility bases were considered as a boolean.');
  }
  const summary = body.summary ?? '';
  if (typeof summary !== 'string' || summary.length > 2000 || CONTROL_CHARS.test(summary)) {
    fail(400, 'invalid_ex_parte_review', 'Summary must be plain text of up to 2,000 characters.');
  }
  return {
    effectiveOn: body.effectiveOn,
    pathway: body.pathway,
    factProvenance: provenance,
    unsupportedCriteria: unsupportedCriteria.map((item) => item.trim()),
    otherBasesConsidered,
    summary: summary.trim(),
  };
}

export async function evaluateMedicaidExParteRenewal({
  caseRow,
  pkg,
  reviewInput,
  actor,
  reviewedAt,
  solver = runZ3,
  release = installedSharedRules(),
}) {
  assertMedicaidExParteCase(caseRow, pkg);
  const requiredNames = (pkg?.requiredFacts ?? [])
    .filter((field) => field.role !== 'policy_parameter')
    .map((field) => field.name);

  const byFact = new Map(reviewInput.factProvenance.map((item) => [item.factName, item]));
  const missingInformation = [];
  let hasConflicting = false;
  let hasStale = false;
  let hasMissingOrUnverified = false;
  let reliableVerifiedCount = 0;

  for (const name of requiredNames) {
    if (!byFact.has(name)) {
      hasMissingOrUnverified = true;
      missingInformation.push({
        item: name,
        reason: 'missing',
        detail: `No case-scoped source or verification record is on file for ${name}.`,
      });
    }
  }

  for (const item of reviewInput.factProvenance) {
    const datedInFuture = item.observedOn !== null && item.observedOn > reviewInput.effectiveOn;
    if (item.verificationStatus === 'conflicting') {
      hasConflicting = true;
      missingInformation.push({
        item: item.factName,
        reason: 'conflicting',
        detail: `${item.factName} (${item.sourceName}) has conflicting information that staff must resolve before any adverse action.`,
      });
    } else if (item.verificationStatus === 'stale' || datedInFuture) {
      hasStale = true;
      missingInformation.push({
        item: item.factName,
        reason: 'stale',
        detail: `${item.factName} (${item.sourceName}) is stale or not current for ${reviewInput.effectiveOn}.`,
      });
    } else if (item.verificationStatus === 'missing' || item.verificationStatus === 'unverified' || !item.reliable || item.value === null || !item.observedOn) {
      hasMissingOrUnverified = true;
      missingInformation.push({
        item: item.factName,
        reason: item.verificationStatus === 'missing' ? 'missing' : 'unverified',
        detail: `${item.factName} (${item.sourceName}) is not yet reliably verified from available agency information.`,
      });
    } else {
      reliableVerifiedCount += 1;
    }
  }

  const unsupportedPresent = reviewInput.unsupportedCriteria.length > 0;
  for (const criterion of reviewInput.unsupportedCriteria) {
    missingInformation.push({
      item: criterion,
      reason: 'unsupported_pathway_criteria',
      detail: `Staff must review pathway criterion not encoded in automated rules: ${criterion}.`,
    });
  }

  const ruleFacts = {
    reliable_agency_information_available: {
      value: reliableVerifiedCount > 0,
      unit: 'bool',
      period: 'none',
    },
    required_factors_verified_sufficient: {
      value: reliableVerifiedCount > 0 && !hasMissingOrUnverified,
      unit: 'bool',
      period: 'none',
    },
    conflicting_or_stale_facts_present: {
      value: hasConflicting || hasStale,
      unit: 'bool',
      period: 'none',
    },
    unsupported_pathway_criteria_present: {
      value: unsupportedPresent,
      unit: 'bool',
      period: 'none',
    },
  };

  const sharedEvaluation = await evaluateSharedRules({
    scope: { program: 'medicaid', jurisdiction: 'US', on: reviewInput.effectiveOn },
    targets: [MEDICAID_EX_PARTE_RULE_ID],
    facts: ruleFacts,
  }, { release, solver });

  const sufficient = sharedEvaluation.status === 'completed'
    && sharedEvaluation.values?.[MEDICAID_EX_PARTE_RULE_ID] === true;

  let routingReason = 'sufficient_reliable_information';
  if (!sufficient) {
    if (sharedEvaluation.status !== 'completed') routingReason = 'rule_check_inconclusive';
    else if (hasConflicting) routingReason = 'conflicting_facts';
    else if (hasStale) routingReason = 'stale_facts';
    else if (unsupportedPresent) routingReason = 'unsupported_pathway_criteria';
    else if (hasMissingOrUnverified || reliableVerifiedCount === 0) routingReason = 'missing_facts';
    else routingReason = 'insufficient_verification';
  }

  const reviewOutcome = sufficient ? 'review_ready' : 'staff_review_required';
  const nextResponsibleRole = sufficient ? 'authorized_caseworker' : 'caseworker';
  const focusedRequestSuggestion = sufficient
    ? null
    : `Please provide only the following information needed to complete your Medicaid renewal: ${missingInformation.map((entry) => entry.item).join(', ')}.`;

  const resolvedRule = sharedEvaluation.evidence?.rules?.find(({ record }) => record.id === MEDICAID_EX_PARTE_RULE_ID);
  const legalBasis = resolvedRule?.record?.versions?.[resolvedRule.versionIndex]?.legal_basis ?? [];

  const noticeBasis = {
    pathway: reviewInput.pathway,
    effectiveOn: reviewInput.effectiveOn,
    reviewOutcome,
    otherBasesConsidered: reviewInput.otherBasesConsidered,
    verifiedFactsSummary: reviewInput.factProvenance
      .filter((item) => item.verificationStatus === 'verified' && item.reliable)
      .map((item) => `${item.factName}: ${String(item.value)} (source: ${item.sourceName}, observed ${item.observedOn})`),
    ruleCitation: legalBasis.map((entry) => entry.citation).join('; ') || '42 CFR § 435.916',
    ruleReleaseRevision: release.identity.revision,
    correctionInstructions: 'If any information listed in this renewal basis is inaccurate or has changed, contact your agency or submit an update in your account so staff can review and correct your record.',
    deliveryBoundary: 'Publishing a notice to your resident account provides in-app access only and is not postal mail or external legal service.',
  };

  return {
    schemaVersion: 'medicaid-ex-parte-review-v1',
    pathway: reviewInput.pathway,
    effectiveOn: reviewInput.effectiveOn,
    reviewOutcome,
    routingReason,
    nextResponsibleRole,
    adverseActionBlocked: true,
    automaticEligibilityDecision: false,
    otherBasesConsidered: reviewInput.otherBasesConsidered,
    unsupportedCriteria: reviewInput.unsupportedCriteria,
    missingInformation,
    focusedRequestSuggestion,
    factProvenance: reviewInput.factProvenance,
    ruleCheck: {
      ruleId: MEDICAID_EX_PARTE_RULE_ID,
      effectiveOn: reviewInput.effectiveOn,
      status: sharedEvaluation.status,
      sufficient,
      errorCode: sharedEvaluation.code ?? null,
      facts: ruleFacts,
      release: {
        repository: release.identity.repository,
        revision: release.identity.revision,
        manifestSha256: release.identity.manifestSha256,
      },
      legalBasis,
      humanDecision: null,
    },
    noticeBasis,
    reviewedBy: actor,
    reviewedAt,
  };
}

export function buildMedicaidRenewalNoticeDraft(caseRow, exParte, decision) {
  if (!exParte || !decision || decision.decision !== 'approve') return null;
  const pathwayLabel = exParte.pathway === 'non_magi' ? 'Non-MAGI Medicaid' : 'MAGI Medicaid';
  const basisLines = exParte.noticeBasis.verifiedFactsSummary.length
    ? exParte.noticeBasis.verifiedFactsSummary.map((line) => `- ${line}`).join('\n')
    : '- Verified case-scoped information reviewed by authorized agency staff.';
  return {
    kind: 'approval',
    title: `${pathwayLabel} renewal approved (effective ${exParte.effectiveOn})`,
    body: [
      `Authorized agency staff reviewed your ${pathwayLabel} renewal for ${caseRow.program_code} (${caseRow.jurisdiction_code}) effective ${exParte.effectiveOn} and approved continued coverage.`,
      '',
      'Basis for this renewal decision:',
      basisLines,
      `Applicable federal renewal standard: ${exParte.noticeBasis.ruleCitation} (rule release ${exParte.noticeBasis.ruleReleaseRevision.slice(0, 12)}).`,
      '',
      'How to correct inaccurate information:',
      exParte.noticeBasis.correctionInstructions,
      '',
      'Account notice availability:',
      exParte.noticeBasis.deliveryBoundary,
    ].join('\n'),
  };
}

