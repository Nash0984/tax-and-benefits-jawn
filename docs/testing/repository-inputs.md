# Tracked inputs and workspace-only material

Use `git ls-files` and `npm run repo:status` for current state. This page explains
distribution choices, not a fixed count of files or a second task queue.

## Keep in Git

Application and frontend source, policy packages and provenance manifests, source
datasets required by the application, synthetic fixtures, tests and browser
checks, non-secret configuration, API specifications, dependency manifests and
lockfile, build/import scripts, licenses, contributor guidance and durable
project-memory topics belong in Git. Imported rule data must retain its source
revision and hashes; sibling source remains in its own authorized repository.

The maintained partner-evaluation browser check is
`node scripts/check-partner-evaluations-browser.js`. It uses temporary synthetic
stores, the test authentication boundary and installed Chromium, not live Clerk
or real household data. It checks real Z3 proof display, exclusion of pending
evidence, human approval, stale-result handling and responsive layouts.

## Keep out of Git

* `node_modules/` is restored from the lockfile; `public/auth-build/` is rebuilt
  from tracked frontend source.
* `data/` holds mutable databases, uploads, account state and audit logs. Git is
  not a database backup mechanism. Preserve these files separately; never add
  them simply to make a clone look like a running workspace.
* `.env` files and credentials must stay out of Git.
* `generated-artifacts/` holds reproducible captures and reports; retain their
  source and generator instead.
* `.local/`, caches and platform configuration hold local agent/tool state.
  Task plans there are not portable current task assignments. Promote useful
  reusable code into normal source/test directories after review, not the whole
  local directory. Old experiments are not maintained regression tests.
* `attached_assets/` holds original uploads that may include sensitive or
  third-party material. The uploaded partner-change-reporting and
  income-verification-brainstorm Markdown sources are already preserved as
  exact copies in `docs/research/`. Do not blanket-add upload archives or
  screenshots. Review unique material before deciding its distribution.

The environment also supplies global Git ignore rules; a clean `git status`
alone therefore cannot establish that every useful input is tracked. Review
`git ls-files --others --ignored --exclude-standard` as well. Check from a
tracked-only snapshot when validating reproducibility, and distinguish installed
dependencies from included source. External source imports may need separately
authorized, pinned sibling repositories; do not silently vendor their secrets
or databases.
