# JAWN Brand Identity Kit

**Status: proposed; awaiting owner review. Not applied to the application.**

This is a cross-project synthesis, not a new name or a replacement for the
platform's capabilities. JAWN remains **Joint Access Welfare Network**, using the
owner's current wording. Historical sources using “Net” retain their titles.
**Tax & Benefits JAWN** and **QC JAWN** belong to the same family; agencies can
present their own identity without acquiring cross-agency access.

## Review the three options

1. **USWDS 3 Reference** — official 3.x components, default blue, Source Sans Pro
   body and Merriweather headings. An explicit USWDS option, not an imitation.
2. **JAWN Common — recommended** — official USWDS component foundation, the
   mint-cool action color from existing JAWN design work, Public Sans, restrained
   gold accents, and one semantic system across roles.
3. **Civic Infrastructure** — existing JAWN navy-and-amber direction, corrected
   contrast, and the same component behaviors. The review labels its locally
   rendered fallback fonts; it does not claim uninstalled fonts are loaded.

These are choices for one shared identity, **not three parallel styles to
deploy**. The existing Neighbor and Operator directions remain in the evidence
record; nothing has been removed. They are not rejected alternatives. See
[history.md](history.md) for the 12 earlier Miro systems, three historical logo
concepts and how each informs the proposal. A recommendation does not close
exploration or authorize application rollout.

A separate comparison records 17 visual specimens in
[`expanded-directions.json`](expanded-directions.json); five are treatment
references, not identity options. Its generated browser review is a separate
research artifact, not an application route or part of the three-option kit.

## What USWDS 3 allows

Official guidance explicitly supports project-specific theme and component
settings through `@use "uswds-core" with (...)`. Colors, typography, spacing and
documented component settings can be customized. Components still need their
documented HTML, behavior, interaction guidance and contextual accessibility
testing. Customization does not confer USWDS certification, accessibility
certification, government affiliation, or regulatory approval.

The current application pins **3.14.0**, a release in the requested 3.x family.
Do not downgrade to the original 3.0.0 merely to satisfy “3.0.”

## Durable, portable storage

For the current application-wide review direction, storage locations, and incoming
inspiration, see [Application design review](application-design-review-2026-11-20.md).
That record does not change this historical kit's approval state.
For the `jawn_vita_efile_diy` test journey, see the
[VITA service design and notice guide](vita-service-design.md).

| File | Responsibility |
| --- | --- |
| `identity.json` | Proposed identity, source links, three options and shared values |
| `sources.json` | Inspected revisions, evidence scope and access gaps |
| `guidelines.md` | Identity, content, white-label and interaction contract |
| `components.json` | Shared component inventory and acceptance requirements |
| `architecture.md` | Product-family naming and reversible white-label modes |
| `story.md` | Located origin, meaning and limits of the evidence |
| `marketing.md` | Positioning, audiences, message architecture and channel templates |
| `assets.md` | Marks, typography, imagery, icons, motion and asset-delivery rules |
| `civic-references.md` | Civic institutions' values and distinctive, non-copying implications for JAWN |
| `history.md` | Earlier design directions, traceable influences and trade-offs |
| `records.md` | Versioned package and connected-service distribution contract |
| `source-exports/` | Versioned Miro exports and early JAWN logo source used by the historical review builder |
| `review.template.html` | Visual review source; never served as an application route |
| `../../scripts/brand/build-kit.mjs` | Builds portable review HTML, token files and contrast evidence |

The Miro source exports and early JAWN logo sheet required to rebuild the
historical gallery are versioned in [`source-exports/`](source-exports/).
They are source material, not generated output or application assets.

From a clean checkout, run `npm ci` and then
`npm run brand:review:build`. The command builds the historical gallery,
portable kit and expanded comparison in dependency order. The generated review
package is under
`generated-artifacts/jawn-brand-kit/`: self-contained HTML, DTCG-format token
JSON, scoped CSS, Tailwind-compatible token exports and computed contrast
results. Git tracks the small source files and generator, not bulky rendered
output. No database migration or runtime dependency is needed to store static
design decisions. Connected-service review copies are supplementary, not a
second competing token authority.

The expanded comparison is a standalone review artifact. The application does
not serve or import it. Its test runs the same build command before checking
the generated comparison, so the result does not depend on previously created
files in `generated-artifacts/`.

Run `node scripts/brand/check-kit.mjs` after building to exercise all three
directions and all three presentation modes in Chromium at 320, 390, 768 and
1280px, plus text enlargement, keyboard focus, labels and offline operation.
This checks the review package, not the authenticated application's workflows.

The historical source exports are not fetched from the network during a build.
A missing export must fail explicitly, not silently remove an earlier design.
The complete delivered ZIP contains the exports needed to rebuild this review;
the source ledger and history records identify their connected-service origins.
After both browser checks pass, `node scripts/brand/package-kit.mjs` writes the
dated, hash-indexed manifest and complete ZIP without stale screenshots or
external organizations' images. Keep the resulting package receipt outside
the archive and record verified destination IDs in the distribution record.

## Scope and evidence

See [sources.json](sources.json). All eight repositories returned by the
authenticated owner repository listing had their complete recursive main-branch
trees inspected for design candidates, including hidden paths. Selected actual
styles and design files were fetched at pinned revisions. This is **not** a claim
that every file, archive, private Replit project or authenticated screen was
visually reviewed.

Miro's existing reference board, Google Drive's existing design reviews and
current repository source contribute different kinds of evidence. Historical
reviews identify issues to check, not facts to assume about today's application.
The 2026-11-20 Notion search found generic startup-template pages and no
JAWN-specific design source. The fetched pages were excluded from the synthesis.

## Approval and implementation boundary

Choose one direction or request a specific combination. Approval of the kit
authorizes the subsequent application rollout; no current UI, role,
branding configuration or legal workflow changes with this proposal.

After approval, map existing runtime tokens to the chosen semantic tokens,
configure USWDS natively, and migrate shared primitives before page-specific
styles. Review all actual routes and role states at phone, tablet and desktop
widths, using real authenticated sessions for protected screens. Preserve
agency-scoped identity, owner independence, SNAP/Medicaid separation, human
decisions and existing functionality throughout.
