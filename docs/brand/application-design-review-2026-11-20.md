# Application design review

Recorded: 2026-11-17.

## Direction and boundary

Keep the current redesign as a starting point, subject to government-service
usability scrutiny. This is not approval of every screen or a claim that the
application is ready for production. Implementation is paused while the owner
gathers inspiration; this record does not authorize another redesign.

Cover public services, residents, partners, caseworkers, agency administration,
and platform ownership. Preserve capabilities, jurisdiction boundaries, and
optional JAWN or agency white-label identity. Use official USWDS guidance,
accessible interactions, plain language, clear statuses, and real task flows.

## Where the work belongs

| Material | Home | Maintenance rule |
| --- | --- | --- |
| Review direction and incoming inspiration | This file | Add concise, dated entries and exact source references; label suggestions versus approvals. |
| Brand identity, components, tokens, and historical design sources | Existing files linked from [the brand kit index](README.md) | Update the relevant focused source rather than copy the kit into a new document. Historical proposal status is not proof of current runtime styling. |
| Navigation and casework design | [Navigation and casework](../engineering/navigation-and-casework.md) | Check against actual routes and behavior before revising. |
| Implementation scope and progress | Project task board; accepted plan under `.local/tasks/` | Create or revise only when implementation is requested; do not treat this record as an active task. |
| Live screens, styles, and behavior | `public/`, related `src/` modules, and `tests/` | Current implementation evidence; documents do not override code. |
| Bulky captures and generated comparisons | `generated-artifacts/application-design-review/` | Already-ignored output root; not durable storage by itself. Keep a small tracked evidence index linking a durable delivered copy when evidence is produced. |
| External review copies | Existing verified Drive, Miro, or Figma destinations when useful | Record destination ID, source revision, and date only after successful write and read-back. No new synchronization is claimed. |
| Durable agent guidance | Existing platform-design memory topic | Store enduring decisions, not copies of plans, inspiration, or test results. |

Source uploads stay at their existing paths until deliberately incorporated.
Do not copy private origin stories or personal information into shared design
records. Do not create a database schema for static design documents.

## Review criteria

- People can find, complete, resume, and recover their role-specific tasks.
- Agency, jurisdiction, program, status, deadlines, and next steps are explicit.
- Recommendations, authorized human decisions, and submission receipts are distinct.
- Forms, navigation, feedback, and branding are consistent where they should be.
- Check mobile, tablet, desktop, keyboard interaction, and WCAG 2.2 AA criteria.
  USWDS usage alone is not accessibility certification.
- Inspect multiple real public and authenticated screens; label isolated test
  fixtures separately and state any unverified role.

## Review readiness check (2026-11-20)

The shared visual direction remains proposed and unselected. `identity.json`
records `jawn_common` as a recommendation, not an owner decision. The approved
fully white-label starting mode is a separate runtime choice; it does not
approve shared colors, typography, or application-wide rollout.

The separate static comparison contains 17 specimens, five of which are
treatment references rather than identity options. Its browser checks exercise
the review artifact, not signed-in product routes. The maintained route manifest
contains 28 audience/route variants; the existing generated screen review has
23 IDs and is dated 2026-11-15. Its five uncovered IDs are `public-home`,
`platform-admin-entry`, `resident-workspace`, `resident-account`, and
`agency-branding`.

Accordingly, no resident or staff route has been checked against an
owner-approved direction in this task. Focus visibility, text and control
contrast, 320px reflow, browser zoom, forced-colors behavior, and a white-label
agency view remain unverified on the actual authenticated journeys. The
2026-11-19 landing-page review is limited to its stated routes, sizes, and
checks; it is not a substitute for this work or an accessibility certification.

### Recovered design sources (2026-11-20)

