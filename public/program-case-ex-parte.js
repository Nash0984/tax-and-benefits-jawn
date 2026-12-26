import { h, api } from './shared.js';
import { reviewMarkNote } from './evidence-help.js';

const pretty = (value) => String(value || 'not recorded').replaceAll('_', ' ');
const field = (id, label, control, hint) => h('div', { class: 'field' },
  h('label', { for: id }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
const factValueFromControl = (fact, control, fallback) => {
  if (!control) return fallback ?? null;
  if (control.value === '') return null;
  if (fact.unit === 'bool') return control.value === 'true';
  if (['cents', 'count', 'days', 'months', 'percent'].includes(fact.unit)) return Number(control.value);
  return control.value;
};

export function isMedicaidProgram(programCode) {
  return typeof programCode === 'string' && /^([a-z0-9]+_)?medicaid$/i.test(programCode.trim());
}

export function renderExParteStarter(view, context) {
  if (!isMedicaidProgram(view.programCode)) return null;
  const caseId = view.id;
  const magiFacts = (view.package?.requiredFacts || []).filter((item) => item.role !== 'policy_parameter');
  const today = new Date().toISOString().slice(0, 10);

  const pathway = h('select', { id: `ex-parte-pathway-${caseId}`, class: 'input', required: true },
    h('option', { value: 'magi' }, 'MAGI Medicaid'),
    h('option', { value: 'non_magi' }, 'Non-MAGI Medicaid'));
  const effectiveOn = h('input', { id: `ex-parte-effective-${caseId}`, class: 'input', type: 'date',
    value: view.policyDate || today, required: true });
  const unsupported = h('textarea', { id: `ex-parte-unsupported-${caseId}`, class: 'input input-wide',
    rows: '2', placeholder: 'Optional: list one criterion per line that requires manual staff review (for example, asset test or disability redetermination)' });
  const otherBases = h('input', { id: `ex-parte-other-bases-${caseId}`, type: 'checkbox' });
  const summary = h('textarea', { id: `ex-parte-summary-${caseId}`, class: 'input input-wide', rows: '2',
    maxlength: '2000', placeholder: 'Short staff summary of the case-scoped evidence reviewed' });

  const createFactControls = (facts, editableValues = false) => facts.map((fact) => {
    const currentValue = view.facts?.[fact.name];
    const numericUnit = ['cents', 'count', 'days', 'months', 'percent'].includes(fact.unit);
    const valueControl = editableValues && fact.unit === 'bool'
      ? h('select', { id: `ex-parte-value-${caseId}-${fact.name}`, class: 'input' },
        h('option', { value: '' }, 'Choose true or false'),
        h('option', { value: 'true' }, 'Yes'),
        h('option', { value: 'false' }, 'No'))
      : editableValues ? h('input', {
        id: `ex-parte-value-${caseId}-${fact.name}`,
        class: 'input',
        type: fact.unit === 'date' ? 'date' : numericUnit ? 'number' : 'text',
        ...(numericUnit ? { step: fact.unit === 'percent' ? 'any' : '1' } : {}),
      }) : null;
    if (valueControl && currentValue !== undefined) valueControl.value = String(currentValue);
    const sourceName = h('input', {
      id: `ex-parte-src-${caseId}-${fact.name}`,
      class: 'input',
      type: 'text',
      value: currentValue !== undefined ? 'Case record' : 'No current source',
      required: true,
    });
    const sourceScope = h('select', { id: `ex-parte-scope-${caseId}-${fact.name}`, class: 'input' },
      h('option', { value: 'case_record' }, 'Case record'),
      h('option', { value: 'agency_authorized_source' }, 'Agency-authorized source (staff-verified)'));
    const observedOn = h('input', {
      id: `ex-parte-date-${caseId}-${fact.name}`,
      class: 'input',
      type: 'date',
      value: currentValue !== undefined ? (view.policyDate || today) : '',
    });
    const status = h('select', { id: `ex-parte-status-${caseId}-${fact.name}`, class: 'input' },
      h('option', { value: 'verified' }, 'Verified'),
      h('option', { value: 'unverified' }, 'Unverified'),
      h('option', { value: 'conflicting' }, 'Conflicting'),
      h('option', { value: 'stale' }, 'Stale'),
      h('option', { value: 'missing' }, 'Missing'));
    if (currentValue === undefined) status.value = 'missing';
    const reliable = h('input', {
      id: `ex-parte-reliable-${caseId}-${fact.name}`,
      type: 'checkbox',
      checked: currentValue !== undefined,
    });
    return {
      fact,
      valueControl,
      sourceName,
      sourceScope,
      observedOn,
      status,
      reliable,
      row: h('fieldset', { class: 'pc-ex-parte-fact' },
        h('legend', {}, `${fact.label || fact.name} (current case value: ${currentValue ?? 'not recorded'})`),
        h('div', { class: 'pc-field-grid' },
          valueControl ? field(valueControl.id,
            `Verified value${fact.unit ? ` (${fact.unit}${fact.period && fact.period !== 'none' ? ` per ${fact.period}` : ''})` : ''}`,
            valueControl) : null,
          field(sourceName.id, 'Source', sourceName),
          field(sourceScope.id, 'Source scope', sourceScope),
          field(observedOn.id, 'Date observed', observedOn),
          field(status.id, 'Verification status', status)),
        h('label', { class: 'pc-checkbox', for: reliable.id }, reliable, ' Reliable for renewal review')),
    };
  });
  const magiFactControls = createFactControls(magiFacts);
  const nonMagiGroups = [];
  const groupControls = new Map();
  const groupStatus = h('p', { class: 'pc-muted', role: 'status', 'aria-live': 'polite' },
    'Loading non-MAGI rules for this case jurisdiction.');
  const coverageGroup = h('select', { id: `ex-parte-coverage-group-${caseId}`, class: 'input', required: true },
    h('option', { value: '' }, 'Choose a non-MAGI group'),
    h('option', { value: 'other' }, 'Other non-MAGI group'));
  const magiEvidence = h('fieldset', { class: 'pc-ex-parte-evidence' },
    h('legend', {}, 'MAGI evidence'),
    ...magiFactControls.map((item) => item.row));
  const groupEvidence = h('div', { class: 'pc-ex-parte-evidence' });
  const nonMagiEvidence = h('fieldset', { class: 'pc-ex-parte-evidence' },
    h('legend', {}, 'Non-MAGI evidence'),
    field(coverageGroup.id, 'Non-MAGI coverage group', coverageGroup),
    groupStatus,
    groupEvidence,
    h('p', { class: 'pc-muted' },
      'Groups and fact fields come from effective rules resolved through this case’s jurisdiction. Unencoded criteria remain with staff.'));
  const renderSelectedGroup = () => {
    const selected = nonMagiGroups.find((group) => group.id === coverageGroup.value);
    if (!selected) {
      if (coverageGroup.value === 'other') {
        groupStatus.textContent = 'No encoded group rule is selected. This review will route to staff.';
      }
      groupEvidence.replaceChildren(coverageGroup.value === 'other'
        ? h('p', { class: 'pc-muted' }, 'No encoded group rule is selected. Staff review is required for this group.')
        : null);
      return;
    }
    groupStatus.textContent = selected.scopeCoverage === 'exact_jurisdiction'
      ? `${selected.label} rule selected for this jurisdiction. Enter current evidence from the listed facts.`
      : `${selected.label} broader-scope rule selected. No exact-jurisdiction rule is available, so this review will route to staff.`;
    if (!groupControls.has(selected.id)) {
      groupControls.set(selected.id, createFactControls(selected.facts, true));
    }
    groupEvidence.replaceChildren(
      h('h4', {}, selected.label),
      ...groupControls.get(selected.id).map((item) => item.row));
  };
  const updateEvidenceView = () => {
    const isMagi = pathway.value === 'magi';
    magiEvidence.hidden = !isMagi;
    magiEvidence.disabled = !isMagi;
    nonMagiEvidence.hidden = isMagi;
    nonMagiEvidence.disabled = isMagi;
    renderSelectedGroup();
  };
  let groupLoad = 0;
  const loadNonMagiGroups = async () => {
    const currentLoad = ++groupLoad;
    groupStatus.textContent = 'Loading non-MAGI rules for this case jurisdiction.';
    try {
      const result = await api(`/api/program-cases/${encodeURIComponent(caseId)}/ex-parte-renewal-groups?on=${encodeURIComponent(effectiveOn.value)}`);
      if (currentLoad !== groupLoad) return;
      groupControls.clear();
      nonMagiGroups.splice(0, nonMagiGroups.length, ...(result.groups || []));
      const selected = coverageGroup.value;
      coverageGroup.replaceChildren(
        h('option', { value: '' }, 'Choose a non-MAGI group'),
        ...nonMagiGroups.map((group) => h('option', { value: group.id },
          group.reviewMark ? `${group.label} (${group.reviewMark})` : group.label)),
        h('option', { value: 'other' }, 'Other non-MAGI group'));
      coverageGroup.value = selected && (selected === 'other' || nonMagiGroups.some((group) => group.id === selected))
        ? selected : '';
      groupStatus.textContent = nonMagiGroups.length
        ? `${nonMagiGroups.length} non-MAGI rule groups resolved for ${result.scope.jurisdiction}.`
        : `No effective non-MAGI rules are available for ${result.scope.jurisdiction} on ${effectiveOn.value}.`;
    } catch (error) {
      if (currentLoad !== groupLoad) return;
      groupControls.clear();
      nonMagiGroups.splice(0);
      coverageGroup.replaceChildren(
        h('option', { value: '' }, 'Choose a non-MAGI group'),
        h('option', { value: 'other' }, 'Other non-MAGI group'));
      groupStatus.textContent = error.message || 'The non-MAGI rule groups could not be loaded.';
    }
    updateEvidenceView();
  };
  pathway.addEventListener('change', updateEvidenceView);
  coverageGroup.addEventListener('change', () => {
    renderSelectedGroup();
    updateEvidenceView();
  });
  effectiveOn.addEventListener('change', loadNonMagiGroups);
  updateEvidenceView();
  loadNonMagiGroups();

  const submit = h('button', { type: 'submit', class: 'button' }, 'Run Medicaid ex parte renewal review');
  const form = h('form', { class: 'pc-form pc-ex-parte-form' },
    h('p', { class: 'pc-muted' }, 'Checks case-scoped information and staff-verified agency sources under 42 CFR § 435.916 before requesting information from the resident. This never records an automatic approval or denial.'),
    h('div', { class: 'pc-field-grid' },
      field(pathway.id, 'Medicaid pathway', pathway),
      field(effectiveOn.id, 'Renewal effective date', effectiveOn)),
    magiEvidence,
    nonMagiEvidence,
    field(unsupported.id, 'Unsupported pathway criteria requiring staff review (optional)', unsupported),
    h('label', { class: 'pc-checkbox', for: otherBases.id }, otherBases,
      ' Other Medicaid eligibility bases were considered before any ineligibility finding (42 CFR § 435.916(f)(1))'),
    field(summary.id, 'Review summary (optional)', summary),
    submit);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    context.perform(submit, async () => {
      const activeFactControls = pathway.value === 'magi'
        ? magiFactControls
        : groupControls.get(coverageGroup.value) ?? [];
      const factProvenance = activeFactControls.map(({ fact, valueControl, sourceName, sourceScope, observedOn, status, reliable }) => ({
        factName: fact.name,
        value: status.value === 'missing'
          ? null : factValueFromControl(fact, valueControl, view.facts?.[fact.name]),
        sourceName: sourceName.value.trim(),
        sourceScope: sourceScope.value,
        observedOn: observedOn.value || null,
        verificationStatus: status.value,
        reliable: reliable.checked,
      }));
      const unsupportedCriteria = unsupported.value.split('\n').map((line) => line.trim()).filter(Boolean);
      await api(`/api/program-cases/${encodeURIComponent(caseId)}/ex-parte-renewals`, {
        method: 'POST',
        body: {
          effectiveOn: effectiveOn.value,
          pathway: pathway.value,
          coverageGroup: pathway.value === 'non_magi' ? coverageGroup.value : null,
          factProvenance,
          unsupportedCriteria,
          otherBasesConsidered: otherBases.checked,
          summary: summary.value.trim(),
        },
      });
    });
  });

  return h('details', { class: 'pc-panel pc-ex-parte-starter' },
    h('summary', {}, 'Start Medicaid ex parte renewal review (evidence-first)'),
    form);
}

