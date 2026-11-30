# Engineering baseline (draft)

Status: 2026-11-29. Measured on `main` at `86b8bc8`, plus the changes listed under "Fixed in this change". The test suite, coverage and static checks were run. Most source files were not read line by line. Nothing in this page is approved.

## Verdict

The code base is solid for a pre pilot prototype. Testing is the strength. Typing, structure, logging and deployability are the weak spots. These are an engineering judgment, and the product questions (buyer, funding, procurement bar) are covered in the [whole project assessment](2026-11-29-whole-project-assessment.md) and the [gap validation](2026-11-29-gap-validation-procurement-bar.md).

## Measurements

| Area | Rating | Evidence |
| --- | --- | --- |
| Tests | Strong | 687 tests, about 214 seconds. 686 passed in the first run. The 1 failure was a browser test that could not find a `chromium` command. It passes when a browser is found. |
| Coverage | Strong, overstated | 94.9 percent lines, 87.9 percent branches, 95.3 percent functions. The figure counts the test files. Browser code runs in Chromium and is not measured, so `public/shared.js` shows 14.95 percent and `public/workspaceNavigation.js` 8.76 percent. Low server files: `src/eligibility/qcPlatformReleaseConnection.js` 24 percent and `src/eligibility/qcReleaseWorkflow.js` 29 percent. |
| CI | Adequate | One workflow: reference date check, standards check, full suite, build. No coverage gate, no static analysis. |
| Typing and lint | Weak | Plain JavaScript. No `tsc` check, no ESLint. Prettier and EditorConfig only. |
| Structure | Weak | `src/server/createServer.js` is 1,478 lines. 5 source files exceed 600 lines. 18 of 23 modules sit in one import cycle (layer map). |
| Dependencies | Good | 15 runtime and 3 development packages, locked. 0 production vulnerabilities by `npm audit`. Node 22.13 or newer. `node:sqlite` is experimental. |
| Code hygiene | Good | 0 TODO or FIXME, 0 empty catch blocks, 0 `innerHTML` in `public/`. 27 `console` calls in `src/` and no logging library. |
| SQL safety | Probably fine | 18 queries interpolate a name into the SQL. Those seen use constants or fixed fragments, with values bound by `?`. They were not all audited. |
| Subprocess use | Fine | One `execFile` in `src/eligibility/qcPlatformReleaseConnection.js`. No `eval`. The `model.eval` hit is the Z3 solver. |
| Data and deploy | Weak | SQLite on one node, no migration history, no container or infrastructure as code. |
| Duplication | Fixed in part | The browser launch line was repeated in 10 scripts. See below. |
| Documentation | Strong | A knowledge map and a test that checks documents for drift. |

## Fixed in this change

- **Browser path:** `scripts/browser/chromiumPath.js` replaces the repeated `process.env.CHROMIUM_PATH || 'chromium'` in 10 scripts. It uses `CHROMIUM_PATH`, then the first of `chromium`, `chromium-browser`, `google-chrome` and `google-chrome-stable` on `PATH`. `tests/chromiumPath.test.js` covers it with 4 tests. The test that failed on a fresh machine passes without `CHROMIUM_PATH` set.
- **CI audit step:** the workflow fails on a high or critical vulnerability in a production dependency (`npm audit --omit=dev --audit-level=high`).
- **Dependencies:** patch updates inside the existing ranges for `@clerk/express`, `@clerk/react`, `@clerk/shared` and `acorn`, in `package-lock.json` only.

## Remaining debt, ranked

Priority is (impact + risk) × (6 − effort), each scored 1 to 5. The formula ignores gating, so the last item ranks lowest and still blocks any state sale.

| Rank | Item | Impact | Risk | Effort | Score |
| --- | --- | --- | --- | --- | --- |
| 1 | Coverage gate in CI, and a code scan | 3 | 3 | 1 | 30 |
| 2 | Structured logging and a health check | 3 | 4 | 2 | 28 |
| 3 | ESLint and `tsc --checkJs` | 4 | 4 | 3 | 24 |
| 4 | Schema version table and ordered migrations (D3) | 3 | 4 | 3 | 21 |
| 5 | Split `createServer.js`, break the import cycle | 4 | 3 | 4 | 14 |
| 6 | Postgres and a deploy path (D2) | 5 | 5 | 5 | 10 |

Items 1 to 4 are separate changes with their own tests. A coverage gate needs a threshold chosen from the 94.9 percent figure, less the test files. ESLint will report existing findings, which need triage before the check can block a merge.

## What this page did not do

- It did not read most source files, run the app, or audit all 18 interpolated queries.
- Coverage covers the server, not the browser pages.
- It did not scan for secrets or run a static analyzer.
