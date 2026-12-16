import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATION_FILE_PATTERN = /^(\d{4,8}_[a-z0-9_]+)\.sql$/;

export function loadOrderedMigrations(migrationsDirectory) {
  const entries = readdirSync(migrationsDirectory)
    .filter((name) => MIGRATION_FILE_PATTERN.test(name))
    .sort();
  return entries.map((filename) => {
    const sql = readFileSync(join(migrationsDirectory, filename), 'utf8');
    const sha256 = createHash('sha256').update(sql, 'utf8').digest('hex');
    return Object.freeze({
      id: filename.replace(/\.sql$/, ''),
      filename,
      sql,
      sha256,
    });
  });
}

export function applySqliteSchemaReleases(db, migrations) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_releases (
      migration_id TEXT PRIMARY KEY,
      sha256 TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = [];
  const skipped = [];
  const selectExisting = db.prepare('SELECT sha256 FROM schema_releases WHERE migration_id = ?');
  const insertRelease = db.prepare('INSERT INTO schema_releases (migration_id, sha256, applied_at) VALUES (?, ?, ?)');

  for (const migration of migrations) {
    const existing = selectExisting.get(migration.id);
    if (existing) {
      if (existing.sha256 !== migration.sha256) {
        throw new Error(`Migration checksum mismatch for ${migration.id}: expected ${existing.sha256}, found ${migration.sha256}.`);
      }
      skipped.push(migration.id);
      continue;
    }

    db.exec('PRAGMA foreign_keys = ON; BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      insertRelease.run(migration.id, migration.sha256, new Date().toISOString());
      db.exec('COMMIT');
      applied.push(migration.id);
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return Object.freeze({ applied, skipped });
}

export async function applyPostgresSchemaReleases(pool, migrations) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_releases (
      migration_id TEXT PRIMARY KEY,
      sha256 TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const applied = [];
  const skipped = [];
  for (const migration of migrations) {
    const existing = await pool.query(
      'SELECT sha256 FROM schema_releases WHERE migration_id = $1',
      [migration.id],
    );
    if (existing.rows.length > 0) {
      if (existing.rows[0].sha256 !== migration.sha256) {
        throw new Error(`Migration checksum mismatch for ${migration.id}: expected ${existing.rows[0].sha256}, found ${migration.sha256}.`);
      }
      skipped.push(migration.id);
      continue;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(migration.sql);
      await client.query(
        'INSERT INTO schema_releases (migration_id, sha256) VALUES ($1, $2)',
        [migration.id, migration.sha256],
      );
      await client.query('COMMIT');
      applied.push(migration.id);
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Preserve the original migration failure.
      }
      throw error;
    } finally {
      client.release();
    }
  }

  return Object.freeze({ applied, skipped });
}
