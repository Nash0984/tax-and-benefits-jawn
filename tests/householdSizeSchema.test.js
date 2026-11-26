import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../src/database/openDatabase.js';

test('case schema update preserves existing rows and accepts sizes supported by policy data', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'household-size-schema-'));
  const path = join(directory, 'app.db');
  let db;
  t.after(() => {
    db?.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const previous = new DatabaseSync(path);
  previous.exec(`CREATE TABLE cases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_number TEXT NOT NULL UNIQUE,
    household_name TEXT NOT NULL,
    applied_on TEXT NOT NULL,
    due_on TEXT NOT NULL,
    household_size INTEGER NOT NULL CHECK (household_size BETWEEN 1 AND 17),
    has_elderly_or_disabled INTEGER NOT NULL DEFAULT 0 CHECK (has_elderly_or_disabled IN (0, 1)),
    categorically_eligible INTEGER NOT NULL DEFAULT 0 CHECK (categorically_eligible IN (0, 1)),
    unearned_income INTEGER NOT NULL DEFAULT 0 CHECK (unearned_income >= 0),
    shelter_costs INTEGER NOT NULL DEFAULT 0 CHECK (shelter_costs >= 0),
    dependent_care INTEGER NOT NULL DEFAULT 0 CHECK (dependent_care >= 0),
    medical_expenses INTEGER NOT NULL DEFAULT 0 CHECK (medical_expenses >= 0),
    reported_monthly_income INTEGER NOT NULL CHECK (reported_monthly_income >= 0),
    status TEXT NOT NULL CHECK (status IN ('awaiting_applicant', 'needs_confirmation', 'ready', 'decided', 'with_supervisor')),
    created_at TEXT NOT NULL
  )`);
  previous.exec(`CREATE TABLE case_related_records (
    id INTEGER PRIMARY KEY,
    case_id INTEGER NOT NULL REFERENCES cases(id),
    detail TEXT NOT NULL
  )`);
  previous.exec('PRAGMA foreign_keys = ON');
  previous.prepare(`INSERT INTO cases (
    application_number, household_name, applied_on, due_on, household_size,
    reported_monthly_income, status, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    'existing-case', 'Existing household', '2026-01-01', '2026-01-31', 3, 1200, 'ready', '2026-01-01T00:00:00.000Z',
  );
  previous.prepare('INSERT INTO case_related_records (case_id, detail) SELECT id, ? FROM cases WHERE application_number=?')
    .run('preserved evidence reference', 'existing-case');
  previous.close();

  db = openDatabase(path);
  assert.equal(db.prepare('SELECT household_size FROM cases WHERE application_number=?').get('existing-case').household_size, 3);
  assert.equal(db.prepare('SELECT detail FROM case_related_records').get().detail, 'preserved evidence reference');
  db.prepare(`INSERT INTO cases (
    application_number, household_name, applied_on, due_on, household_size,
    reported_monthly_income, status, created_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    'large-household-case', 'Larger household', '2026-10-01', '2026-10-31', 18, 3608, 'ready', '2026-10-01T00:00:00.000Z',
  );
  const caseId = db.prepare('SELECT id FROM cases WHERE application_number=?').get('large-household-case').id;
  assert.ok(caseId > db.prepare('SELECT id FROM cases WHERE application_number=?').get('existing-case').id);
  db.prepare('INSERT INTO income_records (case_id, source, submitted_at) VALUES (?, ?, ?)')
    .run(caseId, 'pay_statement', '2026-10-02T00:00:00.000Z');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
