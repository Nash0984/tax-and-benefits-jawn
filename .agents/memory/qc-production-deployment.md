---
name: QC production deployment
description: Automatic Railway deployment behavior for the QC repository
---

Merging a commit to the QC repository's `main` branch automatically starts a Railway production deployment.

**Why:** A deployment record tied to a merged `main` commit started a production rollout without a separate deployment command.

**How to apply:** Confirm the owner expects production rollout before merging a QC pull request, then verify the Railway deployment and service health.
