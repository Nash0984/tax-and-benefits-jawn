# Approved renewal retention handoff

## Scope and status
The owner requested closing the current safety-and-terminology work while
preserving unfinished retention requirements in a proper linked follow-up.
Real renewal evidence remains deliberately blocked. This is not legal readiness.
Seven-day test-file cleanup is operational only, never a legal retention schedule.

## Delivered work to preserve
- Additive cleanup-type and policy-reference evidence metadata.
- Direct production/environment upload gate.
- Primary-file absence verification and retryable failed-cleanup audit events.
- Expiry history and audit-chain integrity.
- Expired test-evidence cleanup in newly created backup snapshots and staged
  restores; this does not clean all preexisting backup copies.
- Terminology/navigation improvements, regression updates and recorded design
  constraints. The existing implementation remains; this handoff does not replace
  or discard it.

## Required completion outcomes
- Every accepted evidence type resolves an approved, source-cited,
  effective-dated policy for its exact program, jurisdiction and agency. Retain
  the immutable policy version and controlling authority on the evidence record.
  Extend the existing retention service, not a competing policy store. No
  inferred approval, unsupported duration, global default or cross-program fallback.
- Implement the lawful, auditable consent/access lifecycle. Withdrawal restricts
  access immediately without inventing or overriding the legal deletion deadline.
  Distinguish representative authority, legal holds, consent and retention.
  Require the applicable verified consent before intake.
- Missing policy coverage, current consent, approved storage or deletion
  capability blocks real uploads at API and service boundaries. Activation
  requires agency/legal-approved sources and verified storage requirements,
  not just a reviewed code change.
- Inventory actual primary storage, registered backup locations, retained
  snapshots, replicas and other retained copies. Delete or lawfully expire
  already-existing copies, verify absence or the approved immutable-backup
  expiration process, and prevent expired data from reappearing on restore.
  Obtain authoritative backup/storage requirements instead of manufacturing them.
- Audit expiry/deletion with evidence and policy IDs, storage target,
  verification result and timestamps, without contents or identifying filenames.
  Unavailable, corrupt or unverifiable targets fail explicitly and stay
  tracked/retryable. Never report complete deletion while retained copies remain
  unresolved. Preserve agency/program/person isolation.
- Visible notices distinguish test cleanup from legal retention with familiar
  terms, not the rejected technical labels.
- Verify missing, expired and wrong-scope policies; source/effective-date
  boundaries; consent withdrawal; applicable holds; primary deletion
  failure/retry; preexisting-backup cleanup; immutable expiration; and
  restore-after-expiry. Include authorization denials and genuine authorized
  signed-in evidence for affected screens. Test adapters do not prove live storage.

## Implementation sequence
1. Reconcile policy services and delivered safeguards against approved program,
   jurisdiction, evidence-type and storage requirements.
2. Implement immutable policy binding, consent/access controls and fail-closed
   intake for every supported evidence type.
3. Track and verify deletion or approved expiration for primary storage and all
   retained copies, including existing backups and staged restores.
4. Verify approval gates, failures/retries, authorization, audit history and
   genuine signed-in explanations before allowing real-record processing.

## Boundaries
Do not publish, send real notices, accept real records without approvals or replace
storage/database architecture without explicit approval. This carries unfinished
original scope, not a claim of completed real-record readiness.

## Relevant files
- `src/programs/programCaseSchema.js`
- `src/programs/programCaseRenewals.js`
- `src/rules/documentRetentionPolicyService.js`
- `src/applications/applicationDocuments.js`
- `src/applications/applicationConsent.js`
- `src/applications/applicationService.js`
- `src/documents/documentStore.js`
- `src/tenancy/agencyRecovery.js`
- `public/program-case-renewals.js`
- `tests/programCaseRenewals.test.js`
- `tests/agencyRecovery.test.js`
- `tests/documentRetentionPolicies.test.js`
- `tests/syntheticFixtureDocumentCleanup.test.js`
