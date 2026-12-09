import { h, api } from './shared.js';

const pretty = (value) => String(value || 'not recorded').replaceAll('_', ' ');
const field = (id, label, control, hint) => h('div', { class: 'field' },
  h('label', { for: id }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);

export function isMedicaidProgram(programCode) {
  return typeof programCode === 'string' && /^([a-z0-9]+_)?medicaid$/i.test(programCode.trim());
}

export function renderExParteStarter(view, context) {
  if (!isMedicaidProgram(view.programCode)) return null;
  const caseId = view.id;
  const editableFacts = (view.package?.requiredFacts || []).filter((item) => item.role !== 'policy_parameter');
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

  const factControls = editableFacts.map((fact) => {
    const currentValue = view.facts?.[fact.name];
    const sourceName = h('input', {
      id: `ex-parte-src-${caseId}-${fact.name}`,
      class: 'input',
      type: 'text',
      value: currentValue !== undefined ? 'Case record' : '',
      placeholder: 'Source name (for example, Case record)',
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
      sourceName,
      sourceScope,
      observedOn,
      status,
      reliable,
      row: h('fieldset', { class: 'pc-ex-parte-fact' },
        h('legend', {}, `${fact.label || fact.name} (current case value: ${currentValue ?? 'not recorded'})`),
        h('div', { class: 'pc-field-grid' },
          field(sourceName.id, 'Source', sourceName),
          field(sourceScope.id, 'Source scope', sourceScope),
          field(observedOn.id, 'Date observed', observedOn),
          field(status.id, 'Verification status', status)),
        h('label', { class: 'pc-checkbox', for: reliable.id }, reliable, ' Reliable for renewal review')),
    };
  });

  const submit = h('button', { type: 'submit', class: 'button' }, 'Run Medicaid ex parte renewal review');
  const form = h('form', { class: 'pc-form pc-ex-parte-form' },
    h('p', { class: 'pc-muted' }, 'Checks case-scoped information and staff-verified agency sources under 42 CFR § 435.916 before requesting information from the resident. This never records an automatic approval or denial.'),
    h('div', { class: 'pc-field-grid' },
      field(pathway.id, 'Medicaid pathway', pathway),
      field(effectiveOn.id, 'Renewal effective date', effectiveOn)),
    ...factControls.map((item) => item.row),
    field(unsupported.id, 'Unsupported pathway criteria requiring staff review (optional)', unsupported),
    h('label', { class: 'pc-checkbox', for: otherBases.id }, otherBases,
      ' Other Medicaid eligibility bases were considered before any ineligibility finding (42 CFR § 435.916(d)(1))'),
    field(summary.id, 'Review summary (optional)', summary),
    submit);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    context.perform(submit, async () => {
      const factProvenance = factControls.map(({ fact, sourceName, sourceScope, observedOn, status, reliable }) => ({
        factName: fact.name,
        value: status.value === 'missing' ? null : (view.facts?.[fact.name] ?? null),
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
  const outcomeLabel = exParte.reviewOutcome === 'review_ready'
    ? 'Review-ready for authorized staff decision'
    : 'Staff review required before contacting resident';

  if (applicant) {
    return h('section', { class: 'pc-ex-parte-summary', 'aria-label': 'Medicaid renewal review basis' },
      h('strong', {}, `${pathwayLabel} · ${outcomeLabel}`),
      h('p', { class: 'pc-muted' }, 'Agency staff review available information first before asking you for more. Authorized staff make all eligibility decisions.'),
      exParte.noticeBasis?.correctionInstructions ? h('p', {}, exParte.noticeBasis.correctionInstructions) : null);
  }

  return h('section', { class: 'pc-ex-parte-summary', 'aria-label': 'Medicaid ex parte renewal review' },
    h('div', { class: 'pc-panel-head' },
      h('strong', {}, `${pathwayLabel} · ${outcomeLabel}`),
      h('span', { class: 'pc-pill' }, pretty(exParte.routingReason))),
    h('p', { class: 'pc-muted' }, `Next responsible role: ${pretty(exParte.nextResponsibleRole)} · Rule: ${exParte.ruleCheck?.ruleId} (release ${String(exParte.ruleCheck?.release?.revision || '').slice(0, 12)})`),
    h('p', { class: 'pc-muted' }, 'Automatic eligibility decisions are disabled. Authorized staff must record any final decision separately.'),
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
