const MAX_EVIDENCE_BYTES = 1024 * 1024;

const boundedText = (value) => typeof value === 'string' && value.trim() !== ''
  && Buffer.byteLength(value) <= MAX_EVIDENCE_BYTES;

export function readArchivedSolverEvidence(evidence, replaySolverVersion) {
  const compilerVersion = evidence?.compilerVersion;
  const recorded = evidence?.solver;
  if (typeof compilerVersion !== 'string' || !compilerVersion || typeof recorded?.solver !== 'string' || !recorded.solver
    || recorded.status !== 'sat' || recorded.uniqueness !== 'unsat'
    || !boundedText(recorded.smtlib) || !boundedText(recorded.proof)) return null;
  // Re-solving the constraints does not check the original serialized Z3 certificate.
  return { recorded, provenance: { compilerVersion, recordedSolverVersion: recorded.solver,
    replaySolverVersion, proofStatus: 'proof_format_unavailable' } };
}

export async function checkArchivedSolverOutputs({ c, solver, recorded, provenance, outputs }) {
  try {
    solver.fromString(recorded.smtlib);
  } catch {
    return { ...provenance, status: 'constraints_format_unavailable' };
  }
  const satisfiability = await solver.check();
  if (satisfiability !== 'sat') {
    return { ...provenance, satisfiability, status: satisfiability === 'unsat' ? 'result_mismatch' : 'inconclusive' };
  }
  // Check every versioned output instead of trusting the saved uniqueness assertion.
  solver.add(c.Or(...outputs.map((name) => c.Int.const(name).neq(recorded.model[name]))));
  const uniqueness = await solver.check();
  const status = uniqueness === 'unsat' ? 'verified' : uniqueness === 'sat' ? 'result_mismatch' : 'inconclusive';
  return { ...provenance, satisfiability, uniqueness, status };
}
