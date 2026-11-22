import { checkArchivedSolverOutputs, readArchivedSolverEvidence } from './archivedSolverReplay.js';

// The archived vocabulary is independent of the compiler's current outputs.
const ARCHIVED_COMPILER = 'snap-partner-month-z3-v1';
const OUTPUTS = ['outcome_code', 'approved_hours', 'approved_exemptions', 'hours_deficit'];

export async function checkArchivedPartnerMonthResult({ c, solver, replaySolverVersion, evidence }) {
  const archive = readArchivedSolverEvidence(evidence, replaySolverVersion);
  if (!archive) return { status: 'invalid_archive' };
  const { recorded, provenance } = archive;
  if (provenance.compilerVersion !== ARCHIVED_COMPILER) return { ...provenance, status: 'constraints_format_unavailable' };

  // Archived models also contain intermediate facts; only the four outputs were proved unique.
  const { model } = recorded;
  if (!model || !OUTPUTS.every((name) => Object.hasOwn(model, name) && Number.isSafeInteger(model[name]) && model[name] >= 0)
    || ![0, 1, 2].includes(model.outcome_code)) return { ...provenance, status: 'invalid_archive' };

  return checkArchivedSolverOutputs({ c, solver, recorded, provenance, outputs: OUTPUTS });
}
