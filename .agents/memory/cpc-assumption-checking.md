---
name: CPC assumption checking
description: Why a successful Ethos verdict can fail to bind a CPC proof to its source assertions.
---

Keep the problem-specific assumptions active when checking a CPC refutation. In Ethos 0.2.5, loading a positional proof after a command-line reference clears reference checking, but feeding the proof on standard input preserves it.

**Why:** A valid proof passed against a changed source assertion despite a command-line reference and a required final refutation. An envelope digest would catch an accidental substitution but would not catch someone rehashing the wrong target.

**How to apply:** On a checker upgrade, test the same proof against its own target and against a target whose assumptions it cannot satisfy, including a case where the envelope has the replacement target's proper digest. Do not treat an exit code, an incomplete proof, or a digest match alone as independent verification.

The two readers can disagree syntactically without disagreeing about the math: cvc5 collapses the single-operand conjunction in a one-check portfolio outcome at parse time; Ethos retains it when reading the reference. Keep any interoperability normalization narrowly tied to the compiler-owned wrapper, and bind the digest to the original evidence before normalization.
