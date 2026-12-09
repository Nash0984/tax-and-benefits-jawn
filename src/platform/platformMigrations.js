import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), 'migrations');
const MIGRATION_FILE = /^(\d{4})_[a-z0-9_]+\.sql$/;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function readMigrationFiles(directory) {
  const entries = readdirSync(directory).sort();
  const seenPrefixes = new Set();
  const migrations = [];

  for (const file of entries) {
    if (!file.endsWith('.sql')) continue;
    const match = MIGRATION_FILE.exec(file);
    if (!match) {
      throw new Error(`Invalid platform migration filename: ${file}.`);
    }
    const prefix = Number(match[1]);
    if (seenPrefixes.has(prefix)) {
      throw new Error(`Duplicate platform migration number ${match[1]}: ${file}.`);
    }
    seenPrefixes.add(prefix);
    const bytes = readFileSync(join(directory, file));
    migrations.push({
      id: file.slice(0, -4),
      prefix,
      sql: bytes.toString('utf8'),
      checksum: sha256(bytes),
    });
  }

  return migrations;
}

export function applyPlatformMigrations(db, clock = () => new Date(), { directory = MIGRATIONS_DIRECTORY } = {}) {
  const migrations = readMigrationFiles(directory);
  const byId = new Map(migrations.map((migration) => [migration.id, migration]));

  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS platform_schema_migrations (
      migration_id TEXT PRIMARY KEY,
      checksum_sha256 TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )`);

    const appliedRows = db.prepare(`SELECT migration_id AS id, checksum_sha256 AS checksum
      FROM platform_schema_migrations ORDER BY migration_id`).all();
    const applied = new Map(appliedRows.map((row) => [row.id, row.checksum]));

    let highestAppliedPrefix = -1;
    for (const row of appliedRows) {
      const migration = byId.get(row.id);
      if (!migration) {
        throw new Error(`Applied platform migration ${row.id} is missing from disk.`);
      }
      if (row.checksum !== migration.checksum) {
        throw new Error(`Applied platform migration ${row.id} has changed.`);
      }
      if (migration.prefix > highestAppliedPrefix) highestAppliedPrefix = migration.prefix;
    }

    let appliedNew = false;
    for (const migration of migrations) {
      if (applied.has(migration.id)) continue;
      if (migration.prefix < highestAppliedPrefix) {
        throw new Error(`Unapplied platform migration ${migration.id} precedes an already-applied migration.`);
      }
      db.exec(migration.sql);
      db.prepare(`INSERT INTO platform_schema_migrations
        (migration_id,checksum_sha256,applied_at) VALUES (?,?,?)`)
        .run(migration.id, migration.checksum, clock().toISOString());
      highestAppliedPrefix = migration.prefix;
      appliedNew = true;
    }

    if (appliedNew) {
      const fkViolations = db.prepare('PRAGMA foreign_key_check').all();
      if (fkViolations.length > 0) {
        throw new Error(`Platform migration left ${fkViolations.length} foreign key violation(s).`);
      }
    }

    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* transaction may already be rolled back */ }
    throw error;
  }

  return db.prepare(`SELECT migration_id AS id, checksum_sha256 AS checksum,
    applied_at AS appliedAt FROM platform_schema_migrations ORDER BY migration_id`).all();
}
