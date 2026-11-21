// A test-only subset of the donor's intake → prep → review → file state machine.
// These definitions describe permitted actions and informational notices, not tax policy.
export const stages = Object.freeze([
  { id: 'intake', label: 'Intake', role: 'Resident', description: 'Confirm the fictional record and choose assisted or self-preparation.' },
  { id: 'prep', label: 'Preparation', role: 'Resident or test preparer', description: 'Prepare the test record without entering personal information or calculating a refund.' },
  { id: 'review', label: 'Independent review', role: 'Test reviewer and resident', description: 'Review the prepared record, resolve corrections, and let the resident confirm the reviewed version.' },
  { id: 'file', label: 'Test filing', role: 'Test site coordinator', description: 'Run local submission and acknowledgment steps. Nothing is sent to the IRS.' },
  { id: 'benefits', label: 'Optional screening', role: 'Resident', description: 'After an accepted test acknowledgment, grant separate permission for jawn_iee screening.' },
]);

const phases = {
  draft: ['intake', 'Resident', 'Check the fictional return and submit intake.'],
  intake_revision: ['intake', 'Resident', 'Review the intake again and send it back to the preparer.'],
  prep_ready: ['prep', 'Volunteer preparer', 'The test preparer checks the record before independent review.'],
  self_prep: ['prep', 'Resident', 'Review the fictional return and send it for independent review.'],
  review_ready: ['review', 'Independent reviewer', 'The independent reviewer can approve or return the preparation.'],
  signature_requested: ['review', 'Resident', 'Check the reviewed record and confirm the test signature.'],
  file_ready: ['file', 'Site coordinator', 'The site coordinator runs the test submission.'],
  transmitted: ['file', 'Site coordinator', 'The site coordinator records a test acknowledgment. No return was sent to the IRS.'],
  rejected: ['file', 'Site coordinator', 'A test acknowledgment was rejected. The coordinator can retry the test transmission.'],
  accepted: ['benefits', 'Resident (optional)', 'If you choose, allow a screening with this accepted test record.'],
  stopped: ['stopped', 'No further action', 'This practice return was stopped. No further filing or screening can take place.'],
};

export const guide = Object.freeze({
  stages,
  boundaries: [
    { title: 'Prepare without personal information', description: 'Use only the fictional figures provided. This exercise never asks for names, tax IDs, signatures, or uploads.' },
    { title: 'Keep review and signing separate', description: 'The independent test reviewer cannot prepare the record or sign for the resident. A returned record must be reviewed again.' },
    { title: 'Distinguish submission from acceptance', description: 'A test submission is not a test acknowledgment. Neither is an official acknowledgment, refund, or proof of filing.' },
    { title: 'Ask separately before screening', description: 'Test acceptance cannot grant permission or determine benefit eligibility. Permission expires or can be withdrawn.' },
    { title: 'Read notices in context', description: 'Each notice records a completed action and its wording at that time. Guidance about the next step is not evidence the step happened.' },
  ],
  sourceLinks: [
    { label: 'VITA screen specification', url: 'https://docs.google.com/document/d/16V4VGskiaW09QZUUb2Vrddr7p5m-qt9NaFnwtqIsUbM/edit' },
    { label: 'VITA benefits screen map', url: 'https://miro.com/app/board/uXjVERQigKQ=/?moveToWidget=3458764689592349105' },
    { label: 'IRS VITA/TCE quality site requirements', url: 'https://www.irs.gov/pub/irs-pdf/p5166.pdf' },
    { label: 'USWDS step indicator guidance', url: 'https://designsystem.digital.gov/components/step-indicator/' },
  ],
});

const reviewChecks = [
  { id: 'tax-year', label: 'I checked the tax year' },
  { id: 'income', label: 'I checked the annual income' },
  { id: 'household', label: 'I checked the household size and number of children' },
];

function action(id, from, role, to, label, title, body, { confirmation = null, mode, checks, version = '1.0.0' } = {}) {
  return { id, from, role, to, mode, label, confirmation, checks, notice: { version, title, body } };
}

const transitions = [
  action('send-intake', ['draft', 'intake_revision'], 'resident', (mode) => mode === 'self' ? 'self_prep' : 'prep_ready',
    'Confirm and send test intake', 'Test intake received', 'Your intake was recorded. Nothing was filed.',
    { confirmation: 'I reviewed the fictional record and am not providing real tax information.' }),
  action('ask-intake', ['prep_ready'], 'preparer', 'intake_revision',
    'Return to resident for intake review', 'Review the test intake', 'The test preparer returned this record. Review the fictional details and send the intake again.'),
  action('prepare-assisted', ['prep_ready'], 'preparer', 'review_ready',
    'Send prepared record for review', 'Prepared for independent review', 'The test preparer completed preparation. A separate review is required.',
    { confirmation: 'I checked the test tax year, annual income, household size, and children against the fictional intake.' }),
  action('prepare-self', ['self_prep'], 'resident', 'review_ready',
    'Send self-prepared record for review', 'Self-prepared record received', 'The fictional return is ready for independent review. It was not filed.',
    { confirmation: 'I checked the test tax year, annual income, household size, and children against the fictional intake.' }),
  action('return-for-correction', ['review_ready'], 'reviewer', (mode) => mode === 'self' ? 'self_prep' : 'prep_ready',
    'Return preparation for correction', 'Preparation needs another look', 'The review was not approved. Preparation must be completed again before another review.'),
  action('approve-review', ['review_ready'], 'reviewer', 'signature_requested',
    'Approve test review', 'Ready for test signature',
    'The independent test reviewer checked the tax year, annual income, household size, and number of children against the fictional intake. Only the resident can confirm the next step.',
    { confirmation: 'I completed this independent test review.', checks: reviewChecks, version: '1.1.0' }),
  action('sign-practice', ['signature_requested'], 'resident', 'file_ready',
    'Confirm test signature', 'Test signature recorded', 'This practice confirmation is not a legal signature or an IRS authorization.',
    { confirmation: 'I reviewed the fictional record. I am confirming a test step, not signing a real tax return.' }),
  action('run-submission', ['file_ready', 'rejected'], 'coordinator', 'transmitted',
    'Run test submission', 'Test submission recorded', 'No return was sent to the IRS. A test acknowledgment is still pending.',
    { confirmation: 'I understand this action is local to the test and sends nothing to the IRS.' }),
  action('acknowledge-rejected', ['transmitted'], 'coordinator', 'rejected',
    'Record test rejection', 'Test acknowledgment: rejected', 'The coordinator recorded a simulated rejection. The coordinator may retry. No benefit data was shared.'),
  action('acknowledge-accepted', ['transmitted'], 'coordinator', 'accepted',
    'Record test acceptance', 'Test acknowledgment: accepted', 'This is not an IRS receipt. Optional benefit screening still requires the resident’s separate permission.'),
  action('stop-practice', ['draft', 'intake_revision', 'self_prep', 'signature_requested'], 'resident', 'stopped',
    'Stop this practice return', 'Practice return stopped', 'Nothing was filed and no benefit screening can start from this return.',
    { confirmation: 'I want to end this practice return. It will remain in my history.' }),
];

export function practicePhase(phase) {
  const [stage, nextRole, nextAction] = phases[phase];
  return { stage, stageLabel: stages.find(({ id }) => id === stage)?.label ?? 'Stopped', nextRole, nextAction };
}

export function practiceActions(record, role, actor) {
  if (role === 'reviewer' && record.prepared_by === actor) return [];
  return transitions.filter(({ from, role: required, mode }) =>
    required === role && from.includes(record.phase) && (!mode || mode === record.mode));
}
