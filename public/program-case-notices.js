import { h } from './shared.js';
import { evidenceHelp, reviewMarkNote, snapshotMatchLabel } from './evidence-help.js';
import { dueDateMoves, movedDueOn } from './emergency-orders.js';
import { onFileReminder } from './information-on-file.js';

const field = (id, label, control, hint) => h('div', { class: 'field' },
  h('label', { for: id }, label), control, hint ? h('p', { class: 'hint' }, hint) : null);
const formatDate = (value) => value
  ? new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' })
  : 'No date supplied';
const statusLabel = (value) => value === 'filed_in_workspace'
  ? 'Recorded for agency review' : String(value || 'unknown').replaceAll('_', ' ');
const checklistNote = (checklist) => checklist.source === 'general'
  ? 'No federal list of notice parts is on file for this program. These are the basics. Check your agency’s own rules too.'
  : 'These come from the federal rules named beside them. Your agency’s own rules may ask for more.';
const partLabel = (part) => [part.label, part.citation ? h('span', { class: 'pc-source' }, ` ${part.citation}`) : null];
const continueAnswers = new Map([['yes', 'Yes'], ['no', 'No'], ['not_answered', 'Did not answer']]);
const decisionKind = (view) => view.decision?.decision === 'approve' ? 'approval' : 'denial';

function savedRecordCheck(matches, fingerprint, applicant, type) {
  return h('div', {},
    h('p', { class: 'pc-source' }, snapshotMatchLabel(matches, fingerprint)),
    evidenceHelp('What was checked in this saved record?', `${type} has a saved record. A fingerprint is a short code calculated from that record. The check compares it with the stored code. It does not confirm that the facts or decision were correct, or rerun the rules.`),
    !applicant && fingerprint ? h('p', { class: 'pc-source' }, `Record fingerprint: ${fingerprint}`) : null);
}

function noticeBodyForm(view, actions, { revise = null } = {}) {
  const kind = decisionKind(view);
  const title = h('input', { class: 'input input-wide', id: `notice-title-${revise?.id || 'new'}`,
    type: 'text', maxlength: '180', required: true });
  const body = h('textarea', { class: 'input input-wide', id: `notice-body-${revise?.id || 'new'}`,
    maxlength: '12000', minlength: '10', required: true, rows: '8' });
  const deadline = h('input', { class: 'input input-wide', id: `notice-deadline-${revise?.id || 'new'}`,
    type: 'date' });
  const sourceTitle = h('input', { class: 'input input-wide', id: `notice-source-title-${revise?.id || 'new'}`,
    type: 'text', maxlength: '250' });
  const sourceUrl = h('input', { class: 'input input-wide', id: `notice-source-url-${revise?.id || 'new'}`,
    type: 'url', maxlength: '1000', placeholder: 'https://...' });
  const checkedOn = h('input', { class: 'input input-wide', id: `notice-source-date-${revise?.id || 'new'}`,
    type: 'date' });
  const updateSourceRequirements = () => {
    const required = Boolean(deadline.value);
    sourceTitle.required = required;
    sourceUrl.required = required;
    checkedOn.required = required;
  };
  deadline.addEventListener('change', updateSourceRequirements);
  const button = h('button', { type: 'submit', class: 'button button-secondary' },
    revise ? 'Save revised notice draft' : 'Save notice draft');
  const suggestion = !revise && kind === 'approval'
    ? (view.lifecycleEvents || []).find((event) => event.noticeDraftSuggestion)?.noticeDraftSuggestion : null;
  const fillSuggestion = suggestion ? h('button', {
    type: 'button',
    class: 'button button-secondary',
    onclick: () => {
      title.value = suggestion.title;
      body.value = suggestion.body;
    },
  }, 'Fill in the start of a renewal notice') : null;
  const form = h('form', { class: 'pc-form pc-notice-form' },
    h('p', { class: 'pc-muted' }, `Draft type: ${kind}. This must match the current human decision.`),
    view.noticeChecklist ? h('details', { class: 'disclosure' },
      h('summary', {}, 'What this notice must say'),
      h('div', { class: 'disclosure-body' },
        h('p', { class: 'pc-muted' }, `A reviewer checks for each part before approving the notice. ${checklistNote(view.noticeChecklist)}`),
        h('ul', { class: 'pc-list' }, view.noticeChecklist.parts.map((part) => h('li', {}, partLabel(part)))))) : null,
    fillSuggestion,
    field(title.id, 'Notice title', title),
    field(body.id, 'Draft notice text', body,
      'This is a draft for independent staff review. If approved, it appears automatically in the linked resident account. It is not emailed, texted, mailed, or sent to an outside agency.'),
    field(deadline.id, 'Appeal deadline, if confirmed', deadline,
      'Use only a program- and jurisdiction-reviewed date. The system does not calculate or validate legal deadlines.'),
    h('fieldset', { class: 'pc-source-fields' },
      h('legend', {}, 'Deadline source (required when a date is entered)'),
      field(sourceTitle.id, 'Source title', sourceTitle),
      field(sourceUrl.id, 'Source link', sourceUrl),
      field(checkedOn.id, 'Date source checked', checkedOn)),
    button);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const source = deadline.value ? {
      title: sourceTitle.value.trim(), url: sourceUrl.value.trim(), checkedOn: checkedOn.value,
    } : null;
    actions.saveNotice({
      version: view.version, kind, title: title.value.trim(), body: body.value.trim(),
      appealDeadlineOn: deadline.value || null, deadlineSource: source,
      ...(revise ? { revision: revise.revision } : {}),
    }, button, revise);
  });
  return form;
}

