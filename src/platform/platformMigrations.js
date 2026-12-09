import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), 'migrations');
const sha256 = (content) => createHash('sha256').update(content).digest('hex');

function ensureMigrationLedger(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS platform_schema_migrations (
    migration_id TEXT PRIMARY KEY,
    checksum_sha256 TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`);
}

export function applyPlatformMigrations(db, clock = () => new Date()) {
  ensureMigrationLedger(db);
  const files = readdirSync(MIGRATIONS_DIRECTORY)
    .filter((file) => /^\d{4}_[a-z0-9_]+\.sql$/.test(file))
    .sort();

  for (const file of files) {
    const migrationId = file.slice(0, -4);
    const sql = readFileSync(join(MIGRATIONS_DIRECTORY, file), 'utf8');
    const checksum = sha256(sql);
    const recorded = db.prepare(`SELECT checksum_sha256 AS checksum
      FROM platform_schema_migrations WHERE migration_id=?`).get(migrationId);
    if (recorded) {
      if (recorded.checksum !== checksum) {
        throw new Error(`Applied platform migration ${migrationId} has changed.`);
      }
      continue;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      db.prepare(`INSERT INTO platform_schema_migrations
        (migration_id,checksum_sha256,applied_at) VALUES (?,?,?)`)
        .run(migrationId, checksum, clock().toISOString());
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return db.prepare(`SELECT migration_id AS id, checksum_sha256 AS checksum,
    applied_at AS appliedAt FROM platform_schema_migrations ORDER BY migration_id`).all();
}
