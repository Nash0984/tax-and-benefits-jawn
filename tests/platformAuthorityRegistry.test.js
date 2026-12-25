import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyPostgresAuditLog } from '../src/audit/postgresAuditLog.js';
import { setupPlatformDatabase } from '../src/database/postgresSetup.js';
import { createPostgresProgramReferenceStore } from '../src/rules/postgresProgramReferenceStore.js';
import { startTestServer } from './helpers/startTestServer.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

const OWNER = 'user_AuthorityRegistryOwner';
const AGENCY_ADMIN = 'user_AuthorityRegistryAdmin';

async function fixture(t) {
  const fixture = await createPostgresPlatformFixture();
  t.after(fixture.close);
  const { pool, platform } = fixture;
  const setup = await platform.issueSetup();
  await platform.claim({ code: setup.code }, OWNER);
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
    programReferenceStore: createPostgresProgramReferenceStore(pool),
    platformReferenceDb: pool,
  });
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  t.after(async () => { await app.close(); });
  return {
    ...app,
    pool,
    platform,
    identity: (value) => { identity = value; },
  };
}

test('only the platform owner may inspect staged program parameters, which do not activate the donor values', async (t) => {
  const app = await fixture(t);
  const path = '/api/platform/program-parameter-candidates';
  assert.equal((await app.call(path)).status, 401);
  app.identity(AGENCY_ADMIN);
  assert.equal((await app.call(path)).status, 403);
  app.identity(OWNER);
  const result = await app.call(path);
  assert.equal(result.status, 200, result.text);
  assert.equal(result.json.status, 'candidate_only');
  assert.equal(result.json.batches.flatMap((batch) => batch.records).length, 103);
  const disputed = result.json.batches.flatMap((batch) => batch.records).find(({ record }) =>
    record.parameterKey === 'md_income_limit_fpl_pct');
  assert.equal(disputed.record.valuePercent, 175);
  const { rows } = await app.pool.query(`SELECT COUNT(*)::int AS total FROM verified_program_references
    WHERE program='LIHEAP' AND jurisdiction='MD' AND basis='monthly-gross-cents'`);
  assert.equal(rows[0].total, 2);
  const postgresReferences = createPostgresProgramReferenceStore(app.pool, {
    clock: () => new Date('2026-11-21T12:00:00.000Z'),
  });
  const selector = { key: 'household-limits', layer: 'state', jurisdiction: 'MD', basis: 'monthly-gross-cents' };
  const resolved = await postgresReferences.resolve('LIHEAP', selector, '2026-11-21');
  assert.equal(resolved.status, 'available');
  assert.equal(resolved.currentness.reviewMark, 'not yet reviewed');
  const currentness = await postgresReferences.currentnessRecords({ asOf: '2026-11-21' });
  assert.equal(currentness.find(({ reference }) => reference.id === 'liheap-md-fy27-v1').currentness.status, 'not_reviewed');
});

