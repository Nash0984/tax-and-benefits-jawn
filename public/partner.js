// The partner portal. A partner staff member selects an authorized organization, loads its private key, reviews a sheet, and signs
// and sends the reviewed rows. Nothing is sent until partner staff confirm the submission.
import { h, api, applyAgencyBranding } from './shared.js';
import { buildRecord, exemptionProblems, importPrivateKey, newBatchId, readSheet, recordIdFor, rowProblems, signRecord } from './partnerImport.js';
import { mountProgramEvidence } from './program-partner-submit.js';

const HELD_BACK = new Set(['treatment_program']); // substance treatment records wait for legal review (42 CFR Part 2)

const state = { partnerId: '', memberships: [], key: null, keyNotice: '', rules: null, rows: [], batchId: newBatchId(), nextLine: 1, confirmed: false, notice: '' };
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
  return rowProblems(row, {
    activities: state.rules.activities.map((a) => a.code),
    activityDescriptions: (state.rules.activityDescriptions ?? []).map((item) => item.code),
    maximumHours: state.rules.maximumHoursInOneRecord,
  });
}

function addRow(row) {
  const line = row.line ?? state.nextLine;
  state.nextLine = Math.max(state.nextLine, line) + 1;
  state.rows.push({ kind: 'hours', approved: false, result: null, ...row, line });
  state.confirmed = false;
}

// Step 1: select an organization already linked to this person's account.
function identitySection() {
  const status = h('p', { class: 'section-note', role: 'status' }, state.keyNotice || (state.key
    ? 'Organization key loaded in this tab. It is not uploaded. Clear it before leaving a shared device.' : 'No organization key loaded.'));
  const partnerId = h('select', { class: 'input input-wide', id: 'partner-id', name: 'partnerId', required: true },
    state.memberships.map((membership) => h('option', { value: membership.partnerId }, membership.partnerName)));
  partnerId.value = state.partnerId;
  const keyFile = h('input', { class: 'input input-wide', id: 'key-file', type: 'file', accept: '.key,.pem,text/plain' });
  partnerId.disabled = state.memberships.length < 2;
  partnerId.addEventListener('change', () => {
    if (partnerId.value === state.partnerId) return;
    state.partnerId = partnerId.value;
    state.key = null;
    state.rows = [];
    state.confirmed = false;
    state.batchId = newBatchId();
    state.nextLine = 1;
    keyFile.value = '';
    state.keyNotice = 'Organization changed. Load the matching organization signing key.';
    status.textContent = state.keyNotice;
    render();
  });
  keyFile.addEventListener('change', async () => {
    state.key = null;
    state.keyNotice = '';
    state.confirmed = false;
    const file = keyFile.files[0];
    if (!file) { status.textContent = 'No organization key loaded.'; render(); return; }
    try {
      state.key = await importPrivateKey(await file.text());
      status.textContent = 'Organization key loaded in this tab. It is not uploaded. Clear it before leaving a shared device.';
    } catch (error) {
      state.keyNotice = error.message;
      status.textContent = error.message;
    }
    render();
  });
  return h('section', { class: 'section' }, h('h2', {}, '1. Your partner organization'),
    h('div', { class: 'form-grid' },
      field('partner-id', 'Organization', partnerId, 'Only organizations that granted your account access appear here.'),
      field('key-file', 'Organization signing key', keyFile, 'Use the private key provided by your organization. It signs evidence but does not sign you in.')),
    status, h('button', { type: 'button', class: 'button button-secondary', onclick: () => {
      state.key = null; state.keyNotice = ''; state.partnerId = ''; state.rows = []; state.confirmed = false;
      keyFile.value = ''; partnerId.value = state.memberships[0]?.partnerId ?? ''; state.partnerId = partnerId.value;
      status.textContent = 'Organization key and page entries cleared.'; render();
    } }, 'Clear key and page entries'));
}

