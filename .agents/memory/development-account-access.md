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
