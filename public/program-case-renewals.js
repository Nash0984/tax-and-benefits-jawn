import { api, h } from './shared.js';
import { legalStatusSummary, recordedStatusMark } from './legal-status.js';
import { portfolioProofHelp, ruleCheckStatus } from './portfolio-proof-help.js';
import { reviewMarkNote } from './evidence-help.js';
import { packagePeriodLabel } from './program-package-period.js';
import { onFileReminder } from './information-on-file.js';
import { dueDateMoves } from './emergency-orders.js';
import { residentFactLabel } from './residentFactWords.js';
import { renderExParteStarter, renderExParteSummary, renderRenewalOperationsReport } from './program-case-ex-parte.js';

const dateLabel = (value) => value
  ? new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' })
  : 'No sourced due date';
const dateTime = (value) => value ? new Date(value).toLocaleString() : 'Not recorded';
const pretty = (value) => String(value || 'in progress').replaceAll('_', ' ');
const field = (id, label, control, hint) => h('div', { class: 'field' },
  h('label', { for: id }, label, control?.required ? h('span', {}, ' (required)') : null),
  control, hint ? h('span', { class: 'hint' }, hint) : null);

function requestPath(caseId, applicant, eventId = '') {
  return `/api/${applicant ? 'person/' : ''}program-cases/${encodeURIComponent(caseId)}${eventId
    ? `/lifecycle-events/${encodeURIComponent(eventId)}` : '/lifecycle-events'}`;
}

function factControl(definition, value, caseId, eventId) {
  const id = `renewal-${caseId}-${eventId}-${definition.name}`.replace(/[^a-zA-Z0-9_-]/g, '-');
  if (definition.type === 'Bool') {
    return { id, control: h('select', { class: 'input input-wide', id, name: definition.name },
      h('option', { value: '' }, 'No change reported'),
      h('option', { value: 'true', selected: value === true }, 'Yes'),
      h('option', { value: 'false', selected: value === false }, 'No')) };
  }
  const control = h('input', { class: 'input input-wide', id, name: definition.name,
    type: definition.type === 'Int' ? 'number' : 'text',
    ...(definition.type === 'Int' ? { step: '1', min: String(definition.minimum ?? 0), inputmode: 'numeric' } : {}),
    ...(value !== undefined && value !== null && value !== '' ? { value: String(value) } : {}),
    maxlength: definition.type === 'String' ? '120' : undefined });
  return { id, control };
}

function editableFacts(view, report, caseId) {
  const renewal = report.eventType === 'renewal';
  return (view.package?.requiredFacts || []).filter((definition) => definition.editableByApplicant === true)
    .map((definition) => {
      const value = Object.hasOwn(report.facts || {}, definition.name)
        ? report.facts[definition.name]
        : renewal ? view.facts?.[definition.name] : undefined;
      const { id, control } = factControl(definition, value, caseId, report.id);
      return { definition, id, control };
    });
}

function statusPill(status) {
  return h('span', { class: 'pc-pill' }, pretty(status));
}

function deadlinePanel({ deadline, dueOn, dueDateChanges = [] }, label = 'Configured due date') {
  if (!deadline) return h('p', { class: 'message message-warning' },
    'No due date is configured for this program and event. Staff should confirm the applicable deadline from an approved source; none is inferred.');
  const overdue = dueOn < new Date().toISOString().slice(0, 10);
  return h('div', { class: 'pc-deadline-source' },
    h('strong', {}, `${label}: ${dateLabel(dueOn)}`),
    dueDateMoves(dueDateChanges),
    overdue ? h('p', { class: 'message message-warning' }, 'This configured date has passed. Confirm the current program instructions with staff; this app does not infer an extension or benefit outcome.') : null,
    h('p', {}, `${deadline.citation} · Source revision ${deadline.revision}`),
    h('p', {}, deadline.sourceExcerpt),
    h('a', { href: deadline.sourceUrl, target: '_blank', rel: 'noreferrer' }, 'Open cited source'));
}

