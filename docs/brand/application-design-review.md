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
