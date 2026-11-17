---
name: Development account access
description: Why synthetic staff use owner-issued Clerk codes rather than disabling device verification.
---

Use real Clerk development identities and ordinary agency database permissions for
synthetic staff. Preserve the existing platform owner; do not issue development
credentials for that identity.

**Why:** Clerk's new-device verification cannot deliver email to invented addresses.
The chosen solution is Clerk's supported short-lived sign-in tickets, issued through
the authenticated platform-owner interface—not weaker real-user authentication,
public credentials, fake sessions or separate authenticated demonstration screens.

**How to apply:** Keep fresh-code generation self-service in the owner interface,
including after expiry, with a manual-copy fallback. Codes must stay out of URLs,
storage and audit payloads. Development account activity still uses the normal
isolated stores, permissions and workflows. Do not assume an account descriptor
or generated dataset constitutes a usable provisioned identity.

In the shared preview, agency selection is bound to the current Clerk subject.
After signing in or switching identities, select the agency again if the workspace
shows the agency chooser. That routing context never grants agency permissions.

**Why:** A selection made while signed out is stored for the anonymous subject and
is intentionally rejected after a Clerk identity change.

**How to apply:** Resident and staff browser checks should sign in first, then
select the agency. Keep subject binding strict; do not treat the preview cookie as
an authorization grant.
