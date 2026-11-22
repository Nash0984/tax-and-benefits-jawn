import { checkArchivedSolverOutputs, readArchivedSolverEvidence } from './archivedSolverReplay.js';

const ARCHIVED_COMPILER = 'portfolio-smtlib-v1';

export async function checkArchivedPortfolioResult({ c, solver, replaySolverVersion, evidence, ruleCount }) {
  const archive = readArchivedSolverEvidence(evidence, replaySolverVersion);
  if (!archive) return { status: 'invalid_archive' };
  const { recorded, provenance } = archive;
  if (provenance.compilerVersion !== ARCHIVED_COMPILER) return { ...provenance, status: 'constraints_format_unavailable' };

  if (!Number.isInteger(ruleCount) || ruleCount < 1 || ruleCount > 30) {
    return { ...provenance, status: 'invalid_archive' };
  }
  const outputs = ['outcome_code', ...Array.from({ length: ruleCount }, (_, index) => `portfolio_check_${index}`)];
  if (!recorded.model || Object.keys(recorded.model).length !== outputs.length
    || !outputs.every((name) => Object.hasOwn(recorded.model, name) && [0, 1].includes(recorded.model[name]))) {
    return { ...provenance, status: 'invalid_archive' };
  }

  return checkArchivedSolverOutputs({ c, solver, recorded, provenance, outputs });
}
