import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlatformOwner, openPlatformDatabase } from '../src/platform/platformOwner.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';
import { startTestServer } from './helpers/startTestServer.js';
import { createProgramReferenceStore } from '../src/rules/programReferenceStore.js';

const OWNER = 'user_AuthorityRegistryOwner';
const AGENCY_ADMIN = 'user_AuthorityRegistryAdmin';

async function fixture(t) {
  const db = openPlatformDatabase(':memory:');
  const platform = createPlatformOwner({ db });
  const setup = platform.issueSetup();
  platform.claim({ code: setup.code }, OWNER);
  const app = await startTestServer({
    signedIn: false,
    multiAgency: true,
    staffAuthMode: 'clerk',
    platformOwner: platform,
    programReferenceStore: createProgramReferenceStore(db),
  });
  let identity = null;
  app.server.prependListener('request', (request) => { request.staffClerkId = identity; });
  t.after(async () => { await app.close(); db.close(); });
  return {
    ...app,
    db,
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
  assert.equal(app.db.prepare(`SELECT count(*) AS total FROM verified_program_references
    WHERE program='LIHEAP' AND jurisdiction='MD' AND basis='monthly-gross-cents'`).get().total, 2);
});

test('authority seed preserves every source row, claim, tier, and historical source hash', () => {
  const db = openPlatformDatabase(':memory:');
  try {
    const platform = createPlatformOwner({ db });
    const setup = platform.issueSetup();
    platform.claim({ code: setup.code }, OWNER);
    const result = platform.listAuthorityRecords(OWNER, { limit: 100 });
    assert.equal(platform.authorityImport.rowCount, 191);
    assert.equal(platform.authorityImport.insertedRows, 191);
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
    const secondPage = platform.listAuthorityRecords(OWNER, { limit: 100, offset: 100 });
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
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM platform_authority_record').get().count, 191);
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM audit_log
      WHERE event='platform.authority_register.imported'`).get().count, 1);
    assert.equal(verifyAuditLog(db).ok, true);

    const repeated = createPlatformOwner({ db });
    assert.equal(repeated.authorityImport.insertedRows, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM platform_authority_record').get().count, 191);
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM audit_log
      WHERE event='platform.authority_register.imported'`).get().count, 1);
  } finally {
    db.close();
  }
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
  assert.equal(verifyAuditLog(app.db).ok, true);
});

test('a tampered audit chain blocks a new authority-register import', () => {
  const db = openPlatformDatabase(':memory:');
  try {
    const setupPlatform = createPlatformOwner({ db });
    setupPlatform.issueSetup();
    db.prepare('DELETE FROM platform_authority_record').run();
    db.prepare('DELETE FROM platform_authority_snapshot').run();
    db.prepare("UPDATE audit_log SET details_json='{\"tampered\":true}' WHERE seq=(SELECT MAX(seq) FROM audit_log)").run();
    assert.equal(verifyAuditLog(db).ok, false);
    assert.throws(() => createPlatformOwner({ db }), { code: 'platform_audit_unavailable' });
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM platform_authority_record').get().count, 0);
  } finally {
    db.close();
  }
});
