const MAX_EVIDENCE_BYTES = 1024 * 1024;
const ARCHIVED_COMPILER = 'portfolio-smtlib-v1';

const boundedText = (value) => typeof value === 'string' && value.trim() !== ''
  && Buffer.byteLength(value) <= MAX_EVIDENCE_BYTES;

export async function checkArchivedPortfolioResult({ c, solver, replaySolverVersion, evidence, ruleCount }) {
  const compilerVersion = evidence?.compilerVersion;
  const recorded = evidence?.solver;
  if (typeof compilerVersion !== 'string' || !compilerVersion || typeof recorded?.solver !== 'string' || !recorded.solver
    || recorded.status !== 'sat' || recorded.uniqueness !== 'unsat'
    || !boundedText(recorded.smtlib) || !boundedText(recorded.proof)) {
    return { status: 'invalid_archive' };
  }

  const provenance = { compilerVersion, recordedSolverVersion: recorded.solver, replaySolverVersion,
    proofStatus: 'proof_format_unavailable' };
  // The native Z3 proof is retained but the binding does not check that serialized certificate,
  // even when its recorded solver version matches. Re-solving the constraints is a separate check.
  if (compilerVersion !== ARCHIVED_COMPILER) return { ...provenance, status: 'constraints_format_unavailable' };

  if (!Number.isInteger(ruleCount) || ruleCount < 1 || ruleCount > 30) {
    return { ...provenance, status: 'invalid_archive' };
  }
  const outputs = ['outcome_code', ...Array.from({ length: ruleCount }, (_, index) => `portfolio_check_${index}`)];
  if (!recorded.model || Object.keys(recorded.model).length !== outputs.length
    || !outputs.every((name) => Object.hasOwn(recorded.model, name) && [0, 1].includes(recorded.model[name]))) {
    return { ...provenance, status: 'invalid_archive' };
  }

  try {
    solver.fromString(recorded.smtlib);
  } catch {
    return { ...provenance, status: 'constraints_format_unavailable' };
  }
  const satisfiability = await solver.check();
  if (satisfiability !== 'sat') {
    return { ...provenance, satisfiability, status: satisfiability === 'unsat' ? 'result_mismatch' : 'inconclusive' };
  }

  // Build the alternative from every recorded output, not from a potentially
  // incomplete or version-specific textual uniqueness assertion.
  solver.add(c.Or(...outputs.map((name) => c.Int.const(name).neq(recorded.model[name]))));
  const uniqueness = await solver.check();
  const status = uniqueness === 'unsat' ? 'verified' : uniqueness === 'sat' ? 'result_mismatch' : 'inconclusive';
  return { ...provenance, satisfiability, uniqueness, status };
}
