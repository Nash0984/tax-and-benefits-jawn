import { h, api, applyAgencyBranding, requireStaff, wireSignOut } from './shared.js';
import { correctionStates, money, correctionUrl, issuanceSummary } from './qc-correction-evidence.js';
import { groupQueueEntries, queueGroup } from './review-queue-groups.js';

const base = '/api/eligibility-qc-corrections';
const content = document.getElementById('qc-workspace');
const feedback = document.getElementById('qc-status');
const requested = new URLSearchParams(location.search).get('correction');
const id = /^[0-9a-f-]{36}$/.test(requested ?? '') ? requested : null;
const eventNames = {
  finding_linked: 'Linked released QC finding', supervisor_transferred: 'Transferred supervisor responsibility',
  assign: 'Assigned follow-up', accept: 'Acknowledged assignment', 'submit-evidence': 'Submitted issuance evidence',
  return: 'Returned for correction', confirm: 'Verified issuance evidence',
};
const status = (text, error = false) => {
  feedback.classList.toggle('pc-status-error', error);
  feedback.textContent = text;
};
const linkToCase = (item) => h('a', { href: `/program-cases.html?case=${encodeURIComponent(item.caseId)}` },
  `Open eligibility case ${item.caseReference}`);
const field = (name, label, input) => h('div', { class: 'field' }, h('label', { for: name }, label), input);
const textArea = (name) => h('textarea', { id: name, name, class: 'input input-wide', required: true, minlength: 10, maxlength: 500 });
const checkbox = (name, label) => h('label', { class: 'check-row' }, h('input', { name, type: 'checkbox', required: true }), ` ${label}`);

function action(item, name, label, fields, values) {
  const submit = h('button', { class: 'button', type: 'submit' }, label);
  const form = h('form', { class: 'pc-form' }, fields, h('div', { class: 'pc-actions' }, submit));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      const body = { version: item.version, ...values(form.elements) };
      const result = await api(`${base}/${encodeURIComponent(item.id)}/${name}`, { method: 'POST', body });
      renderDetail(result);
      content.querySelector('h2').focus();
      status(correctionStates[result.status]);
    } catch (error) {
      status(error.message, true);
      if (error.code === 'qc_correction_changed' && !form.querySelector('[data-reload]')) {
        form.append(h('button', { class: 'button button-secondary', type: 'button', 'data-reload': true, onclick: load }, 'Reload correction'));
      }
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}

function roleActions(item) {
  if (item.assignmentRole === 'supervisor') {
    if (item.status === 'evidence_submitted') {
      return [
        action(item, 'confirm', 'Verify issuance and close follow-up',
          [checkbox('checked', 'I independently checked the payment ledger for this case and sampled month.')],
          (fields) => ({ reviewedIssuanceRecord: fields.checked.checked })),
        action(item, 'return', 'Return to assigned worker', [
          field('return-reason', 'Explain what the worker should verify', textArea('return-reason')),
        ], (fields) => ({ reason: fields['return-reason'].value })),
      ];
    }
    if (['ready', 'assigned', 'accepted', 'returned'].includes(item.status)) {
      if (!item.workers.length) return [h('p', {}, 'No other active agency caseworker is available for assignment.')];
      const label = item.assignee ? 'Reassign follow-up' : 'Assign follow-up';
      return [action(item, 'assign', label, [
        field('worker', 'Agency caseworker', h('select', { id: 'worker', name: 'worker', class: 'input input-wide', required: true },
          h('option', { value: '' }, 'Choose an active caseworker'),
          item.workers.map((worker) => h('option', { value: worker.id }, `${worker.name} (${worker.username})`)))),
        field('instructions', 'Correction instructions (no household details)', textArea('instructions')),
      ], (fields) => ({ workerId: Number(fields.worker.value), instructions: fields.instructions.value }))];
    }
  } else {
    if (item.status === 'assigned') return [action(item, 'accept', 'Acknowledge assignment', [], () => ({}))];
    if (['accepted', 'returned'].includes(item.status)) {
      const numberInput = (name) => h('input', { id: name, name, class: 'input', type: 'number', min: 0, step: 1, required: true, inputmode: 'numeric' });
      return [action(item, 'submit-evidence', 'Send issuance evidence to supervisor', [
        h('p', {}, 'Enter amounts from the payment ledger, in cents. The QC authorization is not proof that the amount was issued.'),
        field('original', 'Original issuance (cents)', numberInput('original')),
        field('supplemental', 'Supplemental issuance (cents)', numberInput('supplemental')),
        field('reference', 'Payment-ledger reference (no household details)', h('input', { id: 'reference', name: 'reference',
          class: 'input input-wide', required: true, maxlength: 120, pattern: '[A-Za-z0-9][A-Za-z0-9._:\\-]{0,119}' })),
        checkbox('checked', 'I checked the payment ledger for this case and sampled month.'),
      ], (fields) => ({ originalIssuedCents: Number(fields.original.value), supplementalIssuedCents: Number(fields.supplemental.value),
        reference: fields.reference.value, reviewedIssuanceRecord: fields.checked.checked }))];
    }
  }
  return [];
}

