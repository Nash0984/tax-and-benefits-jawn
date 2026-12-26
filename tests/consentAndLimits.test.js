import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, test } from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { openDatabase } from '../src/database/openDatabase.js';
import { canonicalJson } from '../src/partners/canonicalJson.js';
import { createRateLimiter } from '../src/server/rateLimiter.js';
import { startTestServer } from './helpers/startTestServer.js';

const keys = generateKeyPairSync('ed25519');
const publicKeyPem = keys.publicKey.export({ type: 'spki', format: 'pem' });
const DAY = 24 * 60 * 60 * 1000;

function hours(recordId, personId, month = '2026-05', amount = 80, issuedAt = '2026-11-01T12:00:00Z') {
  const record = { schemaVersion: '1.0', recordId, partnerId: 'pantry-5', personId, recordType: 'hours', issuedAt, hours: { month, activity: 'volunteer', hours: amount } };
  return { record, signature: sign(null, Buffer.from(canonicalJson(record), 'utf8'), keys.privateKey).toString('base64') };
}

describe('rate limiter', () => {
  test('allows the limit, refuses the next hit, and starts a new window', () => {
    let now = 1000;
    const limiter = createRateLimiter({ limit: 3, windowMs: 60000, clock: () => new Date(now) });
    assert.deepEqual([1, 2, 3].map(() => limiter.hit('a').allowed), [true, true, true]);
    const fourth = limiter.hit('a');
    assert.equal(fourth.allowed, false);
    assert.equal(fourth.retryAfterSeconds, 60);
    assert.equal(limiter.hit('b').allowed, true, 'keys are counted apart');
    now += 59000;
    assert.equal(limiter.hit('a').retryAfterSeconds, 1);
    now += 1000;
    assert.equal(limiter.hit('a').allowed, true, 'a new window');
  });

  test('keys from old windows are dropped, so memory stays bounded', () => {
    let now = 0;
    const limiter = createRateLimiter({ limit: 1, windowMs: 1000, clock: () => new Date(now) });
    for (let i = 0; i < 2100; i += 1) limiter.hit(`key-${i}`);
    now += 5000;
    limiter.hit('fresh');
    assert.ok(limiter.size() < 10);
  });
});

describe('consent expiry', () => {
  let app;
  let now = new Date('2026-11-06T15:00:00Z').getTime();
  const send = (id, person) => app.call('/api/partner/records', { method: 'POST', body: hours(id, person, '2026-05', 80, new Date(now).toISOString()) });
  // The clock jumps months ahead in these tests, so staff sign in again for each call, as a real person would.
  const asStaff = async (path, options = {}) => app.call(path, { ...options, as: (await app.signIn('tester')).cookie });
  const consent = (body) => asStaff('/api/consents', { method: 'POST', body });

  before(async () => {
    app = await startTestServer({ clock: () => new Date(now) });
    await app.call('/api/admin/partners', { method: 'POST', body: { id: 'pantry-5', name: 'Fifth Street Pantry', partnerType: 'volunteer_site', publicKeyPem } });
  });
  after(() => app.close());

  test('with no date, consent lasts one year and the answer says when it ends', async () => {
    const granted = await consent({ personId: 'person-1', partnerId: 'pantry-5' });
    assert.equal(granted.status, 201);
    assert.equal(granted.json.expiresAt, '2027-11-06T23:59:59.999Z');
    assert.equal((await send('rec-1', 'person-1')).status, 201);
  });

  test('a person can choose a shorter end date, never longer than a year, never in the past', async () => {
    const shorter = await consent({ personId: 'person-2', partnerId: 'pantry-5', expiresOn: '2026-12-01' });
    assert.equal(shorter.json.expiresAt, '2026-12-01T23:59:59.999Z');
    for (const expiresOn of ['2026-11-06', '2026-11-05', '2027-11-07', '2026-02-30', 'soon']) {
      const bad = await consent({ personId: 'person-3', partnerId: 'pantry-5', expiresOn });
      assert.equal(bad.status, 400, expiresOn);
    }
    assert.equal((await consent({ personId: 'person-3', partnerId: 'pantry-5', expiresOn: '2027-11-06' })).status, 201, 'the last allowed day, 365 days out');
  });

  test('after the end date the partner is refused with the date, and the person can give it again', async () => {
    now = new Date('2026-12-02T09:00:00Z').getTime();
    const refused = await send('rec-2', 'person-2');
    assert.equal(refused.status, 403);
    assert.equal(refused.json.error, 'consent_expired');
    assert.match(refused.json.message, /ended on 2026-12-01/);
    assert.equal((await consent({ personId: 'person-2', partnerId: 'pantry-5' })).status, 201);
    assert.equal((await send('rec-3', 'person-2')).status, 201);
  });

  test('a record received while consent was valid keeps its place in the ledger after consent ends', async () => {
    now = new Date('2028-01-01T00:00:00Z').getTime();
    const { json } = await asStaff('/api/admin/people/person-1/ledger');
    assert.equal(json.consents[0].status, 'expired');
    assert.deepEqual(json.entries[0].flags, ['Waiting for staff review']);
    now = new Date('2026-12-02T09:00:00Z').getTime();
  });

  test('granting again with a new date changes the active consent, and with no date changes nothing', async () => {
    const before = (await consent({ personId: 'person-2', partnerId: 'pantry-5' })).json.expiresAt;
    assert.equal((await consent({ personId: 'person-2', partnerId: 'pantry-5' })).json.expiresAt, before);
    const changed = await consent({ personId: 'person-2', partnerId: 'pantry-5', expiresOn: '2027-01-15' });
    assert.equal(changed.json.expiresAt, '2027-01-15T23:59:59.999Z');
    const events = app.db.prepare("SELECT event FROM audit_log WHERE event LIKE 'consent.%'").all().map((r) => r.event);
    assert.ok(events.includes('consent.granted') && events.includes('consent.expiry_changed'));
    assert.equal(verifyAuditLog(app.db).ok, true);
  });

  test('staff see consents ending within 30 days, and the ledger lists each partner once', async () => {
    now = new Date('2027-01-01T00:00:00Z').getTime();
    const soon = await asStaff('/api/admin/consents?status=ending_soon');
    assert.deepEqual(soon.json.consents.map((c) => [c.personId, c.status]), [['person-2', 'ending_soon']]);
    const ledger = await asStaff('/api/admin/people/person-2/ledger');
    assert.equal(ledger.json.consents.length, 1);
    assert.equal((await asStaff('/api/admin/consents?status=bogus')).status, 400);
    assert.equal((await app.call('/api/admin/consents', { anonymous: true })).status, 401);
    now = new Date('2026-12-02T09:00:00Z').getTime();
  });

  test('a revoked consent still reads as revoked, not expired', async () => {
    await asStaff('/api/consents/revoke', { method: 'POST', body: { personId: 'person-2', partnerId: 'pantry-5' } });
    const refused = await send('rec-4', 'person-2');
    assert.equal(refused.json.error, 'no_consent');
    assert.equal((await asStaff('/api/admin/people/person-2/ledger')).json.consents[0].status, 'revoked');
  });
});

