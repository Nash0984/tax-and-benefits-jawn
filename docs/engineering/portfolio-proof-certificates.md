# Independently checking new portfolio proofs

`agency-benefits-and-tax-platform-jawn` evaluated the **Cooperating Proof Calculus (CPC)** for fresh portfolio
results. [cvc5 1.4.2 produces CPC](https://cvc5.github.io/docs/cvc5-1.4.2/proofs/output_cpc.html).
[Ethos 0.2.5](https://github.com/cvc5/ethos/blob/ethos-0.2.5/user_manual.md)
checks the individual proof steps using the release's
[CPC signature](https://github.com/cvc5/cvc5/tree/cvc5-1.4.2/proofs/eo/cpc).
Checking does not run Z3, cvc5, the portfolio compiler, or the application.
Ethos is a separate executable; the trusted inputs include its binary, the
upstream CPC signature, and the evaluator's exact constraint system.

## What the certificate establishes

The target consists of the saved `portfolio-smtlib-v1` assertions exactly as
emitted by Z3, plus a challenge: at least one recorded check or the overall
outcome differs. The verifier builds that challenge from every output in
order, using the rule count from the same retained release. It does not take
the challenge from the certificate or the saved native uniqueness assertion.
Ethos must confirm that every global assumption comes from this target and that
the last step derives `false` with no open assumptions. An `incomplete` verdict,
including a proof that relies on a `trust` step, is not a successful check.

The detached JSON file has three fields:

| Field | Meaning |
| --- | --- |
| `format` | `portfolio-cvc5-cpc-v1` |
| `targetSha256` | SHA-256 of the UTF-8 target, including the saved constraint bytes and reconstructed challenge |
| `proof` | CPC commands. The checker supplies the trusted signature and the reference system; the transported proof cannot supply its own. |

The digest distinguishes exact targets, even when the outputs are identical.
It is not a signature or evidence of case provenance. Obtain the evidence and
rule count from an independently trusted record; when using retained case
evidence, first authenticate it against the applicable agency audit record.
For a one-check package, cvc5 removes the compiler's redundant single-operand
`and` in the overall outcome assertion when reading it, but Ethos does not.
The offline wrapper removes only that compiler-generated wrapper before sending
the same reference to both tools. A conjunction of one condition is precisely
that condition. The hash still covers the original target bytes; no stored
assertion or rule expression is rewritten.

A certificate shows that a *different* output cannot satisfy those constraints.
It does not independently show that the base constraints are satisfiable, that
inputs are true, or that the rules capture the law. The portfolio worker's
separate `sat` check remains unchanged.

The experiment checked a synthetic threshold and residency result, plus a
result using string equality and integer division. It rejected a changed
inference, an unchecked trust step, a proof not ending in a refutation, and a
proof for a different income input that produced the same outputs. The
wrong-target proof was also rejected after replacing its digest with the other
target's digest. These examples establish feasibility, not full coverage of
the portfolio expression language or a requirement to use CPC during case work.

## Reproduce offline

1. Obtain [cvc5 1.4.2](https://github.com/cvc5/cvc5/releases/tag/cvc5-1.4.2),
   [Ethos 0.2.5](https://github.com/cvc5/ethos/releases/tag/ethos-0.2.5),
   and the cvc5 source at tag `cvc5-1.4.2`. Verify downloaded binaries against
   their published release digests. Keep the signature directory intact:
   `proofs/eo/cpc/Cpc.eo` loads adjacent upstream rule files.
2. Run the real-tool regression, substituting paths to those three local files:

   ```sh
   node scripts/portfolio/check-portfolio-certificates.js /path/to/cvc5 /path/to/ethos /path/to/cvc5-source/proofs/eo/cpc/Cpc.eo
   ```

   The regression runs the existing Z3 worker on synthetic inputs and then
   runs both upstream tools. Missing tools fail this command; the ordinary
   `npm test` suite does not install or require them.
3. To produce and verify a detached certificate from an authorized local
   evidence file, substitute the path to the saved evaluation's `result` object
   (with `compilerVersion` and `solver` at the top level) and the retained
   count of encoded checks, shown as `2` in this example:

   ```sh
   node scripts/portfolio/portfolio-certificate.js produce evidence.json 2 new-certificate.json /path/to/cvc5
   node scripts/portfolio/portfolio-certificate.js check evidence.json 2 new-certificate.json /path/to/ethos /path/to/cvc5-source/proofs/eo/cpc/Cpc.eo
   ```

   `produce` refuses to overwrite an existing file. Only `check` can report
   `certificate_verified`; it exits nonzero on a missing tool, unsupported
   format, different target, or invalid or incomplete proof. Ethos receives
   the proof through standard input: in 0.2.5, a positional proof file clears
   the reference state set by `--reference`. The real-tool regression guards
   against that error. See upstream [main.cpp](https://github.com/cvc5/ethos/blob/ethos-0.2.5/src/main.cpp)
   and [state.cpp](https://github.com/cvc5/ethos/blob/ethos-0.2.5/src/state.cpp).

Run only in an authorized local environment. The target and proof can contain
case facts; do not upload them or commit them. The command does not write to
the application or any case store. Existing native Z3 proofs remain intact,
and archive replay continues to report `proof_format_unavailable` for those
proofs. A separately produced certificate never retroactively verifies a native
proof, changes an archived result, or records a decision.

## Fictional example for civic-tech review

The [reviewer guide](../../public/rule-evidence-guide.html) explains the
differences between rule results, saved proof, replay, independent checking,
and agency action. The demo reveals recorded verdicts, not live verification.
Its [downloadable record](../../public/rule-evidence-demo.json) contains only
generated fictional inputs and detached proof examples. It omits original
native Z3 proof text, which is not needed for the separate checker.

To run the trials again with local tools, follow the release instructions
above and run:

```sh
node scripts/portfolio/record-civic-proof-demo.js /path/to/cvc5 /path/to/ethos /path/to/cvc5-source/proofs/eo/cpc/Cpc.eo /tmp/fictional-rule-check.json
```

The command writes a new file only after a real checker accepts the original
and rejects the changed inference, different target, and different target
with the certificate relabeled. To verify the downloaded original instead of
generating a new one, extract `.evidence` and `.certificate` into separate
JSON files and use the `check` command above with the bundle's `ruleCount`.
