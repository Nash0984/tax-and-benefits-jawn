import { h, api } from './shared.js';
import { signRecord } from './partnerImport.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CODE = /^[A-Za-z0-9_-]{1,80}$/;
const TYPES = ['income', 'exemption', 'participation', 'document'];
const field = (id, title, control, hint) => h('div', { class: 'field' },
  h('label', { for: id }, title), control, hint ? h('span', { class: 'hint' }, hint) : null);
const validDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export function mountProgramEvidence(host, getSigningContext) {
  const caseId = h('input', { class: 'input input-wide', id: 'program-evidence-case', required: true, autocomplete: 'off' });
  const consentReference = h('input', { class: 'input input-wide', id: 'program-evidence-consent', autocomplete: 'off', maxlength: '36' });
  const programCode = h('input', { class: 'input input-wide', id: 'program-evidence-program', required: true, autocomplete: 'off' });
  const jurisdictionCode = h('input', { class: 'input input-wide', id: 'program-evidence-jurisdiction', required: true, autocomplete: 'off' });
  const evidenceType = h('select', { class: 'input input-wide', id: 'program-evidence-type', required: true },
    h('option', { value: '' }, 'Choose evidence type'), TYPES.map((type) => h('option', { value: type }, type)));
  const evidenceCode = h('input', { class: 'input input-wide', id: 'program-evidence-code', maxlength: '80', required: true, autocomplete: 'off' });
  const observedOn = h('input', { class: 'input input-wide', id: 'program-evidence-date', type: 'date', required: true });
  const assertions = h('textarea', { class: 'input input-wide', id: 'program-evidence-assertions', rows: '5', spellcheck: 'false' }, '{}');
  const status = h('p', { class: 'section-note', role: 'status', 'aria-live': 'polite' });
  const feedback = (text, error = false) => {
    status.textContent = text;
    status.className = error ? 'message message-error' : 'section-note';
    status.setAttribute('role', error ? 'alert' : 'status');
  };
  const submit = h('button', { class: 'button', type: 'submit' }, 'Sign and submit program evidence');
  const form = h('form', { class: 'disclosure-body' },
    h('div', { class: 'form-grid' },
      field('program-evidence-case', 'Case ID', caseId, 'Copy the UUID from the case worksheet.'),
      field('program-evidence-consent', 'Consent reference (optional)', consentReference,
        'Use the reference shared by the resident. If supplied, it must match their active grant to this organization.'),
      field('program-evidence-program', 'Program code', programCode, 'Use the exact programCode from the case worksheet.'),
      field('program-evidence-jurisdiction', 'Jurisdiction code', jurisdictionCode, 'Use the exact jurisdictionCode from the case worksheet.'),
      field('program-evidence-type', 'Evidence type', evidenceType),
      field('program-evidence-code', 'Evidence code', evidenceCode, 'Letters, digits, underscore, or dash; maximum 80 characters.'),
      field('program-evidence-date', 'Observed on', observedOn, 'The date this evidence was observed, YYYY-MM-DD.'),
      field('program-evidence-assertions', 'Assertions JSON (optional)', assertions,
        'Use {} when no assertion applies. Only service-accepted fields are allowed; do not include policy parameters or computed wicIncomeEligible.')));
  form.append(h('div', { class: 'button-row' }, submit), status);
  let envelope = null;
  let sending = false;

  const lockFields = (locked) => {
    for (const control of [caseId, consentReference, programCode, jurisdictionCode, evidenceType, evidenceCode, observedOn, assertions]) control.disabled = locked;
  };
  for (const control of [caseId, consentReference, programCode, jurisdictionCode, evidenceType, evidenceCode, observedOn, assertions]) {
    control.addEventListener('input', () => { if (!envelope && !sending) feedback(''); });
    control.addEventListener('change', () => { if (!envelope && !sending) feedback(''); });
  }
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    if (!envelope) {
      const signing = getSigningContext();
      if (!signing?.partnerId || !signing?.key) {
        feedback('Load the registered partner ID and private key above before signing.', true);
        return;
      }
      if (!UUID.test(caseId.value.trim())) { caseId.focus(); feedback('Enter the case UUID from the worksheet.', true); return; }
      if (!programCode.value.trim() || !jurisdictionCode.value.trim()) {
        feedback('Enter the exact program and jurisdiction codes from the worksheet.', true); return;
      }
      if (!CODE.test(evidenceCode.value.trim())) { evidenceCode.focus(); feedback('Evidence code must use only letters, digits, underscore, or dash and be at most 80 characters.', true); return; }
      if (!validDate(observedOn.value)) { observedOn.focus(); feedback('Enter a valid observed date.', true); return; }
      let parsedAssertions;
      try {
        parsedAssertions = JSON.parse(assertions.value || '{}');
        if (!parsedAssertions || Array.isArray(parsedAssertions) || typeof parsedAssertions !== 'object') throw new Error();
      } catch {
        assertions.focus(); feedback('Assertions must be a JSON object, such as {}.', true); return;
      }
      const record = {
        schemaVersion: 'program-evidence-v1',
        recordId: crypto.randomUUID(),
        partnerId: signing.partnerId,
        caseId: caseId.value.trim(),
        programCode: programCode.value.trim(),
        jurisdictionCode: jurisdictionCode.value.trim(),
        evidenceType: evidenceType.value,
        evidenceCode: evidenceCode.value.trim(),
        observedOn: observedOn.value,
        issuedAt: new Date().toISOString(),
        assertions: parsedAssertions,
      };
      if (consentReference.value.trim()) record.consentReference = consentReference.value.trim();
      try {
        envelope = await signRecord(signing.key, record);
      } catch (error) {
        feedback(`Could not sign this evidence: ${error.message}`, true);
        return;
      }
    }
    sending = true;
    submit.disabled = true;
    submit.textContent = 'Sending signed evidence…';
    feedback('Sending this signed record for staff review. It remains pending and does not update case facts.');
    try {
      const result = await api('/api/partner/portal/program-evidence', { method: 'POST', body: envelope });
      const reference = result?.record?.recordId || envelope.record.recordId;
      envelope = null;
      form.reset();
      consentReference.value = '';
      assertions.value = '{}';
      lockFields(false);
      submit.textContent = 'Sign and submit program evidence';
      feedback(`Evidence ${reference} was received for staff review. It does not automatically change program facts.`);
    } catch (error) {
      if (error.code === 'duplicate_record') {
        const reference = envelope.record.recordId;
        envelope = null;
        form.reset();
        assertions.value = '{}';
        lockFields(false);
        submit.textContent = 'Sign and submit program evidence';
        feedback(`Evidence ${reference} was already received. No second record was created.`);
      } else if (error.status >= 400 && error.status < 500 && ![409, 429].includes(error.status)) {
        envelope = null;
        lockFields(false);
        submit.textContent = 'Sign and submit program evidence';
        feedback(`${error.message} The server rejected this request; correct the details before creating another signed record.`, true);
      } else {
        lockFields(true);
        submit.textContent = 'Retry the same signed evidence';
        feedback(`${error.message} The signed envelope and record ID are retained; retry sends the exact same request.`, true);
      }
    } finally {
      sending = false;
      submit.disabled = false;
    }
  });

  host.append(h('section', { class: 'section program-evidence-submit' },
    h('h2', {}, 'Program-specific signed evidence'),
    h('p', { class: 'section-note' }, 'This separate submission requires active consent for this case and an approved partner. Sending evidence only creates a pending claim for staff review; it never updates case facts or makes an eligibility decision.'),
    h('details', { class: 'disclosure' }, h('summary', {}, 'Prepare a program-specific evidence record'), form)));
}