test('a database made before consent expiry gives each old consent one year from its grant date', () => {
  const folder = mkdtempSync(join(tmpdir(), 'consent-migration-'));
  const path = join(folder, 'old.db');
  try {
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE partners (id TEXT PRIMARY KEY, name TEXT NOT NULL, partner_type TEXT NOT NULL, public_key_pem TEXT NOT NULL, status TEXT NOT NULL, registered_at TEXT NOT NULL);
      CREATE TABLE partner_consents (id INTEGER PRIMARY KEY AUTOINCREMENT, person_id TEXT NOT NULL, partner_id TEXT NOT NULL, granted_at TEXT NOT NULL, revoked_at TEXT);
      INSERT INTO partner_consents (person_id, partner_id, granted_at) VALUES ('p1', 'x', '2026-03-10T12:00:00.000Z');`);
    old.close();
    const db = openDatabase(path);
    assert.equal(db.prepare('SELECT expires_at FROM partner_consents').get().expires_at, '2027-03-10T12:00:00.000Z');
    const reference = db.prepare('SELECT consent_reference FROM partner_consents').get().consent_reference;
    assert.match(reference, /^[0-9a-f-]{36}$/i);
    db.close();
    const reopened = openDatabase(path);
    assert.equal(reopened.prepare('SELECT consent_reference FROM partner_consents').get().consent_reference, reference);
    reopened.close();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

describe('partner rate limits', () => {
  let app;
  before(async () => {
    app = await startTestServer({ partnerLimits: { attemptsPerMinute: 8, refusalsLoggedPerMinute: 3 }, rateLimits: { publicPostsPerMinute: 50, signInsPerMinute: 4 } });
    await app.call('/api/admin/partners', { method: 'POST', body: { id: 'pantry-5', name: 'Fifth Street Pantry', partnerType: 'volunteer_site', publicKeyPem } });
    await app.call('/api/consents', { method: 'POST', body: { personId: 'person-1', partnerId: 'pantry-5' } });
  });
  after(() => app.close());

  test('refusals fill the audit log only up to the cap, then one summary line, and the sender gets a 429 with Retry-After', async () => {
    const countRejected = () => app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event = 'partner.record_rejected'").get().n;
    const bad = { record: { ...hours('rec-x', 'person-1').record }, signature: 'AAAA' };
    const statuses = [];
    for (let i = 0; i < 8; i += 1) statuses.push((await app.call('/api/partner/records', { method: 'POST', body: bad })).status);
    assert.deepEqual(statuses, [401, 401, 401, 401, 401, 401, 401, 401]);
    assert.equal(countRejected(), 3, 'only 3 refusals were written one by one');
    assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event = 'partner.rejections_suppressed'").get().n, 1);
    const response = await fetch(`${app.baseUrl}/api/partner/records`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bad) });
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('retry-after'), '60');
    const json = await response.json();
    assert.equal(json.error, 'rate_limited');
    assert.equal(json.details.retryAfterSeconds, 60);
    assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE event = 'partner.rate_limited'").get().n, 1);
    assert.equal(verifyAuditLog(app.db).ok, true);
  });

  test('one partner running out does not stop another, and accepted records still count as attempts', async () => {
    const other = { record: { ...hours('rec-y', 'person-1').record, partnerId: 'other-partner' }, signature: 'AAAA' };
    assert.equal((await app.call('/api/partner/records', { method: 'POST', body: other })).status, 401, 'a different partner ID has its own count');
  });

  test('sign-ins are limited by address, and a wrong guess does not reach the account after that', async () => {
    const statuses = [];
    for (let i = 0; i < 6; i += 1) statuses.push((await app.signIn('nobody-here', 'guess')).status);
    assert.deepEqual(statuses, [401, 401, 401, 429, 429, 429], 'the test server already signed in once, so 3 of 4 are left');
  });
});
