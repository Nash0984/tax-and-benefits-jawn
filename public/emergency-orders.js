import { api, h } from './shared.js';

const KIND_LABELS = {
  renewal: ['renewal', 'Renewals'],
  change_report: ['change report', 'Change reports'],
  information_request: ['information request', 'Information requests'],
  review_request: ['date to ask for a review', 'Dates to ask for a review of a decision'],
};
const day = (value) => new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
const plural = (count, word) => count === 1 ? `1 ${word}` : `${count} ${word.startsWith('date ') ? word.replace('date', 'dates') : `${word}s`}`;
const dates = (count) => plural(count, 'due date');
const kindList = (counts) => Object.keys(KIND_LABELS).filter((kind) => counts[kind]).map((kind) => plural(counts[kind], KIND_LABELS[kind][0])).join(', ');
const orderLink = (order) => h('a', { href: order.sourceUrl, target: '_blank', rel: 'noreferrer' }, 'Read the order');

/** Says why a due date moved, on staff and resident pages. The first date always stays in view. */
export function dueDateMoves(changes = []) {
  if (!changes.length) return null;
  return h('div', { class: 'message message-info pc-due-date-moved' }, changes.map(({ previousDueOn, newDueOn, order }) => h('div', {},
    h('strong', {}, `Due date moved from ${day(previousDueOn)} to ${day(newDueOn)}`),
    h('p', {}, `${order.title}, issued by ${order.issuedBy} on ${day(order.issuedOn)}. ${order.reason} `, orderLink(order)))));
}

export const movedDueOn = (dueOn, changes = []) => changes.length ? changes.at(-1).newDueOn : dueOn;

const field = (id, label, control, hint) => h('div', { class: 'field' }, h('label', { for: id }, label), control,
  hint ? h('span', { class: 'hint', id: `${id}-hint` }, hint) : null);
const input = (id, type, props = {}) => h('input', { id, type, class: 'input input-wide', ...props });
const checks = (name, items) => items.map(({ id, name: label }) => h('label', { class: 'check' },
  h('input', { type: 'checkbox', name, value: id }), h('span', {}, label)));