// Benefits may be able to continue only for someone who already had them, so the server sends this question only then.
function continuedBenefitsField(notice) {
  if (!notice.continuedBenefits) return { fieldset: null, answer: () => null };
  const { question, answers, help } = notice.continuedBenefits;
  const name = `continue-benefits-${notice.id}`;
  const fieldset = h('fieldset', { class: 'pc-choice-fields', id: name, 'aria-describedby': `${name}-help` },
    h('legend', {}, question),
    h('p', { class: 'hint', id: `${name}-help` }, help),
    answers.map(({ value, label }) => h('label', { class: 'check', for: `${name}-${value}` },
      h('input', { type: 'radio', name, id: `${name}-${value}`, value }), h('span', {}, label))));
  return { fieldset, answer: () => fieldset.querySelector('input:checked')?.value ?? null };
}

function requiredPartsField(revision) {
  const { parts } = revision.checklist;
  const id = `notice-parts-${revision.revisionId}`;
  const count = h('p', { class: 'pc-muted', role: 'status', 'aria-live': 'polite' });
  const boxes = parts.map((part) => h('input', { type: 'checkbox', id: `${id}-${part.id}`, value: part.id }));
  const update = () => {
    count.textContent = `${boxes.filter((box) => box.checked).length} of ${parts.length} checked`;
    count.classList.remove('pc-choice-error');
  };
  const fieldset = h('fieldset', { class: 'pc-choice-fields', id, 'aria-describedby': `${id}-help` },
    h('legend', {}, 'Required parts of this notice'),
    h('p', { class: 'hint', id: `${id}-help` },
      `Tick each part after you find it in the notice. Tick a part that starts with “If” when it does not apply. ${checklistNote(revision.checklist)}`),
    parts.map((part, index) => h('label', { class: 'check', for: `${id}-${part.id}` }, boxes.at(index), h('span', {}, partLabel(part)))),
    count);
  fieldset.addEventListener('change', update);
  update();
  return { fieldset, checked: () => boxes.filter((box) => box.checked).map((box) => box.value),
    firstUnchecked: () => boxes.find((box) => !box.checked) ?? null, count };
}

