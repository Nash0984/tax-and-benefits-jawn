import { request } from './application-api.js';
import {
  element,
  fieldControl,
  programOptions,
  questionGrid,
  reviewPanel,
  showReceipt,
  unavailablePrograms,
} from './application-view.js';
import { reveal } from './folds.js';
import { interviewFieldsAtStep, nextInterviewStep } from './application-navigation.js';
import { applicationConflict } from './application-conflict.js';
import { installWorkspaceDestinations } from './workspaceNavigation.js';

const root = document.querySelector('#application-content');
const status = document.querySelector('#application-status');
const intro = document.querySelector('.application-intro');

let settings;
let draft;
let errorMessage = '';
let saving = false;
let focusApplicationHeading = false;
let pendingSave = null;
let signing = { typedSignature: '', confirmed: false };
let saveConflict = null;

function currentFields() {
  const fields = new Map();
  for (const field of interviewFieldsAtStep(settings, draft.step, draft.programs ?? [], draft.answers ?? {})) {
    const input = document.getElementById(`application-${field.key}`);
    if (input) fields.set(field.key, input);
  }
  return fields;
}

function showError(message) {
  errorMessage = message;
  root.querySelector('#application-error')?.remove();
  const error = element('div', undefined, 'application-error');
  error.id = 'application-error';
  error.append(element('p', message));
  error.setAttribute('role', 'alert');
  error.tabIndex = -1;
  if (saveConflict && !saving) {
    error.append(applicationConflict(settings, draft, saveConflict, {
      keepLocal: () => {
        const pending = pendingSave;
        const fields = currentFields();
        const programs = draft.step === settings.programSelectionStep ? checkedPrograms(root.querySelector('form')) : draft.programs;
        draft = { ...draft, version: saveConflict.version };
        saveConflict = null;
        void saveDraft(pending.step, fields, programs, pending.exit);
      },
      useSaved: () => {
        draft = saveConflict;
        saveConflict = null;
        pendingSave = null;
        errorMessage = '';
        signing = { typedSignature: '', confirmed: false };
        focusApplicationHeading = true;
        render();
      },
    }));
  } else if (pendingSave && draft && !draft.receipt && !saving) {
    const retry = element('button', 'Retry save', 'application-retry');
    retry.type = 'button';
    retry.addEventListener('click', () => {
      const pending = pendingSave;
      if (pending) {
        const fields = new Map();
        for (const field of settings.fields ?? []) {
          if (field.step === pending.sourceStep) {
            const input = document.getElementById(`application-${field.key}`);
            if (input) fields.set(field.key, input);
          }
        }
        const programs = pending.sourceStep === settings.programSelectionStep
          ? checkedPrograms(root.querySelector('form'))
          : pending.programs;
        saveDraft(pending.step, fields, programs, pending.exit);
      }
      else saveDraft(draft.step);
    });
    error.append(document.createElement('br'), retry);
  }
  root.prepend(error);
  error.focus();
}