function priorHistory(report) {
  const decisions = report.prior?.decisions || [];
  const evaluations = report.prior?.evaluations || [];
  return h('details', { class: 'pc-package-row' },
    h('summary', {}, `Prior program history · ${decisions.length} staff decisions · ${evaluations.length} rule check records`),
    decisions.length ? h('ol', {}, decisions.map((item) => h('li', {},
      `${item.decision.decision || 'Recorded'} · ${dateTime(item.createdAt)} · ${item.decision.note || 'No note retained.'}`)))
      : h('p', { class: 'pc-muted' }, 'No prior staff determinations are recorded for this program case.'),
    evaluations.map((item) => h('details', { class: 'pc-history' },
      h('summary', {}, `Earlier rule check · ${ruleCheckStatus(item.status)} · ${dateTime(item.createdAt)}`),
      reviewMarkNote(item),
      portfolioProofHelp(item.result?.solver),
      h('p', { class: 'pc-source' }, `Input fingerprint: ${item.inputHash || 'Not recorded'} · Rule package fingerprint: ${item.ruleHash || 'Not recorded'}`),
      item.result ? h('details', {}, h('summary', {}, 'Open the saved rule check record'),
        h('pre', { class: 'pc-pre' }, JSON.stringify(item.result, null, 2))) : null)));
}

function evidencePanel(report, applicant, context) {
  const { caseId } = context;
  const rows = (report.evidence || []).map((file) => {
    const link = h('a', { href: requestPath(caseId, applicant, report.id) + `/evidence/${encodeURIComponent(file.id)}/file` },
      `${file.name} · ${Math.ceil(file.sizeBytes / 1024)} KB`);
    const evidenceRow = h('article', { class: 'pc-renewal-evidence-row' },
      h('strong', {}, `${pretty(file.type)} · ${pretty(file.status)}`), link,
      h('p', { class: 'pc-source' }, `Expires ${dateTime(file.expiresAt)} · SHA-256 ${file.sha256}`));
    if (!applicant) {
      const noteId = `evidence-note-${file.id}`;
      const statusId = `evidence-status-${file.id}`;
      const note = h('textarea', { id: noteId, class: 'input input-wide', minlength: '5', maxlength: '1000', required: true,
        'aria-label': `Review note for ${file.name}` });
      const disposition = h('select', { id: statusId, class: 'input', 'aria-label': `Evidence status for ${file.name}` },
        h('option', { value: 'accepted' }, 'Evidence is reviewable'),
        h('option', { value: 'needs_correction' }, 'Ask for a clearer copy'));
      const button = h('button', { class: 'button button-secondary', type: 'button' }, 'Save evidence review');
      button.addEventListener('click', () => context.perform(button, async () => {
        await api(requestPath(caseId, false, report.id) + `/evidence/${encodeURIComponent(file.id)}/review`, {
          method: 'POST', body: { version: report.version, evidenceStatus: disposition.value, note: note.value.trim() },
        });
      }));
      evidenceRow.append(h('div', { class: 'pc-field-grid' }, field(statusId, 'Review status', disposition),
        field(noteId, 'Staff review note', note)), button);
      if (file.review) evidenceRow.append(h('p', { class: 'pc-muted' }, `Staff note: ${file.review.note}`));
    }
    return evidenceRow;
  });
  const section = h('div', { class: 'pc-renewal-evidence' },
    h('h4', {}, `Evidence files (${rows.length})`),
    rows.length ? rows : h('p', { class: 'pc-empty' }, 'No files were attached. Evidence is optional unless the agency asks for it.'));
  if (applicant && ['draft', 'needs_information'].includes(report.status)) {
    const kind = h('select', { class: 'input', required: true, 'aria-label': 'Evidence category' },
      h('option', { value: '' }, 'Choose evidence category'),
      ...['income', 'household', 'residency', 'identity', 'expense', 'other']
        .map((type) => h('option', { value: type }, pretty(type))));
    kind.id = `renewal-evidence-type-${report.id}`;
    const file = h('input', { id: `renewal-evidence-file-${report.id}`, type: 'file', accept: '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg',
      required: true, 'aria-label': 'Choose a PDF or image' });
    const button = h('button', { class: 'button button-secondary', type: 'submit' }, 'Add evidence file');
    const form = h('form', { class: 'pc-form pc-renewal-upload' },
      h('p', { class: 'pc-muted' }, 'Fields marked required must be completed. Use test documents only, in PDF, PNG or JPEG format. Files are scheduled for cleanup after seven days; that is not a legal retention policy. Real documents remain blocked pending approved retention, consent and storage-cleanup requirements.'),
      h('div', { class: 'pc-field-grid' }, field(kind.id, 'Evidence category', kind), field(file.id, 'Choose a PDF or image', file)), button);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const upload = file.files?.[0];
      if (!upload) return;
      await context.perform(button, async () => {
        await api(requestPath(caseId, true, report.id) + '/evidence', {
          method: 'POST', rawBody: upload,
          headers: { 'content-type': upload.type || 'application/octet-stream',
            'x-file-name': encodeURIComponent(upload.name), 'x-evidence-type': kind.value },
        });
      });
    });
    section.append(form);
  }
  return section;
}

