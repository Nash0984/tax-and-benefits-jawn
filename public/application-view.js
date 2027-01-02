import { foldRow } from './folds.js';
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

const openPrograms = new Set();

/**
 * The questions on one step. Optional questions about a single program sit in that program's own row, so the
 * step starts short. A row opens by itself when it is the only one or already holds an answer.
 */
export function questionGrid(fields, programs, answers, makeControl) {
  const section = element('div');
  const grid = element('div', undefined, 'application-fields-grid');
  const byProgram = new Map();
  for (const field of fields) {
    if (field.source?.kind !== 'policy-variable-question') {
      grid.append(makeControl(field).wrapper);
      continue;
    }
    const code = field.programs[0];
    byProgram.set(code, [...(byProgram.get(code) ?? []), field]);
  }
  if (grid.childNodes.length) section.append(grid);
  if (!byProgram.size) return section;
  const rows = element('div', undefined, 'folds');
  for (const [code, questions] of byProgram) {
    const name = (programs ?? []).find((program) => program.code === code)?.name ?? code;
    const questionsGrid = element('div', undefined, 'application-fields-grid');
    for (const field of questions) {
      const label = field.label.startsWith(`${name}: `) ? field.label.slice(name.length + 2) : field.label;
      questionsGrid.append(makeControl({ ...field, label, helpText: '', source: undefined }).wrapper);
    }
    const open = byProgram.size === 1 || openPrograms.has(code) || questions.some((field) => String(answers?.[field.key] ?? '') !== '');
    const row = foldRow(name, { value: questions.length === 1 ? '1 question' : `${questions.length} questions`, open }, questionsGrid);
    row.addEventListener('toggle', () => (row.open ? openPrograms.add(code) : openPrograms.delete(code)));
    rows.append(row);
  }
  section.append(element('h3', 'More about each program'),
    element('p', 'You can skip these. Agency staff check your answers.'), rows);
  return section;
}

export function programOptions(settings, draft) {
  const section = element('fieldset', undefined, 'application-program-list');
  section.append(element('legend', 'Which programs do you want to apply for?'));
  for (const program of settings.availablePrograms ?? []) {
    const label = element('label', undefined, 'application-program-option');
    const checkbox = element('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'programs';
    checkbox.value = program.code;
    checkbox.checked = (draft.programs ?? []).includes(program.code);
    const copy = element('span', undefined, 'application-program-copy');
    copy.append(element('strong', program.name));
    const runBy = program.authority?.name;
    if (runBy) copy.append(element('span', runBy, 'application-program-boundary'));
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
  const notice = element('details', undefined, 'fold fold-alone application-unresolved');
  const summary = element('summary');
  summary.append(element('span', `Not available here yet (${items.length})`, 'fold-title'));
  const body = element('div', undefined, 'fold-body');
  body.append(element('p', 'You may still qualify. Ask the agency how to apply.'));
  const list = element('ul');
  for (const item of items) list.append(element('li', item.name || item.programCode));
  body.append(list);
  notice.append(summary, body);
  return notice;
}

/** Every answer under the step it came from, with a way back to that step. */
export function reviewPanel(settings, draft, signing = {}, { change, disabled = false } = {}) {
  const panel = element('section', undefined, 'application-review');
  panel.setAttribute('aria-labelledby', 'application-review-heading');
  const heading = element('h3', 'Check your answers');
  heading.id = 'application-review-heading';
  panel.append(heading);
  const group = (step, rows) => {
    const section = element('section', undefined, 'application-review-step');
    const head = element('div', undefined, 'application-review-head');
    head.append(element('h4', settings.steps[step]));
    if (change) {
      const button = element('button', 'Change', 'application-change');
      button.type = 'button';
      button.disabled = disabled;
      button.setAttribute('aria-label', `Change ${settings.steps[step]}`);
      button.addEventListener('click', () => change(step));
      head.append(button);
    }
    const list = element('dl');
    for (const [label, value] of rows) list.append(element('dt', label), element('dd', value));
    section.append(head, list);
    panel.append(section);
  };
  const selected = (settings.availablePrograms ?? []).filter(({ code }) => (draft.programs ?? []).includes(code));
  const answers = draft.answers ?? {};
  const answered = (settings.fields ?? []).filter((item) => fieldApplies(item, draft.programs ?? [], answers)
    && ![undefined, null, ''].includes(answers[item.key]));
  for (let step = 0; step < settings.steps.length - 1; step += 1) {
    const rows = answered.filter((field) => field.step === step).map((field) => [field.label, answers[field.key]]);
    if (step === settings.programSelectionStep) {
      rows.unshift(['Programs', selected.map((program) => (program.jurisdictionCode
        ? `${program.name} (${program.jurisdictionCode.toUpperCase()})` : program.name)).join(', ') || 'No programs selected']);
    }
    if (rows.length) group(step, rows);
  }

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
  check.append(checkbox, element('span', 'I used made-up information. Send it to agency staff to review.'));
  panel.append(check);
  return { panel, signature: signature.input, confirmed: checkbox };
}

export function showReceipt(root, receipt, onStart, focusHeading) {
  const panel = element('section', undefined, 'application-receipt');
  panel.setAttribute('aria-labelledby', 'application-receipt-heading');
  const heading = element('h2', 'We have your application');
  heading.id = 'application-receipt-heading';
  heading.tabIndex = -1;
  panel.append(heading);
  panel.append(element('p', 'Agency staff will review it. This is a test, so nothing went to a government agency.'));
  const list = element('ul');
  for (const item of receipt.cases) {
    const row = element('li');
    row.append(element('strong', `${item.program}: ${item.reference}`));
    row.append(element('p', item.reused
      ? 'Added to your existing case.'
      : 'New case.'));
    list.append(row);
  }
  panel.append(list);
  panel.append(element('h3', 'What happens next'));
  const next = element('ol');
  for (const text of ['Keep your case number. Print this page or write it down.', 'The agency may ask you for proof. Answer by the date in its letter.',
    'Ask agency staff for an access code to check your case here.']) next.append(element('li', text));
  panel.append(next);
  const check = element('p');
  const link = element('a', 'Check your case');
  link.href = '/program-cases.html?applicant=1';
  check.append(link);
  panel.append(check);
  const actions = element('div', undefined, 'application-actions');
  const print = element('button', 'Print receipt');
  print.type = 'button';
  print.addEventListener('click', () => window.print());
  const start = element('button', 'Start another application', 'secondary');
  start.type = 'button';
  start.addEventListener('click', onStart);
  actions.append(print, start);
  panel.append(actions);
  root.replaceChildren(panel);
  if (focusHeading) heading.focus();
}
