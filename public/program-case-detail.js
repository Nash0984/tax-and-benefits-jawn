import { counted } from './program-names.js';
import { residentFactLabel } from './residentFactWords.js';
import { h } from './shared.js';
import { programCaseQcEvidence } from './qc-correction-evidence.js';
import { policyBindingPanel } from './program-case-policy.js';
import { decisionHistoryPanel } from './program-case-decisions.js';
import { hasPendingCaseEvidence, renderCaseEvidence } from './program-case-evidence.js';
import { caseLifecyclePanel } from './program-case-lifecycle.js';
import { informationOnFilePanel } from './information-on-file.js';
import { noticeAppealPanels } from './program-case-notices.js';
import { legalStatusSummary, recordedStatusMark } from './legal-status.js';
import { portfolioProofHelp, ruleCheckStatus } from './portfolio-proof-help.js';
import { reviewMarkNote, ruleEvidenceGuideLink, staffNoteBoxes } from './evidence-help.js';

const field = (id, title, control, hint) => h('div', { class: 'field' },
  h('label', { for: id }, title), control, hint ? h('span', { class: 'hint' }, hint) : null);
const day = (value) => value ? new Date(`${String(value).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' }) : 'Not recorded';
const time = (value) => value ? new Date(value).toLocaleString() : 'Not recorded';
const sourceLine = (source = {}) => [source.repository, source.revision, source.path, source.sha256 && `SHA-256 ${source.sha256}`].filter(Boolean).join(' · ');
const evidenceText = (value) => value === undefined || value === null ? 'Not supplied' :
  typeof value === 'string' ? value : JSON.stringify(value, null, 2);

function factLabel(name) {
  const words = name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : name;
}

function factControl(fact, value, applicant, policyParameter = false) {
  const id = `fact-${fact.name.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const editable = !policyParameter && (!applicant || fact.editableByApplicant === true);
  if (fact.choices && editable) {
    return h('select', { class: 'input input-wide', id, name: fact.name, required: true },
      h('option', { value: '', selected: !value }, 'Choose a status'),
      fact.choices.map((choice) => h('option', { value: choice.value, selected: value === choice.value }, choice.label)));
  }
  if (fact.type === 'Bool' && !editable) {
    return h('input', { class: 'input input-wide', id, name: fact.name, type: 'text', readonly: true,
      'aria-readonly': 'true', value: value === true ? 'True' : value === false ? 'False' : '' });
  }
  if (fact.type === 'Bool') {
    return h('select', { class: 'input input-wide', id, name: fact.name, required: true },
      h('option', { value: '', selected: value !== true && value !== false }, 'Choose true or false'),
      h('option', { value: 'true', selected: value === true }, 'True'),
      h('option', { value: 'false', selected: value === false }, 'False'));
  }
  const props = { class: 'input input-wide', id, name: fact.name, required: editable,
    readonly: !editable, 'aria-readonly': !editable ? 'true' : undefined,
    maxlength: fact.type === 'String' ? '120' : undefined };
  if (fact.type === 'Int') {
    props.type = 'number'; props.step = '1'; props.inputmode = 'numeric';
    if (Number.isSafeInteger(fact.minimum)) props.min = String(fact.minimum);
    if (Number.isSafeInteger(fact.maximum)) props.max = String(fact.maximum);
    if (value !== undefined && value !== null) props.value = String(value);
  } else {
    props.type = 'text'; props.maxlength = '120';
    if (value !== undefined && value !== null) props.value = String(value);
  }
  if (applicant) props.autocomplete = 'off';
  return h('input', props);
}

function caseHeader(view) {
  return h('div', { class: 'pc-panel pc-case-heading' },
    h('div', { class: 'pc-panel-head' },
      h('div', {}, h('p', { class: 'pc-kicker' }, `${view.programCode} · ${view.jurisdictionCode}`),
        h('h2', {}, view.reference || 'Program case')),
      h('span', { class: 'pc-pill' }, String(view.workflowState || view.state || 'in progress').replaceAll('_', ' '))),
    h('div', { class: 'pc-meta' }, h('span', {}, `Case ${view.id}`), h('span', {}, `Version ${view.version}`),
      h('span', {}, `Updated ${time(view.updatedAt)}`), h('span', {}, `Policy date ${day(view.policyDate)}`)));
}

function residentInterviewPanel(interview) {
  return h('section', { class: 'pc-panel', id: 'filed-resident-interview', tabindex: '-1' },
    h('h3', {}, 'Filed resident interview'),
    h('p', { class: 'pc-muted' }, 'Information reported by the resident in the test application. These answers are not staff-verified facts or a state submission.'),
    h('p', {}, `Signed by ${interview.signedName} · ${time(interview.signedAt)}`),
    h('dl', {}, interview.answers.flatMap(({ label, value }) => [
      h('dt', {}, h('strong', {}, label)), h('dd', {}, String(value)),
    ])));
}

function packagePanel(pkg, legalStatuses) {
  if (!pkg) return h('section', { class: 'pc-panel' }, h('h3', {}, 'Source package unavailable'),
    h('p', { class: 'pc-muted' }, 'The package attached to this case was not included in the response.'));
  const rules = (pkg.rules || []).map((rule) => h('article', { class: 'pc-rule' },
    h('strong', {}, rule.ruleName || rule.key || rule.id || 'Named rule'),
    h('p', {}, rule.description || 'No description supplied.'),
    rule.statutoryCitation ? h('p', {}, h('strong', {}, 'Citation: '), rule.statutoryCitation) : null,
    h('p', { class: 'pc-source' }, `Effective date: ${rule.effectiveDate || 'Not supplied'}${rule.effectiveThrough ? ` through ${rule.effectiveThrough}` : ''}${sourceLine(rule.source) ? ` · ${sourceLine(rule.source)}` : ''}`),
    legalStatuses ? recordedStatusMark(legalStatuses[rule.id]) : null));
  const manual = (pkg.manualRules || []).map((rule) => h('li', {}, h('strong', {}, rule.ruleName || rule.key || 'Manual review'), ` — ${rule.reason || 'Reason not supplied.'}`));
  return h('details', { class: 'disclosure pc-source-disclosure' },
    h('summary', {}, 'Source package, citations, and provenance'),
    h('div', { class: 'disclosure-body' },
      h('p', { class: 'pc-muted' }, `${counted(pkg.ruleCount ?? rules.length, 'named rule')} · ${pkg.programCode || ''} · ${pkg.jurisdictionCode || ''}`),
      h('p', { class: 'pc-muted' }, `Package status: ${pkg.lifecycleStatus || (pkg.current ? 'active' : 'historical')}.`),
      pkg.traceability?.status === 'review_required' ? h('div', { class: 'message message-warning pc-notice' },
        h('strong', {}, 'Source traceability needs review'),
        h('p', {}, 'The package is retained. Missing source, scope, date, or explanation details are shown here rather than filled in by assumption.'),
        h('ul', { class: 'pc-list' }, pkg.traceability.issues.slice(0, 8).map((issue) => h('li', {}, issue))),
        pkg.traceability.issues.length > 8 ? h('p', {}, `${pkg.traceability.issues.length - 8} more traceability gaps.`) : null) : null,
      pkg.executionIssue ? h('div', { class: 'message message-warning pc-notice' }, h('strong', {}, 'Execution issue'), h('p', {}, pkg.executionIssue)) : null,
      manual.length ? h('div', { class: 'message message-warning pc-notice' }, h('strong', {}, 'Manual rules require staff review'), h('ul', { class: 'pc-list' }, manual)) : null,
      h('p', { class: 'pc-muted' }, 'Named source encodings are not comprehensive legal determinations. Citations may be inherited by the source package; their presence does not certify current legal coverage.'),
      legalStatuses && rules.length ? legalStatusSummary((pkg.rules || []).map(({ id }) => legalStatuses[id])) : null,
      h('div', {}, rules.length ? rules : h('p', { class: 'pc-empty' }, 'No named rules were provided for this package.'))));
}

function factsPanel(view, applicant, actions, status) {
  const definitions = view.package?.requiredFacts || [];
  const controls = definitions.map((fact) => {
    const parameters = view.intakePolicy?.parameters || view.policyBinding?.snapshot?.parameters || {};
    const policyParameter = fact.role === 'policy_parameter' && Object.hasOwn(parameters, fact.name);
    const savedValue = policyParameter && Object.hasOwn(parameters, fact.name) ? parameters[fact.name] : view.facts?.[fact.name];
    const value = savedValue ?? fact.defaultValue;
    const editable = !policyParameter && (!applicant || fact.editableByApplicant === true);
    const originLabel = policyParameter ? ' — bound policy parameter (read-only)'
      : applicant && !editable ? ' — staff-supplied policy/verified input (read-only)' : '';
    const roleHint = fact.reviewGuidance || fact.helpText || (policyParameter ? 'Value comes only from the bound, dated policy version.'
      : fact.role === 'policy_parameter' ? 'Staff must verify this source-typed policy input; a dated version can bind maintained parameter values.'
        : fact.role === 'staff_verified_input' ? 'Staff-verified input.' : 'Reported case fact.');
    const missingOrigin = applicant && !editable && (value === undefined || value === null || value === '');
    const control = factControl(fact, value, applicant, policyParameter);
    const label = view.intakePolicy && fact.name === 'monthlyGrossIncome'
      ? 'Reported gross income per month (whole dollars)' : applicant ? residentFactLabel(fact) : fact.label || factLabel(fact.name);
    return h('div', { class: 'pc-fact' }, field(`fact-${fact.name.replace(/[^a-zA-Z0-9_-]/g, '-')}`,
      `${label}${originLabel}`, control,
      applicant ? `${roleHint}${missingOrigin ? ' Staff will complete this value. You can still save and file your information.' : ''} Use the stated source units.`
      : `Source symbol: ${fact.name} · Type: ${fact.type} · ${roleHint} Use the source's stated unit and meaning; do not infer a unit.`));
  });
  const formStatus = h('div', { class: 'pc-fact-status', 'aria-live': 'polite' });
  const form = h('form', { class: 'pc-form' },
    h('div', { class: 'pc-field-grid' }, controls.length ? controls : h('p', { class: 'pc-empty' }, 'This package lists no required facts.')),
    h('div', { class: 'pc-actions' }, h('button', { class: 'button button-secondary', type: 'submit' }, 'Save program facts')),
    formStatus);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const facts = {};
    for (const fact of definitions) {
      const policyParameter = fact.role === 'policy_parameter'
        && Object.hasOwn(view.policyBinding?.snapshot?.parameters || {}, fact.name);
      if (policyParameter) {
        const parameters = view.policyBinding?.snapshot?.parameters || {};
        if (Object.hasOwn(parameters, fact.name)) facts[fact.name] = parameters[fact.name];
        else if (Object.hasOwn(view.facts || {}, fact.name)) facts[fact.name] = view.facts[fact.name];
        continue;
      }
      const original = view.facts?.[fact.name];
      if (applicant && fact.editableByApplicant !== true) {
        if (original === undefined || original === null || original === '') {
          continue;
        }
        facts[fact.name] = original;
        continue;
      }
      const control = form.elements.namedItem(fact.name);
      if (fact.type === 'Bool') {
        if (control.value === '') { control.focus(); return; }
        facts[fact.name] = control.value === 'true';
      } else if (fact.type === 'Int') {
        if (!control.value || !Number.isSafeInteger(Number(control.value))) { control.focus(); return; }
        facts[fact.name] = Number(control.value);
      } else facts[fact.name] = control.value;
    }
    await actions.saveFacts({ version: view.version, facts }, form);
  });
  return h('section', { class: 'pc-panel' }, h('h3', {}, applicant ? 'Your program facts' : 'Program facts'),
    h('p', { class: 'pc-muted' }, 'Facts belong only to this program case. They are not copied from household or other program records.'),
    form);
}

