// Names the dates a package covers in a list where a program has one package for each period.
const day = (value) => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const dates = (pkg, key) => (pkg.rules || []).map((rule) => rule[key]).filter(Boolean).sort();
const sameProgram = (a, b) => a.programCode === b.programCode && a.jurisdictionCode === b.jurisdictionCode;

export function packagePeriodLabel(pkg, packages) {
  if (!packages.some((other) => sameProgram(other, pkg) && dates(other, 'effectiveThrough').length)) return '';
  const from = dates(pkg, 'effectiveDate').at(-1);
  const through = dates(pkg, 'effectiveThrough')[0];
  if (!from) return through ? ` · through ${day(through)}` : '';
  return ` · ${day(from)} ${through ? `to ${day(through)}` : 'and later'}`;
}
