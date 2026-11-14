import { h } from './shared.js';

const evidenceText = (value) => value === undefined || value === null ? 'Not supplied' :
  typeof value === 'string' ? value : JSON.stringify(value, null, 2);
const time = (value) => value ? new Date(value).toLocaleString() : 'Not supplied';
const noteStatus = (text, error = false) => { text.className = error ? 'pc-partner-feedback pc-partner-error' : 'pc-partner-feedback'; };
const terminalStatus = (status) => ['approved', 'declined'].includes(String(status || '').toLowerCase());
const isPending = (entry) => !terminalStatus(entry.status);
export const hasPendingPartnerEvidence = (view) => (view.partnerEvidence || []).some(isPending);

function requestWorksheet(view) {
  const data = JSON.stringify({
    caseId: view.id,
    programCode: view.programCode,
    jurisdictionCode: view.jurisdictionCode,
    personId: view.personId || '',
  }, null, 2);
  const output = h('textarea', { class: 'input input-wide pc-partner-worksheet', rows: '6', readonly: true, 'aria-label': 'Copyable program case request worksheet' }, data);
  const feedback = h('span', { class: 'pc-partner-feedback', role: 'status', 'aria-live': 'polite' });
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
  return h('details', { class: 'pc-partner-worksheet-disclosure' },
    h('summary', {}, 'Partner request worksheet'),
    h('p', { class: 'pc-muted' }, 'Share these exact case identifiers with the approved partner. Do not share an applicant access code.'),
    output, h('div', { class: 'pc-actions' }, copy, feedback));
}

function applicantEvidence(view, entries) {
  const rows = entries.length ? entries.map((entry) => h('div', { class: 'pc-partner-evidence-row' },
    h('strong', {}, `Evidence status: ${entry.status || 'not supplied'}`))) :
    [h('p', { class: 'pc-muted' }, 'No partner evidence has been recorded for this case.')];
  return h('section', { class: 'pc-panel pc-partner-panel' }, h('h3', {}, 'Partner evidence status'),
    h('p', { class: 'pc-muted' }, 'Your partner evidence status is shown here. A partner submission remains pending until staff reviews it; a submission is not an eligibility decision.'),
    ...rows,
    h('p', {}, view.personId ? `Your program person ID: ${view.personId}` : 'Person ID is not available on this case view.'),
    h('a', { class: 'button button-secondary', href: '/consent.html' }, 'Review optional partner-specific consent'),
    requestWorksheet(view));
}

function staffEvidenceRow(entry, view, onReview) {
  const record = entry.record || {};
  const note = h('textarea', { class: 'input input-wide', id: `partner-note-${entry.id}`, minlength: '10', maxlength: '1500', required: true });
  const apply = h('input', { type: 'checkbox', id: `partner-apply-${entry.id}` });
  const feedback = h('p', { class: 'pc-partner-feedback', role: 'status', 'aria-live': 'polite' });
  const form = h('div', { class: 'pc-partner-review-form' },
    h('div', { class: 'pc-field-grid' },
      h('div', { class: 'field' }, h('label', { for: note.id }, 'Review note (10–1,500 characters)'), note)),
    h('label', { class: 'check' }, apply, 'Apply assertions to this case when approving'),
    h('p', { class: 'pc-muted' }, 'Applying assertions changes case facts and invalidates any prior evaluation and staff decision. Review only source-supported evidence; policy parameters and computed eligibility assertions are not accepted.'),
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
      const applyAssertions = status === 'approved' && apply.checked;
      const result = await onReview(entry.id, {
        version: view.version, status, applyAssertions, note: value,
      }, button, feedback);
      if (!result) {
        feedback.textContent = 'Review was not saved. See the page status message, then retry.';
        noteStatus(feedback, true);
      }
    });
    actions.append(button);
  }
  const evidenceDetails = h('details', { class: 'pc-partner-evidence-details' },
    h('summary', {}, 'Signed record and immutable evidence'),
    h('dl', { class: 'pc-evidence' },
      h('dt', {}, 'Partner'), h('dd', {}, entry.partnerId || record.partnerId || 'Not supplied'),
      h('dt', {}, 'Record hash'), h('dd', {}, entry.recordHash || 'Not supplied'),
      h('dt', {}, 'Signature'), h('dd', {}, entry.signature || 'Not supplied'),
      h('dt', {}, 'Partner approval'), h('dd', {}, entry.partnerStatus || 'Not supplied'),
      h('dt', {}, 'Case consent'), h('dd', {}, entry.consentActive ? 'Active' : 'Not active')),
    h('pre', { class: 'pc-pre' }, evidenceText(record)));
  const review = entry.review ? h('p', { class: 'pc-muted' }, `Review: ${entry.review.status || 'recorded'} · ${entry.review.note || ''}`) : null;
  return h('article', { class: 'pc-partner-evidence-row' },
    h('div', { class: 'pc-panel-head' }, h('strong', {}, `${record.evidenceType || 'Partner evidence'} · ${entry.status || 'status unavailable'}`),
      h('span', { class: 'pc-pill' }, `Observed ${record.observedOn || 'date not supplied'}`)),
    h('p', { class: 'pc-muted' }, `Evidence code: ${record.evidenceCode || 'Not supplied'} · Received ${time(record.issuedAt)}`),
    h('p', { class: 'pc-muted' }, `Consent for this case: ${entry.consentActive ? 'active' : 'not active'} · Partner status: ${entry.partnerStatus || 'not supplied'}`),
    evidenceDetails, review, isPending(entry) ? h('div', { class: 'pc-partner-review' }, form, feedback) : null);
}

export function renderProgramPartnerEvidence(view, { applicant, actions } = {}) {
  const entries = Array.isArray(view.partnerEvidence) ? view.partnerEvidence : [];
  if (applicant) return applicantEvidence(view, entries);
  return h('section', { class: 'pc-panel pc-partner-panel' },
    h('div', { class: 'pc-panel-head' }, h('h3', {}, 'Signed partner evidence'),
      h('a', { class: 'button button-secondary', href: '/partner.html' }, 'Partner evidence portal')),
    h('p', { class: 'pc-muted' }, 'Partner claims remain separate from case facts until staff explicitly reviews them. Evidence requires an approved partner and active consent for this person and case.'),
    requestWorksheet(view),
    entries.length ? entries.map((entry) => staffEvidenceRow(entry, view, actions.reviewEvidence)) :
      h('p', { class: 'pc-empty' }, 'No signed partner evidence has been submitted for this case.'));
}