const checked = (form, name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((item) => item.value);

function approvalFields(familyId, name, rule, idPrefix) {
  const reference = input(`${idPrefix}-reference`, 'text', { maxlength: '200' });
  const approvedOn = input(`${idPrefix}-approved-on`, 'date');
  const sourceUrl = input(`${idPrefix}-source`, 'url', { placeholder: 'https://', maxlength: '1000' });
  const group = h('fieldset', { class: 'pc-order-group' },
    h('legend', {}, `Federal approval for ${name}`),
    h('p', { class: 'pc-muted' }, familyId === 'SNAP'
      ? 'A state or local order cannot change a SNAP rule by itself. Only the Food and Nutrition Service can waive one. '
      : 'Needed only when people would have more than 90 days after the notice to ask for a review. ',
    h('a', { href: rule.url, target: '_blank', rel: 'noreferrer' }, rule.citation)),
    h('div', { class: 'pc-field-grid' }, field(reference.id, 'Approval reference', reference, 'For example, the waiver number.'),
      field(approvedOn.id, 'Date approved', approvedOn), field(sourceUrl.id, 'Link to the approval (optional)', sourceUrl)));
  return { familyId, group, value: () => reference.value.trim() || approvedOn.value
    ? { familyId, reference: reference.value.trim(), approvedOn: approvedOn.value, sourceUrl: sourceUrl.value.trim() || null } : null };
}

function waitingText(order, programs) {
  const names = Object.keys(order.waitingByFamily).map((id) => programs.find((item) => item.id === id)?.name ?? id);
  return `${dates(order.waiting)} ${order.waiting === 1 ? 'waits' : 'wait'} for federal approval: ${names.join(', ')}.`;
}

function orderForm(state, reload) {
  const { data } = state;
  const title = input('order-title', 'text', { required: true, minlength: '3', maxlength: '200' });
  const issuedBy = input('order-issued-by', 'text', { required: true, minlength: '3', maxlength: '200' });
  const issuedOn = input('order-issued-on', 'date', { required: true, max: data.asOf });
  const sourceUrl = input('order-source', 'url', { required: true, placeholder: 'https://', maxlength: '1000' });
  const reason = h('textarea', { id: 'order-reason', class: 'input input-wide', required: true, minlength: '10', maxlength: '500', rows: '2',
    'aria-describedby': 'order-reason-hint' });
  const jurisdiction = h('select', { id: 'order-jurisdiction', class: 'input input-wide' },
    h('option', { value: '' }, 'Everywhere this agency serves'), data.jurisdictions.map((code) => h('option', { value: code }, code)));
  const dueFrom = input('order-due-from', 'date', { required: true });
  const dueThrough = input('order-due-through', 'date', { required: true });
  const newDueOn = input('order-new-due', 'date', { required: true, min: data.asOf });
  const approvals = Object.entries(data.federalApprovals).filter(([id]) => data.programs.some((program) => program.id === id))
    .map(([id, rule]) => approvalFields(id, data.programs.find((program) => program.id === id).name, rule, `order-${id.toLowerCase()}`));
  const result = h('div', { class: 'pc-order-result', role: 'status', 'aria-live': 'polite' });
  const check = h('button', { type: 'submit', class: 'button button-secondary' }, 'Check which dates this moves');
  const form = h('form', { class: 'pc-form', id: 'emergency-order-form' },
    h('div', { class: 'pc-field-grid' }, field(title.id, 'Name of the order', title), field(issuedBy.id, 'Who issued it', issuedBy),
      field(issuedOn.id, 'Date issued', issuedOn), field(sourceUrl.id, 'Link to the order', sourceUrl)),
    field(reason.id, 'Reason', reason, 'Staff and households will see this beside each date that moves.'),
    h('fieldset', { class: 'pc-order-group' }, h('legend', {}, 'Programs it covers'),
      h('p', { class: 'pc-muted' }, 'Choose only programs this order can change. A state or local order does not move federal tax, Lifeline or SSI dates.'),
      h('div', { class: 'pc-order-checks' }, checks('families', data.programs))),
    field(jurisdiction.id, 'Jurisdiction', jurisdiction),
    h('fieldset', { class: 'pc-order-group' }, h('legend', {}, 'Kinds of due date'),
      h('div', { class: 'pc-order-checks' }, checks('kinds', Object.entries(KIND_LABELS).map(([id, [, name]]) => ({ id, name }))))),
    h('div', { class: 'pc-field-grid' }, field(dueFrom.id, 'Covers dates due from', dueFrom), field(dueThrough.id, 'Through', dueThrough),
      field(newDueOn.id, 'New due date', newDueOn)),
    approvals.map(({ group }) => group), h('div', { class: 'pc-actions' }, check), result);
  const show = () => {
    const families = checked(form, 'families');
    const kinds = checked(form, 'kinds');
    for (const item of approvals) {
      item.group.hidden = !families.includes(item.familyId) || (item.familyId === 'MEDICAID' && !kinds.includes('review_request'));
      item.group.disabled = item.group.hidden;
    }
  };
  const body = () => ({ title: title.value.trim(), issuedBy: issuedBy.value.trim(), issuedOn: issuedOn.value, reason: reason.value.trim(),
    sourceUrl: sourceUrl.value.trim(), families: checked(form, 'families'), jurisdictionCode: jurisdiction.value || null,
    kinds: checked(form, 'kinds'), dueFrom: dueFrom.value, dueThrough: dueThrough.value, newDueOn: newDueOn.value,
    approvals: approvals.filter(({ group }) => !group.hidden).map(({ value }) => value()).filter(Boolean) });
  const problem = (error) => result.replaceChildren(h('p', { class: 'message message-error', role: 'alert' },
    error.message || 'The order could not be checked. Try again.'));
  const run = async (button, work) => {
    button.disabled = true;
    try { await work(); } catch (error) { problem(error); } finally { button.disabled = false; }
  };
  form.addEventListener('input', () => { show(); result.replaceChildren(); });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const order = body();
    run(check, async () => {
      const counts = await api('/api/admin/program-emergency-orders/preview', { method: 'POST', body: order });
      const save = h('button', { type: 'button', class: 'button' }, counts.moves ? `Record the order and move ${dates(counts.moves)}` : 'Record the order');
      save.addEventListener('click', () => run(save, async () => {
        await api('/api/admin/program-emergency-orders', { method: 'POST', body: order });
        state.open = false;
        await reload(`${order.title} is recorded. ${counts.moves ? `${dates(counts.moves)} moved` : 'No due date moved yet'}.`);
      }));
      result.replaceChildren(h('div', { class: 'message message-info' },
        h('strong', {}, counts.moves ? `This moves ${dates(counts.moves)} to ${day(order.newDueOn)}` : 'No open due date matches yet'),
        counts.moves ? h('p', {}, `${kindList(counts.movesByKind)}.`) : null,
        counts.waiting ? h('p', {}, waitingText(counts, data.programs)) : null,
        h('p', {}, 'Dates given to cases later, while the order is in force, move too. No date moves earlier, and each first date stays on the case.')),
      h('div', { class: 'pc-actions' }, save));
    });
  });
  show();
  return form;
}

