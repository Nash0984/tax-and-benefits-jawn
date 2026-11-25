# In-repository design and report inventory

Original inventory checked 2026-11-19; evidence counts refreshed 2026-11-20.
This is an inventory of project paths, source lineage, and grouped visual
evidence. It does **not** mean that every file body or every individual
screenshot in the repository was opened.

## Latest evidence-count refresh (2026-11-20)

| Measure | Current observation |
| --- | --- |
| Workspace files | 3,206 files excluding `.git` and `node_modules`; 928 tracked files. These are path counts, not a claim that every file body was reviewed. |
| HTML paths | 32 total: 20 in `public/`, 5 in `generated-artifacts/`, 3 in `docs/`, 2 in `project/`, and 2 in `.local/skills/`. The `docs/brand/expanded-picker.html` file is a template with placeholders, not a rendered review. |
| Generated evidence | 333 files, about 34 MiB: 265 JPEGs, 20 SVGs, 17 JSON files, 9 Markdown files, 8 PNGs, 5 HTML files, 3 CSS files, 3 MJS files, and one each of ZIP, TXT, and PDF. The output remains ignored by Git; that does not make it irrelevant evidence. |
| Owner-supplied assets | `attached_assets/` contains 30 files; those are distinct from generated evidence. |
| Current route manifest | 28 audience/route variants. |
| Existing screen review | 23 route IDs, 69 captures at 390, 768, and 1280 CSS pixels; dated 2026-11-15. It does not cover `public-home`, `platform-admin-entry`, `resident-workspace`, `resident-account`, or `agency-branding`. |
| Expanded brand comparison | 17 visual specimens, including five treatment references. Its generated output is separate from the three-option brand ZIP and does not test authenticated application routes. |
| Approval state | No shared direction is approved. White-label runtime mode approval is separate and does not approve a shared visual direction. |
| Connected evidence checked | The current JAWN Design Drive folder has eight direct items; its JAWN text search returned 3,717 indexed results over nine pages with no incomplete-search flag. Miro now reports 416 items and 121 frames. This does not establish that every remote item or every indexed file body was examined. |

The route and approval findings above are why Task 157's authenticated
resident/staff comparison has not been represented as complete. See the
[source map](../brand/sources.json) and
[application design review](../brand/application-design-review-2026-11-20.md) for the
coverage limits and exact evidence state.

## Product and wayfinding source of truth

The current consolidated product, competitor, workflow, and navigation brief is
[`state-service-wayfinding.md`](../research/state-service-wayfinding.md). It
defines the state-service platform goal across eligibility, tax and VITA,
support, referrals, partner and staff operations; separates those work and data
boundaries; maps resident, partner, caseworker, administrator, and platform
owner journeys; and recommends **service, scope, task, return** as the shared
wayfinding pattern. It also records browser checks at 390, 768, and 1280 CSS
pixels, keyboard behavior, limits, and the meaning of “DAF” as unresolved in
the repository. Do not narrow the product to a conventional benefits portal or
claim a dedicated DAF role is covered without identifying that system.

The brief consolidates earlier competitive research and implementation
evidence; it is not a new competitor test. Its state-procurement ambition is
broader than the commercial-readiness report's bounded readiness assessment.
Read the report as a capability/evidence assessment, not as a reduction of
the intended product scope.

## Complete HTML path inventory

The repository contains 31 `.html`/`.htm` paths outside `.git` and
`node_modules`:

| Count | Location | Classification |
| ---: | --- | --- |
| 20 | `public/` | Application pages, including authentication, resident, partner, staff, administration, program directory, and platform-owner pages. The maintained route map has 28 audience/route variants in `config/ui-screens.json`; variants are not a one-to-one count of HTML files. |
| 2 | `project/*.dc.html` | Historical interactive canvas prototypes, not application routes. |
| 2 | `docs/` | Brand review template and draft communications policy; document sources, not application pages. |
| 5 | `generated-artifacts/` | Ignored HTML review outputs; see source lineage below. |
| 2 | `.local/skills/` | Installed skill examples, not JAWN deliverables. |

There are 923 tracked files and 3,118 total files when `.git` and
`node_modules` are excluded. The path count includes caches, data, rules, and
installed skills. No claim is made that all of those file contents were read.

## Report and design source lineage

