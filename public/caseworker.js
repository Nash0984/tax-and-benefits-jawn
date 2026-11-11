import { api, ApiError, applyAgencyBranding, chevron, dollars, formatDate, formatDateTime, h, requireStaff, wireSignOut } from './shared.js';
import { codeDeliverySection } from './codeDelivery.js';

const STATUS_LABELS = {
  awaiting_applicant: ['Waiting on applicant', 'chip-waiting'],
  needs_confirmation: ['Needs your check', 'chip-check'],
  ready: ['Ready to decide', 'chip-ready'],
  decided: ['Decided', 'chip-done'],
  with_supervisor: ['With supervisor', 'chip-hold'],
};

const state = { cases: [], selectedId: null, detail: null, notice: null, decisionKey: null };

const queueList = document.getElementById('queue-list');
const queueSummary = document.getElementById('queue-summary');
const detailRoot = document.getElementById('detail');

const chip = (status) => {
  const [label, className] = STATUS_LABELS[status];
  return h('span', { class: `chip ${className}` }, label);
};

function newDecisionKey() {
  return crypto.randomUUID();
}

function showNotice(kind, title, text) {
  state.notice = { kind, title, text };
}

async function run(action) {
  try {
    await action();
  } catch (error) {
    if (error instanceof ApiError) {
      showNotice('error', 'That did not work', error.message);
      if (error.details?.calculated !== undefined || error.status === 409) await refresh({ keepNotice: true });
    } else {
      throw error;
    }
  }
  renderAll();
}

async function refresh({ keepNotice = false } = {}) {
  const selectedId = state.selectedId;
  const [{ cases }, detail] = await Promise.all([
    api('/api/cases'),
    selectedId ? api(`/api/cases/${selectedId}`) : Promise.resolve(null),
  ]);
  if (selectedId !== state.selectedId) return;
  state.cases = cases;
  state.detail = detail;
  if (!keepNotice) state.notice = null;
}

async function select(id) {
  state.selectedId = id;
  state.detail = null;
  renderDetail();
  state.notice = null;
  state.decisionKey = newDecisionKey();
  history.replaceState(null, '', `#case-${id}`);
  await run(() => refresh());
}

function renderQueue() {
  const waiting = state.cases.filter((item) => item.status === 'needs_confirmation').length;
  const ready = state.cases.filter((item) => item.status === 'ready').length;
  queueSummary.textContent = `${ready} ready to decide, ${waiting} need your check`;
  queueList.replaceChildren(
    ...state.cases.map((item) =>
      h(
        'button',
        {
          type: 'button',
          class: 'queue-row',
          'aria-current': item.id === state.selectedId ? 'true' : 'false',
          onclick: () => select(item.id),
        },
        h(
          'span',
          {},
          h('span', { class: 'queue-row-name' }, item.householdName),
          h('span', { class: 'queue-row-meta' }, `Application ${item.applicationNumber}`),
          h('span', { class: 'queue-row-meta' }, `Due ${formatDate(item.dueOn)}`),
        ),
        chip(item.status),
      ),
    ),
  );
}

function compareBox(detail) {
  const { income } = detail;
  const sourceLabel = income.source === 'employer_record' ? 'Employer record shows' : 'Pay statement shows';
  const rows = [h('div', { class: 'box-row' }, h('span', { class: 'label' }, 'Applicant reported'), h('span', { class: 'value' }, `${dollars(detail.reportedMonthlyIncome)} per month`))];
  rows.push(
    h(
      'div',
      { class: 'box-row' },
      h('span', { class: 'label' }, sourceLabel),
      h('span', { class: 'value' }, income.foundMonthly === null ? 'Not entered yet' : `${dollars(income.foundMonthly)} per month`),
    ),
  );
  return h('div', { class: 'box' }, ...rows);
}

