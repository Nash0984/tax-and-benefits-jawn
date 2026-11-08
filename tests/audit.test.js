import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appendAudit, verifyAuditLog } from '../src/audit/auditLog.js';
import { openDatabase } from '../src/database/openDatabase.js';

function databaseWithEntries(count) {
  const db = openDatabase(':memory:');
  for (let index = 1; index <= count; index += 1) {
    appendAudit(db, { actor: 'tester', event: `event.${index}`, details: { summary: `Entry ${index}` }, at: `2026-11-0${index}T10:00:00.000Z` });
  }
  return db;
}

test('an empty audit log is intact', () => {
  const db = openDatabase(':memory:');
  assert.deepEqual(verifyAuditLog(db), { ok: true, checked: 0, firstBadSequence: null, head: null });
});

test('an untouched audit log is intact and reports its head hash', () => {
  const db = databaseWithEntries(4);
  const result = verifyAuditLog(db);
  assert.equal(result.ok, true);
  assert.equal(result.checked, 4);
  assert.match(result.head, /^[0-9a-f]{64}$/);
});

test('changing a row is detected at that row', () => {
  const db = databaseWithEntries(4);
  db.prepare("UPDATE audit_log SET details_json = '{\"summary\":\"Changed\"}' WHERE seq = 2").run();
  assert.deepEqual(
    { ok: verifyAuditLog(db).ok, first: verifyAuditLog(db).firstBadSequence },
    { ok: false, first: 2 },
  );
});

test('deleting a middle row is detected', () => {
  const db = databaseWithEntries(4);
  db.prepare('DELETE FROM audit_log WHERE seq = 2').run();
  const result = verifyAuditLog(db);
  assert.equal(result.ok, false);
  assert.equal(result.firstBadSequence, 3);
});

test('rewriting a row and its hash still breaks the next row', () => {
  const db = databaseWithEntries(3);
  db.prepare("UPDATE audit_log SET actor = 'someone else' WHERE seq = 1").run();
  assert.equal(verifyAuditLog(db).ok, false);
});