function applicantForm(view, report, context) {
  const { caseId } = context;
  const returning = report.status === 'needs_information';
  const facts = editableFacts(view, report, caseId);
  const requiresEffectiveDate = report.eventType === 'change_report' || view.package?.usesVerifiedReferences;
  const category = report.eventType === 'change_report'
    ? h('select', { id: `renewal-category-${report.id}`, class: 'input' },
      h('option', { value: '' }, 'Choose a change type'),
      ...[['address', 'Address or residence'], ['income', 'Income'], ['household_composition', 'Household members'],
        ['employment', 'Employment'], ['assets', 'Assets or resources'], ['other', 'Other']]
        .map(([value, label]) => h('option', { value, selected: report.changeCategory === value }, label)))
    : null;
  const summary = h('textarea', { id: `renewal-summary-${report.id}`, class: 'input input-wide', maxlength: '2000',
    placeholder: report.eventType === 'renewal' ? 'Add context for your renewal, if needed' : 'Describe what changed' },
  report.summary || '');
  const effective = h('input', { id: `renewal-effective-${report.id}`, class: 'input', type: 'date',
    value: report.effectiveOn || '' });
  const form = h('form', { class: 'pc-form pc-renewal-form' },
    h('h4', { id: `renewal-draft-${report.id}`, tabindex: '-1' },
      report.eventType === 'renewal' ? 'Review this program’s reported information' : 'Report information that changed'),
    returning ? h('a', { href: `#renewal-request-${report.id}` }, 'Back to what you need to fix') : null,
    h('p', { class: 'pc-muted' }, 'Only this program case is used. Other program records and documents are not copied.'),
    h('p', { class: 'pc-muted' }, 'Fields marked required must be completed. You can save a draft and return later.'),
    requiresEffectiveDate ? field(effective.id,
      report.eventType === 'change_report' ? 'Date the change took effect (required to submit)' : 'Renewal effective date (required to submit)',
      effective, report.eventType === 'change_report' ? 'Use the actual date the change began.'
        : 'Use the date the renewal applies, not the date you save this draft.') : null,
    category ? field(`renewal-category-${report.id}`, 'Type of change (required to submit)', category) : null,
    field(`renewal-summary-${report.id}`, 'Description (optional)', summary),
    facts.length ? h('div', { class: 'pc-field-grid' }, facts.map(({ definition, id, control }) =>
      field(id, residentFactLabel(definition), control,
        report.eventType === 'renewal' ? 'Confirm or update this reported fact for this program.' : 'Leave blank if this fact did not change.')))
      : h('p', { class: 'message message-warning' }, 'This source package has no applicant-editable fact fields. Staff will review any written report.'),
    h('div', { class: 'pc-actions' },
      h('button', { type: 'submit', class: 'button button-secondary' }, 'Save and continue'),
      ['draft', 'needs_information'].includes(report.status)
        ? h('button', { type: 'button', class: 'button', onclick: () => context.perform(form.querySelector('[type=button]'), async () => {
          await saveAndSubmit();
        }) }, returning ? 'Send back for staff review' : 'Submit for staff review') : null));
  const collectFacts = () => Object.fromEntries(facts.flatMap(({ definition, control }) => {
    const value = control.value;
    if (value === '') return [];
    if (definition.type === 'Bool') return [[definition.name, value === 'true']];
    if (definition.type === 'Int') {
      if (!Number.isSafeInteger(Number(value))) return [];
      return [[definition.name, Number(value)]];
    }
    return [[definition.name, value]];
  }));
  const save = async () => api(requestPath(caseId, true, report.id), {
    method: 'PUT', body: { version: report.version, effectiveOn: effective.value || null,
      changeCategory: category?.value || null,
      summary: summary.value.trim(), facts: collectFacts() },
  });
  const saveAndSubmit = async () => {
    if (requiresEffectiveDate) {
      effective.required = true;
      if (category) category.required = true;
      const valid = form.reportValidity();
      effective.required = false;
      if (category) category.required = false;
      if (!valid) return;
    }
    const updated = await save();
    await api(requestPath(caseId, true, report.id) + '/submit', { method: 'POST', body: { version: updated.version } });
  };
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    await context.perform(button, save);
  });
  return form;
}