function incomeSection(detail) {
  const { income } = detail;
  const section = h('section', { class: 'section', 'aria-labelledby': 'income-heading' }, h('h2', { id: 'income-heading' }, '1. Income on file'));

  if (!income) {
    section.append(
      h(
        'div',
        { class: 'message message-info' },
        h('strong', {}, 'Waiting on the applicant to send income'),
        h('p', {}, `The applicant reported ${dollars(detail.reportedMonthlyIncome)} per month on the application.`),
        h('p', {}, h('a', { href: `/apply.html?application=${detail.applicationNumber}` }, 'Open the applicant page for this application')),
      ),
    );
    return section;
  }

  const sourceName = income.source === 'employer_record' ? 'Employer payroll record' : 'Pay statement from the applicant';
  const sourceText =
    income.source === 'employer_record'
      ? `Received through the applicant's instant income check${income.employerName ? ` from ${income.employerName}` : ''}.`
      : 'Uploaded by the applicant. Read it and enter the amount it shows.';
  section.append(h('div', { class: 'box' }, h('div', { class: 'box-title' }, h('strong', {}, sourceName), h('span', {}, sourceText))));

  if (income.source === 'pay_statement') {
    const list = detail.documents.length
      ? h(
          'ul',
          { class: 'file-list' },
          ...detail.documents.map((document) =>
            h(
              'li',
              {},
              h('a', { href: `/api/documents/${document.id}`, target: '_blank', rel: 'noopener' }, document.name),
              h('span', {}, `${Math.max(1, Math.round(document.sizeBytes / 1024))} KB`),
            ),
          ),
        )
      : h('p', { class: 'section-note' }, 'No file is attached to this sample case.');
    section.append(list);
  }

  section.append(compareBox(detail));

  if (detail.status === 'needs_confirmation') {
    const input = h('input', { class: 'input', id: 'statement-amount', type: 'number', inputmode: 'numeric', min: '0', step: '1', required: true });
    section.append(
      h(
        'form',
        {
          class: 'message message-warning',
          onsubmit: (event) => {
            event.preventDefault();
            run(async () => {
              state.detail = await api(`/api/cases/${detail.id}/income/confirm`, { method: 'POST', body: { amount: Number(input.value) } });
              await refresh();
              showNotice('success', 'Income confirmed', 'The calculation is ready below.');
            });
          },
        },
        h('div', { class: 'field' }, h('label', { for: 'statement-amount' }, 'Monthly amount on the pay statement'), input, h('span', { class: 'hint' }, 'Whole dollars, before taxes.')),
        h('div', { class: 'button-row' }, h('button', { class: 'button', type: 'submit' }, 'Confirm income')),
      ),
    );
  } else if (income.confirmedAt) {
    const differs = income.foundMonthly !== detail.reportedMonthlyIncome;
    if (differs) {
      section.append(
        h(
          'div',
          { class: 'message message-warning', role: 'status' },
          h('strong', {}, `The amounts differ by ${dollars(Math.abs(income.foundMonthly - detail.reportedMonthlyIncome))}.`),
          h('p', {}, 'The calculation uses the confirmed amount. Ask the applicant about the difference if it matters for this case.'),
        ),
      );
    }
    section.append(h('div', { class: 'message message-success' }, `Income confirmed by ${income.confirmedBy}.`));
  }
  return section;
}

