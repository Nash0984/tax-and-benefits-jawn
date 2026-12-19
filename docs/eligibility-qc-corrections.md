# SNAP QC follow-up in eligibility

`agency-benefits-and-tax-platform-jawn` receives a released active SNAP underissuance from a separate
QC system. In this connection the source is `qc_platform`. The agency's SNAP
program case remains in `agency-benefits-and-tax-platform-jawn`. SNAP-QCS is not a source adapter or
payment system, and neither application issues benefits through this workflow.

## What staff do

1. In `qc_platform`, after recording the upload as sent, open **Eligibility
   follow-up** on that file. Use the reference and QC case number shown beside
   the sampled review. In `agency-benefits-and-tax-platform-jawn`, a designated release operator opens
   **Link SNAP QC findings**, links the existing eligibility case and names its
   authorized supervisor. The adapter reads the released frozen round, sampled
   month, cited dollar findings, and source hashes. A recorded QC send does not
   establish federal acceptance. The operator checks the two case identifiers
   against the agency's case crosswalk before linking. The software does not
   match on a name, invent a case, or silently remap a linked QC record. Use
   **Check follow-up status** with the same reference to see progress without
   creating a duplicate or entering payment evidence in both systems.
   If the link points to the wrong case, select **Correct this case link**.
   Check the crosswalk again and reconcile any prior payment work with the
   issuance office before saving. The old assignment and evidence stay in the
   audit history, not on the newly linked case. Changing a link does not
   issue or reverse a payment.
2. The supervisor opens **SNAP QC follow-up** and assigns an active caseworker.
   The queue groups follow-ups by their current status; each opens separately.
   An administrator does not get this authority by default. Only the designated
   supervisor and assigned worker can see the finding or correction evidence.
3. The worker acknowledges the assignment and records the original and
   supplemental issuance amounts, in cents, plus the source ledger reference
   after inspecting it. The existing case shows that payment is not verified
   while the record is absent or awaiting verification.
4. The supervisor independently checks the actual issuance record and either
   returns it with a reason or verifies it. Both amounts must reconcile to the
   frozen finding. The case then shows staff-confirmed evidence and the date;
   this is not a new eligibility determination, a payment instruction, a
   federal response, or compliance with a hearing order.
5. If the Regional Office returns a review, both apps identify the returned
   finding. The eligibility follow-up retains payment evidence and stops
   further actions on that release while staff reconcile it with the QC and
   issuance offices. If source status is temporarily unavailable, staff can
   still read the saved record and retry. Neither condition blocks action
   based on an independently established loss of benefits.

The finding is immutable in both systems. Assignment, acceptance, submitted
evidence, returns and confirmation have time-stamped history. The product
keeps abandoned evidence in that history but does not present it as current.
Staff access is rechecked for each request. Resident views do not receive the
QC record. Do not put household identifiers in instructions or ledger references.

## Agency setup

The systems team approves the connection and installs its credentials. Agency
administrators maintain the connection and staff access from **SNAP QC connection**.
Use test records only in the development environment.