function noticeRevisionCard(notice, revision, applicant, actions) {
  const card = h('article', { class: 'pc-notice-revision' },
    h('div', { class: 'pc-panel-head' },
      h('h4', {}, revision.title),
      h('span', { class: 'pc-pill' }, `Revision ${revision.revision} · ${statusLabel(revision.status)}`)),
    h('p', { class: 'pc-notice-copy' }, revision.body),
    reviewMarkNote(revision),
    h('p', { class: 'pc-source' }, `Type: ${statusLabel(revision.kind)}`),
    savedRecordCheck(revision.snapshotReproducible, revision.snapshotHash, applicant, 'This notice'),
    revision.appealDeadlineOn ? h('p', {}, `Appeal date recorded: ${formatDate(movedDueOn(revision.appealDeadlineOn, revision.dueDateChanges))}. This is not a legal deadline determination.`) : null,
    dueDateMoves(revision.dueDateChanges),
    revision.deadlineSource ? h('p', { class: 'pc-source' },
      `Deadline source: ${revision.deadlineSource.title} · ${revision.deadlineSource.url} · checked ${formatDate(revision.deadlineSource.checkedOn)}`) : null);
  if (!applicant && revision.reviewNote) card.append(h('p', {}, `Staff review note: ${revision.reviewNote}`));
  if (!applicant && revision.checkedParts) card.append(h('details', { class: 'disclosure' },
    h('summary', {}, `Required parts the reviewer checked (${revision.checkedParts.length})`),
    h('div', { class: 'disclosure-body' },
      h('ul', { class: 'pc-list' }, revision.checkedParts.map((part) => h('li', {}, partLabel(part)))))));
  if (applicant) {
    card.append(h('p', { class: 'pc-muted' },
      `Made available in your account ${revision.delivery?.availableAt || 'at an unrecorded time'}. This is in-app access only, not proof of external legal service.`));
    if (!notice.localReceiptAt && notice.revisions[0]?.revisionId === revision.revisionId) {
      const viewed = h('button', { class: 'button button-secondary', type: 'button' }, 'Mark this notice as viewed');
      viewed.addEventListener('click', () => actions.recordNoticeViewed(notice.id, revision.revisionId, viewed));
      card.append(viewed);
    } else if (notice.localReceiptAt && notice.revisions[0]?.revisionId === revision.revisionId) {
      card.append(h('p', { class: 'pc-source' }, `You marked this notice viewed in your account on ${new Date(notice.localReceiptAt).toLocaleString()}. This does not confirm external legal service.`));
    }
    const existingAppeal = (actions.view().appeals || []).find((appeal) => appeal.noticeId === notice.id);
    if (!existingAppeal && notice.revisions[0]?.revisionId === revision.revisionId) {
      const statement = h('textarea', { id: `appeal-statement-${notice.id}`, class: 'input input-wide',
        minlength: '10', maxlength: '5000', required: true, rows: '5' });
      const accessNeeds = h('textarea', { id: `appeal-access-${notice.id}`, class: 'input input-wide',
        maxlength: '1500', rows: '3' });
      const continued = continuedBenefitsField(notice);
      const submit = h('button', { class: 'button', type: 'submit' }, 'Request staff review');
      const form = h('form', { class: 'pc-form pc-appeal-form' },
        field(statement.id, 'Why are you asking for review?', statement,
          'This request is recorded for agency staff review. It does not file an appeal with an outside authority.'),
        continued.fieldset,
        field(accessNeeds.id, 'Access needs for possible review (optional)', accessNeeds,
          'Share only what is needed. This does not arrange an accommodation or hearing.'),
        submit);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        actions.fileAppeal(notice.id, revision.revisionId, statement.value.trim(), accessNeeds.value.trim(),
          continued.answer(), submit);
      });
      card.append(form);
    }
  } else if (revision.status === 'approved' && !revision.delivery) {
    card.append(h('p', { class: 'message message-warning' },
      'Account publication could not be confirmed. Reload this case; if the problem persists, report it to support. No additional approval is required.'));
  } else if (revision.status === 'approved' && revision.delivery) {
    card.append(h('p', { class: 'pc-source' },
      `Automatically available in the resident account since ${revision.delivery.availableAt}. In-app availability does not prove external legal service.`));
  } else if (revision.status === 'draft') {
    const submit = h('button', { class: 'button button-secondary', type: 'button' }, 'Submit for independent review');
    submit.addEventListener('click', () => actions.submitNotice(notice.id, revision.revision, submit));
    card.append(submit);
  } else if (revision.status === 'in_review') {
    if (!revision.canReview) {
      card.append(h('p', { class: 'pc-muted' }, 'Waiting for an independent agency staff reviewer. The draft author cannot approve it.'));
    } else {
      const note = h('textarea', { id: `notice-review-${revision.revisionId}`, class: 'input input-wide',
        minlength: '10', maxlength: '1500', required: true, rows: '3' });
      const required = requiredPartsField(revision);
      const review = h('div', { class: 'pc-review-actions' },
        required.fieldset, field(note.id, 'Independent review note', note));
      for (const [decision, label] of [['approve', 'Approve for resident history'], ['reject', 'Reject draft']]) {
        const button = h('button', { class: decision === 'approve' ? 'button' : 'button button-secondary',
          type: 'button' }, label);
        button.addEventListener('click', () => {
          const unchecked = decision === 'approve' ? required.firstUnchecked() : null;
          if (unchecked) {
            required.count.textContent = `${required.checked().length} of ${revision.checklist.parts.length} checked. Check every part before you approve, or reject the draft and say what is missing.`;
            required.count.classList.add('pc-choice-error');
            unchecked.focus();
            return;
          }
          actions.reviewNotice(notice.id, revision.revision, decision, note.value.trim(), required.checked(), button);
        });
        review.append(button);
      }
      review.append(h('p', { class: 'pc-muted' }, 'The draft author cannot approve or reject their own revision.'));
      card.append(review);
    }
  } else if (revision.status === 'rejected' && notice.currentRevision === revision.revision) {
    card.append(h('details', { class: 'disclosure' },
      h('summary', {}, 'Create a new revision'),
      noticeBodyForm(actions.view(), actions, { revise: { id: notice.id, revision: revision.revision } })));
  }
  return card;
}

