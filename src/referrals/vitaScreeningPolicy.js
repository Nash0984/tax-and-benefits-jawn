function monthlyLimit(table, size, additional) {
  const base = table[Math.min(8, size) - 1];
  if (!Number.isSafeInteger(base) || (size > 8 && !Number.isSafeInteger(additional))) return null;
  return base + Math.max(0, size - 8) * (additional ?? 0);
}

function compare({ amount, sources, version, annualIncome }) {
  return amount === null ? null : {
    monthlyLimit: amount,
    // AGI is not countable SNAP income. Compare test figures, not eligibility.
    comparison: annualIncome <= amount * 12 ? 'at_or_below' : 'above',
    sources,
    version,
  };
}

// Adapts the jawn_iee cross-enrollment authority/calculator boundary. Use the
// receiving agency's exact dated tables, not donor defaults or rounded FPL
// percentages. Do not manufacture thresholds or legal outcomes for other programs.
export function createVitaScreeningPolicy({ readFederal, readJurisdiction }) {
  return (referral, asOf) => {
    const { householdSize: size, annualIncome, children, hasElderlyMember, adults } = referral;
    const date = asOf.toISOString().slice(0, 10);
    const federal = readFederal(referral.jurisdictionCode, date);
    const federalTable = federal?.grossMonthlyIncomeLimit;
    const local = readJurisdiction?.(date);
    const federalReference = federalTable ? compare({
      amount: monthlyLimit(Array.from({ length: 8 }, (_, i) => federalTable.bySize[i + 1]), size,
        federalTable.eachAdditionalMember), sources: federal.sources, version: federal.id, annualIncome,
    }) : null;
    const jurisdictionReference = local ? compare({
      amount: monthlyLimit(local.grossMonthlyBySize, size, local.eachAdditionalMember),
      sources: local.sources, version: local.id, annualIncome,
    }) : null;
    const opportunities = [{
      program: 'SNAP',
      availability: jurisdictionReference ? 'comparison_available' : 'unknown',
      federalReference,
      jurisdictionReference,
      ...(!jurisdictionReference && { unavailableReason: 'No applicable dated jurisdiction table for this comparison.' }),
    }];
    const unknown = (program) => ({
      program, availability: 'unknown',
      unavailableReason: 'This referral does not provide a verified comparison for this program.',
    });
    opportunities.push(unknown('Medicaid'));
    if (children > 0) opportunities.push(unknown('CHIP'));
    opportunities.push(unknown('LIHEAP'));
    if (hasElderlyMember || adults?.some(({ age }) => age >= 65)) opportunities.push(unknown('SSI'));
    return { jurisdictionCode: referral.jurisdictionCode, policyDate: date, opportunities };
  };
}
