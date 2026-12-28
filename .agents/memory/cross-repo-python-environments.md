---
name: Cross-repository Python test environments
description: Prevent one repository's Python setup from changing another repository's test runtime.
---

When validating multiple Python repositories in one workspace, check each repository's pinned Python version and the active workspace environment before syncing dependencies. A project sync can change which interpreter later shell commands resolve, even when the next command runs from a different checkout.

**Why:** A cross-repository review changed the default Python lookup from the system interpreter to the workspace-managed environment. A sibling repository then lacked its required interpreter packages.

**How to apply:** Run each repository's locked setup with its intended interpreter. Do not install one repository's requirements into another application's shared environment, and do not hide missing dependencies with a substitute runtime.