function householdSection(detail) {
  const locked = detail.status === 'decided';
  const { household } = detail;
  const number = (id, label, value, hint) => {
    const input = h('input', { class: 'input', id, name: id, type: 'number', inputmode: 'numeric', min: '0', step: '1', value, disabled: locked });
    return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
  };
  const toggle = (id, label, checked) =>
    h('label', { class: 'check' }, h('input', { type: 'checkbox', id, name: id, checked, disabled: locked }), label);
  const form = h(
    'form',
    {
      onsubmit: (event) => {
        event.preventDefault();
        const data = new FormData(form);
        const body = {
          size: Number(data.get('size')),
          hasElderlyOrDisabledMember: data.get('hasElderlyOrDisabledMember') === 'on',
          categoricallyEligible: data.get('categoricallyEligible') === 'on',
          unearnedIncome: Number(data.get('unearnedIncome')),
          shelterCosts: Number(data.get('shelterCosts')),
          dependentCare: Number(data.get('dependentCare')),
          medicalExpenses: Number(data.get('medicalExpenses')),
        };
        run(async () => {
          await api(`/api/cases/${detail.id}/household`, { method: 'PATCH', body });
          state.decisionKey = newDecisionKey();
          await refresh();
          showNotice('success', 'Household saved', 'The calculation was updated.');
        });
      },
    },
    h(
      'div',
      { class: 'form-grid' },
      number('size', 'Household size', household.size),
      number('unearnedIncome', 'Other monthly income', household.unearnedIncome, 'Benefits, support, other income'),
      number('shelterCosts', 'Monthly shelter costs', household.shelterCosts, 'Rent or mortgage plus utilities'),
      number('dependentCare', 'Dependent care costs', household.dependentCare),
      number('medicalExpenses', 'Medical costs', household.medicalExpenses, 'Counted for elderly or disabled members'),
    ),
    h('div', { class: 'toggle-row' }, toggle('hasElderlyOrDisabledMember', 'Has an elderly or disabled member', household.hasElderlyOrDisabledMember), toggle('categoricallyEligible', 'Categorically eligible', household.categoricallyEligible)),
    h('div', { class: 'button-row' }, h('button', { class: 'button button-secondary', type: 'submit', disabled: locked }, 'Save household'), locked ? h('span', { class: 'section-note' }, 'Reopen the case to change the household.') : null),
  );
  const facts = [`Household of ${household.size}`];
  if (household.unearnedIncome) facts.push(`other income ${dollars(household.unearnedIncome)}`);
  if (household.shelterCosts) facts.push(`shelter costs ${dollars(household.shelterCosts)}`);
  if (household.dependentCare) facts.push(`dependent care ${dollars(household.dependentCare)}`);
  if (household.medicalExpenses) facts.push(`medical costs ${dollars(household.medicalExpenses)}`);
  if (household.hasElderlyOrDisabledMember) facts.push('elderly or disabled member');
  if (household.categoricallyEligible) facts.push('categorically eligible');
  return h(
    'section',
    { class: 'section', 'aria-labelledby': 'household-heading' },
    h('h2', { id: 'household-heading' }, 'Household facts'),
    h(
      'details',
      { class: 'disclosure' },
      h('summary', {}, `${facts.join(', ')}. Edit`),
      h('div', { class: 'disclosure-body' }, h('p', { class: 'section-note' }, 'The calculation covers earned and other income, the standard, medical, dependent care and shelter deductions. It does not cover homeless shelter, child support, utility allowance or destitute household rules.'), form),
    ),
  );
}

function calculationSection(detail) {
  if (detail.calculationProblem) {
    return h('section', { class: 'section' }, h('div', { class: 'message message-error', role: 'alert' }, h('strong', {}, 'No rules for this date'), h('p', {}, detail.calculationProblem)));
  }
  if (!detail.calculation) return null;
  const calculation = detail.calculation;
  return h(
    'section',
    { class: 'section', 'aria-labelledby': 'calculation-heading' },
    h('h2', { id: 'calculation-heading' }, '2. How the benefit is calculated'),
    h('p', { class: 'section-note' }, `Rules: ${calculation.ruleSetId}. Open a step to see its rule.`),
    h(
      'div',
      { class: 'steps' },
      ...calculation.steps.map((step) =>
        h(
          'details',
          { class: 'step' },
          h('summary', {}, h('span', { class: 'step-number' }, step.number), h('span', { class: 'step-title' }, step.title), h('span', { class: 'step-result' }, step.result), chevron()),
          h('div', { class: 'step-body' }, h('div', {}, step.rule), h('div', {}, step.calculation), h('div', { class: 'step-cite' }, step.cite)),
        ),
      ),
    ),
  );
}

function historySection(detail) {
  return h(
    'section',
    { class: 'section', 'aria-labelledby': 'history-heading' },
    h('h2', { id: 'history-heading' }, 'Case history'),
    h(
      'ol',
      { class: 'history box' },
      ...detail.history.map((entry) => h('li', {}, h('time', { datetime: entry.at }, formatDateTime(entry.at)), h('span', {}, `${entry.actor}: ${entry.summary}`))),
    ),
  );
}

function disclosureForm(summaryText, label, buttonText, onSubmit) {
  const textarea = h('textarea', { class: 'input', required: true, minlength: '5', maxlength: '500', id: `reason-${buttonText.replace(/\W+/g, '-').toLowerCase()}` });
  return h(
    'details',
    { class: 'disclosure' },
    h('summary', {}, summaryText),
    h(
      'form',
      {
        onsubmit: (event) => {
          event.preventDefault();
          onSubmit(textarea.value);
        },
      },
      h('div', { class: 'field' }, h('label', { for: textarea.id }, label), textarea),
      h('div', { class: 'button-row' }, h('button', { class: 'button button-secondary', type: 'submit' }, buttonText)),
    ),
  );
}

