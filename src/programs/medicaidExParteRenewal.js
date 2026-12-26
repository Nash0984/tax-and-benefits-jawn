import { AppError } from '../errors.js';
import { sameCode } from '../identifiers/codeIdentity.js';
import { evaluateSharedRules } from '../rules/shared/index.js';
import { reviewMark } from '../rules/shared/currentness.js';
import { runZ3 } from '../rules/z3Engine.js';
import { periods, units } from '../rules/shared/types.js';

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

export function listMedicaidNonMagiRenewalGroups({
  jurisdiction,
  on,
  release,
}) {
  if (!validDate(on) || typeof jurisdiction !== 'string' || !jurisdiction.trim()) {
    fail(400, 'invalid_ex_parte_scope', 'Provide a case jurisdiction and valid renewal effective date.');
  }
  if (!release || typeof release.list !== 'function' || typeof release.inspect !== 'function') {
    fail(503, 'medicaid_renewal_rule_source_unavailable', 'The current Medicaid renewal rules are unavailable from the platform database.');
  }
  const scope = { program: 'medicaid', jurisdiction, on };
  const groups = new Map();
  const layers = release.jurisdictionChain(jurisdiction);
  for (const layer of layers) {
    const listed = release.list({
      program: 'medicaid',
      jurisdiction: layer.id,
      renewalPathway: 'non_magi',
      limit: 1000,
    });
    for (const entry of listed.records) {
      // The nearest rule that has not expired. An expired one nearby does not hide a current one.
      const selected = release.inspect(entry.id, scope).candidates
        .filter((candidate) => candidate.currentness?.effectiveStatus !== 'expired')
        .sort((a, b) => a.distance - b.distance)[0];
      if (!selected || selected.sourceEvidence.status !== 'valid'
        || !['reviewed', 'not_reviewed'].includes(selected.currentness?.reviewStatus)
        || !['effective', 'retired'].includes(selected.currentness?.effectiveStatus)
        || selected.currentness?.conflicting
        || ![0, undefined].includes(selected.version.evidence?.tier) || selected.sourceEvidence.hasPrimaryQuote !== true) continue;
      const applicability = selected.record.renewalApplicability ?? entry.renewalApplicability;
      const group = applicability?.coverageGroup;
      const label = applicability?.coverageGroupLabel;
      if (applicability?.pathway !== 'non_magi' || typeof group !== 'string'
        || !/^[a-z][a-z0-9_-]{0,79}$/.test(group) || !validText(label, 1, 120)) continue;
      const inputs = (selected.record.inputs ?? []).map((input) => ({
        name: input.fact,
        label: applicability.factLabels?.[input.fact] ?? input.fact,
        unit: input.unit,
        period: input.period ?? 'none',
      }));
      if (!inputs.length || inputs.length > 50 || inputs.some((input) =>
        typeof input.name !== 'string' || !validText(input.label, 1, 160)
          || !units.has(input.unit) || input.unit === 'json' || !periods.has(input.period))
        || new Set(inputs.map((input) => input.name)).size !== inputs.length) continue;
      const current = groups.get(group);
      if (!current || selected.distance < current.distance) {
        groups.set(group, {
          id: group,
          label,
          ruleId: selected.record.id,
          jurisdiction: selected.record.jurisdiction,
          scopeCoverage: selected.distance === 0 ? 'exact_jurisdiction' : 'inherited',
          facts: inputs,
          ...reviewMark(selected.currentness.reviewStatus === 'not_reviewed'),
          distance: selected.distance,
        });
      }
    }
  }
  return {
    scope,
    groups: [...groups.values()].map(({ distance: _distance, ...group }) => group),
  };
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

function validRuleFactValue(value, unit) {
  if (unit === 'bool') return typeof value === 'boolean';
  if (['cents', 'count', 'days', 'months'].includes(unit)) return Number.isSafeInteger(value);
  if (unit === 'percent') return typeof value === 'number' && Number.isFinite(value);
  if (unit === 'date') return validDate(value);
  if (['code', 'text'].includes(unit)) return validText(value, 0, 4000);
  return false;
}

// 42 CFR § 435.559(a): community engagement is a condition of eligibility for coverage furnished from this date.
const COMMUNITY_ENGAGEMENT_STARTS = '2027-01-01';
// These income checks cover only children under 19 (§ 435.118) or parents and caretaker relatives (§ 435.110), who are
// not "applicable individuals" under § 435.551. Every other Medicaid income check is treated as covering adults, so a
// package added later goes to staff until someone shows that it does not.
const INCOME_CHECKS_WITHOUT_ADULT_COVERAGE = new Set([
  'fr_al_medicaid_children_146fpl', 'fr_sc_medicaid_children_208fpl', 'fr_tn_medicaid_children_250fpl',
  'fr_fl_medicaid_non_expansion_parents_26fpl', 'fr_ks_medicaid_non_expansion_parents_33fpl',
  'fr_ms_medicaid_non_expansion_parents_27fpl', 'fr_tx_medicaid_non_expansion_parents_15fpl',
]);

/**
 * Why staff must look at a renewal that passes on income: the app does not check community engagement.
 * Returns null when the requirement cannot apply. A renewal with no recorded date is treated as one it applies to.
 */
export function communityEngagementGap(pkg, jurisdiction, effectiveOn) {
  if (!pkg || !isMedicaidProgramCode(pkg.programCode) || (effectiveOn && effectiveOn < COMMUNITY_ENGAGEMENT_STARTS)) return null;
  const incomeRules = (pkg.rules ?? []).filter((rule) =>
    rule.eligibilityDomain === 'income' && rule.ruleType === 'eligibility_test');
  if (!incomeRules.length || incomeRules.every((rule) => INCOME_CHECKS_WITHOUT_ADULT_COVERAGE.has(rule.id))) return null;
  return {
    criterion: `The community engagement requirement has not been checked for this ${jurisdiction.toUpperCase()} renewal.`,
    detail: 'This package checks income only. For adult coverage from January 1, 2027, the agency must verify at renewal that an applicable individual “has demonstrated or is deemed to have demonstrated community engagement” (42 CFR § 435.557(c)). Staff must make that check. First see whether the person is a specified excluded individual (§ 435.554) and whether CMS has given the jurisdiction an exemption (§ 435.560).',
  };
}

function medicaidMagiPackageGaps(pkg, jurisdiction, effectiveOn) {
  const gaps = [];
  if (!pkg || !sameCode(pkg.jurisdictionCode, jurisdiction)) {
    return [{
      criterion: `No exact-jurisdiction Medicaid package is available for ${jurisdiction}.`,
      detail: 'Federal renewal rules alone do not establish the local MAGI eligibility criteria. Staff must review the applicable jurisdiction rules.',
    }];
  }
  if (pkg.current !== true) {
    gaps.push({
      criterion: `The Medicaid package for ${jurisdiction} is not current.`,
      detail: 'Staff must review the current jurisdiction rules before relying on this package for renewal.',
    });
  }
  if (pkg.scopeIssue) {
    gaps.push({
      criterion: `The Medicaid package for ${jurisdiction} has unresolved jurisdiction scope.`,
      detail: pkg.scopeIssue,
    });
  }
  if (pkg.executionIssue) {
    gaps.push({
      criterion: `The Medicaid package for ${jurisdiction} is not fully executable.`,
      detail: pkg.executionIssue,
    });
  }
  const engagementGap = communityEngagementGap(pkg, jurisdiction, effectiveOn);
  if (engagementGap) gaps.push(engagementGap);
  if (pkg.manualRules?.length) {
    gaps.push({
      criterion: `The Medicaid package for ${jurisdiction} has criteria that require staff review.`,
      detail: `${pkg.manualRules.length} package rule(s) do not have executable checks.`,
    });
  }
  if (pkg.traceability?.status !== 'traceable') {
    gaps.push({
      criterion: `The Medicaid package for ${jurisdiction} has unresolved source traceability.`,
      detail: pkg.traceability?.issues?.length
        ? pkg.traceability.issues.join(' ')
        : 'The package has not passed its source traceability checks.',
    });
  }

  const incomeRules = (pkg.rules ?? []).filter((rule) =>
    rule.eligibilityDomain === 'income' && rule.ruleType === 'eligibility_test');
  if (!incomeRules.length) {
    gaps.push({
      criterion: `The Medicaid package for ${jurisdiction} has no MAGI income eligibility check.`,
      detail: 'Staff must review the applicable income criteria because this package does not contain an income eligibility test.',
    });
  } else {
    const undatedRules = incomeRules.filter((rule) => !validDate(rule.effectiveDate));
    const invalidPeriods = incomeRules.filter((rule) => rule.effectiveThrough !== undefined
      && (!validDate(rule.effectiveThrough)
        || (validDate(rule.effectiveDate) && rule.effectiveThrough < rule.effectiveDate)));
    const futureRules = incomeRules.filter((rule) => validDate(rule.effectiveDate)
      && rule.effectiveDate > effectiveOn);
    const expiredRules = incomeRules.filter((rule) => validDate(rule.effectiveThrough)
      && rule.effectiveThrough < effectiveOn);
    if (undatedRules.length) {
      gaps.push({
        criterion: `A MAGI income rule for ${jurisdiction} has no effective date.`,
        detail: `Staff must review ${undatedRules.map((rule) => rule.ruleName || rule.id).join(', ')} because its effective period is not established.`,
      });
    }
    if (invalidPeriods.length) {
      gaps.push({
        criterion: `A MAGI income rule for ${jurisdiction} has an invalid effective period.`,
        detail: `Staff must review ${invalidPeriods.map((rule) => rule.ruleName || rule.id).join(', ')} because its source period is malformed.`,
      });
    }
    if (futureRules.length) {
      gaps.push({
        criterion: `A MAGI income rule for ${jurisdiction} is not effective on ${effectiveOn}.`,
        detail: `Staff must review ${futureRules.map((rule) => rule.ruleName || rule.id).join(', ')} because it begins after the renewal date.`,
      });
    }
    if (expiredRules.length) {
      gaps.push({
        criterion: `A MAGI income rule for ${jurisdiction} is no longer within its reviewed source period on ${effectiveOn}.`,
        detail: `Staff must review ${expiredRules.map((rule) => rule.ruleName || rule.id).join(', ')} because its verified source period ended.`,
      });
    }
  }
  return gaps;
}

export function validateExParteReviewInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    fail(400, 'invalid_ex_parte_review', 'Provide structured Medicaid ex parte review details.');
  }
  const allowed = new Set([
    'version', 'effectiveOn', 'pathway', 'coverageGroup', 'factProvenance', 'unsupportedCriteria',
    'otherBasesConsidered', 'summary',
  ]);
  if (Object.keys(body).some((key) => !allowed.has(key))) {
    fail(400, 'invalid_ex_parte_review', 'Use only the documented Medicaid ex parte review fields.');
  }
  if (!validDate(body.effectiveOn)) {
    fail(400, 'invalid_ex_parte_review', 'Provide a valid renewal effective date (YYYY-MM-DD).');
  }
  if (!PATHWAYS.has(body.pathway)) {
    fail(400, 'invalid_ex_parte_review', 'Choose the Medicaid eligibility pathway: magi or non_magi.');
  }
  const coverageGroup = body.pathway === 'non_magi' ? body.coverageGroup : null;
  if (body.pathway === 'non_magi' && (!validText(coverageGroup, 1, 80)
    || !/^[a-z][a-z0-9_-]{0,79}$/.test(coverageGroup))) {
    fail(400, 'invalid_ex_parte_review', 'Choose a valid non-MAGI coverage group.');
  }
  if (body.pathway === 'magi' && body.coverageGroup !== undefined && body.coverageGroup !== null) {
    fail(400, 'invalid_ex_parte_review', 'A non-MAGI coverage group cannot be selected for a MAGI review.');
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
    coverageGroup,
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
  release,
}) {
  assertMedicaidExParteCase(caseRow, pkg);
  if (!release || typeof release.list !== 'function' || typeof release.inspect !== 'function') {
    fail(503, 'medicaid_renewal_rule_source_unavailable', 'The current Medicaid renewal rules are unavailable from the platform database.');
  }
  const availableNonMagiGroups = reviewInput.pathway === 'non_magi'
    ? listMedicaidNonMagiRenewalGroups({
      release,
      jurisdiction: caseRow.jurisdiction_code,
      on: reviewInput.effectiveOn,
    }).groups
    : [];
  const nonMagiRule = reviewInput.pathway === 'non_magi'
    ? availableNonMagiGroups.find((group) => group.id === reviewInput.coverageGroup) ?? null
    : null;
  const magiPackageGaps = reviewInput.pathway === 'magi'
    ? medicaidMagiPackageGaps(pkg, caseRow.jurisdiction_code, reviewInput.effectiveOn)
    : [];
  const requiredNames = reviewInput.pathway === 'magi'
    ? (pkg?.requiredFacts ?? [])
      .filter((field) => field.role !== 'policy_parameter')
      .map((field) => field.name)
    : nonMagiRule?.facts.map((fact) => fact.name) ?? [];

  const byFact = new Map(reviewInput.factProvenance.map((item) => [item.factName, item]));
  const missingInformation = [];
  let hasConflicting = false;
  let hasStale = false;
  let hasMissingOrUnverified = false;
  let reliableVerifiedCount = 0;
  const unsupportedCriteria = [...reviewInput.unsupportedCriteria];

  if (reviewInput.pathway === 'non_magi' && !nonMagiRule) {
    const criterion = `Non-MAGI coverage group “${reviewInput.coverageGroup}” has no encoded renewal rule.`;
    unsupportedCriteria.push(criterion);
    missingInformation.push({
      item: criterion,
      reason: 'unsupported_pathway_criteria',
      detail: 'Staff must review this non-MAGI group because the current scoped rule release has no encoded sufficiency rule for it.',
    });
  }
  if (reviewInput.pathway === 'non_magi' && nonMagiRule
    && nonMagiRule.scopeCoverage !== 'exact_jurisdiction') {
    const criterion = `No non-MAGI renewal rule is encoded for case jurisdiction ${caseRow.jurisdiction_code}; inherited rules alone cannot establish state or local sufficiency.`;
    unsupportedCriteria.push(criterion);
    missingInformation.push({
      item: criterion,
      reason: 'unsupported_pathway_criteria',
      detail: 'Staff must review the applicable state or local non-MAGI requirements because this group has no exact-jurisdiction rule.',
    });
  }
  for (const gap of magiPackageGaps) {
    unsupportedCriteria.push(gap.criterion);
    missingInformation.push({
      item: gap.criterion,
      reason: 'unsupported_pathway_criteria',
      detail: gap.detail,
    });
  }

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

  const unsupportedPresent = unsupportedCriteria.length > 0;
  for (const criterion of reviewInput.unsupportedCriteria) {
    missingInformation.push({
      item: criterion,
      reason: 'unsupported_pathway_criteria',
      detail: `Staff must review pathway criterion not encoded in automated rules: ${criterion}.`,
    });
  }

  const isVerifiedCurrent = (name) => {
    const item = byFact.get(name);
    return Boolean(item && item.verificationStatus === 'verified' && item.reliable && item.value !== null
      && item.observedOn && item.observedOn <= reviewInput.effectiveOn);
  };
  let hasInvalidPathwayFact = false;
  for (const fact of nonMagiRule?.facts ?? []) {
    const name = fact.name;
    const item = byFact.get(name);
    if (item && item.value !== null && !validRuleFactValue(item.value, fact.unit)) {
      hasInvalidPathwayFact = true;
      hasMissingOrUnverified = true;
      missingInformation.push({
        item: name,
        reason: 'invalid_value',
        detail: `${name} does not match the value type required by its non-MAGI rule.`,
      });
    }
  }
  const requiredFactsVerified = requiredNames.length > 0
    && requiredNames.every(isVerifiedCurrent)
    && !hasInvalidPathwayFact;
  const shouldEvaluateNonMagiRule = Boolean(nonMagiRule
    && nonMagiRule.scopeCoverage === 'exact_jurisdiction'
    && requiredFactsVerified);

  const ruleFacts = {
    reliable_agency_information_available: {
      value: reliableVerifiedCount > 0,
      unit: 'bool',
      period: 'none',
    },
    required_factors_verified_sufficient: {
      value: requiredFactsVerified && !hasMissingOrUnverified,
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

  if (shouldEvaluateNonMagiRule) {
    for (const fact of nonMagiRule.facts) {
      ruleFacts[fact.name] = {
        value: byFact.get(fact.name).value,
        unit: fact.unit,
        period: fact.period,
      };
    }
  }
  const ruleTargets = [
    MEDICAID_EX_PARTE_RULE_ID,
    ...(shouldEvaluateNonMagiRule ? [nonMagiRule.ruleId] : []),
  ];

  const sharedEvaluation = await evaluateSharedRules({
    scope: {
      program: 'medicaid',
      jurisdiction: caseRow.jurisdiction_code,
      on: reviewInput.effectiveOn,
    },
    targets: ruleTargets,
    facts: ruleFacts,
  }, { release, solver });

  const generalSufficiency = sharedEvaluation.status === 'completed'
    && sharedEvaluation.values?.[MEDICAID_EX_PARTE_RULE_ID] === true;
  const nonMagiRuleSufficient = shouldEvaluateNonMagiRule
    && sharedEvaluation.status === 'completed'
    && sharedEvaluation.values?.[nonMagiRule.ruleId] === true;
  const sufficient = generalSufficiency
    && (reviewInput.pathway !== 'non_magi' || nonMagiRuleSufficient);

  if (shouldEvaluateNonMagiRule && sharedEvaluation.status === 'completed'
    && sharedEvaluation.values?.[nonMagiRule.ruleId] !== true) {
    missingInformation.push({
      item: reviewInput.coverageGroup,
      reason: 'pathway_rule_not_satisfied',
      detail: 'The current verified facts do not satisfy the encoded non-MAGI renewal rule. Staff must review the applicable state criteria and other eligibility bases.',
    });
  }

  let routingReason = 'sufficient_reliable_information';
  if (!sufficient) {
    if (sharedEvaluation.status !== 'completed') routingReason = 'rule_check_inconclusive';
    else if (hasConflicting) routingReason = 'conflicting_facts';
    else if (hasStale) routingReason = 'stale_facts';
    else if (unsupportedPresent) routingReason = 'unsupported_pathway_criteria';
    else if (hasMissingOrUnverified || reliableVerifiedCount === 0) routingReason = 'missing_facts';
    else if (reviewInput.pathway === 'non_magi' && !nonMagiRuleSufficient) routingReason = 'non_magi_rule_not_satisfied';
    else routingReason = 'insufficient_verification';
  }

  const reviewOutcome = sufficient ? 'review_ready' : 'staff_review_required';
  const nextResponsibleRole = sufficient ? 'authorized_caseworker' : 'caseworker';
  // This text starts the message to the resident, so it leaves out what only the agency can settle.
  const staffOnlyItems = new Set(magiPackageGaps.map(({ criterion }) => criterion));
  const requestItems = missingInformation.filter(({ item }) => !staffOnlyItems.has(item));
  const focusedRequestSuggestion = sufficient || !requestItems.length
    ? null
    : `Please provide only the following information needed to complete your Medicaid renewal: ${requestItems.map((entry) => entry.item).join(', ')}.`;

  const resolvedRule = sharedEvaluation.evidence?.rules?.find(({ record }) => record.id === MEDICAID_EX_PARTE_RULE_ID);
  const resolvedNonMagiRule = nonMagiRule
    ? sharedEvaluation.evidence?.rules?.find(({ record }) => record.id === nonMagiRule.ruleId)
    : null;
  const applicableRules = [
    {
      ruleId: MEDICAID_EX_PARTE_RULE_ID,
      status: sharedEvaluation.status,
      sufficient: generalSufficiency,
      resolution: resolvedRule?.resolution ?? [],
      ...reviewMark(resolvedRule?.reviewMark),
    },
    ...(reviewInput.pathway === 'non_magi' ? [{
      ruleId: nonMagiRule?.ruleId ?? null,
      status: nonMagiRule
        ? shouldEvaluateNonMagiRule ? sharedEvaluation.status : 'not_evaluated_missing_or_unverified_facts'
        : 'unsupported_group',
      sufficient: nonMagiRuleSufficient,
      resolution: resolvedNonMagiRule?.resolution ?? [],
      ...reviewMark(resolvedNonMagiRule?.reviewMark ?? nonMagiRule?.reviewMark),
    }] : []),
  ];
  const legalBasis = [...new Map((sharedEvaluation.evidence?.rules ?? []).flatMap(({ record, versionIndex }) =>
    (record.versions?.[versionIndex]?.legal_basis ?? []).map((entry) =>
      [`${entry.citation}:${entry.quote_sha256 ?? ''}`, entry]))).values()];
  const coverageGroupLabel = nonMagiRule?.label
    ?? (reviewInput.coverageGroup === 'other' ? 'Other non-MAGI group' : reviewInput.coverageGroup);

  const noticeBasis = {
    pathway: reviewInput.pathway,
    coverageGroup: reviewInput.coverageGroup,
    coverageGroupLabel,
    scopeCoverage: nonMagiRule?.scopeCoverage ?? null,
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
    ...reviewMark(sharedEvaluation.reviewMark || nonMagiRule?.reviewMark),
  };

  return {
    schemaVersion: 'medicaid-ex-parte-review-v2',
    pathway: reviewInput.pathway,
    coverageGroup: reviewInput.coverageGroup,
    coverageGroupLabel,
    scopeCoverage: nonMagiRule?.scopeCoverage ?? null,
    effectiveOn: reviewInput.effectiveOn,
    reviewOutcome,
    routingReason,
    nextResponsibleRole,
    adverseActionBlocked: true,
    automaticEligibilityDecision: false,
    otherBasesConsidered: reviewInput.otherBasesConsidered,
    unsupportedCriteria,
    missingInformation,
    focusedRequestSuggestion,
    factProvenance: reviewInput.factProvenance,
    ruleCheck: {
      ruleId: MEDICAID_EX_PARTE_RULE_ID,
      effectiveOn: reviewInput.effectiveOn,
      status: sharedEvaluation.status,
      sufficient,
      errorCode: sharedEvaluation.code ?? null,
      scope: sharedEvaluation.evidence?.scope ?? {
        program: 'medicaid',
        jurisdiction: caseRow.jurisdiction_code,
        on: reviewInput.effectiveOn,
      },
      ruleResolution: resolvedRule?.resolution ?? [],
      applicableRules,
      facts: ruleFacts,
      ...reviewMark(sharedEvaluation.reviewMark || nonMagiRule?.reviewMark),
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
      ...(exParte.noticeBasis.reviewMark ? [`Review status of the policy rule used: ${exParte.noticeBasis.reviewMark}.`] : []),
      '',
      'How to correct inaccurate information:',
      exParte.noticeBasis.correctionInstructions,
      '',
      'Account notice availability:',
      exParte.noticeBasis.deliveryBoundary,
    ].join('\n'),
  };
}

