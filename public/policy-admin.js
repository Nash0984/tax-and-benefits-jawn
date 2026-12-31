import { h, api, applyAgencyBranding } from './shared.js';
import { aiAssistanceLabel, differentRuleResult, evidenceHelp, originalRuleResult, ruleEvidenceGuideLink } from './evidence-help.js';

const $ = (id) => document.getElementById(id);
const templates = $('base-package');
const editor = $('policy-json');
const active = $('active-rules');
const revisions = $('revision-list');
const errors = $('stage-message');
const incomeEditor = $('income-policy-json');
const incomeActive = $('income-active-policy');
const incomeRevisions = $('income-policy-revisions');
const incomeErrors = $('income-policy-stage-message');
let page;
let incomePage;

function message(target, type, heading, content) {
  target.replaceChildren(h('div', { class: `message message-${type}`, role: type === 'error' ? 'alert' : 'status' },
    h('strong', {}, heading), h('p', {}, content)));
}

function factsSummary(result) {
  const s = result.candidate?.summary ?? {};
  return `${s.outcome}; benefit $${s.benefit}; net income $${s.netIncome}; household share $${s.householdShare}`;
}

function linkSources(items = []) {
  return h('ul', { class: 'policy-source-list' }, items.map((item) => h('li', {},
    h('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer' }, item.title), ' — source content is not independently verified by this app.')));
}

function testRuleRecord(label, solver) {
  return h('section', {}, h('h4', {}, label),
    h('p', {}, originalRuleResult(solver?.status)),
    h('p', {}, differentRuleResult(solver?.uniqueness)),
    h('p', {}, solver?.proof ? 'Original Z3 proof saved. Opening it does not verify the proof independently.'
      : 'No original Z3 proof is recorded for this test.'),
    h('details', {}, h('summary', {}, 'Open the technical rule check record (SMT-LIB and Z3 proof)'),
      h('p', {}, `Engine: ${solver?.solver ?? 'Not recorded'} · Original status: ${solver?.status ?? 'Not recorded'} · Different-result status: ${solver?.uniqueness ?? 'Not recorded'}`),
      h('pre', { class: 'policy-editor-output' }, solver?.smtlib ?? 'Not recorded'),
      h('pre', { class: 'policy-editor-output' }, solver?.proof ?? 'Not recorded')));
}

async function showTest(target, runId) {
  const run = await api(`/api/admin/policy-tests/${runId}`);
  const artifact = run.artifact;
  if (!artifact) return message(target, 'error', 'Test evidence unavailable', 'The test did not retain a completed artifact.');
  const table = h('div', { class: 'policy-comparison' },
    h('table', {},
      h('caption', {}, `${artifact.scenarioCount} test examples. A match means the two versions returned the same result for that example.`),
      h('thead', {}, h('tr', {}, ...['Test scenario', 'Baseline result', 'Candidate result', 'Changed'].map((label) => h('th', { scope: 'col' }, label)))),
      h('tbody', {}, artifact.comparisons.map((item) => h('tr', {},
        h('th', { scope: 'row' }, item.scenarioId),
        h('td', {}, factsSummary({ candidate: item.baseline })),
        h('td', {}, factsSummary(item)),
        h('td', {}, item.changed ? 'Yes' : 'No'))))));
  const formal = artifact.comparisons.map((item) => h('details', {},
    h('summary', {}, `${item.scenarioId}: open saved test details`),
    h('h4', {}, 'Test facts'), h('pre', { class: 'policy-editor-output' }, JSON.stringify(item.syntheticFacts, null, 2)),
    testRuleRecord('Baseline rule check', item.baseline.solver),
    testRuleRecord('Proposed policy rule check', item.candidate.solver)));
  target.replaceChildren(
    h('div', { class: 'message message-info' }, h('strong', {}, `Impact test ${run.status}`),
      h('p', {}, `Candidate ${artifact.candidate.id} compared with ${artifact.baseline.id}; ${artifact.changedScenarioIds.length} test scenario results changed.`),
      h('p', {}, `Saved test fingerprint: ${run.artifactHash}. AI assistance: ${aiAssistanceLabel(run.llmStatus)}.`),
      run.llmOutput ? h('p', {}, `AI summary for staff review: ${run.llmOutput.summary}`) : null),
    h('p', {}, 'These examples do not establish that a policy is legally correct or authorize it for use.'),
    evidenceHelp('What does this comparison show?', 'The baseline is the version used for comparison. The proposed policy is the version under review. A changed result shows where staff should examine the difference; it does not tell them which version is right.'),
    h('p', {}, ruleEvidenceGuideLink()),
    table, ...formal);
}

