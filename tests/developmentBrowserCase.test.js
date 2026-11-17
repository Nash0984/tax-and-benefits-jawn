import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/database/openDatabase.js';
import { acquireDevelopmentBrowserCase } from '../src/seed/developmentBrowserCase.js';
import { appendAudit, verifyAuditLog } from '../src/audit/auditLog.js';
import { createProgramCaseService } from '../src/programs/programCaseService.js';
import { createAiProviderRegistry } from '../src/ai/providerRegistry.js';
import { createDocumentStore } from '../src/documents/documentStore.js';

function setup(t) {
  const previous = { NODE_ENV: process.env.NODE_ENV, CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY };
  process.env.NODE_ENV = 'test';
  process.env.CLERK_SECRET_KEY = 'sk_test_synthetic_browser_lifecycle';
  const db = openDatabase(':memory:');
  t.after(() => {
    db.close();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return db;
}
const acquire = (db, agencyId = 'california-demo') => acquireDevelopmentBrowserCase({ db, agencyId });
const count = (db) => db.prepare('SELECT count(*) AS n FROM program_cases').get().n;

test('repeated acquisition is bounded, agency-scoped and retains evidence and the audit prefix', (t) => {
  const db = setup(t);
  const first = acquire(db);
  const directory = mkdtempSync(join(tmpdir(), 'browser-case-evidence-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const documentStore = createDocumentStore(directory);
  const service = createProgramCaseService({
    db, agencyId: 'california-demo', environment: 'synthetic',
    documentStore,
    providerRegistry: createAiProviderRegistry([]),
    providerSettings: { read: () => ({ revision: 1, policy: { enabled: false, profiles: [], taskRoutes: {} } }) },
  });
  const pkg = service.catalog().packages.find((item) => item.programCode === 'ca_medicaid');
  const unrelated = service.create({ packageId: pkg.id, policyDate: '2026-11-17' }, { id: 987 });
  let view = service.read(first.id);
  view = service.requestInformation(first.id, { version: view.version,
    items: ['Preserve this synthetic retained request.'], responsibleParty: 'applicant', dueOn: null }, { id: 987 });
  const originalCase = db.prepare('SELECT * FROM program_cases WHERE id=?').get(unrelated.id);
  const retained = db.prepare('SELECT * FROM program_case_information_requests WHERE case_id=?').all(first.id);
  const person = { personId: service.read(first.id).personId };
  const event = service.createLifecycleEvent(first.id, { eventType: 'renewal' }, person);
  const bytes = Buffer.from('%PDF-1.4 Synthetic retained browser evidence');
  service.addLifecycleEvidence(first.id, event.id, bytes, 'synthetic-proof.pdf', 'income', person);
  const evidence = db.prepare('SELECT * FROM program_case_lifecycle_evidence').all();
  const revisions = db.prepare('SELECT * FROM program_case_lifecycle_revisions').all();
  db.prepare(`INSERT INTO program_case_decisions(id,case_id,agency_id,decision_json,created_at)
    VALUES('retained-decision',?,'california-demo','{"decision":"approve","note":"Synthetic retained decision"}',?)`)
    .run(first.id, originalCase.created_at);
  const decisions = db.prepare('SELECT * FROM program_case_decisions').all();
  appendAudit(db, { actor: 'synthetic-retention-test', event: 'retained.evidence', details: { caseId: first.id } });
  const audit = db.prepare('SELECT * FROM audit_log ORDER BY seq').all();
  for (let run = 0; run < 12; run += 1) assert.equal(acquire(db).id, first.id);
  assert.equal(count(db), 2);
  assert.deepEqual(db.prepare('SELECT * FROM program_cases WHERE id=?').get(unrelated.id), originalCase);
  assert.deepEqual(db.prepare('SELECT * FROM program_case_information_requests WHERE case_id=?').all(first.id), retained);
  assert.deepEqual(db.prepare('SELECT * FROM program_case_decisions').all(), decisions);
  assert.deepEqual(db.prepare('SELECT * FROM program_case_lifecycle_evidence').all(), evidence);
  assert.deepEqual(db.prepare('SELECT * FROM program_case_lifecycle_revisions').all(), revisions);
  assert.deepEqual(documentStore.read(evidence[0].stored_name), bytes);
  assert.deepEqual(db.prepare('SELECT * FROM audit_log ORDER BY seq').all(), audit);
  const other = acquire(db, 'oregon-demo');
  assert.notEqual(other.id, first.id);
  assert.equal(acquire(db, 'oregon-demo').id, other.id);
  assert.equal(count(db), 3);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('notice and information browser journeys keep separate, stable synthetic cases', (t) => {
  const db = setup(t);
  const information = acquire(db);
  const notice = acquireDevelopmentBrowserCase({ db, agencyId: 'california-demo', purpose: 'notice' });
  assert.notEqual(notice.id, information.id);
  assert.equal(acquireDevelopmentBrowserCase({ db, agencyId: 'california-demo', purpose: 'notice' }).id, notice.id);
  assert.equal(count(db), 2);
  assert.throws(() => acquireDevelopmentBrowserCase({ db, agencyId: 'california-demo', purpose: 'unknown' }),
    /registered synthetic browser journey/);
  assert.equal(count(db), 2);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('unregistered cases cannot be adopted and mismatched ownership cannot create replacements', (t) => {
  const db = setup(t);
  const first = acquire(db);
  const original = db.prepare('SELECT * FROM program_cases WHERE id=?').get(first.id);
  // An unregistered case with a plausible browser-looking identity is not proof.
  db.prepare(`INSERT INTO program_cases
    (id,agency_id,reference,person_id,package_id,package_hash,program_code,jurisdiction_code,policy_date,created_at,updated_at)
    VALUES('unregistered','california-demo','P-BROWSER','unregistered-person',?,?,?,?,?,?,?)`)
    .run(original.package_id, original.package_hash, original.program_code, original.jurisdiction_code,
      original.policy_date, original.created_at, original.updated_at);
  db.prepare("UPDATE development_browser_cases SET case_id='unregistered' WHERE agency_id='california-demo'").run();
  assert.throws(() => acquire(db), /provenance/);
  assert.equal(count(db), 2);
  db.prepare('UPDATE development_browser_cases SET case_id=? WHERE agency_id=?').run(first.id, 'california-demo');
  db.prepare("UPDATE program_cases SET agency_id='oregon-demo' WHERE id=?").run(first.id);
  assert.throws(() => acquire(db), /unavailable/);
  assert.equal(count(db), 2);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('production, live identity keys and unconfigured agencies are refused before registry writes', (t) => {
  const db = setup(t);
  process.env.NODE_ENV = 'production';
  assert.throws(() => acquire(db), /development mode/);
  process.env.NODE_ENV = 'test';
  process.env.CLERK_SECRET_KEY = 'sk_live_synthetic_not_a_key';
  assert.throws(() => acquire(db), /development mode/);
  process.env.CLERK_SECRET_KEY = 'sk_test_synthetic_browser_lifecycle';
  for (const agencyId of ['unregistered-demo', '../california-demo', '', null]) {
    assert.throws(() => acquire(db, agencyId), /configured synthetic/);
  }
  assert.equal(count(db), 0);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='development_browser_cases'").get(), undefined);
});

test('a changed source hash refuses reuse without destroying records or allocating a new case', (t) => {
  const db = setup(t);
  const first = acquire(db);
  db.prepare("UPDATE program_cases SET package_hash='changed' WHERE id=?").run(first.id);
  assert.throws(() => acquire(db), /provenance or source changed/);
  assert.equal(count(db), 1);
  assert.equal(verifyAuditLog(db).ok, true);
});

test('a lost registry refuses replacement and registration failures roll back case creation and audit', (t) => {
  const db = setup(t);
  acquire(db);
  const priorAudit = db.prepare('SELECT * FROM audit_log').all();
  db.exec('DELETE FROM development_browser_cases');
  assert.throws(() => acquire(db), /registry is missing/);
  assert.equal(count(db), 1);
  assert.deepEqual(db.prepare('SELECT * FROM audit_log').all(), priorAudit);
  db.exec(`CREATE TRIGGER refuse_browser_registration BEFORE INSERT ON development_browser_cases
    BEGIN SELECT RAISE(ABORT, 'synthetic registration failure'); END`);
  assert.throws(() => acquire(db, 'oregon-demo'), /registration failure/);
  assert.equal(count(db), 1, 'failed ownership registration rolls back the new case');
  assert.deepEqual(db.prepare('SELECT * FROM audit_log').all(), priorAudit);
  assert.equal(verifyAuditLog(db).ok, true);
});
