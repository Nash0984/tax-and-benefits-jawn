---
name: Browser verification availability
description: A fallback when the documented testing callback and actual runtime capabilities differ.
---

Check actual browser-testing capability before relying on the documented testing subagent.

**Why:** On 2026-11-10, the available testing skill described a testing-kind subagent, but the callback rejected that kind. The installed Chromium browser and its DevTools protocol still supported interactive authentication and upload verification without installing dependencies.

**How to apply:** Recheck capability in future sessions rather than assuming the callback remains unavailable. If it is rejected, use the installed browser with isolated test profiles and synthetic accounts. Do not bypass application authentication or change real staff credentials for screenshots.

Keep isolated UI-fixture results separate from identity-provider verification. A fixture that supplies the verified-identity boundary can validate the actual staff UI and agency authorization, but cannot establish that real Clerk sign-in, cookie refresh, or account recovery works.

**Why:** The browser-testing callback is not always available, so local fixture coverage may be the only safe automated option without changing existing accounts.

**How to apply:** Keep fixture authentication inside optional test scripts and isolated stores, never in production routes. State explicitly which identity-provider behavior was not verified; do not treat synthetic fixture success as a live sign-in check.

When the change is in an already-signed-in staff screen rather than in sign-in itself, an isolated local-mode server can create the real staff session before browser navigation.

**Why:** This verifies the screen and server's access decisions without fabricating an identity or relying on an unrelated sign-in-page transition.

**How to apply:** Sign in through the isolated server's unmodified local login endpoint and give Chromium the server-issued cookie. Open the actual staff page and check the resulting writes and authorization in the same synthetic store. This does not verify Clerk login or the login form.

Verify continuous role-to-role journeys, not only individually rendered screens or catalog counts.

**Why:** Correct API inventories and isolated page checks can coexist with broken source selection or transitions between editable staff inputs and bound policy values.

**How to apply:** Exercise actual source selection, sign-in handoff, editing, binding and review in the browser when changing these contracts. Preserve the working unbound workflow while testing the governed one.

Mobile overflow checks must compare against the requested device width, not only the browser's reported inner width. Wait for asynchronous content before capturing evidence.

**Why:** Mobile Chromium can expand its layout viewport and shrink the whole page to fit an oversized child. Comparing document width to that expanded inner width falsely passes unreadable layouts. Capturing the first heading can likewise capture a loading screen rather than the requested workflow.

**How to apply:** Assert the configured width and rendered content width agree, inspect the actual captures, and wait for meaningful ready-state controls. Keep horizontal scrolling local to intentional navigation or table containers.

Treat browser navigation and account changes as asynchronous transitions. A changed
URL or a loaded identity SDK alone does not establish that the destination view
has mounted or that responsive listeners have finished updating.

**Why:** Real-account checks exposed transient failures when the next action
started while account-change navigation or a viewport transition was still
settling. Arbitrary delays conceal these races rather than defining readiness.

**How to apply:** Wait for the destination's meaningful controls and identity
state together, and assert the exact active navigation URL. Distinguish
access-code sessions from identity-provider sessions when ending a journey;
signing out an already signed-out identity need not trigger a redirect.

For direct Chromium DevTools keyboard checks, supply `text: '\r'` on Enter
keydown when testing native button activation.

**Why:** A key and virtual key code alone did not emit the character event
Chromium used to click the focused button, even in a minimal HTML fixture.

**How to apply:** Reproduce a suspected keyboard failure with a plain native
button before changing the product's event handling.

Prefer bounded reuse to deleting browser-created program cases.

**Why:** The real-development check runs against persistent agency stores with
retained evidence and a hash-chained audit log. Synthetic test ownership is not
permission to weaken those retention rules, and older generated records lack
enough provenance for automatic adoption or deletion.

**How to apply:** Establish ownership atomically at creation, verify it before
reuse, and resume interrupted work without resetting history. Leave older
unregistered records to normal agency retention procedures. Choose readiness
controls from the retained workflow state: creation forms can be absent after
an interrupted run has already created an outstanding request. Exercise that
interruption explicitly, not just two successful complete runs.

For native disclosures, exercise keyboard activation rather than replacing it
with a JavaScript click. Chromium DevTools key dispatch may need the Enter
character on key-down for the native default action.

**Why:** Focus and key delivery alone can succeed without triggering the
browser's disclosure activation, giving a false keyboard failure.

**How to apply:** Assert focus, send the complete key event, and check that the
details element actually opens and exposes its controls.