function staffActions(view, actions, status) {
  const pendingEvidence = hasPendingCaseEvidence(view);
  const pendingInformation = (view.informationRequests || []).some((item) => item.status === 'open');
  const currentSnap = view.history?.find((item) => item.current)?.snapCalculation?.calculation;
  const evaluate = h('button', { class: 'button button-secondary', type: 'button' },
    view.package?.caseWorkflow === 'snap-benefit' ? 'Calculate SNAP benefit and prove it' : 'Run named-rule check');
  evaluate.addEventListener('click', () => actions.evaluate({ version: view.version }, evaluate));
  const decision = h('select', { class: 'input', id: 'decision-choice', required: true },
    h('option', { value: '' }, 'Choose a staff decision'),
    h('option', { value: 'approve', disabled: pendingEvidence || (view.package?.caseWorkflow === 'snap-benefit'
      && currentSnap && currentSnap.eligible !== true) }, 'Approve'),
    h('option', { value: 'deny', disabled: pendingEvidence }, 'Deny'));
  const note = h('textarea', { class: 'input input-wide', id: 'decision-note', minlength: '10', maxlength: '1500', required: true });
  const reviewed = h('input', { type: 'checkbox', id: 'manual-reviewed' });
  const hasManual = (view.package?.manualRules || []).length > 0 || Boolean(view.package?.scopeIssue);
  const submitDecision = h('button', { class: 'button', type: 'button', disabled: pendingInformation }, 'Record staff decision');
  submitDecision.addEventListener('click', () => actions.decide({
    version: view.version, decision: decision.value, note: note.value.trim(), manualRulesReviewed: reviewed.checked,
  }, submitDecision));
  const decisionBox = h('div', { class: 'pc-panel' }, h('h3', {}, 'Staff decision'),
    h('p', { class: 'pc-muted' }, 'A named-rule check never makes this decision. A staff member must explicitly record the outcome and a reason.'),
    view.staffReviewReasons?.length ? h('div', { class: 'message message-warning pc-notice', id: 'staff-review-reasons' },
      h('strong', {}, 'Staff must check this before deciding'),
      view.staffReviewReasons.map((reason) => h('p', {}, `${reason.criterion} ${reason.detail}`))) : null,
    pendingInformation ? h('p', { class: 'message message-warning' }, 'Information is still outstanding. Receive and review the response before recording a determination.') : null,
    pendingEvidence ? h('div', { class: 'message message-warning pc-notice' }, h('strong', {}, 'Pending case evidence'),
      h('p', {}, 'Review every pending resident and partner submission before recording a final approve or deny decision. Requesting information remains available.')) : null,
    view.package?.caseWorkflow === 'snap-benefit' && currentSnap?.eligible === false
      ? h('p', { class: 'message message-warning' }, 'The current calculation does not support approval. Review the complete case and record a reasoned decision.') : null,
    h('div', { class: 'pc-field-grid' }, field('decision-choice', 'Decision', decision),
      field('decision-note', 'Decision note (10–1,500 characters)', note, 'Explain the basis or the information needed.')),
    hasManual ? h('label', { class: 'check' }, reviewed, h('span', {}, 'I reviewed the package’s manual rules.')) : null,
    h('div', { class: 'pc-actions' }, evaluate, submitDecision), status);
  return decisionBox;
}

