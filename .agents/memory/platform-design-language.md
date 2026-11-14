---
name: Platform design language
description: One verified design language across public and protected screens, with jurisdiction-aware white-label discovery.
---

One visual design language must apply to all screens: public entry, directory, applicants, partners, sign-in/setup/recovery, staff, agency administration and platform ownership. An owner/staff comparison alone does not satisfy this requirement.

**Why:** The owner identified visible inconsistencies despite passing repository standards and repeatedly required inspection and side-by-side evidence across multiple actual screens.

**How to apply:** Reuse shared visual primitives and theme tokens, check rendered screens at multiple widths, and test computed styles where consistency is contractual. Inspect the captures yourself and show comparisons when reporting consistency. Neither a single screenshot nor automated file checks prove a coherent design.

User-facing proof of signed-in screens must come from the running application with actual authentication and assigned roles, not authenticated fixture servers.

**Why:** The owner explicitly rejected synthetic authenticated captures as evidence of how the application appears after real sign-in.

**How to apply:** Keep isolated fixtures for regression testing, but distinguish them from live verification. Obtain authorization for a real review session, preserve authentication, and do not claim the signed-in review is complete without it. Synthetic development records remain appropriate.

Public experiences must use configured white-label branding and an explicit jurisdiction context, not a separate product-branded experience or an assumed default state.

**Why:** The owner extended the same white-label requirement to public pages and identified jurisdiction as the appropriate public-facing context.

**How to apply:** Distinguish the branding/security tenant from the jurisdiction being explored. Preserve federal, state and local program distinctions.

Deliberate cross-jurisdiction discovery is allowed for helpers and border-area users, using the existing catalog and filters rather than adding new user/program/tenant types.

**Why:** The owner clarified this after initially preferring fixed-jurisdiction discovery; browsing another area must not change record access or share data.

**How to apply:** Start with available validated context, allow an explicit discovery change, and leave protected applications, permissions and agency isolation unchanged.
