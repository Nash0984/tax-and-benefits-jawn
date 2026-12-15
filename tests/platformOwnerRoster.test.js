import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_PLATFORM_OWNERS } from '../src/platform/platformConstants.js';
import { verifyPostgresAuditLog } from '../src/audit/postgresAuditLog.js';
import { createPostgresPlatformFixture } from './helpers/postgresPlatformFixture.js';

async function ownerFixture() {
  const fixture = await createPostgresPlatformFixture({
    clock: () => new Date('2026-12-07T12:00:00.000Z'),
  });
  const setup = await fixture.platform.issueSetup();
  await fixture.platform.claim({ code: setup.code }, 'user_InitialOwner');
  return { ...fixture, service: fixture.platform };
}

test('initial owner can grant and revoke existing Clerk identities without creating agency staff accounts', async (t) => {
  const { pool, service, close } = await ownerFixture();
  t.after(close);
    const added = await service.addOwner({ clerkUserId: 'user_AdditionalOwner' }, 'user_InitialOwner');
    assert.equal(added.maximumOwners, MAX_PLATFORM_OWNERS);
    assert.equal(added.owners.length, 2);
    assert.equal(added.owners[0].isInitialOwner, true);
    assert.equal(added.owners[1].clerkUserId, 'user_AdditionalOwner');
    assert.equal(added.owners[1].isInitialOwner, false);

    await service.updateContactCenterProvider({ channel: 'sms', providerId: 'twilio' }, 'user_AdditionalOwner');
    assert.deepEqual((await service.listContactCenterProviders('user_AdditionalOwner')).selections, { sms: 'twilio' });
    await assert.rejects(service.listOwners('user_AdditionalOwner'), { code: 'initial_platform_owner_required' });

    const removed = await service.removeOwner(added.owners[1].id, 'user_InitialOwner');
    assert.deepEqual(removed.owners.map((owner) => owner.clerkUserId), ['user_InitialOwner']);
    assert.equal(await service.ownerForClerk('user_AdditionalOwner'), null);
    const { rows: ownerRows } = await pool.query(`SELECT COUNT(*)::int AS count FROM platform_owner_accounts
      WHERE owner_type='additional' AND revoked_at IS NULL`);
    assert.equal(ownerRows[0].count, 0);
    const { rows: staffRows } = await pool.query("SELECT COUNT(*)::int AS count FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'staff_users'");
    assert.equal(staffRows[0].count, 0);
    assert.equal((await verifyPostgresAuditLog(pool)).ok, true);
    const { rows: audit } = await pool.query(`SELECT actor, event, details_json FROM audit_log
      WHERE event LIKE 'platform.owner_account.%' ORDER BY seq`);
    assert.deepEqual(audit.map((entry) => entry.event), [
      'platform.owner_account.added',
      'platform.owner_account.removed',
    ]);
    const initialOwner = await service.ownerForClerk('user_InitialOwner');
    assert.equal(audit.every((entry) => entry.actor === `platform-owner:${initialOwner.id}`), true);
    assert.equal(JSON.stringify(audit).includes('user_AdditionalOwner'), false);
    const regranted = await service.addOwner({ clerkUserId: 'user_AdditionalOwner' }, 'user_InitialOwner');
    assert.equal(regranted.owners[1].id, added.owners[1].id);
    assert.equal((await service.ownerForClerk('user_AdditionalOwner')).isInitialOwner, false);
});

test('owner roster enforces three accounts and protects the initial owner', async (t) => {
  const { service, close } = await ownerFixture();
  t.after(close);
    await service.addOwner({ clerkUserId: 'user_SecondOwner' }, 'user_InitialOwner');
    const finalAccount = await service.addOwner({ clerkUserId: 'user_ThirdOwner' }, 'user_InitialOwner');
    assert.equal(finalAccount.owners.length, 3);
    await assert.rejects(service.addOwner({ clerkUserId: 'user_FourthOwner' }, 'user_InitialOwner'), {
      code: 'platform_owner_limit_reached',
    });
    await assert.rejects(service.addOwner({ clerkUserId: 'user_SecondOwner' }, 'user_InitialOwner'), {
      code: 'platform_owner_already_exists',
    });
    await assert.rejects(service.addOwner({ clerkUserId: 'user_InitialOwner' }, 'user_InitialOwner'), {
      code: 'platform_owner_already_exists',
    });
    await assert.rejects(service.addOwner({ clerkUserId: 'not-a-clerk-id' }, 'user_InitialOwner'), {
      code: 'invalid_platform_identity',
    });
    await assert.rejects(service.removeOwner(finalAccount.owners[0].id, 'user_InitialOwner'), {
      code: 'platform_owner_not_found',
    });
    await assert.rejects(service.removeOwner(finalAccount.owners[2].id, 'user_SecondOwner'), {
      code: 'initial_platform_owner_required',
    });
    assert.equal((await service.ownerForClerk('user_ThirdOwner')).isInitialOwner, false);
});