function decisionBar(detail) {
  const { calculation } = detail;
  const bar = h('section', { class: 'decision', 'aria-labelledby': 'decision-heading' }, h('h2', { id: 'decision-heading' }, '3. Decision'));
  if (state.notice) {
    bar.append(
      h(
        'div',
        { class: `message message-${state.notice.kind}`, role: state.notice.kind === 'error' ? 'alert' : 'status' },
        h('strong', {}, state.notice.title),
        h('p', {}, state.notice.text),
      ),
    );
  }

  if (detail.status === 'with_supervisor') {
    bar.append(
      h('div', { class: 'message message-info' }, h('strong', {}, 'Sent to a supervisor'), h('p', {}, detail.escalation?.reason ?? '')),
      h('div', { class: 'button-row' }, h('button', { class: 'button', type: 'button', onclick: () => run(async () => { await api(`/api/cases/${detail.id}/release`, { method: 'POST' }); await refresh(); }) }, 'Return to caseworker')),
    );
    return bar;
  }

  if (detail.status === 'decided') {
    const nextCase = state.cases.find((item) => item.id !== detail.id && (item.status === 'ready' || item.status === 'needs_confirmation'));
    bar.append(
      h(
        'div',
        { class: 'message message-success' },
        h('strong', {}, detail.decision.action === 'approve' ? `Approved: ${dollars(detail.decision.amount)} per month` : 'Denied'),
        h('p', {}, 'The calculation, the rules used and the income source are saved in the case file.'),
      ),
      h(
        'div',
        { class: 'button-row' },
        nextCase ? h('button', { class: 'button', type: 'button', onclick: () => select(nextCase.id) }, 'Go to next case') : null,
      ),
      disclosureForm('Reopen case', 'Reason for reopening', 'Reopen case', (reason) =>
        run(async () => {
          await api(`/api/cases/${detail.id}/reopen`, { method: 'POST', body: { reason } });
          state.decisionKey = newDecisionKey();
          await refresh();
        }),
      ),
    );
    return bar;
  }

  const escalateForm = disclosureForm('Send to supervisor', 'Why does this case need a supervisor?', 'Send to supervisor', (reason) =>
    run(async () => {
      await api(`/api/cases/${detail.id}/escalate`, { method: 'POST', body: { reason } });
      await refresh();
    }),
  );

  if (!calculation) {
    bar.append(h('p', { class: 'section-note' }, detail.status === 'needs_confirmation' ? 'Confirm the income to see the benefit.' : 'The decision opens when income is on file.'));
    if (detail.status === 'needs_confirmation') bar.append(escalateForm);
    return bar;
  }

  const amountInput = h('input', { class: 'input', id: 'amount', type: 'number', inputmode: 'numeric', min: '0', step: '1', value: calculation.benefit });
  const row = h('form', { class: 'decision-row', onsubmit: submitDecision });
  if (calculation.eligible) {
    row.append(
      h('div', { class: 'field' }, h('div', { class: 'label' }, h('strong', {}, 'Calculated benefit')), h('div', { class: 'benefit-figure' }, dollars(calculation.benefit), ' ', h('small', {}, 'per month'))),
      h('div', { class: 'field' }, h('label', { for: 'amount' }, 'Amount to approve'), amountInput),
      h('button', { class: 'button', type: 'submit' }, 'Approve and save'),
    );
  } else {
    bar.append(h('div', { class: 'message message-info' }, h('strong', {}, 'No benefit under the rules'), h('p', {}, calculation.reason)));
    row.append(h('button', { class: 'button', type: 'submit' }, 'Deny and save'));
  }
  bar.append(row, escalateForm);
  return bar;

  function submitDecision(event) {
    event.preventDefault();
    run(async () => {
      const key = state.decisionKey ?? newDecisionKey();
      state.decisionKey = key;
      await api(`/api/cases/${detail.id}/decision`, {
        method: 'POST',
        headers: { 'idempotency-key': key },
        body: calculation.eligible ? { action: 'approve', amount: Number(amountInput.value) } : { action: 'deny' },
      });
      state.decisionKey = newDecisionKey();
      state.notice = null;
      await refresh();
    });
  }
}

