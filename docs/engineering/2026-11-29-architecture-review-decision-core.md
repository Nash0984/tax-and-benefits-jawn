# Architecture review: decision core (draft)

Status: 2026-11-29. Read only code review of commit dd54861. Nothing was run beyond the existing CI suite. Test applied: the standard in `CLAUDE.md`, and the rules in `replit.md` that Z3 evaluation and authorized human decisions stay separate from model suggestions and that SNAP and Medicaid never share a decision adapter. This is layer L4 of the [layer map](2026-11-29-architecture-layer-map.md), plus the decision steps in L3.

## Read in this review

`src/rules/rulesEngine.js`, `src/ai/validateRulesAssistance.js`, `src/programs/programCaseService.js` (decide, submit), `src/programs/programCaseEvaluation.js`, `src/cases/caseService.js` (decide), and the lines in `src/rules/partnerEvaluationService.js` that choose which partner records count.

## Not read yet

Rule data files and their citations and verified flags, the supervisor decision function, `z3Worker.js` and `z3Engine.js` internals, renewals and notices, and the income extraction path.

## Findings

| Id | Finding | Evidence | Result |
| --- | --- | --- | --- |
| S1 | Two independent implementations must agree: a JavaScript reference calculation and a Z3 solver with a uniqueness check. A disagreement stops the evaluation with `rules_implementation_conflict`. | `src/rules/rulesEngine.js` (the agreement check in `evaluate`) | Strength. |
| S2 | Model assistance is off by default. For the SNAP program case workflow it is hard set to disabled. | `src/ai/providerSettings.js:116`, `src/programs/programCaseEvaluation.js` | Strength. |
| S3 | A model output is accepted only as a flag list. It must have exactly the keys `flags`, `schemaVersion` and `summary`. Flags may name only known rule ids and 3 reason codes. Output is capped at 64 KB. | `src/ai/validateRulesAssistance.js`, `src/rules/rulesEngine.js` | Strength. |
| S4 | The result returned is the reference calculation plus the assistance fields. The model output is stored with hashes and audited at start, completion and failure, and described as "recorded without changing authoritative rules". | `src/rules/rulesEngine.js` (the result object and audit calls near the end of `evaluate`) | Strength. |
| S5 | No model call can run on real data. It needs a synthetic environment, a case marked synthetic, and current named provider consent. | `src/rules/rulesEngine.js` (the checks before the model call in `evaluate`) | Strength. |
| S6 | A final decision needs a staff actor, a current evaluation (input hash and provider revision), no open information request, reviewed pending evidence, acknowledgement of rules with no executable check, and an idempotency key (SNAP cases) or a case version check (program cases). An approval must equal the calculated benefit, and a denial is refused when the rules give a benefit. | `src/programs/programCaseService.js:40`, `src/cases/caseService.js:418` | Strength. |
| S7 | A submission needs an approved decision tied to the current run, and it is synthetic only. Unresolved facts stop evaluation with "No decision was made". | `src/programs/programCaseService.js`, `src/programs/programCaseEvaluation.js` | Strength. |
| S8 | Only partner records with review status approved count toward a month. | `src/rules/partnerEvaluationService.js:157` | Strength, matches `CLAUDE.md` default 7. |
| S9 | Tests cover the claim that enabled assistance is minimized, schema bounded, recorded and cannot issue a decision, and that the Z3 re-check fails closed on facts it does not model. | `tests/rulesEngine.test.js:229`, `tests/partnerEvaluations.test.js:105` | Strength. |
| G1 | At the commit read, a model provider failure or timeout failed the whole evaluation, so no decision could be made until an administrator repaired or turned off assistance. | `src/rules/rulesEngine.js` (the catch block and the final thrown error near the end of `evaluate`) | Resolved 2026-11-29 under the owner direction that a model outage never blocks a decision. PR #35 (`d4138f9`) covers the rules engine, and PR #36 (`4419480`) covers partner evaluations and program cases. A provider failure, timeout, invalid answer or unavailable adapter is recorded with a failure code (`src/ai/assistanceFailure.js`) and the unchanged result and the human decision go ahead. Withdrawn or missing consent, real data and a changed provider policy still block. CI passed on the merge commits of #34, #35 and #36. |
| G2 | The model call sits inside the `evaluate` function in the rules engine file, next to the authoritative result, and the `rules` module imports `ai`. The safeguard that a model cannot change a result rests on discipline within one function. | `src/rules/rulesEngine.js`, layer map finding 5 | Gap. Move the assistance step behind an interface after the result is sealed, and add a test that results are identical with assistance on, off and failed. |
| G3 | The model's `summary` is free text up to 5000 characters that staff see. The schema bounds the shape, not the content. Pages render text without HTML, so the risk is low. | `src/ai/validateRulesAssistance.js` | Low. Add a rendering test. |
| G4 | A supervisor path exists for awards that differ from the calculation. Whether a supervisor override is bounded and audited was not read. | `src/cases/caseService.js` (around lines 477 and 529 to 551) | Open. |
| G5 | SNAP uses its own benefit evaluation. Other programs, including Medicaid packages, go through one generic portfolio path that returns `completeEligibilityDetermination: false`. The Medicaid agency configuration is disabled by default, and the community engagement checker is a separate calculation file. Whether any state is shared between the paths was not checked. | `src/programs/programCaseEvaluation.js`, `src/eligibility/agencyRuntime.js:125`, `src/calculation/checkMedicaidCommunityEngagement.js` | Open. |

## What this means

The decision core is stronger than the layer map alone suggested. A model cannot change a number or issue a decision in the code read, and the human decision step is bound to a hashed, current evaluation. G1 is resolved. The remaining issue is structural (G2), plus two things not yet read (G4, G5).

## Recommended order

1. G2: the test of identical results with assistance on, off and failed exists since PR #35 (`tests/rulesEngine.test.js`). Move the assistance step out of `evaluate` behind an interface. Medium.
2. G1: done, see the table.
3. G5: check for shared state between the SNAP and Medicaid paths and between agencies in the solver worker. Read only.
4. G4: read the supervisor decision function.
5. Read the rule data files for citations, dates and verified flags against "cite or refuse".

## Not established by this page

The review shows what the code does on the paths read. It does not show that every rule is correct, that the rule data is cited and current, or that the system meets OMB M-25-21 or any state requirement.