| Source or output | Current status and relationship |
| --- | --- |
| `docs/research/state-service-wayfinding.md` | Tracked, detailed source brief. Covers state-buyer scope, prior competitive research, assembly boundaries, seven audience journeys, the proposed wayfinding pattern, and selected browser evidence. |
| `generated-artifacts/state-service-wayfinding.html` | Ignored, one-off HTML rendering of that brief. No tracked renderer was found. The first viewport repeats the brief title below the title banner, so it is not a maintained source or a final report template. |
| `scripts/reports/commercial-report.mjs`, `commercial-strategy.mjs`, `commercial-capabilities.mjs` | Current source for `generated-artifacts/public-benefits-competitive-analysis.html` and its PDF, rendered by `scripts/reports/render-commercial-report.mjs`. Refreshed November 25 with current implementation and test evidence; use the state-service brief for the owner's broader product ambition. |
| `scripts/competitive-analysis-data.mjs` and `scripts/generate-competitive-analysis.mjs` | November 11 historical research and legacy report generator. The generator targets dated historical HTML/PDF outputs that are not currently present in `generated-artifacts/`. The research remains a historical source, not a current implementation inventory. |
| `docs/brand/review.template.html` and `scripts/brand/build-kit.mjs` | Tracked template and builder for `generated-artifacts/jawn-brand-kit/review.html`. The three identity options are proposals; none is selected or applied to the application. |
| `scripts/brand/build-history.mjs` | Builder for `generated-artifacts/jawn-brand-kit/history.html` and its 12 historical system sheets. These preserve earlier design evidence; they are not live screens or approval records. |
| `docs/pilot-communications-policy.html` | Tracked, standalone draft policy document. It describes synthetic-only channel work and pending agency approvals; it is not a current live-service promise. |
| `scripts/build-design-evidence.js` | Source for the generated screen gallery and comparison sheets. Gallery images are captured browser evidence, not mockups or screen source. |
| `public/home.html`, `frontend/ResidentWorkspace.jsx`, `public/program-cases.html`, and `public/navigationDestinations.js` | Live application sources. Use them with the maintained route map and browser checks; do not substitute generated screenshots for current runtime behavior. |
| `project/Main.dc.html`, `project/Applicant.dc.html` | Local interactive prototypes. Preserve as historical references; do not treat them as unfinished live routes or approved redesigns. |

The current identity-kit status is recorded in
[`docs/brand/README.md`](../brand/README.md): the design proposal is awaiting
owner review. Existing report styling is therefore not approval to apply a
product brand, and the JAWN Common recommendation is not a selected direction.

## Generated evidence coverage and gaps

`generated-artifacts/` contains 366 files (about 31.4 MiB): 298 JPEGs, 8 PNGs,
20 SVGs, 17 JSON files, 9 Markdown files, 5 HTML files, 3 CSS files, 3 MJS
files, and one each of PDF, TXT, and ZIP. `.gitignore` and `.replitignore`
exclude this output directory intentionally. The repository policy says it is
for reproducible captures and reports, while their source and generators stay
in Git. That version-control choice does **not** make the generated files
irrelevant or out of scope; these outputs are primary evidence for the design
review. Owner-supplied files are separate: `attached_assets/` contains 30
screenshots/documents and is not counted as agent-generated evidence.

The retained browser gallery has 24 cards and says it covers 18 HTML screens
across 23 route variants. The current manifest has 28 route variants, so the
gallery is stale: it shows 23 of the current screen IDs plus the separate
owner-console capture. Captures are missing for:

- `public-home`
- `platform-admin-entry`
- `resident-workspace`
- `resident-account`
- `agency-branding`

The current gallery builder expects desktop, phone, and detail images for all
28 routes plus the owner-console set; it fails explicitly when any expected
capture is absent. Existing 768-pixel captures are not included in the gallery
or its comparison sheets. The old gallery therefore cannot establish current
coverage for all 28 variants or tablet presentation. Do not call it a complete
all-screen review.

The visual review for this inventory inspected the four desktop and four phone
comparison sheets (the 23 retained route captures plus owner-console view),
the four additional route contact sheets, the two historical-design contact
sheets covering all 12 archived systems, and first-view renderings of the
generated report pages. This is grouped visual inspection, not pixel-by-pixel
review of all 298 JPEGs. The wayfinding brief separately records its selected
390/768/1280 and keyboard checks; neither source claims a screen-reader audit,
real VITA filing, signed-in platform-owner review, or live authority handoff.

## Scope of this inventory

This pass stayed within the workspace; no connected accounts or external
services were queried. The existing wayfinding brief records that earlier
research used Context.dev and that its focused Lazyweb search found no matching
flows. Installed skills, connector instructions, caches, databases, and rule
data were counted or identified by path only where relevant; they were not
misclassified as design deliverables or exhaustively opened.

Before redesigning or repackaging the design library, first refresh the five
missing screen captures and the tablet gallery. Review report pages, the brand
package, generated galleries, prototypes, and live application screens as
distinct but related sets. Keep the pending product identity unapproved and
preserve the provenance and review value of generated outputs.
