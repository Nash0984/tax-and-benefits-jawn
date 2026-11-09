import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { CODE_LIFETIME_MS, PERSON_ABSOLUTE_TIMEOUT_MS, PERSON_IDLE_TIMEOUT_MS, PERSON_LOCK_MS, generateAccessCode, normalizeCode } from '../src/auth/personAuth.js';
import { startTestServer } from './helpers/startTestServer.js';

const publicKeyPem = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });

test('access codes are 12 characters with no look-alikes and survive how people type them', () => {
  const code = generateAccessCode();
  assert.match(code, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  assert.equal(normalizeCode(` ${code.toLowerCase().replaceAll('-', ' ')} `), code.replaceAll('-', ''));
  assert.notEqual(generateAccessCode(), generateAccessCode());
});

describe('person sign-in and consent', () => {
  let app;
  let now = new Date('2026-11-06T15:00:00Z').getTime();
  const body = (value) => ({ method: 'POST', body: value });

  before(async () => {
    app = await startTestServer({ clock: () => new Date(now) });
    for (const [id, name] of [['pantry-a', 'Alpha Pantry'], ['clinic-b', 'Beta Clinic'], ['gone-c', 'Gamma Closed']]) {
      await app.call('/api/admin/partners', { method: 'POST', body: { id, name, partnerType: 'volunteer_site', publicKeyPem } });
    }
    await app.call('/api/admin/partners/gone-c/status', { method: 'POST', body: { status: 'suspended' } });
  });
  after(() => app.close());

  test('only signed-in staff can issue a code, and it is shown once and stored only as a hash', async () => {
    assert.equal((await app.call('/api/admin/people/person-1/access-code', { ...body({}), anonymous: true })).status, 401);
    const issued = await app.call('/api/admin/people/person-1/access-code', body({}));
    assert.equal(issued.status, 201);
    assert.match(issued.json.code, /^[A-Z2-9-]{14}$/);
    assert.equal(issued.json.expiresAt, new Date(now + CODE_LIFETIME_MS).toISOString());
    const rows = app.db.prepare('SELECT code_hash, issued_by FROM person_codes').all();
    assert.ok(rows.every((row) => !row.code_hash.includes(issued.json.code.replaceAll('-', '')) && /^[0-9a-f]{64}$/.test(row.code_hash)));
    assert.equal(rows[0].issued_by, 'Test Caseworker');
    assert.equal((await app.call('/api/admin/people/a/access-code', body({}))).status, 400, 'a short person ID is refused');
  });

  test('the person signs in once with the code, with any spacing and case', async () => {
    const issued = await app.call('/api/admin/people/person-2/access-code', body({}));
    const typed = issued.json.code.toLowerCase().replaceAll('-', ' ');
    const first = await app.personSignIn('person-2', typed);
    assert.equal(first.status, 200);
    assert.match(first.setCookie, /ivs_person=/);
    assert.match(first.setCookie, /HttpOnly/);
    assert.match(first.setCookie, /SameSite=Strict/);
    const again = await app.personSignIn('person-2', issued.json.code);
    assert.equal(again.status, 401, 'a code works once');
  });

  test('a wrong code, the wrong person and an unknown person all get the same answer', async () => {
    const issued = await app.call('/api/admin/people/person-3/access-code', body({}));
    const wrong = await app.personSignIn('person-3', 'AAAA-AAAA-AAAA');
    const other = await app.personSignIn('person-9', issued.json.code);
    const nobody = await app.personSignIn('nobody-here', 'AAAA-AAAA-AAAA');
    assert.deepEqual([wrong.status, other.status, nobody.status], [401, 401, 401]);
    assert.equal(wrong.json.message, other.json.message);
    assert.equal(wrong.json.message, nobody.json.message);
    assert.equal((await app.personSignIn('person-3', issued.json.code)).status, 200, 'the right code still works after a wrong guess');
  });

  test('a newer code replaces an older unused one, and a code ends after 24 hours', async () => {
    const older = await app.call('/api/admin/people/person-4/access-code', body({}));
    const newer = await app.call('/api/admin/people/person-4/access-code', body({}));
    assert.equal((await app.personSignIn('person-4', older.json.code)).status, 401);
    now += CODE_LIFETIME_MS + 1000;
    assert.equal((await app.personSignIn('person-4', newer.json.code)).status, 401, 'expired');
    const fresh = await app.call('/api/admin/people/person-4/access-code', { ...body({}), as: (await app.signIn('tester')).cookie });
    assert.equal((await app.personSignIn('person-4', fresh.json.code)).status, 200);
  });

  test('five wrong codes lock that person for 15 minutes, even for the right code', async () => {
    const issued = await app.call('/api/admin/people/person-5/access-code', { ...body({}), as: (await app.signIn('tester')).cookie });
    for (let i = 0; i < 5; i += 1) await app.personSignIn('person-5', 'BBBB-BBBB-BBBB');
    assert.equal((await app.personSignIn('person-5', issued.json.code)).status, 401, 'locked');
    now += PERSON_LOCK_MS + 1000;
    const again = await app.call('/api/admin/people/person-5/access-code', { ...body({}), as: (await app.signIn('tester')).cookie });
    assert.equal((await app.personSignIn('person-5', again.json.code)).status, 200, 'unlocked after 15 minutes');
  });

  test('person routes need a person session; a staff cookie does not open them and a person cookie does not open staff routes', async () => {
    assert.equal((await app.call('/api/person/consents', { anonymous: true })).json.error, 'person_sign_in_required');
    assert.equal((await app.call('/api/person/consents')).status, 401, 'a staff cookie is not a person session');
    const person = await app.personSession('person-6');
    assert.equal(person.status, 200);
    assert.equal((await app.call('/api/cases', { as: person.cookie })).status, 401, 'a person cannot reach staff routes');
    assert.equal((await app.call('/api/admin/consents', { as: person.cookie })).status, 401);
    assert.equal((await app.call('/api/admin/people/person-6/ledger', { as: person.cookie })).status, 401);
  });

  test('a person sees only approved partners and chooses how long to share', async () => {
    const person = await app.personSession('person-7');
    const view = await app.call('/api/person/consents', { as: person.cookie });
    assert.equal(view.json.personId, 'person-7');
    assert.deepEqual(view.json.partners.map((p) => p.id), ['pantry-a', 'clinic-b'], 'the suspended partner is hidden');
    assert.deepEqual(view.json.consents, []);
    const granted = await app.call('/api/person/consents', { method: 'POST', as: person.cookie, body: { partnerId: 'pantry-a', expiresOn: '2027-01-31' } });
    assert.equal(granted.status, 201);
    assert.equal(granted.json.expiresAt, '2027-01-31T23:59:59.999Z');
    const after = await app.call('/api/person/consents', { as: person.cookie });
    assert.deepEqual(after.json.consents.map((c) => [c.partnerId, c.status]), [['pantry-a', 'active']]);
    assert.equal((await app.call('/api/person/consents', { method: 'POST', as: person.cookie, body: { partnerId: 'gone-c' } })).json.error, 'partner_not_available');
    assert.equal((await app.call('/api/person/consents', { method: 'POST', as: person.cookie, body: { partnerId: 'pantry-a', expiresOn: '2030-01-01' } })).status, 400);
  });

  test('the person ID comes from the session, so a person cannot act for someone else', async () => {
    const person = await app.personSession('person-8');
    const sneaky = await app.call('/api/person/consents', { method: 'POST', as: person.cookie, body: { partnerId: 'clinic-b', personId: 'person-7' } });
    assert.equal(sneaky.status, 201);
    assert.equal(sneaky.json.personId, 'person-8');
    const staffView = await app.call('/api/admin/people/person-7/ledger', { as: (await app.signIn('tester')).cookie });
    assert.ok(!staffView.json.consents.some((c) => c.partnerId === 'clinic-b'), 'person-7 did not get a consent for clinic-b');
    const revoke = await app.call('/api/person/consents/revoke', { method: 'POST', as: person.cookie, body: { partnerId: 'clinic-b', personId: 'person-7' } });
    assert.equal(revoke.json.personId, 'person-8');
  });

  test('revoking stops new records at once, and the audit log names the person and how it was done', async () => {
    const person = await app.personSession('person-10');
    await app.call('/api/person/consents', { method: 'POST', as: person.cookie, body: { partnerId: 'pantry-a' } });
    await app.call('/api/person/consents/revoke', { method: 'POST', as: person.cookie, body: { partnerId: 'pantry-a' } });
    const view = await app.call('/api/person/consents', { as: person.cookie });
    assert.equal(view.json.consents[0].status, 'revoked');
    const rows = app.db.prepare("SELECT actor, event, details_json FROM audit_log WHERE event IN ('consent.granted', 'consent.revoked') AND actor = 'person:person-10'").all();
    assert.deepEqual(rows.map((r) => r.event), ['consent.granted', 'consent.revoked']);
    assert.ok(rows.every((r) => JSON.parse(r.details_json).via === 'person'));
    assert.equal(verifyAuditLog(app.db).ok, true);
  });

  test('the old open consent routes are now staff only, and staff entries are marked as staff', async () => {
    assert.equal((await app.call('/api/consents', { ...body({ personId: 'person-11', partnerId: 'pantry-a' }), anonymous: true })).status, 401);
    assert.equal((await app.call('/api/consents/revoke', { ...body({ personId: 'person-11', partnerId: 'pantry-a' }), anonymous: true })).status, 401);
    const recorded = await app.call('/api/consents', { ...body({ personId: 'person-11', partnerId: 'pantry-a' }), as: (await app.signIn('tester')).cookie });
    assert.equal(recorded.status, 201);
    const row = app.db.prepare("SELECT actor, details_json FROM audit_log WHERE event = 'consent.granted' AND details_json LIKE '%person-11%'").get();
    assert.equal(row.actor, 'Test Caseworker');
    assert.equal(JSON.parse(row.details_json).via, 'staff');
  });

  test('a person session ends after 15 idle minutes or one hour in all, and at sign-out', async () => {
    const person = await app.personSession('person-12');
    now += PERSON_IDLE_TIMEOUT_MS - 1000;
    assert.equal((await app.call('/api/person/consents', { as: person.cookie })).status, 200);
    now += PERSON_IDLE_TIMEOUT_MS - 1000;
    assert.equal((await app.call('/api/person/consents', { as: person.cookie })).status, 200, 'activity keeps it alive');
    now += PERSON_IDLE_TIMEOUT_MS + 1000;
    assert.equal((await app.call('/api/person/consents', { as: person.cookie })).status, 401, 'idle');
    const longer = await app.personSession('person-12');
    const start = now;
    while (now + 10 * 60 * 1000 - start < PERSON_ABSOLUTE_TIMEOUT_MS) {
      now += 10 * 60 * 1000;
      assert.equal((await app.call('/api/person/consents', { as: longer.cookie })).status, 200);
    }
    now = start + PERSON_ABSOLUTE_TIMEOUT_MS + 1000;
    assert.equal((await app.call('/api/person/consents', { as: longer.cookie })).status, 401, 'one hour in all');
    const last = await app.personSession('person-12');
    assert.equal((await app.call('/api/person/signout', { method: 'POST', as: last.cookie, body: {} })).status, 200);
    assert.equal((await app.call('/api/person/consents', { as: last.cookie })).status, 401);
  });

  test('the session route says whether a person is signed in', async () => {
    assert.equal((await app.call('/api/person/session', { anonymous: true })).json.person, null);
    const person = await app.personSession('person-13');
    assert.equal((await app.call('/api/person/session', { as: person.cookie })).json.person.personId, 'person-13');
  });

  test('sign-ins and failures reach the audit log without the code', async () => {
    const events = app.db.prepare("SELECT event FROM audit_log WHERE event LIKE 'person.%'").all().map((r) => r.event);
    for (const wanted of ['person.code_issued', 'person.signed_in', 'person.sign_in_failed', 'person.signed_out']) assert.ok(events.includes(wanted), wanted);
    const everything = app.db.prepare('SELECT details_json FROM audit_log').all().map((r) => r.details_json).join('');
    assert.ok(!everything.includes('BBBB-BBBB-BBBB') && !everything.includes('AAAA-AAAA-AAAA'));
    assert.equal(verifyAuditLog(app.db).ok, true);
  });
});
