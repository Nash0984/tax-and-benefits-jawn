# Tentative database choice for resident case records

**Decision recorded:** November 20, 2026

**Status:** Tentative; implementation is not authorized.

PostgreSQL is the preferred database software for future client installations
that store resident case records. Keep both company-operated and agency-operated
installations open.

This decision does not select a provider or decide how agency records will be
kept separate in PostgreSQL. The current app continues to use SQLite. This
decision does not authorize database setup, moving records, or changes to
resident workflows.

## Implementation update (2026-12-29)

On owner request, the repository now includes a separate agency PostgreSQL schema
([`src/database/agencyPostgresSchema.sql`](../../src/database/agencyPostgresSchema.sql))
and migration verifier
([`src/database/postgresAgencyStore.js`](../../src/database/postgresAgencyStore.js)).
It remains isolated from `platformSchema.sql` and supports both dedicated
per-agency databases and multi-tenant PostgreSQL databases enforced with
`FORCE ROW LEVEL SECURITY` using `app.current_agency_id`. Local development
runtime continues to use SQLite until an agency service is provisioned.