function staffActions(report, context) {
  const { caseId } = context;
  const panel = h('div', { class: 'pc-renewal-staff-actions' });
  const button = (label, status, noteText) => {
    const noteId = `lifecycle-note-${report.id}-${status}`;
    const note = h('textarea', { id: noteId, class: 'input input-wide', minlength: '10', maxlength: '1500',
      required: true, placeholder: 'Record what was reviewed and what happens next.' });
    const instructionsId = `lifecycle-instructions-${report.id}`;
    const hintId = `${instructionsId}-hint`;
    const instructions = status === 'needs_information'
      ? h('textarea', { id: instructionsId, class: 'input input-wide', minlength: '10', maxlength: '1000',
        required: true, 'aria-describedby': hintId },
      report.exParte?.focusedRequestSuggestion || '')
      : null;
    const submit = h('button', { type: 'submit', class: 'button button-secondary' }, label);
    const form = h('form', { class: 'pc-form' },
      instructions ? onFileReminder(context.view) : null,
      field(noteId, noteText, note),
      instructions ? h('div', { class: 'field' },
        h('label', { for: instructionsId }, 'Instructions the resident will see (required)'),
        instructions,
        h('span', { id: hintId, class: 'hint' },
          'Name the information to correct or add. Do not include internal notes, personal identifiers, or unrecorded dates. Do not ask for real documents in this test workflow.')) : null,
      submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      return context.perform(submit, async () => {
        await api(requestPath(caseId, false, report.id) + '/status', { method: 'POST',
          body: { version: report.version, status, note: note.value.trim(),
            ...(instructions ? { residentInstructions: instructions.value.trim() } : {}) } });
      });
    });
    panel.append(form);
  };
  if (report.status === 'submitted') button('Start staff review', 'in_review', 'Staff review note');
  if (report.status === 'submitted' || report.status === 'in_review') {
    const evaluate = h('button', { class: 'button button-secondary', type: 'button' }, 'Refresh program rule check');
    evaluate.addEventListener('click', () => context.perform(evaluate, async () => {
      await api(requestPath(caseId, false, report.id) + '/evaluate', { method: 'POST', body: { version: report.version } });
    }));
    panel.append(evaluate);
  }
  if (['submitted', 'in_review', 'processed'].includes(report.status)) {
    button('Request more information', 'needs_information', 'Internal review note (staff only)');
  }
  const allEvidenceReviewed = (report.evidence || []).every((item) => ['accepted', 'expired'].includes(item.status));
  if (report.status === 'in_review' && report.evaluation?.current && allEvidenceReviewed) {
    button('Mark staff processing complete', 'processed', 'Staff processing note');
  }
  if (['submitted', 'in_review', 'needs_information', 'processed'].includes(report.status)) {
    button('Close this follow-up', 'closed', 'Closure note');
  }
  return panel;
}

function correctionPanel(report, applicant) {
  const kind = report.eventType === 'renewal' ? 'renewal' : 'change report';
  const titleId = `renewal-request-${report.id}`;
  const request = report.correctionRequest;
  return h('section', { class: 'pc-renewal-correction', 'aria-labelledby': titleId },
    h('h4', { id: titleId, tabindex: '-1' }, applicant ? 'What happens next' : 'Request shown to the resident'),
    request ? h('p', { class: 'pc-renewal-instructions' }, request.instructions)
      : h('p', {}, applicant ? 'Staff returned this report without specific instructions. Contact the staff member who gave you access if you are unsure what to change.'
        : 'This report was returned without instructions the resident can see.'),
    applicant ? h('p', {}, `Update your ${kind} and send it back. Staff will review what you send.`) : null,
    applicant && report.deadline ? deadlinePanel(report, `Recorded ${kind} due date`) : null,
    applicant ? h('a', { class: 'button button-secondary', href: `#renewal-draft-${report.id}` },
      `Open your ${kind} draft`) : null);
}

