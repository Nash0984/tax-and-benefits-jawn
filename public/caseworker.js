import { api, ApiError, applyAgencyBranding, chevron, dollars, formatDate, formatDateTime, h, requireStaff, wireSignOut } from './shared.js';
import { foldList, foldRow } from './folds.js';
import { installWorkspaceDestinations } from './workspaceNavigation.js';
import { codeDeliverySection } from './codeDelivery.js';
import { aiAssistanceLabel, differentRuleResult, evidenceHelp, originalRuleResult, ruleCheckStatus, ruleEvidenceGuideLink } from './evidence-help.js';

const STATUS_LABELS = {
  awaiting_applicant: ['Waiting on applicant', 'chip-waiting'],
  needs_confirmation: ['Needs your check', 'chip-check'],
  ready: ['Ready to decide', 'chip-ready'],
  decided: ['Decided', 'chip-done'],
  with_supervisor: ['With supervisor', 'chip-hold'],
};

const state = { cases: [], selectedId: null, detail: null, documentAccessHistory: [], canReviewDocumentAccess: false, notice: null, decisionKey: null };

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
  if (state.busy) return;
  state.busy = true;
  detailRoot.setAttribute('aria-busy', 'true');
  try {
    await action();
  } catch (error) {
    if (error instanceof ApiError) {
      showNotice('error', 'That did not work', error.message);
      if (error.details?.calculated !== undefined || error.details?.rulesEvaluation || error.status === 409) {
        try { await refresh({ keepNotice: true }); } catch { /* Keep the original actionable error. */ }
      } else {
        renderNotice();
        return; // Keep the user's entered facts so they can correct and retry.
      }
    } else {
      showNotice('error', 'Could not complete this action', 'Try again. Your saved case has not been replaced.');
      renderNotice();
      return;
    }
  } finally {
    state.busy = false;
    detailRoot.setAttribute('aria-busy', 'false');
  }
  renderAll();
}

async function refresh({ keepNotice = false } = {}) {
  const selectedId = state.selectedId;
  const [{ cases }, detail, documentAccess] = await Promise.all([
    api('/api/cases'),
    selectedId ? api(`/api/cases/${selectedId}`) : Promise.resolve(null),
    selectedId && state.canReviewDocumentAccess
      ? api(`/api/cases/${selectedId}/document-access`)
      : Promise.resolve(null),
  ]);
  if (selectedId !== state.selectedId) return;
  state.cases = cases;
  state.detail = detail;
  state.documentAccessHistory = documentAccess?.history ?? [];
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
  queueSummary.textContent = `${ready} ready to decide. ${waiting} to check.`;
  queueList.replaceChildren(
    ...(state.cases.length === 0 ? [h('p', { class: 'section-note', role: 'status' }, 'No cases to review.')] : []),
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
          h('span', { class: 'queue-row-meta' }, `${item.applicationNumber}, due ${formatDate(item.dueOn)}`),
        ),
        chip(item.status),
      ),
    ),
  );
}

function compareBox(detail) {
  const { income } = detail;
  const sourceLabel = income.source === 'employer_record' ? 'Employer record' : 'Pay statement';
  const rows = [h('div', { class: 'box-row' }, h('span', { class: 'label' }, 'Applicant reported'), h('span', { class: 'value' }, `${dollars(detail.reportedMonthlyIncome)} a month`))];
  rows.push(
    h(
      'div',
      { class: 'box-row' },
      h('span', { class: 'label' }, sourceLabel),
      h('span', { class: 'value' }, income.foundMonthly === null ? 'Not entered yet' : `${dollars(income.foundMonthly)} a month`),
    ),
  );
  return h('div', { class: 'compare' }, ...rows);
}

