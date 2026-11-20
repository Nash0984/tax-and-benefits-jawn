# Application design review

Recorded: 2026-11-20.

## Direction and boundary

Keep the current redesign as a starting point, subject to government-service
usability scrutiny. This is not approval of every screen or a claim that the
application is ready for production, and it does not authorize choosing or
applying a visual direction. Visual identity is one part of whole-product
design: human-centered workflows, role handoffs, navigation, content,
components, screen states, responsiveness, and accessibility are in scope too.
Research and comparison should lead toward working product features, not
another open-ended round of galleries and reports.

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

The [historical token file](https://drive.google.com/file/d/1dGNIidcQoviVVupYvc0rHo5l2IroPKfV/view)
and [direction selector](https://drive.google.com/file/d/1JdLjXrHoR4VsSkmfKIXacequirCCQ0s8/view)
each define seven directions. The token file was created in September; it was
used here only as the already-recovered source needed for this assigned
comparison, not as a new recent-Drive discovery. The current 17 specimens
include Civic Infrastructure, The Neighbor, and The Operator from that set.
The full specimen list is in [expanded-directions.json](expanded-directions.json);
the three base identity signatures are in [identity.json](identity.json). The
set contains 12 identity choices and five QC role/device treatments.

#### Four recovered historical identities compared with the 17 specimens

Each recovered direction is materially different from every current specimen
when its action colors, surfaces, and type are considered together. Some share
a broad color family or an individual font with a current specimen; none is a
complete palette, surface, and typography duplicate.

| Historical identity choice | Recovered signature | Nearest current references | What materially differs |
| --- | --- | --- | --- |
| **The Advocate** | Rust `#B83A00`, orange action `#E8622A`, amber `#FFB84D`; dark background/surface `#0F0F0F` / `#1A1A1A`; Barlow Condensed / Inter. | The Neighbor shares a warm rust family; QC High Contrast is a separate high-contrast treatment. | No current specimen combines the dark surfaces, copper action palette, and condensed display type. Inter appears as The Operator's body font, not as the same identity. |
| **Trusted Neighbor** | Forest `#1A5C3A`, green action `#2E8B57`, ochre `#C5832A`, warm background `#FAF7F0`; Lora / Source Sans 3. | Current Green & Gold and QC Dignity Serif. | Both have green or warm editorial cues, but their color values, backgrounds, and heading families differ. Source Sans 3 is reused in current staff treatments; that alone is not a duplicate. |
| **Precision Tool** | Teal `#0E5E6F`, blue-teal action `#0D8BA0`, cyan `#11C4C4`, cool background `#F4F8FA`; DM Mono / DM Sans. | JAWN Common and QC Field Mobile share teal-family cues. | Neither reproduces the cyan/teal values or the mono-display and DM Sans pairing. The current mobile treatment uses a different type family and interaction treatment. |
| **The Spring** | Violet `#4C1D95`, purple action `#7C3AED`, amber `#F59E0B`, lilac background `#F5F3FF`; Plus Jakarta Sans for both display and body. | The Operator shares an indigo family; QC Ledger shares a violet-and-honey pairing. | The Operator uses a lime accent; QC Ledger uses different violet, honey, surface, and type values. Plus Jakarta Sans appears in The Neighbor's body text, not as this full identity. |

The four are historical identity concepts, not additional role or device
treatments. The Advocate embeds a dark appearance; evaluate dark mode
separately from a platform-wide identity. The five existing treatment
references remain QC Casework Dense, QC Field Mobile, QC High Contrast,
QC Role Spectrum, and QC Triage. The historical token file's own contrast
claims were not used as verified accessibility evidence.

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

### Additional recent Drive material

The expanded Drive review used the owner's requested creation-date window,
2026-10-20 through 2026-11-20, and deduplicated against the already-reviewed
specimens and package. It does not claim every Drive file body was opened.
Figma was not consulted in this expanded source pass. Miro was not re-read for
this task; the owner asked to wait for downloadable board copies.

| Material | What was checked | Design classification and limit |
| --- | --- | --- |
| [VITA Helper JAWN screens in Drive](https://drive.google.com/file/d/16V4VGskiaW09QZUUb2Vrddr7p5m-qt9NaFnwtqIsUbM/view) and [linked artifact](https://claude.ai/artifact/3SpKnK7HMddbcT2kobngtY) | Read the Drive screen specification and visually inspected the artifact's 11-screen overview. The specification names the USWDS 3.14.0 default theme, Source Sans Pro and Merriweather, and standard USWDS components. | A VITA-specific workflow and screen treatment, not a new JAWN-wide identity. The artifact showed a thumbnail overview; individual interactions were not exercised. |
| [JAWN Repo Portfolio HTML in Drive](https://drive.google.com/file/d/12_XsTeQZJaCCzzWAv_m2XCFEAS81aEJS/view) | Rendered a sanitized local copy of the small HTML file. It presents a repository-analysis table with a serif heading, monospaced data labels, and green accents. | A technical portfolio/dashboard page, not a resident or staff service direction. Its project content is not reproduced here. |
| [Policy manual demo mockup in Drive](https://drive.google.com/file/d/1EzZu39NKjxhzYp386CXoSQ91wpfLba-cTkZ3roEFk_U/view) and [linked artifact](https://claude.ai/artifact/N6qBm7KF9rvX1AMzRqR31e) | The Drive copy describes three sample views. The linked artifact returned a sign-in screen, so its full visual layout was not inspected. | A policy-workflow prototype, not evidence of a new identity. Keep its sample content separate from verified policy. |
| [SNAP QC review journey artifact](https://claude.ai/artifact/K4QWG9zXjjGuSWTscmVmYr) | The linked page returned a sign-in screen; no screen content was visible to review. | Unresolved visual source. Do not infer its design from the title or catalog row. |
| [Recent APS and portfolio boards](https://drive.google.com/drive/folders/17EexRh4wPk9XAUyMOxxI0HOqS-A6WcrX): [APS 1](https://drive.google.com/file/d/1ySxhpJGtT_i45LVt6rmCyPm4as_j-AGd/view), [APS 2](https://drive.google.com/file/d/1U7MU8XEP8TpJX-USRnuendSX1Lq32aG5/view), [portfolio 1](https://drive.google.com/file/d/1CHT5jnsy0oCL9nHdqC4-03LD2kpSApUX/view), [portfolio 2](https://drive.google.com/file/d/1vtngLVCCVMX79IJt6ZXSSkfv40gaW9wU/view) | Visually inspected four boards once after deduplication. They use distinct palettes and typography in a repeated presentation layout. | Separate Applied Policy Systems and portfolio identities, not JAWN application directions. Personal portfolio details are intentionally excluded. |
| [Current JAWN brand package](https://drive.google.com/drive/folders/1sHX-87eefuh1zkBLpz2C_hEOg9NU02xV): [manifest](https://drive.google.com/file/d/1_Izsiiq9wd4rqDTzyimwklkQGSsD5ueP/view), [ZIP](https://drive.google.com/file/d/1DakaAR4HIcgLSuwMJ4fycwRhqDxkyn2t/view) | Compared the Drive package with the local 60-file proposal: 55 files matched byte-for-byte; the five differences were documentation or identity/source metadata, while visual assets were unchanged. | No new graphical specimen or approved choice. The package remains proposed and unapplied. |

### Outside research: practical service-pattern suggestions

These are functional ideas for owner review, not a new palette, selected
direction, legal interpretation, or implementation authorization. The sources
are public service guidance and bounded program evidence; none establishes
what JAWN's agencies are legally allowed to share or promise.

| Suggestion to prototype | Evidence and practical boundary |
| --- | --- |
| **Route people by the help they need before starting a long form.** Use short, plain-language questions to direct a person to the right benefit, tax-help, or follow-up task; explain the route and preserve the program and jurisdiction boundaries. | USAGov reports that user testing led it to replace an open, multi-panel benefit finder with a sequential, multi-page flow and clearer yes/no questions. VA's benefit-application guidance separates eligibility, how to apply, application, and after-submission information, and its sub-task pattern is intended to prevent a person from taking the wrong path. [USAGov](https://www.usa.gov/blog/2024/01/designing-with-empathy), [VA benefit navigation](https://design.va.gov/patterns/help-users-to/navigate-benefit-applications), [VA sub-task routing](https://design.va.gov/patterns/help-users-to/complete-a-sub-task). |
| **Let people submit what is ready and return with missing proof.** Provide a document checklist with examples, mobile-camera upload, per-file confirmation and a clear alternate submission route. Reuse a document across programs only when the governing authority, agency rules, and the person's permissions allow it. | VA's deployed related-forms pattern says not to block a primary submission solely because later evidence is missing, and to mark required versus optional follow-up. The Code for America Benefits Playbook recommends mobile-first upload and confirmation; its reported 85% mobile figure describes one Louisiana pilot, not every program. [VA related forms](https://design.va.gov/patterns/help-users-to/navigate-multiple-related-forms), [Benefits Playbook](https://digitalgovernmenthub.org/wp-content/uploads/2024/11/benefits-playbook-2024.pdf). |
| **Give every submission a usable receipt and next step.** Show the submitted answers, date, what arrived, what remains, and the next action; include an expected response time only when the responsible service can support it. Make clear that receipt is not approval or a human determination. | USWDS recommends a complete response recap, print/PDF options, and clear information about the form, required information, privacy, time, and save/resume. This fits JAWN's existing distinction between submission, human decision, and authority acceptance. [USWDS keep a record](https://designsystem.digital.gov/patterns/complete-a-complex-form/keep-a-record), [USWDS establish trust](https://designsystem.digital.gov/patterns/complete-a-complex-form/establish-trust). |
| **Design a recovery path for identity checks and document failures.** Explain why a check is needed before it begins, support accessible alternatives where the agency provides them, and expose a human help route when self-service fails. Test these steps with disabled users and people using phones. | The IRS's 2024 Direct File after-action report records both positive reports about ease and trust and specific difficulty with photo identity checks, including a blind taxpayer's difficulty taking the required images. GAO's review also identifies customer-support staffing as a service risk during expansion. These are historical findings from a bounded service, not a JAWN performance estimate. [IRS after-action report](https://www.irs.gov/pub/irs-pdf/p5969.pdf), [GAO review](https://www.gao.gov/products/gao-25-106933). |
| **Judge prototypes by task results, not palette preference.** Compare the same realistic service journeys on phone and desktop, and track completion, save/return recovery, upload failures, repeat requests for evidence, support handoffs, and staff rework. | USWDS calls for progressive disclosure, small meaningful question groups, mobile use, and actionable error recovery. Federal public-benefit customer-experience material also treats burden, drop-off, timeliness, trust, and multiple service channels as outcomes. Its proposed service targets are aspirations, not promises JAWN should publish without operational evidence. [USWDS progress easily](https://designsystem.digital.gov/patterns/complete-a-complex-form/progress-easily), [Federal benefits experience practices](https://assets.performance.gov/cx/files/life-experiences/2024/ffs/FFS_Best_Practices.pdf). |

The concrete flow worth testing is: find the right service, start the
application, add remaining proof, then return to a receipt and next step. This
does not combine unrelated programs into one form or authorize cross-agency
data reuse. It is a workflow proposal only; no identity or implementation was
selected.

### Existing product flows and buildable opportunities

The current application already supports separate program cases, applicant
filing receipts, staff information requests, and a separate renewal/change
workflow with resumable drafts, test-only evidence uploads, staff review, and
correction/resubmission. These are existing capabilities, not missing features
to suggest again. Real renewal evidence uploads remain blocked until approved
retention, consent, storage, and cleanup controls are in place.

One concrete human-centered gap is the return path for renewal or change reports:
staff enter a note when returning a report for more information, but the server
removes that staff-only note from the applicant view. The resident screen then
shows only “Staff asked for more information. Update this draft and submit it
again for review.” File-level review notes can appear, but they do not replace a
clear request for what to do next. Relevant current code: `src/programs/programCaseRenewals.js`,
`public/program-case-renewals.js`, and `tests/programCaseRenewals.test.js`.

**Build suggestion, not implemented:** add a separate, applicant-visible request
with specific actions and any source-backed due date, while keeping internal
staff notes private. Connect it to the existing draft, evidence, and
resubmission steps, preserve the audit/history, and keep real-document handling
behind the existing retention and consent gates.

A second opportunity is to let a resident respond to a general program-case
information request with the relevant evidence, not only a text note. The
current response control is text-only in `public/program-case-lifecycle.js`;
its server route and `src/programs/programCaseLifecycle.js` persist a note.
This is separate from the renewal/change evidence-upload flow. Any such upload
should remain program-specific and disabled for real documents until its
retention, consent, and storage rules are approved.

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
The additions above are research references and proposals only. No external
copy was created, and no design direction was selected or applied.
