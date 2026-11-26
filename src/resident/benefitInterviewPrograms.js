import { sameCode } from '../identifiers/codeIdentity.js';

// Explicit development bindings to current source packages. These are not
// official application adapters or statements of comprehensive rule coverage.
const programsByState = {
  PA: [
    ['SNAP', 'SNAP food assistance', 'PA_SNAP', 'portfolio-fbc4d57345aa660c96706d8a'],
    ['TANF', 'TANF cash assistance', 'PA_TANF', 'portfolio-91f24c818dc96139ed1142e4'],
    ['LIHEAP', 'LIHEAP heating assistance', 'PA_LIHEAP', 'portfolio-3f4a80fe60acf8a0af78824d'],
    ['CHIP', 'Children’s Health Insurance Program', 'PA_CHIP', 'portfolio-e39a71a95f7ed9d9c8e0eed7'],
  ],
  CA: [
    ['SNAP', 'CalFresh food assistance', 'ca_snap', 'portfolio-179e8cf13594f9d47b1a3558'],
    ['TANF', 'CalWORKs cash assistance', 'ca_tanf', 'portfolio-71893f87d7d8c49916f3e9af'],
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