function historyStatus(item) {
  const status = String(item.status || '').toLowerCase();
  const complete = status === 'completed' || status === 'complete';
  const state = item.current === false ? 'Not current' : item.current === true ? 'Current' : 'Not known if current';
  const llm = String(item.llmStatus || '').toLowerCase();
  const aiOn = Boolean(item.assistance) || (Boolean(llm) &&
    !['disabled', 'off', 'not_configured', 'not_used', 'not_run', 'skipped'].includes(llm));
  return { complete, state, aiOn, status: status || 'status unavailable' };
}

function ruleCheckRow(rule, legalStatuses) {
  const outcome = rule.met === true ? 'Met' : rule.met === false ? 'Not met' : 'Result not recorded';
  return h('article', { class: 'pc-rule' },
    h('strong', {}, `${outcome} · ${rule.ruleName || rule.key || rule.ruleId || 'Named rule'}`),
    rule.key ? h('p', { class: 'pc-source' }, `Rule key: ${rule.key}${rule.ruleId ? ` · Rule ID: ${rule.ruleId}` : ''}`) : null,
    rule.citation ? h('p', {}, h('strong', {}, 'Citation: '), rule.citation) : h('p', { class: 'pc-source' }, 'No citation supplied for this check.'),
    legalStatuses ? recordedStatusMark(legalStatuses[rule.ruleId]) : null);
}

