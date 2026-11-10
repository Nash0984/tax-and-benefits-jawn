# Agency storage and identity boundary

## Chosen model

This development app uses one SQLite database and one upload directory per configured agency. A request is assigned an agency only when its exact `Host` hostname matches an explicit, validated runtime agency configuration. The server does not accept an agency ID from a query string, request body, cookie, or forwarded-host header. Unknown or unmapped hosts fail closed.

Staff users, staff sessions, applicant access codes and sessions, cases, income records, documents, partner records, consents, and the hash-chained audit log live in that agency's database. Uploaded document files live in that agency's upload directory. Services are created against the selected agency store, so the existing single-agency SQL statements cannot cross stores. Staff and applicant cookies are looked up only in the store selected by the current request host.

The configured agency profile is validated at startup. Its display name and theme are returned by the same-host session endpoints and applied by the public and staff screens. SNAP calculations use only the dated rule history in the jurisdictional family named by that agency's explicit SNAP binding; a disabled program has no rule-set binding. Partner rules are also named per runtime agency. The current fictional agencies explicitly select the same test partner rule set; that shared binding is not evidence that a real agency uses those rules.

## Existing data and migration boundary

The existing `data/app.db` and `data/uploads/` remain the store for the explicitly configured default synthetic agency. They are not copied, relabeled, split, or migrated. Additional synthetic agencies receive new stores under `data/agencies/<agency-id>/`. No real or production records are supported by this change.

The uploaded notes from a separate platform are design input only; they do not establish this app's identity, storage, or authorization controls. Before using production data or any live IEE adapter, the agency and Replit operators must verify the deployment's host routing and trusted proxy behavior, agency-specific identity provider and staff provisioning requirements, authorization roles, data retention, encryption, backup/recovery, audit retention, and security controls. They must also approve a state-specific adapter contract and rules mapping. This repository does not establish those production controls, select an identity provider, or authorize real data.

## Verification boundary

Automated tests use two fictional agencies with separate in-memory SQLite databases and upload folders. Tests verify that host selection, staff and applicant sessions, cases, application uploads, partner records, consents, and audit views remain within the selected agency. They do not constitute a production security assessment or verification of a state identity provider, reverse proxy, or live IEE connection.
