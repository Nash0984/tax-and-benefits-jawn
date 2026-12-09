import { fieldApplies } from './interview-conditions.js';

export { fieldApplies };

export function interviewFieldsAtStep(settings, step, programs, answers = {}) {
  return (settings.fields ?? []).filter((field) => field.step === step && fieldApplies(field, programs, answers));
}

export function nextInterviewStep(settings, step, programs, direction = 1, answers = {}) {
  const finalStep = settings.steps.length - 1;
  let next = step + direction;
  while (next > 0 && next < finalStep && next !== settings.programSelectionStep
    && !interviewFieldsAtStep(settings, next, programs, answers).length) next += direction;
  return Math.max(0, Math.min(next, finalStep));
}