function orderActions(order, state, reload) {
  const forms = [];
  const feedback = h('p', { class: 'pc-case-evidence-error', role: 'alert' });
  const send = async (button, path, body, message) => {
    button.disabled = true;
    feedback.textContent = '';
    try {
      await api(`/api/admin/program-emergency-orders/${encodeURIComponent(order.id)}/${path}`, { method: 'POST', body });
      await reload(message);
    } catch (error) { feedback.textContent = error.message || 'The change was not saved. Try again.'; } finally { button.disabled = false; }
  };
  for (const [familyId, rule] of Object.entries(state.data.federalApprovals)) {
    const program = order.programs.find((item) => item.id === familyId);
    const needed = familyId === 'SNAP' || order.waitingByFamily[familyId];
    if (!program || !needed || order.approvals.some((item) => item.familyId === familyId)) continue;
    const approval = approvalFields(familyId, program.name, rule, `approval-${order.id}-${familyId.toLowerCase()}`);
    const save = h('button', { type: 'submit', class: 'button' }, 'Record approval and move the dates');
    const form = h('form', { class: 'pc-form' }, approval.group, h('div', { class: 'pc-actions' }, save));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = approval.value();
      if (!value) { feedback.textContent = 'Give the approval’s reference and date.'; return; }
      send(save, 'approvals', value, `The federal approval for ${program.name} is recorded.`);
    });
    forms.push(h('details', { class: 'disclosure' }, h('summary', {}, `Record the federal approval for ${program.name}`), form));
  }
  const note = h('textarea', { id: `order-end-${order.id}`, class: 'input input-wide', required: true, minlength: '10', maxlength: '500', rows: '2' });
  const end = h('button', { type: 'submit', class: 'button button-secondary' }, 'End this order');
  const ending = h('form', { class: 'pc-form' }, h('p', { class: 'pc-muted' }, 'No more dates will move. Dates already moved stay where they are, because households may be relying on them.'),
    field(note.id, 'Why it is ending', note), h('div', { class: 'pc-actions' }, end));
  ending.addEventListener('submit', (event) => {
    event.preventDefault();
    send(end, 'end', { note: note.value.trim() }, `${order.title} has ended. Dates it moved stay where they are.`);
  });
  return [...forms, h('details', { class: 'disclosure' }, h('summary', {}, 'End this order'), ending), feedback];
}

