import { h } from './shared.js';

const field = (id, title, control, hint) => h('div', { class: 'field' },
  h('label', { for: id }, title), control, hint ? h('p', { class: 'hint' }, hint) : null);
const date = (value) => value ? new Date(value).toLocaleString() : 'No due date set';

export function caseLifecyclePanel(view, applicant, actions) {
  const requests = view.informationRequests || [];
  const pending = requests.some((item) => item.status === 'open');
  const panel = h('section', { class: 'pc-panel', 'aria-label': 'Case progress' },
    h('h3', {}, 'What happens next'),
    h('p', { class: pending ? 'message message-warning' : 'pc-muted' }, view.nextStep || 'Review this case’s current facts and status.'));
  if (view.appealStatus) {
    panel.append(h('p', { class: 'message message-info' },
      `Request for review: ${String(view.appealStatus).replaceAll('_', ' ')}. This is a status recorded for this case, not an outside filing, scheduled hearing, or final outcome.`));
  }
  for (const request of requests) {
    const entry = h('article', { class: 'pc-rule' },
      h('h4', {}, request.status === 'open' ? 'Information needed' : 'Information response received'),
      h('ul', {}, request.items.map((item) => h('li', {}, item))),
      h('p', {}, `To be answered by: ${request.responsibleParty === 'staff' ? 'Agency staff' : 'Applicant'}`),
      h('p', {}, request.dueOn ? `Due ${new Date(`${request.dueOn}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC' })}` : 'No due date set'));
    if (request.response) entry.append(h('p', {}, request.response.note),
      h('p', { class: 'pc-muted' }, `Received ${date(request.respondedAt)}`));
    if (request.status === 'open' && (!applicant || request.responsibleParty === 'applicant')) {
      const id = `response-${request.id}`;
      const note = h('textarea', { id, class: 'input input-wide', required: true, minlength: '10', maxlength: '1500' });
      const button = h('button', { type: 'submit', class: 'button' }, 'Send response for review');
      const form = h('form', { class: 'pc-form' },
        field(id, 'Describe your response', note, 'Save any changed program facts below first, then send your response. Do not include unrelated personal information.'), button);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        actions.respondInformation(request.id, { version: view.version, note: note.value.trim() }, button);
      });
      entry.append(form);
    }
    panel.append(entry);
  }
  if (!applicant && !pending) {
    const items = h('textarea', { id: 'requested-items', class: 'input input-wide', required: true, maxlength: '6000' });
    const due = h('input', { id: 'request-due', class: 'input', type: 'date' });
    const responsible = h('select', { id: 'request-party', class: 'input' },
      h('option', { value: 'applicant' }, 'Applicant'), h('option', { value: 'staff' }, 'Agency staff'));
    const button = h('button', { type: 'submit', class: 'button button-secondary' }, 'Request information');
    const form = h('form', { class: 'pc-form' },
      field('requested-items', 'Information needed', items, 'One item per line, 3–300 characters per item. A request is not a denial or an eligibility determination.'),
      field('request-party', 'Who needs to respond?', responsible),
      field('request-due', 'Due date (optional)', due, 'Use the applicable program deadline. No deadline is inferred.'), button);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      actions.requestInformation({ version: view.version, items: items.value.split('\n').map((item) => item.trim()).filter(Boolean),
        dueOn: due.value || null, responsibleParty: responsible.value }, button);
    });
    panel.append(h('details', { class: 'disclosure' }, h('summary', {}, 'Request more information'), form));
  }
  if (applicant && !pending && !view.decision && ['draft', 'provided'].includes(view.state)) {
    const button = h('button', { type: 'button', class: 'button' }, 'File information for review');
    button.addEventListener('click', () => actions.attest({ version: view.version }, button));
    panel.append(h('p', {}, 'I confirm the information saved in this program case is what I want the agency to review. You can file before staff complete policy inputs. Filing does not establish eligibility.'), button);
  }
  if (view.filings?.length) panel.append(h('details', { class: 'disclosure' }, h('summary', {}, 'Filing receipts'),
    view.filings.map((item) => h('p', { class: 'pc-source' }, `${item.receiptId} · ${date(item.filedAt)} · Recorded for agency review, not received by an external authority.`))));
  return panel;
}
