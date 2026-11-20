---
name: Communications product direction
description: White-label multichannel ambition and the distinction between product scope and agency approval.
---

The user wants a white-label, multichannel contact center—not a phone-only feature—covering email, text/SMS, chat, voice/phone, and postal mail, with in-app or push channels included where existing code supports them. Real channel connections are an expected end state; live sending may remain disabled. The user wants existing code and Replit/GitHub connections inventoried before evaluating outside providers, and explicitly authorizes reuse of their own repositories.

**Why:** The user explicitly corrected the conflation: “The code is also real and not synthetic.”

**How to apply:** In capability reports, distinguish real implementation, synthetic fixtures/test records, simulated workflow state, provider runtime connection, and tenant/legal authorization. Never call the software implementation synthetic merely because test data is synthetic or a live feature is currently disabled.

**Why:** The intended product is broader than a single code-delivery channel. The user explicitly corrected an agency-first development sequence: “We have to build before the pilot agency is selected. That is part of the reason we want it as a White label system.” They later clarified that real email, SMS, phone, chat, and mail connections are expected, while live sending can stay disabled. The user identified their repositories as owner-developed and reusable, and asked that existing code and connections be explained before outside candidates are considered. Provider approval, consent, retention, sender identity, and operations approval are separate concerns; agency scripts require their own approval.

**How to apply:** Build agency-configurable functionality before selecting a pilot. Start provider decisions from existing inventories of code, integrations, and per-channel live/synthetic status; refresh only the relevant missing or changed evidence. Keep live sends disabled by default and gate real contact collection, provider-connected tests, and any real messaging on approval. When evaluating `jawnarch`, inspect both its call-center screens and underlying API/service wiring; do not infer readiness from package dependencies or UI routes alone. Assess current storage, authentication, and service boundaries before adapting code rather than assuming that the recipient platform is a smaller or less capable product. Keep unapproved scripts visibly draft and synthetic callback reminders within the support-record retention window.

The product is white-label: there is no single agency policy to apply globally. Each agency must configure its own consent, retention, sender/caller identity, and operations approval before using a live channel. Contact-center provider selection is distinct from services already approved for other workflows such as staff invitations. Determine current selections from recorded owner decisions and configuration; do not treat Telnyx as the final choice merely because an adapter exists, or ask the owner to reapprove an already settled selection.

**Why:** A shared vendor account or platform default must not imply that every tenant has the same lawful purpose, notice, retention schedule, identity, or operational sign-off.

**How to apply:** Model provider credentials and connection state separately from agency-specific channel approvals. Default each agency to disabled and require its own recorded approvals; do not block building reusable functionality while a pilot agency is unselected.

Provider connection status must be distinct from delivery capability. Show a provider as API-verified only after an authenticated, read-only check succeeds; if a restricted key cannot use that check, report it as configured but unverified rather than disconnected. Keep all live delivery and call recording disabled independently of connection status.

**Why:** A provider can be configured without having permissions for a read-only account endpoint, and a successful API connection is not agency approval to contact real people.

**How to apply:** Keep probes server-side, bounded, and free of recipient data. Never use a test send or call as a health check, and do not let a successful probe bypass consent, retention, sender-identity, or operations gates.

Resend's `sending_access` permission cannot read domain records, even when the key is restricted to the domain being checked. Resend's connected MCP account and the application's configured key also need not belong to the same account.

**Why:** An empty domain list from a connector or a forbidden domain read with a send-only key does not independently establish the application's sending-domain status.

**How to apply:** Verify the exact Resend domain and its sending capability through approved domain-read operations. Keep delivery keys domain-restricted, and do not silently upgrade a delivery key to gain access to verification.

When a communications provider requires account-wide access for an otherwise narrow readiness check, isolate that access outside the web app’s secret and runtime boundary.

**Why:** Splitting code into processes in the same workspace does not prevent a web app compromise from reaching workspace-wide credentials. A positive account probe also cannot establish authorization for a particular agency.

**How to apply:** Require agency-scoped verification over a separately authenticated interface. Treat provider revocation and verification outages as hard stops for new invitations, not as conditions for reusing an earlier success.

Inbound provider webhooks are a separate agency-scoped capability, not permission for outbound contact. Require fresh signature verification, exact-host routing plus an agency-owned destination allowlist, and event/message deduplication. Metadata-only receipt is the privacy-preserving default. Do not store raw webhook payloads or unnecessary sender/destination numbers. Any reply-content retention is a separately authorized workflow requiring an approved agency policy, encryption, limited staff access, expiry, and audited review; do not reinterpret the default as a permanent ban on an approved retained-reply capability. A delayed distinct event must not overwrite an earlier interaction.

**Why:** Provider events can contain case details and contact information, and shared provider accounts can serve multiple white-label agencies. Authentication alone does not establish which agency owns a destination or approve collection and retention.

**How to apply:** Leave inbound receipt off unless the agency has separately enabled it with a verified number binding and completed its collection, consent, retention, security, and operations review. Keep inbound receipt isolated from send/call operations and never treat the provider's agency claims as authorization.

**Guidance revision practice:** Only an independently approved agency revision is staff guidance. A pending or rejected revision must not displace the last approved version.

**Why:** Staff need a reviewable correction path without turning unreviewed text into policy or abruptly removing guidance that remains approved.

**How to apply:** Preserve numbered revisions, reviewer identity, jurisdictional source, and review date. Publish a replacement only after an authorized reviewer approves it; keep draft history administrator-only.
