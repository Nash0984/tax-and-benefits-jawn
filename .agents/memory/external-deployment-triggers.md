---
name: External deployment triggers
description: Verify host-side deployment triggers before merging default-branch changes across repositories.
---

A clean or old GitHub deployment history does not prove that a default-branch merge will not deploy. A host may use an independent build trigger that becomes visible only after the first merge.

**Why:** A merge in one repository unexpectedly started an external Cloud Build production rollout despite no useful prior GitHub deployment evidence.

**How to apply:** Before merging, inspect repository workflows and the hosting provider's trigger/deployment state. Treat an uncertain trigger as production-impacting, obtain owner approval, then confirm the deployed revision and health checks.
