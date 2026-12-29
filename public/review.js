// Staff review of partner records. Nothing a partner sends counts until staff approve it here.
// The default queue is oldest first; optional groups use only the existing person ID.
import { h, api, applyAgencyBranding, formatDateTime, requireStaff, wireSignOut } from './shared.js';
import { consentAccessEntry, partnerAdministration } from './partnerAccess.js';
import { partnerEvaluationsPanel } from './partnerEvaluations.js';
import { groupQueueEntries, openQueueGroups, queueGroup } from './review-queue-groups.js';

const state = { filter: 'pending', records: [], selected: null, ledger: null, evaluationPanel: null, busy: false };
const endingSoon = h('section', { class: 'section' });
const queueList = document.getElementById('queue-list');
const queueSummary = document.getElementById('queue-summary');
const detail = document.getElementById('detail');
const filter = document.getElementById('queue-filter');
const layout = document.getElementById('queue-layout');

const keyOf = (record) => `${record.partnerId}/${record.recordId}`;
const STATUS_CHIP = new Map([['pending', ['chip-check', 'Waiting']], ['approved', ['chip-done', 'Approved']], ['declined', ['chip-hold', 'Declined']]]);
const MONTH_CHIP = new Map([['met', ['chip-done', 'Met the hours']], ['short', ['chip-check', 'Short of the hours']], ['exempt', ['chip-ready', 'Exempt']],
  ['unknown', ['chip-check', 'Unknown: no rule file covers this month']]]);

function describe(record) {
  const d = record.detail;
  const program = record.program === 'medicaid' ? 'Medicaid' : 'SNAP';
  return record.recordType === 'hours' ? `${program}, ${d.month}: ${d.hours} hours of ${d.activity}` : `${program}, ${d.code}, ${d.startsOn} to ${d.endsOn}`;
}

const row = (label, value) => h('div', { class: 'box-row' }, h('span', { class: 'label' }, label), h('span', { class: 'value' }, value));
const statusChip = (status) => h('span', { class: `chip ${STATUS_CHIP.get(status)[0]}` }, STATUS_CHIP.get(status)[1]);

function renderQueue() {
  const grouped = layout.value === 'person';
  const count = state.records.length;
  const groups = grouped ? groupQueueEntries(state.records, (record) => record.personId) : null;
  queueSummary.textContent = count === 0 ? 'Nothing here.' : `${count} ${count === 1 ? 'record' : 'records'}${grouped
    ? ` for ${groups.size} ${groups.size === 1 ? 'person' : 'people'}. Groups are ordered by their oldest record in this view.`
    : ', oldest first.'}`;
  const recordButton = (record) => {
    const selected = state.selected && keyOf(state.selected) === keyOf(record);
    const button = h('button', { type: 'button', class: 'queue-row queue-row-stack', 'aria-current': selected ? 'true' : null },
      h('span', { class: 'queue-row-name' }, record.partnerName),
      h('span', { class: 'queue-row-meta' }, describe(record)),
      h('span', { class: 'queue-row-meta' }, `${grouped ? 'Received' : `Person ${record.personId}, received`} ${formatDateTime(record.receivedAt)}`),
      statusChip(record.reviewStatus));
    button.addEventListener('click', () => select(record, { focusRow: true }));
    return button;
  };
  const openGroups = openQueueGroups(queueList);
  const rows = count ? grouped ? [...groups].map(([person, records]) =>
    queueGroup(person, `Person ${person} · ${records.length} ${records.length === 1 ? 'record' : 'records'}`,
      records.map(recordButton), { open: openGroups.has(String(person)) || state.selected?.personId === person }))
    : state.records.map(recordButton) : [h('p', { class: 'section-note', role: 'status' }, state.filter === 'pending'
    ? 'No records are waiting. Partners need the person’s consent before submitting; new records will appear here for human review.'
    : `No ${state.filter} records are available. Choose another status or check again later.`)];
  queueList.replaceChildren(...rows);
}