function applicantAccessSection(detail) {
  const confirmation = h('input', { type: 'checkbox' });
  const output = h('div', { role: 'status', 'aria-live': 'polite' });
  const issue = h('button', { type: 'button', class: 'button button-secondary', disabled: true }, 'Issue new access code');
  confirmation.addEventListener('change', () => { issue.disabled = !confirmation.checked; });
  issue.addEventListener('click', async () => {
    issue.disabled = true;
    try {
      const result = await api(`/api/cases/${detail.id}/applicant-access`, { method: 'POST', body: {} });
      output.replaceChildren(
        h('p', {}, 'Give this code to the verified applicant through an approved channel. It is shown here only once.'),
        h('p', {}, h('strong', {}, result.code)),
        h('p', {}, `Expires ${formatDateTime(result.expiresAt)}. Earlier codes and sessions have been cancelled.`),
      );
      confirmation.checked = false;
    } catch (error) {
      output.replaceChildren(h('p', { role: 'alert' }, error.message));
      issue.disabled = !confirmation.checked;
    }
  });
  const revoke = h('button', { type: 'button', class: 'button button-secondary' }, 'Revoke applicant access');
  revoke.addEventListener('click', async () => {
    revoke.disabled = true;
    try {
      await api(`/api/cases/${detail.id}/applicant-access/revoke`, { method: 'POST', body: {} });
      output.replaceChildren(h('p', {}, 'Access revoked. All applicant codes and sessions for this case have ended.'));
    } catch (error) {
      output.replaceChildren(h('p', { role: 'alert' }, error.message));
    } finally {
      revoke.disabled = false;
    }
  });
  return h('section', { class: 'section' },
    h('h2', {}, 'Applicant access'),
    h('p', {}, 'Issue a one-time code after verifying the applicant’s identity. Replacing a code or revoking access immediately ends existing applicant sessions for this case.'),
    h('label', { class: 'check' }, confirmation, 'I verified this applicant’s identity using the agency’s process.'),
    h('div', { class: 'button-row' }, issue, revoke),
    output,
  );
}

function renderDetail() {
  const detail = state.detail;
  if (!detail) {
    detailRoot.replaceChildren(h('p', { class: 'section-note', role: 'status' }, state.selectedId ? 'Loading case…' : 'Choose a case from the list.'));
    return;
  }
  detailRoot.replaceChildren(
    h(
      'div',
      { class: 'detail-head' },
      h('div', {}, h('h1', {}, detail.householdName), h('p', {}, `SNAP application ${detail.applicationNumber}, household of ${detail.household.size}, applied ${formatDate(detail.appliedOn)}, due ${formatDate(detail.dueOn)}`)),
      chip(detail.status),
    ),
    applicantAccessSection(detail),
    codeDeliverySection(detail.id),
    incomeSection(detail),
    householdSection(detail),
    calculationSection(detail),
    historySection(detail),
    detail.calculation || detail.status === 'needs_confirmation' || detail.status === 'with_supervisor' ? decisionBar(detail) : null,
    h('p', { class: 'footnote' }, 'Sample data. Figures come from the FNS cost-of-living memos listed in the rule files.'),
  );
}

function renderAll() {
  renderQueue();
  renderDetail();
}

document.getElementById('verify-audit').addEventListener('click', async () => {
  const status = document.getElementById('audit-status');
  try {
    const result = await api('/api/audit/verify');
    status.textContent = result.ok ? `Audit log intact: ${result.checked} entries, chain head ${result.head ? result.head.slice(0, 12) : 'none'}` : `Audit log BROKEN at entry ${result.firstBadSequence}`;
  } catch (error) {
    status.textContent = error.message;
  }
});

const session = await requireStaff();
applyAgencyBranding(session);
wireSignOut(document.getElementById('sign-out'));
document.getElementById('agency-title').textContent = `${session.agencyName} Case Manager`;
document.getElementById('caseworker-name').textContent = `${session.user.displayName}${session.user.isOwner ? ' · Agency owner' : ''}`;
document.getElementById('staff-management-link').hidden = !(session.user.isOwner || session.user.role === 'admin');
document.getElementById('ai-provider-settings-link').hidden = session.user.role !== 'admin';
document.title = `${session.agencyName} Case Manager`;

const fromHash = /^#case-(\d+)$/.exec(location.hash);
await run(async () => {
  const { cases } = await api('/api/cases');
  state.cases = cases;
  state.selectedId = fromHash ? Number(fromHash[1]) : (cases.find((item) => item.status === 'ready' || item.status === 'needs_confirmation') ?? cases[0])?.id ?? null;
  state.decisionKey = newDecisionKey();
  await refresh();
});
