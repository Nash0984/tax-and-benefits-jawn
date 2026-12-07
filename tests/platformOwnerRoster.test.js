import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlatformOwner, MAX_PLATFORM_OWNERS, openPlatformDatabase } from '../src/platform/platformOwner.js';
import { verifyAuditLog } from '../src/audit/auditLog.js';

function ownerFixture() {
  const db = openPlatformDatabase(':memory:');
  const service = createPlatformOwner({ db, clock: () => new Date('2026-12-07T12:00:00.000Z') });
  const setup = service.issueSetup();
  service.claim({ code: setup.code }, 'user_InitialOwner');
  return { db, service };
}

test('initial owner can grant and revoke existing Clerk identities without creating agency staff accounts', () => {
  const { db, service } = ownerFixture();
  try {
    const added = service.addOwner({ clerkUserId: 'user_AdditionalOwner' }, 'user_InitialOwner');
    assert.equal(added.maximumOwners, MAX_PLATFORM_OWNERS);
    assert.equal(added.owners.length, 2);
    assert.equal(added.owners[0].isInitialOwner, true);
    assert.equal(added.owners[1].clerkUserId, 'user_AdditionalOwner');
    assert.equal(added.owners[1].isInitialOwner, false);

    service.updateContactCenterProvider({ channel: 'sms', providerId: 'twilio' }, 'user_AdditionalOwner');
    assert.deepEqual(service.listContactCenterProviders('user_AdditionalOwner').selections, { sms: 'twilio' });
    assert.throws(() => service.listOwners('user_AdditionalOwner'), { code: 'initial_platform_owner_required' });

    const removed = service.removeOwner(added.owners[1].id, 'user_InitialOwner');
    assert.deepEqual(removed.owners.map((owner) => owner.clerkUserId), ['user_InitialOwner']);
    assert.equal(service.ownerForClerk('user_AdditionalOwner'), null);
    assert.equal(db.prepare(`SELECT COUNT(*) AS count FROM platform_owner_accounts
      WHERE owner_type='additional' AND revoked_at IS NULL`).get().count, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name='staff_users'").get().count, 0);
    assert.equal(verifyAuditLog(db).ok, true);
    const audit = db.prepare(`SELECT actor, event, details_json FROM audit_log
      WHERE event LIKE 'platform.owner_account.%' ORDER BY seq`).all();
    assert.deepEqual(audit.map((entry) => entry.event), [
      'platform.owner_account.added',
      'platform.owner_account.removed',
    ]);
    assert.equal(audit.every((entry) => entry.actor === `platform-owner:${service.ownerForClerk('user_InitialOwner').id}`), true);
    assert.equal(JSON.stringify(audit).includes('user_AdditionalOwner'), false);
    const regranted = service.addOwner({ clerkUserId: 'user_AdditionalOwner' }, 'user_InitialOwner');
    assert.equal(regranted.owners[1].id, added.owners[1].id);
    assert.equal(service.ownerForClerk('user_AdditionalOwner').isInitialOwner, false);
  } finally {
    db.close();
  }
});

test('owner roster enforces three accounts and protects the initial owner', () => {
  const { db, service } = ownerFixture();
  try {
    service.addOwner({ clerkUserId: 'user_SecondOwner' }, 'user_InitialOwner');
    const finalAccount = service.addOwner({ clerkUserId: 'user_ThirdOwner' }, 'user_InitialOwner');
    assert.equal(finalAccount.owners.length, 3);
    assert.throws(() => service.addOwner({ clerkUserId: 'user_FourthOwner' }, 'user_InitialOwner'), {
      code: 'platform_owner_limit_reached',
    });
    assert.throws(() => service.addOwner({ clerkUserId: 'user_SecondOwner' }, 'user_InitialOwner'), {
      code: 'platform_owner_already_exists',
    });
    assert.throws(() => service.addOwner({ clerkUserId: 'user_InitialOwner' }, 'user_InitialOwner'), {
      code: 'platform_owner_already_exists',
    });
    assert.throws(() => service.addOwner({ clerkUserId: 'not-a-clerk-id' }, 'user_InitialOwner'), {
      code: 'invalid_platform_identity',
    });
    assert.throws(() => service.removeOwner(finalAccount.owners[0].id, 'user_InitialOwner'), {
      code: 'platform_owner_not_found',
    });
    assert.throws(() => service.removeOwner(finalAccount.owners[2].id, 'user_SecondOwner'), {
      code: 'initial_platform_owner_required',
    });
    assert.equal(service.ownerForClerk('user_ThirdOwner').isInitialOwner, false);
  } finally {
    db.close();
  }
});
