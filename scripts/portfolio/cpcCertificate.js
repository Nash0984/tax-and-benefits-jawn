import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { smtCommands } from './smtCommands.js';

const FORMAT = 'portfolio-cvc5-cpc-v1';
const MAX_BYTES = 1024 * 1024;
const bounded = (value) => typeof value === 'string' && value.trim() !== ''
  && Buffer.byteLength(value) <= MAX_BYTES;

// The trusted target comes from the evaluation record and retained rule count,
// never from the certificate or from the stored (native) uniqueness assertion.
export function portfolioCertificateProblem(evidence, ruleCount) {
  const result = evidence?.solver;
  if (evidence?.compilerVersion !== 'portfolio-smtlib-v1' || result?.status !== 'sat'
    || result.uniqueness !== 'unsat' || !bounded(result.smtlib)
    || !Number.isInteger(ruleCount) || ruleCount < 1 || ruleCount > 30) {
    throw new Error('Expected completed portfolio-smtlib-v1 evidence and its retained rule count.');
  }
  const outputs = ['outcome_code', ...Array.from({ length: ruleCount }, (_, i) => `portfolio_check_${i}`)];
  const model = result.model;
  if (!model || Object.keys(model).length !== outputs.length
    || !outputs.every((name) => Object.hasOwn(model, name) && [0, 1].includes(model[name]))) {
    throw new Error('Expected a binary result for every portfolio output.');
  }
  if (!smtCommands(result.smtlib).every(({ name }) => ['assert', 'declare-fun'].includes(name))) {
    throw new Error('The stored constraint system is outside the offline certificate profile.');
  }
  const alternative = `(or ${outputs.map((name) => `(distinct ${name} ${model[name]})`).join(' ')})`;
  return `(set-logic ALL)\n${result.smtlib}\n(assert ${alternative})\n(check-sat)\n`;
}

const targetHash = (problem) => createHash('sha256').update(problem, 'utf8').digest('hex');

function proofCommands(proof) {
  // Proof-local names cannot replace a reference symbol. No caller-supplied
  // rule declarations, includes, references, options or output commands.
  const allowed = /^\((?:define\s+@t\d+\s+\(\s*\)\s+|(?:assume|assume-push|step|step-pop)\s+@p\d+\s+)/;
  if (!bounded(proof) || !smtCommands(proof).every(({ text }) => allowed.test(text))) {
    throw new Error('Unexpected command in the CPC certificate.');
  }
}

function runTool(bin, args, cwd, input = '') {
  const result = spawnSync(isAbsolute(bin) || !/[\\/]/.test(bin) ? bin : resolve(bin), args, {
    cwd, input, encoding: 'utf8', env: { PATH: process.env.PATH, LC_ALL: 'C' },
    timeout: 15000, killSignal: 'SIGKILL', maxBuffer: MAX_BYTES,
  });
  if (result.error) throw new Error(`Certificate tool could not run (${result.error.code ?? 'tool_error'}).`);
  return result;
}

function checkerProblem(problem, ruleCount) {
  if (ruleCount !== 1) return problem;
  // The v1 worker emits a unary `and` in the one-check outcome assertion.
  // cvc5 drops this wrapper at parse time; Ethos retains it in references.
  // Normalize only this compiler-owned assertion, not the policy expressions.
  const unaryOutcome = /^\(assert\s+\(=\s+outcome_code\s+\(ite\s+\(and\s+\(=\s+portfolio_check_0\s+1\)\)\s+0\s+1\)\)\)$/;
  const command = smtCommands(problem).find(({ text }) => unaryOutcome.test(text));
  if (!command) return problem;
  return problem.slice(0, command.start) + '(assert (= outcome_code (ite (= portfolio_check_0 1) 0 1)))'
    + problem.slice(command.start + command.text.length);
}

function withProblem(problem, ruleCount, action) {
  const dir = mkdtempSync(join(tmpdir(), 'portfolio-cpc-'));
  try {
    writeFileSync(join(dir, 'target.smt2'), checkerProblem(problem, ruleCount), { mode: 0o600 });
    return action(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function producePortfolioCertificate(evidence, ruleCount, cvc5) {
  const problem = portfolioCertificateProblem(evidence, ruleCount);
  return withProblem(problem, ruleCount, (dir) => {
    // In the evaluated cvc5 release, safe mode defaults to CPC with DSL
    // rewrites. It excludes expert-only proof rules.
    const result = runTool(cvc5, ['--safe-mode=safe', '--dump-proofs', 'target.smt2'], dir);
    const body = unsatProofBody(result.stdout);
    if (result.status !== 0 || result.stderr.trim() || !body) {
      throw new Error('cvc5 did not produce a CPC refutation for this target.');
    }
    // Ethos declares the reference symbols itself. Do not let the transported
    // proof introduce its own declarations for those symbols.
    const proof = smtCommands(body).filter(({ name }) => name !== 'declare-const').map(({ text }) => text).join('\n') + '\n';
    proofCommands(proof);
    return { format: FORMAT, targetSha256: targetHash(problem), proof };
  });
}

export function checkPortfolioCertificate(evidence, ruleCount, certificate, { ethos, signature }) {
  const problem = portfolioCertificateProblem(evidence, ruleCount);
  if (certificate?.format !== FORMAT || certificate.targetSha256 !== targetHash(problem)) {
    throw new Error('Certificate format or exact constraint target does not match.');
  }
  proofCommands(certificate.proof);
  return withProblem(problem, ruleCount, (dir) => {
    // Ethos 0.2.5 resets reference checking when it opens a positional
    // proof file after --reference. Its stdin parser preserves that state.
    const result = runTool(ethos, [`--include=${resolve(signature)}`, '--reference=target.smt2',
      '--require-proof-of-false'], dir, certificate.proof);
    if (result.status !== 0 || result.stderr.trim() || result.stdout.trim() !== 'correct') {
      throw new Error('Ethos did not accept a complete refutation for this target.');
    }
    return { status: 'certificate_verified', targetSha256: certificate.targetSha256 };
  });
}

// Parse "unsat (<proof>)" without a backtracking regular expression.
export function unsatProofBody(stdout) {
  const text = String(stdout).trimEnd();
  if (!text.startsWith('unsat')) return undefined;
  const rest = text.slice('unsat'.length).trimStart();
  if (!rest.startsWith('(') || !rest.endsWith(')')) return undefined;
  return rest.slice(1, -1).trim();
}