1. Configure an agency-specific PostgreSQL [libpq service](https://www.postgresql.org/docs/current/libpq-pgservice.html)
   for `qc_platform`. It must use a read-only principal scoped to the producing
   agency. Use server-verified TLS for a remote connection and operations-managed
   credentials, never a connection string or password in these commands.
   The query reads only the columns used by `QC_RELEASE_QUERY`; it does not
   retrieve the case workbook, resident details or the SNAP-QCS file contents.
   Update existing read-only grants to include `agency_id`, `case_id`,
   `review_round`, and `transmittal_id` from `transmittal_review_reservations`
   and `agency_id`, `case_id`, `outcome`, and `at` from `regional_outcomes`.
   Keep permissions and row-level access scoped to the producing agency.
   Do not grant access to Regional Office letter notes.
2. Bind the receiving agency to the producing agency and service. Optionally
   set `QCP_ELIGIBILITY_FOLLOW_UP_ORIGIN` on the matched `qc_platform` instance
   to the agency-approved HTTPS origin for `agency-benefits-and-tax-platform-jawn`. The source screen
   links to the receiving screen without putting any case data in the address.

   ```sh
   node scripts/eligibility-qc.js bind-source --agency RECEIVING_AGENCY --service LIBPQ_SERVICE --source-agency QC_AGENCY
   ```

3. In **SNAP QC connection**, select eligible staff and grant release operator
   or follow-up supervisor access. Regular administration does not grant the
   right to link findings. The administrator can rename the approved
   connection or pause new links without removing cases already in follow-up.

   Exact retries keep the original link and history. A different dataset or
   payload for the same frozen round is refused. Linking and correcting the
   case link require a designated staff sign-in; the command line does not
   import releases. A later round needs
   reconciliation before creating another payment follow-up for the same
   review; it cannot silently replace the original. A second source cannot
   open another payment follow-up on the same case for the same sampled month.

If a supervisor changes while follow-ups are open, transfer them before
removing the existing supervisor’s access. Use `transfer --agency RECEIVING_AGENCY --staff
NEW_SUPERVISOR_USERNAME --correction CORRECTION_UUID`; the new supervisor must
already have an explicit grant and cannot be the assigned worker. Use
`revoke --agency RECEIVING_AGENCY --staff SUPERVISOR_USERNAME` to remove the grant.
Neither action rewrites historical confirmation records.

## White-label adapter boundary

The `qc_platform` adapter translates a `case_results` round and a matching
`transmittals` release into the validated released-SNAP-finding contract in
`src/eligibility/releasedSnapFinding.js`. It ports the frozen-round and
reconciliation checks exercised by `qc_platform`'s
[review-to-correction fixture](https://github.com/Nash0984/qc_platform/blob/f30ed3ac9db2f583dcafebdb4e20e5a4c69523fa/test/snap_payment_correction.test.ts).
An agency using another vendor supplies a separately approved adapter that
authenticates its source, confirms the release, and projects the same
contract. The receiving case, staffing and evidence workflow do not depend on
`qc_platform` SQL, FNS record codes, or its staff role names. No other vendor
adapter or automatic payment-ledger verification is configured by this change.

The accounting and actual issuance remain agency responsibilities under
[7 CFR 273.17](https://www.law.cornell.edu/cfr/text/7/273.17). This workflow
does not calculate restoration for other months, decide offsets or hearing
rights, or implement program-wide corrective action under Part 275.
Do not wait for this transfer or a federal upload to start an agency’s
independent restoration process when it already knows a household lost benefits.

The internal [SNAP quality control master document](https://docs.google.com/document/d/1sYtvF7UOiL0RDVDx8QVm6ouqv-awuasMdtHWkSELtkQ/edit)
describes the manual SNAP-QCS upload and the post-transmission boundary for QC
findings. The archived architecture also describes an XML export; it does not
specify the live SNAP-QCS transmittal. Use `qc_platform`'s executable exporter,
frozen result, and recorded release as the source for this workflow, not an
archived prose statement or a current recalculation.

## Verification

- `node --test tests/qcEligibilityHandoff.test.js` verifies role, case, agency
  and resident boundaries; evidence requirements; retained history; and frozen
  record protections.
- With the separate `qc_platform` checkout installed on its pinned toolchain,
  run the following from `agency-benefits-and-tax-platform-jawn`. Do not use production connection
  settings. This tests the two authenticated applications: the permitted
  source reference, designated recipient, case match and correction, saved
  status, eligibility assignment and evidence verification, and handling a
  Regional Office return:

  ```sh
  env -u DATABASE_URL -u DATABASE_URL_DIRECT -u TEST_DATABASE_URL -u TEST_DATABASE_URL_DIRECT \
    -u CLERK_SECRET_KEY -u CLERK_PUBLISHABLE_KEY -u VITE_CLERK_PUBLISHABLE_KEY \
    QC_PLATFORM_CHECKOUT=/path/to/qc_platform \
    node --import /path/to/qc_platform/node_modules/tsx/dist/loader.mjs \
    --test scripts/check-qc-platform-handoff.mjs
  ```

Set `QCP_BROWSER_BUILD_DIR` to the absolute path of the sidecar's
`npm run build:browser-fixture` output to exercise the staff screens. The
optional `QC_HANDOFF_TEST_SOCKET` check needs a fresh local PostgreSQL cluster
reachable only over its private Unix socket and a matching `TEST_DATABASE_URL`;
it creates a test-only read role in that cluster and exercises the deployed
application's libpq read path without needing real credentials.
