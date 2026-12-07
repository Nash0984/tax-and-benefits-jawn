import { INTERVIEW_FIELDS, INTERVIEW_STEPS } from '../resident/benefitInterviewFields.js';
import { applicationSourceQuestions } from './applicationQuestionCatalog.js';

export const applicationSteps = INTERVIEW_STEPS;
export const programFactKey = (code, name) => `program:${code}:${name}`;

export function applicationFormFields(programs, catalog) {
  const fields = INTERVIEW_FIELDS.map((field) => ({ ...field }));
  for (const program of programs) {
    fields.push(...applicationSourceQuestions(program));
    const source = catalog.get(program.packageId);
    if (!source) continue;
    for (const fact of source.requiredFacts) {
      // A solver symbol alone is not a human-facing question or a unit declaration.
      // Unlabelled inputs stay visible in staff policy review, not invented here.
      if (!fact.editableByApplicant || !fact.label
        || !['Bool', 'Int', 'String'].includes(fact.type)) continue;
      if (source.caseWorkflow === 'snap-benefit' && ['householdSize', 'monthlyGrossIncome'].includes(fact.name)) continue;
      fields.push({
        key: programFactKey(program.code, fact.name),
        label: `${program.name}: ${fact.label}`,
        step: 6,
        type: fact.type === 'Bool' ? 'choice' : fact.type === 'Int' ? 'integer' : 'text',
        ...(fact.type === 'Bool' ? { options: ['Yes', 'No'] } : {}),
        ...(Number.isSafeInteger(fact.minimum) ? { min: fact.minimum } : {}),
        ...(Number.isSafeInteger(fact.maximum) ? { max: fact.maximum } : {}),
        helpText: fact.helpText ?? 'Your answer is reported information for agency staff to verify.',
        programs: [program.code],
        source: {
          packageId: source.id, packageHash: source.hash,
          programCode: source.programCode, jurisdictionCode: source.jurisdictionCode,
          factName: fact.name, factType: fact.type,
        },
      });
    }
  }
  return fields;
}

export function selectedApplicationFields(fields, programs) {
  return fields.filter((field) => !field.programs || field.programs.some((code) => programs.includes(code)));
}