function messageBox(kind, title, text) {
  return h('div', { class: `message message-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, h('strong', {}, title), text ? h('p', {}, text) : null);
}

const CONSENT_LABEL = new Map([['active', ['chip-done', 'Active']], ['ending_soon', ['chip-check', 'Ends soon']], ['expired', ['chip-hold', 'Ended']], ['revoked', ['chip-hold', 'Revoked']]]);
const day = (iso) => String(iso).slice(0, 10);

function consentBox(consents) {
  if (!consents || consents.length === 0) return null;
  return h('div', { class: 'box' }, h('div', { class: 'box-title' }, h('strong', {}, 'Consent to share records')),
    consents.map((consent) => {
      const [cls, label] = CONSENT_LABEL.get(consent.status);
      return row(consent.partnerName, h('span', {}, h('span', { class: `chip ${cls}` }, label), consent.status === 'revoked' ? ` revoked ${day(consent.revokedAt)}` : ` through ${day(consent.expiresAt)}`));
    }));
}

function ledgerSection(ledger) {
  if (!ledger || ledger.entries.length === 0) return h('p', { class: 'section-note' }, 'No records for this person yet.');
  const entries = h('div', { class: 'table-wrap' }, h('table', { class: 'sheet' },
    h('thead', {}, h('tr', {}, ['Record', 'Source', 'Review', 'Notes'].map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, ledger.entries.map((entry) => h('tr', {},
      h('td', {}, describe(entry), h('br'), h('span', { class: 'section-note' }, entry.citation ?? 'No citation')),
      h('td', {}, `${entry.partnerName} (${entry.partnerType})`, h('br'), h('span', { class: 'section-note' }, `${entry.recordId}, received ${formatDateTime(entry.receivedAt)}`)),
      h('td', {}, statusChip(entry.reviewStatus), entry.reviewedBy ? h('span', { class: 'section-note' }, ` ${entry.reviewedBy}, ${formatDateTime(entry.reviewedAt)}`) : null, entry.reviewNote ? h('p', { class: 'section-note' }, entry.reviewNote) : null),
      h('td', {}, entry.flags.length === 0 ? '' : entry.flags.map((flag) => h('p', { class: 'section-note' }, flag))))))));
  const months = ledger.monthlyStatus?.months ?? [];
  return h('div', { class: 'section-body' },
    consentBox(ledger.consents),
    ledger.needsAttention > 0 ? messageBox('warning', `${ledger.needsAttention} ${ledger.needsAttention === 1 ? 'record needs' : 'records need'} attention`, 'See the notes column.') : null,
    entries,
    months.length > 0 ? h('div', { class: 'box' }, months.map((month) => {
      const [cls, label] = MONTH_CHIP.get(month.status);
      return row(month.month, h('span', {}, h('span', { class: `chip ${cls}` }, label), ` ${month.hours} hours`, month.pendingRecords > 0 ? ` (${month.pendingRecords} waiting for review)` : ''));
    })) : null,
    h('p', { class: 'footnote' }, ledger.monthlyStatus?.note ?? ''));
}

// Staff give a person a one-time code after checking who they are. The code is shown once, so it has to be read out or handed over now.
function accessCodeBox(personId) {
  const out = h('div', { 'aria-live': 'polite' });
  const button = h('button', { type: 'button', class: 'button button-secondary' }, 'Give this person an access code');
  button.addEventListener('click', async () => {
    try {
      const issued = await api(`/api/admin/people/${personId}/access-code`, { method: 'POST', body: {} });
      out.replaceChildren(messageBox('success', `Access code: ${issued.code}`, `Give it to the person in private, after you check who they are. It works once, ends ${formatDateTime(issued.expiresAt)}, and replaces any earlier code. They sign in at /consent.html.`));
    } catch (error) {
      out.replaceChildren(messageBox('error', 'No code made', error.message));
    }
  });
  return h('div', {}, h('p', { class: 'section-note' }, 'The person chooses who may send records at the consent page. They need a code from you to sign in.'), h('div', { class: 'button-row' }, button), out);
}

function decisionForm(record) {
  const note = h('textarea', { class: 'input', id: 'review-note', name: 'note', maxlength: 500, 'aria-describedby': 'note-hint' });
  const out = h('div', { 'aria-live': 'polite' });
  const act = async (decision) => {
    if (state.busy) return;
    state.busy = true;
    try {
      await api(`/api/admin/partner-records/${record.partnerId}/${record.recordId}/review`, { method: 'POST', body: { decision, note: note.value } });
      state.busy = false;
      await load(keyOf(record));
    } catch (error) {
      state.busy = false;
      out.replaceChildren(messageBox('error', 'Not saved', error.message));
    }
  };
  const approve = h('button', { type: 'button', class: 'button' }, 'Approve');
  const decline = h('button', { type: 'button', class: 'button button-secondary' }, 'Decline');
  approve.addEventListener('click', () => act('approve'));
  decline.addEventListener('click', () => act('decline'));
  return h('section', { class: 'decision' }, h('h2', {}, 'Your decision'),
    h('p', { class: 'section-note' }, 'The signature, the partner type and the person\'s consent were checked when this arrived. Check what the state already knows about this person first. A partner record fills a gap that state data leaves.'),
    h('div', { class: 'field' }, h('label', { for: 'review-note' }, 'Note'), note, h('span', { class: 'hint', id: 'note-hint' }, 'Required to decline. Up to 500 characters.')),
    h('div', { class: 'button-row' }, approve, decline), out);
}

async function select(record, { focusRow = false } = {}) {
  state.selected = record;
  state.ledger = null;
  state.evaluationPanel = null;
  renderQueue();
  if (focusRow) queueList.querySelector('[aria-current="true"]')?.focus({ preventScroll: true });
  render();
  try {
    const ledger = await api(`/api/admin/people/${record.personId}/ledger`);
    if (keyOf(state.selected ?? {}) !== keyOf(record)) return;
    state.ledger = ledger;
    state.evaluationPanel = partnerEvaluationsPanel(record.personId, ledger);
  } catch (error) {
    if (keyOf(state.selected ?? {}) !== keyOf(record)) return;
    detail.append(messageBox('error', 'Could not load the ledger', error.message),
      h('button', { type: 'button', class: 'button button-secondary', onclick: () => select(record) }, 'Retry ledger'));
    return;
  }
  render();
}

function signedReportBox(personId, ledger) {
  const defaultMonths = [
    ...(ledger?.monthlyStatus?.months ?? []),
    ...(ledger?.medicaidMonthlyStatus?.months ?? []),
  ].map((item) => item.month).sort();
  const program = h('select', { class: 'input', id: 'report-program' },
    h('option', { value: 'snap' }, 'SNAP'),
    h('option', { value: 'medicaid' }, 'Medicaid'));
  const from = h('input', { class: 'input', id: 'report-from', type: 'month', required: true, value: defaultMonths[0] ?? '' });
  const to = h('input', { class: 'input', id: 'report-to', type: 'month', required: true, value: defaultMonths.at(-1) ?? '' });
  const output = h('div', { 'aria-live': 'polite' });
  const generate = h('button', { type: 'submit', class: 'button button-secondary' }, 'Generate signed state report');
  let downloadUrl = null;
  const form = h('form', { class: 'disclosure-body', onsubmit: async (event) => {
    event.preventDefault();
    generate.disabled = true;
    output.textContent = 'Generating signed determination support report…';
    try {
      const envelope = await api(`/api/admin/people/${encodeURIComponent(personId)}/partner-report`, {
        method: 'POST',
        body: { program: program.value, from: from.value, to: to.value },
      });
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
      const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
      downloadUrl = URL.createObjectURL(blob);
      const summary = envelope.report.cmsAuditSummary;
      output.replaceChildren(
        messageBox(
          'success',
          'Signed report ready',
          `Program ${envelope.report.program}, ${envelope.report.period.from} to ${envelope.report.period.to}. Key fingerprint ${envelope.keyFingerprint}. ${envelope.report.approvedRecords.length} approved records (${summary.completeRecords} audit complete, ${summary.incompleteRecords} missing contact or description fields).`,
        ),
        h('a', { class: 'button button-secondary', href: downloadUrl, download: `partner-report-${personId}-${envelope.report.program}-${envelope.report.period.from}.json` }, 'Download signed JSON report'),
      );
    } catch (error) {
      output.replaceChildren(messageBox('error', 'Could not generate report', error.message));
    } finally {
      generate.disabled = false;
    }
  } },
  h('div', { class: 'form-grid' },
    h('div', { class: 'field' }, h('label', { for: 'report-program' }, 'Program'), program),
    h('div', { class: 'field' }, h('label', { for: 'report-from' }, 'From month'), from),
    h('div', { class: 'field' }, h('label', { for: 'report-to' }, 'Through month'), to)),
  h('div', { class: 'button-row' }, generate), output);
  return h('details', { class: 'disclosure' },
    h('summary', {}, 'Generate signed state report'),
    form);
}

function formatContactSummary(record) {
  const poc = record.partnerPointOfContact;
  const parts = [
    record.partnerAddress ?? null,
    poc ? [poc.name, poc.email, poc.phone].filter(Boolean).join(', ') : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Not recorded';
}

function render() {
  const record = state.selected;
  if (!record) {
    detail.replaceChildren(h('div', { class: 'detail-head' }, h('div', {}, h('h1', {}, 'Partner records'),
      h('p', {}, 'Pick a record to see where it came from and everything else on file for the person. A record can add hours or show an exemption. It cannot report a failure.'))),
      endingSoon);
    return;
  }
  detail.replaceChildren(...[
    h('div', { class: 'detail-head' }, h('div', {}, h('h1', {}, describe(record)), h('p', {}, `Person ${record.personId}`)), statusChip(record.reviewStatus)),
    h('div', { class: 'box' },
      row('Sent by', `${record.partnerName} (${record.partnerType})`),
      row('Partner contact', formatContactSummary(record)),
      row('Record', record.recordId),
      record.detail?.activityDescription ? row('Activity description', record.detail.activityDescription) : null,
      record.consentReference ? row('Consent reference', record.consentReference) : null,
      row('Rule', record.citation ?? 'No citation in the rule file'),
      row('Received', formatDateTime(record.receivedAt)),
      record.replaces ? row('Corrects', record.replaces) : null,
      record.reviewedBy ? row('Reviewed by', `${record.reviewedBy}, ${formatDateTime(record.reviewedAt)}`) : null),
    record.reviewStatus === 'pending' ? decisionForm(record) : null,
    h('section', { class: 'section' }, h('h2', {}, 'Case ledger'),
      h('p', { class: 'section-note' }, 'Every record for this person, with its source and who reviewed it. Approved records are checked again if the partner is suspended or the person revokes consent.'),
      state.ledger ? ledgerSection(state.ledger) : h('p', { class: 'section-note', role: 'status' }, 'Loading...'),
      state.evaluationPanel,
      signedReportBox(record.personId, state.ledger),
      accessCodeBox(record.personId)),
  ].filter(Boolean));
}

async function load(keepKey) {
  queueList.setAttribute('aria-busy', 'true');
  queueSummary.textContent = 'Loading partner records…';
  try {
    state.records = (await api(`/api/admin/partner-records?status=${state.filter}`)).records;
  } catch (error) {
    queueSummary.textContent = 'Partner records could not be loaded.';
    queueList.replaceChildren(messageBox('error', 'Could not load records', error.message),
      h('button', { type: 'button', class: 'button button-secondary', onclick: () => load(keepKey) }, 'Retry records'));
    queueList.setAttribute('aria-busy', 'false');
    return;
  }
  queueList.setAttribute('aria-busy', 'false');
  const same = keepKey ? state.records.find((r) => keyOf(r) === keepKey) : null;
  state.selected = same ?? state.selected;
  if (state.selected && !state.records.some((r) => keyOf(r) === keyOf(state.selected))) {
    // The record left this filter (it was reviewed). Show it from the full list so the reviewer sees the result.
    const all = (await api('/api/admin/partner-records?status=all')).records;
    state.selected = all.find((r) => keyOf(r) === keyOf(state.selected)) ?? null;
  }
  renderQueue();
  if (state.selected) await select(state.selected);
  else render();
}

filter.addEventListener('change', () => { state.filter = filter.value; state.selected = null; load(); });
layout.addEventListener('change', renderQueue);
async function loadEndingSoon() {
  try {
    const { consents } = await api('/api/admin/consents?status=ending_soon');
    endingSoon.replaceChildren(h('h2', {}, 'Consents ending within 30 days'),
      consents.length === 0 ? h('p', { class: 'section-note' }, 'None.') : h('div', { class: 'box' }, consents.map((consent) => row(`${consent.partnerName}, person ${consent.personId}`, `through ${day(consent.expiresAt)}`))),
      h('p', { class: 'section-note' }, 'After a consent ends the partner can no longer send records for that person. The person can give it again for up to a year.'));
  } catch (error) {
    endingSoon.replaceChildren(messageBox('error', 'Could not load consents', error.message),
      h('button', { type: 'button', class: 'button button-secondary', onclick: loadEndingSoon }, 'Retry consent status'));
  }
}

const session = await requireStaff();
applyAgencyBranding(session, { pageLabel: 'Partner review' });
document.getElementById('reviewer-name').textContent = session.user.displayName;
wireSignOut(document.getElementById('sign-out'));
document.getElementById('page').before(h('section', { class: 'applicant', 'aria-label': 'Partner and person access' },
  consentAccessEntry(), session.user.role === 'admin' ? partnerAdministration() : null));
render();
loadEndingSoon();
load();
