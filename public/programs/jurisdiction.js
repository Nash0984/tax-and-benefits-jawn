// Discovery filtering only. Never selects an agency, changes permissions, or evaluates eligibility.
const RESIDENT_HANDOFF_STATUSES = new Set([
  'synthetic-review',
  'official-handoff',
  'cycle-information',
  'partner-handoff',
]);

export function getResidentNextStep(program) {
  if (!program || !program.id || !RESIDENT_HANDOFF_STATUSES.has(program.workflowStatus)) return null;
  const jurisdiction = typeof program.jurisdiction === 'string' ? program.jurisdiction.trim() : '';
  const authority = typeof program.authority === 'string' ? program.authority.trim() : '';
  const label = typeof program.actionLabel === 'string' ? program.actionLabel.trim() : '';
  const url = typeof program.actionUrl === 'string' ? program.actionUrl.trim() : '';
  if (!jurisdiction || !authority || !label || !url) return null;
  return {
    programId: program.id,
    programName: program.name,
    jurisdiction,
    authority,
    label,
    url,
  };
}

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