function incomeVerificationPanel(detail) {
  const verification = detail.incomeVerification;
  if (!verification) return null;
  const title = verification.status === 'verified'
    ? 'The amounts match'
    : verification.status === 'conflict'
      ? 'The amounts are different'
      : 'Needs your check';
  const message = verification.reasonCode === 'document_extraction_not_configured'
    ? 'Read the file, then enter the monthly amount and dates below.'
    : verification.extractionStatus === 'candidate'
      ? 'AI suggested the amounts below. Check each one against the file before you confirm.'
    : verification.status === 'verified'
      ? 'The proof matches what the applicant reported.'
      : verification.status === 'conflict'
        ? 'Explain the difference before you decide the case.'
        : 'The proof is incomplete or not confirmed yet.';
  const evidence = verification.evidence ?? {};
  const rows = [
    ['Program', verification.program],
    ['Source', verification.sourceAdapterId ?? 'Not connected'],
    ['Source record', verification.sourceRecordId ?? 'Not available'],
    ['Income period', evidence.periodStart && evidence.periodEnd ? `${evidence.periodStart} to ${evidence.periodEnd}` : 'Not recorded'],
    ['How it was turned into a monthly amount', evidence.normalizationMethod ?? 'Not applied'],
    ['Rule for the monthly amount', evidence.normalizationCitation ?? 'None used'],
    ['Rule version', verification.ruleVersion],
    ['AI reading of the document', evidence.aiActionId ?? 'Not used'],
    ['Rule check', evidence.rulesEvaluation?.id ?? 'Not recorded'],
    ['AI help with rules', evidence.rulesEvaluation?.llmStatus ?? 'Not recorded'],
    ['Consent', verification.consentId ? 'Recorded' : 'Not recorded'],
  ];
  const checkLabels = {
    program_scope: 'Program is SNAP',
    source_provenance: 'The source is recorded',
    normalized_monthly_amount: 'Monthly amount is valid',
    pay_period: 'Income period is valid',
    reported_amount_match: 'Amount matches applicant report',
    document_present: 'Document is present',
    income_extractor: 'AI document reading is connected',
    human_confirmation: 'A caseworker confirmed the income',
    candidate_facts_present: 'Suggested amounts are present',
    unique_period_evidence: 'No pay period is counted twice',
    consistent_period_amounts: 'Amounts for the same period agree',
    known_pay_frequency: 'Pay frequency is known',
  };
  const extraction = verification.evidence?.extraction ?? verification.evidence?.priorExtraction;
  const candidates = extraction?.candidate?.items ?? [];
  const hasWeeklyConversionCandidate = candidates.some((candidate) => ['weekly', 'biweekly'].includes(candidate.payFrequency));
  const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  // The server converts each suggestion to a monthly figure; it stays unconfirmed until the caseworker confirms an amount.
  const monthlyNote = (figure) => (figure?.status === 'converted'
    ? ` · about ${usd.format(figure.monthlyWholeDollars)} a month (${figure.citation}), not confirmed`
    : figure ? ' · monthly amount unknown' : '');
  const candidateCards = candidates.map((candidate, index) => h(
    'div',
    { class: 'box-row' },
    h('span', { class: 'label' }, `Document ${candidate.documentIndex + 1}, page ${candidate.pageNumber}`),
    h('span', { class: 'value' }, `${usd.format(candidate.grossPayCents / 100)} gross · ${candidate.payFrequency} · ${candidate.payPeriodStart} to ${candidate.payPeriodEnd} · ${Math.round(candidate.confidence * 100)}% confidence${monthlyNote(extraction.monthlyEquivalents?.[index])}`),
  ));
  const recordLinks = [
    evidence.rulesEvaluation?.id ? h('p', {}, h('a', {
      class: 'text-link', href: `/api/cases/${detail.id}/rules-evaluations/${evidence.rulesEvaluation.id}`,
      target: '_blank', rel: 'noopener',
    }, 'Open the saved income rule check (data file)')) : '',
    evidence.aiActionId ? h('p', {}, h('a', {
      class: 'text-link', href: `/api/cases/${detail.id}/income-ai-actions/${evidence.aiActionId}`,
      target: '_blank', rel: 'noopener',
    }, 'Open the saved AI reading (data file)')) : '',
  ];
  return h(
    'div',
    { class: `message ${verification.status === 'verified' ? 'message-success' : verification.status === 'conflict' ? 'message-warning' : 'message-info'}` },
    h('strong', {}, title),
    h('p', {}, message),
    candidates.length
      ? h('div', { class: 'box extraction-candidates' },
        h('div', { class: 'box-title' }, h('strong', {}, 'AI suggestions, not verified'), h('span', {}, `From ${extraction.providerId}`)),
        ...candidateCards,
      )
      : null,
    hasWeeklyConversionCandidate
      ? h('p', { class: 'section-note' },
        h('a', {
          href: 'https://www.ecfr.gov/current/title-7/section-273.10',
          target: '_blank',
          rel: 'noopener noreferrer',
        }, '7 CFR 273.10(c)(2)(i)'),
        ' multiplies weekly pay by 4.3 and every-two-weeks pay by 2.15. Your agency may use another method.',
      )
      : null,
    foldRow('What was checked', { value: `${verification.checks.filter((check) => check.passed).length} of ${verification.checks.length} passed` },
      h('ul', { class: 'verification-checks' }, ...verification.checks.map((check) =>
        h('li', {}, `${check.passed ? 'Passed' : 'Needs review'}: ${checkLabels[check.id] ?? check.id}`),
      )),
      h('dl', { class: 'verification-facts' }, ...rows.flatMap(([label, value]) => [
        h('dt', {}, label),
        h('dd', {}, value ?? 'Not available'),
      ])),
      ...recordLinks,
      verification.reviewedBy
        ? h('p', { class: 'section-note' }, `Reviewed by ${verification.reviewedBy} at ${formatDateTime(verification.reviewedAt)}.`)
        : null),
  );
}

