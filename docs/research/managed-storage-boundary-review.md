# Managed storage for the platform and agency stores

Reviewed November 20, 2026. **Architecture decision; no provider selected.**
The owner chose one managed system with separate platform and agency stores.
Use one authoritative destination for each dataset, not one database that
combines platform and agency records. Cloud SQL for PostgreSQL is the
recommended baseline; AlloyDB remains an alternative if its additional
capabilities justify the cost. The owner deferred any cloud trial or migration.
No provider resources, application bindings, schemas, or records were changed.
The later [disposable storage rehearsal](#disposable-storage-rehearsal) verifies the database access model locally without configuring an application database or cloud service.

For the complete cross-reference of every project memory topic against the current platform mission and tenant-control evidence, see the [tenant-control memory cross-reference](../engineering/tenant-control-memory-cross-reference.md). That companion identifies the older sample-agency instruction that conflicts with the owner's later removal direction; it does not replace live code, configuration, or tests as evidence.

## What the app uses today

| Boundary | Observed source | Recommended destination |
| --- | --- | --- |
| Public program catalog | `GET /api/programs` reads the versioned directory and publishes a selected projection of reviewed source packages. The live preview returned 27 listings across 28 families. A listing is not a live integration or an eligibility decision. | Keep the catalog independently publishable and read-only to anonymous users. Keep its publication source in versioned content; do not create a second editable copy or depend on access to a case database. |
| Platform authority | `platform.db` holds platform ownership, time-limited access grants, the authority and rule-source registries, workspace context, and its own audit chain. Clerk authenticates people; the app determines what they can do. | A separate platform database and restricted application identity. Keep agency staff membership, program assignments, and agency roles in the owning agency, not in a directory that confers platform-wide authority. |
| Executable rules and engine | Versioned files include the portfolio manifest and packages, verified by hash when loaded. The engine runs in the application. Agency storage has separate policy versions, activation/binding records, and run evidence. Source-registry entries do not activate executable rules. | Keep reviewed rule releases immutable and versioned. Bind each use to exact agency, program, jurisdiction, effective period and content hash. Keep case inputs, run evidence, and approved local policy bindings in the agency boundary. An engine output is not a human determination or authority acceptance. |
| Agency operations | Startup opens ten agency databases and ten corresponding upload directories. The first agency uses the root `data/app.db` and `data/uploads/`; the other nine use `data/agencies/<agency-id>/`. They hold agency roles, cases, evidence, decisions, notices, appeals and audits. | One database and restricted runtime identity per agency. Keep document bytes in private object storage aligned to the same agency and any separate regulated program boundary; record object versions, checksums, access, retention and holds with the agency record. Never put case records in the platform store. |

All current records in scope are **test data**. The read-only catalog confirmed
one platform store with ten tables, nine agency stores with 77 tables each and
one with 78. The different catalog signatures reflect formatting, column
order from additive SQLite upgrades, and a development-browser table created
by a test fixture in the California store. This is why imports must map named
columns and classify test-only tables, not replay schema text or copy values
by ordinal position. The current seed path runs against each agency store;
review it with the schema so a migration does not recreate or overwrite
imported cases. The current SQL also depends on SQLite behavior (for example,
`rowid` ordering and synchronous transactions); neither provider is a
connection-string swap.

Platform recovery and agency recovery are deliberately separate today. The
platform path produces an encrypted, signed package bound to the installation
and owner; it revokes temporary access and setup proofs on restore. The local
agency path packages a database and its uploads with checksums and rejects
other agencies' packages. It requires an operator to stop the app for a
consistent copy. These are local recovery controls, not evidence of scheduled
off-site backups, production recovery objectives, or cloud restore readiness.

## How the prior evidence fits

- The older [benefits strategy](master-findings-benefits-tech-strategy.md)
  proposed building on the QC repository. The later
  [portfolio evidence ledger](portfolio-evidence-ledger.md) and current
  [QC database implementation](https://github.com/Nash0984/qc_platform/blob/main/server/db/agency.ts)
  show a separate product with database-bound agency logins. Its approach
  informs isolation; its database and migrations are not this app's target.
- The [portfolio rebuild readiness record](https://github.com/Nash0984/jawnarch/blob/main/outputs/database-connection-recovery/rebuild-readiness.md)
  leaves the provider open, keeps portfolio product stores separate, and
  records that Replit-managed Helium is a recovery source, not the rebuild
  destination. The October database inventories and source-evidence workbooks
  are useful for prior PostgreSQL schemas, seeds, and candidate history, but
  did not establish a managed target for the current SQLite app.
- A current read-only Neon inventory returned 18 projects. Default-branch
  catalogs for six plausible names showed an empty `app-platform` catalog,
  distinct core and prototype catalogs, and separate `jawn_north_star`,
  QC, and partner change-reporting catalogs. None of those examined catalogs
  had the current app's distinctive platform and case-workflow tables. The
  October `_clean` and `_rebuild` targets were preserved candidates for other
  product boundaries, not an approval to reuse them. Provider discovery
  confirms that an account can list resources, not that the app connects to
  them or that the records are authoritative.

## Provider comparison

| Decision factor | Cloud SQL for PostgreSQL | AlloyDB for PostgreSQL |
| --- | --- | --- |
| Fit | Managed standard PostgreSQL. Start with portable SQL and the platform/agency separation; use regional high availability where recovery requirements call for it. | PostgreSQL-compatible engine with separate compute and storage, read pools and a columnar engine. Evaluate when real query volume, concurrency or analytical workloads make those features valuable. No app benchmark yet establishes that. |
| Isolation and restore | Databases can have separate owners and `CONNECT` permissions, but roles and managed restore are instance-wide concerns. Point-in-time recovery creates a new instance. | The same PostgreSQL permissions distinction applies. Managed restore creates a new cluster. Databases within a cluster do not acquire independent backup, admin or failure boundaries. |
| Application connectivity | Prove private connectivity, transport encryption and least-privileged runtime authentication from the intended app host. A secure connector is available; a connector does not create network reachability by itself. | Prove private connectivity with the AlloyDB Auth Proxy or supported language connector and IAM database authentication. Private networking and any move of the app runtime are separate approval decisions. |
| Published compute cost example | Iowa on-demand Enterprise general purpose: $0.0413 per vCPU-hour and $0.007 per GiB-hour. | Iowa on-demand N2/C4A: $0.06608 per vCPU-hour and $0.0112 per GiB-hour, 60% higher at equal listed units. |

Sources: [PostgreSQL database and schema boundaries](https://www.postgresql.org/docs/current/ddl-schemas.html),
[Cloud SQL overview](https://docs.cloud.google.com/sql/docs/postgres/introduction),
[connectivity](https://docs.cloud.google.com/sql/docs/postgres/connect-overview),
[restore](https://docs.cloud.google.com/sql/docs/postgres/backup-recovery/restore)
and [pricing](https://cloud.google.com/sql/pricing);
[AlloyDB overview](https://docs.cloud.google.com/alloydb/docs/overview),
[connectivity](https://docs.cloud.google.com/alloydb/docs/connection-overview),
[restore](https://docs.cloud.google.com/alloydb/docs/backup/restore)
and [pricing](https://cloud.google.com/alloydb/pricing).

The rates compare published units, not performance or total cost. Model
per-instance or per-cluster minimums, high availability, replicas, storage,
retention, network, operations and the number of isolated units. One
database per agency on a shared test-only instance limits fixed cost, but
needs bounded connection pools and per-agency logical export/restore. Shared
tables would add authorization risk and separable recovery work without
preserving the chosen store boundary. For live agency records, start from a
dedicated recovery unit per agency, not a shared instance; consider a different
boundary only with evidence and express agency approval. Use a separate
platform recovery unit. A separate project, admin role boundary, or key may
also be required; a dedicated database instance alone does not provide them.

Neon remains a managed PostgreSQL alternative for an isolated test environment,
not the default or a proven live-data destination. Its
[security and compliance disclosures](https://neon.com/docs/security/compliance)
do not establish a FedRAMP scope for the candidate configurations.
[Spanner's PostgreSQL interface](https://docs.cloud.google.com/spanner/docs/postgresql-interface)
does not implement all PostgreSQL features; revisit it if the product needs
one consistent write workload across regions, not merely because it serves
many jurisdictions. A warehouse is not the transaction store.

## Future regulated use

- [7 CFR 272.1(c) and (f)](https://www.ecfr.gov/current/title-7/section-272.1)
  restrict SNAP applicant/recipient disclosures and set state-agency
  program-record requirements. Do not share SNAP case records across programs
  merely because a resident uses the same account.
- [42 CFR part 431, subpart F](https://www.ecfr.gov/current/title-42/chapter-IV/subchapter-C/part-431/subpart-F)
  restricts Medicaid applicant and beneficiary uses and disclosures; the
  [document-retention review](../document-retention-authority-review.md) maps
  separate state-agency and preparer duties. Determine which agency, source,
  contract and records schedule govern the platform's copy before collecting.
- [IRS cloud guidance and Publication 1075](https://www.irs.gov/privacy-disclosure/cloud-computing-environment)
  apply when the agency handles covered federal tax information (FTI).
  The IRS calls for at least the Moderate-equivalent FedRAMP level for in-scope
  cloud offerings and recommends maximum feasible separation of FTI. Its
  [integrated eligibility guidance](https://www.irs.gov/privacy-disclosure/protecting-federal-tax-information-fti-in-integrated-eligibility-systems-ies)
  also describes specific limits on contractor access for certain IRS/SSA
  matches. Use a separate approved FTI boundary if an authorized flow requires
  it. Do not classify all resident-submitted tax inputs as FTI, and do not
  assume a vendor is allowed to receive it.
- The [FedRAMP Marketplace listing](https://www.fedramp.gov/marketplace/products/FR1805751477)
  shows Google Services as Class D (High) and lists Cloud SQL and AlloyDB.
  [Google's scope](https://docs.cloud.google.com/architecture/security/fedramp-dod-compliance-scope)
  and [configuration guidance](https://cloud.google.com/security/compliance/fedramp)
  explain the covered services, regions, and Assured Workloads requirements.
  This is not approval of the complete app: the intended host, networking,
  identity, backup, object storage, keys, logging, support access and data
  exports must also be assessed within the applicable boundary.
- Use [NIST SP 800-53 Rev. 5](https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final)
  as an independent design baseline, including AC-3/AC-6 for access,
  AU-9 for audit protection, and CP-9/CP-10 for backup and recovery. Apply
  the actual agency and contract requirements before accepting real records.

## If a storage change is approved later

These are safeguards for a future implementation, not work to start now.

1. Select the provider, project, operating owner, region, spending limit,
   and app network path explicitly. Do not provision resources from this
   report.
2. After approval of those details, rehearse on copies: a platform database
   and two agency databases, each with its own restricted runtime role.
   Check wrong-agency host and credential rejection; prove the platform role
   cannot directly read case data and migration/admin roles are not used for
   requests. Preserve authorized cross-agency use through the app's existing
   time-limited and audited workflow, not an unrestricted database login.
3. Compare table and row inventories, IDs/foreign keys, decision snapshots,
   rule and audit hashes, upload checksums, and data labels. Verify current
   and externally retained audit heads, where available; an in-store
   hash chain alone cannot prove that its tail was never shortened. Exercise
   signed-in workflows and restore only one agency's database and matching
   object versions to an isolated target while verifying the other agency
   is unchanged. Confirm least-privilege access, audit exports and retention.
4. Confirm the rest of the store-by-store import, restore time and acceptable
   data loss, and recovery operator access before cutover. Rehearse a write
   freeze, final reconciliation and rollback. After any new writes, rollback
   must deliberately preserve those writes rather than simply repointing to
   a stale SQLite copy. Keep source originals through acceptance. Live-use
   approval is separate from approval to move test data.

Validation for this review: all 11 SQLite catalogs passed read-only integrity
and foreign-key checks; the development health and catalog endpoints
responded; 23 focused agency isolation, recovery, runtime, source registry,
and platform recovery tests passed. The test harness does not prove real
Clerk sign-in on a managed database. No Google Cloud runtime connection,
managed restore, or load benchmark was performed.

## Disposable storage rehearsal

Run `npm run development:rehearse-agency-storage` on a non-root development
machine with PostgreSQL 16 tools (`initdb`, `pg_ctl`, `psql`, `pg_dump`,
`pg_restore`) and OpenSSL. It creates an empty, loopback-only cluster in a
private system temporary directory. It does not read app data, connect to
existing database servers, use stored secrets, or provision a managed
service. Its temporary certificates and database are removed on cleanup.

| Boundary | Executable check | What remains |
| --- | --- | --- |
| Platform and agency databases | PostgreSQL verifies distinct TLS client certificates and grants each runtime identity access only to its own database. Both directions of cross-agency access fail, a wrong certificate cannot sign in as another agency, switching roles fails, and the platform cannot read either agency's test cases. | Connect the actual application through one scoped identity per agency, restrict runtime and operator credentials, and prove that all connected services honor the boundary in the chosen deployment. |
| Agency-specific recovery | Dump Alpha, change the original, and restore into a fresh database. Reapply scoped grants and verify that Beta and the platform still cannot connect to the restored store, Beta's record is unchanged, and the original was not overwritten. | Schedule managed backups, confirm keys and retention, and prove database and document recovery together in the selected environment. A logical restore into a clean local database is not managed point-in-time recovery. |
| Documents and support | Existing app tests independently verify cross-agency document denial, recovery of local uploads, and expiry and revocation of audited platform access. | Verify the actual object-storage credentials and the authorization path for temporary support access in the deployment. The rehearsal does not claim cloud object-storage isolation or real-session browser coverage. |

The rehearsal uses PostgreSQL's documented [database grants](https://www.postgresql.org/docs/16/ddl-priv.html),
[certificate authentication](https://www.postgresql.org/docs/16/auth-cert.html), and
[single-database dump and restore](https://www.postgresql.org/docs/16/backup-dump.html).
It is a test of the proposed storage boundary, not a port of the current
SQLite-backed app. Do not enable live profiles or accept real records on
the strength of this rehearsal.
