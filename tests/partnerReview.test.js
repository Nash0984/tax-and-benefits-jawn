import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer } from './helpers/startTestServer.js';

const keys = generateKeyPairSync('ed25519');
const publicKeyPem = keys.publicKey.export({ type: 'spki', format: 'pem' });
let counter = 0;

function hours(recordId, month, amount, extra = {}) {
  counter += 1;
  const record = { schemaVersion: '1.0', recordId, partnerId: 'pantry-9', personId: 'person-9', recordType: 'hours', issuedAt: '2026-11-01T12:00:00Z', hours: { month, activity: 'volunteer', hours: amount }, ...extra };
  return { record, signature: sign(null, Buffer.from(canonicalJson(record), 'utf8'), keys.privateKey).toString('base64') };
}

describe('staff review queue and case ledger', () => {
  let app;
  const review = (partnerId, recordId, body) => app.call(`/api/admin/partner-records/${partnerId}/${recordId}/review`, { method: 'POST', body });
  const months = (from, to) => app.call(`/api/abawd/people/person-9/months?from=${from}&to=${to}`);

  before(async () => {
    app = await startTestServer();
    await app.call('/api/admin/partners', { method: 'POST', body: { id: 'pantry-9', name: 'Ninth Street Pantry', partnerType: 'volunteer_site', publicKeyPem } });
    await app.call('/api/consents', { method: 'POST', body: { personId: 'person-9', partnerId: 'pantry-9' } });
  });
  after(() => app.close());

  test('a received record waits as pending, oldest first, and does not count', async () => {
    assert.equal((await app.call('/api/partner/records', { method: 'POST', body: hours('rec-a', '2026-05', 85) })).json.reviewStatus, 'pending');
    assert.equal((await app.call('/api/partner/records', { method: 'POST', body: hours('rec-b', '2026-06', 40) })).status, 201);
    const queue = await app.call('/api/admin/partner-records');
    assert.deepEqual(queue.json.records.map((r) => r.recordId), ['rec-a', 'rec-b']);
    assert.equal(queue.json.records[0].partnerName, 'Ninth Street Pantry');
    assert.ok(queue.json.records[0].citation.includes('273.24'));
    assert.ok(!('score' in queue.json.records[0]), 'no risk score orders the queue');
    const may = (await months('2026-05', '2026-05')).json.months[0];
    assert.equal(may.status, 'short');
    assert.equal(may.pendingRecords, 1);
  });

  test('approving makes the record count and is written to the audit log', async () => {
    const result = await review('pantry-9', 'rec-a', { decision: 'approve', note: 'Matches the sign-in sheet.' });
    assert.equal(result.status, 200);
    assert.equal(result.json.reviewedBy, 'Test Caseworker');
    assert.equal((await months('2026-05', '2026-05')).json.months[0].status, 'met');
    const audit = app.db.prepare("SELECT details_json FROM audit_log WHERE event = 'partner.record_approved'").all();
    assert.equal(JSON.parse(audit[0].details_json).recordId, 'rec-a');
    assert.equal(verifyAuditLog(app.db).ok, true);
  });

  test('a decline needs a reason and the record never counts', async () => {
    assert.equal((await review('pantry-9', 'rec-b', { decision: 'decline' })).json.error, 'note_required');
    assert.equal((await review('pantry-9', 'rec-b', { decision: 'decline', note: 'Hours do not match the sheet.' })).status, 200);
    const june = (await months('2026-06', '2026-06')).json.months[0];
    assert.equal(june.status, 'short');
    assert.equal(june.hours, 0);
  });

  test('a record is reviewed once, and bad requests are named', async () => {
    assert.equal((await review('pantry-9', 'rec-a', { decision: 'decline', note: 'x' })).json.error, 'already_reviewed');
    assert.equal((await review('pantry-9', 'rec-zzz', { decision: 'approve' })).status, 404);
    assert.equal((await review('pantry-9', 'rec-a', { decision: 'maybe' })).status, 400);
    assert.equal((await app.call('/api/admin/partner-records?status=bogus')).status, 400);
  });

  test('a correction replaces the old record only when staff approve it', async () => {
    assert.equal((await app.call('/api/partner/records', { method: 'POST', body: hours('rec-c', '2026-05', 20, { replaces: 'rec-a' }) })).status, 201);
    assert.equal((await months('2026-05', '2026-05')).json.months[0].hours, 85, 'the old record still counts while the fix is pending');
    assert.equal((await review('pantry-9', 'rec-c', { decision: 'approve' })).status, 200);
    const may = (await months('2026-05', '2026-05')).json.months[0];
    assert.equal(may.hours, 20);
    assert.equal(may.status, 'short');
  });

  test('the ledger lists every record with its source, reviewer and flags', async () => {
    assert.equal((await app.call('/api/partner/records', { method: 'POST', body: hours('rec-d', '2026-07', 90) })).status, 201);
    const { status, json } = await app.call('/api/admin/people/person-9/ledger');
    assert.equal(status, 200);
    const byId = Object.fromEntries(json.entries.map((e) => [e.recordId, e]));
    assert.equal(byId['rec-a'].reviewStatus, 'approved');
    assert.ok(byId['rec-a'].flags.some((f) => f.startsWith('Replaced by rec-c')));
    assert.equal(byId['rec-b'].reviewNote, 'Hours do not match the sheet.');
    assert.deepEqual(byId['rec-d'].flags, ['Waiting for staff review']);
    assert.equal(json.needsAttention, 1);
    assert.equal(json.monthlyStatus.months.length, 3);
  });

  test('a suspended partner or revoked consent flags approved records for another look', async () => {
    await app.call('/api/consents/revoke', { method: 'POST', body: { personId: 'person-9', partnerId: 'pantry-9' } });
    await app.call('/api/admin/partners/pantry-9/status', { method: 'POST', body: { status: 'suspended' } });
    const { json } = await app.call('/api/admin/people/person-9/ledger');
    const approved = json.entries.find((e) => e.recordId === 'rec-c');
    assert.ok(approved.flags.some((f) => f.includes('suspended')));
    assert.ok(approved.flags.some((f) => f.includes('revoked consent')));
  });

  test('a person with no records has an empty ledger', async () => {
    const { json } = await app.call('/api/admin/people/person-none/ledger');
    assert.deepEqual(json.entries, []);
    assert.equal(json.monthlyStatus, null);
  });
});