function showIncomeTest(target, run) {
  const artifact = run.artifact;
  if (!artifact) return message(target, 'error', 'Test evidence unavailable', 'The test did not retain a completed artifact.');
  const summary = h('div', { class: 'policy-comparison' },
    h('table', {},
      h('caption', {}, `${artifact.scenarioCount} test examples. A match between the reference calculation and the rule engine is a consistency check, not approval of the policy.`),
      h('thead', {}, h('tr', {}, ...['Test scenario', 'Baseline', 'Candidate', 'Changed'].map((label) => h('th', { scope: 'col' }, label)))),
      h('tbody', {}, artifact.comparisons.map((item) => h('tr', {},
        h('th', { scope: 'row' }, item.scenarioId),
        h('td', {}, `${item.baseline.reference.status} (${item.baseline.reference.reasonCode})`),
        h('td', {}, `${item.candidate.reference.status} (${item.candidate.reference.reasonCode})`),
        h('td', {}, item.changed ? 'Yes' : 'No'))))));
  const evidence = artifact.comparisons.map((item) => h('details', {},
    h('summary', {}, `${item.scenarioId}: open saved test details`),
    h('p', {}, `Test facts fingerprint: ${item.factsHash}`),
    h('details', {}, h('summary', {}, 'Open the test facts'),
      h('pre', { class: 'policy-editor-output' }, JSON.stringify(item.syntheticFacts, null, 2))),
    ...['baseline', 'candidate'].map((side) => {
      const result = item[side];
      return h('section', {},
        testRuleRecord(`${side === 'baseline' ? 'Baseline' : 'Proposed'} policy ${result.policyVersion}`, result.solver),
        h('details', {}, h('summary', {}, 'Open fingerprints and recorded result code'),
          h('p', {}, `Policy SHA-256: ${result.policyHash}; input SHA-256: ${result.inputHash}; solver SHA-256: ${result.solverHash}`),
          h('p', {}, `Recorded result code: ${result.solver?.model?.outcome_code ?? 'Not recorded'}`)));
    })));
  target.replaceChildren(
    h('div', { class: 'message message-info' }, h('strong', {}, `Income policy test ${run.status}`),
      h('p', {}, `Candidate ${artifact.candidate.id} (${artifact.candidate.hash}) compared with ${artifact.baseline.id}.`),
      h('p', {}, `Saved test fingerprint: ${run.artifactHash}. AI assistance was not used. The policy still requires activation by authorized staff.`)),
    evidenceHelp('What does a matching income test mean?', 'The reference calculation and the rule engine agreed for the test inputs. They can agree and still omit a rule or reflect an incorrect policy assumption.'),
    h('p', {}, ruleEvidenceGuideLink()),
    summary, ...evidence);
}

