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
  const codes = [program.jurisdictionCode, program.stateCode]
    .filter((value) => typeof value === 'string' && value.trim())
    .map((value) => value.trim().toUpperCase());
  return codes.includes(code);
}

export function matchesSourceJurisdiction(workflow, selected) {
  if (!selected) return true;
  const code = String(workflow.jurisdictionCode ?? '').toUpperCase();
  return code === selected.toUpperCase() || code === 'US' || code === 'FEDERAL';
}
