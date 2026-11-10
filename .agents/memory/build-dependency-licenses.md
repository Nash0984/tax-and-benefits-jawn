---
name: Build dependency licenses
description: Why direct package licenses are insufficient for this project's build-tool review.
---

Review the licenses of the actual resolved dependency tree, including optional peers, when adding or replacing a build tool.

**Why:** A permissively licensed bundler pulled in weak-copyleft CSS tooling. Changing the bundler's major version still retained that optional peer in the installed dependency tree. This project's dependency policy requires review before relying on weak copyleft.

**How to apply:** Inspect installed packages and the lockfile rather than only the direct package's license or declared dependencies. Prefer a suitable permissively licensed alternative when it avoids a legal-policy decision. Preserve third-party notices in generated bundles.
