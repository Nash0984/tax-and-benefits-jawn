import { sameCode } from '../identifiers/codeIdentity.js';

// Explicit development bindings to current source packages. These are not
// official application adapters or statements of comprehensive rule coverage.
const programsByState = {
  PA: [
    ['SNAP', 'SNAP food assistance', 'PA_SNAP', 'portfolio-fe6b940d39c5650992bc8b0f'],
    ['TANF', 'TANF cash assistance', 'PA_TANF', 'portfolio-3000f9770f7becfc2a8a97a0'],
    ['LIHEAP', 'LIHEAP heating assistance', 'PA_LIHEAP', 'portfolio-38d6239890a4777133da4ed2'],
    ['CHIP', 'Children’s Health Insurance Program', 'PA_CHIP', 'portfolio-12753adc8e8a205d16fae4fc'],
  ],
  CA: [
    ['SNAP', 'CalFresh food assistance', 'ca_snap', 'portfolio-b43e8e252fb84264665856e2'],
    ['TANF', 'CalWORKs cash assistance', 'ca_tanf', 'portfolio-f7762f7e00cbc4323917d061'],
  ],
};

export function interviewPrograms({ stateCode, catalog, policyDate, snapInterviewPolicy }) {
  if (snapInterviewPolicy) {
    const option = snapInterviewPolicy.forDate(policyDate);
    return option ? [option] : [];
  }
  const jurisdictionCode = typeof stateCode === 'string' ? stateCode.toUpperCase() : '';
  return Object.hasOwn(programsByState, jurisdictionCode) ? programsByState[jurisdictionCode].flatMap(([code, name, programCode, packageId]) => {
    const source = catalog.get(packageId);
    if (!source?.current || source.scopeIssue || source.executionIssue
      || !sameCode(source.programCode, programCode) || !sameCode(source.jurisdictionCode, jurisdictionCode)
      || source.rules.some((rule) => rule.effectiveDate && rule.effectiveDate > policyDate)) return [];
    return [{ code, name, packageId, programCode, jurisdictionCode }];
  }) : [];
}