function incomeSection(detail) {
  const { income } = detail;
  const section = h('section', { class: 'section', 'aria-labelledby': 'income-heading' }, h('h2', { id: 'income-heading' }, 'Income'));

  if (!income) {
    section.append(
      h(
        'div',
        { class: 'message message-info' },
        h('strong', {}, 'Waiting for the applicant to send proof of income'),
        h('p', {}, `They reported ${dollars(detail.reportedMonthlyIncome)} a month.`),
        h('p', {}, h('a', { href: `/apply.html?application=${detail.applicationNumber}` }, 'Open the applicant’s page')),
      ),
    );
    return section;
  }

  const sourceName = income.source === 'employer_record' ? 'Payroll record' : 'Applicant’s document';
  const sourceText =
    income.source === 'employer_record'
      ? `${income.employerName ? `${income.employerName}. ` : ''}Test record. No employer was contacted.`
      : 'Uploaded by the applicant.';
  section.append(compareBox(detail));
  section.append(h('p', { class: 'section-note' }, `${sourceName}. ${sourceText}`));
  if (detail.incomeVerification) section.append(incomeVerificationPanel(detail));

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
      : h('p', { class: 'section-note' }, 'No file is attached.');
    section.append(list);
  }

  if (detail.status === 'needs_confirmation') {
    const extraction = detail.incomeVerification?.evidence?.extraction ?? detail.incomeVerification?.evidence?.priorExtraction;
    const candidates = extraction?.candidate?.items ?? [];
    const singleMonthlyCandidate = candidates.length === 1
      && candidates[0].payFrequency === 'monthly'
      && candidates[0].grossPayCents % 100 === 0
      ? candidates[0]
      : null;
    // One weekly, every-two-weeks or twice-monthly suggestion starts the field at its converted monthly figure.
    const convertedFigure = candidates.length === 1 && candidates[0].payFrequency !== 'monthly'
      && extraction?.monthlyEquivalents?.[0]?.status === 'converted' ? extraction.monthlyEquivalents[0] : null;
    const suggestedAmount = singleMonthlyCandidate ? String(singleMonthlyCandidate.grossPayCents / 100)
      : convertedFigure ? String(convertedFigure.monthlyWholeDollars) : '';
    const input = h('input', {
      class: 'input',
      id: 'statement-amount',
      type: 'number',
      inputmode: 'numeric',
      min: '0',
      step: '1',
      value: suggestedAmount,
      required: true,
    });
    const periodStart = h('input', { class: 'input', id: 'statement-period-start', type: 'date', value: singleMonthlyCandidate?.payPeriodStart ?? '', required: true });
    const periodEnd = h('input', { class: 'input', id: 'statement-period-end', type: 'date', value: singleMonthlyCandidate?.payPeriodEnd ?? '', required: true });
    const attested = h('input', { id: 'income-evidence-attested', type: 'checkbox', required: true });
    const resolution = h('textarea', { class: 'input', id: 'income-resolution', maxlength: '1000',
      required: input.value !== '' && Number(input.value) !== detail.reportedMonthlyIncome });
    input.addEventListener('input', () => { resolution.required = Number(input.value) !== detail.reportedMonthlyIncome; });
    section.append(
      h(
        'form',
        {
          class: 'confirm-income',
          onsubmit: (event) => {
            event.preventDefault();
            run(async () => {
              state.detail = await api(`/api/cases/${detail.id}/income/confirm`, {
                method: 'POST',
                body: {
                  amount: Number(input.value),
                  periodStart: periodStart.value,
                  periodEnd: periodEnd.value,
                  evidenceAttested: attested.checked,
                  resolutionNote: resolution.value,
                },
              });
              await refresh();
              showNotice('success', 'Income saved', 'You can now decide the case.');
            });
          },
        },
        h('h3', {}, 'Confirm the income'),
        h('div', { class: 'form-grid' },
          h('div', { class: 'field' }, h('label', { for: 'statement-amount' }, 'Monthly income before taxes'), input, h('span', { class: 'hint' }, 'Whole dollars')),
          h('div', { class: 'field' }, h('label', { for: 'statement-period-start' }, 'First day of the pay period'), periodStart),
          h('div', { class: 'field' }, h('label', { for: 'statement-period-end' }, 'Last day of the pay period'), periodEnd),
        ),
        h('label', { class: 'check', for: 'income-evidence-attested' }, attested, 'I checked the original proof and worked out this amount under my agency’s SNAP policy.'),
        h('div', { class: 'field' }, h('label', { for: 'income-resolution' }, 'Why the amounts differ'),
          resolution, h('span', { class: 'hint' }, 'Needed only when your amount is different from the one reported.')),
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
          h('p', {}, 'The benefit uses the confirmed amount.'),
        ),
      );
    }
    section.append(h('p', { class: 'section-note' }, `Confirmed by ${income.confirmedBy}.`));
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
  return foldRow('Household', { value: facts[0].replace('Household of', 'Size') },
    facts.length > 1 ? h('p', {}, `${facts.join(', ')}.`) : null,
    form,
    h('p', { class: 'section-note' }, 'Not covered: homeless shelter, child support, utility allowance and destitute household rules.'));
}