test('authority seed preserves every source row, claim, tier, and historical source hash', async (t) => {
    const fixture = await createPostgresPlatformFixture();
    t.after(fixture.close);
    const platform = fixture.platform;
    const setup = await platform.issueSetup();
    await platform.claim({ code: setup.code }, OWNER);
    const result = await platform.listAuthorityRecords(OWNER, { limit: 100 });
    assert.equal(result.total, 191);
    assert.equal(result.totalRecords, 191);
    assert.equal(result.source.fileId, '1lH0aXOwHta1eTJvcgYuZIHIE1Z5fAe7m');
    assert.match(result.source.sha256, /^[a-f0-9]{64}$/);
    assert.equal(result.records.length, 100);
    assert.ok(result.records.every((record) => record.executable === false && record.rejectionState === 'not_rejected'));
    assert.equal(new Set(result.records.map((record) => record.sourceRow)).size, 100);
    const illinoisOption = result.records.find((record) => record.sourceRow === 56);
    assert.equal(illinoisOption.packagePlacement.level, 'jurisdiction_overlay');
    assert.deepEqual(illinoisOption.packagePlacement.inheritsFrom, ['federal/snap']);
    assert.equal(illinoisOption.packagePlacement.rulesActivated, false);
    const sharedMedicaidChip = result.records.find((record) => record.sourceRow === 50);
    assert.deepEqual(sharedMedicaidChip.packagePlacement.packages.map((item) => item.id), [
      'federal/medicaid',
      'federal/chip',
    ]);
    const secondPage = await platform.listAuthorityRecords(OWNER, { limit: 100, offset: 100 });
    const unresolvedFederalRecord = secondPage.records.find((record) => record.sourceRow === 164);
    assert.equal(unresolvedFederalRecord.packagePlacement.level, 'unmapped');
    assert.equal(unresolvedFederalRecord.packagePlacement.executable, false);
    assert.equal(result.verificationCounts['TIER-A'], 61);
    assert.equal(result.verificationCounts['TIER-B'], 27);
    assert.equal(result.verificationCounts['TIER-C'], 102);
    assert.equal(result.verificationCounts['TIER-D'], 1);
    assert.ok(result.records.some((record) => record.program === 'SNAP'));
    assert.ok(result.records.some((record) => record.program === 'Medicaid'));
    assert.ok(result.records.every((record) => record.sourceSha256 === result.source.sha256));
    const { rows: seeded } = await fixture.pool.query('SELECT COUNT(*)::int AS count FROM platform_authority_record');
    assert.equal(seeded[0].count, 191);
    assert.equal((await verifyPostgresAuditLog(fixture.pool)).ok, true);

    await setupPlatformDatabase(fixture.pool);
    const { rows: repeated } = await fixture.pool.query('SELECT COUNT(*)::int AS count FROM platform_authority_record');
    assert.equal(repeated[0].count, 191);
    const { rows: events } = await fixture.pool.query(
      "SELECT COUNT(*)::int AS count FROM audit_log WHERE event = 'platform.authority_register.imported'",
    );
    assert.equal(events[0].count, 1);
});

test('authority register is owner-only and filters imported rows without dropping provenance', async (t) => {
  const app = await fixture(t);
  for (const [identity, expectedStatus] of [[null, 401], [AGENCY_ADMIN, 403], ['user_AuthorityRegistryStranger', 403]]) {
    app.identity(identity);
    assert.equal((await app.call('/api/platform/authority-records')).status, expectedStatus);
  }

  app.identity(OWNER);
  const filtered = await app.call('/api/platform/authority-records?program=SNAP&jurisdiction=Federal&limit=5');
  assert.equal(filtered.status, 200, filtered.text);
  assert.ok(filtered.json.total > 0);
  assert.ok(filtered.json.records.length <= 5);
  assert.ok(filtered.json.records.every((record) => record.program === 'SNAP' && record.jurisdiction === 'Federal'));
  assert.ok(filtered.json.records.every((record) => record.executable === false && record.rejectionState === 'not_rejected'));
  const overlays = await app.call('/api/platform/authority-records?packageLevel=jurisdiction_overlay&limit=5');
  assert.equal(overlays.status, 200, overlays.text);
  assert.ok(overlays.json.records.length > 0);
  assert.ok(overlays.json.records.every((record) => record.packagePlacement.level === 'jurisdiction_overlay'));

  for (const path of [
    '/api/platform/authority-records?unknown=1',
    '/api/platform/authority-records?limit=101',
    '/api/platform/authority-records?limit=1&limit=2',
    '/api/platform/authority-records?verificationTier=REJECTED',
    '/api/platform/authority-records?packageLevel=not-a-layer',
    `/api/platform/authority-records?search=${'x'.repeat(201)}`,
  ]) assert.equal((await app.call(path)).status, 400, path);
  assert.equal((await verifyPostgresAuditLog(app.pool)).ok, true);
});

test('a tampered platform audit chain blocks owner agency selection', async (t) => {
  const fixture = await createPostgresPlatformFixture();
  t.after(fixture.close);
  const { platform, pool } = fixture;
  const setup = await platform.issueSetup();
  await platform.claim({ code: setup.code }, OWNER);
  await pool.query("UPDATE audit_log SET details_json='{\"tampered\":true}' WHERE seq=(SELECT MAX(seq) FROM audit_log)");
  assert.equal((await verifyPostgresAuditLog(pool)).ok, false);
  const agencies = new Map([['synthetic-demo', {
    agencyId: 'synthetic-demo',
    agencyBranding: { get: () => ({ agencyDisplayName: 'Demo' }) },
  }]]);
  await assert.rejects(platform.selectAgency('synthetic-demo', OWNER, agencies), {
    code: 'platform_audit_unavailable',
  });
  const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM platform_authority_record');
  assert.equal(rows[0].count, 191);
});
