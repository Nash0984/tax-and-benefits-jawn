# Agency storage and identity boundary

## Chosen model

This development app uses one SQLite database and one upload directory per configured agency. Ordinary requests select an agency through an exact `Host` hostname matching validated runtime configuration. Untrusted agency IDs, cookies, query values, and forwarded headers cannot select a store. Unknown or unmapped hosts fail closed. The sole exception is an explicitly authorized, host-bound, time-limited platform-owner grant for staff/admin requests; entry and request activity are audited centrally and in that agency. See `platform-owner.md`.

Agency staff users/sessions, applicant access codes/sessions, cases, income records, documents, partner records, consents, and the agency hash-chained audit log live in that agency's database. Uploaded document files live in that agency's upload directory. Services are bound to the selected agency store, so individual operations cannot join stores. Ordinary staff and applicant cookies are looked up only in the host-selected store. Platform identity and temporary elevation grants live separately in the private control store.

The configured agency profile is validated at startup. Its display name and theme are returned by the same-host session endpoints and applied by the public and staff screens. SNAP calculations use only the dated rule history in the jurisdictional family named by that agency's explicit SNAP binding; a disabled program has no rule-set binding. Partner rules are also named per runtime agency. The current fictional agencies explicitly select the same test partner rule set; that shared binding is not evidence that a real agency uses those rules.

## Staff program assignments

Agency membership does not grant access to case records. In **Staff Management**, expand **Program assignments** for a staff account, choose a program, and select **Assign program**. Use **Remove** to revoke an assignment. Any agency administrator can make these changes. A platform owner can manage assignments while using an audited, temporary agency grant, but that entry does not grant case access. Administrators who work on cases also need explicit assignments. Both actions appear in staff access history.

Assign programs before staff resume case work after enabling this change: existing accounts are not assigned automatically. The server checks assignments on each request, including requests made with an already active session. The program code on the stored case governs access; a similarly named program or a different state program code is not a substitute. Applicant sign-in and access to the applicant's own case use separate controls. Assigning programs never copies applicant facts, evidence, or records between programs.

## Synthetic support workspace

The staff-only support workspace follows the same host-selected agency store and permissions. It stores interaction metadata and a template-only event history; it does not accept free-text message bodies, actual contact destinations, applicant codes, or case details. Contact labels are selected from fixed fictional fixtures. Private-case history is hidden until that staff member makes a short-lived synthetic identity-and-authority attestation. Legal-notice simulations are administrator-only and remain explicit placeholders, not legally valid notices.

Email, SMS, chat, phone, and mail entries are records for rehearsal only. Outbound outcomes are labeled simulated, failed, or unknown; inbound entries are labeled simulated received. Nothing is connected to a channel provider, and calls are not recorded. Response hours describe staff availability only. The workspace is not approved for real contacts or case records. Agency approval for provider connections, real contact collection, consent, retention, and recording remains a separate onboarding gate.

Support history and audit events contain internal interaction references, staff references, event names, timestamps, and normalized outcomes only. They omit contact values and message bodies. Synthetic interaction records expire after seven days; this development default is not an agency-approved retention schedule.

## Existing data and migration boundary

The existing `data/app.db` and `data/uploads/` remain the store for the explicitly configured default synthetic agency. They are not copied, relabeled, split, or migrated. Additional synthetic agencies receive new stores under `data/agencies/<agency-id>/`. No real or production records are supported by this change.

The uploaded notes from a separate platform are design input only; they do not establish this app's identity, storage, or authorization controls. Before using production data or any live IEE adapter, the agency and Replit operators must verify the deployment's host routing and trusted proxy behavior, agency-specific identity provider and staff provisioning requirements, authorization roles, data retention, encryption, backup/recovery, audit retention, and security controls. They must also approve a state-specific adapter contract and rules mapping. This repository does not establish those production controls, select an identity provider, or authorize real data.

## Verification boundary

Automated tests use two fictional agencies with separate in-memory SQLite databases and upload folders. Tests verify that host selection, staff and applicant sessions, cases, application uploads, partner records, consents, and audit views remain within the selected agency. They do not constitute a production security assessment or verification of a state identity provider, reverse proxy, or live IEE connection.

## Agency backup and restore

The recovery script creates a directory-form recovery unit containing one agency's `app.db`, its direct upload files, and a manifest with SHA-256 checksums. It accepts only an agency ID present in the runtime configuration. Restore checks the package format, selected agency ID, every checksum, SQLite integrity, and foreign-key integrity before changing the store. It replaces only that agency's database, SQLite sidecars, and uploads; it does not copy data into another agency or change agency configuration.

Stop the application before either operation. This is necessary to keep database changes and file uploads fixed while the recovery unit is copied or restored. Keep backup directories in a restricted location outside the agency data directory; they contain the same sensitive records as the source store. Do not put backup files in source control or use real applicant records for testing.

```sh
# Stop the app first; use a new, access-restricted destination directory.
node scripts/agency-recovery.js backup --agency synthetic-demo --output /secure/backups/synthetic-demo-2026-11-10

# Restore only after stopping the app; the backup agency must match --agency.
node scripts/agency-recovery.js restore --agency synthetic-demo --from /secure/backups/synthetic-demo-2026-11-10
```

The backup is published only after the complete database, uploads, and manifest have been written. Restore validates the entire recovery unit before staging replacement files and rolls back in-process file replacement errors. Keep an independent copy of backups and test recovery periodically using fictional records. The automated recovery test backs up fictional Alpha data, changes it, restores it, and confirms that fictional Beta's database and upload remain unchanged. The script is a local recovery mechanism, not an encrypted off-site backup service or a production recovery certification.