function renderIncomePolicies() {
  const policy = incomePage.activePolicy;
  const retention = policy.documentRetention;
  incomeActive.replaceChildren(h('article', { class: 'policy-card' },
    h('h4', {}, policy.id),
    h('p', {}, `SNAP · ${policy.jurisdictionCode ?? incomePage.jurisdictionCode}; effective ${policy.effective.from} through ${policy.effective.to}; maximum monthly amount $${policy.maximumMonthlyAmount.toLocaleString('en-US')}.`),
    h('p', {}, retention
      ? `Document retention: ${retention.retentionMonths} calendar months. Staff access is blocked when consent is withdrawn; expired files and metadata are deleted.`
      : 'Document retention is not approved in this policy version. Applicant uploads are blocked.'),
    linkSources(policy.sources),
    retention ? linkSources(retention.sources) : null,
    h('details', {}, h('summary', {}, 'View exact active income policy'),
      h('pre', { class: 'policy-editor-output' }, JSON.stringify(policy, null, 2)))));
  if (!incomeEditor.dataset.initialized) {
    incomeEditor.value = JSON.stringify(policy, null, 2);
    incomeEditor.dataset.initialized = 'true';
  }
  incomeRevisions.replaceChildren(...incomePage.revisions.map((revision) => {
    const testTargetId = `income-test-${revision.id}`;
    const testButton = h('button', { class: 'button button-secondary', type: 'button',
      disabled: !['staged', 'tested'].includes(revision.status),
      onclick: async () => {
        testButton.disabled = true;
        const target = document.getElementById(testTargetId);
        message(target, 'info', 'Testing income cases', 'Comparing the reference calculation and Z3 with boundary test cases.');
        try {
          const result = await api(`/api/admin/income-policies/${revision.id}/test`, { method: 'POST', body: {} });
          await refresh();
          showIncomeTest(document.getElementById(testTargetId), result);
        } catch (error) {
          testButton.disabled = false;
          message(document.getElementById(testTargetId), 'error', 'Income policy test failed', error.message);
        }
      } }, 'Run income tests');
    const sourceReview = h('input', { type: 'checkbox', required: true, id: `income-review-${revision.id}` });
    const reason = h('textarea', { class: 'input', minlength: '20', maxlength: '500', required: true });
    const activateButton = h('button', { class: 'button', type: 'submit', disabled: revision.status !== 'tested' }, 'Activate income rules');
    const activateForm = h('form', { onsubmit: async (event) => {
      event.preventDefault();
      activateButton.disabled = true;
      try {
        await api(`/api/admin/income-policies/${revision.id}/activate`, { method: 'POST',
          body: { sourceReviewed: sourceReview.checked, reason: reason.value } });
        await refresh();
        message(document.getElementById(testTargetId), 'success', 'Income rules activated',
          'This version is selected by its effective dates. Benefit calculations and historical records remain separate.');
      } catch (error) {
        activateButton.disabled = false;
        message(document.getElementById(testTargetId), 'error', 'Income rules not activated', error.message);
      }
    } }, h('div', { class: 'field' }, h('label', { for: sourceReview.id }, sourceReview,
      ' I reviewed the cited source and effective dates. This is a human attestation, not automated legal approval.')),
    h('div', { class: 'field' }, h('label', {}, 'Reason for activation'), reason), activateButton);
    const target = h('div', { id: testTargetId, 'aria-live': 'polite' });
    return h('article', { class: 'policy-card' },
      h('h4', {}, `${revision.policyId} — ${revision.status}`),
      h('p', {}, `Jurisdiction ${revision.jurisdictionCode}; effective ${revision.effective.from} through ${revision.effective.to}; maximum monthly amount $${revision.maximumMonthlyAmount.toLocaleString('en-US')}.`),
      h('p', {}, revision.documentRetention
        ? `Document retention: ${revision.documentRetention.retentionMonths} calendar months; staff access is blocked after consent withdrawal.`
        : 'No document-retention rule; uploads remain blocked under this version.'),
      h('details', {}, h('summary', {}, 'Record details'),
        h('p', {}, `Policy SHA-256: ${revision.policyHash}; created by ${revision.createdBy} at ${revision.createdAt}.`)),
      linkSources(revision.sources),
      h('div', { class: 'policy-actions' }, testButton),
      revision.latestTestId ? h('button', { class: 'button button-secondary', type: 'button',
        onclick: async () => {
          try {
            const run = await api(`/api/admin/income-policy-tests/${revision.latestTestId}`);
            showIncomeTest(target, run);
          } catch (error) { message(target, 'error', 'Could not load test evidence', error.message); }
        } }, 'Open latest income test') : null,
      revision.status === 'tested' ? activateForm : null, target);
  }));
}