export function renderExParteSummary(report, applicant) {
  const exParte = report.exParte;
  if (!exParte) return null;
  const pathwayLabel = exParte.pathway === 'non_magi' ? 'Non-MAGI Medicaid' : 'MAGI Medicaid';
  const groupLabel = exParte.coverageGroup ? ` · ${exParte.coverageGroupLabel || pretty(exParte.coverageGroup)}` : '';
  const outcomeLabel = exParte.reviewOutcome === 'review_ready'
    ? 'Review-ready for authorized staff decision'
    : 'Staff review required before contacting resident';

  if (applicant) {
    return h('section', { class: 'pc-ex-parte-summary', 'aria-label': 'Medicaid renewal review basis' },
      h('strong', {}, `${pathwayLabel}${groupLabel} · ${outcomeLabel}`),
      h('p', { class: 'pc-muted' }, 'Agency staff review available information first before asking you for more. Authorized staff make all eligibility decisions.'),
      reviewMarkNote(exParte.noticeBasis),
      exParte.noticeBasis?.correctionInstructions ? h('p', {}, exParte.noticeBasis.correctionInstructions) : null);
  }

  return h('section', { class: 'pc-ex-parte-summary', 'aria-label': 'Medicaid ex parte renewal review' },
    h('div', { class: 'pc-panel-head' },
      h('strong', {}, `${pathwayLabel}${groupLabel} · ${outcomeLabel}`),
      h('span', { class: 'pc-pill' }, pretty(exParte.routingReason))),
    h('p', { class: 'pc-muted' }, `Next responsible role: ${pretty(exParte.nextResponsibleRole)} · Rule: ${exParte.ruleCheck?.ruleId} (release ${String(exParte.ruleCheck?.release?.revision || '').slice(0, 12)})`),
    reviewMarkNote(exParte.ruleCheck),
    h('p', { class: 'pc-muted' }, 'Automatic eligibility decisions are disabled. Authorized staff must record any final decision separately.'),
    exParte.ruleCheck?.applicableRules?.length ? h('details', { class: 'pc-package-row' },
      h('summary', {}, 'Rule results and jurisdiction scope'),
      h('ul', {}, exParte.ruleCheck.applicableRules.map((rule) => h('li', {},
        `${rule.ruleId ? pretty(rule.ruleId) : 'Unencoded group'}: ${pretty(rule.status)}${rule.sufficient ? ' · sufficient' : ''}; resolved through ${rule.resolution.map((entry) => entry.jurisdiction).join(' → ') || 'no rule'}${rule.reviewMark ? `; ${rule.reviewMark}` : ''}`)))) : null,
    exParte.missingInformation?.length ? h('div', { class: 'message message-warning' },
      h('strong', {}, 'Items requiring staff review or focused resident request'),
      h('ul', {}, exParte.missingInformation.map((item) => h('li', {}, `${item.item} (${pretty(item.reason)}): ${item.detail}`)))) : null,
    exParte.factProvenance?.length ? h('details', { class: 'pc-package-row' },
      h('summary', {}, `Case-scoped fact provenance (${exParte.factProvenance.length})`),
      h('ul', { class: 'pc-provenance-list' }, exParte.factProvenance.map((entry) =>
        h('li', {}, `${entry.factName}: ${entry.value ?? 'missing'} · ${entry.sourceName} (${pretty(entry.sourceScope)}) · ${entry.observedOn || 'no date'} · ${pretty(entry.verificationStatus)}${entry.reliable ? ' · reliable' : ' · not reliable'}`)))) : null,
    exParte.noticeBasis ? h('details', { class: 'pc-package-row' },
      h('summary', {}, 'Notice basis and correction instructions'),
      h('p', {}, `Authority: ${exParte.noticeBasis.ruleCitation}`),
      h('p', {}, exParte.noticeBasis.correctionInstructions),
      h('p', { class: 'pc-muted' }, exParte.noticeBasis.deliveryBoundary)) : null);
}