function assistancePanel(item) {
  const summary = item.assistance?.summary;
  const flags = Array.isArray(item.assistance?.flags) ? item.assistance.flags : [];
  return h('section', { class: 'pc-assistance' }, h('h4', {}, 'AI-assisted explanation · not a determination'),
    summary ? h('p', {}, evidenceText(summary)) : h('p', { class: 'pc-muted' }, 'No AI-assisted explanation was supplied.'),
    flags.length ? h('ul', { class: 'pc-list' }, flags.map((flag) => h('li', {}, evidenceText(flag)))) : null);
}

function technicalEvidence(item) {
  const solver = item.solver || {};
  return h('details', { class: 'pc-technical-evidence' },
    h('summary', {}, 'Open the full rule check record'),
    h('dl', { class: 'pc-evidence' }, h('dt', {}, 'Input fingerprint'), h('dd', {}, item.inputHash || 'Not recorded'),
      h('dt', {}, 'Rule package fingerprint'), h('dd', {}, item.ruleHash || 'Not recorded'),
      item.snapRuleSetHash ? h('dt', {}, 'SNAP rule-set fingerprint') : null,
      item.snapRuleSetHash ? h('dd', {}, item.snapRuleSetHash) : null,
      h('dt', {}, 'AI status'), h('dd', {}, item.llmStatus || 'Not supplied'),
      h('dt', {}, 'Assistance flags'), h('dd', {}, evidenceText(item.assistance?.flags))),
    h('details', {}, h('summary', {}, 'Values found by the rule engine'), h('pre', { class: 'pc-pre' }, evidenceText(item.model ?? solver.model))),
    h('details', {}, h('summary', {}, 'Full solver record'), h('pre', { class: 'pc-pre' }, evidenceText(solver))),
    solver.smtlib ? h('details', {}, h('summary', {}, 'Exact inputs and encoded rules (SMT-LIB)'), h('pre', { class: 'pc-pre' }, evidenceText(solver.smtlib))) : null,
    solver.proof ? h('details', {}, h('summary', {}, 'Original Z3 proof text'), h('pre', { class: 'pc-pre' }, evidenceText(solver.proof))) : null,
    h('details', {}, h('summary', {}, 'Complete evaluation record'), h('pre', { class: 'pc-pre' }, evidenceText(item))));
}

