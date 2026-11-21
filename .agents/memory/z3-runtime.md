---
name: Z3 runtime initialization
description: A version-specific Z3 JavaScript initialization constraint relevant to formal proof execution.
---

Z3 JavaScript 5.4.1 context options trigger a context-pointer initialization error, including when enabling proofs. Set proof production on the isolated module before constructing a context without options.

**Why:** Actual execution failed before solving when context options were supplied; module-level proof configuration produced a valid unsatisfiability proof. This is a binding initialization issue, not a policy or mathematical failure.

**How to apply:** Preserve worker/module isolation for configuration, exercise real proof generation in regression tests, and reassess the workaround when updating Z3. Do not silently substitute JavaScript results when the formal solver fails.

A task workspace can have an empty solver package directory even when the rest of the Node dependencies load. The worker reports that as `solver_unavailable`, not as a policy or proof failure. Check whether the locked Z3 package imports and initializes before changing the evaluator or interpreting failed replay tests.
