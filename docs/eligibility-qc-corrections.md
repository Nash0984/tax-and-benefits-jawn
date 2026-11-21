# SNAP QC follow-up in eligibility

`jawn_the_younger` receives a released active SNAP underissuance from a separate
QC system. In this connection the source is `qc_platform`. The agency's SNAP
program case remains in `jawn_the_younger`. SNAP-QCS is not a source adapter or
payment system, and neither application issues benefits through this workflow.

## What staff do

1. A QC release operator links the existing eligibility case and names its
   authorized supervisor. The adapter reads the released frozen round, sampled
   month, cited dollar findings, and source hashes. A recorded QC send does not
   establish federal acceptance. The operator checks the two case identifiers
   against the agency's case crosswalk before linking. The software does not
   match on a name, invent a case, or silently remap a linked QC record.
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

The finding is immutable in both systems. Assignment, acceptance, submitted
evidence, returns and confirmation have time-stamped history. The product
keeps abandoned evidence in that history but does not present it as current.
Staff access is rechecked for each request. Resident views do not receive the
QC record. Do not put household identifiers in instructions or ledger references.

## Agency setup and import

Use a private operator shell for source configuration and release import. Use
only synthetic data in this development environment.

1. Configure an agency-specific PostgreSQL [libpq service](https://www.postgresql.org/docs/current/libpq-pgservice.html)
   for `qc_platform`. It must use a read-only principal scoped to the producing
   agency. Use server-verified TLS for a remote connection and operations-managed
   credentials, never a connection string or password in these commands.
   The query reads only the columns used by `QC_RELEASE_QUERY`; it does not
   retrieve the case workbook, resident details or the SNAP-QCS file contents.
2. Bind the receiving agency to the producing agency and service. Authorize
   an existing staff account independently of its ordinary agency role:

   ```sh
   node scripts/eligibility-qc.js bind-source --agency RECEIVING_AGENCY --service LIBPQ_SERVICE --source-agency QC_AGENCY
   node scripts/eligibility-qc.js grant --agency RECEIVING_AGENCY --staff SUPERVISOR_USERNAME
   ```

3. Match the source case number to the jurisdiction's **existing** eligibility
   program case before linking. Use the source case ID and released
   transmittal ID from `qc_platform`:

   ```sh
   node scripts/eligibility-qc.js import --agency RECEIVING_AGENCY --staff SUPERVISOR_USERNAME \
     --case ELIGIBILITY_CASE_UUID --source-case QC_CASE_UUID --source-case-number MATCHED_QC_CASE_NUMBER \
     --release QC_TRANSMITTAL_UUID
   ```

   Exact retries keep the original link and history. A different case, dataset
   scope, or payload for the same frozen round is refused. A later round needs
   reconciliation before creating another payment follow-up for the same
   review; it cannot silently replace the original. A second source cannot
   open another payment follow-up on the same case for the same sampled month.

If a supervisor changes, use `transfer --agency RECEIVING_AGENCY --staff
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

## Verification

- `node --test tests/qcEligibilityHandoff.test.js` verifies role, case, agency
  and resident boundaries; evidence requirements; retained history; and frozen
  record protections.
- With the separate `qc_platform` checkout installed on its pinned toolchain,
  run the following from `jawn_the_younger`. Do not use production connection
  settings. This runs the original fixture's QC release, reads it through the
  adapter, and completes eligibility assignment and evidence verification:

  ```sh
  env -u DATABASE_URL -u DATABASE_URL_DIRECT -u TEST_DATABASE_URL -u TEST_DATABASE_URL_DIRECT \
    -u CLERK_SECRET_KEY -u CLERK_PUBLISHABLE_KEY -u VITE_CLERK_PUBLISHABLE_KEY \
    QC_PLATFORM_CHECKOUT=/path/to/qc_platform \
    node --import /path/to/qc_platform/node_modules/tsx/dist/loader.mjs \
    --test scripts/check-qc-platform-handoff.mjs
  ```
