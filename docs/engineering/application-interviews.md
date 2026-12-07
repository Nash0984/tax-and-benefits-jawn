# Public and resident application interviews

The account-free and signed-in applicant journeys use the same server-provided
program choices, question definitions, validation, and separate program filings.
Program selection comes first. The browser skips question stages that do not
apply to the selected programs. Saving, going back, and returning to a draft do
not require an eligibility decision or an external agency submission.

## Program sources

`src/applications/applicationProgramCatalog.js` reads the installed program source
catalog by jurisdiction and filing date. It does not contain a state whitelist
or suppress other programs when the dated SNAP workflow is present.

`config/benefit-application-sources.json` holds the six source selections that
were previously embedded in the resident interview code. They are source
bindings, not claims that a complete application or approved policy exists.
For additional scopes, a unique current source can be used; conflicting,
unmapped, or unusable configurations are returned explicitly rather than
selected by array order. The dedicated SNAP path retains its dated filing
references. A gap in those references does not disable unrelated programs.

This discovery covers the installed catalog, not every rule or product in every
first-party repository. It does not replace agency module-grant configuration.

## First-party question material

The locally installed `rules/application-questions/release.json` incorporates
the actual data declarations from `jawn_iee`'s `seedPolicyVariables.ts` in
`Nash0984/jawnarch`. Its source revision, original path, complete source hash,
original record identifiers, and individual record hashes are retained.
The import reads literal declarations without executing the database seed.
The running application does not fetch source material from GitHub.

The inspected source contains 292 records: 139 inputs and 153 thresholds or
outputs that are not treated as questions. The audience configuration separates
109 applicant-reportable inputs, 28 staff-verified inputs, and two agency policy
settings. An input flag alone does not make a record an applicant question.
Changes to this source require reviewing the audience configuration before
importing a replacement.

Relevant federal and jurisdiction-specific questions can both be collected.
This is question selection, not an authority-precedence decision or permission
to override one layer of policy with another.

Applicant answers remain reports. Source-question identifiers are not guessed
to be equivalent to evaluator fact names. Questions explicitly bound to typed
case facts use the separate checked binding path. Currency reports preserve
exact cents without rounding, together with their display units and unverified
status. Each case's filed interview retains its own question provenance.
Health answers and program-specific reports are not copied into unrelated cases.

## Saved drafts and concurrent edits

Network failures retain local answers for retry. When another page has saved a
newer draft, the public application shows both sets of answers. It requires an
explicit choice to save local answers instead or discard them in favor of the
saved version. It does not silently overwrite another save or retry an obsolete
version indefinitely. Filing retries return the existing receipt.

## Boundaries and verification

This is not a claim of complete statutory form coverage. Full conditional
interviews, minimum-filing requirements, and all program/jurisdiction combinations
remain part of the wider platform task. Source-question reuse alone does not
establish those requirements or complete the whole-platform redesign.

Use fictional test records. Filing records local cases for staff review; it does
not create an eligibility decision, payment, or official authority receipt.

Focused checks:

```sh
node --test tests/applicationProgramCatalog.test.js tests/applicationQuestionCatalog.test.js tests/publicApplication.test.js tests/benefitInterview.test.js
node scripts/check-public-application-browser.js
npm run build
```

The browser regression uses actual account-free sessions, application endpoints,
and isolated test databases. It does not mock responses or bypass authentication.
It does not establish that the signed-in resident interface has been tested
through a real Clerk login.
