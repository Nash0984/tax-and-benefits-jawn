import { residentFactLabel } from './residentFactWords.js';
import { h } from './shared.js';

const evidenceText = (value) => value === undefined || value === null ? 'Not supplied' :
  typeof value === 'string' ? value : JSON.stringify(value, null, 2);
const time = (value) => value ? new Date(value).toLocaleString() : 'Not supplied';
const noteStatus = (element, error = false) => {
  element.className = error ? 'pc-case-evidence-feedback pc-case-evidence-error' : 'pc-case-evidence-feedback';
};
const terminalStatus = (status) => ['approved', 'declined'].includes(String(status || '').toLowerCase());
const isPending = (entry) => !terminalStatus(entry.status);
export const hasPendingCaseEvidence = (view) => (view.evidence || []).some(isPending);

function requestWorksheet(view) {
  const data = JSON.stringify({
    caseId: view.id,
    programCode: view.programCode,
    jurisdictionCode: view.jurisdictionCode,
    personId: view.personId || '',
  }, null, 2);
  const output = h('textarea', { class: 'input input-wide pc-case-evidence-worksheet-data', rows: '6', readonly: true, 'aria-label': 'Copyable program case request worksheet' }, data);
  const feedback = h('span', { class: 'pc-case-evidence-feedback', role: 'status', 'aria-live': 'polite' });
  const copy = h('button', { type: 'button', class: 'button button-secondary' }, 'Copy worksheet JSON');
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(data);
      feedback.textContent = 'Worksheet copied. It contains no access code.';
    } catch {
      output.focus();
      output.select();
      feedback.textContent = 'Select the worksheet text and copy it. It contains no access code.';
    }
  });
  return h('details', { class: 'pc-case-evidence-worksheet' },
    h('summary', {}, 'Partner request worksheet'),
    h('p', { class: 'pc-muted' }, 'Share these exact case identifiers with the approved partner. Do not share an applicant access code.'),
    output, h('div', { class: 'pc-actions' }, copy, feedback));
}

function residentSubmissionForm(view, actions) {
  const fields = (view.package?.requiredFacts || []).filter((item) => item.editableByApplicant === true);
  if (!fields.length) return h('p', { class: 'pc-muted' },
    'This program does not currently allow applicants to submit additional reported facts through this form.');

  const fact = h('select', { class: 'input input-wide', id: 'case-evidence-fact', required: true },
    h('option', { value: '' }, 'Choose a reported fact'),
    fields.map((item) => h('option', { value: item.name }, residentFactLabel(item))));
  const valueLabel = h('label', { for: 'case-evidence-value' }, 'Your reported value');
  let value = h('input', { class: 'input input-wide', id: 'case-evidence-value', type: 'text', maxlength: '120', required: true });
  const valueField = h('div', { class: 'field' }, valueLabel, value);
  const observedOn = h('input', { class: 'input input-wide', id: 'case-evidence-date', type: 'date', required: true });
  const source = h('input', { class: 'input input-wide', id: 'case-evidence-source', type: 'text', maxlength: '300', minlength: '3', required: true,
    autocomplete: 'off' });
  const feedback = h('p', { class: 'pc-case-evidence-feedback', role: 'status', 'aria-live': 'polite' });
  const submit = h('button', { type: 'submit', class: 'button' }, 'Send to agency staff');
  const form = h('form', { class: 'pc-case-evidence-review-form' },
    h('div', { class: 'pc-field-grid' },
      h('div', { class: 'field' }, h('label', { for: fact.id }, 'Reported fact'), fact),
      valueField,
      h('div', { class: 'field' }, h('label', { for: observedOn.id }, 'Date this information covers'), observedOn),
      h('div', { class: 'field' }, h('label', { for: source.id }, 'Source or document type'), source)),
    h('p', { class: 'pc-muted' }, 'This records information for staff review; it does not upload a document or make an eligibility decision. Use test information only. Do not include names, account numbers, or other sensitive details in the source description.'),
    h('div', { class: 'pc-actions' }, submit), feedback);
  const labels = new Map(fields.map((item) => [item.name, item]));
  let pendingRecord = null;
  fact.addEventListener('change', () => {
    const definition = labels.get(fact.value);
    if (!definition) return;
    if (definition.choices) {
      value = h('select', { class: 'input input-wide', id: 'case-evidence-value', required: true },
        h('option', { value: '' }, 'Choose a value'),
        definition.choices.map((choice) => h('option', { value: choice.value }, choice.label)));
    } else if (definition.type === 'Bool') {
      value = h('select', { class: 'input input-wide', id: 'case-evidence-value', required: true },
        h('option', { value: '' }, 'Choose True or False'),
        h('option', { value: 'true' }, 'True'),
        h('option', { value: 'false' }, 'False'));
    } else if (definition.type === 'Int') {
      value = h('input', { class: 'input input-wide', id: 'case-evidence-value', type: 'number', step: '1',
        min: Number.isSafeInteger(definition.minimum) ? String(definition.minimum) : undefined, required: true });
    } else {
      value = h('input', { class: 'input input-wide', id: 'case-evidence-value', type: 'text', maxlength: '120',
        autocomplete: 'off', required: true });
    }
    valueField.replaceChildren(valueLabel, value);
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const definition = labels.get(fact.value);
    if (!definition) return;
    let parsedValue = value.value;
    if (definition.type === 'Int') parsedValue = Number(value.value);
    if (definition.type === 'Bool') parsedValue = value.value === 'true';
    if ((definition.type === 'Bool' || definition.choices) && value.value === '') {
      noteStatus(feedback, true);
      feedback.textContent = 'Choose a value for this reported fact.';
      value.focus();
      return;
    }
    if (!pendingRecord) pendingRecord = {
      recordId: crypto.randomUUID(),
      evidenceCode: definition.name,
      observedOn: observedOn.value,
      issuedAt: new Date().toISOString(),
      sourceDescription: source.value.trim(),
      value: parsedValue,
    };
    fact.disabled = true;
    value.disabled = true;
    observedOn.disabled = true;
    source.disabled = true;
    const result = await actions.submitEvidence({ version: view.version, ...pendingRecord }, submit);
    if (!result) {
      noteStatus(feedback, true);
      feedback.textContent = 'The submission was not saved. Review the page message and try again.';
    } else pendingRecord = null;
  });
  return form;
}

