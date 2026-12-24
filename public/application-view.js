import { fieldApplies } from './application-navigation.js';

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = String(text);
  if (className) node.className = className;
  return node;
}

export function fieldControl(field, value, prefix = 'application') {
  const wrapper = element('div', undefined, 'application-field');
  const id = `${prefix}-${field.key}`;
  const label = element('label', `${field.label}${field.required ? ' (required)' : ''}`);
  label.htmlFor = id;
  wrapper.append(label);

  let input;
  if (field.type === 'choice') {
    input = element('select');
    input.append(new Option('Choose an answer', ''));
    for (const choice of field.options ?? []) input.append(new Option(choice, choice));
  } else {
    input = element('input');
    input.type = field.type === 'text' ? 'text' : 'number';
    if (field.type === 'text') input.maxLength = 80;
    else {
      input.inputMode = field.type === 'currency' ? 'decimal' : 'numeric';
      input.step = field.type === 'currency' ? '0.01' : '1';
      if (field.min !== undefined && field.min !== null) input.min = String(field.min);
      else if (!['integer', 'currency'].includes(field.type)) input.min = '0';
      if (field.max !== undefined && field.max !== null) input.max = String(field.max);
    }
  }
  input.id = id;
  input.name = field.key;
  input.required = Boolean(field.required);
  input.value = value ?? '';
  const helpId = `${id}-help`;
  const helpParts = [];
  if (field.source?.jurisdictionCode) helpParts.push(`Applies to ${field.source.jurisdictionCode}.`);
  if (field.helpText) helpParts.push(field.helpText);
  if (helpParts.length) {
    const help = element('span', helpParts.join(' '), 'application-help');
    help.id = helpId;
    input.setAttribute('aria-describedby', helpId);
    wrapper.append(input, help);
  } else {
    wrapper.append(input);
  }
  return { wrapper, input };
}

export function programOptions(settings, draft) {
  const section = element('fieldset', undefined, 'application-program-list');
  section.append(element('legend', 'Choose the programs you want the agency to review.'));
  for (const program of settings.availablePrograms ?? []) {
    const label = element('label', undefined, 'application-program-option');
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'programs';
    checkbox.value = program.code;
    checkbox.checked = (draft.programs ?? []).includes(program.code);
    const copy = element('span', undefined, 'application-program-copy');
    copy.append(element('strong', program.name));
    const boundary = program.jurisdictionCode ? `Applies in ${program.jurisdictionCode}` : '';
    if (boundary) copy.append(element('span', boundary, 'application-program-boundary'));
    if (program.authority?.name) copy.append(element('span', `Responsible public agency: ${program.authority.name}`));
    if (program.sourceSummary) copy.append(element('span', program.sourceSummary, 'application-help'));
    label.append(checkbox, copy);
    section.append(label);
  }
  const unresolved = unavailablePrograms(settings);
  if (unresolved) section.append(unresolved);
  return section;
}

export function unavailablePrograms(settings) {
  const items = settings.unavailablePrograms ?? [];
  if (!items.length) return null;
  const notice = element('section', undefined, 'application-unresolved');
  notice.append(element('h3', 'Programs not available to select'));
  notice.append(element('p', 'These program and jurisdiction configurations are unresolved. This does not indicate eligibility or ineligibility.'));
  const list = element('ul');
  for (const item of items) {
    const li = element('li');
    li.append(element('strong', item.name || item.programCode));
    li.append(element('span', ` · ${item.jurisdictionCode}: ${item.reason}`));
    list.append(li);
  }
  notice.append(list);
  return notice;
}

export function reviewPanel(settings, draft, signing = {}) {
  const panel = element('section', undefined, 'application-review');
  panel.setAttribute('aria-labelledby', 'application-review-heading');
  const heading = element('h3', 'Review your answers');
  heading.id = 'application-review-heading';
  panel.append(heading);
  const list = element('dl');
  const selected = (settings.availablePrograms ?? []).filter(({ code }) => (draft.programs ?? []).includes(code));
  list.append(element('dt', 'Selected program boundaries'));
  const boundaries = selected.map((program) => {
    const jurisdiction = program.jurisdictionCode || 'Jurisdiction not specified';
    return `${program.name} — ${jurisdiction}`;
  }).join('; ');
  list.append(element('dd', boundaries || 'No programs selected'));
  for (const field of (settings.fields ?? []).filter((item) => fieldApplies(item, draft.programs ?? [], draft.answers ?? {})
    && Object.hasOwn(draft.answers ?? {}, item.key)
    && draft.answers[item.key] !== ''
    && draft.answers[item.key] !== null
    && draft.answers[item.key] !== undefined)) {
    const labelText = field.source?.jurisdictionCode
      ? `${field.label} (${field.source.jurisdictionCode})`
      : field.label;
    list.append(element('dt', labelText), element('dd', draft.answers[field.key]));
  }
  panel.append(list);

  const signature = fieldControl({
    key: 'typedSignature',
    label: 'Type the applicant’s first and last name to sign',
    type: 'text',
    required: true,
  }, '', 'application-review');
  signature.input.autocomplete = 'name';
  signature.input.maxLength = 161;
  signature.input.value = signing.typedSignature ?? '';
  panel.append(signature.wrapper);

  const check = element('label', undefined, 'application-check');
  const checkbox = element('input');
  checkbox.type = 'checkbox';
  checkbox.name = 'confirmed';
  checkbox.required = true;
  checkbox.checked = signing.confirmed === true;
  check.append(checkbox, element('span', 'I used fictional information and want to record it for local agency staff review.'));
  panel.append(check);
  return { panel, signature: signature.input, confirmed: checkbox };
}

export function showReceipt(root, receipt, onStart, focusHeading) {
  const panel = element('section', undefined, 'application-receipt');
  panel.setAttribute('aria-labelledby', 'application-receipt-heading');
  const heading = element('h2', 'Application recorded for staff review');
  heading.id = 'application-receipt-heading';
  heading.tabIndex = -1;
  panel.append(heading);
  panel.append(element('p', 'This local receipt confirms that a case was recorded for staff review. Nothing was sent to a public agency, and this is not an eligibility decision.'));
  const list = element('ul');
  for (const item of receipt.cases) {
    const row = element('li');
    row.append(element('strong', `${item.program} · ${item.reference}`));
    row.append(element('p', item.reused
      ? 'A new filing was added to the existing program case for staff review.'
      : 'A program case was recorded for staff review.'));
    list.append(row);
  }
  panel.append(list);
  panel.append(element('p', 'Keep this browser session to return to this receipt. To view a case later, ask agency staff for a separate case access code.'));
  const actions = element('div', undefined, 'application-actions');
  const print = element('button', 'Print receipt');
  print.type = 'button';
  print.addEventListener('click', () => window.print());
  const start = element('button', 'Start another application');
  start.type = 'button';
  start.addEventListener('click', onStart);
  actions.append(print, start);
  panel.append(actions);
  root.replaceChildren(panel);
  if (focusHeading) heading.focus();
}
