# Installed shared rule material and evaluator

The pinned `Nash0984/rules-jawn` source release (the repository was named
`Nash0984/benefit-and-tax-rules` when this release was imported, and the lock keeps that
name) is installed under
`rules/shared/`, together with four Pennsylvania records compiled locally from
official state sources. `release-lock.json` identifies the pinned upstream
revision and the hash of the complete local manifest; the manifest identifies
every checked-in record and its byte hash. Startup consumers verify these hashes
before using the records. There is no runtime GitHub access.

## Pennsylvania records in Neon PostgreSQL

The versioned migration at
`src/database/postgresMigrations/20261214_pa_shared_rules.sql` creates dedicated
release and record tables. `npm run db:migrate:pa-shared-rules` imports the four
verified PA source records using parameterized inserts. It requires an exact
database-name confirmation and does not run during application startup. Before
running it, verify the Neon project and branch independently; the database-name
check cannot distinguish two branches with the same database name.
This task prepares the migration and runtime loader but does not apply the
migration to Neon.

Set `PA_SHARED_RULES_STORAGE=postgres` only after the migration succeeds on the
same Neon branch used by the application. The runtime then reads and verifies
the stored release without writing or repairing rows. Missing, changed, or
incomplete rows stop startup instead of silently falling back to files. Until
that target is approved and migrated, the default `files` mode continues to use
the integrity-checked local release.

The database release key is the verified manifest hash. Existing rows are
checked against the source record and hash; earlier release rows remain
available when a later manifest is installed.

These four records replace only the matching Pennsylvania program records in
the runtime view. Other shared rules continue to come from the checked-in
release. Each Pennsylvania record carries its own official-source citations and
`origin` links; the pinned upstream repository identifies the base release, not
the authority for these local additions. The source files remain the reviewed,
integrity-checked import material. Editing a source file or a database row is
not an owner-facing policy publication workflow.

## One implementation, two entry points

`src/rules/shared/index.js` exports the local engine contract:

- `installedSharedRules()` loads the integrity-checked local release.
- `compileSharedRules({ release, scope, targets, facts })` compiles source
  expressions, their referenced rules and typed inputs to SMT constraints.
- `evaluateSharedRules(request)` uses the existing bounded Z3 worker pool.

The HTTP and existing platform MCP service call the same implementation. The
platform-owner runtime uses the configured Pennsylvania release for rule
listing, resolution, and interview citation coverage.
No separate solver, MCP server, hosted dependency or distribution registry is
introduced. A separately distributed package or evaluator deployment remains
an owner decision.

Scope contains `program`, `jurisdiction`, `on`, and optionally ordered
`jurisdictions` ending at the requested jurisdiction. A more specific replacement
requires an explicit authority type and a link to the replaced record.
Only active versions answer. A retired version is kept for the record and is
refused on every date, including dates inside its own period, because the rules
repository retires a figure when it was wrong or has been replaced. Drafts do not
produce outcomes. Overlapping applicable records remain ambiguous.

A figure that is right for some people and wrong for others can be put on hold in
`src/rules/shared/holds.js` until the rules repository corrects it. A held figure
returns `rule_on_hold` with the reason and a primary source, never a value, so
staff decide. The hold matches the wrong value only, and its test fails once a
new release corrects the figure, as the sign to remove the hold. A hold can also
name one `place` that a wider rule answers wrongly for, such as Texas under a
national rule. That rule still answers for every other jurisdiction.

