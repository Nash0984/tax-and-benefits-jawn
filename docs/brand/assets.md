# Visual assets and production specifications

**Proposed specifications; final marks and all production exports await direction
approval.** The review kit is not a claim that a complete agency design library
or new trademark has already been produced.

## Wordmark, symbol and lockups

Retain the existing mark as source evidence. The review uses a typographic JAWN
label rather than inventing an approved replacement. Final asset delivery should
include: master vector, wordmark, standalone symbol if approved, horizontal and
stacked product lockups, customer co-brand lockup, monochrome and reverse
versions, favicon/app icon, and a documented full white-label replacement.

Specify an exclusion zone relative to the approved mark, then verify minimum
sizes with actual artwork. A provisional starting point is one-half mark-height
clear space and 24px digital mark height; these are **not validated minima** for
the current logo. Small favicons require an intentionally tested simplified mark.

Never stretch, add effects, alter letterforms, combine with an unauthorized
government seal, place on a competing background or imply a third-party
endorsement. Product lockups must preserve hierarchy, not form a separate
inconsistent logo family.

## Typography and color deliverables

The portable kit exports three DTCG-format token files, computed HEX/OKLCH
values, scoped CSS and Tailwind-compatible bridges. Choose one direction, then
compile documented USWDS settings natively. A CSS export alone is not the full
USWDS component implementation.

The review embeds unchanged Public Sans, Source Sans Pro and Merriweather
files from the installed USWDS package, with the upstream license notices.
Civic Infrastructure's proposed Libre Franklin / DM Sans pair is documented,
but the review truthfully uses a Public Sans fallback. Do not fetch or distribute
new font binaries without recording their source, license and script coverage.

For print, establish CMYK/spot specifications with a print provider and physical
proofs after choosing the direction. Screen HEX or a formula conversion is not
a validated Pantone match. Include color-managed print PDF, RGB screen assets,
transparent SVG/PNG as appropriate, and usage-specific sizes.

## Grid and composition

Use the same spacing scale, alignment rules and type hierarchy across surfaces.
Public forms emphasize a readable single task; staff views can be denser without
shrinking text or hiding essential actions. Use content-width constraints rather
than one fixed desktop canvas. Phone layout follows meaningful source order.
Preserve print reading order and avoid clipped content; print/PDF accessibility
must be tested separately from web accessibility.

## Iconography, illustration and photography

Prefer official USWDS icons for equivalent actions; preserve accessible labels.
Match stroke/weight/optical size for any approved custom set, and maintain a
license/provenance manifest. Do not mix unrelated icon styles by page.

Illustrations explain service steps and concepts; they must not imply a
government affiliation or make legal outcomes look predetermined. Photography
should respect dignity, avoid staged poverty stereotypes and have documented
rights/releases. Obtain consent for identifiable people; use licensed/synthetic
material appropriately labelled in development. Decorative imagery is not a
substitute for practical task guidance.

Alt text communicates the image's purpose. Decorative imagery has empty alt
text. Never embed essential instructions solely in an image or infographic.

## Motion and data presentation

Use short functional transitions (proposed 120–200ms) only where they clarify a
state change. Respect reduced-motion preferences. No celebratory animation for
unapproved eligibility, countdown pressure or decorative loading that hides an
error. Provide a truthful pending state, cancellation and recovery where relevant.

Data visualizations use direct labels, units, source/version, uncertainty and
table alternatives where appropriate. A chart's palette does not turn a
prediction into a determination. Chart design and accessibility require their
own contextual checks; this kit introduces no new analytic chart.

## Production handoff checklist

| Asset or rule | This proposal | After approval |
| --- | --- | --- |
| Strategy, family and white-label architecture | Specified | Validate with actual product/customer needs |
| Colors, typography, spacing and semantic tokens | Exported and contrast-checked | Compile selected theme and test runtime states |
| UI components and interaction guidance | Inventory and specimens | Migrate/review every actual role and route |
| Logo suite and customer lockups | Usage specification; no new approved logo | Create/review final vector and raster exports |
| Email, slide and document identity | Editable examples and copy templates | Implement actual rendering and delivery |
| Imagery/icon/motion guidance | Specified | Approve licensed assets and verify usage |
| Accessible print/translated assets | Requirements stated | Produce and test actual PDFs/languages |
| Naming/trademark clearance | Not performed | Obtain appropriate legal review before launch |

Record each final asset's identifier, version, source, license, permitted uses,
approved backgrounds, owner and retirement status. Do not make a connected
design tool the only place the approved files exist.