function historyEntry(item, legalStatuses) {
  const state = historyStatus(item);
  const checks = Array.isArray(item.ruleChecks) ? item.ruleChecks : [];
  const manual = Array.isArray(item.manualRules) ? item.manualRules : [];
  const statusLabel = ruleCheckStatus(state.status);
  return h('details', { class: 'pc-history' },
    h('summary', {}, `${time(item.createdAt)} · ${statusLabel} · ${state.state} · AI ${state.aiOn ? 'on' : 'off'}`),
    h('p', { class: item.current === false || !state.complete ? 'message message-warning' : 'message message-info' },
      `${statusLabel}. ${item.current === false ? 'Do not use this record as a current check.' :
        item.current === true ? 'This check still matches the current case.' : 'The record does not say whether this check still applies.'}`),
    reviewMarkNote(item),
    h('section', { class: 'pc-deterministic-checks' }, h('h4', {}, 'Results by rule'),
      legalStatuses && checks.length ? legalStatusSummary(checks.map(({ ruleId }) => legalStatuses[ruleId])) : null,
      checks.length ? checks.map((rule) => ruleCheckRow(rule, legalStatuses)) : h('p', { class: 'pc-muted' }, 'No individual rule results were recorded.')),
    portfolioProofHelp(item.solver),
    manual.length ? h('section', { class: 'pc-history-manual' }, h('h4', {}, 'Manual rules recorded for this evaluation'),
      h('ul', { class: 'pc-list' }, manual.map((rule) => h('li', {}, typeof rule === 'string' ? rule :
        `${rule.ruleName || rule.key || 'Manual rule'}${rule.reason ? ` — ${rule.reason}` : ''}`)))) : null,
    state.complete ? assistancePanel(item) : null,
    snapCalculationPanel(item.snapCalculation),
    item.snapSolver ? h('details', { class: 'pc-technical-evidence' },
      h('summary', {}, 'Open SNAP calculation proof'),
      h('pre', { class: 'pc-pre' }, evidenceText(item.snapSolver))) : null,
    item.errorCode ? h('p', { class: 'message message-warning' }, `Recorded error code: ${item.errorCode}`) : null,
    technicalEvidence(item));
}