function calculationProblem(detail) {
  if (detail.calculationProblem) {
    return h('section', { class: 'section' },
      h('div', { class: 'message message-error', role: 'alert' }, h('strong', {}, 'The benefit can’t be worked out yet'), h('p', {}, detail.calculationProblem)),
      detail.jurisdictionIncomeContext ? h('a', { href: `/jurisdiction-rules.html?date=${encodeURIComponent(detail.appliedOn)}` }, 'See the jurisdiction’s rules for this date') : null);
  }
  return null;
}

function calculationRow(detail) {
  const { calculation } = detail;
  if (!calculation) return null;
  return foldRow('How the benefit is worked out', { value: calculation.eligible ? `${dollars(calculation.benefit)} a month` : 'No benefit' },
    h('div', { class: 'steps' }, ...calculation.steps.map((step) =>
      h('details', { class: 'step' },
        h('summary', {}, h('span', { class: 'step-number' }, step.number), h('span', { class: 'step-title' }, step.title), h('span', { class: 'step-result' }, step.result), chevron()),
        h('div', { class: 'step-body' }, h('div', {}, step.rule), h('div', {}, step.calculation), h('div', { class: 'step-cite' }, step.cite)),
      ),
    )),
    h('p', { class: 'section-note' }, `Rules used: ${calculation.ruleSetId}`),
    detail.jurisdictionIncomeContext ? h('p', { class: 'section-note' }, 'This covers income rules only, not every eligibility rule. ',
      h('a', { href: `/jurisdiction-rules.html?date=${encodeURIComponent(detail.appliedOn)}` }, 'See the jurisdiction’s rules for this date')) : null,
  );
}

function ruleCheckRow(detail) {
  if (!detail.calculation) return null;
  const evaluation = detail.rulesEvaluation;
  const row = foldRow('Rule check', { value: !evaluation ? 'Not run' : evaluation.stale ? 'Out of date' : ruleCheckStatus(evaluation.status) },
    evaluation?.stale ? h('p', {}, 'The case changed after this check. Run it again.') : null,
    evaluation ? h('ul', {},
      h('li', {}, `Original rule check: ${originalRuleResult(evaluation.solverStatus)}`),
      h('li', {}, `Different-result check: ${differentRuleResult(evaluation.counterexampleStatus)}`),
      h('li', {}, `AI assistance: ${aiAssistanceLabel(evaluation.llmStatus)}`)) : null,
    evaluation?.summary ? h('div', {}, h('strong', {}, 'AI summary, for review only'), h('p', {}, evaluation.summary)) : null,
    ...(evaluation?.flags ?? []).map((flag) => h('p', { class: 'section-note' }, `AI asks you to check ${flag.ruleId}: ${flag.reasonCode}`)),
    detail.status !== 'decided' ? h('div', { class: 'button-row' },
      h('button', { class: 'button button-secondary', type: 'button', onclick: (event) => {
        event.currentTarget.disabled = true;
        run(async () => {
          state.detail = await api(`/api/cases/${detail.id}/evaluate`, { method: 'POST' });
          showNotice('success', 'Rules checked', 'The decision is still yours.');
        });
      } }, 'Check the rules')) : null,
    evidenceHelp('What does this check?', 'It checks that the saved facts and the rules fit together, then looks for any different result. It does not check that the household’s facts are true. AI can summarize the check when your agency turns it on, but it never decides benefits.'),
    evaluation ? h('p', {}, h('a', { class: 'text-link', href: `/api/cases/${detail.id}/rules-evaluations/${evaluation.id}`, target: '_blank', rel: 'noopener' }, 'Open the saved check (data file, new tab)')) : null,
    h('p', {}, ruleEvidenceGuideLink()),
  );
  row.id = 'rules-engine-status';
  return row;
}

