import { request } from './application-api.js';
import {
  element,
  fieldControl,
  programOptions,
  reviewPanel,
  showReceipt,
} from './application-view.js';

const root = document.querySelector('#application-content');
const status = document.querySelector('#application-status');

let settings;
let draft;
let errorMessage = '';
let saving = false;
let focusApplicationHeading = false;

function showError(message) {
  errorMessage = message;
  const error = element('p', message, 'application-error');
  error.setAttribute('role', 'alert');
  root.prepend(error);
}

function render() {
  root.replaceChildren();
  status.textContent = '';
  if (errorMessage) showError(errorMessage);
  if (!settings.availablePrograms.length) {
    root.append(element('p', 'Applications are not configured for this agency. Use the directory for program information and official next steps.'));
    return;
  }
  if (draft?.receipt) {
    showReceipt(root, draft.receipt, startApplication, focusApplicationHeading);
    focusApplicationHeading = false;
    return;
  }
  if (!draft) {
    const card = element('section', undefined, 'application-card');
    card.append(element('h2', 'Begin without signing in'));
    card.append(element('p', 'No account is created. Your progress can be resumed in this browser for up to 30 days.'));
    const button = element('button', 'Start application', 'application-start');
    button.type = 'button';
    button.disabled = saving;
    button.addEventListener('click', () => startApplication());
    card.append(button);
    root.append(card);
    return;
  }

  const step = draft.step;
  const steps = settings.steps;
  const progress = element('div', undefined, 'application-progress');
  progress.append(element('span', `Step ${step + 1} of ${steps.length}: ${steps[step]}`));
  const bar = element('progress');
  bar.max = steps.length;
  bar.value = step + 1;
  bar.setAttribute('aria-label', 'Application progress');
  progress.append(bar);
  const card = element('section', undefined, 'application-card');
  const heading = element('h2', steps[step]);
  heading.id = 'application-step-heading';
  heading.tabIndex = -1;
  card.append(progress, heading);

  const fields = new Map();
  let signature;
  let confirmed;
  if (step === 5) {
    card.append(element('p', 'Choose every program you want this agency to review.'));
    card.append(programOptions(settings, draft));
  } else if (step === steps.length - 1) {
    const review = reviewPanel(settings, draft);
    card.append(review.panel);
    signature = review.signature;
    confirmed = review.confirmed;
  } else {
    const grid = element('div', undefined, 'application-fields-grid');
    const visible = settings.fields.filter((field) => field.step === step
      && (!field.programs || field.programs.some((code) => draft.programs.includes(code))));
    for (const field of visible) {
      const control = fieldControl(field, draft.answers[field.key]);
      fields.set(field.key, control.input);
      grid.append(control.wrapper);
    }
    card.append(grid);
  }

  const actions = element('div', undefined, 'application-actions');
  const back = element('button', 'Back', 'secondary');
  back.type = 'button';
  back.disabled = step === 0 || saving;
  back.addEventListener('click', () => saveDraft(step - 1));
  const next = element('button', step === steps.length - 1 ? 'Submit for staff review' : 'Save and continue');
  next.type = 'submit';
  next.disabled = saving;
  actions.append(back, next);
  card.append(actions);

  const form = element('form');
  form.noValidate = false;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    if (step === 5) {
      const chosen = [...form.querySelectorAll('input[name="programs"]:checked')].map((input) => input.value);
      if (!chosen.length) {
        showError('Choose at least one program to continue.');
        return;
      }
      draft.programs = chosen;
    }
    if (step === steps.length - 1) submitApplication(signature.value, confirmed.checked);
    else saveDraft(Math.min(step + 1, steps.length - 1), fields);
  });
  form.append(card);
  root.append(form);
  if (focusApplicationHeading) {
    focusApplicationHeading = false;
    heading.focus();
  }
}

async function startApplication() {
  saving = true;
  errorMessage = '';
  render();
  try {
    const result = await request('/api/public-applications', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    draft = result.interview;
    focusApplicationHeading = true;
  } catch (error) {
    errorMessage = error.message;
  } finally {
    saving = false;
    render();
  }
}

async function saveDraft(step, fields = new Map()) {
  if (saving) return;
  saving = true;
  errorMessage = '';
  const answers = { ...draft.answers };
  for (const [key, input] of fields) {
    if (input.value.trim()) answers[key] = input.value.trim();
    else delete answers[key];
  }
  const programs = draft.programs;
  render();
  try {
    const result = await request(`/api/public-applications/${encodeURIComponent(draft.id)}`, {
      method: 'PUT',
      body: JSON.stringify({
        version: draft.version,
        step,
        answers,
        programs,
        identityProofCaseId: null,
      }),
    });
    draft = result.interview;
    focusApplicationHeading = true;
  } catch (error) {
    errorMessage = error.message;
  } finally {
    saving = false;
    render();
  }
}

async function submitApplication(typedSignature, confirmed) {
  if (saving) return;
  saving = true;
  errorMessage = '';
  render();
  try {
    const result = await request(`/api/public-applications/${encodeURIComponent(draft.id)}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        version: draft.version,
        typedSignature,
        confirmed,
      }),
    });
    draft = result.interview;
    focusApplicationHeading = true;
  } catch (error) {
    errorMessage = error.message;
  } finally {
    saving = false;
    render();
  }
}

async function load() {
  try {
    settings = await request('/api/public-applications');
    draft = settings.interview;
    render();
  } catch {
    status.textContent = 'The application could not be opened. Choose the agency handling your application, then try again.';
  }
}

load();
