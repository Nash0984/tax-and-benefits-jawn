---
name: Platform design language
description: One design language, a multi-product JAWN family, and optional white-label identity across public and protected screens.
---

## JAWN family and optional product branding

Keep commercially plausible brand alternatives visible even when they differ
from the recommendation. Historical work informs but does not automatically
supersede the current proposal. Maintain complete, dated, version-identifiable
review packages across the destinations used for this work.

**Why:** The owner explicitly wants to see alternative directions and avoid
disconnected, undated snapshots across connected design services.

**How to apply:** Label source, release, approval state and rendering limits;
link tool-specific summaries to the same complete portable package. Do not
silently discard a direction, change the approved name or claim unverified sync.

For Miro evidence, verify actual HTML body counts, not merely returned widget
counts: parent/frame reads can provide text-only stubs, and larger explicit
reads can include bodies for only part of the request.

**Why:** Historical-design retrieval returned successful responses with missing
embedded source bodies; those are not complete design reads.

**How to apply:** Request named widget IDs in bounded batches, count nonempty
bodies, preserve source identities and distinguish a rendered specimen from
an exhaustive historical component audit.

Miro's native documents reject GFM pipe tables and Markdown images. Use nested
native tables for table data and board images for artwork; fenced code maps to
native code widgets. Read back successful and security-blocked writes before
retrying, because a blocked response does not mean that creation failed.

**Why:** A short native release index was created despite its blocked response;
the larger unchanged Markdown documents were rejected due to their tables.

**How to apply:** Load the document and table dialect instructions, preserve all
cells/source identities while adapting formats, and update returned IDs rather
than repeatedly creating copies.

Geographic specificity is a product strength. Do not describe JAWN as operating
“without geographic limits” in a way that erases jurisdiction rules, agency
boundaries or local workflows. Reuse existing domain knowledge and development
across prospective buyers rather than assuming each deployment starts over.

**Why:** The owner corrected this framing in the kit and explained the risk of
building highly specific software before knowing whether an agency will buy it.

**How to apply:** Pair national adaptability with explicit local scope in brand
copy and architecture. Consult Google Drive's foundational-context materials for
name-origin research, as the owner directed; do not invent or publish private
personal motivation without approved wording.

JAWN is the Joint Access Welfare Network umbrella for multiple named products,
not a single product name or a closed list of two products. Full white-label
presentation may replace both the umbrella and displayed product names; JAWN
attribution is optional, alongside family-branded and co-branded modes.

**Why:** The owner explicitly clarified the product-family architecture and
rejected white-label treatment limited to colors or an agency logo. They also
want the brand's origin and meaning, not merely its appearance, considered.

**How to apply:** Preserve stable product, program and permission identities
under display-name changes. Include when-to-use guidance for each identity and
customer mode. Study civic institutions for the values their choices express,
without copying identities or claiming unverified partnerships. Personal origin
narratives require approval before becoming shareable brand copy.

One visual design language must apply to all screens: public entry, directory, applicants, partners, sign-in/setup/recovery, staff, agency administration and platform ownership. An owner/staff comparison alone does not satisfy this requirement.

**Why:** The owner identified visible inconsistencies despite passing repository standards and repeatedly required inspection and side-by-side evidence across multiple actual screens.

**How to apply:** Reuse shared visual primitives and theme tokens, check rendered screens at multiple widths, and test computed styles where consistency is contractual. Inspect the captures yourself and show comparisons when reporting consistency. Neither a single screenshot nor automated file checks prove a coherent design.

Use common, task-specific names consistently across the entire platform. Do not
call user-facing areas “workspaces.”

**Why:** The user repeatedly rejected “workspace” as vague marketing jargon and
explicitly required common, understandable naming across the whole platform.

**How to apply:** Name resident pages “Your applications” or “Your account,”
agency entry “Agency services,” staff functionality “Staff tools,” support
“Support tools,” and owner agency management “Agency access.” Use the specific
task name where possible. Keep technical identifiers stable; do not leak them
back into visible labels or accessibility names.

Use official USWDS components and tokens as the shared foundation across the application, while preserving agency branding and specialized workflows.

**Why:** The owner explicitly approved official USWDS adoption rather than a custom visual approximation. Familiar styling or passing responsive tests alone did not establish the requested alignment.

**How to apply:** Follow current official component guidance and retain upstream notices. Preserve accessible native or third-party controls when a direct replacement would break their behavior, and identify those exceptions. USWDS adoption is not certification of accessibility, usability, or regulatory compliance.

User-facing proof of signed-in screens must come from the running application with actual authentication and assigned roles, not authenticated fixture servers.

**Why:** The owner explicitly rejected synthetic authenticated captures as evidence of how the application appears after real sign-in.

**How to apply:** Keep isolated fixtures for regression testing, but distinguish them from live verification. Obtain authorization for a real review session, preserve authentication, and do not claim the signed-in review is complete without it. Synthetic development records remain appropriate.

Public experiences must use configured white-label branding and an explicit jurisdiction context, not a separate product-branded experience or an assumed default state.

**Why:** The owner extended the same white-label requirement to public pages and identified jurisdiction as the appropriate public-facing context.

