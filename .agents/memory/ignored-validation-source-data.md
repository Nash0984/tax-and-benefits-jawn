---
name: Ignored validation source data
description: How to diagnose task validation failures caused by required ignored data files.
---

A clean task-validation environment may omit source files excluded by broad ignore rules, even when the current workspace has them. If a suite fails during module loading with a missing source-data file, verify whether the feature tests pass when the exact approved source is present. Restore only from the authoritative source and verify the hash expected by the code; do not fabricate, silently regenerate, or add the data to version control without confirming its intended distribution.

**Why:** A completion check failed before feature tests could load because its clean validation copy did not include an ignored source fixture; the normal workspace suite passed when that exact source was restored.

**How to apply:** Before interpreting broad test failures, check required ignored data in the environment running validation and report the setup limitation if it is unavailable.
