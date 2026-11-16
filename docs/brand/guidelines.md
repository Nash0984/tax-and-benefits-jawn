# Identity, interaction and white-label contract

**Proposed.** This contract becomes authoritative only after owner approval.

## One family, appropriate context

- JAWN is the family, not a decorative acronym. Use **Tax & Benefits JAWN** and
  **QC JAWN** as established examples, not an exhaustive product list. Additional
  products may have approved names. Do not rename program rules as part of a
  visual rollout.
- Agency public and protected experiences share the same approved primitives.
  An agency's name, logo and jurisdiction lead its experience. Platform-owner
  controls identify platform scope explicitly and never masquerade as an agency.
- Full white-label mode may replace the umbrella AND displayed product names
  and omit JAWN attribution. Co-branding and “Powered by JAWN” are options, not
  compulsory marks. Required legal, privacy and service-provider disclosures
  remain accurate regardless of presentation.
- “Agency” is an organization; “jurisdiction” is the geographic/policy context.
  Do not show “tenant,” internal IDs or configuration jargon to public users.
- A shared development address needs one concise explanation: “Shared development
  address. Your selected agency controls which workspace opens. Records remain
  separate.” Never imply this selects permissions or authenticates a user.
- Keep synthetic-record disclosure visible but concise. Do not attach repeated
  warning essays to every usable action.
- No government seal, flag or official `.gov` banner without actual entitlement.
  USWDS usage alone does not authorize an official-government claim.

## Architecture

1. **USWDS system foundation:** upstream primitives and documented components.
2. **JAWN semantic tokens:** text, surface, action, border, focus and status roles.
3. **Product patterns:** tax, benefits and QC work; the same semantic meanings.
4. **Agency theme:** approved identity and bounded brand overrides.

Resolve a theme once, server-side for the authorized scope. Project the safe
resolved configuration to clients; do not let independent React contexts race
to rewrite competing CSS namespaces. Runtime agency records must reference a
versioned theme and permitted overrides, not duplicate the entire design kit.

Keep existing CSS aliases during migration. Do not copy sibling authentication,
authorization, database tables or unchecked branding routes wholesale.
Brand color does not define error/success, permissions, legal authority or proof.
Theme validation checks every actual foreground/background and focus pairing.
An unsafe new theme is not activated; retain the previous valid configuration
and show a useful configuration error.

## Typography, layout and accessibility

- 16px-equivalent body and input text; 14px-equivalent supporting text. Respect
  user font settings using rem values. Longer prose uses line-height at least
  1.5; default 1.6. Keep reading lines around 45–75 characters.
- Use a small hierarchy, sentence-case headings, one descriptive h1 per screen.
  Never replace plain task labels with slogans.
- Touch controls target at least 44×44 CSS pixels; this is a JAWN usability
  target, not a claim that WCAG AA mandates 44px in every case.
- Test 390px, 768px and 1280px plus 320 CSS-pixel reflow, 200% text zoom and
  400% page zoom. Data tables may use a labelled, keyboard-accessible scroll
  region when genuinely two-dimensional; ordinary forms must not overflow.
- Normal text contrast ≥4.5:1, large text ≥3:1; target 7:1 for principal reading
  text where practical. Control boundaries and focus indicators ≥3:1 against
  adjacent surfaces. Gold is an accent, not small white-on-gold text.
- Focus is visible and never hidden under sticky controls. Use a contrasting
  outer light ring on dark navigation surfaces rather than assuming the
  light-surface focus color works there.
- Include skip navigation, landmarks, explicit labels, error summaries linked
  to fields, correct autocomplete and meaningful accessible names.
- Preserve keyboard behavior, dialogs' focus return, Escape handling and
  selected/current states. Do not depend on hover, color or an icon alone.
- Respect reduced motion and forced colors. Support language expansion and
  right-to-left layouts; use logical CSS properties. State which scripts/fonts
  have actually been tested before claiming multilingual typographic coverage.
- Do not introduce a dark mode just for visual novelty. Existing alternate
  palettes remain evidence; a future dark theme needs its own complete tests.

## Human-centered work patterns

| Situation | Required pattern |
| --- | --- |
| Applicant resumes a task | Clear current step, saved state, what is needed and what happens next |
| Evidence is requested | Name the requested item, purpose, alternatives and actual deadline |
| Partner contributes evidence | Show organization, person/consent scope, program and submission receipt |
| Caseworker reviews a case | Task queue, relevant evidence, explanation, source/version and next action |
| Staff makes a determination | Distinguish recommendation from authorized human decision and save confirmation |
| Agency administrator manages access | Explain scope, role effect, confirmation and recoverable mistakes |
| Owner opens an agency | Search/select agency near the action; reason, scope and duration adjacent |
| Provider is configured | Distinguish saved preference, verified connection, agency approval and delivery result |
| Service fails | Say what failed, what was retained, and a safe next action; do not expose internals |
| Nothing is present | Explain what the list is, why it is empty if known, and a useful next step |