test('a database made before review existed keeps counting its old records', () => {
  const folder = mkdtempSync(join(tmpdir(), 'review-migration-'));
  const path = join(folder, 'old.db');
  try {
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE partners (id TEXT PRIMARY KEY, name TEXT NOT NULL, partner_type TEXT NOT NULL, public_key_pem TEXT NOT NULL, status TEXT NOT NULL, registered_at TEXT NOT NULL);
      CREATE TABLE partner_records (id INTEGER PRIMARY KEY AUTOINCREMENT, partner_id TEXT NOT NULL, record_id TEXT NOT NULL, person_id TEXT NOT NULL,
      record_type TEXT NOT NULL, month TEXT, activity TEXT, hours INTEGER, exemption_code TEXT, starts_on TEXT, ends_on TEXT, issued_at TEXT NOT NULL,
      received_at TEXT NOT NULL, record_json TEXT NOT NULL, signature TEXT NOT NULL, replaces_record_id TEXT, superseded_by TEXT, UNIQUE (partner_id, record_id));
      INSERT INTO partner_records (partner_id, record_id, person_id, record_type, month, activity, hours, issued_at, received_at, record_json, signature)
      VALUES ('p', 'r', 'x', 'hours', '2026-01', 'work', 80, 't', '2026-01-02T00:00:00Z', '{}', 's');`);
    old.close();
    const db = openDatabase(path);
    const row = db.prepare('SELECT review_status, reviewed_by FROM partner_records').get();
    assert.equal(row.review_status, 'approved');
    assert.equal(row.reviewed_by, 'migration');
    assert.equal(db.prepare('SELECT program FROM partner_records').get().program, 'snap');
    db.exec("INSERT INTO partner_records (partner_id, record_id, person_id, record_type, issued_at, received_at, record_json, signature) VALUES ('p', 'r2', 'x', 'hours', 't', 't', '{}', 's')");
    assert.equal(db.prepare("SELECT review_status FROM partner_records WHERE record_id = 'r2'").get().review_status, 'pending');
    db.close();
    openDatabase(path).close(); // a second open does nothing
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
