# PostgreSQL platform source catalog

PostgreSQL startup creates the `platform_rule_source` table but does not load
its 86 source-metadata records. The SQLite registry still has its own catalog
sync behavior; PostgreSQL intentionally keeps initialization separate so
application startup does not write these records.

Run `npm run db:migrate:platform-rule-source-catalog -- --confirm-database=<database-name>`
only after independently confirming the Neon project and branch. The command
checks the connected database name, installs the pinned catalog snapshot
idempotently, and preserves owner-entered review and transfer fields. The
database-name check cannot distinguish branches that share a database name.
The migration is not applied to Neon as part of this task.

The migration verifies a fixed hash of the catalog snapshot before writing.
If the source catalog changes, it stops rather than importing newer metadata
under an older migration. Prepare a reviewed migration for any later snapshot.