function renderPolicies() {
  active.replaceChildren(...page.activeRuleSets.map((item) => h('article', { class: 'policy-card' },
    h('h3', {}, item.id), h('p', {}, `${item.area}; ${item.stateCodes.length} jurisdictions; effective ${item.effective.from} through ${item.effective.to}.`),
    linkSources(item.sources), h('details', {}, h('summary', {}, 'View loaded rule package'),
      h('pre', { class: 'policy-editor-output' }, JSON.stringify(item.ruleSet, null, 2))))));
  templates.replaceChildren(...page.activeRuleSets.map((item) => h('option', { value: item.id }, `${item.id} (${item.effective.from}–${item.effective.to})`)));
  if (!templates.dataset.initialized && page.activeRuleSets.length) {
    const first = page.activeRuleSets.at(-1).ruleSet;
    editor.value = JSON.stringify(first, null, 2);
    templates.value = page.activeRuleSets.at(-1).id;
    templates.dataset.initialized = 'true';
  }
  revisions.replaceChildren(...page.revisions.map((revision) => {
    const testBox = h('div', { 'aria-live': 'polite' });
    const testButton = h('button', { class: 'button button-secondary', type: 'button', disabled: !['staged', 'tested'].includes(revision.status),
      onclick: async () => {
        testButton.disabled = true;
        message(testBox, 'info', 'Running impact tests', 'Comparing the prior version and this candidate with the independent calculation and Z3.');
        try {
          const result = await api(`/api/admin/policies/${revision.id}/test`, { method: 'POST', body: {} });
          await refresh();
          await showTest(testBox, result.id);
        } catch (error) {
          testButton.disabled = false;
          message(testBox, 'error', 'Impact test failed; policy not activated', error.message);
        }
      } }, 'Run impact test');
    const sourceReview = h('input', { type: 'checkbox', required: true, id: `policy-source-review-${revision.id}` });
    const reason = h('textarea', { class: 'input', minlength: '20', maxlength: '500', required: true, id: `policy-activation-reason-${revision.id}` });
    const activateButton = h('button', { class: 'button', type: 'submit', disabled: revision.status !== 'tested' }, 'Activate this version');
    const activateForm = h('form', { onsubmit: async (event) => {
      event.preventDefault();
      activateButton.disabled = true;
      try {
        await api(`/api/admin/policies/${revision.id}/activate`, { method: 'POST',
          body: { sourceReviewed: sourceReview.checked, reason: reason.value } });
        await refresh();
        message(testBox, 'success', 'Policy version activated', 'This package is now used for cases in its effective date range. Historical decisions and audit records were preserved.');
      } catch (error) {
        activateButton.disabled = false;
        message(testBox, 'error', 'Policy not activated', error.message);
      }
    } }, h('div', { class: 'field' }, h('label', { for: sourceReview.id }, sourceReview,
      ' I reviewed the linked primary sources, jurisdiction, and effective dates. This is my attestation, not an automated legal review.')),
    h('div', { class: 'field' }, h('label', { for: reason.id }, 'Reason for activation'), reason),
    activateButton);
    return h('article', { class: 'policy-card' },
      h('h3', {}, `${revision.ruleSetId} — ${revision.status}`),
      h('p', {}, `${revision.area}; effective ${revision.effective.from} through ${revision.effective.to}. Created by ${revision.createdBy} at ${revision.createdAt}.`),
      h('p', {}, `Content SHA-256: ${revision.policyHash}`),
      linkSources(revision.sources),
      h('details', {}, h('summary', {}, 'Review the exact staged package'),
        h('pre', { class: 'policy-editor-output' }, JSON.stringify(revision.ruleSet, null, 2))),
      h('div', { class: 'policy-actions' }, testButton),
      revision.latestTestId ? h('button', { class: 'button button-secondary', type: 'button',
        onclick: async () => { try { await showTest(testBox, revision.latestTestId); } catch (error) { message(testBox, 'error', 'Could not load test evidence', error.message); } } },
      'Open latest test evidence') : null,
      revision.status === 'tested' ? activateForm : null, testBox);
  }));
}

async function refresh() {
  [page, incomePage] = await Promise.all([
    api('/api/admin/policies'),
    api('/api/admin/income-policies'),
  ]);
  renderPolicies();
  renderIncomePolicies();
}

const session = await api('/api/session');
applyAgencyBranding(session, { pageLabel: 'Policy control' });
$('stage-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    let ruleSet;
    try { ruleSet = JSON.parse(editor.value); } catch { throw new Error('The policy package must be valid JSON.'); }
    const revision = await api('/api/admin/policies', { method: 'POST', body: { ruleSet } });
    message(errors, 'success', 'Policy version staged', `${revision.ruleSetId} is stored as a new version. It is not active until tested and explicitly approved.`);
    await refresh();
  } catch (error) { message(errors, 'error', 'Policy version not staged', error.message); }
});
$('income-policy-stage-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    let policy;
    try { policy = JSON.parse(incomeEditor.value); } catch { throw new Error('The income policy must be valid JSON.'); }
    const revision = await api('/api/admin/income-policies', { method: 'POST', body: { policy } });
    message(incomeErrors, 'success', 'Income policy version staged',
      `${revision.policyId} is stored as an immutable SNAP income version. It is not active until tested and explicitly approved.`);
    await refresh();
  } catch (error) { message(incomeErrors, 'error', 'Income policy not staged', error.message); }
});
templates.addEventListener('change', () => {
  const selected = page.activeRuleSets.find((item) => item.id === templates.value);
  if (selected) editor.value = JSON.stringify(selected.ruleSet, null, 2);
});
try { await refresh(); } catch (error) {
  message(errors, 'error', 'Policy control unavailable', error.message);
}