function historyPanel(history = [], showReviewGuide = false, legalStatuses = undefined) {
  return h('section', { class: 'pc-panel' }, h('h3', {}, 'Rule check history'),
    showReviewGuide ? h('p', {}, ruleEvidenceGuideLink()) : null,
    history.length ? history.map((item) => historyEntry(item, legalStatuses)) :
      h('p', { class: 'pc-muted' }, 'No rule checks are shown for this case.'));
}

function snapBenefitPolicyPanel(view, applicant, actions, status) {
  const { intakePolicy: policy } = view;
  const current = view.history?.find((item) => item.current);
  const check = h('button', { class: 'button button-secondary', type: 'button',
    disabled: view.informationRequests?.some((item) => item.status === 'open') }, 'Calculate SNAP benefit and verify with Z3');
  if (!applicant) check.addEventListener('click', () => actions.evaluate({ version: view.version }, check));
  const ruleSet = policy.ruleSet;
  return h('section', { class: 'pc-panel' },
    h('h3', {}, 'SNAP case review'),
    h('p', {}, `Responsible public agency: ${policy.authority.name}. This case was not sent there.`),
    h('p', {}, `Policy date: ${day(policy.policyDate)} · Reported household size: ${policy.householdSize}`),
    h('p', { class: 'pc-muted' }, `Dated calculation rules: ${ruleSet.id} · ${day(ruleSet.effective.from)} through ${day(ruleSet.effective.to)}.`),
    h('p', { class: 'pc-muted' }, policy.scope),
    h('ul', {}, [policy.federal, policy.jurisdiction].map((source) => h('li', {},
      `${source.id} · ${day(source.from)} through ${day(source.to)}`,
      h('ul', {}, source.sources.map(({ title, url }) => h('li', {}, h('a', { href: url, rel: 'noreferrer' }, title))))))),
    current ? h('ul', { class: 'pc-list' }, current.ruleChecks.map(({ ruleId, ruleName, met }) =>
      h('li', {}, `${ruleName}: ${met ? 'Within the published limit' : 'Above the published limit'}.`,
        view.legalStatuses ? recordedStatusMark(view.legalStatuses[ruleId]) : null))) : null,
    current && view.legalStatuses && !applicant ? legalStatusSummary(current.ruleChecks.map(({ ruleId }) => view.legalStatuses[ruleId])) : null,
    applicant ? null : h('div', { class: 'pc-actions' }, check, status));
}

function snapCalculationPanel(value) {
  if (!value?.calculation) return null;
  const calculation = value.calculation;
  const result = calculation.eligible
    ? `Calculated monthly benefit: $${calculation.benefit.toLocaleString('en-US')}.`
    : `Calculated benefit: $0. ${calculation.reason || 'The calculation did not produce a benefit.'}`;
  return h('section', { class: 'pc-snap-calculation', 'aria-label': 'SNAP calculation result' },
    h('h4', {}, 'SNAP budget calculation'),
    h('p', { class: 'message message-info' }, result),
    h('p', { class: 'pc-muted' }, `Outcome: ${String(calculation.outcome).replaceAll('_', ' ')} · Rule set: ${calculation.ruleSetId}`),
    h('p', { class: 'pc-muted' }, 'This proves the calculation only. Agency staff must review other eligibility requirements and evidence before recording a decision.'),
    h('ol', { class: 'pc-list' }, calculation.steps.map((step) => h('li', {},
      h('strong', {}, step.title),
      h('p', {}, step.rule),
      h('p', {}, `${step.calculation} → ${step.result}`),
      h('p', { class: 'pc-source' }, step.cite || 'No citation supplied for this calculation step.')))));
}

