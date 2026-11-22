import { h, api, applyAgencyBranding, requireStaff, wireSignOut } from './shared.js';
import { groupQueueEntries, queueGroup } from './review-queue-groups.js';
import { correctionStates, money, correctionUrl, issuanceSummary, qcFindingHelp } from './qc-correction-evidence.js';

const base = '/api/eligibility-qc-corrections';
const queueUrl = '/eligibility-qc-corrections.html';
const content = document.getElementById('qc-workspace');
const feedback = document.getElementById('qc-status');
let currentId;
let loadVersion = 0;

function requestedCorrection() {
  const requested = new URLSearchParams(location.search).get('correction');
  return /^[0-9a-f-]{36}$/.test(requested ?? '') ? requested : null;
}

function plainClick(event) {
  return !event.defaultPrevented && event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
}

function backToQueue() {
  return h('a', { href: queueUrl, onclick: (event) => {
    if (!plainClick(event) || history.state?.qcFromQueue !== true) return;
    event.preventDefault();
    history.back();
  } }, 'Back to SNAP QC follow-up');
}

function openCorrection(event, item) {
  if (!plainClick(event)) return;
  const disclosures = Object.fromEntries([...content.querySelectorAll('details[data-queue-group]')]
    .map((group) => [group.dataset.queueGroup, group.open]));
  // Keep navigation hints in this history entry, never queue data or access decisions.
  history.replaceState({ qcQueueReturn: { id: item.id, group: item.status, disclosures } }, '');
  history.pushState({ qcFromQueue: true }, '', correctionUrl(item.id));
  event.preventDefault();
  void load({ focus: true });
}

const eventNames = {
  finding_linked: 'Linked released QC finding', supervisor_transferred: 'Transferred supervisor responsibility',
  case_link_corrected: 'Designated operator corrected the case link; earlier work is retained in the audit history',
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
      if (!form.isConnected) return;
      renderDetail(result);
      content.querySelector('h2').focus();
      status(correctionStates[result.status]);
    } catch (error) {
      if (!form.isConnected) return;
      status(error.message, true);
      if (['qc_correction_changed', 'qc_review_returned', 'qc_source_unavailable'].includes(error.code) && !form.querySelector('[data-reload]')) {
        form.append(h('button', { class: 'button button-secondary', type: 'button', 'data-reload': true,
          onclick: () => load({ focus: true }) }, 'Reload correction'));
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
        h('p', {}, 'Enter amounts actually issued, in cents, as recorded in the payment ledger. Do not copy the authorized or expected amounts from the finding.'),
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
    backToQueue(),
    h('h2', { tabindex: '-1' }, `QC review ${finding.reviewNo} · ${finding.sampleMonth}`),
    linkToCase(item),
    h('p', {}, correctionStates[item.status]),
    h('p', {}, `Supervisor: ${item.supervisor} · Assigned worker: ${item.assignee ?? 'Not yet assigned'}`),
    h('div', { class: 'pc-rule' }, h('h3', {}, 'Saved quality-control finding (read only)'),
      h('p', {}, `Review round ${finding.round}: the review found that the authorized amount was too low.`),
      h('p', {}, `${money(finding.authorizedCents)} recorded as authorized · ${money(finding.expectedCents)} expected by the review · ${money(finding.varianceCents)} difference`),
      qcFindingHelp(),
      h('p', {}, finding.citation),
      h('p', {}, `The quality-control record shows a send on ${new Date(finding.sendRecordedAt).toLocaleString()}. It does not show federal acceptance.`)),
    item.sourceReview?.regionalReturnAt
      ? h('p', { class: 'pc-status-error', role: 'status' }, 'The Regional Office returned this review. The original finding and payment evidence are kept as recorded. Reconcile this follow-up with your QC and issuance offices before taking further action.')
      : item.sourceReview?.unavailable
        ? h('p', { role: 'status' }, 'The QC system could not confirm whether this review was returned. Reload the follow-up before continuing.')
        : null,
    h('h3', {}, 'Evidence of payment'), issuanceSummary(item), submitted,
    ...(item.sourceReview?.regionalReturnAt || item.sourceReview?.unavailable ? [] : roleActions(item))),
  h('section', { class: 'pc-panel' }, h('h2', {}, 'Follow-up history'),
    h('ol', { class: 'pc-list' }, item.history.map((entry) => h('li', {},
      h('strong', {}, eventNames[entry.action]), ` · ${entry.actor} · ${new Date(entry.at).toLocaleString()}`,
      entry.target ? h('p', {}, `Assigned to ${entry.target}`) : null,
      entry.detail.instructions || entry.detail.reason ? h('p', {}, entry.detail.instructions ?? entry.detail.reason) : null,
      entry.action === 'submit-evidence' ? h('p', {}, `${entry.detail.reference}: ${money(entry.detail.originalIssuedCents)} original and ${money(entry.detail.supplementalIssuedCents)} supplemental reported.`) : null)))));
}

