# Accountability for every tracked file

`config/file-standards.json` declares file types, purposes, maintenance responsibilities,
validators and formatting rules. No tracked file is excluded because it is hidden,
historical, generated, a test fixture, or inconvenient to validate.

```sh
npm run standards:check
npm run --silent standards:inventory > /tmp/file-inventory.json
```

The inventory is generated from `git ls-files -z`, not filesystem globbing or ignore
rules. It includes every tracked working-tree file and fails on missing files, unsupported
types, undeclared purposes, invalid content, or strict-format violations.
Stage intended new files before running it. Untracked-file detection remains the job of
`npm run repo:check`. Exit codes: 0 passes, 1 file violations, 2 inspection/configuration error.
The inventory contains paths and declared responsibilities, never file contents.

## Standards and maintenance

- Text types validate UTF-8 and reject NUL bytes or unresolved merge markers. PNG checks the
  signature and IHDR fields; JPEG checks its start marker and frame dimensions. Neither image type
  fully decodes pixels or performs an accessibility review.
  New binary formats, symlinks or submodules require an explicit standard, not silent skipping.
- SQL migrations receive UTF-8 and conflict-marker checks here; the platform migration tests
  execute the ordered files against SQLite to validate their syntax and resulting data.
- JavaScript uses Acorn's ECMAScript module parser. JSX, HTML, CSS, Markdown and YAML use
  Prettier's parsers. JSON uses strict `JSON.parse`; TOML uses `smol-toml`;
  CSV uses `csv-parse` with consistent row widths and unique headers. Shell uses `bash -n`.
- Parsing is not semantic linting. SVG uses markup parsing, not full XML conformance.
  Ignore files, EditorConfig and legal text receive common text checks and the declared
  human review; their product-specific meaning is not certified by a text parser.
- The repository owner is accountable for all files. Contributors maintain their changed
  domains; policy reviewers review authority and effective dates. Generated files are
  maintained through their generator and reviewed, not abandoned.
- Existing files preserve their local formatting, data ordering, legal text and historical
  provenance. This is an explicit preservation standard, **not a claim that all files are
  uniformly formatted**. `.editorconfig` supplies defaults for new content.
- New standards infrastructure has an explicit Prettier formatting gate in the policy.
  Expanding that scope requires reviewed changes, especially for whitespace-sensitive
  templates, source evidence and generated material. There is no hash-based exemption list
  that silently permits new defects in old files.
- A new path needs exactly one type and a declared purpose. Purpose rules are ordered:
  specific generator-owned files precede broader domain directories. Unknown types and
  root files fail closed. Known extensions under declared domains inherit those standards.
- Keep modules responsibility-focused. Line counts do not establish modularity; consult the
  linked professionalization inventory and preserve behavior when refactoring.
- Project-owned directory names use lowercase kebab-case and describe their responsibility in
  plain language. Conventional roots (`src`, `public`, `tests`, `docs`, `scripts`, and `config`)
  and established protocol names remain recognizable; dot-prefixed platform directories follow
  their platform conventions. `npm run repo:check` flags non-hidden directory names that break
  the casing pattern.

## Repeatable verification

GitHub Actions runs the tracked-file gate, its regression tests, documentation/repository
checks and the build on pushes to main and pull requests. Branch protection must separately
require the job if merging without a pass is to be prohibited; adding a workflow alone does
not configure that setting. Run `npm test` and relevant browser checks for application changes.
CI installs development dependencies; production runtime does not need the new parsers.
The lockfile retains exact versions and integrity hashes but omits registry download URLs
using npm's `omit-lockfile-registry-resolved` setting. This avoids coupling GitHub or other
hosts to the development package proxy. npm uses each environment's configured registry;
resolving download endpoints can require additional registry requests.

This gate does not replace domain schemas, policy verification, license/security review,
accessibility testing, user research or release approval. Existing tests remain authoritative
for the behavior they exercise, not for untested capabilities.

References: [EditorConfig](https://editorconfig.org/),
[Prettier](https://prettier.io/docs/),
[ECMAScript](https://tc39.es/ecma262/),
[TOML](https://toml.io/en/v1.0.0),
[CSV](https://www.rfc-editor.org/rfc/rfc4180),
[Git file enumeration](https://git-scm.com/docs/git-ls-files).
