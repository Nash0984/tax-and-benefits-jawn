---
name: QC sidecar validation
description: Validate qc_platform without changing the eligibility project's runtime or using shared client services.
---

Run checks against a separate `qc_platform` checkout using the versions pinned by that checkout. Keep the sibling checkout outside the eligibility application's test discovery tree.

**Why:** The sidecar has different toolchain and test setup requirements. The eligibility application's recursive test discovery can run sibling tests with the wrong runtime even if the sibling is Git-ignored.

**How to apply:** Verify the actual tool versions without changing the eligibility project's toolchain. Run sidecar fixtures on isolated synthetic data without inherited database or Clerk connections. Browser fixture sign-in and recorded sends are not live SNAP-QCS submissions.
