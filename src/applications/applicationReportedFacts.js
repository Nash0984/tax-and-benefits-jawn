import { AppError } from '../errors.js';
import { validPortfolioFact } from '../rules/portfolioFactSchema.js';

export function applicationReportedFacts(source, interview) {
  const facts = {};
  for (const answer of interview.answers) {
    if (!answer.source || answer.source.kind === 'policy-variable-question') continue;
    const declaration = source.requiredFacts.find((fact) => fact.name === answer.source.factName);
    if (answer.source.packageId !== source.id || answer.source.packageHash !== source.hash
      || !declaration?.editableByApplicant || declaration.type !== answer.source.factType) {
      throw new AppError(409, 'application_question_changed',
        'A program question changed. Your draft is retained; review the current question before filing.');
    }
    const value = declaration.type === 'Bool'
      ? answer.value === 'Yes' ? true : answer.value === 'No' ? false : null
      : declaration.type === 'Int' ? Number(answer.value) : answer.value;
    if (!validPortfolioFact(declaration.name, declaration.type, value, declaration)) {
      throw new AppError(400, 'invalid_application_answer', 'A reported program answer does not match its declared type.');
    }
    facts[declaration.name] = value;
  }
  return facts;
}
