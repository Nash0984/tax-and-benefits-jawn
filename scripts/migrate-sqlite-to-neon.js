import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createPostgresPool, withPostgresTransaction } from '../src/database/postgresPool.js';
import { applyPlatformSchema, applyPlatformSeed } from '../src/database/postgresSetup.js';

const GENESIS_HASH = '0'.repeat(64);

const TABLES_IN_DEPENDENCY_ORDER = Object.freeze([
  'platform_owner_accounts',
  'platform_setup',
  'audit_log',
  'platform_rule_source',
  'platform_contact_provider_selection',
  'platform_authority_snapshot',
  'platform_authority_record',
  'adaptive_interview_drafts',
  'workspace_preferences',
  'verified_program_references',
  'program_parameter_candidate_batches',
  'program_reference_releases',
  'program_reference_publishers',
  'program_reference_suggestions',
  'program_reference_coverage_gap_reports',
  'federal_snap_screening_references',
  'federal_snap_screening_reference_versions',
  'platform_agency_registry',
  'platform_agency_identity_history',
  'platform_agency_program_relationships',
  'platform_agency_jurisdiction_authorities',
  'platform_agency_rule_attributions',
  'platform_agency_scope_reviews',
  'platform_agency_services',
  'platform_agency_service_history',
]);

const IDENTITY_SEQUENCES = Object.freeze([
  { table: 'audit_log', column: 'seq' },
  { table: 'program_reference_releases', column: 'sequence' },
  { table: 'federal_snap_screening_reference_versions', column: 'sequence' },
]);

function quoteIdent(name) {
  return `"${String(name).replaceAll('"', '""')}"`;
}

function hashAuditRow(previousHash, at, actor, event, caseId, detailsJson) {
  return createHash('sha256')
    .update([previousHash, at, actor, event, caseId ?? '', detailsJson].join('\n'))
    .digest('hex');
}

function verifyAuditRows(rows) {
  let expectedPrevious = GENESIS_HASH;
  for (const row of rows) {
    const caseId = row.case_id === null || row.case_id === undefined ? null : Number(row.case_id);
    const recomputed = hashAuditRow(row.previous_hash, row.at, row.actor, row.event, caseId, row.details_json);
    if (row.previous_hash !== expectedPrevious || row.hash !== recomputed) {
      return { ok: false, checked: rows.length, firstBadSequence: Number(row.seq), head: null };
    }
    expectedPrevious = row.hash;
  }
  return { ok: true, checked: rows.length, firstBadSequence: null, head: rows.length > 0 ? expectedPrevious : null };
}

function copySqliteSnapshot(sourcePath) {
  const dir = mkdtempSync(join(tmpdir(), 'neon-migrate-'));
  for (const suffix of ['', '-wal', '-shm']) {
    const candidate = `${sourcePath}${suffix}`;
    if (existsSync(candidate)) {
      copyFileSync(candidate, join(dir, `platform.db${suffix}`));
    }
  }
  return { dir, dbPath: join(dir, 'platform.db') };
}

async function run() {
  const sqlitePath = resolve(process.argv[2] ?? join(process.cwd(), 'data', 'platform.db'));
  if (!existsSync(sqlitePath)) {
    throw new Error(`Source SQLite database not found at ${sqlitePath}`);
  }

  const snapshot = copySqliteSnapshot(sqlitePath);
  const sqlite = new DatabaseSync(snapshot.dbPath);
  const pool = createPostgresPool();

  try {
    await applyPlatformSchema(pool);

    const sqliteAuditRows = sqlite
      .prepare('SELECT seq, at, actor, event, case_id, details_json, previous_hash, hash FROM audit_log ORDER BY seq')
      .all();
    const sqliteAuditCheck = verifyAuditRows(sqliteAuditRows);
    if (!sqliteAuditCheck.ok) {
      throw new Error(`Source SQLite audit_log failed hash verification at seq ${sqliteAuditCheck.firstBadSequence}`);
    }

    const sqliteCounts = {};
    const insertedCounts = {};

    await withPostgresTransaction(pool, async (client) => {
      for (const table of TABLES_IN_DEPENDENCY_ORDER) {
        const exists = sqlite
          .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
          .get(table);
        if (!exists) {
          sqliteCounts[table] = 0;
          insertedCounts[table] = 0;
          continue;
        }
        const columns = sqlite.prepare(`PRAGMA table_info(${quoteIdent(table)})`).all().map((c) => c.name);
        const rows = sqlite.prepare(`SELECT * FROM ${quoteIdent(table)}`).all();
        sqliteCounts[table] = rows.length;
        let inserted = 0;

        if (rows.length > 0) {
          const colList = columns.map(quoteIdent).join(', ');
          const placeholders = columns.map((_, index) => `$${index + 1}`).join(', ');
          const sql = `INSERT INTO ${quoteIdent(table)} (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`;
          for (const row of rows) {
            const values = columns.map((col) => row[col]);
            const result = await client.query(sql, values);
            inserted += result.rowCount ?? 0;
          }
        }
        insertedCounts[table] = inserted;
      }

      for (const { table, column } of IDENTITY_SEQUENCES) {
        await client.query(
          `SELECT setval(pg_get_serial_sequence($1, $2), COALESCE((SELECT MAX(${quoteIdent(column)}) FROM ${quoteIdent(table)}), 1), EXISTS (SELECT 1 FROM ${quoteIdent(table)}))`,
          [table, column],
        );
      }
    });

    await applyPlatformSeed(pool);

    const neonCounts = {};
    const mismatches = [];
    for (const table of TABLES_IN_DEPENDENCY_ORDER) {
      const { rows } = await pool.query(`SELECT COUNT(*)::int AS count FROM ${quoteIdent(table)}`);
      neonCounts[table] = rows[0].count;
      if (neonCounts[table] < sqliteCounts[table]) {
        mismatches.push({ table, sqlite: sqliteCounts[table], neon: neonCounts[table] });
      }
    }

    const { rows: neonAuditRows } = await pool.query(
      'SELECT seq, at, actor, event, case_id, details_json, previous_hash, hash FROM audit_log ORDER BY seq',
    );
    const neonAuditCheck = verifyAuditRows(neonAuditRows);

    if (!neonAuditCheck.ok || neonAuditCheck.head !== sqliteAuditCheck.head) {
      throw new Error(
        `Neon audit_log verification failed (ok=${neonAuditCheck.ok}, checked=${neonAuditCheck.checked}, headMatch=${neonAuditCheck.head === sqliteAuditCheck.head})`,
      );
    }

    if (mismatches.length > 0) {
      throw new Error(`Row count mismatches: ${JSON.stringify(mismatches)}`);
    }

    console.log(JSON.stringify({
      status: 'migrated',
      tablesVerified: TABLES_IN_DEPENDENCY_ORDER.length,
      auditLog: {
        verified: neonAuditCheck.ok,
        rows: neonAuditCheck.checked,
        headMatchesSqlite: neonAuditCheck.head === sqliteAuditCheck.head,
      },
      counts: Object.fromEntries(
        TABLES_IN_DEPENDENCY_ORDER.map((t) => [t, { sqlite: sqliteCounts[t], inserted: insertedCounts[t], neon: neonCounts[t] }]),
      ),
    }, null, 2));
  } finally {
    sqlite.close();
    rmSync(snapshot.dir, { recursive: true, force: true });
    await pool.end();
  }
}

run().catch((error) => {
  console.error(error?.message ?? error);
  process.exit(1);
});
