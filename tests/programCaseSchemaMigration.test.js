import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { migrateProgramCaseSchema } from '../src/programs/programCaseSchema.js';

test('case schema upgrade keeps linked history and permits a person case per program and jurisdiction', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE partners(id TEXT PRIMARY KEY);
    CREATE TABLE program_cases (
      id TEXT PRIMARY KEY, agency_id TEXT NOT NULL, reference TEXT NOT NULL, person_id TEXT NOT NULL UNIQUE,
      package_id TEXT NOT NULL, package_hash TEXT NOT NULL, program_code TEXT NOT NULL,
      jurisdiction_code TEXT NOT NULL, policy_date TEXT NOT NULL, facts_json TEXT NOT NULL DEFAULT '{}',
      version INTEGER NOT NULL DEFAULT 1,
      state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','provided','evaluated','decided','submitted')),
      attestation_json TEXT, decision_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE program_case_filings (
      id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES program_cases(id), agency_id TEXT NOT NULL,
      input_hash TEXT NOT NULL, snapshot_json TEXT NOT NULL, actor TEXT NOT NULL, filed_at TEXT NOT NULL
    );
    INSERT INTO program_cases(id,agency_id,reference,person_id,package_id,package_hash,program_code,jurisdiction_code,
      policy_date,created_at,updated_at) VALUES
      ('case-one','agency-one','P-ONE','person-one','package-one','hash-one','SNAP','PA','2026-11-10','2026-11-10','2026-11-10');
    INSERT INTO program_case_filings(id,case_id,agency_id,input_hash,snapshot_json,actor,filed_at) VALUES
      ('filing-one','case-one','agency-one','hash','{}','person:person-one','2026-11-10');
  `);

  migrateProgramCaseSchema(db);

  assert.deepEqual({ ...db.prepare(`SELECT f.id,c.person_id,c.program_code,c.jurisdiction_code
    FROM program_case_filings f JOIN program_cases c ON c.id=f.case_id`).get() },
  { id: 'filing-one', person_id: 'person-one', program_code: 'SNAP', jurisdiction_code: 'PA' });
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);

  const addCase = db.prepare(`INSERT INTO program_cases
    (id,agency_id,reference,person_id,package_id,package_hash,program_code,jurisdiction_code,policy_date,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
  addCase.run('case-two', 'agency-one', 'P-TWO', 'person-one', 'package-two', 'hash-two',
    'TANF', 'PA', '2026-11-10', '2026-11-10', '2026-11-10');
  addCase.run('case-three', 'agency-one', 'P-THREE', 'person-one', 'package-three', 'hash-three',
    'SNAP', 'CA', '2026-11-10', '2026-11-10', '2026-11-10');
  assert.throws(() => addCase.run('case-four', 'agency-one', 'P-FOUR', 'person-one', 'package-four', 'hash-four',
    'SNAP', 'PA', '2026-11-10', '2026-11-10', '2026-11-10'), /UNIQUE constraint failed/);
});