The [historical token source](https://drive.google.com/file/d/1dGNIidcQoviVVupYvc0rHo5l2IroPKfV/view)
and [direction selector](https://drive.google.com/file/d/1JdLjXrHoR4VsSkmfKIXacequirCCQ0s8/view)
each define seven directions. The current comparison includes Civic
Infrastructure, The Neighbor, and The Operator from that set. It does not
include **The Advocate**, **Trusted Neighbor**, **Precision Tool**, or **The
Spring**. These are named historical concepts, not four newly approved or
necessarily distinct options. Compare their visual and interaction choices
against the existing specimens before treating the comparison as exhaustive.

The [jawn_qc Figma file](https://www.figma.com/design/cYnF4g9NTcl8LJ4NWTzVC0)
is linked from the [historical design inventory](https://drive.google.com/file/d/1BjXXtWigessLRsd3IxYCjjUf9jYownat/view)
and the [jawn_qc screen map](https://miro.com/app/board/uXjVEUytc1k=/).
The file returned Foundations, Parts, and Screens; the first two page trees
and 12 targeted design nodes were read as structure, not rendered screens.
The full Screens tree exceeded the response limit, and four targeted reads,
including two palette cards, hit Figma's plan limit. The earlier inventory's
screen and palette counts were not independently verified.

All 195 embedded HTML bodies on the [main Miro board](https://miro.com/app/board/uXjVERXoLV0=/)
were retrieved and parsed: 108 historical design sheets including the
comparison table, and 87 source-scope, route, or asset-index records. This is
source coverage, not visual inspection of every sheet. The refreshed Drive
query returned 3,721 indexed matches and 97 filename candidates across
formats. The review retrieved 52 text or code bodies (49 unique), verified
eight archive records against four distinct archives, and classified 28
distinct standalone images at thumbnail scale. One image returned metadata
but not its contents. Only representative archived screenshots were visually
compared; two filenames for staff dashboards showed an error or access denial,
not the dashboards. The previously excluded private export was not opened.

These findings are a supplement to the dated [source map](sources.json).
Neither the shared draft nor the application was changed. The source
reconciliation can be retained on its own; the original live review still
requires a separately approved design and verification on authenticated routes.

## Focused public landing-page accessibility review

Reviewed 2026-11-19 on the running anonymous shared preview at `/home.html`.
The review covered 390 × 844, 768 × 1024, and 1440 × 1000 CSS-pixel
viewports, the page's heading and control semantics, keyboard focus, and the
browser accessibility tree. This is a focused usability review, not an
accessibility certification.

### Contrast findings and remediation

- The initial “Agency staff tools” role label (`#7a897e` on `#fbfcf8`,
  3.57:1) and numbered route markers (`#8b9b8e` on `#f5f6ef`, 2.69:1) were
  below the 4.5:1 WCAG AA threshold for normal-size text.
- Both treatments now use the existing `--home-ink` token (`#253630`). The
  role label reaches 12.36:1 on the regular `#fbfcf8` surface. Route numbers
  reach 11.71:1 on the featured `#f5f6ef` surface and 12.36:1 on regular
  `#fbfcf8` route rows.
- These results are the same in shared and agency-branded landing-page themes:
  the landing page can change agency primary/accent colors, but these text and
  surface tokens remain unchanged. No unrelated branding colors were changed.

### Checked successfully in the browser

- The page had no horizontal overflow at the three tested viewport widths.
- Tab reaches a visible “Skip to main content” link first; activating it moves
  to the main content, and the next Tab reaches the first main action.
- The agency and destination controls have visible associated labels. Their
  native selects can be changed by keyboard, and selecting an available agency
  enables the continue button.
- The heading sequence starts with one level-one heading and uses level-two
  section headings and level-three item headings. Dynamic agency and route
  messages appear in polite status live regions in the accessibility tree.

### Needs assistive-technology user review

- The browser exposed the status regions and their updated text, but no screen
  reader was used. Whether agency loading, route errors, or handoff status
  changes are announced at a useful time and in a useful order remains
  unverified. Have screen-reader users test these updates and the complete
  heading, landmark, link, and select experience on desktop and mobile.
- Text resizing/zoom, forced-colors mode, and touch-screen-reader operation were
  not tested. The sampled contrast values do not represent an exhaustive audit
  of every text/background pairing.

## Efficient continuation

Start with the existing brand index and targeted path searches. Reuse prior
research as leads, verify relevant current files, and read bounded excerpts.
Expand discovery only for a concrete gap; do not re-ingest entire repositories,
all connected services, or previously reviewed documents. Preserve a small
coverage ledger during implementation so checked and unchecked screens remain
distinguishable without repeated discovery.

## Inspiration and decisions

| Recorded | Source | Meaning | State |
| --- | --- | --- | --- |
| 2026-11-17 | Owner direction in chat | Current redesign is acceptable as a starting point but requires govtech scrutiny. | Direction recorded; implementation not started by this record. |
| 2026-11-19 | Owner decision in chat | The current public landing page needs a separately scoped revision; it is not an accepted baseline. | Decision recorded; no page changes or brand application authorized by this decision. |
| 2026-11-19 | [Resident revision brief](public-page-resident-revision-brief.md) | Resident tasks, decision points, revision priorities, and unresolved owner choices are documented separately from approved design choices. | Recommendations only; no page changes, brand approval, or implementation authorization. |

For new inspiration, record its exact path or URL, what is useful, which roles
or tasks it concerns, and whether it is a reference, proposal, or approved choice.
No new inspiration sources or external copies have been added in this record.
