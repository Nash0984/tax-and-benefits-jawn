export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function fieldControl(field, value) {
  const wrapper = element('div', undefined, 'application-field');
  const id = `application-${field.key}`;
  const label = element('label', `${field.label}${field.required ? ' (required)' : ''}`);
  label.htmlFor = id;
  wrapper.append(label);

  let input;
  if (field.type === 'choice') {
    input = element('select');
    input.append(new Option('Choose an answer', ''));
    for (const choice of field.options) input.append(new Option(choice, choice));
  } else {
    input = element('input');
    input.type = field.type === 'text' ? 'text' : 'number';
    if (field.type === 'text') input.maxLength = 80;
    else {
      input.inputMode = 'numeric';
      input.step = '1';
      input.min = String(field.min ?? 0);
      if (Number.isSafeInteger(field.max)) input.max = String(field.max);
    }
  }
  input.id = id;
  input.name = field.key;
  input.required = Boolean(field.required);
  input.value = value ?? '';
  wrapper.append(input);
  return { wrapper, input };
}

export function programOptions(settings, draft) {
  const list = element('div', undefined, 'application-program-list');
  for (const program of settings.availablePrograms) {
    const label = element('label', undefined, 'application-program-option');
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'programs';
    checkbox.value = program.code;
    checkbox.checked = draft.programs.includes(program.code);
    const copy = element('span');
    copy.append(element('strong', program.name));
    if (program.authority?.name) copy.append(element('span', ` — ${program.authority.name}`));
    label.append(checkbox, copy);
    list.append(label);
  }
  return list;
}

function selectedPrograms(settings, draft) {
  return settings.availablePrograms.filter((program) => draft.programs.includes(program.code));
}

export function reviewPanel(settings, draft) {
  const panel = element('section', undefined, 'application-review');
  panel.setAttribute('aria-labelledby', 'application-review-heading');
  const heading = element('h3', 'Review your answers');
  heading.id = 'application-review-heading';
  panel.append(heading);
  const list = element('dl');
  const programs = selectedPrograms(settings, draft).map(({ name }) => name).join(', ');
  const entries = [
    ['Programs', programs],
    ...settings.fields
      .filter((field) => Object.hasOwn(draft.answers, field.key)
        && (!field.programs || field.programs.some((code) => draft.programs.includes(code))))
      .map((field) => [field.label, draft.answers[field.key]]),
  ];
  for (const [labelText, value] of entries) {
    list.append(element('dt', labelText), element('dd', value || 'Not provided'));
  }
  panel.append(list);

  const signature = fieldControl({
    key: 'typedSignature',
    label: 'Type the applicant’s first and last name to sign',
    type: 'text',
    required: true,
  }, '');
  signature.input.autocomplete = 'name';
  signature.input.maxLength = 161;
  panel.append(signature.wrapper);

  const check = element('label', undefined, 'application-check');
  const checkbox = element('input');
  checkbox.type = 'checkbox';
  checkbox.name = 'confirmed';
  checkbox.required = true;
  check.append(checkbox, element('span', 'I used fictional information and want to file this application for local agency staff review.'));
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