function reportCard(view, report, applicant, context) {
  const card = h('article', { class: 'pc-panel pc-renewal-card', 'data-lifecycle-event': report.id },
    h('div', { class: 'pc-panel-head' },
      h('div', {}, h('p', { class: 'pc-kicker' }, report.initiationMode === 'agency_ex_parte'
        ? 'MEDICAID EX PARTE RENEWAL' : report.eventType === 'renewal' ? 'PROGRAM RENEWAL' : 'PROGRAM CHANGE REPORT'),
      h('h3', { id: `renewal-report-${report.id}`, tabindex: '-1' }, `${pretty(report.eventType)} · ${dateTime(report.createdAt)}`)),
      statusPill(report.status)),
    renderExParteSummary(report, applicant),
    report.status === 'needs_information' ? correctionPanel(report, applicant) : null,
    h('p', { class: 'pc-muted' }, `Report version ${report.version} · Updated ${dateTime(report.updatedAt)}`),
    applicant && report.status === 'needs_information' ? null : deadlinePanel(report),
    report.effectiveOn ? h('p', {}, `Effective date reported: ${dateLabel(report.effectiveOn)}`) : null,
    report.changeCategory ? h('p', {}, `Change type: ${pretty(report.changeCategory)}`) : null,
    report.summary ? h('p', {}, report.summary) : null,
    !applicant && report.staffNote ? h('div', { class: 'message message-info' }, h('strong', {}, 'Staff review note'), h('p', {}, report.staffNote)) : null,
    report.evaluation ? h('div', { class: 'pc-renewal-evaluation' },
      h('strong', {}, `Program rule check · ${report.evaluation.current ? 'Current' : 'Not current'} · ${ruleCheckStatus(report.evaluation.status)}`),
      h('p', { class: 'pc-muted' }, 'This check is not a benefits decision. Authorized staff make that decision separately.'),
      reviewMarkNote(report.evaluation),
      report.evaluation.result?.ruleChecks?.map((check) => [h('p', {}, `${check.met === true ? 'Met' : check.met === false ? 'Not met' : 'Result not recorded'} · ${check.ruleName}`),
        !applicant && view.legalStatuses ? recordedStatusMark(view.legalStatuses[check.ruleId]) : null]),
      !applicant && view.legalStatuses && report.evaluation.result?.ruleChecks?.length
        ? legalStatusSummary(report.evaluation.result.ruleChecks.map(({ ruleId }) => view.legalStatuses[ruleId])) : null,
      !applicant && report.evaluation.result?.staffReviewReasons?.length ? h('div', { class: 'message message-warning' },
        h('strong', {}, `Staff must check this before finishing the ${report.eventType === 'renewal' ? 'renewal' : 'report'}`),
        report.evaluation.result.staffReviewReasons.map((reason) => h('p', {}, `${reason.criterion} ${reason.detail}`))) : null,
      h('details', {}, h('summary', {}, 'How this rule check was recorded'), portfolioProofHelp(report.evaluation.result?.solver)),
      report.evaluation.errorCode ? h('p', { class: 'message message-warning' }, `Last check could not finish (${report.evaluation.errorCode}).`) : null) : null);
  if (applicant && ['draft', 'needs_information'].includes(report.status)) card.append(applicantForm(view, report, context));
  card.append(evidencePanel(report, applicant, context));
  if (applicant && report.submittedSnapshot) card.append(h('details', { class: 'pc-package-row' },
    h('summary', {}, 'Submitted version'),
    h('p', {}, `Submitted ${dateTime(report.submittedSnapshot.updatedAt)}. The original report remains in the history.`),
    report.submittedSnapshot.summary ? h('p', {}, report.submittedSnapshot.summary) : null));
  if (report.prior) card.append(priorHistory(report));
  if (!applicant && report.status !== 'closed') card.append(staffActions(report, context));
  if (report.revisions?.length) card.append(h('details', { class: 'pc-package-row' },
    h('summary', {}, `Retained report history (${report.revisions.length} revisions)`),
    report.revisions.map((revision) => h('p', { class: 'pc-source' },
      `Version ${revision.version} · ${pretty(revision.action)} · ${dateTime(revision.createdAt)}`))));
  return card;
}