function renderQueue(corrections, returnTo) {
  const groups = groupQueueEntries(corrections, (item) => item.status);
  const heading = h('h2', { tabindex: '-1' }, 'Your SNAP follow-up');
  const target = corrections.find((item) => item.id === returnTo?.id);
  let targetLink;
  let originSummary;
  const sections = [...groups].map(([state, items]) => {
    const open = state === target?.status || (returnTo?.disclosures?.[state] ?? (items.length === 1 && state !== 'confirmed'));
    const section = queueGroup(state,
      `${correctionStates[state]} · ${items.length} ${items.length === 1 ? 'follow-up' : 'follow-ups'}`,
      items.map((item) => {
        const link = h('a', { href: correctionUrl(item.id), onclick: (event) => openCorrection(event, item) },
          `Review ${item.finding.reviewNo} · ${item.finding.sampleMonth}`);
        if (item === target) targetLink = link;
        return h('article', { class: 'pc-rule' }, h('h3', {}, link), h('p', {}, item.caseReference));
      }), { open });
    if (state === returnTo?.group) originSummary = section.querySelector('summary');
    return section;
  });
  content.replaceChildren(h('section', { class: 'pc-panel' }, heading,
    sections.length ? sections : h('p', {}, 'No SNAP QC corrections are currently assigned to you.')));
  if (returnTo) (targetLink ?? originSummary ?? heading).focus();
}

async function load({ focus = false } = {}) {
  const version = ++loadVersion;
  const id = requestedCorrection();
  currentId = id;
  const returnTo = history.state?.qcQueueReturn;
  content.replaceChildren();
  status('Loading SNAP QC follow-up…');
  try {
    if (id) {
      const item = await api(`${base}/${encodeURIComponent(id)}`);
      if (version !== loadVersion) return;
      renderDetail(item);
      if (focus) content.querySelector('h2').focus();
    } else {
      const { corrections } = await api(base);
      if (version !== loadVersion) return;
      renderQueue(corrections, returnTo);
    }
    status('');
  } catch (error) {
    if (version !== loadVersion) return;
    const retry = h('button', { type: 'button', class: 'button button-secondary',
      onclick: () => load({ focus: true }) }, 'Retry');
    content.replaceChildren(id ? backToQueue() : null, id ? ' ' : null, retry);
    if (focus || returnTo) retry.focus();
    status(error.message, true);
  }
}

async function start() {
  const session = await requireStaff();
  applyAgencyBranding(session);
  document.getElementById('staff-name').textContent = session.user.displayName;
  wireSignOut(document.getElementById('sign-out'));
  window.addEventListener('popstate', () => {
    if (currentId !== requestedCorrection()) void load({ focus: true });
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void load();
  });
  await load({ focus: history.state?.qcFromQueue === true });
}

start().catch((error) => status(error.message, true));
