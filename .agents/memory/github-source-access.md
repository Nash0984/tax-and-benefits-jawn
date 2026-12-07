---
name: First-party source access
description: Recovering a pinned source checkout when connector archive downloads reject redirects.
---

If a GitHub connector archive request is rejected because its redirect cannot
be followed, try the environment's authenticated Git transport before requesting
credentials or declaring the repository inaccessible.

**Why:** Connector archive downloads returned a redirect-related access refusal,
while an exact-revision checkout through the configured Git transport succeeded.

**How to apply:** Use a temporary ignored checkout, verify its revision and clean
state, incorporate only the authorized source, and remove the checkout once
needed material is preserved. Never extract transport credentials or add a
runtime GitHub dependency.