function closingSections(view, applicant, actions, status) {
  const sections = [];
  if (view.decision && view.decision.decision !== 'request_information') sections.push(h('section', { class: 'pc-panel' }, h('h3', {}, 'Recorded staff decision'),
    h('p', {}, `${view.decision.decision || 'Decision'} · ${view.decision.note || 'No note supplied'}`),
    h('p', { class: 'pc-muted' }, applicant ? `Recorded ${time(view.decision.at)}`
      : `Recorded by ${view.decision.actor || 'staff'} · ${time(view.decision.at)} · Manual rules reviewed: ${view.decision.manualRulesReviewed ? 'Yes' : 'No'}`)));
  const decisionHistory = decisionHistoryPanel(view, applicant);
  if (decisionHistory) sections.push(decisionHistory);
  if (!applicant && view.id) {
    const issue = h('button', { class: 'button button-secondary', type: 'button' }, 'Issue applicant access code');
    issue.addEventListener('click', () => actions.issueCode(issue));
    const canSubmit = view.state === 'decided' && view.decision?.decision === 'approve';
    const submit = h('button', { class: 'button', type: 'button', disabled: !canSubmit }, 'Run local packet test');
    submit.addEventListener('click', () => actions.submit({ version: view.version, idempotencyKey: crypto.randomUUID() }, submit));
    sections.push(h('section', { class: 'pc-panel' }, h('h3', {}, 'Applicant access and local filing'),
      h('p', { class: 'pc-muted' }, 'The access code is displayed once. Applicant access is limited to this person’s bound program cases.'),
      h('p', { class: 'pc-muted' }, 'Internal filing and staff review are separate from sending a packet to an authority. No verified agency-specific authority interface is connected here.'),
      !canSubmit ? h('p', { class: 'pc-muted' }, 'A local packet test is available only after the case is decided and staff explicitly approves it.') : null,
      h('div', { class: 'pc-actions' }, issue, h('a', { class: 'button button-secondary', href: `/consent.html` }, 'Optional partner-specific consent'), submit),
      status));
  }
  const submissions = view.submissions || [];
  sections.push(h('section', { class: 'pc-panel' }, h('h3', {}, 'Submissions'),
    h('p', { class: 'pc-muted' }, 'Local packet tests produce test receipts, never an authority receipt or confirmation that an application reached an agency system.'),
    submissions.length ? submissions.map((item) => h('article', { class: 'pc-rule' },
      h('strong', {}, `${item.status || 'Submission'} · ${item.environment || 'Environment not supplied'}`),
      h('p', {}, `Receipt ${item.receiptId || 'not supplied'} · ${time(item.submittedAt)}`),
      h('p', { class: 'pc-source' }, `Packet hash: ${item.packetHash || 'Not supplied'}`))) :
      h('p', { class: 'pc-muted' }, 'No submission recorded.')));
  return sections;
}

export function renderCase(view, { applicant = false, actions, status } = {}) {
  const snapWorkflow = view.package?.caseWorkflow === 'snap-benefit';
  const policyPanel = snapWorkflow ? snapBenefitPolicyPanel(view, applicant, actions, status)
    : policyBindingPanel(view, applicant, actions, status);
  const children = [caseHeader(view), caseLifecyclePanel(view, applicant, actions),
    ...(!applicant && view.informationOnFile ? [informationOnFilePanel(view, actions)] : []), policyPanel, factsPanel(view, applicant, actions, status)];
  children.splice(1, 0, ...(applicant ? [] : staffNoteBoxes(view.staffNotes)), ...reviewMarkNote(view).filter(Boolean));
  if (!applicant && view.qcCorrections?.length) children.splice(1, 0, programCaseQcEvidence(view.qcCorrections));
  children.push(renderCaseEvidence(view, { applicant, actions }));
  if (view.residentInterview) children.splice(2, 0, residentInterviewPanel(view.residentInterview));
  if (!applicant && (!view.intakePolicy || snapWorkflow)) children.push(staffActions(view, actions, status));
  if (!view.intakePolicy || snapWorkflow) children.push(...noticeAppealPanels(view, applicant, actions),
    ...closingSections(view, applicant, actions, status), packagePanel(view.package, view.legalStatuses));
  if (!applicant) children.push(historyPanel(view.history, true, view.legalStatuses));
  else if (Array.isArray(view.history)) children.push(historyPanel(view.history));
  return children;
}
