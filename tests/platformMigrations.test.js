import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { applyPlatformMigrations } from '../src/platform/platformMigrations.js';

function withTempDir(run) {
  const dir = mkdtempSync(join(tmpdir(), 'platform-migrations-'));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function openMemoryDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  return db;
}

test('applyPlatformMigrations applies migrations once, verifies checksums, and rejects drift or missing files', () => {
  withTempDir((dir) => {
    const db = openMemoryDb();
    try {
      const m1 = join(dir, '0001_init.sql');
      writeFileSync(m1, 'CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL);\n');

      const first = applyPlatformMigrations(db, () => new Date('2026-12-09T00:00:00.000Z'), { directory: dir });
      assert.equal(first.length, 1);
      assert.equal(first[0].id, '0001_init');

      // Re-running is idempotent
      const second = applyPlatformMigrations(db, () => new Date('2026-12-09T01:00:00.000Z'), { directory: dir });
      assert.equal(second.length, 1);
      assert.equal(second[0].appliedAt, '2026-12-09T00:00:00.000Z');

      // Editing an already-applied migration fails closed
      writeFileSync(m1, 'CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL, extra TEXT);\n');
      assert.throws(() => applyPlatformMigrations(db, () => new Date(), { directory: dir }),
        /Applied platform migration 0001_init has changed/);

      // Restoring the original content passes again
      writeFileSync(m1, 'CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT NOT NULL);\n');
      assert.equal(applyPlatformMigrations(db, () => new Date(), { directory: dir }).length, 1);

      // Deleting an already-applied migration fails closed
      unlinkSync(m1);
      assert.throws(() => applyPlatformMigrations(db, () => new Date(), { directory: dir }),
        /Applied platform migration 0001_init is missing from disk/);
    } finally {
      db.close();
    }
  });
});

test('applyPlatformMigrations rejects duplicate prefixes, invalid filenames, and out-of-order migrations', () => {
  withTempDir((dir) => {
    const db = openMemoryDb();
    try {
      writeFileSync(join(dir, '0002_second.sql'), 'CREATE TABLE second_t (id INTEGER PRIMARY KEY);\n');
      applyPlatformMigrations(db, () => new Date(), { directory: dir });

      // Inserting 0001 after 0002 is already applied must fail closed
      writeFileSync(join(dir, '0001_first.sql'), 'CREATE TABLE first_t (id INTEGER PRIMARY KEY);\n');
      assert.throws(() => applyPlatformMigrations(db, () => new Date(), { directory: dir }),
        /Unapplied platform migration 0001_first precedes an already-applied migration/);
      unlinkSync(join(dir, '0001_first.sql'));

      // Duplicate numeric prefix must fail closed
      writeFileSync(join(dir, '0002_duplicate.sql'), 'CREATE TABLE dup_t (id INTEGER PRIMARY KEY);\n');
      assert.throws(() => applyPlatformMigrations(db, () => new Date(), { directory: dir }),
        /Duplicate platform migration number 0002/);
      unlinkSync(join(dir, '0002_duplicate.sql'));

      // Invalid .sql filename must fail closed
      writeFileSync(join(dir, 'bad-name.sql'), 'SELECT 1;\n');
      assert.throws(() => applyPlatformMigrations(db, () => new Date(), { directory: dir }),
        /Invalid platform migration filename/);
    } finally {
      db.close();
    }
  });
});

test('applyPlatformMigrations rolls back atomically on SQL error or foreign key violation', () => {
  withTempDir((dir) => {
    const db = openMemoryDb();
    try {
      writeFileSync(join(dir, '0001_parent.sql'), 'CREATE TABLE parents (id INTEGER PRIMARY KEY);\n');
      writeFileSync(join(dir, '0002_broken.sql'),
        'CREATE TABLE partial_table (id INTEGER PRIMARY KEY);\nINSERT INTO missing_table VALUES (1);\n');

      assert.throws(() => applyPlatformMigrations(db, () => new Date(), { directory: dir }));
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name);
      assert.equal(tables.includes('partial_table'), false);
      assert.equal(tables.includes('parents'), false);
    } finally {
      db.close();
    }
  });
});
