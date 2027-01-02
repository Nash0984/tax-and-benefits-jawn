// Plain names for the program codes that rule and agency records use, and counts worded for one or many.
const NAMES = new Map(Object.entries({
  snap: 'SNAP food assistance',
  medicaid: 'Medicaid',
  chip: 'Children’s health coverage (CHIP)',
  tanf: 'TANF cash assistance',
  liheap: 'LIHEAP heating assistance',
  wic: 'WIC nutrition services',
  'summer-ebt': 'SUN Bucks (Summer EBT)',
  'child-welfare': 'Child welfare',
  'child-care-assistance-ccdf': 'Child care assistance',
  'caregiver-support': 'Caregiver support',
}));

export function programName(code) {
  const known = NAMES.get(String(code).toLowerCase());
  if (known) return known;
  const words = String(code).replaceAll(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A case in words: "SNAP, federal rules" or "Medicaid, PA". */
export function caseName({ programCode, jurisdictionCode }, applicant = false) {
  const place = String(jurisdictionCode ?? '').toUpperCase();
  const code = String(programCode ?? '').replace(new RegExp(`^${place}_`, 'i'), '');
  // A person knows the program by its name. Staff also need to know whose rules the case uses.
  if (applicant) return programName(code);
  return `${code.replaceAll('_', ' ')}, ${place === 'US' ? 'federal rules' : place}`;
}

// Where a case stands, in words for agency staff and for the person whose case it is.
const STAFF_STATES = { draft: 'Needs facts', filed: 'Ready to check', awaiting_information: 'Waiting for information',
  ready_for_review: 'Ready for review', under_review: 'Ready to decide', determined: 'Decided', forwarded: 'Packet tested' };
const PERSON_STATES = { draft: 'Not sent yet', filed: 'Sent to the agency', awaiting_information: 'The agency needs something',
  ready_for_review: 'The agency is reading your answer', under_review: 'The agency is reviewing it', determined: 'Decided', forwarded: 'Decided' };
export function caseState(view, applicant = false) {
  const state = view.workflowState || view.state || 'draft';
  return (applicant ? PERSON_STATES : STAFF_STATES)[state] ?? String(state).replaceAll('_', ' ');
}

const ACRONYMS = new Set(['abawd', 'agi', 'ami', 'chip', 'eitc', 'fpl', 'magi', 'ptc', 'smi', 'snap', 'ssi', 'ssn', 'sua', 'tanf', 'ui', 'wic']);
/** The name of a saved fact as words: "SUA internet fee included". */
export function factWords(name) {
  const text = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_.-]+/g, ' ').trim().split(/\s+/)
    .map((word) => (ACRONYMS.has(word.toLowerCase()) ? word.toUpperCase() : word.toLowerCase())).join(' ');
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : name;
}

export const counted = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** A source package in words: "TANF, AR (past version)". */
export function packageName(pkg) {
  const program = String(pkg.programCode ?? '').replace(new RegExp(`^${pkg.jurisdictionCode}_`, 'i'), '');
  const place = String(pkg.jurisdictionCode ?? '').toUpperCase();
  return `${program.replaceAll('_', ' ').toUpperCase()}, ${place}${pkg.current === false ? ' (past version)' : ''}`;
}
