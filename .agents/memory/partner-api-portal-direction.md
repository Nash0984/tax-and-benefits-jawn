---
name: Partner API portal direction
description: Product expectation for the community partner API portal.
---

The user wants the community partner API portal to offer genuinely modern, advanced functionality within the full Safety-Net OS, not a detached demo.

**Why:** Broad quality goals do not specify every behavior, but neither do they invalidate concrete workflow requirements and approvals the owner has subsequently supplied.

**How to apply:** Use the current accepted task and explicit owner decisions to identify approved work. Do not assume priorities remain undefined or ask the owner to approve the same work again. Use the chat question tool for a genuinely unresolved material assumption, policy change, or permission expansion. Keep partner data permissions, consent, and auditable access intact.

The owner clarified that evidence verification is one broad service, not an income-only feature. Internal casework and the community partner portal are distinct channels around that service; partner evidence can cover income, exemptions, participation, documents, ABAWD needs, and other support. The external IEE exchange is a separate optional integration. White-label configuration must let each agency enable any one of these capabilities or a combination without conflating the service, channel, or destination. The platform owner retains the ability to configure or revoke agency module grants at any time; an agency administrator configures only the capabilities currently granted to that agency.

**Why:** The product must support agencies with different operating models while retaining one coherent evidence and casework model.

**How to apply:** Keep the shared evidence service separate from staff/applicant and partner interfaces, and keep external IEE connectors behind their own agency configuration. Do not require one channel or external connector just to use the others.

Partner staff use individual Clerk accounts linked to an agency-approved partner organization. The organization's signing key is a separate control for verifying submitted evidence; it does not replace the staff member's identity or access authorization.

**Why:** The owner explicitly approved individual partner accounts and clarified that the organization's key must not be the only control.

**How to apply:** Human portal submissions require a signed-in account, active organization membership, and a valid organization signature. Keep the separate machine/API path organization-signed and do not treat that signature as a human login.