function render() {
  root.replaceChildren();
  status.textContent = '';
  // The opening line helps a person decide to start. After that the step is what matters.
  intro.hidden = Boolean(draft && !draft.exited);
  if (errorMessage) showError(errorMessage);
  if (draft?.receipt) {
    showReceipt(root, draft.receipt, startApplication, focusApplicationHeading);
    focusApplicationHeading = false;
    return;
  }
  if (!settings.availablePrograms.length && !(draft && !draft.receipt)) {
    const card = element('section', undefined, 'application-card');
    card.append(element('h2', 'You can’t apply here yet'), element('p', 'This agency doesn’t take applications on this site. Find the program you need to see how to apply.'));
    const find = element('a', 'Find programs', 'application-start');
    find.href = '/programs/';
    card.append(find);
    root.append(card);
    const unresolved = unavailablePrograms(settings);
    if (unresolved) root.append(unresolved);
    return;
  }
  if (!draft || draft.exited) {
    const card = element('section', undefined, 'application-card');
    const heading = element('h2', draft ? 'Return to your saved application' : 'Before you start');
    heading.tabIndex = -1;
    card.append(heading);
    if (!draft) {
      card.append(element('p', 'It helps to have these with you:'));
      const ready = element('ul');
      for (const item of ['The names and ages of the people you live with', 'How much each person earns before taxes', 'What you pay for rent, bills, child care and health care']) ready.append(element('li', item));
      card.append(ready, element('p', `There are ${settings.steps.length} short steps. You can stop and come back.`));
    }
    const button = element('button', draft ? 'Return to application' : 'Start application', 'application-start');
    button.type = 'button';
    button.disabled = saving;
    button.addEventListener('click', () => {
      if (draft) {
        draft.exited = false;
        focusApplicationHeading = true;
        render();
      } else startApplication();
    });
    card.append(button);
    root.append(card);
    if (focusApplicationHeading) {
      focusApplicationHeading = false;
      heading.focus();
    }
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
  if (step === settings.programSelectionStep) {
    const programGroup = programOptions(settings, draft);
    card.append(programGroup);
    programGroup.addEventListener('change', () => {
      if (!checkedPrograms(programGroup).length) return;
      programGroup.removeAttribute('aria-invalid');
      programGroup.removeAttribute('aria-describedby');
      root.querySelector('#application-error')?.remove();
      errorMessage = '';
    });
  } else if (step === steps.length - 1) {
    const review = reviewPanel(settings, draft, signing, { disabled: saving, change: (target) => saveDraft(target) });
    card.append(review.panel);
    signature = review.signature;
    confirmed = review.confirmed;
  } else {
    const visible = interviewFieldsAtStep(settings, step, draft.programs ?? [], draft.answers ?? {});
    if (!visible.length) card.append(element('p', 'No more questions on this step.'));
    card.append(questionGrid(visible, settings.availablePrograms, draft.answers, (field) => {
      const control = fieldControl(field, draft.answers?.[field.key]);
      fields.set(field.key, control.input);
      return control;
    }));
  }

  const actions = element('div', undefined, 'application-actions');
  const back = element('button', 'Back', 'secondary');
  back.type = 'button';
  back.disabled = step === 0 || saving;
  back.addEventListener('click', () => saveDraft(nextInterviewStep(settings, step, draft.programs ?? [], -1, draft.answers ?? {}), fields));
  const next = element('button', step === steps.length - 1 ? 'Send application' : 'Save and continue');
  next.type = 'submit';
  next.disabled = saving;
  actions.append(back, next);
  const exit = element('button', 'Save and exit', 'secondary');
  exit.type = 'button';
  exit.disabled = saving;
  exit.addEventListener('click', () => saveDraft(step, fields, step === settings.programSelectionStep ? checkedPrograms(form) : undefined, true));
  actions.append(exit);
  card.append(actions);

  const form = element('form');
  form.noValidate = false;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    reveal(form.querySelector(':invalid'));
    if (!form.reportValidity()) return;
    if (step === settings.programSelectionStep) {
      const chosen = checkedPrograms(form);
      if (!chosen.length) {
        showError('Choose at least one program to continue.');
        const group = form.querySelector('.application-program-list');
        group.setAttribute('aria-invalid', 'true');
        group.setAttribute('aria-describedby', 'application-error');
        return;
      }
      saveDraft(nextInterviewStep(settings, step, chosen, 1, draft.answers ?? {}), fields, chosen);
      return;
    }
    if (step === steps.length - 1) submitApplication(signature.value, confirmed.checked);
    else saveDraft(nextInterviewStep(settings, step, draft.programs ?? [], 1, collectAnswers(fields)), fields);
  });
  form.append(card);
  for (const input of form.querySelectorAll('input,select')) input.disabled = saving;
  root.append(form);
  if (focusApplicationHeading) {
    focusApplicationHeading = false;
    heading.focus();
  }
}

function checkedPrograms(form) {
  return [...form.querySelectorAll('input[name="programs"]:checked')].map((input) => input.value);
}

async function startApplication() {
  saving = true;
  errorMessage = '';
  saveConflict = null;
  render();
  try {
    const result = await request('/api/public-applications', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    draft = result.interview;
    signing = { typedSignature: '', confirmed: false };
    focusApplicationHeading = true;
  } catch (error) {
    errorMessage = error.message;
  } finally {
    saving = false;
    render();
  }
}

function collectAnswers(fields) {
  const answers = { ...(draft.answers ?? {}) };
  for (const [key, input] of fields) {
    const value = input.value.trim();
    if (value !== '') answers[key] = value;
    else delete answers[key];
  }
  return answers;
}

async function saveDraft(step, fields = new Map(), selectedPrograms, exit = false) {
  if (saving) return;
  saving = true;
  errorMessage = '';
  saveConflict = null;
  const answers = collectAnswers(fields);
  signing = { typedSignature: '', confirmed: false };
  const programs = selectedPrograms ?? draft.programs ?? [];
  // Keep every current edit in memory before the request. A failed save can be retried
  // without resetting controls or losing zero-valued answers.
  draft = { ...draft, answers, programs };
  pendingSave = { step, sourceStep: draft.step, programs, exit };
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
    pendingSave = null;
    if (exit) {
      draft.exited = true;
      focusApplicationHeading = true;
    } else {
      focusApplicationHeading = true;
    }
  } catch (error) {
    if (error.code === 'benefit_interview_changed') {
      try {
        const latest = (await request('/api/public-applications')).interview;
        if (latest?.id === draft.id) saveConflict = latest;
      } catch { /* Keep local answers; checking the saved version can be retried. */ }
    }
    errorMessage = saveConflict ? 'Your answers were not overwritten.'
      : error.code ? error.message : 'Your latest answers could not be saved. Keep this page open and try again.';
  } finally {
    saving = false;
    render();
  }
}

async function submitApplication(typedSignature, confirmed) {
  if (saving) return;
  signing = { typedSignature, confirmed };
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
  request('/api/session').catch(() => ({})).then((session) => {
    installWorkspaceDestinations(document.querySelector('.banner-tools'), session || {});
  });
  try {
    settings = await request('/api/public-applications');
    draft = settings.interview;
    render();
  } catch {
    status.textContent = 'The application did not open. Refresh the page.';
  }
}

load();
