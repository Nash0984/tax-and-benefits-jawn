import { compileSharedRules } from './compiler.js';
import { installedSharedRules, SharedRuleError } from './release.js';
import { runZ3 } from '../z3Engine.js';
import { reviewMark, settingMark } from './currentness.js';
import { requiredFacts } from './requiredFacts.js';
import { inspectRuleSources } from './sourceEvidence.js';
import { legalStatusOn } from './legalStatus.js';

const marks = (evidence) => ({ ...reviewMark(evidence?.reviewMark), ...settingMark(evidence?.settingMark) });

/** Both package callers and the HTTP service use this same compiler and solver. */
export async function evaluateSharedRules(request, { release = installedSharedRules(), solver = runZ3 } = {}) {
  let compiled;
  try {
    compiled = compileSharedRules({ release, ...request });
    const result = await solver({ kind: 'shared_records', compiled: {
      smtlib: compiled.smtlib, outputs: compiled.outputs.map(({ id, term, sort }) => ({ id, term, sort })),
    } });
    if (result.status !== 'sat' || result.uniqueness !== 'unsat' || !result.proof) {
      return { status: 'needs_attention', code: 'solver_inconclusive', values: null,
        evidence: { ...compiled, solver: result }, humanDecision: null, ...marks(compiled) };
    }
    const notYetReviewed = compiled.rules.filter(({ record, versionIndex }) =>
      inspectRuleSources(record, record.versions[versionIndex]).missingReviewEvidence).map(({ record }) => record.id);
    const today = new Date().toISOString().slice(0, 10);
    const legalStatuses = compiled.rules.map(({ record, versionIndex }) =>
      ({ ruleId: record.id, jurisdiction: record.jurisdiction, ...legalStatusOn(record.versions[versionIndex], today) }));
    return { status: 'completed', values: result.values, notYetReviewed, legalStatuses,
      evidence: { ...compiled, solver: result }, humanDecision: null, ...marks(compiled) };
  } catch (error) {
    if (!(error instanceof SharedRuleError)) throw error;
    if (error.code === 'missing_fact') {
      // Name every fact still to be collected, not only the first one the compiler reached.
      const needed = request.targets.flatMap((id) => requiredFacts(release, id, request.scope));
      const missing = [...new Map(needed.map((item) => [item.fact, item])).values()]
        .filter(({ fact }) => (request.facts[fact]?.value ?? null) === null);
      error.details = { ...error.details, missing, staffReviewRequired: true };
    }
    return { status: 'needs_attention', code: error.code, message: error.message, details: error.details,
      values: null, release: release.identity, humanDecision: null,
      ...marks(compiled ?? error.evidence),
      ...(compiled || error.evidence ? { evidence: compiled ?? error.evidence } : {}) };
  }
}

export async function solveSharedRuleConstraints({ c, solver, compiled, solverVersion }) {
  solver.fromString(compiled.smtlib);
  const status = await solver.check();
  if (status !== 'sat') return { status, solver: solverVersion, smtlib: compiled.smtlib, values: null };
  const model = solver.model();
  const constants = compiled.outputs.map(({ term, sort }) => sort === 'Bool' ? c.Bool.const(term)
    : sort === 'String' ? c.String.const(term) : sort === 'Real' ? c.Real.const(term) : c.Int.const(term));
  const raw = constants.map((constant) => model.eval(constant));
  const textValue = (value) => {
    // Z3's asString returns escaped notation, not necessarily the original Unicode.
    const length = Number(model.eval(value.length()).value());
    if (!Number.isSafeInteger(length) || length < 0 || length > 4000) throw new Error('Invalid shared-rule text result length.');
    return Array.from({ length }, (_, index) =>
      String.fromCodePoint(Number(model.eval(value.at(index).toCode()).value()))).join('');
  };
  const values = Object.fromEntries(compiled.outputs.map(({ id, sort }, index) => {
    const value = raw[index];
    if (sort === 'Bool') return [id, value.toString() === 'true'];
    if (sort === 'String') return [id, textValue(value)];
    // Never round exact rational or large integer solver output through a JS float.
    if (sort === 'Real') return [id, { exact: value.asString() }];
    const integer = value.value();
    return [id, integer <= BigInt(Number.MAX_SAFE_INTEGER) && integer >= BigInt(Number.MIN_SAFE_INTEGER)
      ? Number(integer) : { exact: integer.toString() }];
  }));
  const alternate = c.Or(...constants.map((constant, index) => constant.neq(raw[index])));
  solver.add(alternate);
  const uniqueness = await solver.check();
  const proof = uniqueness === 'unsat' ? solver.proof().toString() : null;
  if (proof && Buffer.byteLength(proof) > 1024 * 1024) throw new Error('Shared-rule proof exceeds the evidence size limit.');
  return { status, uniqueness, solver: solverVersion, smtlib: compiled.smtlib,
    uniquenessAssertion: alternate.toString(), proof, values };
}
