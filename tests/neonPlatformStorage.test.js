import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPostgresPool } from '../src/database/postgresPool.js';
import { verifyPostgresAuditLog } from '../src/audit/postgresAuditLog.js';
import { createPostgresPlatformOwner } from '../src/platform/postgresPlatformOwner.js';
import { createPostgresProgramReferenceStore } from '../src/rules/postgresProgramReferenceStore.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

// With NEON_DATABASE_URL this reads the hosted store. Otherwise it reads the temporary
// PostgreSQL server that npm test starts, so the test is never skipped.
const hosted = Boolean(process.env.NEON_DATABASE_URL);

async function openPlatformStore() {
  if (hosted) {
    const pool = createPostgresPool();
    return { pool, minimumAuditRows: 581, close: () => pool.end() };
  }
  const fixture = await createPostgresPlatformFixture();
  try {
    const { code } = await fixture.platform.issueSetup();
    await fixture.platform.claim({ code }, 'user_platform_store_test');
  } catch (error) {
    await fixture.close();
    throw error;
  }
  return { pool: fixture.pool, minimumAuditRows: 1, close: fixture.close };
}

test('PostgreSQL platform store serves its records and passes audit-chain verification', async (t) => {
  const { pool, minimumAuditRows, close } = await openPlatformStore();
  t.after(close);

  const audit = await verifyPostgresAuditLog(pool);
  assert.equal(audit.ok, true);
  assert.ok(audit.checked >= minimumAuditRows, `expected at least ${minimumAuditRows} audit rows, got ${audit.checked}`);
  assert.match(audit.head, /^[0-9a-f]{64}$/);

  const platformOwner = createPostgresPlatformOwner({ pool });
  assert.equal(await platformOwner.hasOwner(), true);

  const dhs = await platformOwner.agencyRegistry.publicService('pa-dhs');
  assert.ok(dhs, 'expected the Pennsylvania DHS service');
  assert.equal(dhs.serviceKey, 'pa-dhs');
  assert.ok(dhs.programs.length >= 6);

  const paPrograms = await platformOwner.agencyRegistry.activeProgramsForJurisdiction('pa');
  assert.ok(paPrograms.active.length >= 15);

  const references = createPostgresProgramReferenceStore(pool);
  const reviewed = await references.reviewedReferences();
  assert.ok(reviewed.length >= 15);
  const staged = await references.staged();
  assert.ok(staged.batches.length >= 2);
});
