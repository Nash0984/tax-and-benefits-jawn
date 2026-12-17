import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPostgresPool } from '../src/database/postgresPool.js';
import { verifyPostgresAuditLog } from '../src/audit/postgresAuditLog.js';
import { createPostgresPlatformOwner } from '../src/platform/postgresPlatformOwner.js';
import { createPostgresProgramReferenceStore } from '../src/rules/postgresProgramReferenceStore.js';

const hasNeon = Boolean(process.env.NEON_DATABASE_URL);

test('Neon PostgreSQL platform store serves migrated records and passes audit-chain verification', { skip: !hasNeon }, async () => {
  const pool = createPostgresPool();
  try {
    const audit = await verifyPostgresAuditLog(pool);
    assert.equal(audit.ok, true);
    assert.ok(audit.checked >= 581, `expected at least 581 audit rows, got ${audit.checked}`);
    assert.equal(typeof audit.head, 'string');
    assert.equal(audit.head.length, 64);

    const platformOwner = createPostgresPlatformOwner({ pool });
    assert.equal(await platformOwner.hasOwner(), true);

    const dhs = await platformOwner.agencyRegistry.publicService('pa-dhs');
    assert.ok(dhs, 'expected Pennsylvania DHS service from Neon');
    assert.equal(dhs.serviceKey, 'pa-dhs');
    assert.ok(dhs.programs.length >= 6);

    const paPrograms = await platformOwner.agencyRegistry.activeProgramsForJurisdiction('pa');
    assert.ok(paPrograms.active.length >= 15);

    const references = createPostgresProgramReferenceStore(pool);
    const reviewed = await references.reviewedReferences();
    assert.ok(reviewed.length >= 15);
    const staged = await references.staged();
    assert.ok(staged.batches.length >= 2);
  } finally {
    await pool.end();
  }
});