A version can carry `legal_status`, which says whether the rule is proposed, final,
challenged in court or stopped by a court. Only a court order that covers everyone
changes an answer. See [Legal status](#legal-status).

The program packages in `rules/portfolio/` are older copies of some of the same
checks. When every version of the matching shared rule is retired,
`portfolioCatalog.js` stops running the package's copy and lists it for staff
with the reason. When a package has no other check, its copy still runs, because
an application and a staff decision both need one, and staff are told not to use
its result.

Facts are explicit `{ value, unit, period }` objects. The compiler does not infer
units from fact names or execute source strings. Annotation text such as
`see facts.json` is preserved as source material, not treated as an executable
type declaration. Units declared by a rule and the operations themselves are
checked against the supplied typed values. A source constant without a recurring
period may acquire its period from its use; this does not convert amounts between
monthly, yearly or daily values. Explicitly different input periods are rejected.

Rounding uses exact rational SMT arithmetic. `pct` requires a supported explicit
rounding mode and preserves the amount's unit. Integer division floors with a
positive whole-number divisor. Lookup keys must match an actual table key unless
the source explicitly specifies a clamp or additional-member extension.

Some tables hold one entry for each place, such as SNAP limits for Alaska and
Hawaii (`geoLookup`). The place must come from a supplied fact, such as
`jurisdiction_code`, and must match an entry exactly. A place the table leaves
out returns `place_not_covered` with no value. When the place settles a
condition, only the branch for that place is read, so another place's facts are
not required. Tables that look for a place at a ZIP code, county or city level
without naming the fact are still refused.

Some limits depend on the person, such as California's CHIP limit, which reads the
child's age and county. `POST /api/shared-rules/resolve` returns such a rule with
`needsFacts`, the list of facts to collect, because no one figure is right. An
evaluation without them returns `missing_fact` with the same list in
`details.missing`, and staff decide. A fact inside an `if` condition is skipped
when the supplied facts already settle that condition, so a child aged 7 is not
asked a question about children under 2. An eligibility answer still needs every
fact.

Some values have parts that the sources leave open, such as the cost of a
pregnancy program. The lookup lists them under `unsettled` as `unknown` or
`sources disagree`. A null counts as unknown only where the rule's statement says
so, because in other tables it means that the group is not covered.

Unsupported shapes, missing facts, type conflicts, ambiguous versions, unknown
references and inconclusive solver results return `needs_attention` with no
value. They never become a failed eligibility test or denial.

Identifiers are pointers, not policy authority. Only former identifiers actually
referenced by source material are indexed. Original source records remain intact
for lineage, including their original annotations and identifier history.

## Available service operations

All routes require staff authentication and an assignment to the requested
program. Retained tests are also scoped to the current agency.

- `GET /api/shared-rules?program=SNAP&offset=0&limit=50`
- `POST /api/shared-rules/resolve` with `{ ruleId, scope }`
- `POST /api/shared-rules/policy-tests` with `{ scope, targets, facts }`
- `GET /api/shared-rules/policy-tests/:id`

The same operations are available through `/api/mcp` as `list_shared_rules`,
`read_shared_rule`, `test_shared_rules`, and `read_shared_rule_test`.
Policy tests retain inputs, source revision, complete used records and dated
versions, hashes, constraints and the solver's uniqueness proof. Failed attempts
retain their input and release identity as well. Audit events do not contain
fact values.

These are **policy-authoring tests**, not case evaluations or determinations.
They do not change a case, activate policy, create a human decision or submit an
application. Do not put personal information in fictional test inputs.

## SNAP net income test for categorically eligible households

Federal SNAP lets a categorically eligible household skip the net income test. Georgia,
Louisiana, Rhode Island and Vermont still apply it from a household size that
`snap.categorical-eligibility-limits.<jurisdiction>` names (`net_income_test_applies`,
`net_income_test_household_size_from`). The calculation still skips the test, so
`src/calculation/categoricalNetIncomeTest.js` sends such a household to staff when its net
income is over the limit: a SNAP case shows the reason in place of a result, a program case
lists it under what staff must settle, and the rules tool adds a staff review line. When that
rule exists but cannot answer for the date, staff decide too.

## Rule changes page

`/rule-changes.html` tells signed-in staff what changed in the rules, when it
starts and why. `GET /api/shared-rules/changes` serves it with optional
`jurisdiction`, `program`, `view`, `offset` and `limit`. It opens at the agency's own
jurisdiction, and it includes the places inside that jurisdiction and the federal
rules. It holds no case data, so it needs a staff sign-in and no program assignment.

- **A change** is a rule whose answer differs on the day the release was loaded, or on
  the later day when a dated version starts. A new citation, a new note or a new
  spelling of a fact name is not a change. An app setting that no law sets is not a
  rule, so it is left out.
- **The reason** is the rules library's own note, in `change.reason`.
  `src/rules/shared/ruleChangeWords.js` leaves out sentences written for the library's
  keepers, such as which tool asked for a figure. When nothing is left, the page says
  that no reason was recorded.
- **Three views** answer three questions. `dated` holds amounts and rules whose start date
  is within a year of the day they were loaded, or later. `court` holds proposals, lawsuits
  and court orders, with orders first. `corrections` holds older rules that the app had
  wrong, was missing or no longer uses. Loading an old rule for the first time is a
  correction to the app, not a new rule.
- **Blocks** are one program in one place on one date. Changes with the same reason and
  source share one note. An amount that the library holds under two ids is one row, and
  the row names both rules.
- **Units** are never guessed. A large number in a table with no stated unit is listed
  as changed, without its figures.
- The list starts with the release loaded on December 25, 2026. Earlier releases were
  not compared.

## Legal status

A rule version can carry `legal_status`: the day someone last checked (`checked_on`)
and dated `steps`, each with a `state`, a `citation` and a link. The states are
`proposed`, `final`, `challenged` and `stopped`. The last step on or before a day is the
status for that day. `src/rules/shared/legalStatus.js` reads it, and a release with a
status that is not well formed does not load.

- **A lawsuit is only a label.** It never changes an answer.
- **A court order that covers everyone stops an answer.** From the day of the order, a
  version that began before it returns `rule_stopped_by_court` and staff decide. A
  version that begins on or after the order still answers, because the rules library
  wrote it to say what applies now.
- **An order that covers some people** keeps the answer and tells staff whom it covers.
- **A rule with no recorded status** says "Legal status not recorded yet". The app never
  works a status out from the wording of a rule.

Staff see a recorded status beside its check on a program case, in the package's list of
rules, on the rule changes page, and in the owner's rule review. Checks with nothing
recorded are counted in one sentence above the list, so the same line is not repeated. A case check that was copied
from the library keeps the rule's id, so it takes that rule's status
(`src/programs/ruleLegalStatus.js`). The app wrote 23 checks itself from published
figures, such as 12 adult Medicaid income checks. No library rule is linked to them, and
the screen says so. When an order covers a check on the day a case is for, the case and
its renewals list it under what staff must settle. The applicant's copy of a case has no
legal status and none of those reasons.

## Remaining integration work

The existing case evaluation workflow still uses its existing package adapters.
This installation does not claim that every imported record has been compiled
or that legal coverage has been verified. Work remaining within the platform
rebuild includes reviewed fact bindings and rule applicability, case-history
integration, replacing overlapping adapters, policy-authoring UI and release
activation, and verification in the consuming JAWN products.

## Program checks that follow the shared rules

The program checks in `rules/portfolio` are the ones that a case runs. They are
frozen files, because a saved case keeps the exact check it used. A new shared
rules release does not change them.

`tests/programCheckLimits.test.js` compares each current check with the shared
rule of the same id, on every date from October 1, 2025. It fails when both read
the same facts and give different answers. To correct a check:

1. Read the official source and confirm the new limit.
2. Add or update its entry in `config/program-check-limits.json`.
3. Run `node scripts/portfolio/update-program-checks.js`.

The script adds new packages, with one for each period that has its own limits,
and takes the old package out of the current list. A case opened earlier keeps
its old package. A new case can use a package only on a date that it covers.

`staffOnly` lists checks that official sources do not settle. Staff see the
reason and decide. `knownDifferences` lists differences that are not corrected,
with the reason for each. `tests/fixtures/program-checks-with-other-facts.json`
lists checks whose shared rule asks for other facts, so a limit alone cannot
correct them.

## Reproduce the installation and checks

From a clean first-party checkout, a first installation is:

```
node scripts/import-shared-rules.js RULES_DIRECTORY FULL_COMMIT JURISDICTION_DIRECTORY FULL_COMMIT
```

To replace the installed release:

```
node scripts/import-shared-rules.js --replace RULES_DIRECTORY FULL_COMMIT
```

The importer requires the exact unchanged source revision. `--replace` keeps the
installed jurisdiction hierarchy and the records that exist only in this
application. Corrections are made in the rules repository, never here. It is a development operation, not an application startup task.
A replacement is reviewed as a pull request. With `PA_SHARED_RULES_STORAGE=postgres`,
run `npm run db:migrate:pa-shared-rules` for the new manifest before starting.

`--replace` also compares the new release with the installed one and writes the
result to `rules/rule-changes/`, one file for each release. Commit that file with
the rules. The staff page `/rule-changes.html` reads it, and a test fails when the
newest file does not end at the installed revision. See
[Rule changes page](#rule-changes-page).

Run focused behavior checks with:

```
node --test tests/sharedRules.test.js tests/platformMcp.test.js
```

These use the installed real rule records and fictional inputs. Both sides of
the dated SNAP gross-income boundary are checked, alongside typing, rounding,
lookup gaps, authority, immutable source records, agency isolation and retained
evidence.
