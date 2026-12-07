---
name: Z3 runtime initialization
description: A version-specific Z3 JavaScript initialization constraint relevant to formal proof execution.
---

Z3 JavaScript 5.4.1 context options trigger a context-pointer initialization error, including when enabling proofs. Set proof production on the isolated module before constructing a context without options.

**Why:** Actual execution failed before solving when context options were supplied; module-level proof configuration produced a valid unsatisfiability proof. This is a binding initialization issue, not a policy or mathematical failure.

**How to apply:** Preserve worker/module isolation for configuration, exercise real proof generation in regression tests, and reassess the workaround when updating Z3. Do not silently substitute JavaScript results when the formal solver fails.

A task workspace can have an empty solver package directory even when the rest of the Node dependencies load. The worker reports that as `solver_unavailable`, not as a policy or proof failure. Check whether the locked Z3 package imports and initializes before changing the evaluator or interpreting failed replay tests.

If the workspace's Node 24 runner fails before a proof is generated, compare
with unchanged source and the CI runtime before editing solver code.

**Why:** The default test subprocess mode failed on both unchanged and edited
source in this workspace, even though the same proofs ran in the main process.

**How to apply:** Prefer the Node 22 runtime used by this repository's CI for
release checks. On Node 24, `--test-isolation=none` is useful to diagnose the
workspace discrepancy; it is not a replacement for a normal CI run.

For a solver-upgrade regression, capture a real completed synthetic run with the older solver binding in an isolated scratch copy, then freeze its evidence and audit chain. Do not simulate an upgrade by editing a version string or regenerate the archive when a check fails.

**Why:** A changed label can exercise version reporting but cannot reveal changes in how different Z3 builds serialize or parse constraints. A scratch copy can use an older published binding without changing the application lockfile or installed runtime.

Z3's JavaScript string accessor can return escaped Unicode notation rather than
the original text, including changing literal backslash sequences. Solver
integer display notation is also not a reliable integer parser.

**Why:** Actual solver output changed a literal backslash sequence and a
non-BMP character when read through the string accessor.

**How to apply:** Use numeric value accessors for integers and character-code
evaluation for exact text. Include literal backslashes, quotes, non-BMP text
and negative numbers when checking a binding upgrade.
