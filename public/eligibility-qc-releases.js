import { h, api, applyAgencyBranding, requireStaff, wireSignOut } from './shared.js';
import { correctionStates } from './qc-correction-evidence.js';

const path = '/api/eligibility-qc-releases';
const workspace = document.getElementById('qc-workspace');
const feedback = document.getElementById('qc-status');
const status = (text, error = false) => {
  feedback.textContent = text;
  feedback.classList.toggle('pc-status-error', error);
};
const field = (id, label, input) => h('div', { class: 'field' }, h('label', { for: id }, label), input);
const input = (id, attributes) => h('input', { id, name: id, class: 'input input-wide', autocomplete: 'off', ...attributes });
const referencePattern = /^[0-9a-f-]{36}\.[0-9a-f-]{36}$/;

function render(view) {
  const ready = view.configured && !view.paused && view.supervisors.length > 0;
  const reference = input('reference', { maxlength: 73, required: true });
  const sourceCase = input('source-case-number', { maxlength: 10, required: true });
  const localCase = input('eligibility-case-reference', { maxlength: 120, required: true });
  const supervisor = h('select', { id: 'qc-supervisor', class: 'input', required: true },
    h('option', { value: '' }, 'Choose a supervisor'),
    ...view.supervisors.map(({ id, displayName }) => h('option', { value: id }, displayName)));
  const confirm = h('input', { type: 'checkbox', required: true });
  const submit = h('button', { type: 'submit', class: 'button' }, 'Link this finding');
  const check = h('button', { type: 'button', class: 'button button-secondary' }, 'Check follow-up status');
  const result = h('p', { role: 'status' });
  const fix = h('button', { type: 'button', class: 'button button-secondary', hidden: true }, 'Correct this case link');
  const reason = h('textarea', { id: 'link-reason', class: 'input input-wide', minlength: 10, maxlength: 500 });
  const ledger = h('input', { type: 'checkbox' });
  const remapFields = h('fieldset', { hidden: true },
    h('legend', {}, 'Correct the link without changing the original QC finding'),
    field('link-reason', 'Reason for changing the link (no household details)', reason),
    h('label', { class: 'check-row' }, ledger,
      ' I checked with the issuance office and reconciled any prior payment work. This change will not issue or reverse payment.'));
  let linkVersion;
  const beginFix = (linked) => {
    linkVersion = linked?.version;
    remapFields.hidden = !linked;
    reason.required = ledger.required = Boolean(linked);
    reason.value = '';
    ledger.checked = confirm.checked = false;
    submit.textContent = linked ? 'Save corrected case link' : 'Link this finding';
    if (linked) localCase.focus();
  };
  const show = ({ linked, imported, relinked, sourceReview }) => {
    beginFix();
    fix.hidden = !ready || !linked || Boolean(sourceReview?.regionalReturnAt || sourceReview?.unavailable);
    fix.onclick = () => { fix.hidden = true; beginFix(linked); };
    result.textContent = linked
      ? `${relinked ? 'Case link corrected.' : imported ? 'Finding linked.' : 'Already linked.'} SNAP case ${linked.caseReference}: ${correctionStates[linked.status] ?? linked.status}.` +
        (sourceReview?.regionalReturnAt ? ' The Regional Office returned this review. Reconcile this follow-up with the QC and issuance offices.' :
          sourceReview?.unavailable ? ' The QC system could not confirm whether this review was returned. Check the status again before correcting the link.' : '')
      : 'Not linked to an eligibility case yet.';
  };
  reference.addEventListener('input', () => { result.textContent = ''; fix.hidden = true; beginFix(); });
  for (const control of [sourceCase, localCase, supervisor]) control.addEventListener('change', () => { confirm.checked = false; });
  const run = async (request) => {
    check.disabled = submit.disabled = fix.disabled = true;
    result.textContent = '';
    status('Checking the finding…');
    try {
      show(await request());
      status('');
    } catch (error) {
      status(error.message, true);
    } finally {
      check.disabled = submit.disabled = fix.disabled = false;
    }
  };
  check.addEventListener('click', () => {
    const value = reference.value.trim();
    if (!referencePattern.test(value)) return status('Copy the complete follow-up reference from the released QC upload file.', true);
    void run(() => api(`${path}/status`, { method: 'POST', body: { reference: value } }));
  });
  const form = h('form', { onsubmit: (event) => {
    event.preventDefault();
    void run(() => api(path, { method: 'POST', body: {
      reference: reference.value.trim(), sourceCaseNumber: sourceCase.value.trim(),
      caseReference: localCase.value.trim(), supervisorId: Number(supervisor.value), confirmedMatch: confirm.checked,
      ...(linkVersion === undefined ? {} : { relink: { version: linkVersion, reason: reason.value, reviewedLedger: ledger.checked } }),
    } }));
  } },
  field('reference', 'QC follow-up reference', reference),
  h('p', {}, 'Copy the reference beside the review in the released QC upload file.'),
  h('div', { class: 'pc-actions' }, check, fix),
  result,
  ready ? h('div', {},
    field('source-case-number', 'Case number in the QC system', sourceCase),
    field('eligibility-case-reference', 'Existing SNAP case reference in this system', localCase),
    field('qc-supervisor', 'Supervisor for the follow-up', supervisor),
    h('p', {}, 'Use the agency’s approved case crosswalk to match the two records. Do not use a name or a Social Security number.'),
    h('label', { class: 'check-row' }, confirm, ' I checked the crosswalk and confirmed both records are for the same SNAP case.'),
    remapFields,
    h('div', { class: 'pc-actions' }, submit)) :
    h('p', {}, view.paused ? 'New links are paused. You can still check previously linked findings.' :
      view.configured ? 'Ask your agency administrator to designate a SNAP QC supervisor.' :
        'The agency has not set up its approved SNAP QC connection yet.'));
  workspace.replaceChildren(h('section', { class: 'pc-panel' }, h('h2', {}, view.label), form));
}

async function start() {
  const session = await requireStaff();
  applyAgencyBranding(session);
  document.getElementById('staff-name').textContent = session.user.displayName;
  wireSignOut(document.getElementById('sign-out'));
  render(await api(path));
}

start().catch((error) => status(error.message, true));