function continuedBenefitsCard({ question, answer, countsAsYes, staffRule, citation }, applicant) {
  if (applicant) {
    return h('div', {}, h('p', {}, h('strong', {}, `${question} `), continueAnswers.get(answer)),
      answer === 'no' ? null : h('p', { class: 'pc-muted' }, 'The agency must decide this. This request does not make benefits continue by itself.'));
  }
  return h('div', { class: `message ${countsAsYes ? 'message-warning' : 'message-info'}` },
    h('strong', {}, 'Continued benefits'),
    h('p', {}, `The resident was asked: “${question}” Answer: ${continueAnswers.get(answer)}.`),
    answer === 'not_answered' && countsAsYes ? h('p', {}, 'For this program, no answer counts as yes.') : null,
    h('p', {}, staffRule, citation ? ` ${citation}.` : null),
    h('p', {}, 'This app does not continue, stop or restart benefits. Staff must act on this in the system that issues them.'));
}

function appealCard(appeal, applicant, actions) {
  const card = h('article', { class: 'pc-appeal-card' },
    h('div', { class: 'pc-panel-head' },
      h('h4', {}, `Request for review · ${appeal.noticeTitle}`),
      h('span', { class: 'pc-pill' }, statusLabel(appeal.status))),
    h('p', {}, appeal.statement),
    reviewMarkNote(appeal),
    appeal.accessNeeds ? h('p', {}, h('strong', {}, 'Access needs: '), appeal.accessNeeds) : null,
    appeal.continuedBenefits ? continuedBenefitsCard(appeal.continuedBenefits, applicant) : null,
    savedRecordCheck(appeal.evidenceSnapshotReproducible, appeal.evidenceHash, applicant, 'This request for review'),
    appeal.appealDeadlineOn ? h('p', { class: 'pc-muted' }, `Notice recorded date: ${formatDate(movedDueOn(appeal.appealDeadlineOn, appeal.dueDateChanges))}. The agency must confirm applicable deadlines.`) : null,
    dueDateMoves(appeal.dueDateChanges));
  if (!applicant) {
    card.append(h('details', { class: 'disclosure' },
      h('summary', {}, 'Open the case and decision evidence saved with this request'),
      h('pre', { class: 'pc-pre' }, JSON.stringify(appeal.evidenceSnapshot, null, 2))));
  }
  const history = (appeal.events || []).map((event) => h('div', { class: 'pc-appeal-event' },
    h('strong', {}, `${statusLabel(event.event)} · ${new Date(event.createdAt).toLocaleString()}`),
    event.note ? h('p', {}, event.note) : null));
  card.append(h('div', { class: 'pc-appeal-history', 'aria-label': 'Request history' }, history));
  if (applicant && appeal.status === 'information_requested') {
    const request = [...(appeal.events || [])].reverse().find((event) => event.event === 'request_information');
    if (request) card.append(h('p', { class: 'message message-warning' }, request.note));
    const response = h('textarea', { id: `appeal-response-${appeal.id}`, class: 'input input-wide',
      minlength: '10', maxlength: '5000', required: true, rows: '4' });
    const form = h('form', { class: 'pc-form' },
      field(response.id, 'Your response', response), h('button', { class: 'button', type: 'submit' }, 'Send response to agency staff'));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      actions.respondToAppeal(appeal.id, response.value.trim(), form.querySelector('button'));
    });
    card.append(form);
  }
  if (!applicant && ['filed_in_workspace', 'staff_review', 'information_received'].includes(appeal.status)) {
    const note = h('textarea', { id: `appeal-staff-note-${appeal.id}`, class: 'input input-wide',
      minlength: '10', maxlength: '2000', required: true, rows: '3' });
    const form = h('div', { class: 'pc-review-actions' }, field(note.id, 'Staff note or information request', note,
      'A request-for-information note is visible to the resident; other staff notes are private.'));
    const options = appeal.status === 'filed_in_workspace'
      ? [['start_review', 'Start staff review']]
      : appeal.status === 'information_received'
        ? [['start_review', 'Resume staff review'], ['prepare_handoff', 'Prepare authority handoff']]
        : [['request_information', 'Request more information'], ['prepare_handoff', 'Prepare authority handoff']];
    if (options.some(([action]) => action === 'request_information')) form.prepend(onFileReminder(actions.view()) ?? '');
    for (const [action, label] of options) {
      const button = h('button', { class: action === 'prepare_handoff' ? 'button button-secondary' : 'button',
        type: 'button' }, label);
      button.addEventListener('click', () => actions.reviewAppeal(appeal.id, action, note.value.trim(), button));
      form.append(button);
    }
    if (appeal.status !== 'filed_in_workspace') {
      form.append(h('p', { class: 'pc-muted' }, 'Preparing a handoff records staff work in this agency only. Nothing is transmitted to an authority, and no hearing or final decision is recorded.'));
    }
    card.append(form);
  }
  if (appeal.status === 'handoff_prepared') {
    card.append(h('p', { class: 'message message-info' }, 'Staff prepared a local authority handoff. It has not been sent; the app does not schedule a hearing or record a hearing outcome.'));
  }
  return card;
}

