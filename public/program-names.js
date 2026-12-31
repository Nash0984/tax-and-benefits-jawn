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

export const counted = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** A source package in words: "TANF, AR (past version)". */
export function packageName(pkg) {
  const program = String(pkg.programCode ?? '').replace(new RegExp(`^${pkg.jurisdictionCode}_`, 'i'), '');
  const place = String(pkg.jurisdictionCode ?? '').toUpperCase();
  return `${program.replaceAll('_', ' ').toUpperCase()}, ${place}${pkg.current === false ? ' (past version)' : ''}`;
}
