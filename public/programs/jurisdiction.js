// Discovery filtering only. Never selects an agency, changes permissions, or evaluates eligibility.
export function matchesProgramJurisdiction(program, selected) {
  if (!selected) return true;
  if (program.jurisdiction === selected) return true;
  const code = selected.toUpperCase();
  if (['US', 'FEDERAL'].includes(String(program.jurisdictionCode ?? '').toUpperCase())
    || program.level === 'federal') return true;
  if (String(program.jurisdictionCode ?? program.stateCode ?? '').toUpperCase() === code) return true;
  // These are the existing directory's explicit source labels, not inferred policy coverage.
  // Unresolved referral records remain available in the unfiltered directory, not asserted local.
  return code === 'PA' && /^(Federal program, Pennsylvania administered|Pennsylvania program|Philadelphia City|Philadelphia water-program|Philadelphia-area community partner)/.test(program.jurisdiction ?? '');
}

export function matchesSourceJurisdiction(workflow, selected) {
  if (!selected) return true;
  const code = String(workflow.jurisdictionCode ?? '').toUpperCase();
  return code === selected.toUpperCase() || code === 'US' || code === 'FEDERAL';
}
