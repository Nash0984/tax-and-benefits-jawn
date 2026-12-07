export function fieldApplies(field, programs) {
  return !field.programs?.length || field.programs.some((code) => programs.includes(code));
}

export function interviewFieldsAtStep(settings, step, programs) {
  return (settings.fields ?? []).filter((field) => field.step === step && fieldApplies(field, programs));
}

export function nextInterviewStep(settings, step, programs, direction = 1) {
  const finalStep = settings.steps.length - 1;
  let next = step + direction;
  while (next > 0 && next < finalStep && next !== settings.programSelectionStep
    && !interviewFieldsAtStep(settings, next, programs).length) next += direction;
  return Math.max(0, Math.min(next, finalStep));
}
