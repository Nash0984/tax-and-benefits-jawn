---
name: Live code and project boundaries
description: Keep current source-code evidence and sibling-project capabilities separate in reports and reuse proposals.
---

Use current source code as the authority for capability status. Older memory, reports, design artifacts, and connected-service documents are discovery leads, not proof of the live implementation.

Keep this imported app distinct from sibling repositories and from the individual app projects inside a monorepo. Never imply another project's feature is integrated here merely because its code is accessible.

The user says they own both `jawnarch` and `qc_platform`. For transfers into this app, preserve source notices and check third-party contributor/dependency terms; repository ownership does not make every dependency open source or authorize reuse outside this project.

**Why:** The user explicitly required that stale information not distort the live-code assessment and that reports identify which project owns each capability.

**How to apply:** Name the repository and individual app/module when discussing outside code. Identify concrete benefits to this product and prioritize useful reuse candidates rather than only listing boundaries. If reuse is proposed, explain the specific transfer and adaptation required, including license/dependency review, security, authentication, agency/data boundaries, and synthetic tests. Do not describe reuse as simply enabling an existing feature.
