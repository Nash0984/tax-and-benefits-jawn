---
name: Communications product direction
description: White-label multichannel ambition and the distinction between product scope and agency approval.
---

The user described the product direction as “Whitelabel, email text chat phone and mail contact and contact center functionality.” Real channel connections are an expected end state; live sending may remain disabled. The user is open to using open-source or existing-repository contact-center code.

**Why:** The intended product is broader than a single code-delivery channel. The user explicitly corrected an agency-first development sequence: “We have to build before the pilot agency is selected. That is part of the reason we want it as a White label system.” They later clarified that real email, SMS, phone, and mail connections are expected, while live sending can stay disabled. Verification, consent, and retention still need approval, and no specific open-source repositories have been identified.

**How to apply:** Build agency-configurable functionality before selecting a pilot. Keep live sends disabled by default and gate real contact collection, provider-connected tests, and any real messaging on approval. When reusing an open-source or other-repository contact-center component, identify the exact source and review its license, security, and deployment fit before integrating it.
