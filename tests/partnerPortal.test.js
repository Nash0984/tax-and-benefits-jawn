import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { canonicalJson as serverCanonical } from '../src/partners/canonicalJson.js';
import { canonicalJson as browserCanonical } from '../public/canonicalJson.js';
import { buildRecord, exemptionProblems, importPrivateKey, newBatchId, parseCsv, readSheet, recordIdFor, rowProblems, signRecord } from '../public/partnerImport.js';
import { startTestServer } from './helpers/startTestServer.js';

const limits = { activities: ['work', 'volunteer', 'training'], maximumHours: 744 };

test('browser and server canonical JSON write the same bytes', () => {
  for (const sample of [{ b: 1, a: [{ d: 2, c: 3 }] }, { z: null, y: 'é"\n', x: [1, [2, { b: 1, a: 2 }]], u: undefined }, []]) {
    assert.equal(browserCanonical(sample), serverCanonical(sample));
  }
});

describe('sign-in sheet reading', () => {
  test('reads quotes, doubled quotes, CRLF, a byte order mark and blank lines', () => {
    const rows = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\nlast,row');
    assert.deepEqual(rows, [['a', 'b'], ['x, y', 'say "hi"'], ['last', 'row']]);
  });

  test('finds columns by name in any order and any letter case', () => {
    const rows = readSheet('Hours,Person ID,Activity,Month\n82,person-1,volunteer,2026-10\n');
    assert.deepEqual(rows, [{ line: 2, personId: 'person-1', month: '2026-10', activity: 'volunteer', hours: '82' }]);
  });

  test('names the missing columns', () => {
    assert.throws(() => readSheet('personId,month\nx,y'), /Missing: activity, hours/);
    assert.throws(() => readSheet(''), /empty/);
  });
});

describe('row checks', () => {
  const good = { personId: 'person-1', month: '2026-10', activity: 'volunteer', hours: '82' };
  test('a good row has no problems', () => assert.deepEqual(rowProblems(good, limits), []));
  test('each bad field is named', () => {
    assert.equal(rowProblems({ ...good, personId: 'a b' }, limits).length, 1);
    assert.equal(rowProblems({ ...good, month: '2026-13' }, limits).length, 1);
    assert.equal(rowProblems({ ...good, activity: 'napping' }, limits).length, 1);
    for (const hours of ['', '-1', '1.5', '745', 'abc']) assert.equal(rowProblems({ ...good, hours }, limits).length, 1, hours);
  });
  test('exemption rows need a real date range and a known code', () => {
    const base = { personId: 'person-1', code: 'pregnant', startsOn: '2026-10-01', endsOn: '2026-12-31' };
    const codes = ['pregnant', 'indian'];
    assert.deepEqual(exemptionProblems(base, { codes }), []);
    assert.equal(exemptionProblems({ ...base, code: 'veteran' }, { codes }).length, 1);
    assert.equal(exemptionProblems({ ...base, endsOn: '2026-09-30' }, { codes }).length, 1);
    assert.equal(exemptionProblems({ ...base, startsOn: '2026-02-30' }, { codes }).length, 1);
  });
});

test('batch ids and record ids match the server ID pattern', () => {
  const batch = newBatchId(new Date('2026-11-06T15:04:00Z'), () => 'abc123');
  assert.equal(batch, 'imp-202611061504-abc123');
  assert.match(recordIdFor(batch, 12), /^[A-Za-z0-9-]{3,64}$/);
});

test('a private key file that is not a private key is refused in plain words', async () => {
  await assert.rejects(importPrivateKey('-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----'), /not a private key/);
});

