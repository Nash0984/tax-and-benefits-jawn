# Public page resident revision brief

Recorded: 2026-11-19.

## Purpose and status

Scope a future revision of the public landing page around residents' needs.
This brief responds to the owner decision that the current page is not an
accepted baseline. It does not change the page, approve a new visual direction,
or authorize implementation.

Recommendations below are proposals for review, not approved design choices.
The current public page remains the working entry point while this scope is
considered. The recorded government-service criteria in
[Application design review](application-design-review-2026-11-20.md) remain the review
standard; the current routes and workflows are described in
[Navigation and casework](../engineering/navigation-and-casework.md).

## Resident tasks and decision points

| Priority | Resident task | Current entry and evidenced handoff | Where someone may be unsure |
| --- | --- | --- | --- |
| P0 | Find programs or local services | “Explore programs” opens `/programs/`. The directory supports search and jurisdiction/category filters; a listing identifies its authority and official next step. | A program-family card is only a category guide, not an eligibility check or application. Residents may mistake broad coverage for a locally available program or be unsure which listing is actionable. |
| P0 | Return to an application or case | “View your applications” opens `/resident`. The maintained route guidance describes an existing resident account and explicit, one-time proof to link individual cases. | The landing page also offers a case-code route. It does not explain which route to choose, whether a resident account is needed, or what linking a case does. An account alone does not link every case. |
| P0 | Continue with an agency-issued case code | “Continue with a case code” opens `/program-cases.html?applicant=1`; the public page says to use the issuing agency. | Residents may not have the code or know which agency issued it. The relationship between the case-code route, resident sign-in, and agency selection is not explained at the point of choice. |
| P1 | Provide information for a SNAP income review | “Go to SNAP income review” opens `/apply.html`; the page presents this as a specific income-review workflow. | A general benefits visitor may not know this is SNAP-specific rather than a way to apply for any listed program. The landing page does not establish the authority, jurisdiction, submission state, or what response to expect; those claims must be checked at the destination before copy promises them. |
| P1 | Choose an agency or service area | The agency route asks for an agency and a destination, with resident, case-code, SNAP, partner, and staff destinations. Public directory browsing is also available without an agency. | Residents may think agency selection is required to browse, or may not know whether they should choose an agency named in an access message or use the public directory. The destination list mixes resident tasks with partner and staff access. |
| P1 | Understand what happens after acting | The directory points to official next steps; the maintained casework map describes save/resume, information requests, notices, human determinations, and filing/receipt distinctions for resident workflows. | The landing page promises understanding of “what happens next” but does not distinguish information lookup, an in-app case action, a staff decision, an official handoff, or an authority receipt. Do not imply deadlines, eligibility, filing, or receipt without route-specific evidence. |

## Proposed revision goals

These priorities describe what a later revision should accomplish. They do not
select a layout, wording, colors, logo, or brand mode.

### P0 — Make the resident's first choice clear

- Give residents a clear way to start with public program discovery and a
  separate way to return to an existing case.
- Explain the difference between an account-linked application and an
  agency-issued case code before residents leave the landing page.
- Keep agency selection optional for public discovery. Explain when a resident
  should use the agency named in an access message.
- Preserve the distinction between a catalog, an application workflow, and an
  official source or authority handoff.

### P1 — Set accurate expectations for each handoff

- Identify the program and jurisdiction scope before presenting a
  program-specific action, especially the SNAP income-review route.
- Explain what the linked destination can do and what event counts as completion
  only after checking its live behavior.
- Distinguish resident actions, agency decisions, official-source instructions,
  and actual filing or receipt. Never promise eligibility, an official filing,
  a deadline, or an agency response based only on the landing-page link.
- Keep partner and staff access identifiable but secondary to resident tasks;
  do not combine their access or permissions with resident routes.

### P2 — Verify the complete public journey

- Check the actual destination and return path for each resident choice,
  including loading, unavailable-agency, missing-code, and sign-in states.
- Review at mobile, tablet, and desktop sizes; test keyboard operation,
  accessible names, focus order, status announcements, and WCAG 2.2 AA criteria.
  USWDS use alone is not accessibility certification.
- Use plain language and test whether residents can identify their next step
  without knowing internal role or program terminology.
- Review the public home page together with the directory and destination
  screens; a landing-page-only check is not evidence that a task can be completed.

## Decisions still needed

1. **Primary resident action:** Should the public page lead with discovering
   services, returning to an existing case, or offer both at equal priority?
2. **Case access explanation:** Which terms and decision aid should distinguish
   resident-account sign-in and case linking from an agency-issued code?
3. **SNAP route prominence:** Should the SNAP income-review route remain on the
   general landing page, and if so, for which audience and jurisdiction?
4. **Agency chooser role:** Should the mixed-destination agency selector remain
   on the public page, or should resident discovery and protected-role entry be
   presented separately?
5. **Support and language access:** Which verified help/contact path and
   language-access expectations should residents be offered? Do not invent
   contact channels, translations, or service commitments.
6. **Success evidence:** Which resident research or task-completion checks will
   be used to approve the revision? No user-research results are included in
   this brief.

These are unresolved scope or owner decisions, not assumptions for an
implementation to make silently. Government policy, eligibility rules,
deadlines, and official submission behavior must be verified against the
applicable program and jurisdiction sources rather than decided by design copy.

## Constraints and approval boundary

- The public landing page is not an accepted baseline; the owner requested a
  separately scoped revision.
- Keep the existing public entry reachable while scoping the revision.
- Do not apply a brand direction, change the page, or infer production
  readiness from the previous entry audit.
- Retain explicit jurisdiction context, agency/program boundaries, accessible
  interactions, plain language, and the separation between recommendations and
  authorized human decisions.
- Treat this brief as recommendations only. A separate owner decision is
  required before page implementation or brand application.

## Evidence reviewed

- [`public/home.html`](../../public/home.html) — current resident, agency,
  partner, and staff entry choices.
- [`public/home.js`](../../public/home.js) — agency chooser behavior,
  jurisdiction context, and failure messaging.
- [`public/programs/index.html`](../../public/programs/index.html) and
  [`public/programs/programs.js`](../../public/programs/programs.js) — directory
  scope, filters, listing distinctions, and stated limits.
- [`docs/engineering/navigation-and-casework.md`](../engineering/navigation-and-casework.md)
  — resident account, case-code, application, and case lifecycle contracts.
- [`docs/engineering/design-and-entry-audit.md`](../engineering/design-and-entry-audit.md)
  — current entry observations and limits of the existing verification.
- [`docs/brand/application-design-review-2026-11-20.md`](application-design-review-2026-11-20.md) —
  recorded review criteria and owner decision that revision is needed.