export function noticeAppealPanels(view, applicant, actions) {
  const notices = view.notices || [];
  const appeals = view.appeals || [];
  const noticePanel = h('section', { class: 'pc-panel pc-notices' },
    h('h3', {}, applicant ? 'Notices for this case' : 'Notice drafts and review'),
    h('p', { class: 'pc-muted' }, 'Approved notices appear in the linked resident account. Making a notice available there is not proof that it was delivered outside the account.'),
    evidenceHelp('Available, viewed, or delivered?', 'Available means the notice can be opened in the resident account. Viewed means the resident marked it as viewed. Delivery outside the account is recorded separately.'));
  if (!applicant && ['approve', 'deny'].includes(view.decision?.decision)) {
    noticePanel.append(h('details', { class: 'disclosure' },
      h('summary', {}, 'Draft a versioned notice'),
      noticeBodyForm(view, actions)));
  }
  const renderedNotices = notices.map((notice) => {
    const items = applicant ? notice.revisions : notice.revisions;
    return h('article', { class: 'pc-notice-card' },
      items.map((revision) => noticeRevisionCard(notice, revision, applicant, actions)));
  });
  noticePanel.append(...(renderedNotices.length ? renderedNotices : [h('p', { class: 'pc-muted' },
    applicant ? 'No reviewed notices are available for this case.' : 'No notice drafts have been created for this case.')]));
  const appealPanel = h('section', { class: 'pc-panel pc-appeals' },
    h('h3', {}, applicant ? 'Requests for review' : 'Appeal and review handoffs'),
    h('p', { class: 'pc-muted' }, applicant
      ? 'A request here is stored for agency staff. It is not an appeal filed with a hearing authority.'
      : 'Requests are linked to the notice version and case evidence saved when the request was made. Staff review is not a hearing or final authority decision.'),
    evidenceHelp('What does preparing a handoff mean?', 'Staff can prepare a record for a hearing authority. Preparing the record does not send it, schedule a hearing, or record the outcome.'));
  appealPanel.append(...(appeals.length ? appeals.map((appeal) => appealCard(appeal, applicant, actions))
    : [h('p', { class: 'pc-muted' }, 'No review requests are recorded for this case.')]));
  return [noticePanel, appealPanel];
}