export function renderRenewalOperationsReport() {
  const status = h('p', { role: 'status', class: 'pc-muted', 'aria-live': 'polite' }, 'Loading renewal operations report…');
  const body = h('div', { class: 'pc-renewal-report-body' });
  const refreshButton = h('button', { type: 'button', class: 'button button-secondary' }, 'Refresh renewal report');
  const panel = h('section', { class: 'pc-panel pc-renewal-report' },
    h('div', { class: 'pc-panel-head' },
      h('div', {},
        h('h3', {}, 'Renewal operations report'),
        h('p', { class: 'pc-muted' }, 'Measured counts and elapsed processing times from recorded agency renewal events. No projected savings or inferred staff hours are shown.')),
      refreshButton),
    status,
    body);

  const load = async () => {
    status.textContent = 'Loading renewal operations report…';
    try {
      const report = await api('/api/program-cases/renewal-report');
      const { counts, denominators, elapsedProcessingHours } = report;
      status.textContent = `Showing ${counts.totalRenewals} recorded ${counts.totalRenewals === 1 ? 'renewal' : 'renewals'} in assigned program scope.`;
      const metric = (label, value, denom) => h('div', { class: 'pc-metric-card' },
        h('span', { class: 'pc-metric-label' }, label),
        h('strong', { class: 'pc-metric-value' }, String(value)),
        denom ? h('span', { class: 'pc-muted' }, denom) : null);
      body.replaceChildren(
        h('div', { class: 'pc-metric-grid' },
          metric('Total renewals', counts.totalRenewals, 'All renewal events'),
          metric('Agency ex parte reviews', counts.exParteInitiated, `of ${denominators.renewalPathRate} renewals`),
          metric('Ex parte review-ready', counts.exParteReviewReady, `of ${denominators.exParteOutcomeRate} ex parte`),
          metric('Routed to staff review', counts.exParteRoutedToStaff, `of ${denominators.exParteOutcomeRate} ex parte`),
          metric('Information requested', counts.informationRequested, `of ${denominators.informationRequestRate} renewals`),
          metric('Staff decisions recorded', counts.staffDecisionsRecorded, `of ${denominators.staffDecisionRate} renewals`),
          metric('Unresolved renewals', counts.unresolved, `of ${counts.totalRenewals} renewals`),
          metric('Median hours to processed', elapsedProcessingHours.renewalStartToProcessed.medianHours ?? 'N/A',
            `n = ${elapsedProcessingHours.renewalStartToProcessed.count} of ${elapsedProcessingHours.renewalStartToProcessed.denominator}`)),
        h('details', { class: 'pc-package-row' },
          h('summary', {}, 'Metric definitions and denominators'),
          h('ul', {}, Object.entries(report.definitions).map(([key, text]) => h('li', {}, `${pretty(key)}: ${text}`)))));
    } catch (error) {
      status.textContent = error.message || 'The renewal operations report could not be loaded.';
      body.replaceChildren();
    }
  };

  refreshButton.addEventListener('click', load);
  load();
  return panel;
}