export function renderProgramCaseRenewals(view, { applicant, refresh, setStatus }) {
  const caseId = view.id;
  const context = {
    caseId,
    view,
    async perform(button, task) {
      if (!button || button.disabled) return;
      const eventId = button.closest('[data-lifecycle-event]')?.dataset.lifecycleEvent;
      button.disabled = true;
      setStatus('Saving renewal or change-report work…');
      try {
        await task();
        await refresh();
        if (eventId) document.getElementById(`renewal-report-${eventId}`)?.focus();
        setStatus('Renewal or change-report work saved.');
      } catch (error) {
        setStatus(error.message || 'The action did not finish. Your saved report remains available.', true);
      } finally {
        button.disabled = false;
      }
    },
  };
  const events = view.lifecycleEvents || [];
  const returned = applicant ? events.filter((event) => event.status === 'needs_information') : [];
  const section = h('section', { class: 'pc-renewals' },
    h('div', { class: 'pc-panel' }, h('h3', {}, applicant ? 'Renewals and changes for this program' : 'Renewal and change-report work'),
      h('p', { class: 'pc-muted' }, 'Each report belongs to this program case only. Filing records information for review; it does not change benefits or send information to an authority.')),
    returned.length ? h('div', { class: 'pc-panel' }, h('h4', {}, 'Reports that need your attention'),
      h('ul', {}, returned.map((event) => h('li', {},
        h('a', { href: `#renewal-request-${event.id}` },
          `View requested changes to ${pretty(event.eventType)} started ${dateTime(event.createdAt)}`))))) : null,
    applicant ? h('div', { class: 'pc-actions pc-renewal-start' },
      h('button', { type: 'button', class: 'button button-secondary', onclick: (event) => context.perform(event.target, async () => {
        await api(requestPath(caseId, true), { method: 'POST', body: { eventType: 'renewal' } });
      }) }, 'Start a renewal'),
      h('button', { type: 'button', class: 'button button-secondary', onclick: (event) => context.perform(event.target, async () => {
        await api(requestPath(caseId, true), { method: 'POST', body: { eventType: 'change_report' } });
      }) }, 'Report a change'))
      : renderExParteStarter(view, context),
    events.length ? events.map((report) => reportCard(view, report, applicant, context))
      : h('div', { class: 'pc-panel pc-empty' }, h('strong', {}, applicant ? 'No renewal or change reports yet' : 'No renewal or change reports in this case'),
        h('p', {}, applicant ? 'Start a renewal or report a change for this program. Drafts can be resumed later.' : 'Applicant-submitted program reports will appear here for staff review.')));
  return section;
}

export function renderLifecycleDeadlineSettings(catalog) {
  const panel = h('section', { class: 'pc-panel pc-deadline-admin' }, h('h3', {}, 'Sourced renewal and change due dates'),
    h('p', { class: 'pc-muted' }, 'Add an effective-dated due date for one source package. The source link and excerpt are retained with every report; no deadline is inferred.'),
    h('p', { role: 'status', class: 'pc-muted' }, 'Loading configured deadlines…'));
  const packages = (catalog.packages || []).filter((item) => item.current === true);
  const packageSelect = h('select', { class: 'input input-wide', required: true, id: 'lifecycle-deadline-package' },
    h('option', { value: '' }, 'Choose source package'),
    packages.map((item) => h('option', { value: item.id }, `${item.programCode} · ${item.jurisdictionCode}${packagePeriodLabel(item, packages)}`)));
  const eventSelect = h('select', { class: 'input', required: true, id: 'lifecycle-deadline-event' },
    h('option', { value: 'renewal' }, 'Renewal'),
    h('option', { value: 'change_report' }, 'Change report'));
  const effectiveFrom = h('input', { id: 'deadline-effective-from', class: 'input', type: 'date', required: true });
  const effectiveTo = h('input', { id: 'deadline-effective-to', class: 'input', type: 'date' });
  const dueOn = h('input', { id: 'deadline-due-on', class: 'input', type: 'date', required: true });
  const citation = h('input', { id: 'deadline-citation', class: 'input input-wide', maxlength: '500', required: true });
  const sourceUrl = h('input', { id: 'deadline-source-url', class: 'input input-wide', type: 'url', placeholder: 'https://…', required: true });
  const sourceExcerpt = h('textarea', { id: 'deadline-source-excerpt', class: 'input input-wide', minlength: '10', maxlength: '1200', required: true });
  const revisions = h('div', { class: 'pc-deadline-history' });
  const form = h('form', { class: 'pc-form' },
    h('div', { class: 'pc-field-grid' },
      field('lifecycle-deadline-package', 'Program source package', packageSelect),
      field('lifecycle-deadline-event', 'Report type', eventSelect),
      field('deadline-effective-from', 'Applies to case policy dates from', effectiveFrom),
      field('deadline-effective-to', 'Through date (optional)', effectiveTo),
      field('deadline-due-on', 'Due date shown to the applicant', dueOn),
      field('deadline-citation', 'Citation or policy title', citation),
      field('deadline-source-url', 'Official source URL', sourceUrl),
      field('deadline-source-excerpt', 'Relevant source excerpt', sourceExcerpt)),
    h('button', { class: 'button', type: 'submit' }, 'Add sourced due date version'),
    revisions);
  let deadlines = [];
  const refresh = async () => {
    const result = await api('/api/program-cases/deadlines');
    deadlines = result.deadlines || [];
    panel.querySelector('[role="status"]').textContent = `${deadlines.length} sourced due-date versions configured.`;
    revisions.replaceChildren(...deadlines.map((item) => h('details', { class: 'pc-package-row' },
      h('summary', {}, `${item.eventType.replaceAll('_', ' ')} · ${item.packageId} · revision ${item.revision} · due ${dateLabel(item.dueOn)}`),
      h('p', {}, `Applies to case dates ${dateLabel(item.effectiveFrom)} through ${item.effectiveTo ? dateLabel(item.effectiveTo) : 'no end date'}`),
      h('p', {}, item.citation), h('p', {}, item.sourceExcerpt),
      h('a', { href: item.sourceUrl, target: '_blank', rel: 'noreferrer' }, 'Open cited source'))));
  };
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const currentRevision = deadlines.filter((item) => item.packageId === packageSelect.value && item.eventType === eventSelect.value)
        .reduce((highest, item) => Math.max(highest, item.revision), 0);
      await api('/api/admin/program-lifecycle-deadlines', { method: 'POST', body: {
        packageId: packageSelect.value, eventType: eventSelect.value, expectedRevision: currentRevision,
        effectiveFrom: effectiveFrom.value, effectiveTo: effectiveTo.value || null, dueOn: dueOn.value,
        citation: citation.value.trim(), sourceUrl: sourceUrl.value.trim(), sourceExcerpt: sourceExcerpt.value.trim(),
      } });
      form.reset();
      await refresh();
    } catch (error) {
      panel.querySelector('[role="status"]').textContent = error.message;
    } finally { button.disabled = false; }
  });
  panel.append(form);
  refresh().catch((error) => { panel.querySelector('[role="status"]').textContent = error.message; });
  return panel;
}