describe('portal against the real server', () => {
  let app;
  let privateKey;
  const issuedAt = '2026-11-01T12:00:00Z';

  before(async () => {
    app = await startTestServer();
    const keys = generateKeyPairSync('ed25519');
    privateKey = await importPrivateKey(keys.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const registered = await app.call('/api/admin/partners', {
      method: 'POST',
      body: { id: 'pantry-1', name: 'Pantry', partnerType: 'volunteer_site', publicKeyPem: keys.publicKey.export({ type: 'spki', format: 'pem' }) },
    });
    assert.equal(registered.status, 201);
    await app.call('/api/consents', { method: 'POST', body: { personId: 'person-1', partnerId: 'pantry-1' } });
  });
  after(() => app.close());

  const send = async (row) => {
    const record = buildRecord({ partnerId: 'pantry-1', row, recordId: recordIdFor('imp-test', row.line), issuedAt });
    return app.call('/api/partner/records', { method: 'POST', body: await signRecord(privateKey, record) });
  };

  test('a row signed in the browser module is accepted, and a repeat is a duplicate', async () => {
    const row = { line: 2, personId: 'person-1', month: '2026-10', activity: 'volunteer', hours: '82' };
    const first = await send(row);
    assert.equal(first.status, 201, first.text);
    const again = await send(row);
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'duplicate_record');
    const before = await app.call('/api/abawd/people/person-1/months?from=2026-10&to=2026-10');
    assert.equal(before.json.months[0].status, 'short', 'a record waits for staff before it counts');
    assert.equal(before.json.months[0].pendingRecords, 1);
    const approved = await app.call(`/api/admin/partner-records/pantry-1/${recordIdFor('imp-test', 2)}/review`, { method: 'POST', body: { decision: 'approve' } });
    assert.equal(approved.status, 200, approved.text);
    const status = await app.call('/api/abawd/people/person-1/months?from=2026-10&to=2026-10');
    assert.equal(status.json.months[0].status, 'met');
  });

  test('a record changed after signing is refused', async () => {
    const record = buildRecord({ partnerId: 'pantry-1', row: { line: 3, personId: 'person-1', month: '2026-09', activity: 'volunteer', hours: '10' }, recordId: 'imp-test-r3', issuedAt });
    const body = await signRecord(privateKey, record);
    body.record.hours.hours = 90;
    const result = await app.call('/api/partner/records', { method: 'POST', body });
    assert.equal(result.status, 401);
  });

  test('the server still refuses a row the partner type may not send', async () => {
    const result = await send({ line: 4, kind: 'exemption', personId: 'person-1', code: 'medically_unfit', startsOn: '2026-10-01', endsOn: '2026-12-31' });
    assert.equal(result.status, 403);
    assert.equal(result.json.error, 'not_allowed_for_partner_type');
  });

  test('the portal reads its choices from /api/partner/rules', async () => {
    const { status, json } = await app.call('/api/partner/rules');
    assert.equal(status, 200);
    assert.deepEqual(json.activities.map((a) => a.code), ['work', 'volunteer', 'training']);
    assert.ok(json.exemptions.some((e) => e.code === 'pregnant'));
    assert.deepEqual(json.removedExemptions.map((e) => e.code), ['homeless', 'veteran', 'former_foster_youth']);
  });

  test('the pages and scripts are served', async () => {
    for (const path of ['/partner.html', '/partner.js', '/partnerImport.js', '/canonicalJson.js', '/rules.html', '/rules.js', '/review.html', '/review.js']) {
      const result = await app.call(path);
      assert.equal(result.status, 200, path);
    }
  });
});

describe('rules over HTTP', () => {
  let app;
  before(async () => { app = await startTestServer(); });
  after(() => app.close());

  test('lists the five tools', async () => {
    const { json } = await app.call('/api/rules/tools');
    assert.deepEqual(json.tools.map((t) => t.name), ['snap_limits', 'snap_benefit', 'abawd_rules', 'abawd_status', 'list_rule_sets']);
  });

  test('snap_limits answers with citations', async () => {
    const { status, json } = await app.call('/api/rules/tools/snap_limits', { method: 'POST', body: { jurisdiction: 'MD', householdSize: 1, date: '2026-01-15' } });
    assert.equal(status, 200);
    assert.equal(json.grossMonthlyIncomeLimit, 1696);
    assert.ok(json.citations.length > 0);
  });

  test('a refusal is a 422 with a message, and an unknown tool is a 404', async () => {
    const refused = await app.call('/api/rules/tools/snap_limits', { method: 'POST', body: { householdSize: 0 } });
    assert.equal(refused.status, 422);
    assert.match(refused.json.message, /Invalid input/);
    const unknown = await app.call('/api/rules/tools/make_coffee', { method: 'POST', body: {} });
    assert.equal(unknown.status, 404);
  });
});