// Step 2: the sheet
function sheetSection() {
  const file = h('input', { class: 'input input-wide', id: 'sheet-file', type: 'file', accept: '.csv,text/csv' });
  const note = h('p', { class: 'section-note', role: 'status' },
    'Choose a CSV with columns personId, month (YYYY-MM), activity and hours (optional: activityDescription, consentReference). It is read in this browser; rows are sent only after you review and confirm them.');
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
  const consentReference = h('input', { class: 'input', id: 'h-consent-reference', type: 'text', autocomplete: 'off', placeholder: 'Optional UUID from consent page' });
  const month = h('input', { class: 'input', id: 'h-month', type: 'month' });
  const activity = h('select', { class: 'input', id: 'h-activity' }, (state.rules?.activities ?? []).map((a) => h('option', { value: a.code }, `${a.label} (${a.code})`)));
  const activityDescription = h('select', { class: 'input', id: 'h-activity-description' },
    h('option', { value: '' }, 'None selected'),
    ...(state.rules?.activityDescriptions ?? []).map((item) => h('option', { value: item.code }, item.label)));
  const hours = h('input', { class: 'input', id: 'h-hours', type: 'number', min: 0, step: 1, inputmode: 'numeric' });
  const handoffText = h('textarea', { class: 'input input-wide', id: 'h-handoff-packet', rows: '3', spellcheck: 'false' });
  const handoffStatus = h('p', { class: 'section-note', role: 'status', 'aria-live': 'polite' });
  const applyHandoff = h('button', { type: 'button', class: 'button button-secondary', onclick: () => {
    try {
      const parsed = JSON.parse(handoffText.value);
      if (!parsed || typeof parsed !== 'object' || typeof parsed.personId !== 'string' || typeof parsed.consentReference !== 'string') {
        throw new Error('Paste the complete handoff JSON from the person’s consent page.');
      }
      if (parsed.partnerId && state.partnerId && parsed.partnerId !== state.partnerId) {
        throw new Error(`This handoff packet is for organization ${parsed.partnerId}, not ${state.partnerId}.`);
      }
      personId.value = parsed.personId;
      consentReference.value = parsed.consentReference;
      handoffStatus.textContent = `Prefilled person ID ${parsed.personId} and consent reference.`;
    } catch (error) {
      handoffStatus.textContent = error.message;
    }
  } }, 'Apply handoff packet');
  const manual = h('form', { class: 'disclosure-body' },
    h('details', { class: 'disclosure' },
      h('summary', {}, 'Paste person handoff from consent page'),
      h('div', { class: 'disclosure-body' },
        field('h-handoff-packet', 'Handoff JSON packet', handoffText, 'Prefills the person ID and consent reference without storing diagnoses or free text.'),
        h('div', { class: 'button-row' }, applyHandoff), handoffStatus)),
    h('div', { class: 'form-grid' },
      field('h-person', 'Person ID', personId),
      field('h-consent-reference', 'Consent reference (optional)', consentReference),
      field('h-month', 'Month', month),
      field('h-activity', 'Activity', activity),
      field('h-activity-description', 'Activity description category (optional)', activityDescription, 'Select a controlled category. Do not enter health or personal details.'),
      field('h-hours', 'Hours', hours)),
    h('div', { class: 'button-row' }, h('button', { class: 'button button-secondary', type: 'submit' }, 'Add this row')));
  manual.addEventListener('submit', (event) => {
    event.preventDefault();
    const rowData = { personId: personId.value.trim(), month: month.value, activity: activity.value, hours: hours.value, manual: true };
    if (activityDescription.value) rowData.activityDescription = activityDescription.value;
    if (consentReference.value.trim()) rowData.consentReference = consentReference.value.trim();
    addRow(rowData);
    manual.reset();
    handoffStatus.textContent = '';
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
  if (row.kind === 'exemption') return `${row.code}, ${row.startsOn} to ${row.endsOn}`;
  const base = `${row.month}, ${row.activity}, ${row.hours} hours`;
  return row.activityDescription ? `${base} (${row.activityDescription})` : base;
}

// Step 3: review and send
function reviewSection() {
  const rows = state.rows;
  const approvedRows = rows.filter((r) => r.approved && !r.result?.ok);
  const confirm = h('input', { type: 'checkbox', id: 'confirm', name: 'confirm', checked: state.confirmed });
  const canSend = state.key && /^[A-Za-z0-9-]{3,64}$/.test(state.partnerId) && approvedRows.length > 0;
  const sendButton = h('button', { class: 'button', type: 'button', disabled: !canSend || !state.confirmed }, `Sign and submit ${approvedRows.length} ${approvedRows.length === 1 ? 'row' : 'rows'} for review`);
  confirm.addEventListener('change', () => {
    state.confirmed = confirm.checked;
    sendButton.disabled = !canSend || !state.confirmed;
  });
  const progress = h('p', { class: 'section-note', role: 'status' }, state.notice);
  sendButton.addEventListener('click', async () => {
    if (!confirm.checked) { progress.textContent = 'Tick the box to confirm these rows come from your own records and the people agreed to share them.'; return; }
    sendButton.disabled = true;
    state.notice = '';
    for (const row of approvedRows) {
      try {
        const record = buildRecord({ partnerId: state.partnerId, row, recordId: recordIdFor(state.batchId, row.line), issuedAt: new Date().toISOString() });
        const body = await signRecord(state.key, record);
        await api('/api/partner/portal/records', { method: 'POST', body });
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
    h('p', { class: 'section-note' }, 'Rows with a problem cannot be approved. Remove and re-enter a row, or fix the sheet and load it again. The agency checks the organization signature, partner authority, consent and rules. Staff review the received evidence and make any final case decision.'),
    table,
    h('div', { class: 'button-row' }, approveAll),
    h('label', { class: 'check' }, confirm, 'These rows come from our own records, and the people named agreed to share them with us.'),
    h('div', { class: 'button-row' }, sendButton), progress);
}

// Only the review table is rebuilt on each change, so typed values and chosen files stay where they are.
function render() {
  reviewHost.replaceChildren(reviewSection());
}

async function loadPartnerPortal() {
  const status = document.getElementById('partner-access-status');
  const signOut = document.getElementById('partner-sign-out');
  let failedStage = 'partner access';
  try {
    const session = await api('/api/partner/session');
    applyAgencyBranding(session, { pageLabel: 'Community partner portal' });
    if (session.clerkSignedIn && signOut) {
      signOut.hidden = false;
      signOut.addEventListener('click', () => window.location.assign('/sign-out'), { once: true });
    }
    if (!session.agencyId) {
      sections.replaceChildren(message('info', 'Open your agency’s partner link',
        'Use the partner access link provided by the agency that invited your organization.'));
      if (status) status.textContent = 'Your agency could not be identified from this address.';
      return false;
    }
    if (!session.clerkSignedIn) {
      const returnTo = encodeURIComponent('/partner.html');
      sections.replaceChildren(message('info', 'Sign in to your partner account',
        'Your partner account is separate from the organization signing key. Sign in with the account your agency invited.'),
      h('a', { class: 'button', href: `/sign-in?redirect_url=${returnTo}` }, 'Sign in'));
      if (status) status.textContent = 'Sign in is required before you can use partner services.';
      return false;
    }
    if (session.partnerSignedIn !== true || !Array.isArray(session.partnerMemberships) || session.partnerMemberships.length === 0) {
      const access = `/partner-access?agency=${encodeURIComponent(session.agencyId)}`;
      sections.replaceChildren(message('warning', 'Partner access is not linked to this account',
        'Ask the agency administrator to issue a one-time invitation for your verified work email.'),
      h('a', { class: 'button button-secondary', href: access }, 'Accept an invitation'));
      if (status) status.textContent = 'No partner organization is linked to this account.';
      return false;
    }
    state.memberships = session.partnerMemberships;
    state.partnerId = state.memberships[0].partnerId;
    failedStage = 'rules';
    state.rules = await api('/api/partner/rules');
    const activity = document.getElementById('h-activity');
    if (activity) activity.replaceChildren(...state.rules.activities.map((a) => h('option', { value: a.code }, `${a.label} (${a.code})`)));
    const exemption = document.getElementById('x-code');
    if (exemption) exemption.replaceChildren(...state.rules.exemptions.filter((item) => !HELD_BACK.has(item.code)).map((item) => h('option', { value: item.code }, item.label)));
    if (status) status.textContent = `Signed in for ${state.memberships.map((membership) => membership.partnerName).join(', ')}.`;
    live.replaceChildren();
    return true;
  } catch (error) {
    const rulesFailed = failedStage === 'rules';
    sections.replaceChildren(message('error',
      rulesFailed ? 'Could not load the rules' : 'Partner access could not be checked',
      'Try again. If the problem continues, contact your agency administrator.'),
      h('button', { type: 'button', class: 'button button-secondary', onclick: async () => {
        if (await loadPartnerPortal()) mountPartnerWorkspace();
      } }, rulesFailed ? 'Retry loading rules' : 'Retry'));
    if (status) status.textContent = 'Partner account could not be checked.';
    return false;
  }
}

function mountPartnerWorkspace() {
  sections.replaceChildren(identitySection(), sheetSection(), exemptionSection(), reviewHost, live);
  render();
  mountProgramEvidence(sections, () => ({ partnerId: state.partnerId, key: state.key }));
}

if (await loadPartnerPortal()) mountPartnerWorkspace();