function historySection(detail) {
  return foldRow('Case history', { value: `${detail.history.length} ${detail.history.length === 1 ? 'entry' : 'entries'}` },
    h(
      'ol',
      { class: 'history' },
      ...detail.history.map((entry) => h('li', {}, h('time', { datetime: entry.at }, formatDateTime(entry.at)), h('span', {}, `${entry.actor}: ${entry.summary}`))),
    ),
  );
}

function documentAccessSection() {
  const entries = state.documentAccessHistory.map((entry) =>
    h('li', {},
      h('time', { datetime: entry.at }, formatDateTime(entry.at)),
      h('span', {}, `${entry.staff} opened document ${entry.documentId}`),
    ),
  );
  return foldRow('Who opened the documents', { value: String(entries.length) },
    entries.length
      ? h('ol', { class: 'history' }, ...entries)
      : h('p', { class: 'section-note', role: 'status' }, 'No staff member has opened a document in this case.'),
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
  const bar = h('section', { class: 'decision', 'aria-labelledby': 'decision-heading' }, h('h2', { id: 'decision-heading' }, 'Decision'));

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
        h('strong', {}, detail.decision.action === 'approve' ? `Approved: ${dollars(detail.decision.amount)} a month` : 'Denied'),
      ),
      h(
        'div',
        { class: 'button-row' },
        nextCase ? h('button', { class: 'button', type: 'button', onclick: () => select(nextCase.id) }, 'Next case') : null,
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
    bar.append(h('p', { class: 'section-note' }, detail.status === 'needs_confirmation' ? 'Confirm the income first.' : 'You can decide once income is on file.'));
    if (detail.status === 'needs_confirmation') bar.append(escalateForm);
    return bar;
  }

  const amountInput = h('input', { class: 'input', id: 'amount', type: 'number', inputmode: 'numeric', min: '0', step: '1', value: calculation.benefit });
  const row = h('form', { class: 'decision-row', onsubmit: submitDecision });
  if (calculation.eligible) {
    row.append(
      h('div', { class: 'field' }, h('div', { class: 'label' }, 'Benefit under the rules'), h('div', { class: 'benefit-figure' }, dollars(calculation.benefit), ' ', h('small', {}, 'a month'))),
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
  const issue = h('button', { type: 'button', class: 'button button-secondary', disabled: true }, 'Make a new code');
  confirmation.addEventListener('change', () => { issue.disabled = !confirmation.checked; });
  issue.addEventListener('click', async () => {
    issue.disabled = true;
    try {
      const result = await api(`/api/cases/${detail.id}/applicant-access`, { method: 'POST', body: {} });
      output.replaceChildren(
        h('p', {}, 'Give this code to the applicant. It shows only once.'),
        h('p', {}, h('strong', {}, result.code)),
        h('p', {}, `Expires ${formatDateTime(result.expiresAt)}.`),
      );
      confirmation.checked = false;
    } catch (error) {
      output.replaceChildren(h('p', { role: 'alert' }, error.message));
      issue.disabled = !confirmation.checked;
    }
  });
  const revoke = h('button', { type: 'button', class: 'button button-secondary' }, 'End applicant access');
  revoke.addEventListener('click', async () => {
    revoke.disabled = true;
    try {
      await api(`/api/cases/${detail.id}/applicant-access/revoke`, { method: 'POST', body: {} });
      output.replaceChildren(h('p', {}, 'Access ended. The applicant is signed out.'));
    } catch (error) {
      output.replaceChildren(h('p', { role: 'alert' }, error.message));
    } finally {
      revoke.disabled = false;
    }
  });
  return foldRow('Applicant sign-in', {},
    h('p', {}, 'A new code signs the applicant out everywhere else.'),
    h('label', { class: 'check' }, confirmation, 'I checked who this applicant is, using my agency’s process.'),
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
  // Saving redraws the case, so the rows a person had open stay open.
  const rowsOf = () => [...detailRoot.querySelectorAll('.fold-group > .folds > .fold')];
  const titleOf = (row) => row.querySelector('.fold-title').textContent;
  const openRows = detailRoot.dataset.caseId === String(detail.id) ? rowsOf().filter((row) => row.open).map(titleOf) : [];
  detailRoot.replaceChildren(
    h(
      'div',
      { class: 'detail-head' },
      h('div', {}, h('h1', {}, detail.householdName), h('p', {}, `SNAP application ${detail.applicationNumber}. Due ${formatDate(detail.dueOn)}.`)),
      chip(detail.status),
    ),
    incomeSection(detail),
    calculationProblem(detail) ?? '',
    detail.calculation || detail.status === 'needs_confirmation' || detail.status === 'with_supervisor' ? decisionBar(detail) : '',
    foldList('More about this case', [
      calculationRow(detail),
      ruleCheckRow(detail),
      householdSection(detail),
      applicantAccessSection(detail),
      foldRow('Send a sign-in code', {}, codeDeliverySection(detail.id)),
      state.canReviewDocumentAccess ? documentAccessSection() : null,
      historySection(detail),
    ]),
  );
  for (const row of rowsOf()) if (openRows.includes(titleOf(row))) row.open = true;
  detailRoot.dataset.caseId = detail.id;
}

function renderAll() {
  renderQueue();
  renderDetail();
  renderNotice();
}

function renderNotice() {
  let region = document.getElementById('case-feedback');
  if (!region) {
    region = h('section', { id: 'case-feedback', 'aria-label': 'Case action feedback' });
    detailRoot.prepend(region);
  }
  region.replaceChildren(state.notice ? h('div', {
    class: `message message-${state.notice.kind}`, role: state.notice.kind === 'error' ? 'alert' : 'status',
  }, h('strong', {}, state.notice.title), h('p', {}, state.notice.text),
  state.notice.kind === 'error' ? h('button', { type: 'button', class: 'button button-secondary',
    onclick: () => run(async () => { await refresh(); }) }, 'Reload saved case and queue') : null) : '');
}

document.getElementById('verify-audit').addEventListener('click', async () => {
  const status = document.getElementById('audit-status');
  try {
    const result = await api('/api/audit/verify');
    status.textContent = result.ok ? `The audit log is complete: ${result.checked} entries.` : `The audit log was changed at entry ${result.firstBadSequence}. Tell your administrator.`;
  } catch (error) {
    status.textContent = error.message;
  }
});

const session = await requireStaff();
state.canReviewDocumentAccess = session.user.role === 'admin';
applyAgencyBranding(session, { pageLabel: 'SNAP income' });
wireSignOut(document.getElementById('sign-out'));
document.getElementById('caseworker-name').textContent = session.user.displayName;
document.getElementById('staff-management-link').hidden = !(session.user.isOwner || session.user.role === 'admin');
document.getElementById('ai-provider-settings-link').hidden = session.user.role !== 'admin';
document.getElementById('policy-control-link').hidden = session.user.role !== 'admin';
if (session.environment === 'synthetic' && session.staffAuthProvider === 'clerk') {
  void api('/api/vita/practice/access').then(({ available }) => {
    if (available) installWorkspaceDestinations(document.querySelector('.banner-tools'), {
      ...session,
      vitaPracticeAvailable: true,
    });
  }).catch(() => {
    // The optional link is not required to load the case manager.
  });
}
queueSummary.after(h('button', { type: 'button', class: 'button button-link',
  onclick: () => run(async () => { await refresh(); }) }, 'Refresh'));

const fromHash = /^#case-(\d+)$/.exec(location.hash);
await run(async () => {
  const { cases } = await api('/api/cases');
  state.cases = cases;
  state.selectedId = fromHash ? Number(fromHash[1]) : (cases.find((item) => item.status === 'ready' || item.status === 'needs_confirmation') ?? cases[0])?.id ?? null;
  state.decisionKey = newDecisionKey();
  await refresh();
});
