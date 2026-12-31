import { counted } from './program-names.js';
import { h, api, applyAgencyBranding, requireStaff, wireSignOut } from './shared.js';
import { mountProgramReferenceCoverage } from './program-reference-coverage.js';
import { mountProgramReferenceSuggestions } from './program-reference-suggestions.js';
import { mountReferencePublication } from './program-reference-publication.js';
import { mountReferencePublishers } from './program-reference-publishers.js';
import { portfolioProofHelp, ruleCheckOutcome } from './portfolio-proof-help.js';
import { ruleEvidenceGuideLink } from './evidence-help.js';
import { packagePeriodLabel } from './program-package-period.js';

const referencePublication = '/api/program-reference-publication';

const $ = (id) => document.getElementById(id);
const packageSelect = $('package-select');
const policyList = $('policy-list');
const catalogList = $('catalog-list');
const parameterFields = $('parameter-fields');
const statusLine = $('page-status');
let catalog = { packages: [] };
let policies = [];
let session;
const isAdmin = () => session?.user?.role === 'admin' || session?.user?.isOwner === true || session?.isOwner === true;

const dateLabel = (value) => value || 'No end date';
const actorLabel = (value) => typeof value === 'string' ? value
  : value && typeof value === 'object' ? value.displayName || value.name || value.email || value.id || 'Not supplied'
    : 'Not supplied';