function renderDetail(item) {
  const finding = item.finding;
  const submitted = item.status === 'evidence_submitted' ? h('p', {},
    `Record ${item.evidence.reference}: ${money(item.evidence.originalIssuedCents)} original and ${money(item.evidence.supplementalIssuedCents)} supplemental issuance.`) : null;
  content.replaceChildren(h('section', { class: 'pc-panel' },
    h('a', { href: '/eligibility-qc-corrections.html' }, 'Back to SNAP QC follow-up'),
    h('h2', { tabindex: '-1' }, `QC review ${finding.reviewNo} · ${finding.sampleMonth}`),
    linkToCase(item),
    h('p', {}, correctionStates[item.status]),
    h('p', {}, `Supervisor: ${item.supervisor} · Assigned worker: ${item.assignee ?? 'Not yet assigned'}`),
    h('div', { class: 'pc-rule' }, h('h3', {}, 'Frozen QC finding · read only'),
      h('p', {}, `Active review · underissuance · round ${finding.round}`),
      h('p', {}, `${money(finding.authorizedCents)} authorized · ${money(finding.expectedCents)} expected · ${money(finding.varianceCents)} difference`),
      h('p', {}, finding.citation),
      h('p', {}, `QC recorded a send on ${new Date(finding.sendRecordedAt).toLocaleString()}. This is not a federal acceptance.`)),
    h('h3', {}, 'Issuance evidence'), issuanceSummary(item), submitted, ...roleActions(item)),
  h('section', { class: 'pc-panel' }, h('h2', {}, 'Follow-up history'),
    h('ol', { class: 'pc-list' }, item.history.map((entry) => h('li', {},
      h('strong', {}, eventNames[entry.action]), ` · ${entry.actor} · ${new Date(entry.at).toLocaleString()}`,
      entry.target ? h('p', {}, `Assigned to ${entry.target}`) : null,
      entry.detail.instructions || entry.detail.reason ? h('p', {}, entry.detail.instructions ?? entry.detail.reason) : null,
      entry.action === 'submit-evidence' ? h('p', {}, `${entry.detail.reference}: ${money(entry.detail.originalIssuedCents)} original and ${money(entry.detail.supplementalIssuedCents)} supplemental reported.`) : null)))));
}

function renderQueue(corrections) {
  const groups = groupQueueEntries(corrections, (item) => item.status);
  content.replaceChildren(h('section', { class: 'pc-panel' }, h('h2', {}, 'Your SNAP follow-up'),
    corrections.length ? [...groups].map(([state, items]) => queueGroup(state,
      `${correctionStates[state]} · ${items.length} ${items.length === 1 ? 'follow-up' : 'follow-ups'}`,
      items.map((item) => h('article', { class: 'pc-rule' },
        h('h3', {}, h('a', { href: correctionUrl(item.id) }, `Review ${item.finding.reviewNo} · ${item.finding.sampleMonth}`)),
        h('p', {}, item.caseReference))),
      { open: items.length === 1 && state !== 'confirmed' }))
      : h('p', {}, 'No SNAP QC corrections are currently assigned to you.')));
}

async function load() {
  status('Loading SNAP QC follow-up…');
  try {
    if (id) renderDetail(await api(`${base}/${encodeURIComponent(id)}`));
    else {
      const { corrections } = await api(base);
      renderQueue(corrections);
    }
    status('');
  } catch (error) {
    content.replaceChildren(h('a', { href: '/eligibility-qc-corrections.html' }, 'Back to SNAP QC follow-up'), ' ',
      h('button', { type: 'button', class: 'button button-secondary', onclick: load }, 'Retry'));
    status(error.message, true);
  }
}

async function start() {
  const session = await requireStaff();
  applyAgencyBranding(session);
  document.getElementById('staff-name').textContent = session.user.displayName;
  wireSignOut(document.getElementById('sign-out'));
  await load();
}

start().catch((error) => status(error.message, true));
