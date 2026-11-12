import { h, api, applyAgencyBranding } from './shared.js';

const $ = (id) => document.getElementById(id);
const templates = $('base-package');
const editor = $('policy-json');
const active = $('active-rules');
const revisions = $('revision-list');
const errors = $('stage-message');
let page;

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

async function showTest(target, runId) {
  const run = await api(`/api/admin/policy-tests/${runId}`);
  const artifact = run.artifact;
  if (!artifact) return message(target, 'error', 'Test evidence unavailable', 'The test did not retain a completed artifact.');
  const table = h('div', { class: 'policy-comparison' },
    h('table', {},
      h('caption', {}, `${artifact.scenarioCount} synthetic scenarios. Identical results show implementation parity, not legal validity.`),
      h('thead', {}, h('tr', {}, ...['Synthetic scenario', 'Baseline result', 'Candidate result', 'Changed'].map((label) => h('th', { scope: 'col' }, label)))),
      h('tbody', {}, artifact.comparisons.map((item) => h('tr', {},
        h('th', { scope: 'row' }, item.scenarioId),
        h('td', {}, factsSummary({ candidate: item.baseline })),
        h('td', {}, factsSummary(item)),
        h('td', {}, item.changed ? 'Yes' : 'No'))))));
  const formal = artifact.comparisons.map((item) => h('details', {},
    h('summary', {}, `${item.scenarioId}: stored Z3 inputs and proof artifacts`),
    h('h4', {}, 'Synthetic facts'), h('pre', { class: 'policy-editor-output' }, JSON.stringify(item.syntheticFacts, null, 2)),
    h('h4', {}, 'Baseline SMT-LIB and proof'), h('pre', { class: 'policy-editor-output' }, item.baseline.solver.smtlib),
    h('pre', { class: 'policy-editor-output' }, item.baseline.solver.proof),
    h('h4', {}, 'Candidate SMT-LIB and proof'), h('pre', { class: 'policy-editor-output' }, item.candidate.solver.smtlib),
    h('pre', { class: 'policy-editor-output' }, item.candidate.solver.proof)));
  target.replaceChildren(
    h('div', { class: 'message message-info' }, h('strong', {}, `Impact test ${run.status}`),
      h('p', {}, `Candidate ${artifact.candidate.id} compared with ${artifact.baseline.id}; ${artifact.changedScenarioIds.length} synthetic scenario results changed.`),
      h('p', {}, `SHA-256: ${run.artifactHash}. Optional LLM status: ${run.llmStatus}.`),
      run.llmOutput ? h('p', {}, `LLM assistance (advisory): ${run.llmOutput.summary}`) : null),
    table, ...formal);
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
        message(testBox, 'info', 'Running synthetic impact tests', 'Comparing the prior version and this candidate with the independent calculation and Z3.');
        try {
          const result = await api(`/api/admin/policies/${revision.id}/test`, { method: 'POST', body: {} });
          await refresh();
          await showTest(testBox, result.id);
        } catch (error) {
          testButton.disabled = false;
          message(testBox, 'error', 'Impact test failed; policy not activated', error.message);
        }
      } }, 'Run synthetic impact test');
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
  page = await api('/api/admin/policies');
  renderPolicies();
}

const session = await api('/api/session');
applyAgencyBranding(session);
$('agency-title').textContent = `${session.agencyName} Policy control`;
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
templates.addEventListener('change', () => {
  const selected = page.activeRuleSets.find((item) => item.id === templates.value);
  if (selected) editor.value = JSON.stringify(selected.ruleSet, null, 2);
});
try { await refresh(); } catch (error) {
  message(errors, 'error', 'Policy control unavailable', error.message);
}