Use progressive disclosure for technical detail, not to hide essential actions.
Keep a single primary action within each task region. Long agency inventories
must not push the owner's entry action several phone screens below the heading.
Show pending, saved, failed and retry states accurately.

## Auditable AI and rules

Use separate visible labels for **AI-assisted draft**, **rules evaluation**,
**source/version**, and **staff decision**. Natural-language explanation is not
itself a solver proof; a citation alone is not evidence of an executed check.
Offer “View calculation and sources” with facts, effective dates, rule package,
solver outcome and the available audit record. Never present a decorative
“verified” mark as legal approval. UI design must preserve the real engine's
meaning, including unknown/unsupported results and human final authority.

## Voice in practice

| Context | Preferred example |
| --- | --- |
| Headline | Benefits and tax help, with a clear next step. |
| Welcome | Choose your agency to open the services available there. |
| Primary action | Continue application |
| Staff action | Review income evidence |
| Owner action | Open agency workspace |
| Error | We couldn't save your update. Your entries are still on this page. Try again. |
| Empty state | No evidence is waiting for review. New submissions will appear here. |

Use the error example only when the implementation actually preserves entries.
Say exactly what happened; never fabricate reassurance or a delivery receipt.
Preserve statutory program names and required notices, with plain-language
explanations alongside them. Test comprehension with actual users before
claiming the new design reduces administrative burden.

## Asset and rollout governance

Keep existing logos with provenance. Review wordmark, icon, monochrome and
agency co-brand lockups at small and large sizes before approving new exports.
Do not automatically replace an agency logo with JAWN or APS artwork.
Use original or licensed imagery; do not import unrelated proprietary font
libraries merely because a connected Drive can see them.

The kit's small JSON/Markdown/HTML sources and build logic are version-controlled.
Generated packages are reproducible and ignored. No Replit-only runtime SDK,
hardcoded preview address, remote font dependency or external design-service
availability is required by the kit. Service mirrors reference the same version
and status. Approval, retirement and migration must be explicit and reversible.

## Design-system governance and release gates

Keep one source of truth for each kind of decision:

1. **USWDS upstream settings and components** define the documented foundation.
2. **JAWN semantic tokens** define stable meanings such as action, focus, error,
   success and surface; raw palette values do not define those meanings.
3. **Product patterns** arrange the shared components for benefits, tax and QC.
4. **Agency overrides** change only allowlisted identity values and are resolved
   for the authorized scope. A brand change never changes a role, program rule,
   consent boundary, data owner or jurisdiction.

Review the same representative task in each proposed direction. Keep its
information, hierarchy, component behavior and task context fixed so the owner
can compare identity choices rather than unrelated layouts. A recommendation is
not approval; retain other credible directions until the owner decides.

| Gate | Applies when | Minimum evidence |
| --- | --- | --- |
| Proposal integrity | Preparing a review kit | Distinct options when requested; real token values; honest font and asset availability; no external or government endorsement implied |
| Responsive layout | Changing any user-facing screen | Real-browser review at 320, 390, 768 and 1280 CSS pixels; check navigation, reading order, clipping and touch targets |
| Accessibility and content | Changing interactive components or copy | Keyboard path and visible focus; semantic labels; contrast; text enlargement; reduced-motion and forced-color behavior; clear task, empty and error states |
| Theme safety | Adding or activating an agency theme | Validate every permitted foreground/background and focus pairing; reject unsafe overrides without replacing the last valid theme |
| Licensing and provenance | Adding or redistributing fonts, icons, imagery or code | Record source, version, license, notice and allowed use; do not ship an asset with unknown rights |
| Operational safety | Changing backend or production behavior | Apply safe structured diagnostics, correlation identifiers, health checks and non-leaking user errors; never log PII or secrets |
| Application rollout | Applying a design to the product | Exercise real public and authenticated role flows; compare multiple screens and widths; preserve authorization, agency isolation and existing capabilities; run applicable repository release checks |

The responsive and accessibility skills guide implementation and checks; they
do not certify conformance by themselves. The shipping review is a release gate
for an application change, not a declaration that this unapproved proposal is
ready to launch. Operational observability belongs to backend changes, not to a
color palette. A visual review artifact's browser checks are evidence about
that artifact only, not about the authenticated application.