**How to apply:** Distinguish the branding/security tenant from the jurisdiction being explored. Preserve federal, state and local program distinctions.

Do not call records, accounts, workspaces or interactions “synthetic” in user-facing copy.
Use ordinary workflow labels and concise test notices only where they explain a real limitation.
Internal provenance markers, stable identifiers and safety gates must remain intact.

**Why:** The owner explicitly rejected this terminology in the visible experience.

**How to apply:** Check headings, banners, accessible labels, agency display names, consent text
and service-returned messages. Keep truthful notices about disabled live delivery and unapproved
real-document retention; a wording change is not permission to enable live processing.

Do not use “workspace” or “development workspace” as a user-facing product concept.
Name the real task or service: agency, application, case management, staff portal,
partner portal, contact center, or policy administration, as appropriate.

**Why:** The owner said “workspace” is unfamiliar and asked for real-world terminology used by benefits software.

**How to apply:** Apply this to navigation, headings, loading/error messages, sign-in, invitations and notices.
Describe limits directly (for example “Use test documents only” or “No messages will be sent”).
Existing internal identifiers and route names need not be renamed.

Treat experience modernization as an end-to-end task-flow requirement, not a
terminology pass or a set of role/agency dropdowns. Cover residents, helpers and
partners, operational staff and supervisors, agency policy/administration, and
platform operations without reducing the product family to a handful of labels.

**Why:** The owner repeated the request for a fresh look across the product and
explicitly said renamed portals and dropdowns do not meet modern expectations.

**How to apply:** Map actual jobs, next actions, status, handoffs and return paths.
Verify the connected workflows and all-screen presentation, not only entry-page
copy. Reuse existing portfolio evidence before claiming a capability is absent.

Deliberate cross-jurisdiction discovery is allowed for helpers and border-area users, using the existing catalog and filters rather than adding new user/program/tenant types.

**Why:** The owner clarified this after initially preferring fixed-jurisdiction discovery; browsing another area must not change record access or share data.

**How to apply:** Start with available validated context, allow an explicit discovery change, and leave protected applications, permissions and agency isolation unchanged.

Verify public entry through the running authentication gateway, not only the
underlying application router.

**Why:** An anonymous homepage passed isolated route tests while the outer
authentication gateway still replaced it with the workspace selector.

**How to apply:** Exercise the actual preview URL anonymously, then check agency
selection and sign-in destinations in a real browser without weakening auth.

Do not infer whole-product or production readiness from a passing test slice,
standards scan or a single screenshot. Verify critical user journeys with real
authentication and the intended role boundaries, inspect the resulting screens,
and state exactly what remains unverified. Unresolved high-severity dependency
findings block a positive production-readiness judgment.

**Why:** The owner explicitly corrected a readiness assessment that treated
successful focused checks as a sufficient industry-standard bar.

**How to apply:** Use the review-before-shipping gate, exercise each critical
role transition in the running application, and report feature-level completion
separately from whole-product and release readiness. Respect an explicit no-go
decision; do not make a major runtime-library change without approval.

Keep the current redesign as a starting point, subject to government-service
usability scrutiny rather than treating visual approval as product acceptance.
Treat the scope as whole human-centered design: workflows and outcomes as well
as visual identity, not a single screen or design component. Use research and
references to move toward working product features rather than endless design
albums and reports.

**Why:** The owner said the redesign is acceptable but needs scrutiny for govtech,
then clarified that the scope is design, workflow and human-centered design, and
that work should move toward actual product construction rather than accumulating
reference albums and reports.

**How to apply:** Evaluate task completion, administrative burden, accessibility,
plain language, jurisdiction clarity, and role-specific navigation against
official USWDS guidance and comparable public-service journeys. Preserve
capabilities and distinguish visual preference from verified usability. When
design work is requested, search beyond styles and guides: inspect relevant
components, artifacts, workflows, role handoffs, interaction states, and current
executable behavior. Suggest concrete product improvements as well as visual
directions. Use comparisons to unblock buildable app journeys; do not treat
additional reports as the product outcome. Preserve any explicit owner-approval
boundary before selecting or applying a visual direction.

Before describing, redesigning, or consolidating report and design artifacts,
inventory the whole repository by path, trace generated files to their sources,
and compare screenshot coverage with the current route manifest. Distinguish a
complete path inventory from a complete content or visual review; preserve the
separation between live screens, prototypes, historical references, generated
outputs, owner-provided assets, installed tools, and data/cache folders. This
project intentionally excludes `generated-artifacts/` from Git and deployment
while using it for review captures and reports; ignored status is not evidence
that an output is irrelevant or outside the task.

**Why:** A repository-wide review found stale generated galleries, missing
current-route captures, and multiple report generators alongside one-off HTML.
Filename searches alone had obscured both the existing product research and the
limits of its visual evidence. The repository policy explicitly reserves the
generated-artifacts folder for reproducible captures and reports.

**How to apply:** Reuse existing research and provenance records first. Inspect
grouped visual evidence, identify routes and widths it does not cover, and state
what was not opened. Do not infer product-brand approval from a report mockup
or generated output, or dismiss an output because Git ignores it.
