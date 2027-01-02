import { caseName, caseState, counted, factWords } from './program-names.js';
import { residentFactLabel } from './residentFactWords.js';
import { foldList, foldRow, foldSection, reveal } from './folds.js';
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
      'aria-readonly': 'true', value: value === true ? 'Yes' : value === false ? 'No' : '' });
  }
  if (fact.type === 'Bool') {
    return h('select', { class: 'input input-wide', id, name: fact.name, required: true },
      h('option', { value: '', selected: value !== true && value !== false }, 'Choose yes or no'),
      h('option', { value: 'true', selected: value === true }, 'Yes'),
      h('option', { value: 'false', selected: value === false }, 'No'));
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

function caseHeader(view, applicant) {
  return h('div', { class: 'pc-panel pc-case-heading' },
    h('div', { class: 'pc-panel-head' },
      h('div', {}, h('h2', {}, caseName(view, applicant)),
        h('p', { class: 'pc-case-reference' }, `Case ${view.reference || 'number not recorded'}`)),
      h('span', { class: 'pc-pill' }, caseState(view, applicant))),
    applicant ? null : h('p', { class: 'pc-meta' }, `Rules as of ${day(view.policyDate)}`));
}

function residentInterviewPanel(interview) {
  return h('section', { class: 'pc-panel', id: 'filed-resident-interview', tabindex: '-1' },
    h('h3', {}, 'Resident’s answers'),
    h('p', { class: 'pc-muted' }, 'The resident reported these answers. Staff have not verified them.'),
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
  return h('details', { class: 'fold pc-source-disclosure' },
    h('summary', {}, h('h3', { class: 'fold-title' }, 'Rules used'), h('span', { class: 'fold-value' }, counted(pkg.ruleCount ?? rules.length, 'rule'))),
    h('div', { class: 'fold-body' },
      h('p', { class: 'pc-muted' }, `${counted(pkg.ruleCount ?? rules.length, 'named rule')} · ${pkg.programCode || ''} · ${pkg.jurisdictionCode || ''}`),
      h('p', { class: 'pc-muted' }, `Package status: ${pkg.lifecycleStatus || (pkg.current ? 'active' : 'historical')}.`),
      pkg.traceability?.status === 'review_required' ? h('div', { class: 'message message-warning pc-notice' },
        h('strong', {}, 'Source traceability needs review'),
        h('p', {}, 'Some source details are missing.'),
        h('ul', { class: 'pc-list' }, pkg.traceability.issues.slice(0, 8).map((issue) => h('li', {}, issue))),
        pkg.traceability.issues.length > 8 ? h('p', {}, `${pkg.traceability.issues.length - 8} more traceability gaps.`) : null) : null,
      pkg.executionIssue ? h('div', { class: 'message message-warning pc-notice' }, h('strong', {}, 'Execution issue'), h('p', {}, pkg.executionIssue)) : null,
      manual.length ? h('div', { class: 'message message-warning pc-notice' }, h('strong', {}, 'Manual rules require staff review'), h('ul', { class: 'pc-list' }, manual)) : null,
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
    const originLabel = policyParameter ? ' (set by policy)'
      : applicant && !editable ? ' (staff fill this in)' : '';
    const roleHint = fact.reviewGuidance || fact.helpText || (policyParameter ? 'Comes from the policy version.'
      : fact.role === 'policy_parameter' ? 'Check this against the policy.'
        : fact.role === 'staff_verified_input' ? applicant ? '' : 'Verify this before you save.' : '');
    const missingOrigin = applicant && !editable && (value === undefined || value === null || value === '');
    const control = factControl(fact, value, applicant, policyParameter);
    const label = view.intakePolicy && fact.name === 'monthlyGrossIncome'
      ? 'Reported gross income per month (whole dollars)' : applicant ? residentFactLabel(fact) : fact.label || factWords(fact.name);
    return h('div', { class: 'pc-fact' }, field(`fact-${fact.name.replace(/[^a-zA-Z0-9_-]/g, '-')}`,
      `${label}${originLabel}`, control,
      missingOrigin ? 'Staff will fill this in.' : roleHint));
  });
  const formStatus = h('div', { class: 'pc-fact-status', 'aria-live': 'polite' });
  const form = h('form', { class: 'pc-form' },
    h('div', { class: 'pc-field-grid' }, controls.length ? controls : h('p', { class: 'pc-empty' }, 'This package lists no required facts.')),
    applicant && !definitions.some((fact) => fact.editableByApplicant === true) ? null
      : h('div', { class: 'pc-actions' }, h('button', { class: 'button button-secondary', type: 'submit' }, applicant ? 'Save your information' : 'Save facts')),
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
  return h('section', { class: 'pc-panel' }, h('h3', {}, applicant ? 'Your information' : 'Facts'),
    form);
}

function staffActions(view, actions, status) {
  const pendingEvidence = hasPendingCaseEvidence(view);
  const pendingInformation = (view.informationRequests || []).some((item) => item.status === 'open');
  const currentSnap = view.history?.find((item) => item.current)?.snapCalculation?.calculation;
  const evaluate = h('button', { class: 'button button-secondary', type: 'button' },
    view.package?.caseWorkflow === 'snap-benefit' ? 'Calculate the SNAP benefit' : 'Check the rules');
  evaluate.addEventListener('click', () => actions.evaluate({ version: view.version }, evaluate));
  const decision = h('select', { class: 'input', id: 'decision-choice', required: true },
    h('option', { value: '' }, 'Choose'),
    h('option', { value: 'approve', disabled: pendingEvidence || (view.package?.caseWorkflow === 'snap-benefit'
      && currentSnap && currentSnap.eligible !== true) }, 'Approve'),
    h('option', { value: 'deny', disabled: pendingEvidence }, 'Deny'));
  const note = h('textarea', { class: 'input input-wide', id: 'decision-note', minlength: '10', maxlength: '1500', required: true });
  const reviewed = h('input', { type: 'checkbox', id: 'manual-reviewed' });
  const hasManual = (view.package?.manualRules || []).length > 0 || Boolean(view.package?.scopeIssue);
  const submitDecision = h('button', { class: 'button', type: 'button', disabled: pendingInformation }, 'Record decision');
  submitDecision.addEventListener('click', () => actions.decide({
    version: view.version, decision: decision.value, note: note.value.trim(), manualRulesReviewed: reviewed.checked,
  }, submitDecision));
  const decisionBox = h('div', { class: 'pc-panel' }, h('h3', {}, 'Decision'),
    view.staffReviewReasons?.length ? h('div', { class: 'message message-warning pc-notice', id: 'staff-review-reasons' },
      h('strong', {}, 'Staff must check this before deciding'),
      view.staffReviewReasons.map((reason) => h('p', {}, `${reason.criterion} ${reason.detail}`))) : null,
    pendingInformation ? h('p', { class: 'message message-warning' }, 'Wait for the information you asked for before you decide.') : null,
    pendingEvidence ? h('div', { class: 'message message-warning pc-notice' }, h('strong', {}, 'Evidence is waiting'),
      h('p', {}, 'Review it before you approve or deny.')) : null,
    view.package?.caseWorkflow === 'snap-benefit' && currentSnap?.eligible === false
      ? h('p', { class: 'message message-warning' }, 'The calculation does not support approval.') : null,
    h('div', { class: 'pc-field-grid' }, field('decision-choice', 'Decision', decision),
      field('decision-note', 'Reason', note, 'At least 10 characters.')),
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
  return h('section', { class: 'pc-panel' }, h('h3', {}, 'Rule checks'),
    showReviewGuide ? h('p', {}, ruleEvidenceGuideLink()) : null,
    history.length ? history.map((item) => historyEntry(item, legalStatuses)) :
      h('p', { class: 'pc-muted' }, 'No checks yet.'));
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
  const sections = {};
  if (view.decision && view.decision.decision !== 'request_information') sections.decision = h('section', { class: 'pc-panel' }, h('h3', {}, 'Current decision'),
    h('p', {}, `${view.decision.decision || 'Decision'} · ${view.decision.note || 'No note supplied'}`),
    h('p', { class: 'pc-muted' }, applicant ? `Recorded ${time(view.decision.at)}`
      : `Recorded by ${view.decision.actor || 'staff'} · ${time(view.decision.at)} · Manual rules reviewed: ${view.decision.manualRulesReviewed ? 'Yes' : 'No'}`));
  sections.decisionHistory = decisionHistoryPanel(view, applicant);
  if (!applicant && view.id) {
    const issue = h('button', { class: 'button button-secondary', type: 'button' }, 'Issue applicant access code');
    issue.addEventListener('click', () => actions.issueCode(issue));
    const canSubmit = view.state === 'decided' && view.decision?.decision === 'approve';
    const submit = h('button', { class: 'button', type: 'button', disabled: !canSubmit }, 'Test the packet');
    submit.addEventListener('click', () => actions.submit({ version: view.version, idempotencyKey: crypto.randomUUID() }, submit));
    sections.access = h('section', { class: 'pc-panel' }, h('h3', {}, 'Applicant access'),
      h('p', { class: 'pc-muted' }, 'The code shows once and opens only this person’s cases.'),
      !canSubmit ? h('p', { class: 'pc-muted' }, 'You can test the packet after the case is approved. A test is never sent to an agency.') : null,
      h('div', { class: 'pc-actions' }, issue, h('a', { class: 'button button-secondary', href: `/consent.html` }, 'Partner consent'), submit),
      status);
  }
  const submissions = view.submissions || [];
  sections.submissions = h('section', { class: 'pc-panel' }, h('h3', {}, 'Submissions'),
    submissions.length ? submissions.map((item) => h('article', { class: 'pc-rule' },
      h('strong', {}, `${item.status || 'Submission'} · ${item.environment || 'Environment not supplied'}`),
      h('p', {}, `Receipt ${item.receiptId || 'not supplied'} · ${time(item.submittedAt)}`),
      h('p', { class: 'pc-source' }, `Packet hash: ${item.packetHash || 'Not supplied'}`))) :
      h('p', { class: 'pc-muted' }, 'Nothing sent yet. Test receipts are not agency receipts.'));
  return sections;
}

const many = (count, word) => (count ? `${count} ${word}${count === 1 ? '' : 's'}` : 'None yet');
const factsMissing = (view, applicant) => (view.package?.requiredFacts ?? [])
  .filter((fact) => (!applicant || fact.editableByApplicant === true) && [undefined, null, ''].includes(view.facts?.[fact.name])).length;

/** The one part of a case that needs work now. It starts open, and everything else waits on its own line. */
function partToOpen(view, applicant) {
  if ((view.informationRequests ?? []).some(({ status }) => status === 'open')) return '';
  if (applicant) return ['draft', 'provided'].includes(view.state)
    && view.package?.requiredFacts?.some((fact) => fact.editableByApplicant === true) ? 'facts' : '';
  if (hasPendingCaseEvidence(view)) return 'evidence';
  if (factsMissing(view)) return 'facts';
  return view.decision ? '' : 'decision';
}

const STEP_BUTTONS = { facts: 'Go to the facts', evidence: 'Go to the evidence', decision: 'Go to the decision' };

/** A button that opens the part of the case the next step is about. */
function goToPart(name, parts) {
  const button = h('button', { type: 'button', class: 'button', id: 'next-step-button' }, STEP_BUTTONS[name]);
  button.addEventListener('click', () => {
    const row = parts[name].querySelector('details');
    row.open = true;
    const target = row.querySelector('.fold-body input:not([readonly]), .fold-body select, .fold-body textarea, .fold-body button') ?? row.querySelector('summary');
    reveal(target).focus({ preventScroll: true });
    row.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  });
  return button;
}

export function renderCase(view, { applicant = false, actions, status } = {}) {
  const snapWorkflow = view.package?.caseWorkflow === 'snap-benefit';
  const full = !view.intakePolicy || snapWorkflow;
  const now = partToOpen(view, applicant);
  const missing = factsMissing(view, applicant);
  const canEdit = !applicant || (view.package?.requiredFacts ?? []).some((fact) => fact.editableByApplicant === true);
  const parts = {};
  const part = (section, value, name) => {
    if (!section) return null;
    const row = foldSection(section, { value, open: Boolean(name) && name === now });
    if (name) parts[name] = row;
    return row;
  };
  const evidenceWaiting = (view.evidence ?? []).filter(({ status: state }) => state === 'pending').length;
  const [notices, appeals] = full ? noticeAppealPanels(view, applicant, actions) : [];
  const closing = full ? closingSections(view, applicant, actions, status) : {};
  const policy = part(snapWorkflow ? snapBenefitPolicyPanel(view, applicant, actions, status)
    : policyBindingPanel(view, applicant, actions, status));
  const onFile = !applicant && view.informationOnFile ? view.informationOnFile : null;
  const steps = foldList(applicant ? 'Your case' : 'Work on this case', [
    view.residentInterview ? part(residentInterviewPanel(view.residentInterview), 'Filed') : null,
    onFile ? part(informationOnFilePanel(view, actions), onFile.counts.missing ? `${onFile.counts.missing} missing` : 'Complete') : null,
    part(factsPanel(view, applicant, actions, status), missing ? `${missing} to fill in` : canEdit ? 'Filled in' : 'Staff fill this in', 'facts'),
    part(renderCaseEvidence(view, { applicant, actions }), evidenceWaiting ? `${evidenceWaiting} waiting` : many(view.evidence?.length, 'item'), 'evidence'),
    !applicant && full ? part(staffActions(view, actions, status), view.decision?.decision ? 'Recorded' : 'Not decided', 'decision') : null,
  ], applicant ? 'case-work' : 'case-work case-steps');
  const progress = caseLifecyclePanel(view, applicant, actions);
  if (!applicant && parts[now]) progress.querySelector('.pc-next')?.after(goToPart(now, parts));
  // A new notice or an open request is why a person came, so letters go above the rest for them.
  const letters = foldList(applicant ? 'Letters, reviews and changes' : 'Notices and changes', [
    part(notices, many(view.notices?.length, 'notice')),
    part(appeals, many(view.appeals?.length, 'request')),
  ], 'case-letters');
  const rules = [snapWorkflow ? null : policy,
    Array.isArray(view.history) || !applicant ? part(historyPanel(view.history, !applicant, applicant ? undefined : view.legalStatuses), many(view.history?.length, 'check')) : null,
    full ? packagePanel(view.package, view.legalStatuses) : null].filter(Boolean);
  return [caseHeader(view, applicant),
    ...(!applicant && view.qcCorrections?.length ? [programCaseQcEvidence(view.qcCorrections)] : []),
    ...(applicant ? [] : staffNoteBoxes(view.staffNotes)), ...reviewMarkNote(view).filter(Boolean),
    progress,
    ...(applicant ? [letters, steps] : [steps, letters]),
    applicant ? foldList('Record', [
      part(closing.decision), part(closing.decisionHistory),
      part(closing.submissions, many(view.submissions?.length, 'test')),
      foldRow('Rules used for your case', {}, h('div', { class: 'folds' }, rules)),
    ], 'case-record') : foldList('Record and rules', [
      part(closing.decision), part(closing.decisionHistory), ...rules,
      part(closing.submissions, many(view.submissions?.length, 'test')), part(closing.access),
    ], 'case-record'),
    ...(snapWorkflow ? [foldList('SNAP review', [policy])] : [])].filter(Boolean);
}
