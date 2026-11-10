---
name: SQLite read-only WAL inspection
description: A Node SQLite behavior that affects staging and inspecting recovery copies.
---

Opening a WAL-mode SQLite database with Node's `DatabaseSync` in read-only mode may create `-wal` and `-shm` sidecar files alongside the database.

**Why:** Recovery packages should contain only the database and its uploaded files; validation can otherwise create unexpected files and fail exact package checks.

**How to apply:** When checking an isolated SQLite copy, close the connection and remove any sidecars it created before validating the package directory. Do not apply this cleanup to a live database.