function orderCard(order, state, reload) {
  const { data } = state;
  const row = (label, value) => [h('dt', {}, label), h('dd', {}, value)];
  return h('article', { class: 'pc-panel pc-order-card' },
    h('div', { class: 'pc-panel-head' }, h('h3', {}, order.title), h('span', { class: 'pc-pill' }, order.endedAt ? 'Ended' : 'In force')),
    h('p', {}, order.reason),
    h('p', { class: 'pc-order-count' }, h('strong', {}, `${dates(order.moved)} moved to ${day(order.newDueOn)}`),
      order.moved ? ` (${kindList(order.movedByKind)})` : ''),
    order.waiting ? h('p', { class: 'message message-warning' }, waitingText(order, data.programs)) : null,
    h('dl', { class: 'pc-evidence' },
      ...row('Issued by', `${order.issuedBy}, ${day(order.issuedOn)}`),
      ...row('Programs', order.programs.map(({ name }) => name).join(', ')),
      ...row('Jurisdiction', order.jurisdictionCode ?? 'Everywhere this agency serves'),
      ...row('Covers', `${order.kinds.map((kind) => KIND_LABELS[kind][1]).join(', ')} due ${day(order.dueFrom)} through ${day(order.dueThrough)}`),
      ...order.approvals.flatMap((item) => row(`Federal approval, ${order.programs.find(({ id }) => id === item.familyId)?.name ?? item.familyId}`,
        [`${item.reference}, ${day(item.approvedOn)} `, item.sourceUrl ? h('a', { href: item.sourceUrl, target: '_blank', rel: 'noreferrer' }, 'Read the approval') : null])),
      ...row('Source', orderLink(order)),
      ...(order.endedAt ? row('Ended', `${day(order.endedAt)}. ${order.endNote}`) : [])),
    data.canManage && !order.endedAt ? orderActions(order, state, reload) : null);
}

/** One screen for every emergency order: what each one moved, and the form that records a new one. */
export function renderEmergencyOrders({ setStatus }) {
  const state = { data: null, open: false };
  const body = h('div', { class: 'pc-order-list' }, h('p', { class: 'pc-muted', role: 'status' }, 'Loading emergency orders…'));
  const draw = () => {
    const { orders, canManage } = state.data;
    const details = canManage ? h('details', { class: 'disclosure pc-order-new', open: state.open },
      h('summary', {}, 'Record an emergency order'), orderForm(state, load)) : null;
    details?.addEventListener('toggle', () => { state.open = details.open; });
    body.replaceChildren(...[details, ...(orders.length ? orders.map((order) => orderCard(order, state, load))
      : [h('div', { class: 'pc-empty' }, h('strong', {}, 'No emergency orders are recorded'),
        h('p', {}, canManage ? 'Record one when an order changes due dates.' : 'An agency administrator records an order when it changes due dates.'))])].filter(Boolean));
  };
  async function load(message) {
    try {
      state.data = await api('/api/program-cases/emergency-orders');
      draw();
      if (message) setStatus(message);
    } catch (error) {
      body.replaceChildren(h('p', { class: 'message message-error', role: 'alert' }, error.message || 'Emergency orders could not be loaded.'),
        h('button', { type: 'button', class: 'button button-secondary', onclick: () => load() }, 'Try again'));
    }
  }
  load();
  return h('section', { class: 'pc-emergency-orders', 'aria-labelledby': 'emergency-orders-heading' },
    h('div', { class: 'pc-panel' }, h('h2', { id: 'emergency-orders-heading', tabindex: '-1' }, 'Emergency orders'),
      h('p', {}, 'When an emergency order changes deadlines, record it here once. Due dates on open cases move, and each case shows the first date and the reason.'),
      h('p', { class: 'pc-muted' }, 'An order moves household due dates only. It does not change the agency’s own time limits or approve anyone.')),
    body);
}
