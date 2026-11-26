import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { migrateBenefitInterviewSchema } from '../src/resident/benefitInterviewSchema.js';
import { migrateResidentCaseLinkSchema } from '../src/resident/residentCaseLinkSchema.js';

test('resident case-link migration preserves old links but does not treat unknown proof as verified', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE resident_case_links (
      id INTEGER PRIMARY KEY, membership_id INTEGER NOT NULL, case_kind TEXT NOT NULL,
      case_key TEXT NOT NULL, proofed_at TEXT NOT NULL, created_at TEXT NOT NULL, disabled_at TEXT
    );
    INSERT INTO resident_case_links VALUES (1, 4, 'program-case', 'case-old', '2026-01-01', '2026-01-01', NULL);`);

    migrateResidentCaseLinkSchema(db);
    migrateResidentCaseLinkSchema(db);

    assert.deepEqual({ ...db.prepare('SELECT id,membership_id,case_key,proof_method AS proofMethod FROM resident_case_links').get() },
      { id: 1, membership_id: 4, case_key: 'case-old', proofMethod: 'legacy_unverified' });
  } finally {
    db.close();
  }
});

test('benefit-interview migration preserves drafts and initializes identity selection as new', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE resident_benefit_interviews (
      id TEXT PRIMARY KEY, agency_id TEXT NOT NULL, membership_id INTEGER NOT NULL,
      version INTEGER NOT NULL DEFAULT 1, step INTEGER NOT NULL DEFAULT 0,
      answers_json TEXT NOT NULL DEFAULT '{}', programs_json TEXT NOT NULL DEFAULT '[]',
      receipt_json TEXT, submitted_version INTEGER, updated_at TEXT NOT NULL
    );
    INSERT INTO resident_benefit_interviews (id,agency_id,membership_id,answers_json,programs_json,updated_at)
      VALUES ('draft-old','agency-a',3,'{"firstName":"Sample"}','["SNAP"]','2026-01-01');`);

    migrateBenefitInterviewSchema(db);
    migrateBenefitInterviewSchema(db);

    const draft = db.prepare(`SELECT id,answers_json AS answers,programs_json AS programs,
      identity_proof_case_id AS identityProofCaseId FROM resident_benefit_interviews`).get();
    assert.deepEqual({ ...draft }, {
      id: 'draft-old', answers: '{"firstName":"Sample"}', programs: '["SNAP"]', identityProofCaseId: null,
    });
  } finally {
    db.close();
  }
});
