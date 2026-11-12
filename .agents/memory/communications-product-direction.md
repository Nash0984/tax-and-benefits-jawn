---
name: Communications product direction
description: White-label multichannel ambition and the distinction between product scope and agency approval.
---

The user described the product direction as “Whitelabel, email text chat phone and mail contact and contact center functionality.” Real channel connections are an expected end state; live sending may remain disabled. The user is open to using open-source or existing-repository contact-center code.

**Why:** The intended product is broader than a single code-delivery channel. The user explicitly corrected an agency-first development sequence: “We have to build before the pilot agency is selected. That is part of the reason we want it as a White label system.” They later clarified that real email, SMS, phone, and mail connections are expected, while live sending can stay disabled. The user identified the owner-provided `jawnarch` repository as containing full contact-center functionality. Provider approval, consent, retention, sender identity, and operations approval remain separate. Synthetic support records expire after seven days, and agency-specific scripts remain unapproved until reviewed.

**How to apply:** Build agency-configurable functionality before selecting a pilot. Keep live sends disabled by default and gate real contact collection, provider-connected tests, and any real messaging on approval. When evaluating `jawnarch`, inspect both its call-center screens and underlying API/service wiring; do not infer readiness from package dependencies or UI routes alone. Its backend stack and database/auth boundaries may not fit this smaller SQLite application, so prefer a narrow adapter over a wholesale transplant. Keep unapproved scripts visibly draft and synthetic callback reminders within the support-record retention window.

Provider connection status must be distinct from delivery capability. Show a provider as API-verified only after an authenticated, read-only check succeeds; if a restricted key cannot use that check, report it as configured but unverified rather than disconnected. Keep all live delivery and call recording disabled independently of connection status.

**Why:** A provider can be configured without having permissions for a read-only account endpoint, and a successful API connection is not agency approval to contact real people.

**How to apply:** Keep probes server-side, bounded, and free of recipient data. Never use a test send or call as a health check, and do not let a successful probe bypass consent, retention, sender-identity, or operations gates.

**Guidance revision practice:** Only an independently approved agency revision is staff guidance. A pending or rejected revision must not displace the last approved version.

**Why:** Staff need a reviewable correction path without turning unreviewed text into policy or abruptly removing guidance that remains approved.

**How to apply:** Preserve numbered revisions, reviewer identity, jurisdictional source, and review date. Publish a replacement only after an authorized reviewer approves it; keep draft history administrator-only.
