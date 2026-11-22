---
name: QC sidecar validation
description: Validate qc_platform without changing the eligibility project's runtime or using shared client services.
---

Run checks against a separate `qc_platform` checkout using the versions pinned by that checkout. Keep the sibling checkout outside the eligibility application's test discovery tree.

**Why:** The sidecar has different toolchain and test setup requirements. The eligibility application's recursive test discovery can run sibling tests with the wrong runtime even if the sibling is Git-ignored.

**How to apply:** Verify the actual tool versions without changing the eligibility project's toolchain. Run sidecar fixtures on isolated synthetic data without inherited database or Clerk connections. Browser fixture sign-in and recorded sends are not live SNAP-QCS submissions.

Bootstrapping the sidecar's newer pinned npm with `npm exec` from its own checkout can fail before npm launches, because the system npm enforces the sidecar's version requirement. Resolve the pinned tools outside the checkout, then run checks inside it. On NixOS an upstream Node binary may also need the matching Nix GCC runtime on its library path; scope that setting to the isolated command.

For negative exports, use USDA's numbered FNS-245 form and the current-year field table on the [public format guide](https://snapqcs.fns.usda.gov/Get380Schema.aspx). Its worked example still shows older lettered fields. Do not backfill a current answer from a historical field unless the meanings match; in particular, notice compliance does not establish whether notice was required and sent. Keep prior clearance findings intact and require new clearance before exporting a new report. Public format guidance and a state-confirmed send do not prove an authorized pilot accepted the file.

For database races, verify the same regression against the old and fixed code on a disposable PostgreSQL server with separate connections. Start overlap tests at the service boundary and use the signed-in API to check the saved outcome.

**Why:** Authentication queries can schedule simultaneous HTTP calls far enough apart to hide a race, and the embedded database serializes transactions rather than testing PostgreSQL's row-lock behavior.

**How to apply:** Run the sidecar's database-backed tests against a loopback or private Unix socket fixture with the required extensions. Do not use shared or live databases.

For a route-level overlap test, rendezvous after both requests have passed real
session checks, then run the original service calls and database operations.
This covers both HTTP error mapping and lock behavior without mocking
authentication or a transaction outcome.

When a package-runner bootstrap does not install the pinned Node executable,
extract the registry's platform-specific Node package and pinned package
manager archives into an isolated tool directory. Check the versions on that
directory's PATH before installing the sidecar from its lockfiles.

With a system-installed Chromium, pass its absolute executable path through
`QCP_PDF_BROWSER_EXECUTABLE` when running the cross-app browser check. The
browser fixture reuses the PDF renderer's launch options; setting `CHROME_PATH`
alone will still make Playwright look for its own browser download.
