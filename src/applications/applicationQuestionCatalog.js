import { readFileSync } from 'node:fs';
import { sameCode } from '../identifiers/codeIdentity.js';
import { familyForSourceProgram } from '../programs/programFamilies.js';

const release = JSON.parse(readFileSync(
  new URL('../../rules/application-questions/release.json', import.meta.url), 'utf8',
));
if (release.schemaVersion !== 1 || !Array.isArray(release.questions)
  || release.questions.length !== release.extraction.questions
  || release.questions.some((question) => !['applicant_reported', 'staff_verified', 'agency_policy'].includes(question.audience))) {
  throw new TypeError('The installed application question release is invalid.');
}

export function applicationSourceQuestions(program) {
  // Collecting both source layers does not select authority precedence or verify their answers.
  return release.questions.filter((question) => question.audience === 'applicant_reported'
    && sameCode(familyForSourceProgram(question.programCode) ?? question.programCode, program.familyId ?? program.code)
    && (sameCode(question.jurisdictionScope, program.jurisdictionCode) || sameCode(question.jurisdictionScope, 'US')))
    .map((question) => ({
      key: `question:${program.code}:${question.recordHash.slice(0, 24)}`,
      step: 6,
      label: `${program.name}: ${question.variableName}${question.unitLabel ? ` (${question.unitLabel})` : ''}`,
      type: question.dataType === 'boolean' ? 'choice' : question.dataType === 'currency_cents' ? 'currency' : 'integer',
      ...(question.dataType === 'boolean' ? { options: ['Yes', 'No', 'Not sure'] } : {}),
      helpText: 'Optional reported information for agency staff to verify. This answer does not decide eligibility.',
      programs: [program.code],
      source: {
        kind: 'policy-variable-question',
        ...release.source,
        recordId: question.variableKey, recordHash: question.recordHash,
        programCode: question.programCode, jurisdictionCode: question.jurisdictionScope,
        dataType: question.dataType, unitLabel: question.unitLabel,
        citation: question.regulatoryCitation,
      },
    }));
}