function applicantEvidence(view, entries, actions) {
  const rows = entries.length ? entries.map((entry) => h('div', { class: 'pc-case-evidence-row' },
    h('strong', {}, `${entry.sourceType === 'community_partner' ? 'Community partner' : 'Your'} submission · ${entry.status || 'status unavailable'}`),
    entry.review ? h('p', { class: 'pc-muted' }, `Staff review: ${entry.review.status || 'recorded'} · ${entry.review.note || ''}`) : null)) :
    [h('p', { class: 'pc-muted' }, 'No evidence submissions are recorded for this case.')];
  return h('section', { class: 'pc-panel pc-case-evidence-panel' },
    h('h3', {}, 'Case evidence'),
    h('p', { class: 'pc-muted' }, 'You can send a reported fact for agency staff to review. Community partners may also send evidence when you have given that partner permission. Staff review submissions before using them in a case; they are not eligibility decisions.'),
    residentSubmissionForm(view, actions),
    ...rows,
    h('a', { class: 'button button-secondary', href: '/consent.html' }, 'Review optional partner-specific consent'),
    requestWorksheet(view));
}

function staffEvidenceRow(entry, view, onReview) {
  const record = entry.record || {};
  const note = h('textarea', { class: 'input input-wide', id: `evidence-note-${entry.id}`, minlength: '10', maxlength: '1500', required: true });
  const apply = h('input', { type: 'checkbox', id: `evidence-apply-${entry.id}` });
  const feedback = h('p', { class: 'pc-case-evidence-feedback', role: 'status', 'aria-live': 'polite' });
  const form = h('div', { class: 'pc-case-evidence-review-form' },
    h('div', { class: 'pc-field-grid' },
      h('div', { class: 'field' }, h('label', { for: note.id }, 'Review note (10–1,500 characters)'), note)),
    h('label', { class: 'check' }, apply, 'Apply assertions to this case when approving'),
    h('p', { class: 'pc-muted' }, 'Applying assertions changes case facts and invalidates any prior evaluation and staff decision. Review only source-supported facts; policy parameters and computed eligibility assertions are not accepted.'),
    h('div', { class: 'pc-actions' }));
  const actions = form.querySelector('.pc-actions');
  for (const [status, label] of [['approved', 'Approve evidence'], ['declined', 'Decline evidence']]) {
    const button = h('button', { type: 'button', class: status === 'approved' ? 'button' : 'button button-secondary' }, label);
    button.addEventListener('click', async () => {
      const value = note.value.trim();
      if (value.length < 10 || value.length > 1500) {
        note.focus();
        feedback.textContent = 'Enter a review note between 10 and 1,500 characters.';
        noteStatus(feedback, true);
        return;
      }
      const result = await onReview(entry.id, {
        version: view.version, status, applyAssertions: status === 'approved' && apply.checked, note: value,
      }, button, feedback);
      if (!result) {
        feedback.textContent = 'Review was not saved. See the page status message, then retry.';
        noteStatus(feedback, true);
      }
    });
    actions.append(button);
  }
  const evidenceDetails = h('details', { class: 'pc-case-evidence-details' },
    h('summary', {}, entry.sourceType === 'community_partner' ? 'Signed partner record and evidence' : 'Resident-submitted record'),
    h('dl', { class: 'pc-evidence' },
      h('dt', {}, 'Source'), h('dd', {}, entry.sourceType === 'community_partner' ? 'Community partner' : 'Resident'),
      ...(entry.partnerId ? [h('dt', {}, 'Partner'), h('dd', {}, entry.partnerId)] : []),
      h('dt', {}, 'Record hash'), h('dd', {}, entry.recordHash || 'Not supplied'),
      ...(entry.sourceType === 'community_partner' ? [
        h('dt', {}, 'Signature'), h('dd', {}, entry.signature || 'Not supplied'),
        h('dt', {}, 'Partner approval'), h('dd', {}, entry.partnerStatus || 'Not supplied'),
        h('dt', {}, 'Case consent'), h('dd', {}, entry.consentActive ? 'Active' : 'Not active'),
      ] : [])),
    h('pre', { class: 'pc-pre' }, evidenceText(record)));
  const review = entry.review ? h('p', { class: 'pc-muted' }, `Review: ${entry.review.status || 'recorded'} · ${entry.review.note || ''}`) : null;
  return h('article', { class: 'pc-case-evidence-row' },
    h('div', { class: 'pc-panel-head' }, h('strong', {}, `${entry.sourceType === 'community_partner' ? 'Community partner' : 'Resident'} · ${record.evidenceType || 'Case evidence'} · ${entry.status || 'status unavailable'}`),
      h('span', { class: 'pc-pill' }, `Observed ${record.observedOn || 'date not supplied'}`)),
    h('p', { class: 'pc-muted' }, `Evidence code: ${record.evidenceCode || 'Not supplied'} · Received ${time(record.issuedAt)}`),
    entry.sourceType === 'community_partner'
      ? h('p', { class: 'pc-muted' }, `Consent for this case: ${entry.consentActive ? 'active' : 'not active'} · Partner status: ${entry.partnerStatus || 'not supplied'}`)
      : h('p', { class: 'pc-muted' }, `Source or document type: ${record.sourceDescription || 'Not supplied'}`),
    evidenceDetails, review, isPending(entry) ? h('div', { class: 'pc-case-evidence-review' }, form, feedback) : null);
}

export function renderCaseEvidence(view, { applicant, actions } = {}) {
  const entries = Array.isArray(view.evidence) ? view.evidence : [];
  if (applicant) return applicantEvidence(view, entries, actions);
  return h('section', { class: 'pc-panel pc-case-evidence-panel' },
    h('div', { class: 'pc-panel-head' }, h('h3', {}, 'Case evidence'),
      h('a', { class: 'button button-secondary', href: '/partner.html' }, 'Partner evidence portal')),
    h('p', { class: 'pc-muted' }, 'Resident and community-partner submissions use the same agency review queue. Partner records still require an approved partner, a verified signature, and current consent for this person and case. Staff must review evidence before it is applied to case facts.'),
    requestWorksheet(view),
    entries.length ? entries.map((entry) => staffEvidenceRow(entry, view, actions.reviewEvidence)) :
      h('p', { class: 'pc-empty' }, 'No evidence has been submitted for this case.'));
}
