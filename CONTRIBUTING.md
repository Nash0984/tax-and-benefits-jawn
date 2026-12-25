# Contributing and agent handoff

## Start here

This is a single-package Node.js ESM application, organized by domain, not a
monorepo. Use Node's version requirement in `package.json`, `npm ci`, and the
locked dependency versions. See `config/repository.json` for the machine-readable
layout and entry points. No repository reorganization is needed to start work.

See [tracked inputs and workspace-only material](docs/testing/repository-inputs.md)
before promoting an ignored file; global ignore rules can hide useful test code.

Read `AGENTS.md`, then follow the knowledge map for the area being changed.
Historical reports and sibling-project inventories are evidence leads, not live
implementation status. Do not assume that one inventory exhausts the platform.

## Check the current state

Every tracked file must have a purpose, maintenance responsibility and explicit
validation/formatting standard. Run `npm run standards:check`; use
`npm run --silent standards:inventory` for the complete machine-readable inventory.
See [file standards](docs/engineering/file-standards.md) for scope and limitations.
Stage intended new files before checking so Git includes them in the inventory.

```sh
npm run repo:status
npm run --silent repo:status -- --json
npm run repo:check
git fsck --full
```

The JSON status is versioned (`schemaVersion: 1`) and generated on demand, not
saved as a stale status file. It includes the commit, branch, tracked upstream
counts, changed paths, pending operations, tracked-but-ignored paths, whitespace
checks and missing layout paths. It never reads environment variables or emits
remote URLs. Exit codes are 0 for success, 1 for hygiene failures with `--check`,
and 2 for invalid arguments or inspection failure. Upstream counts use the local
tracking reference: **clean does not mean pushed or synchronized**. Detached HEAD
or no upstream is reported explicitly, not silently treated as synchronized.

Fetch an approved remote when current remote state matters; inspect divergence
before pushing. Never force-push, reset branches, prune unreachable history or
delete another contributor's work to achieve a clean status. Do not push merely
to hide an ahead count. Dangling objects reported by `git fsck` alone are not
corruption; preserve recoverable history.

## Keep changes reviewable

* Keep behavior within focused domain modules, with thin entry points. No new
  mixed-responsibility “God files.” Reuse the existing professionalization
  inventory; its line counts are historical, not automatic refactoring limits.
* Refactor incrementally with characterization tests. Preserve rules, provenance,
  role workflows, tenant and program isolation, audit trails and public contracts.
  Do not move large directories merely to make the tree look conventional.
* Follow local formatting; `.editorconfig` supplies defaults for new files.
  Do not mass-reformat unrelated files.
* Run focused tests for a small change; run `npm test` and `npm run build` for
  broad application changes. `npm test` includes the isolated browser workflows
  when Chromium is available; `npm run test:browser` requires Chromium and runs
  those workflows directly. Hygiene checks do not replace those tests.
* GitHub Actions (`.github/workflows/standards.yml`) runs by itself on every pull
  request and every push to main (owner direction, 2026-12-25). It is the only CI
  service for this repository. It checks file standards, dependency vulnerabilities,
  reviewed reference dates and the build, and runs every test in two parallel jobs,
  `Standards and browser tests` and `Tests`. A failed or skipped test turns it red.
  Merge only when both jobs are green. Before a release, start it by hand from the
  Actions tab with the last reviewed release as `prior_release`.
* `npm run test:coverage` runs the suite with Node's built-in coverage and writes
  the ignored `lcov.info`. No CI job measures or uploads coverage.
* Before a commit, inspect `git diff --check`, the staged diff and new paths for
  secrets or real personal data. Stage only the intended changes. Use a concise,
  imperative commit subject describing the outcome; never commit runtime data,
  credentials, dependencies, generated bundles or screenshots.
* Keep generated output in ignored `generated-artifacts/`. Preserve uploaded
  source evidence and user files; do not delete them as cleanup.

## Handoff without duplicating state

Record current work and acceptance criteria in the project task system. Report
the exact commands run and their results; distinguish verified results from
unverified integrations and remaining work. Do not invent task or release status
in a committed snapshot. Put durable non-obvious decisions and their reasons in
focused memory topics, with a short index link, not a growing implementation log.

Human entry points use Markdown; layout and live Git state use JSON. Keep them
linked rather than maintaining competing “master” status documents.

References: [Git porcelain status](https://git-scm.com/docs/git-status),
[EditorConfig](https://editorconfig.org/),
[Google small changes](https://google.github.io/eng-practices/review/developer/small-cls.html),
and [behavior-preserving refactoring](https://refactoring.com/).