export function renderProgramLifecycleQueue({ openCase, setStatus, selection = {}, onSelectionChange = () => {} }) {
  const statusFilter = h('select', { id: 'lifecycle-queue-status', class: 'input',
    'aria-label': 'Filter renewal and change reports by status' },
  [['all', 'All statuses'], ['draft', 'Draft'], ['submitted', 'Submitted'], ['in_review', 'In review'],
    ['needs_information', 'Needs information'], ['processed', 'Processed'], ['closed', 'Closed']]
    .map(([value, label]) => h('option', { value }, label)));
  const sort = h('select', { id: 'lifecycle-queue-sort', class: 'input',
    'aria-label': 'Sort renewal and change reports' },
  [['due_asc', 'Captured due date · soonest first'], ['due_desc', 'Captured due date · latest first'],
    ['status', 'Status, then due date']]
    .map(([value, label]) => h('option', { value }, label)));
  const due = h('select', { id: 'lifecycle-queue-due', class: 'input' },
    [['all', 'All captured dates'], ['missing', 'No captured due date'], ['past', 'Past captured due date'],
      ['current', 'Due today or later']].map(([value, label]) => h('option', { value }, label)));
  const dueFrom = h('input', { id: 'lifecycle-queue-from', class: 'input', type: 'date' });
  const dueTo = h('input', { id: 'lifecycle-queue-to', class: 'input', type: 'date' });
  statusFilter.value = selection.status || 'all';
  sort.value = selection.sort || 'due_asc';
  due.value = selection.due || 'all';
  const missingDue = due.value === 'missing';
  dueFrom.value = missingDue ? '' : selection.dueFrom || '';
  dueTo.value = missingDue ? '' : selection.dueTo || '';
  dueFrom.disabled = missingDue;
  dueTo.disabled = missingDue;
  const status = h('p', { role: 'status', class: 'pc-muted', 'aria-live': 'polite' }, 'Loading renewal and change reports…');
  const list = h('div', { class: 'pc-lifecycle-queue-list' });
  const panel = h('section', { class: 'pc-panel pc-lifecycle-queue' },
    h('div', {}, h('h2', {}, 'Renewal and change queue'),
      h('p', { class: 'pc-muted' }, 'Reports stay attached to their original agency, case, person, and program source. Missing dates are not estimated; past captured dates remain unchanged.')),
    h('div', { class: 'pc-lifecycle-queue-controls' },
      field('lifecycle-queue-status', 'Filter by status', statusFilter),
      field('lifecycle-queue-due', 'Captured due date', due),
      field('lifecycle-queue-from', 'Due on or after (optional)', dueFrom),
      field('lifecycle-queue-to', 'Due on or before (optional)', dueTo),
      field('lifecycle-queue-sort', 'Sort queue', sort)),
    status, list);
  let requestVersion = 0;
  const load = async () => {
    const version = ++requestVersion;
    list.replaceChildren();
    status.textContent = 'Loading renewal and change reports…';
    try {
      const selected = { status: statusFilter.value, sort: sort.value,
        due: due.value, dueFrom: dueFrom.value, dueTo: dueTo.value };
      onSelectionChange(selected);
      const query = new URLSearchParams(selected);
      const result = await api(`/api/program-cases/lifecycle-queue?${query}`);
      if (version !== requestVersion) return;
      const events = result.events || [];
      status.textContent = `${events.length} ${events.length === 1 ? 'report' : 'reports'} in this view.`;
      list.replaceChildren(...(events.length ? events.map((item) => {
        const pastDue = item.dueOn && item.dueOn < result.asOf;
        const dueText = !item.dueOn ? 'No captured due date'
          : `${pastDue ? 'Past captured due date' : 'Captured due date'} · ${dateLabel(item.dueOn)}`;
        const button = h('button', { type: 'button', class: 'pc-lifecycle-queue-row',
          'data-case-id': item.case.id, 'data-event-id': item.id,
          'aria-label': `Open ${pretty(item.eventType)} for case ${item.case.reference}, ${pretty(item.status)}` },
        h('strong', {}, `${pretty(item.eventType)} · ${pretty(item.status)}${item.initiationMode === 'agency_ex_parte' ? ' · Ex parte' : ''}`),
        h('span', {}, `${item.case.reference} · ${item.case.programCode} · ${item.case.jurisdictionCode}`),
        item.exParteSummary ? h('span', { class: 'pc-lifecycle-queue-meta' },
          `${item.exParteSummary.pathway === 'non_magi' ? 'Non-MAGI' : 'MAGI'} · ${pretty(item.exParteSummary.reviewOutcome)} · ${pretty(item.exParteSummary.routingReason)} · Next: ${pretty(item.exParteSummary.nextResponsibleRole)}`) : null,
        h('span', { class: 'pc-lifecycle-queue-meta' }, `Person ${item.case.personId} · Program package ${item.case.packageId}`),
        h('span', { class: 'pc-lifecycle-queue-meta' }, `Case ${item.case.id} · Agency ${item.agencyId}`),
        h('span', { class: 'pc-lifecycle-queue-meta' }, dueText),
        item.dueDateChanges?.length ? h('span', { class: 'pc-lifecycle-queue-meta' },
          `Moved from ${dateLabel(item.dueDateChanges.at(-1).previousDueOn)} by ${item.dueDateChanges.at(-1).order.title}`) : null,
        item.deadline ? h('span', { class: 'pc-lifecycle-queue-meta' },
          `Source: ${item.deadline.citation} · Revision ${item.deadline.revision}`) : null);
        button.addEventListener('click', () => openCase(item.case.id, item.id));
        return button;
      }) : [h('div', { class: 'pc-empty' }, h('strong', {}, 'No renewal or change reports match'),
        h('p', {}, 'Try another status or refresh this queue later.'))]));
    } catch (error) {
      if (version !== requestVersion) return;
      status.textContent = error.message || 'The renewal and change queue could not be loaded.';
      list.replaceChildren(h('button', { type: 'button', class: 'button button-secondary',
        onclick: () => load() }, 'Retry queue'));
      setStatus(status.textContent, true);
    }
  };
  statusFilter.addEventListener('change', load);
  sort.addEventListener('change', load);
  due.addEventListener('change', () => {
    const missing = due.value === 'missing';
    dueFrom.disabled = missing;
    dueTo.disabled = missing;
    if (missing) { dueFrom.value = ''; dueTo.value = ''; }
    load();
  });
  dueFrom.addEventListener('change', load);
  dueTo.addEventListener('change', load);
  panel.append(h('button', { type: 'button', class: 'button button-secondary', onclick: load }, 'Refresh reports'));
  load();
  return h('div', { class: 'pc-renewals' }, panel, renderRenewalOperationsReport());
}