const fieldLabel = (name) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' ').replace(/\s+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const selectedPackage = () => catalog.packages.find((item) => item.id === packageSelect.value);
const packageCurrent = (item) => item.current === true && !item.scopeIssue && !item.executionIssue;
const requiredFields = (item) => Array.isArray(item?.requiredFacts) ? item.requiredFacts : [];
const parameterDefinitions = (item) => requiredFields(item).filter((field) => field.role === 'policy_parameter');
const scenarioDefinitions = (item) => requiredFields(item).filter((field) => field.role !== 'policy_parameter');

function report(target, kind, title, detail) {
  target.replaceChildren(h('div', { class: `message message-${kind}`, role: kind === 'error' ? 'alert' : 'status' },
    h('strong', {}, title), h('p', {}, detail)));
}

function setStatus(message, error = false) {
  statusLine.textContent = message || '';
  statusLine.classList.toggle('is-error', error);
}

function fieldControl(definition, prefix) {
  const inputId = `${prefix}-${definition.name.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const control = definition.type === 'Bool'
    ? h('select', { id: inputId, class: 'input input-wide', required: true },
      h('option', { value: '' }, 'Choose true or false'),
      h('option', { value: 'true' }, 'True'),
      h('option', { value: 'false' }, 'False'))
    : h('input', { id: inputId, class: 'input input-wide', type: definition.type === 'Int' ? 'number' : 'text',
      step: definition.type === 'Int' ? '1' : undefined,
      min: definition.type === 'Int' && Number.isSafeInteger(definition.minimum) ? String(definition.minimum) : undefined,
      maxlength: definition.type === 'String' ? '120' : undefined, required: true });
  return { inputId, control };
}

function renderSelectedSource() {
  const item = selectedPackage();
  if (!item) {
    $('selected-source').textContent = 'Select a source package to inspect its declared inputs.';
    parameterFields.replaceChildren();
    return;
  }
  const parameterDefs = parameterDefinitions(item);
  $('selected-source').replaceChildren(
    h('strong', {}, `${item.programCode} · ${item.jurisdictionCode}`),
    h('span', {}, `${counted(item.ruleCount ?? item.rules?.length ?? 0, 'named rule')} · Source ${item.hash || item.sourceRevision || 'hash not supplied'}`),
    h('span', {}, `${scenarioDefinitions(item).length} non-parameter inputs for test scenarios`),
  );
  parameterFields.replaceChildren(...(parameterDefs.length ? parameterDefs.map((definition) => {
    const { inputId, control } = fieldControl(definition, 'parameter');
    return h('div', { class: 'field' }, h('label', { for: inputId }, `${fieldLabel(definition.name)} · ${definition.type}`),
      control, h('span', { class: 'hint' }, `Source symbol: ${definition.name}. Enter a source-backed value in its declared unit; none is inferred.`));
  }) : [h('p', { class: 'pp-empty' }, 'This package declares no policy parameters. Only those explicitly marked policy_parameter are editable here.')]));
}

function renderCatalog() {
  const all = Array.isArray(catalog.packages) ? catalog.packages : [];
  const eligible = all.filter((item) => packageCurrent(item) && !item.usesVerifiedReferences);
  packageSelect.replaceChildren(h('option', { value: '' }, eligible.length ? 'Choose a current mapped package' : 'No current mapped packages available'),
    ...eligible.map((item) => h('option', { value: item.id }, `${item.programCode} · ${item.jurisdictionCode}${packagePeriodLabel(item, eligible)} · ${item.ruleCount ?? item.rules?.length ?? 0} rules`)));
  const requested = new URLSearchParams(location.search).get('package');
  if (eligible.some((item) => item.id === requested)) packageSelect.value = requested;
  packageSelect.disabled = !eligible.length || !session?.user || !isAdmin();
  $('stage-button').disabled = packageSelect.disabled;
  catalogList.replaceChildren(...(all.length ? all.map((item) => {
    const current = item.current === true;
    const packageDisclosure = h('details', { class: 'pp-evidence' }, h('summary', {}, 'Required facts and package disclosures'),
      h('p', {}, `Required facts: ${requiredFields(item).map((field) => `${field.name} (${field.type}, ${field.role}${field.minimum !== undefined ? `, minimum ${field.minimum}` : ''})`).join('; ') || 'None listed.'}`),
      item.manualRules?.length ? h('ul', {}, item.manualRules.map((rule) => h('li', {}, `${rule.ruleName || rule.key || 'Manual review'} — ${rule.reason || 'Reason not supplied.'}`))) : null,
      item.rules?.length ? h('div', {}, item.rules.map((rule) => h('p', {}, `${rule.ruleName || rule.key || 'Named rule'} · ${rule.statutoryCitation || 'Citation not supplied'} · Effective ${rule.effectiveDate || 'not supplied'}${rule.effectiveThrough ? ` through ${rule.effectiveThrough}` : ''}`))) : null,
      item.executionIssue ? h('p', { class: 'message message-warning' }, `Execution issue: ${item.executionIssue}`) : null,
      item.scopeIssue ? h('p', { class: 'message message-warning' }, `Scope review needed: ${item.scopeIssue}`) : null);
    return h('article', { class: 'pp-inspect-item' },
      h('h3', {}, `${item.programCode || 'Source'} · ${item.jurisdictionCode || 'Jurisdiction unavailable'}`),
      h('p', {}, `${current ? 'Current source' : 'Past version'} · ${counted(item.ruleCount ?? item.rules?.length ?? 0, 'named rule')} · ID ${item.id}`),
      item.current === false ? h('p', { class: 'pp-muted' }, 'Retained for case history; not offered for new cases or new policy stages.') : null,
      item.usesVerifiedReferences && isAdmin() ? h('a', { href: '#reference-coverage' }, 'Check reference date coverage') : null,
      item.usesVerifiedReferences && !$('reference-publication').hidden
        ? h('p', {}, h('a', { href: '#reference-publication' }, 'Review and publish this agency’s tables')) : null,
      item.usesVerifiedReferences ? h('p', {}, h('a', { href: '#reference-suggestions' }, 'Suggest a rule correction')) : null,
      item.scopeIssue ? h('p', { class: 'message message-warning' }, `Review needed: ${item.scopeIssue}`) : null,
      packageDisclosure);
  }) : [h('div', { class: 'pp-empty' }, 'No source packages were returned by the catalog.')]));
  renderSelectedSource();
}

function scenarioRow(index, definitions) {
  const name = h('input', { class: 'input input-wide', maxlength: '120', required: true, 'aria-label': `Scenario ${index + 1} name` });
  const factsControls = definitions.map((definition) => {
    const { inputId, control } = fieldControl(definition, `scenario-${index}`);
    control.setAttribute('aria-label', `${fieldLabel(definition.name)} for scenario ${index + 1}`);
    return { definition, control, inputId };
  });
  const facts = h('div', { class: 'pp-field-grid' }, factsControls.map(({ definition, control, inputId }) =>
    h('div', { class: 'field' }, h('label', { for: inputId }, `${fieldLabel(definition.name)} · ${definition.type}`), control)));
  const expected = h('select', { class: 'input input-wide', required: true, 'aria-label': `Scenario ${index + 1} expected outcome` },
    h('option', { value: '' }, 'Choose expected outcome'),
    h('option', { value: '0' }, '0 · All encoded checks met'),
    h('option', { value: '1' }, '1 · One or more checks not met'));
  const remove = h('button', { type: 'button', class: 'button button-secondary' }, 'Remove scenario');
  return { name, expected, factsControls, node: h('div', { class: 'pp-scenario' },
    h('div', {}, h('label', { class: 'pp-row-label' }, `Scenario ${index + 1}`, h('span', { class: 'hint' }, 'Boundary test case')),
      name, remove),
    h('div', {}, h('span', { class: 'pp-row-label' }, 'Non-parameter source facts'), facts),
    h('div', {}, h('label', { class: 'pp-row-label' }, 'Expected outcome'), expected)) };
}

function scenarioPayload(form, rowData) {
  if (!form.reportValidity()) return null;
  return rowData.map((row) => {
    const facts = {};
    row.factsControls.forEach(({ definition, control }) => {
      if (definition.type === 'Bool') facts[definition.name] = control.value === 'true';
      else if (definition.type === 'Int') facts[definition.name] = Number(control.value);
      else facts[definition.name] = control.value;
    });
    return { name: row.name.value.trim(), facts, expectedOutcome: Number(row.expected.value) };
  });
}

function boundedEvidence(value, limit = 6000) {
  let text;
  try { text = typeof value === 'string' ? value : JSON.stringify(value, null, 2); }
  catch { text = String(value); }
  if (text === undefined) text = 'Not supplied';
  return text.length > limit ? `${text.slice(0, limit)}\n… truncated at ${limit} characters` : text;
}

function renderModelReview(evidence) {
  if (!evidence || typeof evidence !== 'object') return null;
  const status = evidence.llmStatus || 'not recorded';
  const provider = evidence.provider || {};
  const assistance = evidence.assistance;
  const failedOrRejected = /fail|reject|invalid|error|timeout/i.test(status);
  const rawEvidence = failedOrRejected
    ? h('details', { class: 'pp-evidence pp-model-raw' },
      h('summary', {}, 'Bounded raw evidence · failed or rejected assistance'),
      h('p', { class: 'pp-muted' }, 'Each record is clipped to 6,000 characters for this view.'),
      ...[['Raw model response', evidence.rawModelResponse], ['Model input', evidence.llmInput], ['Model output', evidence.llmOutput]]
        .filter(([, value]) => value !== undefined && value !== null)
        .map(([label, value]) => h('details', {},
          h('summary', {}, label), h('pre', {}, boundedEvidence(value)))))
    : null;
  return h('section', { class: 'pp-model-review', 'aria-label': 'Optional language-model review' },
    h('div', { class: 'pp-model-review-head' },
      h('h4', {}, 'Optional model review'),
      h('span', { class: 'pp-status-chip', 'data-status': status }, status)),
    h('p', {}, `Provider ${provider.providerId || 'not recorded'} · Model ${provider.modelId || 'not recorded'} · Prompt hash ${provider.promptHash || 'not recorded'} · Revision ${provider.revision ?? 'not recorded'} · ${provider.enabled === true ? 'enabled' : 'disabled'}`),
    assistance?.summary
      ? h('p', { class: 'pp-model-summary' }, assistance.summary)
      : h('p', { class: 'pp-muted' }, 'No validated model summary was recorded.'),
    Array.isArray(assistance?.flags) && assistance.flags.length
      ? h('ul', { class: 'pp-model-flags' }, assistance.flags.map((flag) =>
        h('li', {}, `${flag.reasonCode || 'Flag'}${flag.ruleId ? ` · ${flag.ruleId}` : ''}`)))
      : null,
    h('p', { class: 'pp-muted' }, `Model review schema ${assistance?.schemaVersion || 'not supplied'}. This assistance is advisory only; Z3 solver proof is separate. It is not a decision or activation recommendation.`),
    rawEvidence);
}

function renderTest(test) {
  if (!test) return null;
  return h('div', { class: `pp-test-result message ${test.passed ? 'message-success' : 'message-warning'}` },
    h('strong', {}, `Policy test ${test.passed ? 'passed' : 'did not pass'} · ${test.results?.length || 0} examples`),
    h('p', {}, ruleEvidenceGuideLink()),
    h('p', {}, `Test content fingerprint: ${test.contentHash || 'Not recorded'} · ${test.createdAt ? new Date(test.createdAt).toLocaleString() : 'Time not recorded'}`),
    renderModelReview(test.evidence),
    (test.results || []).map((result) => h('details', { class: 'pp-evidence' },
      h('summary', {}, `${result.name} · ${result.passed ? 'Test passed' : 'Test did not pass'}`),
      h('p', {}, `Expected: ${ruleCheckOutcome(result.expectedOutcome)}. Recorded: ${ruleCheckOutcome(result.solver?.model?.outcome_code)}.`),
      portfolioProofHelp(result.solver),
      h('details', {}, h('summary', {}, 'Test facts and source parameters'), h('pre', {}, JSON.stringify(result.facts, null, 2))),
      h('details', {}, h('summary', {}, 'Open the original proof and full test record'),
        h('pre', {}, JSON.stringify({ proof: result.solver?.proof, model: result.solver?.model }, null, 2)),
        h('pre', {}, JSON.stringify(result.solver, null, 2))))));
}

function renderPolicy(item) {
  const pkg = catalog.packages.find((entry) => entry.id === item.packageId);
  const current = pkg?.current === true && pkg.hash === item.packageHash;
  const latest = item.tests?.[0];
  const sameStartActive = policies.filter((policy) => policy.id !== item.id && policy.status === 'active'
    && policy.packageId === item.packageId && policy.effectiveFrom === item.effectiveFrom);
  const sequencedActive = sameStartActive.filter((policy) => policy.activation?.sequence !== null
    && policy.activation?.sequence !== undefined && policy.activation.sequence !== ''
    && Number.isFinite(Number(policy.activation.sequence)))
    .sort((a, b) => Number(b.activation.sequence) - Number(a.activation.sequence));
  const priorActive = sequencedActive[0] || null;
  const priorSequenceUnavailable = sameStartActive.length > sequencedActive.length;
  const testTarget = h('div', { class: 'pp-test-result', 'aria-live': 'polite' });
  const controls = [];
  if (isAdmin() && current && item.status !== 'active') {
    let scenarios = [{}, {}];
    const testForm = h('form', { class: 'pp-form' });
    const rows = [];
    const scenarioContainer = h('div', {});
    const addScenario = h('button', { type: 'button', class: 'button button-secondary',
      onclick: () => {
        if (scenarios.length >= 20) return;
        scenarios.push({});
        drawScenarios();
      } }, 'Add test scenario');
    function drawScenarios() {
      rows.length = 0;
      rows.push(...scenarios.map((_, index) => scenarioRow(index, scenarioDefinitions(pkg))));
      scenarioContainer.replaceChildren(...rows.map((row) => row.node));
      addScenario.disabled = scenarios.length >= 20;
      rows.forEach((row) => {
        const removeButton = row.node.querySelector('button');
        removeButton.disabled = scenarios.length <= 2;
        removeButton.onclick = () => {
          scenarios.splice(rows.indexOf(row), 1);
          drawScenarios();
        };
      });
    }
    drawScenarios();
    testForm.append(h('h3', {}, 'Boundary test scenarios'), scenarioContainer, addScenario,
      h('button', { class: 'button button-secondary', type: 'submit' }, 'Run Z3 boundary test'));
    testForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (scenarios.length < 2 || scenarios.length > 20) return;
      const payload = scenarioPayload(testForm, rows);
      if (!payload) return;
      if (!payload.some((entry) => entry.expectedOutcome === 0) || !payload.some((entry) => entry.expectedOutcome === 1)) {
        report(testTarget, 'error', 'Both outcomes are required', 'Include at least one scenario expecting 0 and one expecting 1.');
        return;
      }
      const button = testForm.querySelector('button[type="submit"]');
      button.disabled = true;
      setStatus('Running exact-package tests. No policy is activated by this step.');
      try {
        await api(`/api/admin/program-policies/${encodeURIComponent(item.id)}/test`, { method: 'POST', body: { scenarios: payload } });
        await loadPolicies();
        setStatus('Test response saved. Review each solver result before activation.');
      } catch (error) {
        button.disabled = false;
        report(testTarget, 'error', 'Boundary test did not complete', error.message);
        setStatus(error.message, true);
      }
    });
    controls.push(testForm);
  }
  if (isAdmin() && item.status === 'tested' && latest?.passed && latest.contentHash === item.contentHash) {
    if (sameStartActive.length && (!priorActive || priorSequenceUnavailable)) {
      controls.push(h('p', { class: 'message message-warning' },
        'An active version already has this package and effective date, but its activation sequence is unavailable. The prior version cannot be safely identified for correction.'));
    } else {
      const review = h('input', { type: 'checkbox', required: true, id: `review-${item.id}` });
      const correctionReview = priorActive
        ? h('label', { class: 'check', for: `correction-${item.id}` },
          h('input', { type: 'checkbox', id: `correction-${item.id}`, required: true }),
          h('span', {}, `I confirm this is a same-effective-date correction and explicitly supersedes ${priorActive.label} (${priorActive.id}), active sequence ${priorActive.activation.sequence}.`))
        : null;
      const activate = h('button', { type: 'submit', class: 'button' }, 'Explicitly activate this version');
      const form = h('form', { class: 'pp-form', onsubmit: async (event) => {
        event.preventDefault();
        if (!review.checked) { review.focus(); return; }
        const correction = priorActive ? $(`correction-${item.id}`) : null;
        if (priorActive && !correction.checked) { correction.focus(); return; }
        activate.disabled = true;
        setStatus('Activating the exact tested content hash…');
        const body = { contentHash: item.contentHash };
        if (priorActive) body.supersedesPolicyId = priorActive.id;
        try {
          await api(`/api/admin/program-policies/${encodeURIComponent(item.id)}/activate`, { method: 'POST', body });
          await loadPolicies();
          setStatus('Policy activated. The prior version remains in the supersession history.');
        } catch (error) {
          activate.disabled = false;
          report(testTarget, 'error', 'Activation did not complete', error.message);
          setStatus(error.message, true);
        }
      } }, correctionReview,
      h('label', { class: 'check', for: review.id }, review, h('span', {}, 'I reviewed the primary citation, source scope, effective dates, test results, proof, and manual requirements. This is human review, not legal approval.')),
      activate);
      controls.push(form);
    }
  }
  const supersededPolicy = policies.find((policy) => policy.id === item.activation?.supersedesPolicyId);
  const supersedingVersions = policies.filter((policy) => policy.activation?.supersedesPolicyId === item.id)
    .sort((a, b) => Number(b.activation?.sequence || 0) - Number(a.activation?.sequence || 0));
  return h('article', { class: 'pp-version' },
    h('div', { class: 'pp-version-head' }, h('h3', {}, item.label || 'Policy version'), h('span', { class: 'pp-status-chip', 'data-status': item.status }, item.status || 'status unavailable')),
    h('p', {}, `${item.packageId} · ${pkg?.programCode || 'Source unavailable'} · ${pkg?.jurisdictionCode || 'Jurisdiction unavailable'}`),
    h('p', {}, `Effective ${item.effectiveFrom || 'date unavailable'} through ${dateLabel(item.effectiveTo)} · Created ${item.createdAt ? new Date(item.createdAt).toLocaleString() : 'time unavailable'}`),
    h('p', { class: 'pp-muted' }, `Staged by ${actorLabel(item.stagedBy)}.`),
    h('p', {}, `Source citation: ${item.citation || 'Not supplied'}`),
    h('p', {}, `Reason: ${item.note || 'Not supplied'}`),
    h('p', { class: 'pp-muted' }, `Package hash: ${item.packageHash || 'Not supplied'} · Content hash: ${item.contentHash || 'Not supplied'}`),
    !current ? h('p', { class: 'message message-warning' }, 'The exact source package is no longer current or available. This version remains visible for history, but cannot be tested or activated.') : null,
    h('details', { class: 'pp-evidence' }, h('summary', {}, 'Exact policy parameters'),
      h('pre', {}, JSON.stringify(item.parameters || {}, null, 2))),
    h('details', { class: 'pp-evidence' }, h('summary', {}, 'Activation and retained supersession history'),
      item.activation ? h('p', {}, `Activated by ${actorLabel(item.activation.actor)} · sequence ${item.activation.sequence ?? 'not supplied'}${supersededPolicy ? ` · explicitly supersedes ${supersededPolicy.label} (${supersededPolicy.id})` : item.activation.supersedesPolicyId ? ` · supersedes policy ${item.activation.supersedesPolicyId}` : ''}.`)
        : h('p', {}, 'This version has not been activated.'),
      supersedingVersions.length ? h('div', {}, h('strong', {}, 'Later same-date corrections'),
        supersedingVersions.map((policy) => h('p', {}, `${policy.label || policy.id} · activation sequence ${policy.activation?.sequence ?? 'not supplied'} · prior version retained.`)))
        : null),
    item.tests?.map(renderTest),
    ...controls,
    testTarget);
}

async function loadPolicies() {
  policyList.setAttribute('aria-busy', 'true');
  try {
    const result = await api('/api/program-cases/policies');
    policies = Array.isArray(result?.policies) ? result.policies : [];
    policyList.replaceChildren(...(policies.length ? policies.map(renderPolicy) : [h('div', { class: 'pp-empty' },
      'No program policy versions have been staged for this agency. Stage a source-backed version to begin.')]));
    policyList.setAttribute('aria-busy', 'false');
  } catch (error) {
    policyList.replaceChildren(h('div', { class: 'message message-error', role: 'alert' }, h('strong', {}, 'Policy versions could not be loaded'),
      h('p', {}, error.message), h('button', { class: 'button button-secondary', type: 'button', onclick: loadPolicies }, 'Retry')));
    policyList.setAttribute('aria-busy', 'false');
  }
}

async function load() {
  try {
    session = await requireStaff();
    applyAgencyBranding(session, { pageLabel: 'Program policy' });
    const agency = session.agencyName || session.agency?.name;
    $('staff-name').textContent = session.user?.name || session.user?.email || '';
    wireSignOut($('sign-out'));
    if (!isAdmin()) {
      $('stage-form').hidden = true;
      setStatus('Administrator access is required to stage, test, or activate policy versions. Staff may inspect policy history below.');
    } else {
      mountProgramReferenceCoverage($('reference-coverage'), $('reference-coverage-content'));
    }
    const [catalogResponse, referenceAccess] = await Promise.all([
      api('/api/program-cases/catalog'),
      api('/api/program-references').catch(() => null),
    ]);
    if (referenceAccess?.canPublish) {
      $('reference-publication').hidden = false;
      mountReferencePublication($('reference-publication-content'), referencePublication);
      if (isAdmin()) {
        $('agency-policy-publishers').hidden = false;
        mountReferencePublishers($('agency-policy-publishers-content'), referencePublication);
      } else {
        setStatus('Your agency has granted you reviewed table publishing. Other policy versions still require an administrator.');
      }
    }
    mountProgramReferenceSuggestions($('reference-suggestions'), $('reference-suggestions-content'),
      isAdmin() || referenceAccess?.canPublish ? $('reference-suggestions-queue') : null, $('my-coverage-gap-reports-content'));
    catalog = catalogResponse || { packages: [] };
    renderCatalog();
    await loadPolicies();
  } catch (error) {
    setStatus(error.message || 'Policy controls are unavailable. Try again.', true);
    policyList.replaceChildren(h('div', { class: 'message message-error', role: 'alert' },
      h('strong', {}, 'Policy controls unavailable'), h('p', {}, error.message),
      h('button', { class: 'button button-secondary', type: 'button', onclick: load }, 'Retry')));
  }
}

packageSelect.addEventListener('change', renderSelectedSource);
$('stage-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const pkg = selectedPackage();
  if (!pkg || !packageCurrent(pkg) || !isAdmin()) return;
  const parameters = {};
  for (const definition of parameterDefinitions(pkg)) {
    const input = $(`parameter-${definition.name.replace(/[^a-zA-Z0-9_-]/g, '-')}`);
    if (!input?.value) { input?.focus(); return; }
    parameters[definition.name] = definition.type === 'Bool' ? input.value === 'true'
      : definition.type === 'Int' ? Number(input.value) : input.value;
  }
  const from = $('effective-from').value;
  const to = $('effective-to').value || null;
  if (to && to < from) { $('effective-to').focus(); report($('stage-feedback'), 'error', 'Date range is invalid', 'Effective through must be the same date or later than effective from.'); return; }
  const button = $('stage-button');
  button.disabled = true;
  setStatus('Staging a new immutable version…');
  try {
    const item = await api('/api/admin/program-policies', { method: 'POST', body: {
      packageId: pkg.id, label: $('policy-label').value.trim(), effectiveFrom: from, effectiveTo: to,
      parameters, citation: $('citation').value.trim(), note: $('stage-reason').value.trim(),
    } });
    report($('stage-feedback'), 'success', 'Policy version staged', `${item.label} is saved as ${item.status}. A passing test and explicit human activation are still required.`);
    $('stage-form').reset();
    renderSelectedSource();
    await loadPolicies();
    setStatus('Version staged. Review its exact hash, test evidence, and source before activation.');
  } catch (error) {
    report($('stage-feedback'), 'error', 'Policy version was not staged', error.message);
    setStatus(error.message, true);
  } finally { button.disabled = false; }
});

load();
