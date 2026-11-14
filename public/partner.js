// The partner portal. A partner loads a private key, reads a sign-in sheet, approves each row, and the page signs
// and sends the approved rows. Nothing is sent until a person on the partner's staff approves the row.
import { h, api, applyAgencyBranding } from './shared.js';
import { buildRecord, exemptionProblems, importPrivateKey, newBatchId, readSheet, recordIdFor, rowProblems, signRecord } from './partnerImport.js';
import { mountProgramEvidence } from './program-partner-submit.js';

const HELD_BACK = new Set(['treatment_program']); // substance treatment records wait for legal review (42 CFR Part 2)

const state = { partnerId: '', key: null, keyNotice: '', rules: null, rows: [], batchId: newBatchId(), nextLine: 1, confirmed: false, notice: '' };
const sections = document.getElementById('sections');
const live = h('div', { 'aria-live': 'polite' });
const reviewHost = h('div');

function field(id, label, input, hint) {
  return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}
const message = (kind, title, text) => h('div', { class: `message message-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, h('strong', {}, title), text ? h('p', {}, text) : null);

function problemsFor(row) {
  if (!state.rules) return ['The rules have not loaded.'];
  if (row.kind === 'exemption') return exemptionProblems(row, { codes: state.rules.exemptions.map((e) => e.code).filter((c) => !HELD_BACK.has(c)) });
  return rowProblems(row, { activities: state.rules.activities.map((a) => a.code), maximumHours: state.rules.maximumHoursInOneRecord });
}

function addRow(row) {
  const line = row.line ?? state.nextLine;
  state.nextLine = Math.max(state.nextLine, line) + 1;
  state.rows.push({ kind: 'hours', approved: false, result: null, ...row, line });
  state.confirmed = false;
}

// Step 1: who is sending
function identitySection() {
  const status = h('p', { class: 'section-note', role: 'status' }, state.keyNotice || (state.key
    ? 'Key loaded in this browser. It is not sent anywhere and is forgotten when you close the page.' : 'No key loaded.'));
  const partnerId = h('input', { class: 'input', id: 'partner-id', name: 'partnerId', type: 'text', autocomplete: 'off', placeholder: 'food-bank-12' });
  partnerId.addEventListener('input', () => { state.partnerId = partnerId.value.trim(); state.confirmed = false; render(); });
  const keyFile = h('input', { class: 'input input-wide', id: 'key-file', type: 'file', accept: '.key,.pem,text/plain' });
  keyFile.addEventListener('change', async () => {
    state.key = null;
    state.keyNotice = '';
    state.confirmed = false;
    const file = keyFile.files[0];
    if (!file) { status.textContent = 'No key loaded.'; render(); return; }
    try {
      state.key = await importPrivateKey(await file.text());
      status.textContent = 'Key loaded in this browser. It is not sent anywhere and is forgotten when you close the page.';
    } catch (error) {
      state.keyNotice = error.message;
      status.textContent = error.message;
    }
    render();
  });
  return h('section', { class: 'section' }, h('h2', {}, '1. Your organization'),
    h('div', { class: 'form-grid' },
      field('partner-id', 'Partner ID', partnerId, 'The ID registered for your synthetic test organization.'),
      field('key-file', 'Private key file', keyFile, 'The test .key file from partner-sign.js. This app holds the matching public key.')),
    status, h('button', { type: 'button', class: 'button button-secondary', onclick: () => {
      state.key = null; state.keyNotice = ''; state.partnerId = ''; state.rows = []; state.confirmed = false;
      keyFile.value = ''; partnerId.value = ''; status.textContent = 'Partner key and draft rows cleared from this page.'; render();
    } }, 'Clear key and drafts'));
}

// Step 2: the sheet
function sheetSection() {
  const file = h('input', { class: 'input input-wide', id: 'sheet-file', type: 'file', accept: '.csv,text/csv' });
  const note = h('p', { class: 'section-note', role: 'status' }, 'Columns: personId, month (YYYY-MM), activity, hours. Export a spreadsheet as CSV.');
  file.addEventListener('change', async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    try {
      const sheet = readSheet(await chosen.text());
      state.batchId = newBatchId();
      state.rows = state.rows.filter((r) => r.kind !== 'hours' || r.manual);
      for (const row of sheet) addRow({ ...row });
      note.textContent = `${sheet.length} rows read. Nothing is approved yet.`;
    } catch (error) {
      note.textContent = error.message;
    }
    render();
  });
  const personId = h('input', { class: 'input', id: 'h-person', type: 'text', autocomplete: 'off' });
  const month = h('input', { class: 'input', id: 'h-month', type: 'month' });
  const activity = h('select', { class: 'input', id: 'h-activity' }, (state.rules?.activities ?? []).map((a) => h('option', { value: a.code }, `${a.label} (${a.code})`)));
  const hours = h('input', { class: 'input', id: 'h-hours', type: 'number', min: 0, step: 1, inputmode: 'numeric' });
  const manual = h('form', { class: 'disclosure-body' },
    h('div', { class: 'form-grid' }, field('h-person', 'Person ID', personId), field('h-month', 'Month', month), field('h-activity', 'Activity', activity), field('h-hours', 'Hours', hours)),
    h('div', { class: 'button-row' }, h('button', { class: 'button button-secondary', type: 'submit' }, 'Add this row')));
  manual.addEventListener('submit', (event) => {
    event.preventDefault();
    addRow({ personId: personId.value.trim(), month: month.value, activity: activity.value, hours: hours.value, manual: true });
    manual.reset();
    render();
  });
  return h('section', { class: 'section' }, h('h2', {}, '2. Hours'),
    field('sheet-file', 'Sign-in sheet (CSV)', file), note,
    h('details', { class: 'disclosure' }, h('summary', {}, 'Type a row by hand'), manual));
}

function exemptionSection() {
  const codes = (state.rules?.exemptions ?? []).filter((e) => !HELD_BACK.has(e.code));
  const personId = h('input', { class: 'input', id: 'x-person', type: 'text', autocomplete: 'off' });
  const code = h('select', { class: 'input input-wide', id: 'x-code' }, codes.map((e) => h('option', { value: e.code }, e.label)));
  const startsOn = h('input', { class: 'input', id: 'x-start', type: 'date' });
  const endsOn = h('input', { class: 'input', id: 'x-end', type: 'date' });
  const form = h('form', { class: 'disclosure-body' },
    h('div', { class: 'form-grid' }, field('x-person', 'Person ID', personId), field('x-code', 'Exemption', code, 'A category and dates only. Never enter a diagnosis.'), field('x-start', 'From', startsOn), field('x-end', 'Through', endsOn)),
    message('info', 'Held back for now', 'Drug or alcohol treatment program records are not offered here until they have a legal review under 42 CFR Part 2. Exemptions removed by Pub. L. 119-21 (homeless, veteran, former foster youth) are no longer accepted.'),
    h('div', { class: 'button-row' }, h('button', { class: 'button button-secondary', type: 'submit' }, 'Add this exemption')));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    addRow({ kind: 'exemption', personId: personId.value.trim(), code: code.value, startsOn: startsOn.value, endsOn: endsOn.value });
    form.reset();
    render();
  });
  return h('section', { class: 'section' }, h('h2', {}, 'Exemption'), h('details', { class: 'disclosure' }, h('summary', {}, 'Report an exemption'), form));
}

function describe(row) {
  return row.kind === 'exemption' ? `${row.code}, ${row.startsOn} to ${row.endsOn}` : `${row.month}, ${row.activity}, ${row.hours} hours`;
}

// Step 3: review and send
function reviewSection() {
  const rows = state.rows;
  const approvedRows = rows.filter((r) => r.approved && !r.result?.ok);
  const confirm = h('input', { type: 'checkbox', id: 'confirm', name: 'confirm', checked: state.confirmed });
  confirm.addEventListener('change', () => { state.confirmed = confirm.checked; });
  const canSend = state.key && /^[A-Za-z0-9-]{3,64}$/.test(state.partnerId) && approvedRows.length > 0;
  const sendButton = h('button', { class: 'button', type: 'button', disabled: !canSend }, `Sign and submit ${approvedRows.length} ${approvedRows.length === 1 ? 'row' : 'rows'} for review`);
  const progress = h('p', { class: 'section-note', role: 'status' }, state.notice);
  sendButton.addEventListener('click', async () => {
    if (!confirm.checked) { progress.textContent = 'Tick the box to confirm these rows come from your own records and the people agreed to share them.'; return; }
    sendButton.disabled = true;
    state.notice = '';
    for (const row of approvedRows) {
      try {
        const record = buildRecord({ partnerId: state.partnerId, row, recordId: recordIdFor(state.batchId, row.line), issuedAt: new Date().toISOString() });
        const body = await signRecord(state.key, record);
        await api('/api/partner/records', { method: 'POST', body });
        row.result = { ok: true, text: 'Recorded for staff review' };
      } catch (error) {
        if (error.code === 'rate_limited') {
          // The local API asked for a pause. Leave untried rows approved without repeating accepted rows.
          state.notice = error.message;
          break;
        }
        row.result = error.code === 'duplicate_record' ? { ok: true, text: 'Already recorded for staff review' } : { ok: false, text: error.message };
      }
      row.approved = row.result.ok ? false : row.approved;
    }
    state.confirmed = false;
    render();
  });
  const table = rows.length === 0 ? h('p', { class: 'section-note' }, 'No rows yet.') : h('div', { class: 'table-wrap' }, h('table', { class: 'sheet' },
    h('thead', {}, h('tr', {}, ['Approve', 'Row', 'Person', 'Detail', 'Check'].map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, rows.map((row) => {
      const problems = problemsFor(row);
      const box = h('input', { type: 'checkbox', 'aria-label': `Approve row ${row.line}`, checked: row.approved, disabled: problems.length > 0 || row.result?.ok });
      box.addEventListener('change', () => { row.approved = box.checked; render(); });
      const verdict = row.result ? h('span', { class: `chip ${row.result.ok ? 'chip-done' : 'chip-check'}` }, row.result.text)
        : problems.length > 0 ? h('span', {}, h('span', { class: 'chip chip-check' }, 'Fix first'), ' ', problems.join(' '))
        : h('span', { class: 'chip chip-ready' }, 'Ready to approve');
      return h('tr', {}, h('td', {}, box), h('td', {}, String(row.line)), h('td', {}, row.personId || '(blank)'), h('td', {}, describe(row)), h('td', {}, verdict,
        !row.result?.ok ? h('button', { type: 'button', class: 'button button-secondary', 'aria-label': `Remove row ${row.line}`, onclick: () => {
          state.rows = state.rows.filter((entry) => entry !== row); state.confirmed = false; render();
        } }, 'Remove') : null));
    }))));
  const approveAll = h('button', { class: 'button button-secondary', type: 'button' }, 'Approve every row that passes');
  approveAll.addEventListener('click', () => { for (const row of rows) if (!row.result?.ok && problemsFor(row).length === 0) row.approved = true; render(); });
  return h('section', { class: 'section' }, h('h2', {}, '3. Review and submit for agency review'),
    h('p', { class: 'section-note' }, 'Rows with a problem cannot be approved. Remove and re-enter a row, or fix the sheet and load it again. The platform checks the signature, partner type, consent and rules on every row. Acceptance only records evidence for staff review; it is not a final decision or official reporting through the agency’s state system.'),
    table,
    h('div', { class: 'button-row' }, approveAll),
    h('label', { class: 'check' }, confirm, 'These rows come from our own records, and the people named agreed to share them with us.'),
    h('div', { class: 'button-row' }, sendButton), progress);
}

// Only the review table is rebuilt on each change, so typed values and chosen files stay where they are.
function render() {
  reviewHost.replaceChildren(reviewSection());
}

async function loadRules() {
try {
  const session = await api('/api/session');
  applyAgencyBranding(session);
  document.getElementById('agency-title').textContent = `${session.agencyName} Partner workspace`;
  document.title = `${session.agencyName} · Partner evidence`;
  state.rules = await api('/api/partner/rules');
  const activity = document.getElementById('h-activity');
  if (activity) activity.replaceChildren(...state.rules.activities.map((a) => h('option', { value: a.code }, `${a.label} (${a.code})`)));
  const exemption = document.getElementById('x-code');
  if (exemption) exemption.replaceChildren(...state.rules.exemptions.filter((item) => !HELD_BACK.has(item.code)).map((item) => h('option', { value: item.code }, item.label)));
  live.replaceChildren();
} catch (error) {
  live.replaceChildren(message('error', 'Could not load the rules', error.message),
    h('button', { type: 'button', class: 'button button-secondary', onclick: async () => { await loadRules(); render(); } }, 'Retry loading rules'));
}
}
await loadRules();
sections.replaceChildren(identitySection(), sheetSection(), exemptionSection(), reviewHost, live);
render();
mountProgramEvidence(sections, () => ({ partnerId: state.partnerId, key: state.key }));
